import test from "node:test";
import assert from "node:assert/strict";
import { buildTracking, defaultTrackingFilters, type TrackingFilters, type TrackingSnapshot } from "../lib/trackingModel.ts";
import { freshnessLabel, hasCoffeeGoals, isCoffeeGoal, planningPriorities } from "../lib/planningCoffeeGoals.ts";
import { planningDevelopmentBands } from "../lib/planningCoffeeGoals.ts";
import { devOrigin, prodOrigin } from "../lib/sharedCalendarEnvironment.ts";
import { coffee, trackingFixture } from "./trackingFixtures.ts";

function fixture() {
  const s = trackingFixture();
  s.priorities.forEach(p => Object.assign(p, { coffee_goal: 20, coffee_goal_version: s.as_of, coffee_goal_editable: true }));
  s.coffeeHistory = { interactions: s.interactions, participants: s.participants, sources: s.sources, transitions: [] };
  return s;
}

function cards(s: TrackingSnapshot, filters: TrackingFilters = defaultTrackingFilters) {
  const model = buildTracking(s, filters);
  assert.equal(model.state, "ready");
  return planningPriorities(model, s);
}

test("same N as tracking: priority membership, focus, HH, archived types, no inference from past events", () => {
  const s = fixture();
  s.priorities.push({ ...s.priorities[0], id: "f", objective_type: "FUNCTION" });
  s.assignments.push(s.assignments[0], { contact_id: "c", objective_id: "p" });
  s.contacts[2].networking_status = "Agradecimiento enviado";
  s.contacts[2].networking_focus = false;
  s.contacts[0].is_headhunter = true;
  coffee(s, "1", "2026-10-25T10:00:00Z", "b");
  coffee(s, "2", "2026-10-29T10:00:00Z", "c");
  assert.deepEqual(cards(s).map(p => [p.id,p.coffeeCount,p.medianDays]), [["p",1,null],["q",1,null]]);
  for (const headhunters of ["only", "exclude", "all"] as const) {
    const filters = { ...defaultTrackingFilters, priorityIds: ["p"], headhunters };
    assert.deepEqual(cards(s,filters).map(p => [p.id,p.coffeeCount]), [["p",headhunters === "exclude" ? 0 : 1]]);
  }
});

test("one last interaction per eligible person, even median and HH unit scoped to each priority", () => {
  const s = fixture();
  s.contacts[1].networking_status = "Agradecimiento enviado";
  s.companies = [{ id: "hh", displayName: "HH", normalizedName: "hh", domains: [] }];
  s.contacts.forEach(c => { c.is_headhunter = true; c.company = "HH"; });
  coffee(s, "old", "2026-09-01T12:00:00Z");
  coffee(s, "a", "2026-10-21T12:00:00Z", "a", "call");
  coffee(s, "b", "2026-10-24T12:00:00Z", "b", "message");
  s.participants.push(s.participants[1]);
  assert.deepEqual(cards(s).map(p => [p.id,p.coffeeCount,p.medianDays]), [["p",1,9],["q",2,7.5]]);
  const grouped = cards(s, { ...defaultTrackingFilters, groupHeadhunters: true });
  assert.deepEqual(grouped.map(p => [p.id,p.coffeeCount,p.medianDays]), [["p",1,9],["q",1,6]]);
});

test("all history, including before cycle; invalid, future, withdrawn, cancelled and dismissed have no weight", () => {
  const s = fixture();
  s.cycle!.started_at = "2026-10-28T12:00:00Z";
  s.contacts[1].networking_status = "Cita concretada";
  coffee(s,"valid","2026-10-14T16:00:00Z","a","email");
  for (const id of ["deleted","dismissed","tombstone","source","status","method"]) coffee(s,id,"2026-10-29T12:00:00Z");
  s.interactions[1].metadata.deleted = true;
  s.interactions[2].metadata.dismissed = true;
  s.interactions[3].is_deleted = true;
  s.sources[4].sync_status = "deleted_at_source";
  s.interactions[5].metadata.ics_import!.status = "CANCELLED";
  s.interactions[6].metadata.ics_import!.method = "CANCEL";
  for (const [i,date] of ["bad","2026-09-31T12:00:00Z","2026-10-30T16:00:00.000001Z","2026-11-02T13:00:00Z"].entries())
    coffee(s,"bad"+i,date,"a","call");
  assert.deepEqual(cards(s).map(p => p.medianDays),[16,16]);
  s.coffeeHistoryError = true;
  assert.deepEqual(cards(s).map(p => p.medianDays),[null,null]);
  delete s.coffeeHistory;
  assert.equal(cards(s)[0].medianDays,null);
});

test("Chile civil days, local midnight and DST", () => {
  const s = fixture();
  s.as_of = "2026-09-06T04:02:00Z";
  coffee(s, "1", "2026-09-06T03:59:00Z", "a", "manual");
  assert.equal(cards(s)[0].medianDays, 1);
  coffee(s, "2", "2026-09-06T04:01:00Z", "a", "message");
  assert.equal(cards(s)[0].medianDays, 0);
});

test("zero and null are not an absent column, over-target ratios are ranked without a cap, ties stable", () => {
  const s = fixture();
  assert.equal(hasCoffeeGoals(trackingFixture().priorities),false);
  s.priorities[0].coffee_goal = 0;
  s.priorities[1].coffee_goal = null;
  assert.equal(hasCoffeeGoals(s.priorities),true);
  assert.deepEqual(cards(s).map(p => [p.id,p.goal,p.coverage]),[["p",null,0],["q",null,0]]);
  s.priorities.forEach(p => { p.coffee_goal = 1; });
  s.contacts[1].networking_status = "Cita concretada";
  assert.deepEqual(cards(s).map(p => [p.id,p.coverage]),[["p",1],["q",2]]);
  for(const value of [0,-1,1.25,1000,null,NaN,"20"]) assert.equal(isCoffeeGoal(value),false);
  for(const value of [1,20,999]) assert.equal(isCoffeeGoal(value),true);
});

test("no production thresholds and no invented age; illustrative bands only with explicit values", () => {
  const bands = { cooling: 60, cold: 120 };
  assert.equal(freshnessLabel(70), null);
  assert.equal(freshnessLabel(null, bands), null);
  assert.deepEqual([6,9,16,59,60,88,119,120,145].map(n=>freshnessLabel(n,bands)),
    ["Al día","Al día","Al día","Al día","Enfriando","Enfriando","Enfriando","Frío","Frío"]);
});

test("trial freshness bands are limited to a development runtime on the exact DEV backend", () => {
  assert.deepEqual(planningDevelopmentBands("development", devOrigin), {cooling:60,cold:120});
  assert.equal(planningDevelopmentBands("production",devOrigin), undefined);
  assert.equal(planningDevelopmentBands("development",prodOrigin), undefined);
  assert.equal(planningDevelopmentBands("development",undefined), undefined);
  assert.equal(planningDevelopmentBands("development",devOrigin + ".example"), undefined);
});
