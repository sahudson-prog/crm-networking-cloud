import { evidenceInstant } from "./gamificationModel.ts";
import { localDateTimeValue } from "./networkingCycleTime.ts";
import { shiftWeekDay } from "./planningWeek.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

export type LinkedPlanningReferral = { id: string; linkedContactId: string; referredByContactId: string; createdAt: string };

/** Complete user-owned evidence, not the calendar's visible dates or the partial cycle RPC feed. */
export function planningFutureCoffeeEvidence(snapshot: TrackingSnapshot, now: number) {
  const history = snapshot.coffeeHistory;
  if (!history || snapshot.coffeeHistoryError || !Number.isFinite(now)) return null;
  const zone = snapshot.cycle?.timezone_name || "America/Santiago";
  let today: string;
  try { today = localDateTimeValue(new Date(now), zone).slice(0, 10); } catch { return null; }
  const statuses = new Map(snapshot.contacts.map(contact => [contact.id, contact.networking_status]));
  const sources = new Map<string, TrackingSnapshot["sources"]>();
  const noInvite = new Set(snapshot.contacts.filter(contact => contact.networking_status === "Agendado").map(contact => contact.id));
  const confirmedPeople = new Set<string>();
  const candidatesByPerson = new Map<string, Set<string>>();
  for (const source of history.sources) {
    const list = sources.get(source.interaction_id) ?? [];
    list.push(source);
    sources.set(source.interaction_id, list);
  }
  const events = new Map<string, { at: number | null; contactIds: Set<string> }>();
  const mark = (id: string, at: number | null) => events.set(id, { at, contactIds: new Set() });
  for (const item of history.interactions) {
    if (coffeeEligibility(item, sources.get(item.id) ?? []) !== "valid") continue;
    const raw = item.occurred_at;
    // Missing/ambiguous times cannot confirm a future appointment, but also
    // cannot prove the person is available to invite.
    if (!raw) { mark(item.id, null); continue; }
    const time = evidenceInstant(raw, zone);
    if (!Number.isFinite(time)) { mark(item.id, null); continue; }
    const info = item.metadata?.ics_import as { allDay?: boolean; status?: string | null } | undefined;
    const timed = !info?.allDay && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(raw);
    const localDay = localDateTimeValue(new Date(time), zone).slice(0, 10);
    if (!(timed ? time > now : localDay >= today)) continue;
    const confirmedTime = timed && info?.status?.toUpperCase() !== "TENTATIVE";
    mark(item.id, confirmedTime ? time : null);
  }
  for (const link of history.participants) {
    const status = statuses.get(link.contact_id);
    const event = events.get(link.interaction_id);
    if (!status || !event) continue;
    noInvite.add(link.contact_id);
    event.contactIds.add(link.contact_id);
    if (status === "Agendado") {
      const candidates = candidatesByPerson.get(link.contact_id) ?? new Set<string>();
      candidates.add(link.interaction_id);
      candidatesByPerson.set(link.contact_id, candidates);
    }
  }
  // The explicit is_coffee_date writer accepts only a past meeting after
  // the user confirmed the coffee. For a future appointment, Agendado plus
  // an unequivocal timed link is the strongest available evidence.
  const scheduled = new Map<string, { id: string; at: number; contactIds: Set<string> }>();
  let unresolved = 0;
  for (const [person, status] of statuses) {
    if (status !== "Agendado") continue;
    const choices = candidatesByPerson.get(person);
    if (choices?.size !== 1) { unresolved++; continue; }
    const [id] = choices;
    const event = events.get(id);
    if (event?.at == null) { unresolved++; continue; }
    confirmedPeople.add(person);
    scheduled.set(id, { id, at: event.at, contactIds: event.contactIds });
  }
  const priorityIds = new Set(snapshot.priorities.map(priority => priority.id));
  const confirmedByPriority = new Map<string, Set<string>>();
  for (const row of snapshot.assignments) {
    if (!priorityIds.has(row.objective_id) || !confirmedPeople.has(row.contact_id)) continue;
    const matched = confirmedByPriority.get(row.objective_id) ?? new Set<string>();
    matched.add(row.contact_id);
    confirmedByPriority.set(row.objective_id, matched);
  }
  return { noInvite, confirmedByPriority, unresolved, scheduled: [...scheduled.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)) };
}

/** A weekly goal must not fall simply because a confirmed appointment has started. */
export function planningWeekFutureCoffeeCount(snapshot: TrackingSnapshot, monday: string): number | null {
  const history = snapshot.coffeeHistory;
  const zone = snapshot.cycle?.timezone_name || "America/Santiago";
  const now = Date.parse(snapshot.as_of);
  const from = evidenceInstant(monday, zone), to = evidenceInstant(shiftWeekDay(monday, 7), zone);
  if (!history || snapshot.coffeeHistoryError || ![now, from, to].every(Number.isFinite)) return null;
  const ids = new Set<string>();
  if (now < to) {
    // For the open week use its start as the stable boundary, while later
    // weeks use the existing upcoming evidence. No second, looser matcher.
    const scheduled = planningFutureCoffeeEvidence(snapshot, Math.min(now, from - 1));
    if (!scheduled) return null;
    for (const event of scheduled.scheduled) if (event.at >= from && event.at < to) ids.add(event.id);
  }
  // Completed weeks need an explicit choice of the coffee date; today's
  // contact status is not evidence that an arbitrary past calendar row was a coffee.
  const active = new Set(snapshot.contacts.map(person => person.id));
  const selected = new Set(history.participants.filter(row => row.is_coffee_date === true && active.has(row.contact_id)).map(row => row.interaction_id));
  if (!selected.size) return ids.size;
  const sources = new Map<string, TrackingSnapshot["sources"]>();
  for (const source of history.sources) if (selected.has(source.interaction_id)) {
    const list = sources.get(source.interaction_id) ?? [];
    list.push(source);
    sources.set(source.interaction_id, list);
  }
  for (const event of history.interactions) {
    const date = event.occurred_at;
    if (!selected.has(event.id) || !date || !/^\d{4}-\d{2}-\d{2}T/i.test(date)
      || coffeeEligibility(event, sources.get(event.id) ?? []) !== "valid") continue;
    const info = event.metadata?.ics_import as { allDay?: boolean; status?: string | null } | undefined;
    if (info?.allDay || info?.status?.toUpperCase() === "TENTATIVE") continue;
    const time = evidenceInstant(date, zone);
    if (time < now && time >= from && time < to) ids.add(event.id);
  }
  return ids.size;
}
