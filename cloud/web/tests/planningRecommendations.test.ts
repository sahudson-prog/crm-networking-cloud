import test from "node:test";
import assert from "node:assert/strict";
import type { ContactRow, InteractionParticipantRow, InteractionRow } from "../lib/readModel.ts";
import type { FirstCoffeeHistory, TrackingSnapshot } from "../lib/trackingModel.ts";
import { compareFollowUpRecommendations, planningElapsedLabel, planningReferralRegisteredLabel, planningRecommendationCopy, planningUrgencyDetail, planningRecommendations as evaluateRecommendations, type PlanningReferral } from "../lib/planningRecommendations.ts";

function planningRecommendations(snapshot: TrackingSnapshot, contacts: readonly ContactRow[], referrals: readonly PlanningReferral[],
  interactions: readonly InteractionRow[], now: number, participants: Pick<InteractionParticipantRow, "contact_id" | "interaction_id">[] = []) {
  return evaluateRecommendations(snapshot, contacts, referrals, interactions, now, participants);
}

const now = Date.parse("2026-12-19T16:00:00Z");
const yesterday = "2026-12-18T15:00:00Z";
const start = "2026-08-19T16:00:00Z";
const contact = (id: string, status = "Cita concretada"): ContactRow => ({
  id, display_name: "Antonia " + id, role: "Gerenta de Personas", company: "Bosque Norte",
  networking_status: status, networking_focus: true, is_headhunter: false, is_active: true, updated_at: yesterday,
  contact_emails: [{ email: id + "@example.com", domain: "example.com" }]
});
const referral = (id: string, referrerId: string, changes: Partial<PlanningReferral> = {}): PlanningReferral => ({
  id, referredByContactId: referrerId, referredName: "Catalina " + id, referredRole: "", referredCompany: "",
  referredEmail: "", referredPhone: "", notes: "", status: "active", createdAt: yesterday,
  linkedContactId: null, linkedContactActive: false, linkedContactName: "", linkedContactStatus: "", ...changes
});

function fixture(contacts: ContactRow[]) {
  const participants = contacts.map(c => ({ interaction_id: "coffee:" + c.id, contact_id: c.id, is_coffee_date: true }));
  const interactions = contacts.map(c => ({ id: "coffee:" + c.id, interaction_type: "calendar", occurred_at: yesterday, metadata: {} }));
  const transitions = contacts.map(c => ({
    id: "status:" + c.id, contact_id: c.id, previous_status: "Agendado", next_status: c.networking_status,
    event_kind: "changed", changed_fields: ["networking_status"], changed_at: "2026-12-18T17:00:00Z"
  }));
  const coffeeHistory: FirstCoffeeHistory = { interactions, participants, transitions, sources: [] };
  const snapshot: TrackingSnapshot = { version: 1, as_of: new Date(now).toISOString(),
    cycle: { id: "cycle", started_at: start, timezone_name: "America/Santiago" },
    contacts: contacts.map(c => ({ ...c, headhunter_domains: [], contact_emails: c.contact_emails ?? [] })),
    interactions, participants, sources: [], transitions, coffeeHistory, priorities: [], assignments: [], opportunities: [], companies: []
  };
  return { snapshot, coffeeHistory };
}

test("a recent coffee requires a chosen valid date plus transition to current confirmed state", () => {
  const contacts = [contact("one")];
  const { snapshot, coffeeHistory } = fixture(contacts);
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 1);
  coffeeHistory.participants[0].is_coffee_date = false;
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 0);
  coffeeHistory.participants[0].is_coffee_date = true;
  coffeeHistory.transitions[0].event_kind = "initialized";
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 0);
  coffeeHistory.transitions[0].event_kind = "changed";
  assert.equal(planningRecommendations(snapshot, [contact("one", "Agradecimiento enviado")], [], [], now).today.length, 0);
});

