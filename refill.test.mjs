import {test} from 'node:test';import assert from 'node:assert/strict';import {scheduledAssets,decide,deliveryAlerts,sameOrderedMedia} from './refill.mjs';
const row={key:'test-only',channelId:'synthetic-test-channel',caption:'Synthetic fixture - automated tests only',dueAt:'2026-12-10T16:00:00Z',slideCount:6};
const draft={id:'synthetic-test-draft',channelId:row.channelId,text:row.caption,status:'draft',dueAt:null,assets:Array.from({length:6},(_,i)=>({id:'test-'+i,source:'https://example.invalid/test-only'}))};const now=Date.parse('2026-11-08T00:00:00Z');
test('unchanged media URLs require no download', async () => {
 assert.equal(await sameOrderedMedia(['test-image'], ['test-image'], () => { throw Error('Unexpected download'); }), true);
});
test('a relocated image keeps its identity only when its content hash matches', async () => {
 assert.equal(await sameOrderedMedia(['test-original'], ['test-relocated'], async () => 'same-test-digest'), true);
 assert.equal(await sameOrderedMedia(['test-original'], ['test-changed'], async source => source), false);
});
test('relocation verification rejects missing and reordered images', async () => {
 assert.equal(await sameOrderedMedia(['test-a'], [], async source => source), false);
 assert.equal(await sameOrderedMedia(['test-a', 'test-b'], ['test-b', 'test-a'], async source => source), false);
});
test('full free queue reserves no additional dates',()=>{const full=Array.from({length:10},(_,i)=>({...draft,id:'test-'+i,text:'Other synthetic test post',status:'scheduled',dueAt:'2026-11-10T16:00:00Z'}));assert.equal(decide([row],[draft,...full],now).actions.length,0)});
test('an accepted request whose response was lost is reconciled without a duplicate',()=>{assert.equal(decide([row],[{...draft,status:'scheduled',dueAt:row.dueAt}],now).actions.length,0)});
test('provider error is never auto-retried',()=>{let d=decide([row],[{...draft,status:'error',dueAt:row.dueAt}],now);assert.equal(d.actions.length,0);assert.match(d.errors[0],/native profile/)});
test('duplicate draft matches stop the affected post',()=>{assert.equal(decide([row],[draft,{...draft,id:'test-duplicate'}],now).actions.length,0)});
test('wrong media count stops scheduling',()=>{assert.equal(decide([row],[{...draft,assets:[]}],now).actions.length,0)});
test('another post at the intended date blocks scheduling',()=>{assert.equal(decide([row],[draft,{...draft,id:'test-other',text:'Other fixture',status:'scheduled',dueAt:row.dueAt}],now).actions.length,0)});
test('past dates are never published as catch-up posts',()=>{assert.equal(decide([row],[draft],Date.parse('2027-01-01')).actions.length,0)});
test('a verified existing draft can enter an available slot at its exact planned time',()=>{assert.equal(decide([row],[draft],now).actions.length,1)});
test('a draft copy beside an already scheduled post never creates a second scheduled copy',()=>{let d=decide([row],[draft,{...draft,id:'synthetic-accepted',status:'scheduled',dueAt:row.dueAt}],now);assert.equal(d.actions.length,0)});
test('BOM and editor whitespace do not turn an existing accepted post into missing content',()=>{let d=decide([row],[{...draft,text:'\uFEFF'+row.caption.replace(/ /g,'\n\n'),status:'scheduled',dueAt:row.dueAt}],now);assert.equal(d.actions.length,0);assert.deepEqual(d.errors,[])});

test('delivery failures in the initial queue are detected even outside the refill plan',()=>{assert.equal(deliveryAlerts([{id:'initial-test-post',channelId:'synthetic',status:'error',dueAt:'2026-11-10T16:00:00Z'}],'2026-11-10','2027-01-11',now).length,1)});
test('unrelated historical failures do not trigger this campaign',()=>{assert.deepEqual(deliveryAlerts([{id:'historical-test',channelId:'synthetic',status:'error',dueAt:'2026-10-01'}],'2026-11-10','2027-01-11',now),[])});
test('a future scheduled post is healthy, while a delivery six hours overdue needs attention',()=>{let p={id:'overdue-test',channelId:'synthetic',status:'sending',dueAt:'2026-11-10T16:00:00Z'};assert.equal(deliveryAlerts([p],'2026-11-10','2027-01-11',Date.parse('2026-11-10T23:00:00Z')).length,1);assert.equal(deliveryAlerts([p],'2026-11-10','2027-01-11',now).length,0)});

test('noon video and evening carousel take separate free slots in time order',()=>{
 const video={...row,key:'test-video',mediaType:'video',caption:'Synthetic video',slideCount:1,dueAt:'2026-12-10T18:00:00Z'};
 const evening={...row,dueAt:'2026-12-11T00:00:00Z'};
 const film={...draft,id:'test-film',text:video.caption,assets:[{id:'asset-video',source:'test-url'}]};
 const result=decide([evening,video],[draft,film],now);
 assert.deepEqual(result.actions.map(a=>a.row.key),[video.key,evening.key]);
 assert.equal(scheduledAssets(video,film)[0].video.id,'asset-video');
});
