import test from "node:test";
import assert from "node:assert/strict";
import { planningFutureCoffeeFilters } from "../lib/planningFutureCoffeeFilters.ts";
import { planningFutureCoffeeEvidence, planningWeekFutureCoffeeCount } from "../lib/planningFutureCoffee.ts";
import type { TrackingSnapshot } from "../lib/trackingModel.ts";

const now = Date.parse("2026-12-20T02:00:00Z"); // Saturday 19 in Santiago.
const future = "2027-04-20T13:00:00Z"; // Never bounded by the visible week.
const contact = (id: string, networking_status = "Agendado") => ({
  id, company: null, networking_status, networking_focus: true, is_headhunter: false,
  headhunter_domains: [], contact_emails: []
});
const event = (id: string, occurred_at: string | null = future,
  metadata: TrackingSnapshot["interactions"][number]["metadata"] = {}) => ({
  id, interaction_type: "calendar", occurred_at, metadata
});
const snapshot = (): TrackingSnapshot => ({
  version: 1, as_of: new Date(now).toISOString(),
  cycle: { id: "cycle", started_at: "2026-08-20T10:00:00Z", timezone_name: "America/Santiago" },
  contacts: [contact("confirmed"), contact("other"), contact("without-date"), contact("ambiguous"), contact("uncertain", "Contactado"),
    contact("unconfirmed", "Pendiente"), contact("canceled", "Contactado"), contact("tentative")],
  priorities: [{ id: "industry", objective_name: "Comercio", objective_type: "INDUSTRY", priority_level: "HIGH" },
    { id: "role", objective_name: "Operaciones", objective_type: "ROLE", priority_level: "LOW" }],
  assignments: [
    { contact_id: "confirmed", objective_id: "industry" }, { contact_id: "confirmed", objective_id: "industry" },
    { contact_id: "other", objective_id: "industry" }, { contact_id: "confirmed", objective_id: "role" },
    { contact_id: "without-date", objective_id: "industry" }, { contact_id: "ambiguous", objective_id: "industry" }, { contact_id: "unconfirmed", objective_id: "industry" },
    { contact_id: "tentative", objective_id: "role" }
  ],
  transitions: [], interactions: [], participants: [], sources: [], opportunities: [], companies: [],
  coffeeHistory: {
    transitions: [], sources: [],
    interactions: [event("one"), event("two"), event("shared"), event("personal"), event("unconfirmed"), event("unknown", null),
      event("today", "2026-12-19"), event("cancel", future, { ics_import: { status: "CANCELLED" } }),
      event("maybe", future, { ics_import: { status: "TENTATIVE" } })],
    participants: [
      { interaction_id: "one", contact_id: "ambiguous" }, { interaction_id: "two", contact_id: "ambiguous" },
      { interaction_id: "shared", contact_id: "confirmed" }, { interaction_id: "shared", contact_id: "other" },
      { interaction_id: "unconfirmed", contact_id: "unconfirmed" }, { interaction_id: "unknown", contact_id: "uncertain" },
      { interaction_id: "today", contact_id: "uncertain" }, { interaction_id: "cancel", contact_id: "canceled" },
      { interaction_id: "maybe", contact_id: "tentative" }
    ]
  }
});
test("counts distinct people per priority across complete future evidence", () => {
  const result = planningFutureCoffeeEvidence(snapshot(), now)!;
  assert.deepEqual([...result.confirmedByPriority.get("industry")!].sort(), ["confirmed", "other"]);
  assert.deepEqual([...result.confirmedByPriority.get("role")!], ["confirmed"]);
  assert.equal(result.unresolved,3);
  assert.deepEqual(result.scheduled.map(item=>item.id),["shared"]);
  assert.deepEqual([...result.scheduled[0].contactIds].sort(),["confirmed","other"]);
  assert.deepEqual([...result.noInvite].sort(), ["ambiguous", "confirmed", "other", "tentative", "uncertain", "unconfirmed", "without-date"]);
});
test("chip counts join explicit assignments and count the same canonical event once per scope", () => {
  const input = snapshot();
  input.priorities.push({id:"industry-2", objective_name:"Fábricas", objective_type:"INDUSTRY", priority_level:"HIGH"},
    {id:"company", objective_name:"Bodega de prueba", objective_type:"COMPANY", priority_level:"HIGH"},
    {id:"company-empty", objective_name:"Sin citas", objective_type:"COMPANY", priority_level:"HIGH"});
  input.assignments.push({ contact_id:"other", objective_id:"industry-2" }, { contact_id:"confirmed", objective_id:"company" });
  input.contacts.find(row=>row.id==="other")!.networking_focus=false;
  const result = planningFutureCoffeeFilters(input, planningFutureCoffeeEvidence(input, now));
  assert.deepEqual(result.types.map(item=>[item.id,item.count]),[["INDUSTRY",1],["COMPANY",1],["ROLE",1]]);
  assert.deepEqual(result.objectives.filter(item=>item.type==="INDUSTRY").map(item=>item.count),[1,1]);
  assert.equal(result.objectives.find(item=>item.id==="company-empty")?.count,0);
  assert.equal(result.types[0].contactIds.has("other"),true);
  assert.equal(planningFutureCoffeeFilters(input,null).types.every(item=>item.count===null),true);
});
test("weekly agenda keeps an identified coffee after its hour, and requires a selected date in past weeks", () => {
  const input = snapshot();
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-12"),0);
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),1);
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-26"),0);
  input.as_of="2027-04-20T12:59:59Z";
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),1);
  input.as_of="2027-04-20T13:01:00Z";
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),1);
  input.as_of="2027-04-27T13:01:00Z";
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),0);
  input.coffeeHistory!.participants.find(row=>row.interaction_id==="shared")!.is_coffee_date=true;
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),1);
  input.coffeeHistoryError=true;
  assert.equal(planningWeekFutureCoffeeCount(input,"2027-04-19"),null);
});
test("source-deleted meetings do not count; missing evidence is not zero", () => {
  const input = snapshot();
  input.coffeeHistory!.sources.push({ interaction_id: "shared", provider: "shared_calendar", source_service: "ics", sync_status: "deleted_at_source", is_active: false });
  const withoutShared = planningFutureCoffeeEvidence(input, now)!;
  assert.equal(withoutShared.confirmedByPriority.get("industry"), undefined);
  assert.deepEqual(withoutShared.scheduled, []);
  assert.equal(withoutShared.unresolved, 5);
  input.coffeeHistoryError = true;
  assert.equal(planningFutureCoffeeEvidence(input, now), null);
  input.coffeeHistoryError = false;
  delete input.coffeeHistory;
  assert.equal(planningFutureCoffeeEvidence(input, now), null);
});

