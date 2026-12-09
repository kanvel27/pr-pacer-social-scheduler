// One-time preparation of the owner-approved noon TikTok videos.
// Creates drafts only. Existing matching posts are reconciled before any creation.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {normalize,sameOrderedMedia} from './refill.mjs';
const plan=JSON.parse(await fs.readFile('plan.json','utf8'));
const rows=plan.posts.filter(r=>r.channelId==='6aef8435e29c69a17198fa66');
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

const upcoming=all.filter(p=>p.status==='scheduled'&&Date.parse(p.dueAt)>Date.now());
const video=rows.filter(r=>r.mediaType==='video'&&all.some(p=>p.id===r.postId&&p.status==='draft')).sort((a,b)=>a.dueAt.localeCompare(b.dueAt))[0];
const last=upcoming.sort((a,b)=>Date.parse(b.dueAt)-Date.parse(a.dueAt))[0];
if(!video || upcoming.length<10 || !last || Date.parse(last.dueAt)<=Date.parse(video.dueAt))process.exit(0);
const slide=rows.find(r=>r.postId===last.id&&r.mediaType!=='video');
if(!slide || Date.parse(slide.dueAt)!==Date.parse(last.dueAt) || normalize(slide.caption)!==normalize(last.text) || JSON.stringify(slide.expectedSources)!==JSON.stringify(last.assets.map(a=>a.source)) || Date.parse(last.dueAt)<Date.now()+86400000)throw Error('Cannot safely move last scheduled carousel');
const input={id:last.id,text:last.text,assets:last.assets.map((a,i)=>({image:{url:a.source,metadata:{altText:slide.altText[i]}}})),metadata:{tiktok:{title:last.metadata.title,isAiGenerated:last.metadata.isAiGenerated}},schedulingType:'automatic',saveToDraft:true,mode:'customScheduled',dueAt:slide.dueAt};
const r=(await gql('mutation($input:EditPostInput!){editPost(input:$input){... on PostActionSuccess{post{id}} ... on MutationError{message}}}',{input})).editPost;
if(!r.post)throw Error(r.message||'No move confirmed');
const p=(await gql(`query($input:PostInput!){post(input:$input){${FIELDS}}}`,{input:{id:last.id}})).post;
if(p.status!=='draft'||Date.parse(p.dueAt)!==Date.parse(slide.dueAt)||normalize(p.text)!==normalize(slide.caption)||JSON.stringify(p.assets.map(a=>a.source))!==JSON.stringify(slide.expectedSources))throw Error('Carousel move not verified');
console.log(JSON.stringify({preservedDraft:p.id,dueAt:p.dueAt,openingFor:video.key}));