test("an appointment still in progress, cancelled, date-only or outside the 48h window cannot trigger", () => {
  const contacts = [contact("one")];
  const { snapshot, coffeeHistory } = fixture(contacts);
  const appointment = coffeeHistory.interactions[0];
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now + 48 * 3_600_000).today.length, 0);
  Object.assign(appointment.metadata, { ics_import: { status: "CANCELLED" } });
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 0);
  Object.assign(appointment.metadata, { ics_import: { end: { instant: "2026-12-19T17:00:00Z" } } });
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 0);
  appointment.metadata = {};
  appointment.occurred_at = "2026-12-18";
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length, 0);
});

test("a newer communication suppresses rather than assuming what the user wrote", () => {
  const contacts = [contact("one")];
  const { snapshot } = fixture(contacts);
  const communication: InteractionRow = { id: "later", interaction_type: "email", occurred_at: "2026-12-18T19:00:00Z",
    direction: "unknown", subject: null };
  assert(!snapshot.participants.some(p=>p.interaction_id==="later"), "tracking snapshot does not carry this participant");
  const detail = [{interaction_id:"later",contact_id:"one"}, {interaction_id:"later",contact_id:null}];
  assert.equal(planningRecommendations(snapshot, contacts, [], [communication], now, detail).today.length, 0);
  assert.equal(planningRecommendations(snapshot, contacts, [], [{...communication,direction:"internal"}], now, detail).today.length, 1);
  assert.equal(planningRecommendations(snapshot, contacts, [], [{...communication,metadata:{dismissed:true}}], now, detail).today.length, 1);
});

test("only active, unlinked referrals without a usable channel can qualify after a confirmed coffee", () => {
  const a = contact("intro", "Agradecimiento enviado"), b = contact("target", "Contactado");
  const contacts = [a,b];
  const { snapshot } = fixture(contacts);
  const first = referral("1", a.id);
  const second = referral("2", a.id, {referredEmail: "not an email", referredPhone: "invalid"});
  let items = planningRecommendations(snapshot, contacts, [first,second], [], now).week;
  assert.equal(items.length, 1);
  assert.equal(items[0].kind === "referral" && items[0].count, 2);
  assert.equal(items[0].kind === "referral" && items[0].referral.id, first.id);
  items = planningRecommendations(snapshot, contacts, [{...first,linkedContactId:b.id},second], [], now).week;
  assert.equal(items[0].kind === "referral" && items[0].referral.id, second.id);
  for (const change of [{referredEmail: "TARGET@example.com"}, {referredPhone: "+56900000000"},
    {status: "converted"}, {referredName: "Referido sin nombre"}, {createdAt: "2026-08-01T10:00:00Z"}]) {
    assert.equal(planningRecommendations(snapshot, contacts, [{...first,...change}], [], now).week.length, 0);
  }
  assert.equal(planningRecommendations(snapshot, contacts, [referral("3", b.id)], [], now).week.length, 0);
});

test("limits are applied after priority ranking, with one winning action per contact", () => {
  const contacts = [...Array.from({length:5},(_,i)=>contact("thanks"+i)),...Array.from({length:6},(_,i)=>contact("ref"+i,"Agradecimiento enviado"))];
  const { snapshot } = fixture(contacts);
  snapshot.opportunities.push({id:"opp",stage:"in_process",situation:"active",result:null,contact_ids:["thanks4"],objective_ids:[]});
  const referring = contacts.map(c=>referral("r-"+c.id,c.id));
  const cards = planningRecommendations(snapshot, contacts, referring, [], now);
  assert.equal(cards.today.length,3);
  assert.equal(cards.today[0].contact.id,"thanks4");
  assert.equal(cards.week.length,4);
  const all = [...cards.today,...cards.week].map(item=>item.contact.id);
  assert.equal(new Set(all).size,7);
});

