import test from "node:test";
import assert from "node:assert/strict";
import {industryReviewCandidates} from "../lib/industryReviewEligibility.ts";
import {reviewQueue,type ReviewContact} from "../lib/industryReview.ts";

const contact=(id:string,fields:Partial<ReviewContact>={}):ReviewContact=>({id,display_name:id,company:"",role:"",networking_status:"Pendiente",networking_focus:true,is_active:true,industries_reviewed_at:null,...fields});
const input={
  cycle:"active",
  contacts:[contact("company"),contact("seen"),contact("historical",{industries_reviewed_at:"2026-12-09T00:00:00Z"}),contact("assigned"),contact("out",{networking_focus:false}),contact("inactive",{is_active:false})],
  objectives:[
    {id:"deck",cycle_id:"active",objective_name:"Industria",objective_type:"INDUSTRY" as const,is_active:true},
    {id:"old",cycle_id:"closed",objective_name:"Industria anterior",objective_type:"INDUSTRY" as const,is_active:false},
    {id:"company",cycle_id:"active",objective_name:"Empresa",objective_type:"COMPANY" as const,is_active:true},
  ],
  assignments:[{contact_id:"company",objective_id:"company"},{contact_id:"assigned",objective_id:"old"}]
};

test("Inicio and the game agree independently of ranking; Empresa and already seen stay pending",()=>{
  const count=industryReviewCandidates(input);
  const game=reviewQueue({...input,activity:new Map()});
  assert.deepEqual(count?.map(x=>x.id),["company","seen"]);
  assert.deepEqual(game.contacts.map(x=>x.id),["seen","company"]);
});
test("no deck or cycle is unknown; a real empty queue is zero",()=>{
  assert.equal(industryReviewCandidates({...input,cycle:null}),null);
  assert.equal(industryReviewCandidates({...input,objectives:input.objectives.slice(1)}),null);
  assert.equal(industryReviewCandidates({...input,contacts:input.contacts.slice(2)})?.length,0);
});

import {readIndustryPendingCount} from "../lib/industryPendingRead.ts";

test("Inicio's reader uses only narrow eligibility projections, never history or the seen ledger",async()=>{
  const tables:string[]=[];
  const requests:Array<{table:string;column:string;value:unknown}>=[];
  const rows:Record<string,Array<Record<string,unknown>>>={
    contacts:input.contacts,
    objectives:input.objectives,
    contact_objective_assignments:input.assignments.map((a,i)=>({...a,id:String(i),objective:{objective_type:a.objective_id==="company"?"COMPANY":"INDUSTRY"}})),
  };
  const client={from(table:string){
    tables.push(table);
    let values=rows[table];
    const q={
      select(columns:string){assert.doesNotMatch(columns,/display_name|occurred_at|email|phone/);return q;},
      eq(column:string,value:unknown){
        requests.push({table,column,value});
        if(column!=="user_id")values=values.filter(row=>column==="objective.objective_type"?(row.objective as {objective_type:string}).objective_type===value:row[column]===value);
        return q;
      },
      is(column:string,value:unknown){values=values.filter(row=>row[column]===value);return q;},
      order(){return q;},
      range(from:number,to:number){return Promise.resolve({count:values.length,data:values.slice(from,to+1),error:null});},
    };
    return q;
  }} as unknown as Parameters<typeof readIndustryPendingCount>[0];
  assert.equal(await readIndustryPendingCount(client,"u","active"),2);
  assert.deepEqual(tables,["contacts","objectives","contact_objective_assignments"]);
  assert.equal(requests.filter(q=>q.column==="user_id"&&q.value==="u").length,3);
  assert.equal(await readIndustryPendingCount(client,"u","closed"),null);
  const failed={from(){throw Error("unavailable");}} as unknown as Parameters<typeof readIndustryPendingCount>[0];
  await assert.rejects(readIndustryPendingCount(failed,"u","active"),/unavailable/);
});