import type { ContactRow, InteractionRow } from "../lib/readModel.ts";
import { planningFutureInvites } from "../lib/planningFutureInvites.ts";

test("ranked tiers only invite active Pendiente and Contactado, retaining evidence and hard exclusions", () => {
  const s = snapshot();
  s.priorities[0].coffee_goal = 20;
  s.priorities[1].coffee_goal = 2;
  const contacts: ContactRow[] = [];
  function add(id: string, status: string, options: { age?: number; objective?: string; active?: boolean; channel?: boolean; focus?: boolean } = {}) {
    s.contacts.push({ ...contact(id, status), networking_focus: options.focus ?? true });
    contacts.push({ id, display_name: "Nombre " + id, company: "Empresa de prueba", role: "Jefa de Área", networking_status: status,
      is_headhunter: false, is_active: options.active ?? true, networking_focus: options.focus ?? true, updated_at: future,
      contact_emails: options.channel === false ? [] : [{ email: id + "@example.invalid", domain: "example.invalid" }] });
    if (options.objective) s.assignments.push({ contact_id: id, objective_id: options.objective });
    if (options.age !== undefined) {
      const occurred_at = new Date(now - options.age * 86_400_000).toISOString();
      s.coffeeHistory!.interactions.push({ id: id + "-linked", interaction_type: "email", occurred_at, metadata: {} });
      s.coffeeHistory!.participants.push({ contact_id: id, interaction_id: id + "-linked" });
    }
  }
  add("recommend", "Agradecimiento enviado");
  add("ref", "Pendiente", { focus: false });
  add("priority-first", "Contactado", { age: 50, objective: "industry" });
  add("priority-second", "Contactado", { age: 95, objective: "role" });
  add("cool", "Contactado", { age: 61 });
  add("near-cool", "Contactado", { age: 60 });
  add("new", "Pendiente");
  add("extra", "Pendiente");
  add("omit", "Pendiente", { objective: "industry" });
  add("seen", "Pendiente", { objective: "industry" });
  add("commit", "Contactado", { age: 74, objective: "industry" });
  add("previous", "Contactado", { age: 82, objective: "industry" });
  add("archived", "Pendiente", { active: false });
  add("phone-none", "Pendiente", { channel: false });
  add("appointment", "Agendado", { age: 80, objective: "industry" });
  add("previous-state", "Pendiente", { objective: "industry" });
  s.coffeeHistory!.transitions.push(
    { id: "old-cafe", contact_id: "previous", previous_status: "Cita concretada", next_status: "Contactado", changed_at: "2026-09-12T18:00:00Z" },
    { id: "old-intro", contact_id: "previous-state", previous_status: "Contactado", next_status: "Pendiente", changed_at: "2026-09-12T18:00:00Z" },
    { id: "new-first", contact_id: "new", previous_status: null, next_status: "Pendiente", event_kind: "initialized", changed_at: "2026-10-01T18:00:00Z" }
  );
  const interactions = s.coffeeHistory!.interactions.filter(event => event.interaction_type === "email")
    .map(event => ({ ...event, direction: "outbound", subject: null } as InteractionRow));
  const input = { snapshot: s, now, contacts, interactions,
    referrals: [{ id: "linked-ref", linkedContactId: "ref", referredByContactId: "recommend", createdAt: "2026-12-01T18:00:00Z" }],
    commitments: new Set(["commit"]), omitted: new Set(["invite:cycle:omit"]), shownThreeDays: new Set(["invite:cycle:seen"]) };
  const ranked = planningFutureInvites(input)!;
  assert.deepEqual(ranked.map(card => [card.tier, card.contact.id]),
    [[1,"ref"],[2,"priority-first"],[2,"priority-second"],[3,"cool"],[4,"new"]]);
  assert.deepEqual(ranked[0].referredBy,{ id:"recommend", name:"Nombre recommend" });
  assert.equal(ranked[1].referredBy,undefined);
  assert.match(ranked[0].reason, /^Nombre recommend te recomendó hablar con Nombre ref\.$/);
  assert.equal(planningFutureInvites({ ...input, referrals: null }), null);
  assert.deepEqual(planningFutureInvites({ ...input, eligibleContactIds:new Set(["extra"]) })?.map(card=>card.contact.id),["extra"]);
  s.assignments.push({ contact_id:"priority-first", objective_id:"role" });
  const scoped = planningFutureInvites({ ...input, eligibleContactIds:new Set(["priority-first"]), eligibleObjectiveIds:new Set(["role"]) })!;
  assert.equal(scoped[0].deficit,2);
  assert.match(scoped[0].reason,/Operaciones/);
  assert.doesNotMatch(scoped[0].reason,/Comercio/);
  s.priorities = [];
  const noPriorities = planningFutureInvites(input)!;
  assert.deepEqual(noPriorities.slice(0,3).map(card => [card.tier, card.contact.id]), [[1,"ref"],[2,"priority-second"],[2,"cool"]]);
});