test("a headhunter needs an attached open process, not the job title or a focus priority alone", () => {
  const contacts = [{...contact("hh"),is_headhunter:true}];
  const { snapshot } = fixture(contacts);
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length,0);
  snapshot.opportunities.push({id:"other",stage:"in_process",situation:"active",result:null,contact_ids:["different"],objective_ids:[]});
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length,0);
  snapshot.opportunities[0].contact_ids.push("hh");
  assert.equal(planningRecommendations(snapshot, contacts, [], [], now).today.length,1);
});

test("civil prefixes follow the cycle zone and Santiago DST, not elapsed hours", () => {
  const date = (iso: string) => Date.parse(iso);
  const at = date("2026-12-19T02:59:59Z");
  const midnight = date("2026-12-19T03:00:00Z");
  assert.equal(planningElapsedLabel(at, midnight), "Ayer");
  assert.equal(planningElapsedLabel(at, midnight, "America/New_York"), "Hoy");
  assert.equal(planningElapsedLabel(at, midnight, "invalid/timezone"), "Ayer");
  assert.equal(planningElapsedLabel(date("2026-09-06T03:59:59Z"), date("2026-09-06T04:00:00Z")), "Ayer");
  assert.equal(planningElapsedLabel(date("2026-04-05T02:59:59Z"), date("2026-04-05T03:00:00Z")), "Hoy");
  assert.equal(planningElapsedLabel(midnight, at), null);
  assert.equal(planningElapsedLabel(NaN, midnight), null);
});

test("referral registration label uses the cycle civil date through midnight and never fabricates age",()=>{
  const registered=Date.parse("2026-12-19T02:59:59Z");
  assert.equal(planningReferralRegisteredLabel(registered,registered),"Registrado hoy");
  assert.equal(planningReferralRegisteredLabel(registered,registered+1000),"Registrado ayer");
  assert.equal(planningReferralRegisteredLabel(registered,registered+1000,"America/New_York"),"Registrado hoy");
  assert.equal(planningReferralRegisteredLabel(registered,registered+20*86_400_000),"Registrado hace 20 días");
  assert.equal(planningReferralRegisteredLabel(registered,registered-1),null);
});

test("referral copy names the referrer; the registration date still controls eligibility", () => {
  const a = contact("intro", "Agradecimiento enviado");
  const snapshot = fixture([a]).snapshot;
  const first = referral("1", a.id, {referredName: "Isidora Mella Rojas"});
  const at = Date.parse(first.createdAt);
  const [card] = planningRecommendations(snapshot, [a], [first], [], now).week;
  assert.deepEqual(planningRecommendationCopy(card, now), { prefix: null, detail: "Te falta el dato de contacto de un referido de Antonia" });
  const later = at + 14 * 86_400_000;
  const [last] = planningRecommendations(snapshot, [a], [first], [], later).week;
  assert.deepEqual(last.urgency, { level: "week", reason: "referral_missing_channel", attention: "neutral" });
  assert.equal(planningUrgencyDetail(last, later), null);
  assert.equal(planningRecommendationCopy(last, later).prefix, null);
  assert.equal(planningRecommendations(snapshot, [a], [{...first,createdAt:"not a date"}], [], now).week.length,0);
  assert.equal(planningRecommendations(snapshot, [a], [first], [], at-1).week.length,0);
  assert.equal(planningRecommendations(snapshot, [a], [first], [], later+1).week.length,0);
});

