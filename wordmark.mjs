import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {sameOrderedMedia,normalize,scheduledAssets} from './refill.mjs';

const plan=JSON.parse(await readFile(new URL('./plan.json',import.meta.url),'utf8'));

const began=Date.now();
async function gql(query,variables={}){
  const response=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:'Bearer '+process.env.BUFFER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
  if (response.status===429) {
   const wait=Number(response.headers.get('retry-after')||65)
   console.log('API cooldown',response.status,wait)
   if(query.startsWith('query')&&wait>0&&wait<300&&Date.now()-began<350000){
    await new Promise(done=>setTimeout(done,(wait+2)*1000))
    return gql(query,variables)
   }
   throw Error('Rate limited; inspect state before continuing');
  }
  const result=await response.json();
  if(!response.ok||result.errors?.length)throw Error('Check readback. HTTP '+response.status+' '+result.errors?.[0]?.extensions?.code);
  return result.data;
}
const fields='id channelId channelService text status dueAt schedulingType assets { source } metadata { ... on TiktokPostMetadata { title isAiGenerated } ... on InstagramPostMetadata { type isAiGenerated } }';
const account=(await gql('query{account{email organizations{id}}}')).account;
if(createHash('sha256').update(account.email).digest('hex')!==plan.accountEmailHash)throw Error('Unexpected account.');
const post=async id=>(await gql('query($input:PostInput!){post(input:$input){'+fields+'}}',{input:{id}})).post;
const sources=p=>p.assets.map(a=>a.source);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

let org,channels;
for(const o of account.organizations){
  const cs=(await gql('query($input:ChannelsInput!){channels(input:$input){id name service isDisconnected isQueuePaused}}',{input:{organizationId:o.id}})).channels;
  if(plan.posts.every(p=>cs.some(c=>c.id===p.channelId))){org=o;channels=cs;break;}
}
if(!org||channels.some(c=>c.name!=='prpacer'||c.isDisconnected||c.isQueuePaused))throw Error('Dedicated channels unavailable.');
async function loadPosts(){let all=[],after=null;
for(let page=0;page<10;page++){
  const ps=(await gql('query($input:PostsInput!,$after:String){posts(input:$input,first:100,after:$after){edges{node{'+fields+'}}pageInfo{hasNextPage endCursor}}}',{input:{organizationId:org.id,filter:{channelIds:[...new Set(plan.posts.map(p=>p.channelId))]}},after})).posts;
  all.push(...ps.edges.map(e=>e.node));
  if(!ps.pageInfo.hasNextPage)break;
  after=ps.pageInfo.endCursor;
  if(page===9)throw Error('Incomplete read.');
}
return all;}
const all=await loadPosts();

const mediaDigests = new Map();
 async function mediaDigest(url) {
  if (!mediaDigests.has(url)) {
   const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
   if (!response.ok) throw Error('Media HTTP ' + response.status);
   const bytes = Buffer.from(await response.arrayBuffer());
   mediaDigests.set(url, createHash('sha256').update(bytes).digest('hex'));
  }
  return mediaDigests.get(url);
 }

const upcoming=plan.posts.filter(p=>p.dueAt.slice(0,10)>='2026-12-18');
for(const c of channels)console.log('Account',c.name,c.service,c.isDisconnected,c.isQueuePaused)
const friday=a=>Date.parse(a.dueAt)>=Date.parse('2026-12-18T00:00:00-06:00')&&Date.parse(a.dueAt)<Date.parse('2026-12-19T00:00:00-06:00');
const collisions=all.filter(a=>a.channelService==='instagram'&&friday(a)&&['scheduled','sending','needs_approval'].includes(a.status));
console.log('Dec 18 IG count',collisions.length);
if(collisions.length)throw Error('Unexpected IG date')
for(const row of upcoming){
 const p=all.find(a=>a.id===row.postId)
 console.log('Status',row.key,p?.status,p?.assets.length,!!p&&equal(sources(p),row.expectedSources),p?.dueAt)
}