type FixtureOptions = { age?: number; created?: number; priorities?: string[]; state?: string; channel?: boolean };
function priorityFixture() {
  const s=snapshot();
  s.contacts=[]; s.assignments=[]; s.priorities=[];
  s.coffeeHistory={interactions:[],participants:[],transitions:[],sources:[]};
  const contacts: ContactRow[] = [], interactions: InteractionRow[] = [];
  const textDate=(age: number)=>new Date(now-age*86_400_000).toISOString();
  function add(id: string,o: FixtureOptions={}) {
    const state=o.state??(o.age===undefined?"Pendiente":"Contactado");
    s.contacts.push(contact(id,state));
    contacts.push({id,display_name:id,company:"Empresa ficticia",role:"Analista",networking_status:state,networking_focus:true,is_active:true,
      is_headhunter:false,updated_at:textDate(0),contact_emails:o.channel===false?[]:[{email:id+"@example.invalid",domain:"example.invalid"}]});
    for(const objective_id of o.priorities??[]) s.assignments.push({contact_id:id,objective_id});
    if(o.created!==undefined) s.coffeeHistory!.transitions.push({id:id+"-initial",contact_id:id,next_status:state,previous_status:null,
      event_kind:"initialized",changed_at:textDate(o.created)});
    if(o.age!==undefined) {
      const row={id:id+"-touch",interaction_type:"email",occurred_at:textDate(o.age),metadata:{}} as const;
      s.coffeeHistory!.interactions.push(row);
      interactions.push({...row,direction:"outbound",subject:null} as InteractionRow);
      s.coffeeHistory!.participants.push({interaction_id:row.id,contact_id:id});
    }
  }
  const input={snapshot:s,contacts,interactions,referrals:[] as {id:string;linkedContactId:string;referredByContactId:string;createdAt:string}[],
    now,commitments:new Set<string>(),omitted:new Set<string>(),shownThreeDays:new Set<string>(),planificarBatch:3};
  function goal(id: string, amount?: number, type: "INDUSTRY"|"COMPANY"|"ROLE"="INDUSTRY") {
    s.priorities.push({id,objective_name:id,objective_type:type,priority_level:"HIGH",coffee_goal:amount});
  }
  function refer(id: string,age: number, offset=0) {
    const when=Date.parse(textDate(age))+offset;
    input.referrals.push({id:id+"-ref-"+offset,linkedContactId:id,referredByContactId:"referente",createdAt:new Date(when).toISOString()});
  }
  add("referente",{state:"Agradecimiento enviado"});
  return {s,input,add,goal,refer};
}
const ids=(ranked:ReturnType<typeof planningFutureInvites>)=>ranked?.map(c=>c.contact.id);