test("thank-you signals use exact 24/36/48h boundaries without changing section or episode", () => {
  const contacts = [contact("one")];
  const { snapshot } = fixture(contacts);
  const time = Date.parse(yesterday), hour = 3_600_000;
  const result = (elapsed: number) => planningRecommendations(snapshot, contacts, [], [], time + elapsed);
  let episode: string | undefined;
  for (const [elapsed, attention, detail] of [
    [24*hour-1, "neutral", "tuviste un café; agradécele y menciona algo que te sirvió."],
    [24*hour, "approaching", "tuviste un café; agradécele pronto y menciona algo que te sirvió."],
    [36*hour-1, "approaching", "tuviste un café; agradécele pronto y menciona algo que te sirvió."],
    [36*hour, "critical", "tuviste un café; agradécele hoy y menciona algo que te sirvió."],
    [48*hour, "critical", "tuviste un café; agradécele hoy y menciona algo que te sirvió."]
  ] as const) {
    const [card] = result(elapsed).today;
    episode ??= card.id;
    assert.equal(card.id, episode);
    assert.deepEqual(card.urgency, {level:"today", reason:"fresh_coffee", attention});
    assert.equal(planningRecommendationCopy(card, time + elapsed).detail, detail);
  }
  for (const [elapsed, hint] of [
    [23*hour + 43*60_000, "Pasa a urgente en 12 h 17 min."],
    [24*hour, "Pasa a urgente en 12 h."],
    [36*hour - 1, "Pasa a urgente en menos de 1 min."],
    [36*hour, "Ya es urgente: conviene agradecer hoy."],
    [48*hour, "Ya es urgente: conviene agradecer hoy."]
  ] as const) assert.equal(planningUrgencyDetail(result(elapsed).today[0], time+elapsed),hint);
  const later = result(48 * hour + 1);
  assert.equal(planningUrgencyDetail(later.week[0], time+48*hour+1),null);
  assert.equal(later.today.length, 0);
  assert.equal(later.week[0].id, episode);
  assert.equal(later.week[0].importance.level, "base");
  assert.deepEqual(later.week[0].urgency, {level:"week", reason:"coffee_followup", attention:"neutral"});
  assert.deepEqual(planningRecommendationCopy(later.week[0], time + 48*hour+1), {prefix:"Hace 2 días", detail:"tuviste un café; agradécele y retoma algo de lo que conversaron."});
  assert.equal(result(7 * 24 * hour + 1).week.length, 0);
});

test("active opportunity stage changes importance and order, not urgency; resolved referrals disappear", () => {
  const a = contact("a", "Agradecimiento enviado"), b = contact("b", "Agradecimiento enviado");
  const contacts = [a, b];
  const { snapshot } = fixture(contacts);
  const refs = [referral("r-a", a.id), referral("r-b", b.id, { createdAt: new Date(now - 1000).toISOString() })];
  const result = () => planningRecommendations(snapshot, contacts, refs, [], now);
  assert.equal(result().week[0].contact.id, b.id);
  snapshot.opportunities.push({id:"opp",stage:"in_process",situation:"active",result:null,contact_ids:[a.id],objective_ids:[]});
  const cards = result();
  assert.equal(cards.today.length, 0);
  assert.equal(cards.week[0].contact.id, a.id);
  assert.equal(cards.week[0].importance.level, "high");
  assert.equal(cards.week[0].urgency.level, "week");
  snapshot.opportunities[0].result = "not_selected";
  assert.equal(result().week[0].contact.id, b.id);
  refs[1].linkedContactId = a.id;
  assert.deepEqual(result().week.map(card => card.contact.id), [a.id]);
  assert.equal(planningRecommendations(snapshot, contacts, refs, [], Date.parse(yesterday) + 14 * 86_400_000 + 1).week.length, 0);
});

test("a missing referral channel recommends updating instead of a late coffee follow-up without filling both slots", () => {
  const a = contact("one");
  const contacts = [a];
  const { snapshot } = fixture(contacts);
  const refs = [referral("r", a.id)];
  const fresh = planningRecommendations(snapshot, contacts, refs, [], now);
  assert.equal(fresh.today[0].kind, "thank");
  assert.equal(fresh.week.length, 0);
  const after = planningRecommendations(snapshot, contacts, refs, [], now + 48 * 3_600_000);
  assert.equal(after.today.length, 0);
  assert.deepEqual(after.week.map(item => item.kind), ["referral"]);
});

