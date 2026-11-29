// One-time preparation of the two owner-approved running-week posts.
// Creates drafts only. Existing matching posts are reconciled before any creation.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {normalize,sameOrderedMedia} from './refill.mjs';
const plan=JSON.parse(await fs.readFile('plan.json','utf8'));
const rows=JSON.parse(await fs.readFile('approved-running-week.json','utf8'));
const key=process.env.BUFFER_API_KEY;
if(!key)throw Error('Missing authorized Buffer key');
const FIELDS='id channelId channelService text status dueAt schedulingType assets { id source } metadata { ... on TiktokPostMetadata { title isAiGenerated } }';
async function gql(query,variables={}) {
 const response=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Buffer HTTP '+response.status+'; inspect before retry');
 const data=await response.json();if(data.errors?.length)throw Error(JSON.stringify(data.errors.map(e=>e.message)));return data.data;
}
const account=(await gql('query{account{email organizations{id}}}')).account;
if(createHash('sha256').update(account.email).digest('hex')!==plan.accountEmailHash)throw Error('Wrong account');
let organization;
for(const org of account.organizations){const c=(await gql('query($input:ChannelsInput!){channels(input:$input){id name service isDisconnected isQueuePaused}}',{input:{organizationId:org.id}})).channels;
 if(c.some(c=>c.id===rows[0].channelId&&c.name==='prpacer'&&c.service==='tiktok'&&!c.isDisconnected&&!c.isQueuePaused))organization=org;
}
if(!organization)throw Error('Dedicated TikTok unavailable');
let all=[],after=null;
for(let page=0;page<10;page++){
 const r=(await gql(`query($input:PostsInput!,$after:String){posts(input:$input,first:100,after:$after){edges{node{${FIELDS}}}pageInfo{hasNextPage endCursor}}}`,{input:{organizationId:organization.id,filter:{channelIds:[rows[0].channelId]}},after})).posts;
 all.push(...r.edges.map(e=>e.node));if(!r.pageInfo.hasNextPage)break;after=r.pageInfo.endCursor;if(page===9)throw Error('Incomplete pagination');
}
const digests=new Map();
async function digest(url){if(!digests.has(url)){const r=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Asset unavailable');digests.set(url,createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'));}return digests.get(url);}
const receipts=[];
for(const row of rows){
 if(row.channelId!=='6aef8435e29c69a17198fa66'||!['2027-01-18T18:00:00-06:00','2027-01-19T18:00:00-06:00'].includes(row.dueAt))throw Error('Unexpected approved target');
 const match=all.filter(p=>p.channelId===row.channelId&&normalize(p.text)===normalize(row.caption));
 if(match.length>1)throw Error('Duplicate matches; stopped');
 let p=match[0];
 if(!p){
  if(all.some(p=>p.metadata?.title===row.title))throw Error('Existing title with different content; inspect first');
  for(const url of row.expectedSources)await digest(url);
  const input={channelId:row.channelId,text:row.caption,schedulingType:'automatic',mode:'customScheduled',dueAt:row.dueAt,saveToDraft:true,needsApproval:false,aiAssisted:true,assets:row.expectedSources.map((url,i)=>({image:{url,metadata:{altText:row.altText[i]}}})),metadata:{tiktok:{title:row.title,isAiGenerated:row.isAiGenerated}}};
  const r=await gql(`mutation($input:CreatePostInput!){createPost(input:$input){... on PostActionSuccess{post{${FIELDS}}}... on MutationError{message}}}`,{input});p=r.createPost.post;if(!p)throw Error(r.createPost.message||'Creation not confirmed; inspect before retry');
  all.push(p);
 }
 p=(await gql(`query($input:PostInput!){post(input:$input){${FIELDS}}}`,{input:{id:p.id}})).post;
 if(p.channelId!==row.channelId||normalize(p.text)!==normalize(row.caption)||p.status!=='draft'||p.schedulingType!=='automatic'||p.metadata.title!==row.title||p.metadata.isAiGenerated!==row.isAiGenerated||p.assets.length!==row.slideCount||!await sameOrderedMedia(row.expectedSources,p.assets.map(a=>a.source),digest))throw Error('Draft readback mismatch; no retry');
 receipts.push({...row,postId:p.id,expectedSources:p.assets.map(a=>a.source)});
 console.log(JSON.stringify({prepared:row.key,postId:p.id,status:p.status,dueAt:p.dueAt,slides:p.assets.length}));
}
console.log('BEGIN_RUNNING_WEEK_RECEIPTS');console.log(JSON.stringify(receipts));console.log('END_RUNNING_WEEK_RECEIPTS');
