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

const changes=JSON.parse(await readFile(new URL('./target.json',import.meta.url),'utf8'));
const pool=plan.posts.concat(plan.designHold);
const ids=new Set(),jobs=[];
if(changes.length!==58||plan.designHold.length!==40)throw Error('Check plan size');
const matches=(p,r,s)=>p&&p.channelId===r.channelId&&p.id===r.postId&&['draft','scheduled'].includes(p.status)&&normalize(p.text)===normalize(r.caption)&&equal(sources(p),s)&&p.assets.length===r.slideCount&&(p.status==='draft'||Date.parse(p.dueAt)===Date.parse(r.dueAt));
for(const item of changes){
 const r=pool.find(x=>x.postId===item.postId),p=all.find(x=>x.id===item.postId);
 if(r&&p&&!equal(sources(p),r.expectedSources)&&!equal(sources(p),item.expectedSources)&&await sameOrderedMedia(r.expectedSources,sources(p),mediaDigest))r.expectedSources=sources(p);
 if(!r||!p||ids.has(r.postId)||r.mediaType==='video'||r.dueAt.slice(0,10)<'2026-12-16'||Date.parse(r.dueAt)<Date.now()+1800000||!(matches(p,r,r.expectedSources)||matches(p,r,item.expectedSources)))throw Error('Check state '+item.postId+' '+p?.status);
 if(item.expectedSources.length!==r.slideCount||item.altText.length!==r.slideCount||item.expectedSources.at(-1)!==r.expectedSources.at(-1)&&item.expectedSources.at(-1)!=='https://raw.githubusercontent.com/kanvel27/pr-pacer-social-scheduler/be19517fdfb6f71d79da425201ff819832a21f6c/media/january-extension/2027-01-20/slide-5.jpg')throw Error('Count or CTA');
 item.expectedSources.forEach((s,j)=>{if(j===r.slideCount-1||j===0&&(s===r.expectedSources[j]||s==='https://raw.githubusercontent.com/kanvel27/pr-pacer-social-scheduler/63f6c60ecd6ca6e77913c69e0ca913f266168e7a/media/editorial-dec04/'+r.dueAt.slice(0,10)+'/01.jpg'&&!plan.designHold.some(a=>a.postId===r.postId)))return;if(s!=='https://raw.githubusercontent.com/kanvel27/pr-pacer-social-scheduler/9e96df41c8a0db4cb6d2d273f71665e26f1b9497/media/race-dec16/'+r.dueAt.slice(0,10)+'/0'+(j+1)+'.jpg')throw Error('Unexpected asset');});
 if(all.some(a=>a.id!==p.id&&a.channelId===p.channelId&&['scheduled','sending','sent','error','needs_approval'].includes(a.status)&&(normalize(a.text)===normalize(p.text)||Date.parse(a.dueAt)===Date.parse(r.dueAt))))throw Error('Check duplicate '+r.key);
 const draft=r.dueAt.slice(0,10)>(p.channelService==='instagram'?'2026-12-30':'2026-12-23');
 ids.add(r.postId);jobs.push({r,p,row:{...r,...item},draft,priority:draft&&p.status==='scheduled'?0:draft?2:1});
}
if(!plan.designHold.every(x=>ids.has(x.postId)))throw Error('Missing design hold');
for(const c of channels){
 const n=all.filter(p=>p.channelId===c.id&&!ids.has(p.id)&&['scheduled','sending','error','needs_approval'].includes(p.status)).length+jobs.filter(j=>j.r.channelId===c.id&&!j.draft).length
 if(n>10)throw Error('Queue capacity '+n);
}
console.log('Preflight complete',jobs.length);
for(const {r,p,row,draft} of jobs.sort((a,b)=>a.priority-b.priority||Date.parse(a.r.dueAt)-Date.parse(b.r.dueAt))){
 const live=p;
 if (Date.now()-began>550000)throw Error('Snapshot expired');
 if(!matches(live,r,sources(p))||live.status!==p.status||!equal(live.metadata,p.metadata))throw Error('Changed since read '+r.key);
 const desired=draft?'draft':'scheduled';
 if(!(matches(live,row,row.expectedSources)&&live.status===desired)){
 const metadata=live.channelService==='instagram'?{instagram:{type:'post',shouldShareToFeed:true,isAiGenerated:live.metadata.isAiGenerated}}:{tiktok:{title:live.metadata.title,isAiGenerated:live.metadata.isAiGenerated}};
 const input={id:live.id,text:live.text,assets:scheduledAssets(row,{assets:row.expectedSources.map(source=>({source}))}),metadata,mode:'customScheduled',dueAt:row.dueAt,schedulingType:'automatic',saveToDraft:draft};
 const response=await gql('mutation($input:EditPostInput!){editPost(input:$input){... on PostActionSuccess{post{'+fields+'}}... on MutationError{message}}}',{input});
 if(!matches(response.editPost.post,row,row.expectedSources)||response.editPost.post?.status!==desired||response.editPost.post?.id!==p.id)throw Error(row.key+' rejected '+response.editPost.message);
 }
 }
 const refreshed=await loadPosts();
 for(const {p,row,r,draft} of jobs){
 const read=refreshed.find(a=>a.id===p.id),desired=draft?'draft':'scheduled';
 if(!matches(read,row,row.expectedSources)||read.status!==desired||read.metadata.isAiGenerated!==p.metadata.isAiGenerated||(!draft&&read.schedulingType!=='automatic'))throw Error('Verify '+r.key+' '+read.status+' '+read.schedulingType);
 console.log('Verified',read.id,r.key,desired,r.dueAt,read.assets.length);
}
