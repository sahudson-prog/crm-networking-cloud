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
