import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalize} from './refill.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const channel = '6aef8435e29c69a17198fa66';
const edits = JSON.parse(await fs.readFile('approved-edits.json'));
const plan = JSON.parse(await fs.readFile('plan.json'));
const allowed = new Map([
  ['20','6b18edc7e1411cd0877fc105'],['22','6b18edca6c8b830c75037763'],
  ['24','6b18edccee4647a4ea61edd0'],['26','6b18edcfee4647a4ea61ee6c'],
  ['28','6b18edd26c8b830c75037a7a'],['30','6b18edd494ff62185646f4e2']
]);
assert.deepEqual(edits.map(e=>e.day),[...allowed.keys()]);
const fields='id channelId channelService status text dueAt schedulingType assets{source} metadata{... on TiktokPostMetadata{isAiGenerated}}';
async function request(query,variables={}) {
  const r=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:'Bearer '+process.env.BUFFER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(45000)});
  assert.ok(r.ok,'Buffer returned '+r.status);
  const v=await r.json();
  if(v.errors)throw Error(v.errors.map(e=>e.message).join(', '));
  return v.data;
}
const getPost=async id=>(await request('query($input:PostInput!){post(input:$input){'+fields+'}}',{input:{id}})).post;
async function digest(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
  assert.ok(response.ok,'Media HTTP '+response.status);
  return hash(Buffer.from(await response.arrayBuffer()));
}
const account=(await request('query{account{email organizations{id}}}')).account;
assert.equal(hash(account.email),plan.accountEmailHash);
let organization;
for(const org of account.organizations){
 const channels=(await request('query($input:ChannelsInput!){channels(input:$input){id name service isDisconnected isQueuePaused}}',{input:{organizationId:org.id}})).channels;
 if(channels.some(c=>c.id===channel&&c.name==='prpacer'&&c.service==='tiktok'&&!c.isQueuePaused&&!c.isDisconnected))organization=org.id;
}
assert.ok(organization,'PR Pacer TikTok unavailable');
let posts=[],after;
for(let i=0;i<12;i++){
 const list=(await request('query($input:PostsInput!,$after:String){posts(input:$input,first:100,after:$after){edges{node{'+fields+'}}pageInfo{hasNextPage endCursor}}}',{input:{organizationId:organization,filter:{channelIds:[channel]}},after})).posts;
 posts.push(...list.edges.map(e=>e.node));
 if(!list.pageInfo.hasNextPage)break;
 assert.ok(i<11,'Pagination incomplete');
 after=list.pageInfo.endCursor;
}
const pending=[];
for(const edit of edits){
 const id=allowed.get(edit.day), day='2027-01-'+edit.day;
 const row=plan.posts.find(r=>r.key==='jan-extension-tiktok-video-'+day);
 assert.equal(edit.id,id);
 assert.equal(row.postId,id);
 assert.equal(row.channelId,channel);
 assert.equal(row.mediaType,'video');
 assert.equal(row.dueAt,day+'T12:00:00-06:00');
 assert.equal(row.isAiGenerated,true);
 assert.equal(row.slideCount,1);
 assert.ok(Date.parse(row.dueAt)>Date.now()+1800000);
 assert.ok(/^https:\/\/raw\.githubusercontent\.com\/kanvel27\/pr-pacer-social-scheduler\/[a-f0-9]{40}\/media\/january-blender\//.test(edit.url));
 const overlaps=posts.filter(p=>p.dueAt&&Date.parse(p.dueAt)===Date.parse(row.dueAt));
 assert.deepEqual(overlaps.map(p=>p.id),[id],'Ambiguous existing slot');
 const eveningPlan=plan.posts.filter(r=>r.channelId===channel&&r.dueAt===day+'T18:00:00-06:00');
 assert.equal(eveningPlan.length,1);
 const [slide]=eveningPlan;
 const carousel=posts.find(p=>p.id===slide.postId);
 assert.ok(carousel&&['draft','scheduled'].includes(carousel.status),'Matching evening carousel unavailable');
 assert.equal(Date.parse(carousel.dueAt),Date.parse(slide.dueAt));
 assert.equal(normalize(carousel.text),normalize(slide.caption));
 assert.equal(carousel.assets.length,slide.slideCount);
 assert.ok(slide.slideCount>=4);
 const current=overlaps[0];
 assert.ok(['draft','scheduled'].includes(current.status));
 assert.equal(current.channelId,channel);
 assert.equal(current.channelService,'tiktok');
 assert.equal(current.schedulingType,'automatic');
 assert.equal(current.metadata.isAiGenerated,true);
 assert.equal(current.assets.length,1);
 const sha=await digest(current.assets[0].source);
 const already=sha===edit.sha&&normalize(current.text)===normalize(edit.caption);
 if(!already){
   assert.equal(normalize(current.text),normalize(row.caption));
   assert.equal(sha,edit.oldSha);
   assert.equal(await digest(row.expectedSources[0]),edit.oldSha);
 }
 assert.equal(await digest(edit.url),edit.sha);
 pending.push({edit,row,current,already});
}
console.log('Preflight passed for all six existing posts.');
for(const {edit,row,current,already} of pending){
 if(!already){
  const input={id:current.id,text:edit.caption,assets:[{video:{url:edit.url,metadata:{thumbnailOffset:1000}}}],metadata:{tiktok:{isAiGenerated:true}},mode:'customScheduled',dueAt:row.dueAt,schedulingType:'automatic',saveToDraft:current.status==='draft'};
  const {editPost}=await request('mutation($input:EditPostInput!){editPost(input:$input){... on PostActionSuccess{post{id}}... on MutationError{message}}}',{input});
  assert.equal(editPost.post?.id,current.id,editPost.message);
 }
 const p=await getPost(current.id);
 assert.equal(p.id,current.id);
 assert.equal(p.channelId,channel);
 assert.equal(p.channelService,'tiktok');
 assert.equal(p.status,current.status);
 assert.equal(p.schedulingType,'automatic');
 assert.equal(Date.parse(p.dueAt),Date.parse(row.dueAt));
 assert.equal(normalize(p.text),normalize(edit.caption));
 assert.equal(p.metadata.isAiGenerated,true);
 assert.equal(p.assets.length,1);
 assert.equal(await digest(p.assets[0].source),edit.sha);
 console.log('FRAME_VERIFIED '+JSON.stringify({id:p.id,day:edit.day,dueAt:p.dueAt,status:p.status,source:p.assets[0].source,sha256:edit.sha}));
}
