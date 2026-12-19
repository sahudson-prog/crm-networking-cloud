import test from "node:test";
import assert from "node:assert/strict";
import type { ContactRow, InteractionParticipantRow, InteractionRow } from "../lib/readModel.ts";
import type { FirstCoffeeHistory, TrackingSnapshot } from "../lib/trackingModel.ts";
import { planningRecommendationReason, planningRecommendations as evaluateRecommendations, type PlanningReferral } from "../lib/planningRecommendations.ts";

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

test("recommendation copy explains the evidence and the action without asserting that thanks were not sent", () => {
  const a = contact("one");
  const card = planningRecommendations(fixture([a]).snapshot, [a], [], [], now).today[0];
  const copy = planningRecommendationReason(card, () => "18 dic.");
  assert.match(copy, /Tuviste un café el 18 dic/);
  assert.match(copy, /Si aún no agradeciste, escríbele mientras la conversación está fresca/);
  assert.match(copy, /Si ya lo hiciste, regístralo/);
});

test("referral copy explains linking, grouping and why a duplicate check is needed", () => {
  const a = contact("intro", "Agradecimiento enviado");
  const b = contact("target", "Contactado");
  const contacts = [a, b];
  const snapshot = fixture(contacts).snapshot;
  const first = referral("1", a.id, {referredName: "Isidora Mella Rojas", referredEmail: "target@example.com"});
  const [card] = planningRecommendations(snapshot, contacts, [first], [], now).week;
  assert.match(planningRecommendationReason(card, () => ""), /Isidora Mella Rojas.*aún no has vinculado.*Crea o vincula su ficha.*quién te lo recomendó/);
  assert.match(planningRecommendationReason(card, () => "", true), /correo o teléfono.*Isidora Mella Rojas.*Confirma si es la misma persona para mantener su historial en una sola ficha/);
  const [grouped] = planningRecommendations(snapshot, contacts, [first, referral("2", a.id)], [], now).week;
  assert.match(planningRecommendationReason(grouped, () => ""), /2 referidos con datos de contacto sin vincular.*Empieza por Isidora Mella Rojas/);
});