test("Planificar: established deficits, deterministic claiming and rounds; coldest displaces only the weakest",()=>{
  const {s,input,add,goal,refer}=priorityFixture();
  goal("Industria fuerte",20);goal("Cargo intermedio",10,"ROLE");goal("Empresa menor",5,"COMPANY");
  add("acreditado",{state:"Cita concretada",priorities:["Industria fuerte"]});
  add("ref",{created:50});refer("ref",2);
  add("multi",{age:80,priorities:["Empresa menor","Industria fuerte"]});
  add("industria-2",{age:70,priorities:["Industria fuerte"]});
  add("industria-nuevo",{created:99,priorities:["Industria fuerte"]});
  add("cargo-1",{created:40,priorities:["Cargo intermedio"]});
  add("cargo-2",{created:20,priorities:["Cargo intermedio"]});
  add("empresa",{age:70,priorities:["Empresa menor"]});
  add("solo-91",{age:91});add("solo-90",{age:90});add("sin-fecha",{state:"Contactado"});
  add("no-asignado",{created:100});add("futuro",{age:-12});
  const rank=planningFutureInvites(input)!;
  assert.deepEqual(ids(rank),["ref","solo-91","multi","cargo-1","empresa","industria-2","cargo-2","industria-nuevo"]);
  assert.equal(rank[0].reason,"Te lo recomendó referente");
  assert.equal(rank[1].reason,"Último contacto registrado hace 91 días");
  assert.equal(rank[2].reason,"Contacto previo · Industria fuerte");
  assert.equal(rank[3].reason,"Primer contacto · Cargo intermedio");
  assert.doesNotMatch(rank[2].reason,/Empresa menor/);
  assert.equal(rank[2].deficit,19);
  input.omitted.add("invite:cycle:solo-91");
  assert.deepEqual(ids(planningFutureInvites(input))?.slice(0,4),["ref","multi","cargo-1","empresa"]);
  s.coffeeHistoryError=true;
  assert.equal(planningFutureInvites(input),null);
});

