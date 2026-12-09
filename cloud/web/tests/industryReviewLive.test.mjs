import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";

const fixtures = {
  contacts:[
    {id:"a",display_name:"Ana",company:"",role:"",networking_status:"Agradecimiento enviado",networking_focus:true,is_active:true,industries_reviewed_at:null,updated_at:"v1"},
    {id:"b",display_name:"Beto",company:"",role:"",networking_status:"Pendiente",networking_focus:true,is_active:true,industries_reviewed_at:null,updated_at:"v1"},
    {id:"c",display_name:"Carla",company:"",role:"",networking_status:"Pendiente",networking_focus:true,is_active:true,industries_reviewed_at:null,updated_at:"v1"},
  ],
  objectives:[{id:"bank",cycle_id:"cycle",objective_name:"Banca",objective_type:"INDUSTRY",is_active:true},{id:"energy",cycle_id:"cycle",objective_name:"Energía",objective_type:"INDUSTRY",is_active:true}],
  contact_objective_assignments:[],
  interactions:[],
};
const requests=[];
let invalidate=0, loseResponse=false, changeVersion=1;
function builder(table) {
  const criteria=[];
  const q={
    select(){return q;},order(){return q;},lte(){return q;},is(k,v){if(!k.includes("."))criteria.push(r=>r[k]===v);return q;},
    eq(k,v){if(!k.includes(".") && k!=="user_id")criteria.push(r=>r[k]===v);return q;},
    in(k,vs){if(!k.includes("."))criteria.push(r=>vs.includes(r[k]));return q;},
    range(a,b){const rows=fixtures[table].filter(r=>criteria.every(f=>f(r)));return Promise.resolve({count:rows.length,data:structuredClone(rows.slice(a,b+1)),error:null});},
  };
  return q;
}
globalThis.industryFake = {
  from:builder,auth:{getUser:async()=>({data:{user:{id:"u"}},error:null})},
  rpc: async (name,p) => {
    assert.equal(name,"write_industry_review_v1");
    requests.push(p);
    if(loseResponse) throw Error("no connection");
    const row=fixtures.contacts.find(x=>x.id===p.p_contact);
    if(!row || p.p_expected_version!==row.updated_at) return {error:{code:"40001"}};
    if(p.p_action==="assign") fixtures.contact_objective_assignments.push({
      id:p.p_link,contact_id:row.id,objective_id:p.p_industry,objective:fixtures.objectives.find(o=>o.id===p.p_industry)});
    if(p.p_action==="unassign") {
      const index=fixtures.contact_objective_assignments.findIndex(a=>a.id===p.p_link);
      if(index<0) return {error:{code:"40001"}};
      fixtures.contact_objective_assignments.splice(index,1);
    }
    if(p.p_action==="keep") {row.industries_reviewed_at="2026-12-09T03:00:00Z"; row.updated_at="v"+(++changeVersion);}
    if(p.p_action==="unkeep") {row.industries_reviewed_at=null; row.updated_at="v"+(++changeVersion);}
    return {error:null,data:{id:row.id,updated_at:row.updated_at,networking_focus:row.networking_focus,
      industries_reviewed_at:row.industries_reviewed_at,link_id:p.p_link}};
  },
};
globalThis.invalidateIndustryFake=()=>{invalidate++;};
process.env.NEXT_PUBLIC_INDUSTRY_REVIEW_ENABLED="true";
const data = (source) => "data:text/javascript,"+encodeURIComponent(source);
const hooks=registerHooks({resolve(spec,context,next){
  if(context.parentURL?.endsWith("/industryReviewLive.ts")){
    if(spec==="./supabaseClient") return {url:data("export const supabase=globalThis.industryFake;"),shortCircuit:true};
    if(spec==="./networkingCycles") return {url:data("export const readNetworkingCycles=async()=>[]; export const networkingContextFromCycles=()=>({cycleId:'cycle',token:'active:cycle:cycle'});"),shortCircuit:true};
    if(spec==="./networkingDataRevision") return {url:data("export const notifyNetworkingDataChanged=globalThis.invalidateIndustryFake;"),shortCircuit:true};
  }
  if(spec.startsWith(".")&&!/\.[a-z]+$/i.test(spec) && /\/(industryReviewLive|completeRead)\.ts$/.test(context.parentURL??"")) return next(spec+".ts",context);
  return next(spec,context);
}});
const {createLiveIndustryReviewStore}=await import("../lib/industryReviewLive.ts");
hooks.deregister();

