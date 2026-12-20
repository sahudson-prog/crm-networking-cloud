import assert from "node:assert/strict";
import test from "node:test";
import { planningWeek } from "../lib/planningWeek.ts";
import type { TrackingSnapshot } from "../lib/trackingModel.ts";

test("desde ayer en Santiago, sin duplicar invitados ni mostrar citas canceladas o fuera de rango", () => {
  const event = (id: string, occurred_at: string, metadata = {}) => ({ id, occurred_at, interaction_type: "calendar", metadata });
  const shared: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources"> = {
    as_of: "2026-12-20T02:50:00Z",
    interactions: [event("before", "2026-12-18T02:59:00Z"), event("first", "2026-12-18T03:00:00Z"),
      event("sunday", "2026-12-21T02:30:00Z"), event("next", "2026-12-25T03:00:00Z"), event("cancelled", "2026-12-19T15:00:00Z", {ics_import:{status:"CANCELLED"}}),
      event("day", "2026-12-20"), event("day", "2026-12-20")],
    participants: [{interaction_id:"first",contact_id:"a"},{interaction_id:"first",contact_id:"b"},{interaction_id:"first",contact_id:"a"}],
    sources: []
  };
  const view = planningWeek(shared, "America/Santiago");
  assert.equal(view.count, 3);
  assert.deepEqual(view.days.map(x=>x.key),["2026-12-18","2026-12-19","2026-12-20","2026-12-21","2026-12-22","2026-12-23","2026-12-24"]);
  assert.equal(view.days[1].current, true);
  assert.deepEqual(view.days.map(x=>x.label), ["Vie","Sáb","Dom","Lun","Mar","Mié","Jue"]);
  assert.deepEqual(view.days[0].events[0].contactIds, ["a","b"]);
  assert.deepEqual(view.days[2].events.map(x=>[x.id,x.dayOnly]), [["day",true],["sunday",false]]);
});
test("la ventana avanza exactamente al cambiar la fecha civil, incluso en año nuevo", () => {
  const base = { interactions: [], participants: [], sources: [] };
  const before = planningWeek({ ...base, as_of: "2027-01-01T02:59:59Z" }, "America/Santiago");
  const after = planningWeek({ ...base, as_of: "2027-01-01T03:00:00Z" }, "America/Santiago");
  assert.deepEqual(before.days.map(day => day.key), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"]);
  assert.deepEqual(after.days.map(day => day.key), ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"]);
  assert.equal(after.days.find(day => day.current)?.key, "2027-01-01");
});

test("mobile shows three consecutive visible days and preserves a real Saturday appointment today", () => {
  const shared: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources"> = {
    as_of: "2026-12-19T16:00:00Z",
    interactions: [{id:"today", interaction_type:"calendar", occurred_at:"2026-12-19T18:00:00Z", metadata:{}}],
    participants:[], sources:[]
  };
  const visible = (page:number, showWeekend:boolean, input=shared) =>
    planningWeek(input, "America/Santiago", page, {showWeekend}).days.map(day=>day.key);
  assert.deepEqual(visible(0,false),["2026-12-18","2026-12-19","2026-12-21"]);
  assert.deepEqual(visible(1,false),["2026-12-22","2026-12-23","2026-12-24"]);
  assert.deepEqual(visible(0,true),["2026-12-18","2026-12-19","2026-12-20"]);
  assert.deepEqual(visible(0,false,{...shared,interactions:[]}),["2026-12-18","2026-12-21","2026-12-22"]);
});
