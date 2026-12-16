import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {normalize,scheduledAssets} from './refill.mjs';

const plan=JSON.parse(await readFile(new URL('./plan.json',import.meta.url),'utf8'));

async function gql(query,variables={}){
  const response=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:'Bearer '+process.env.BUFFER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
  const result=await response.json();
  if(!response.ok||result.errors?.length)throw Error('Buffer rejected query. Check provider before retry.');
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
let all=[],after=null;
for(let page=0;page<10;page++){
  const ps=(await gql('query($input:PostsInput!,$after:String){posts(input:$input,first:100,after:$after){edges{node{'+fields+'}}pageInfo{hasNextPage endCursor}}}',{input:{organizationId:org.id,filter:{channelIds:[...new Set(plan.posts.map(p=>p.channelId))]}},after})).posts;
  all.push(...ps.edges.map(e=>e.node));
  if(!ps.pageInfo.hasNextPage)break;
  after=ps.pageInfo.endCursor;
  if(page===9)throw Error('Incomplete read.');
}

const approved = new Set(["6af0e407d9342e9dbc3cd144", "6af0e40c9f899b452ef55082", "6af0e40eb2c5ae392f4de9c1", "6af0e4102760df776b3a04b5", "6af0e1a8b2c5ae392f4d8726", "6af0e45cd11ac2aad45f9344", "6af0e1ab2760df776b39a259", "6af0e45ec9a9a4e4023469e5", "6af0e1ad99369a43bc997d94", "6af0e460b2c5ae392f4df4e6", "6af0e23794043488af965119", "6af0e4655f700c225c8198ce", "6af0e23d524d06685c3ee984", "6af0efca9f899b452ef78b86", "6af0e28fd9342e9dbc3c9125", "6af0efd841c9560bcd4385c2", "6af0e2915c71b41b0cb63baa", "6af0efdb0052ede3acd3075d", "6af0efdd9f899b452ef78e3a", "6af0f01205702c67221e1b32", "6af0f01799369a43bc9c1d11", "6af0f03d860364db80920c19", "6af0f67763e8aeed9f52e7c1", "6af0f67b05702c67221f39c1", "6af0fa08d9342e9dbc40c4a7", "6af0fa0c860364db8093bcf8", "6af7806f8b383bb53622d546", "6b0c72ef7409e3e862a17427", "6b18edc86c8b830c75037737", "6b18edc9ee4647a4ea61ed1a", "6b18edcbee4647a4ea61ed65", "6b18edcb6c8b830c750377a6", "6b18edce6c8b830c75037800", "6b18edce6c8b830c75037821", "6b18edd103621d507171e275", "6b18edd19deff8d778f125b5", "6b18edd39deff8d778f126f9", "6b18edd4ee4647a4ea61ef37", "6b18edd603621d507171e390", "6b18edd6e1411cd0877fc412"]);
if (plan.designHold.length!==40 || plan.posts.some(r=>approved.has(r.postId))) throw Error('Invalid hold list.');
const jobs=[];
for(const row of plan.designHold){
 const before=all.find(p=>p.id===row.postId);
 if(!approved.delete(row.postId)||row.mediaType==='video'||!before||!['scheduled','draft'].includes(before.status)||before.channelId!==row.channelId||normalize(before.text)!==normalize(row.caption)||!equal(sources(before),row.expectedSources)||before.assets.length!==row.slideCount||!row.expectedSources.every(s=>s.endsWith('.jpg'))||(before.status==='scheduled' && (Date.parse(before.dueAt)!==Date.parse(row.dueAt)||Date.parse(row.dueAt)<Date.now()+1800000)))throw Error(row.key+' state or content changed; review.');
 if(before.status==='scheduled')jobs.push({row,before});
}
console.log('Verified existing drafts',40-jobs.length);
if(approved.size || jobs.length>12)throw Error('Unexpected schedule.');
for(const {row,before} of jobs.sort((a,b)=>Date.parse(a.row.dueAt)-Date.parse(b.row.dueAt))){
 const live=await post(before.id);
 if(live.status!=='scheduled'||live.channelId!==row.channelId||Date.parse(live.dueAt)!==Date.parse(row.dueAt)||normalize(live.text)!==normalize(row.caption)||!equal(sources(live),row.expectedSources))throw Error(row.key+' changed since preflight');
 const metadata=live.channelService==='instagram'?{instagram:{type:'post',shouldShareToFeed:true,isAiGenerated:live.metadata.isAiGenerated}}:{tiktok:{title:live.metadata.title,isAiGenerated:live.metadata.isAiGenerated}};
 const input={id:live.id,text:live.text,assets:scheduledAssets(row,live),metadata,mode:'customScheduled',dueAt:row.dueAt,schedulingType:'automatic',saveToDraft:true};
 const r=await gql('mutation($input:EditPostInput!){editPost(input:$input){... on PostActionSuccess{post{id}}... on MutationError{message}}}',{input});
 if(r.editPost.post?.id!==before.id)throw Error(row.key+' draft change rejected '+r.editPost.message);
 const read=await post(before.id);
 console.log('Hold',row.key,read.status,read.id);
 if(read.status!=='draft'||read.channelId!==row.channelId||normalize(read.text)!==normalize(row.caption)||!equal(sources(read),row.expectedSources))throw Error(row.key+' check readback.');
}
console.log('Verified holds',plan.designHold.length);