test("omitting an episode fills the slot and keeps different referral episodes eligible", () => {
  const contacts = [contact("one"), contact("two"), contact("three"), contact("four"), contact("referrer", "Agradecimiento enviado")];
  const { snapshot } = fixture(contacts);
  const children = [referral("first", "referrer"), referral("second", "referrer")];
  const result = evaluateRecommendations(snapshot, contacts, children, [], now, []);
  assert.equal(result.today.length, 3);
  assert.equal(result.week.length, 1);
  const omitted = new Set([result.today[0].id, result.week[0].id]);
  const after = evaluateRecommendations(snapshot, contacts, children, [], now, [], omitted);
  assert.equal(after.today.length, 3);
  assert(!after.today.some(card => omitted.has(card.id)));
  assert.equal(after.week.length, 1);
  assert.notEqual(after.week[0].id, result.week[0].id);
  assert.equal(after.week[0].kind === "referral" && after.week[0].count, 1);
});

const radarDay=86_400_000;
function radarAction(id: string, age = 35, direction: InteractionRow["direction"] = "outbound"): InteractionRow {
  return { id, direction, subject: null, interaction_type: "email", occurred_at: new Date(now-age*radarDay).toISOString() };
}

test("Radar starts at exactly 35 elapsed days with real contact, no open process required", () => {
  const hh={...contact("hh","Contactado"),is_headhunter:true};
  const {snapshot}=fixture([hh]);
  const known=radarAction("known");
  const pins=[{ interaction_id: known.id, contact_id: hh.id }];
  const evaluate=(at:number, rows:InteractionRow[]=[known])=>planningRecommendations(snapshot,[hh],[],rows,at,pins);
  assert.equal(evaluate(now-radarDay).week.length,0);
  assert.equal(evaluate(now-1).week.length,0);
  const card=evaluate(now).week[0];
  assert.equal(card.kind,"radar");
  assert.equal(evaluate(now).today.length,0);
  assert.equal(card.id,evaluate(now+radarDay).week[0].id);
  assert.equal(planningUrgencyDetail(card,now),null);
  assert.deepEqual(planningRecommendationCopy(card,now),{prefix:null,detail:"Hace 35 días fue tu último contacto registrado. Si tienes una novedad profesional, cuéntasela para seguir en su radar."});
  for (const row of [{...known,direction:"unknown" as const},{...known,direction:"internal" as const},{...known,is_deleted:true},
    {...known,metadata:{dismissed:true}},{...known,occurred_at:"2026-11-10"},{...known,occurred_at:new Date(now+1).toISOString()}])
    assert.equal(evaluate(now,[row]).week.length,0);
  assert.equal(evaluateRecommendations(snapshot,[hh],[],[known],now,pins,new Set([card.id])).week.length,0);
  for (const ineligible of [{...hh,is_headhunter:false},{...hh,is_active:false},{...hh,networking_focus:false},
    {...hh,networking_status:"Pendiente"},{...hh,contact_emails:[]}]) {
    assert.equal(planningRecommendations(fixture([ineligible]).snapshot,[ineligible],[],[known],now,pins).week.length,0);
  }
  assert.equal(planningRecommendations({...snapshot,cycle:null},[hh],[],[known],now,pins).week.length,0);
});

