// One-time preparation of the owner-approved noon TikTok videos.
// Creates drafts only. Existing matching posts are reconciled before any creation.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {normalize,sameOrderedMedia} from './refill.mjs';
const plan=JSON.parse(await fs.readFile('plan.json','utf8'));
const rows=JSON.parse(await fs.readFile('approved-extension.json','utf8'));
const key=process.env.BUFFER_API_KEY;
if(!key)throw Error('Missing authorized Buffer key');
const FIELDS='id channelId channelService text status dueAt schedulingType assets { id source } metadata { ... on TiktokPostMetadata { title isAiGenerated } ... on InstagramPostMetadata { type isAiGenerated } }';
async function gql(query,variables={}) {
 const response=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Buffer HTTP '+response.status+'; inspect before retry');
 const data=await response.json();if(data.errors?.length)throw Error(JSON.stringify(data.errors.map(e=>e.message)));return data.data;
}
const account=(await gql('query{account{email organizations{id}}}')).account;
if(createHash('sha256').update(account.email).digest('hex')!==plan.accountEmailHash)throw Error('Wrong account');
let organization;
for(const org of account.organizations){const c=(await gql('query($input:ChannelsInput!){channels(input:$input){id name service isDisconnected isQueuePaused}}',{input:{organizationId:org.id}})).channels;
 if(['6aef8435e29c69a17198fa66','6aef80afe29c69a17198c0ff'].every(id=>c.some(ch=>ch.id===id&&ch.name==='prpacer'&&ch.service===(id==='6aef80afe29c69a17198c0ff'?'instagram':'tiktok')&&!ch.isDisconnected&&!ch.isQueuePaused)))organization=org;
}
if(!organization)throw Error('Dedicated TikTok unavailable');
let all=[],after=null;
for(let page=0;page<10;page++){
 const r=(await gql(`query($input:PostsInput!,$after:String){posts(input:$input,first:100,after:$after){edges{node{${FIELDS}}}pageInfo{hasNextPage endCursor}}}`,{input:{organizationId:organization.id,filter:{channelIds:['6aef8435e29c69a17198fa66','6aef80afe29c69a17198c0ff']}},after})).posts;
 all.push(...r.edges.map(e=>e.node));if(!r.pageInfo.hasNextPage)break;after=r.pageInfo.endCursor;if(page===9)throw Error('Incomplete pagination');
}
const digests=new Map();
async function digest(url){if(!digests.has(url)){const r=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Asset unavailable');digests.set(url,createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'));}return digests.get(url);}
const receipts=[];
for(const row of rows){

 const video=row.mediaType==='video', ig=row.channelId==='6aef80afe29c69a17198c0ff';
 const date=row.dueAt.slice(0,10);
 if(!['2027-01-20','2027-01-22','2027-01-24','2027-01-26','2027-01-28','2027-01-30'].includes(date) ||
    !['6aef8435e29c69a17198fa66','6aef80afe29c69a17198c0ff'].includes(row.channelId) ||
    (ig&&video)||row.dueAt!==date+(video?'T12':'T18')+':00:00-06:00'||row.slideCount!==(video?1:5)) throw Error('Unexpected approved slot');
 if(plan.posts.some(existing=>existing.channelId===row.channelId&&Date.parse(existing.dueAt)===Date.parse(row.dueAt)))throw Error('Existing campaign slot occupied');
 const match=all.filter(p=>p.channelId===row.channelId&&normalize(p.text)===normalize(row.caption));
 if(match.length>1)throw Error('Duplicate matches; stopped');
 let p=match[0];
 if(!p){
  if(all.some(p=>p.channelId===row.channelId && p.dueAt && Date.parse(p.dueAt)===Date.parse(row.dueAt)))throw Error('Occupied noon slot');

  for (const [i,url] of row.expectedSources.entries()) if(await digest(url)!==row.hashes[i])throw Error('Asset checksum mismatch');
  const assets=video?[{video:{url:row.expectedSources[0],metadata:{thumbnailOffset:1000}}}]:row.expectedSources.map((url,i)=>({image:{url,metadata:{altText:row.altText[i]}}}));
  const metadata=ig?{instagram:{type:'post',shouldShareToFeed:true,isAiGenerated:true}}:{tiktok:{isAiGenerated:true,...(video?{}:{title:row.title})}};
  const input={channelId:row.channelId,text:row.caption,schedulingType:'automatic',mode:'customScheduled',dueAt:row.dueAt,saveToDraft:true,needsApproval:false,aiAssisted:true,assets,metadata};
  const r=await gql(`mutation($input:CreatePostInput!){createPost(input:$input){... on PostActionSuccess{post{${FIELDS}}}... on MutationError{message}}}`,{input});p=r.createPost.post;if(!p)throw Error(r.createPost.message||'Creation not confirmed; inspect before retry');
  all.push(p);
 }
 p=(await gql(`query($input:PostInput!){post(input:$input){${FIELDS}}}`,{input:{id:p.id}})).post;
 if(p.channelId!==row.channelId||normalize(p.text)!==normalize(row.caption)||p.status!=='draft'||Date.parse(p.dueAt)!==Date.parse(row.dueAt)||(!video&&!ig&&p.metadata?.title!==row.title)||p.schedulingType!=='automatic'||p.metadata.isAiGenerated!==row.isAiGenerated||p.assets.length!==row.slideCount||!await sameOrderedMedia(row.expectedSources,p.assets.map(a=>a.source),digest))throw Error('Draft readback mismatch; no retry');
 const {hashes,...verified}=row; receipts.push({...verified,postId:p.id,expectedSources:p.assets.map(a=>a.source)});
 console.log(JSON.stringify({prepared:row.key,postId:p.id,status:p.status,dueAt:p.dueAt,slides:p.assets.length}));
}
console.log('BEGIN_VIDEO_RECEIPTS');console.log(JSON.stringify(receipts));console.log('END_VIDEO_RECEIPTS');