test("live store keeps No local, saves two Yes answers and undoes only their official links",async()=>{
  const store=createLiveIndustryReviewStore();
  assert.deepEqual((await store.read()).contacts.map(c=>c.id),["a","b","c"]);
  const no=await store.save("a",{kind:"answer",industryId:"bank",value:"no"});
  assert.equal(requests.length,0);
  assert.equal((await store.undo(no)).answers.bank,null);
  assert.equal(requests.length,0);
  const yes=await store.save("a",{kind:"answer",industryId:"bank",value:"yes"});
  assert.equal(yes.after.industries_reviewed_at,null);
  assert.equal(requests[0].p_action,"assign");
  const officialLink=requests[0].p_link;
  assert(officialLink);
  assert.deepEqual((await createLiveIndustryReviewStore().read()).contacts.map(c=>c.id),["b","c"]);
  const secondYes=await store.save("a",{kind:"answer",industryId:"energy",value:"yes"});
  assert.equal(secondYes.after.answers.bank,"yes");
  assert.equal(secondYes.after.answers.energy,"yes");
  assert.equal(secondYes.after.industries_reviewed_at,null);
  assert.equal(requests[1].p_action,"assign");
  const secondLink=requests[1].p_link;
  assert(secondLink);
  assert.notEqual(secondLink,officialLink);
  assert.deepEqual(fixtures.contact_objective_assignments.map(a=>[a.objective_id,a.id]),[
    ["bank",officialLink],["energy",secondLink],
  ]);
  const secondReverted=await store.undo(secondYes);
  assert.equal(secondReverted.answers.energy,null);
  assert.equal(secondReverted.answers.bank,"yes");
  assert.equal(requests[2].p_action,"unassign");
  assert.equal(requests[2].p_link,secondLink);
  assert.deepEqual(fixtures.contact_objective_assignments.map(a=>a.id),[officialLink]);
  assert.deepEqual((await createLiveIndustryReviewStore().read()).contacts.map(c=>c.id),["b","c"]);
  const reverted=await store.undo(yes);
  assert.equal(reverted.answers.bank,null);
  assert.equal(requests[3].p_action,"unassign");
  assert.equal(requests[3].p_link,officialLink);
  await store.save("a",{kind:"answer",industryId:"bank",value:"no"});
  await store.save("a",{kind:"answer",industryId:"energy",value:"no"});
  const kept=await store.save("a",{kind:"keep"});
  assert.equal(kept.after.industries_reviewed_at,"2026-12-09T03:00:00Z");
  assert.deepEqual((await createLiveIndustryReviewStore().read()).contacts.map(c=>c.id),["b","c"]);
  assert.equal(invalidate,0);
  store.close();store.close();
  assert.equal(invalidate,1);
});

test("uncertain response stops further mutations until a new session",async()=>{
  const store=createLiveIndustryReviewStore();
  assert.deepEqual((await store.read()).contacts.map(c=>c.id),["b","c"]);
  loseResponse=true;
  await assert.rejects(store.save("b",{kind:"answer",industryId:"bank",value:"yes"}),/reopen_required/);
  const n=requests.length;
  await assert.rejects(store.save("c",{kind:"answer",industryId:"bank",value:"yes"}),/reopen_required/);
  assert.equal(requests.length,n);
  loseResponse=false;
  store.close();
});