test("Radar resets to fresh confirmed activity, suppresses later uncertain contact and yields to a future appointment", () => {
  const hh={...contact("hh","Contactado"),is_headhunter:true};
  const {snapshot}=fixture([hh]);
  const old=radarAction("old",50), fresh=radarAction("fresh",1,"inbound");
  const pins=[old,fresh].map(x=>({interaction_id:x.id,contact_id:hh.id}));
  const cards=(items:InteractionRow[], at=now)=>planningRecommendations(snapshot,[hh],[],items,at,pins).week;
  const oldId=cards([old])[0].id;
  assert.equal(cards([old,fresh]).length,0);
  assert.equal(cards([old,{...fresh,direction:"unknown"}],now+40*radarDay).length,0);
  assert.equal(cards([old,{...fresh,direction:"internal"}])[0].id,oldId);
  assert.notEqual(cards([old,fresh],now+34*radarDay)[0].id,oldId);
  snapshot.interactions.push({id:"future",interaction_type:"calendar",occurred_at:new Date(now+radarDay).toISOString(),metadata:{}});
  snapshot.participants.push({interaction_id:"future",contact_id:hh.id});
  assert.equal(cards([old]).length,0);
  snapshot.sources.push({interaction_id:"future",provider:"google",source_service:"calendar",sync_status:"deleted_at_source",is_active:true});
  assert.equal(cards([old])[0].id,oldId);
});

test("Radar accepts a selected confirmed coffee, stays below concrete steps and respects the four-week cap", () => {
  const hh={...contact("hh","Agradecimiento enviado"),is_headhunter:true};
  const coach=contact("referrer","Agradecimiento enviado");
  const more=Array.from({length:4},(_,i)=>({...contact("h"+i,"Contactado"),is_headhunter:true}));
  const all=[hh,coach,...more], {snapshot,coffeeHistory}=fixture(all);
  coffeeHistory.interactions[0].occurred_at = radarAction("anchor",43).occurred_at;
  const other=more.map((h,i)=>radarAction(h.id,49+i));
  const pins=more.map(h=>({interaction_id:h.id,contact_id:h.id}));
  const first=referral("concrete",coach.id);
  const cards=()=>planningRecommendations(snapshot,all,[first],other,now,pins);
  const result=cards();
  assert.equal(result.today.length,0);
  assert.equal(result.week.length,4);
  assert.equal(result.week[0].kind,"referral");
  assert(result.week.some(card=>card.kind==="radar" && card.contact.id===hh.id));
  coffeeHistory.participants[0].is_coffee_date=false;
  assert(!cards().week.some(card=>card.contact.id===hh.id));
  coffeeHistory.participants[0].is_coffee_date=true;
  coffeeHistory.transitions[0].event_kind="initialized";
  assert(!cards().week.some(card=>card.contact.id===hh.id));
});

test("Seguimientos R04 becomes a neutral reconnect after 48h and retains older pending work",()=>{
  const contacts=[contact("one")];
  const {snapshot}=fixture(contacts);
  const episodeAt=Date.parse(yesterday), hour=3_600_000;
  const oldClock=episodeAt+8*24*hour;
  const run=(at:number, list:InteractionRow[]=[], linked=true, omitted=new Set<string>())=>evaluateRecommendations(snapshot,contacts,[],list,at,
    linked?list.map(i=>({interaction_id:i.id,contact_id:"one"})):[],omitted,true,"follow-up");
  const [card]=run(episodeAt+48*hour).today;
  assert.equal(card.urgency.attention,"critical");
  for(const age of [48*hour+1,49*hour,6*24*hour,7*24*hour,8*24*hour,30*24*hour]){
    const result=run(episodeAt+age);
    assert.equal(result.today.length,0);
    const [retoma]=age>7*24*hour?result.pending:result.week;
    assert.equal(retoma.kind,"reconnect");
    assert.equal(retoma.id,card.id);
    assert.equal(retoma.urgency.attention,"neutral");
    assert.equal(planningUrgencyDetail(retoma,episodeAt+age),null);
    if (age === 6*24*hour || age === 30*24*hour) {
      assert.equal(planningRecommendationCopy(retoma,episodeAt+age).prefix,`Hace ${age/(24*hour)} días`);
    }
  }
  const recorded:InteractionRow={id:"thanks",provider:"app",interaction_type:"email",direction:"outbound",
    occurred_at:new Date(episodeAt+hour).toISOString(),subject:"Editable",metadata:{coach_thank_you_episode:card.id}};
  assert.equal(run(oldClock,[recorded]).pending.length,0);
  assert.equal(run(oldClock,[recorded,recorded]).pending.length,0);
  assert.equal(run(oldClock,[recorded],false).pending.length,1);
  const renewed={...recorded,occurred_at:new Date(oldClock-1000).toISOString(),metadata:{}};
  assert.equal(run(oldClock,[renewed]).pending.length,0);
  assert.equal(run(oldClock,[{...renewed,direction:"unknown"}]).pending.length,1);
  assert.equal(run(oldClock,[{...renewed,occurred_at:new Date(oldClock+1000).toISOString()}]).pending.length,1);
  for(const other of [{...recorded,metadata:{},subject:"Agradecimiento por el café"}, {...recorded,provider:"icalendar"},
    {...recorded,direction:"internal"}, {...recorded,direction:"unknown"}, {...recorded,is_deleted:true},
    {...recorded,metadata:{...recorded.metadata,dismissed:true}}, {...recorded,occurred_at:yesterday},
    {...recorded,metadata:{coach_thank_you_episode:card.id+":other"}}] as InteractionRow[]){
    assert.equal(run(oldClock,[other]).pending.length,1);
  }
  assert.equal(run(oldClock,[],true,new Set([card.id])).pending.length,0);
  snapshot.cycle!.started_at=new Date(episodeAt+1).toISOString();
  assert.equal(run(oldClock).pending.length,0);
});

