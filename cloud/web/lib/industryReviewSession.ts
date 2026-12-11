import { disposition, type Answer, type CardContact, type ReviewObjective } from "./industryReview.ts";

export type IndustrySnapshot = { contacts: CardContact[]; industries: ReviewObjective[]; seenIds?: string[] };
export type IndustryChange =
  | { kind: "answer"; industryId: string; value: Exclude<Answer, null> }
  | { kind: "keep" | "remove" };
export type IndustryReceipt = { before: CardContact; after: CardContact; token: string };
export interface IndustryStore {
  read(): Promise<IndustrySnapshot>;
  markSeen?(contactId: string): Promise<void>;
  save(contactId: string, change: IndustryChange): Promise<IndustryReceipt>;
  undo(receipt: IndustryReceipt): Promise<CardContact>;
}

export function buildIndustryRound(rows: readonly CardContact[], seen: ReadonlySet<string>, size = 20) {
  // Preserve the existing priority order within each group.
  const fresh: CardContact[] = [], deferred: CardContact[] = [];
  for (const row of rows) {
    const phase = disposition(row);
    if (phase === "pending" || phase === "focus") (seen.has(row.id) ? deferred : fresh).push(row);
  }
  return [...fresh, ...deferred].slice(0, size);
}

export function firstUnanswered(contact: CardContact, industries: readonly ReviewObjective[]) {
  return industries.findIndex(industry => contact.answers[industry.id] === null);
}

export function nextInSession(contacts: readonly CardContact[], from: number) {
  for (let i = from + 1; i < contacts.length; i++) {
    const phase = disposition(contacts[i]);
    if (phase === "pending" || phase === "focus") return i;
  }
  return contacts.length;
}

export function mergeSavedContact(contacts: readonly CardContact[], saved: CardContact) {
  return contacts.map(contact => contact.id === saved.id ? saved : contact);
}

export function summarizeIndustrySession(receipts: readonly IndustryReceipt[]) {
  if (!receipts.length) return { resolved: 0, assigned: 0, removed: 0 };
  const contacts = new Map<string, { before: CardContact; after: CardContact }>();
  for (const receipt of receipts) {
    const start = contacts.get(receipt.after.id)?.before ?? receipt.before;
    contacts.set(receipt.after.id, { before: start, after: receipt.after });
  }
  let resolved = 0, assigned = 0, removed = 0;
  for (const { before, after } of contacts.values()) {
    if (["resolved", "removed"].includes(disposition(after))) resolved++;
    if (before.networking_focus && !after.networking_focus) removed++;
    for (const [id, answer] of Object.entries(after.answers)) {
      if (answer === "yes" && before.answers[id] !== "yes") assigned++;
    }
  }
  return { resolved, assigned, removed };
}

// Only existing official writes leave session memory. Changing a previous Yes
// to No retracts its Industry link; marking an unanswered card No never writes.
export function requiresIndustryWrite(row: CardContact, change: IndustryChange) {
  if (change.kind !== "answer") return change.kind === "remove";
  const previous = row.answers[change.industryId];
  return previous !== change.value && (change.value === "yes" || previous === "yes");
}

export function applyIndustryChange(row: CardContact, change: IndustryChange) {
  if (!row.networking_focus) throw Error("industry_contact_not_in_focus");
  if (change.kind === "answer") {
    if (!Object.hasOwn(row.answers, change.industryId)) throw Error("industry_missing");
    return {...row, answers: {...row.answers, [change.industryId]: change.value}};
  }
  if (disposition(row) !== "focus") throw Error("industry_review_incomplete");
  if (change.kind === "remove") return {...row, networking_focus: false};
  return {...row}; // Mantener aplaza la decisión; no toca el foco ni la fecha.
}
