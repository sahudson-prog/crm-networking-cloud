import test from "node:test";
import assert from "node:assert/strict";
import type { ContactRow, InteractionParticipantRow, InteractionRow } from "../lib/readModel.ts";
import type { FirstCoffeeHistory, TrackingSnapshot } from "../lib/trackingModel.ts";
import { planningElapsedLabel, planningRecommendationCopy, planningUrgencyDetail, planningRecommendations as evaluateRecommendations, type PlanningReferral } from "../lib/planningRecommendations.ts";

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