test("Retoma sorts by the oldest confirmed coffee first within its own group",()=>{
  const contacts=["joven","antiguo","reciente","mas-antiguo"].map(id=>contact(id));
  const {snapshot,coffeeHistory}=fixture(contacts);
  for (let i=0;i<contacts.length;i++) {
    const date=new Date(now-[4,6,8,10][i]*86_400_000).toISOString();
    coffeeHistory.interactions[i].occurred_at=date;
    coffeeHistory.transitions[i].changed_at=date;
  }
  const result=evaluateRecommendations(snapshot,contacts,[],[],now,[],new Set(),true,"follow-up");
  assert.deepEqual(result.week.map(c=>c.contact.id),["antiguo","joven"]);
  assert.deepEqual(result.pending.map(c=>c.contact.id),["mas-antiguo","reciente"]);
});

test("Seguimientos keeps older referrals and weekly overflow reachable",()=>{
  const contacts=Array.from({length:6},(_,i)=>contact("r"+i,"Agradecimiento enviado"));
  const {snapshot}=fixture(contacts);
  const day=86_400_000;
  const referrals=contacts.map((c,i)=>referral("child"+i,c.id,{createdAt:new Date(now-(i===5?15:14)*day).toISOString()}));
  const run=(refs:PlanningReferral[],omit=new Set<string>())=>evaluateRecommendations(snapshot,contacts,refs,[],now,[],omit,true,"follow-up");
  assert.equal(run(referrals).week.length,4);
  assert.deepEqual(run(referrals).pending.map(card=>card.contact.id),["r5","r4"]);
  assert.deepEqual(run(referrals,new Set(["referral:r5:child5"])).pending.map(card=>card.contact.id),["r4"]);
  assert.deepEqual(run(referrals.map((r,i)=>i===5?{...r,referredEmail:"valid@example.com"}:r)).pending.map(card=>card.contact.id),["r4"]);
});