test("Planificar: coldest already chosen stays with original priority; linked referral overflow leads next group",()=>{
  const {input,add,goal,refer}=priorityFixture();
  goal("Objetivo",20);
  add("ya-elegido",{age:95,priorities:["Objetivo"]});add("afuera",{age:91});
  add("ref-2",{created:20});refer("ref-2",4,1000);
  add("ref-1",{created:20});refer("ref-1",4);refer("ref-1",3);
  let rank=planningFutureInvites(input)!;
  assert.deepEqual(ids(rank),["ref-1","ref-2","ya-elegido"]);
  assert.equal(rank[2].tier,2);
  assert.match(rank[2].reason,/Objetivo/);
  add("ref-3");refer("ref-3",2);add("ref-4");refer("ref-4",1);
  rank=planningFutureInvites(input)!;
  assert.deepEqual(ids(rank),["ref-1","ref-2","ref-3","ref-4","ya-elegido"]);
  assert.equal(rank[4].tier,3);
  assert.match(rank[4].reason,/95 días/);
});

test("Planificar: undefined or zero goals permit fallback by reliable ficha age; a met defined goal does not",()=>{
  const {s,input,add,goal}=priorityFixture();
  goal("No definida");goal("Cero",0);
  add("viejo",{created:40});add("nuevo",{created:10});add("sin-alta");
  add("solo-frio",{age:91});add("solo-contactado",{state:"Contactado"});
  const fallback=planningFutureInvites(input)!;
  assert.deepEqual(ids(fallback),["solo-frio","viejo","nuevo","sin-alta"]);
  assert.equal(fallback[1].reason,"Primer contacto");
  goal("Cumplida",1);add("ya-café",{state:"Agradecimiento enviado",priorities:["Cumplida"]});
  assert.deepEqual(ids(planningFutureInvites(input)),["solo-frio"]);
  s.contacts.forEach(row=>{if(row.id==="ya-café")row.networking_focus=false;});
  add("nunca-asignado",{created:20,priorities:["Cumplida"]});
  assert.deepEqual(ids(planningFutureInvites(input)),["solo-frio","nunca-asignado"]);
});
test("Planificar: two-week replay diversifies the batch without resetting priority queues or inventing completed work",()=>{
  const {s,input,add,goal}=priorityFixture();
  goal("Salud",20);goal("Operaciones",10,"ROLE");goal("Andes",5,"COMPANY");
  for(let i=0;i<3;i++) add("salud-"+i,{created:80-i,priorities:["Salud"]});
  for(let i=0;i<3;i++) add("ops-"+i,{created:80-i,priorities:["Operaciones"]});
  for(let i=0;i<2;i++) add("andes-"+i,{created:80-i,priorities:["Andes"]});
  const day7=new Date(now+7*86_400_000).toISOString();
  const one=planningFutureInvites(input)!;
  assert.deepEqual(ids(one)?.slice(0,6),["salud-0","ops-0","andes-0","salud-1","ops-1","andes-1"]);
  assert.deepEqual(ids(planningFutureInvites({...input,now:Date.parse(day7)})),ids(one),"UI time cannot advance days without a new snapshot");
  s.as_of=day7;
  assert.deepEqual(ids(planningFutureInvites(input)),ids(one),"week transition alone does not consume people");
  const reached=new Set(ids(one)?.slice(0,3));
  for(const c of s.contacts) if(reached.has(c.id)) c.networking_status="Agendado";
  for(const c of input.contacts) if(reached.has(c.id)) c.networking_status="Agendado";
  const two=planningFutureInvites(input)!;
  assert.deepEqual(ids(two)?.slice(0,3),["salud-1","ops-1","andes-1"]);
  const concentration=Object.fromEntries(["Salud","Operaciones","Andes"].map(name=>[name,[...one.slice(0,3),...two.slice(0,3)].filter(card=>card.reason.includes(name)).length]));
  assert.deepEqual(concentration,{Salud:2,Operaciones:2,Andes:2});
});
