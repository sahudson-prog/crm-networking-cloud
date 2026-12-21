import assert from "node:assert/strict";
import test from "node:test";
import { planningAppointmentOrigin, planningWeek } from "../lib/planningWeek.ts";
import type { TrackingSnapshot } from "../lib/trackingModel.ts";

test("semana civil de lunes a domingo; sin duplicar invitados ni incluir citas canceladas o fuera de semana", () => {
  const event = (id: string, occurred_at: string, metadata = {}) => ({ id, occurred_at, interaction_type: "calendar", metadata });
  const shared: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources"> = {
    as_of: "2026-12-20T02:50:00Z",
    interactions: [event("previous", "2026-12-14T02:59:00Z"), event("first", "2026-12-14T03:00:00Z"),
      event("sunday", "2026-12-21T02:30:00Z"), event("next", "2026-12-21T03:00:00Z"), event("cancelled", "2026-12-19T15:00:00Z", {ics_import:{status:"CANCELLED"}}),
      event("day", "2026-12-20"), event("day", "2026-12-20")],
    participants: [{interaction_id:"first",contact_id:"a"},{interaction_id:"first",contact_id:"b"},{interaction_id:"first",contact_id:"a"}],
    sources: []
  };
  const view = planningWeek(shared, "America/Santiago");
  assert.equal(view.count, 3);
  assert.deepEqual(view.days.map(x=>x.key),["2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-19","2026-12-20"]);
  assert.equal(view.days[5].current, true);
  assert.deepEqual(view.days.map(x=>x.label), ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"]);
  assert.deepEqual(view.days[0].events[0].contactIds, ["a","b"]);
  assert.deepEqual(view.days[6].events.map(x=>[x.id,x.dayOnly]), [["day",true],["sunday",false]]);
  const weekdays = planningWeek(shared, "America/Santiago", 0, false);
  assert.equal(weekdays.count, 1);
  assert.deepEqual(weekdays.days.map(x=>x.key), view.days.slice(0, 5).map(x=>x.key));
  assert.equal(weekdays.days.some(day=>day.current || day.weekend), false);
  assert.equal(planningWeek(shared, "America/Santiago", -1).days[6].events[0].id, "previous");
  assert.equal(planningWeek(shared, "America/Santiago", 1).days[0].events[0].id, "next");
});
test("cambia de semana solo al pasar de domingo a lunes en Chile, incluso al cruzar Año Nuevo", () => {
  const base = { interactions: [], participants: [], sources: [] };
  const before = planningWeek({ ...base, as_of: "2027-01-04T02:59:59Z" }, "America/Santiago");
  const after = planningWeek({ ...base, as_of: "2027-01-04T03:00:00Z" }, "America/Santiago");
  assert.deepEqual(before.days.map(day => day.key), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.deepEqual(after.days.map(day => day.key), ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
  assert.equal(before.days.find(day => day.current)?.key, "2027-01-03");
  assert.equal(after.days.find(day => day.current)?.key, "2027-01-04");
});

test("solo una cita app sin procedencia externa activa permite editar la copia local", () => {
  assert.equal(planningAppointmentOrigin("app", false), "local");
  assert.equal(planningAppointmentOrigin("app", true), "unknown");
  for (const provider of ["shared_calendar", "google", "icalendar"]) {
    assert.equal(planningAppointmentOrigin(provider, false), "external");
    assert.equal(planningAppointmentOrigin(provider, true), "external");
  }
  for (const provider of [null, undefined, "", "unknown"]) {
    assert.equal(planningAppointmentOrigin(provider, false), "unknown");
    assert.equal(planningAppointmentOrigin(provider, true), "unknown");
  }
});