test("Seguimiento keeps time groups first, then orders by type and oldest source",()=>{
  const contacts=[contact("ref-joven","Agradecimiento enviado"),contact("ref-antiguo","Agradecimiento enviado"),
    contact("gracias-critica"),contact("gracias-joven"),contact("gracias-semana"),
    {...contact("radar","Contactado"),is_headhunter:true}];
  const {snapshot,coffeeHistory}=fixture(contacts);
  const ago=(hours:number)=>new Date(now-hours*3_600_000).toISOString();
  for(const [id,age] of [["gracias-critica",40],["gracias-joven",10],["gracias-semana",70]] as const){
    coffeeHistory.interactions.find(r=>r.id==="coffee:"+id)!.occurred_at=ago(age);
    coffeeHistory.transitions.find(r=>r.contact_id===id)!.changed_at=ago(age-1);
  }
  snapshot.opportunities.push({id:"ongoing",stage:"offer_received",situation:"active",result:null,contact_ids:["gracias-joven"],objective_ids:[]});
  const referrals=[referral("r-young","ref-joven",{createdAt:ago(2)}),referral("r-old","ref-antiguo",{createdAt:ago(160)})];
  const radar={id:"radar-proof",interaction_type:"email",occurred_at:ago(40*24),direction:"outbound",subject:null} as const;
  const results=evaluateRecommendations(snapshot,contacts,referrals,[radar],now,[{interaction_id:radar.id,contact_id:"radar"}],new Set(),true,"follow-up");
  assert.deepEqual(results.today.map(r=>[r.kind,r.contact.id,r.urgency.attention]),[
    ["thank","gracias-critica","critical"],["thank","gracias-joven","neutral"]
  ]);
  assert.deepEqual(results.week.map(r=>[r.kind,r.contact.id,r.urgency.attention]),[
    ["referral","ref-antiguo","neutral"],["referral","ref-joven","neutral"],
    ["reconnect","gracias-semana","neutral"],["radar","radar","neutral"]
  ]);
  const [older,newer]=results.week;
  assert.deepEqual([{...older,at:NaN},newer].sort(compareFollowUpRecommendations).map(x=>x.contact.id),["ref-joven","ref-antiguo"]);
});

test("Seguimiento: same-contact Hoy beats Semana; within Semana the oldest referral wins",()=>{
  const contacts=[contact("ambos")];
  const {snapshot,coffeeHistory}=fixture(contacts);
  const old=referral("ref-a","ambos",{createdAt:"2026-12-11T16:00:00Z"});
  const tie=referral("ref-b","ambos",{createdAt:old.createdAt});
  const newer=referral("ref-c","ambos",{createdAt:"2026-12-19T15:00:00Z"});
  const run=(referrals:PlanningReferral[],ordering:"follow-up"|"legacy"="follow-up")=>evaluateRecommendations(snapshot,contacts,referrals,[],now,[],new Set(),true,ordering);
  const recent=run([newer,tie,old]);
  assert.equal(recent.today[0].kind,"thank");
  assert.equal(recent.week.length,0);
  coffeeHistory.interactions[0].occurred_at="2026-12-16T16:00:00Z";
  const newView=run([newer,tie,old]);
  assert.equal(newView.today.length,0);
  assert.deepEqual(newView.week.map(card=>card.kind==="referral"?card.referral.id:null),["ref-a"]);
  const done = { id:"registered-thanks", provider:"app", interaction_type:"email", direction:"outbound",
    occurred_at:new Date(now-1000).toISOString(), subject:"Editable",
    metadata:{coach_thank_you_episode:recent.today[0].id} } as const;
  const resolve=(refs:PlanningReferral[])=>evaluateRecommendations(snapshot,contacts,refs,[done],now,
    [{interaction_id:done.id,contact_id:"ambos"}],new Set(),true,"follow-up");
  assert.deepEqual(resolve([newer,tie,old]).week.map(card=>card.kind==="referral"?card.referral.id:null),["ref-a"]);
  assert.deepEqual(resolve([{...old,referredEmail:"ok@example.com"},tie,newer]).week.map(card=>card.kind==="referral"?card.referral.id:null),["ref-b"]);
  assert.equal(run([]).week[0].kind,"reconnect");
  assert.deepEqual(run([old,newer],"legacy").week.map(card=>card.kind==="referral"?card.referral.id:null),["ref-c"]);
});
