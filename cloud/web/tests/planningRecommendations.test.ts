import test from "node:test";
import assert from "node:assert/strict";
import type { ContactRow, InteractionParticipantRow, InteractionRow } from "../lib/readModel.ts";
import type { FirstCoffeeHistory, TrackingSnapshot } from "../lib/trackingModel.ts";
import { planningRecommendationCopy, referralMatchEvidence, planningRecommendations as evaluateRecommendations, type PlanningReferral } from "../lib/planningRecommendations.ts";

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
  referredEmail: id + "@example.com", referredPhone: "", notes: "", status: "active", createdAt: yesterday,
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

test("referrals are grouped, close independently, and respect matching by usable channels", () => {
  const a = contact("intro", "Agradecimiento enviado"), b = contact("target", "Contactado");
  const contacts = [a,b];
  const { snapshot } = fixture(contacts);
  const first = referral("1", a.id, {referredEmail: "TARGET@example.com"});
  const second = referral("2", a.id);
  let items = planningRecommendations(snapshot, contacts, [first,second], [], now).week;
  assert.equal(items.length, 1);
  assert.equal(items[0].kind === "referral" && items[0].count, 2);
  assert.equal(items[0].kind === "referral" && items[0].matchId, b.id);
  items = planningRecommendations(snapshot, contacts, [{...first,linkedContactId:b.id},second], [], now).week;
  assert.equal(items[0].kind === "referral" && items[0].referral.id, second.id);
  const duplicate = {...b,id:"another"};
  assert.equal(planningRecommendations(snapshot, [...contacts,duplicate], [first], [], now).week.length, 0);
  assert.equal(planningRecommendations(snapshot, contacts, [{...first,referredEmail:"not an email"}], [], now).week.length, 0);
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

test("coffee recommendation message explains the action and context without displaying a deadline", () => {
  const a = contact("one");
  const snapshot = fixture([a]).snapshot;
  const card = planningRecommendations(snapshot, [a], [], [], now).today[0];
  assert.equal(planningRecommendationCopy(card), "Agradece a Antonia el café mientras la conversación sigue fresca.");
});

test("referral copy gives the reason to act and reveals only the field that matched", () => {
  const a = contact("intro", "Agradecimiento enviado"), b = contact("target", "Contactado");
  const contacts = [a, b];
  const snapshot = fixture(contacts).snapshot;
  const first = referral("1", a.id, {referredName: "Isidora Mella Rojas", referredEmail: "target@example.com", referredPhone: "+56900000000"});
  const [card] = planningRecommendations(snapshot, contacts, [first], [], now).week;
  assert.equal(planningRecommendationCopy(card), "Suma a Isidora Mella Rojas a tu red para escribirle mencionando la recomendación de Antonia.");
  assert.equal(planningRecommendationCopy(card, true), "Revisa si Isidora Mella Rojas ya está en tu red para no duplicar el contacto.");
  assert.deepEqual(referralMatchEvidence(first, b), { email: "target@example.com", phone: undefined });
  assert.deepEqual(referralMatchEvidence(first, {...b, contact_emails: [], contact_phones: [{phone: "+56900000000"}]}),
    { email: undefined, phone: "+56900000000" });
  const [grouped] = planningRecommendations(snapshot, contacts, [first, referral("2", a.id)], [], now).week;
  assert.equal(planningRecommendationCopy(grouped), "De las 2 personas que te recomendó Antonia, puedes sumar a Isidora Mella Rojas a tu red.");
});

test("the same coffee recommendation naturally moves from today to week and expires", () => {
  const contacts = [contact("one")];
  const { snapshot } = fixture(contacts);
  const time = Date.parse(yesterday);
  const hour = 3_600_000;
  const result = (elapsed: number) => planningRecommendations(snapshot, contacts, [], [], time + elapsed);
  const today = result(48 * hour).today[0];
  assert.deepEqual(today.urgency, { level: "today", reason: "fresh_coffee" });
  const later = result(48 * hour + 1);
  assert.equal(later.today.length, 0);
  assert.equal(later.week[0].id, today.id);
  assert.equal(later.week[0].importance.level, "base");
  assert.equal(planningRecommendationCopy(later.week[0]), "Agradece a Antonia el café retomando algo de lo que conversaron.");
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

test("a ready referral replaces a late coffee follow-up without filling both slots", () => {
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
