import test from "node:test";
import assert from "node:assert/strict";
import { buildRecentCards, recentDayKey, recentWindow } from "../lib/recentContacts.ts";

const monday = recentWindow(new Date("2026-12-14T15:00:00Z"));
const event = (id: string, at: string, contacts: string[]) => ({
  id, occurred_at: at, interaction_type: "calendar", direction: null,
  contact_participants: contacts.map(id => ({contact: {id, display_name:id, networking_status:"Agendado", is_active:id !== "inactive"}}))
});
test("horizon uses Santiago civil days and skips weekend when counting", () => {
  assert.equal(recentDayKey(new Date("2026-12-14T02:59:00Z")), "2026-12-13");
  assert.equal(monday.first, "2026-12-10");
  assert.equal(monday.last, "2026-12-16");
  const friday = recentWindow(new Date("2026-12-11T15:00:00Z"));
  assert.equal(friday.last, "2026-12-15");
});
test("deduplicates per contact, chooses most future and excludes inactive and outside-window rows", () => {
  const rows = buildRecentCards([
    event("a","2026-12-10T03:00:00Z",["Z"]),
    event("b","2026-12-17T03:00:00Z",["outside"]),
    event("c","2026-12-16T20:00:00Z",["Z","B","inactive"]),
    event("d","2026-12-12T20:00:00Z",["weekend"]),
    event("e","2026-12-10T02:59:00Z",["before"]),
    event("f","2026-12-14T11:00:00Z",["C"]),
  ],monday);
  assert.deepEqual(rows.map(row=>row.id),["B","Z","C"]);
  assert.equal(rows.find(row=>row.id==="Z")?.at,"2026-12-16T20:00:00Z");
});
