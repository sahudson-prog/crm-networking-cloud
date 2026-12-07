import test from 'node:test';
import assert from 'node:assert/strict';
import {guestDisplayName,meetingOrder,overlappingEvents} from '../lib/meetingSchedule.ts';
const instant=m=>new Date(1700000000000+m*60000).toISOString();
const row=(id,start,end,options={})=>({event_id:id,starts_at:instant(start),ends_at:end==null?null:instant(end),series:false,omitted:false,...options});
test('overlaps agree with pairwise half-open intervals across simultaneous events, missing ends and nested intervals',()=>{
 const rows=[row('a',0,60),row('b',10,35),row('c',15,20),row('d',60,90),row('e',10,null),row('f',45,null),row('g',15,18,{series:true})];
 assert.deepEqual([...overlappingEvents(rows)].sort(),['a','b','c','e']);
 const active=[row('a',0,20),row('a',0,20,{omitted:true}),row('b',15,30)];
 assert.deepEqual([...overlappingEvents(active)].sort(),['a','b']);
 for(const id of ['a','b']){
  assert.equal(overlappingEvents(active.map(r=>r.event_id===id?{...r,omitted:true}:r)).size,0);
  assert.equal(overlappingEvents(active).size,2);
 }
 assert.equal(overlappingEvents([row('a',2,4),row('a',2,4)]).size,0);
 assert.equal(overlappingEvents([row('a',5,null),row('b',5,null)]).size,2);
});
test('sort reverses all-past and mixed collections, missing times last; email is never a display name',()=>{
 const data=[-5,-1,1,4].map((v,i)=>({...row(String(v),v,null),import_order:i}));
 for(const subset of [data,data.slice(0,2)]){
  const sorted=(inv)=>[...subset].sort(meetingOrder(Date.parse(instant(0)),inv)).map(x=>x.event_id);
  assert.deepEqual(sorted(false),subset===data?['1','4','-1','-5']:['-1','-5']);
  assert.deepEqual(sorted(true),sorted(false).reverse());
 }
 assert.equal(guestDisplayName(' alias@example.invalid '),'');assert.equal(guestDisplayName(' Ana '),'Ana');
});
