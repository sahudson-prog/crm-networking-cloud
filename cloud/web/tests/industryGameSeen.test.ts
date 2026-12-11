import assert from "node:assert/strict";
import test from "node:test";
import { buildIndustryRound } from "../lib/industryReviewSession.ts";
import type { CardContact } from "../lib/industryReview.ts";

const row = (i: number, answer: "yes" | "no" | null = null): CardContact => ({
  id: String(i), display_name: "Ficticio " + i, company: "", role: "",
  networking_status: "Pendiente", networking_focus: true, is_active: true,
  industries_reviewed_at: null, activity: {count:0,latest:null}, hasPriority:false,
  answers: { industry: answer },
});
test("persisted seen history puts all 17 unseen first, then fills with pending in their original order", () => {
  const contacts = Array.from({length:37},(_,i)=>row(i));
  contacts[1] = row(1,"no"); // only No, still pending
  contacts[3] = row(3,"no"); // Mantener leaves the same state
  contacts[2] = row(2,"yes"); // saved link, never eligible
  contacts[4] = {...row(4), networking_focus:false};
  contacts[5] = {...row(5), industries_reviewed_at:"2026-12-09T00:00:00Z"};
  const fromLastSession = new Set(contacts.slice(0,20).map(c=>c.id));
  const reopened = buildIndustryRound(contacts, fromLastSession);
  assert.deepEqual(reopened.map(c=>c.id),[...contacts.slice(20).map(c=>c.id),"0","1","3"]);
  assert.equal(new Set(reopened.map(c=>c.id)).size,20);
});
test("show 20 unseen in a new session while enough remain", () => {
  const contacts = Array.from({length:42},(_,i)=>row(i));
  const seen = new Set(contacts.slice(0,20).map(c=>c.id));
  assert.deepEqual(buildIndustryRound(contacts,seen).map(c=>c.id),contacts.slice(20,40).map(c=>c.id));
});
