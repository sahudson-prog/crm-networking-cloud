import { cleanContactCompany, cleanContactRole, joinCompact } from "./format.ts";
import { isCoffeeGoal } from "./planningCoffeeGoals.ts";
import { planningContactChannels } from "./planningRecommendations.ts";
import type { ContactRow } from "./readModel.ts";
import type { TrackingSnapshot } from "./trackingModel.ts";
import { localDateTimeValue } from "./networkingCycleTime.ts";
import { coffeeEligibility, coffeeStates, excludedFromTracking } from "./trackingModel.ts";
import { evidenceInstant } from "./gamificationModel.ts";
import { planningFutureCoffeeEvidence, type LinkedPlanningReferral } from "./planningFutureCoffee.ts";

export type FutureCoffeeInvite = ReturnType<typeof planningContactChannels> & {
  id: string; contact: ContactRow; tier: 1 | 2 | 3 | 4;
  reason: string; age: number | null; deficit: number | null; referredBy?: { id: string; name: string };
};
const defaultLimit = 5;
const day = 86_400_000;

/** Evidence-based first or next café. Unknown input is not an empty recommendation set. */
export function planningFutureInvites(input: {
  snapshot: TrackingSnapshot; now: number; contacts: readonly ContactRow[]; includeAll?: boolean;
  interactions: readonly import("./readModel.ts").InteractionRow[];
  referrals: readonly LinkedPlanningReferral[] | null; eligibleContactIds?: ReadonlySet<string> | null; eligibleObjectiveIds?: ReadonlySet<string> | null; commitments: ReadonlySet<string>; omitted: ReadonlySet<string>; shownThreeDays: ReadonlySet<string>;
}): FutureCoffeeInvite[] | null {
  const { snapshot, contacts, now, commitments, omitted, shownThreeDays } = input;
  const future = planningFutureCoffeeEvidence(snapshot, now);
  if (!future || !snapshot.coffeeHistory || !input.referrals) return null;
  if (!snapshot.cycle) return [];
  if (!snapshot.cycle.started_at || Date.parse(snapshot.cycle.started_at) > now) return null;
  const cycle = snapshot.cycle, history = snapshot.coffeeHistory, zone = cycle.timezone_name || "America/Santiago";
  const ordinal = (at: number) => Date.parse(localDateTimeValue(new Date(at), zone).slice(0, 10)) / day;
  const today = ordinal(now), tracked = new Map(snapshot.contacts.map(contact => [contact.id, contact]));
  const channelsByEvent = new Map(input.interactions.map(row => [row.id, row]));
  const events = new Map(history.interactions.map(row => [row.id, row]));
  const sources = new Map<string, TrackingSnapshot["sources"]>();
  for (const source of history.sources) {
    const list = sources.get(source.interaction_id) ?? [];
    list.push(source);
    sources.set(source.interaction_id, list);
  }
  const proof = new Map<string, number>(), anyCommunication = new Set<string>(), uncertain = new Map<string, number>();
  for (const link of history.participants) {
    const trackedContact = tracked.get(link.contact_id);
    const item = events.get(link.interaction_id);
    if (!trackedContact || !item || excludedFromTracking(item, sources.get(item.id) ?? [])) continue;
    const at = item.occurred_at ? evidenceInstant(item.occurred_at, zone) : NaN;
    if (at > now) continue;
    const typed = channelsByEvent.get(item.id);
    const communication = ["email", "message", "call"].includes(item.interaction_type) && typed?.direction !== "internal";
    const coffee = coffeeStates.has(trackedContact.networking_status) && link.is_coffee_date === true
      && coffeeEligibility(item, sources.get(item.id) ?? []) === "valid";
    if (!communication && !coffee) continue;
    anyCommunication.add(link.contact_id);
    if (!Number.isFinite(at)) { uncertain.set(link.contact_id, Infinity); continue; }
    if (coffee || typed?.direction === "inbound" || typed?.direction === "outbound") {
      proof.set(link.contact_id, Math.max(at, proof.get(link.contact_id) ?? -Infinity));
    } else {
      uncertain.set(link.contact_id, Math.max(at, uncertain.get(link.contact_id) ?? -Infinity));
    }
  }
  const created = new Map<string, number>();
  const pastCafes = new Set<string>();
  const priorContactState = new Set<string>();
  for (const row of history.transitions) {
    if (!row.contact_id) continue;
    if (["Contactado", "Agendado"].includes(row.next_status) || ["Contactado", "Agendado"].includes(row.previous_status ?? "")) priorContactState.add(row.contact_id);
    if (coffeeStates.has(row.next_status) || coffeeStates.has(row.previous_status ?? "")) pastCafes.add(row.contact_id);
    if (row.event_kind !== "initialized") continue;
    const at = Date.parse(row.changed_at);
    if (Number.isFinite(at) && at <= now) created.set(row.contact_id, Math.min(at, created.get(row.contact_id) ?? Infinity));
  }
  const priorities = new Map(snapshot.priorities.filter(row => ["INDUSTRY", "COMPANY", "ROLE"].includes(row.objective_type)).map(row => [row.id, row]));
  const assigned = new Map<string, Set<string>>(), progressed = new Map<string, Set<string>>();
  for (const { contact_id, objective_id } of snapshot.assignments) {
    const member = tracked.get(contact_id);
    if (!priorities.has(objective_id) || !member) continue;
    const uses = assigned.get(contact_id) ?? new Set<string>();
    uses.add(objective_id);
    assigned.set(contact_id, uses);
    if (!member.networking_focus || !coffeeStates.has(member.networking_status)) continue;
    const coffees = progressed.get(objective_id) ?? new Set<string>();
    coffees.add(contact_id);
    progressed.set(objective_id, coffees);
  }
  function contextualPriority(contactId: string) {
    return [...(assigned.get(contactId) ?? [])].flatMap(id => {
      if (input.eligibleObjectiveIds && !input.eligibleObjectiveIds.has(id)) return [];
      const row = priorities.get(id)!;
      if (!isCoffeeGoal(row.coffee_goal)) return [];
      const missing = row.coffee_goal - (progressed.get(id)?.size ?? 0);
      return missing > 0 ? [{ id, title: row.objective_name, missing }] : [];
    }).sort((a, b) => b.missing - a.missing || a.id.localeCompare(b.id))[0];
  }
  const contactNames = new Map(contacts.filter(c => c.is_active).map(c => [c.id, c.display_name.trim()]));
  const registered = new Map<string, { referrer: string; referrerId: string; age: number | null; id: string }>();
  for (const relation of input.referrals) {
    const referrer = contactNames.get(relation.referredByContactId);
    if (!referrer || relation.linkedContactId === relation.referredByContactId) continue;
    const at = Date.parse(relation.createdAt);
    const age = Number.isFinite(at) && at <= now ? today - ordinal(at) : null;
    const current = registered.get(relation.linkedContactId);
    if (!current || (age ?? -1) > (current.age ?? -1) || (age === current.age && relation.id < current.id)) {
      registered.set(relation.linkedContactId, { referrer, referrerId: relation.referredByContactId, age, id: relation.id });
    }
  }
  const invites: FutureCoffeeInvite[] = [];
  for (const contact of contacts) {
    if (input.eligibleContactIds && !input.eligibleContactIds.has(contact.id)) continue;
    const current = tracked.get(contact.id);
    if (!contact.is_active || !current || !contact.display_name.trim()
      || contact.is_headhunter || current.is_headhunter || current.networking_status !== contact.networking_status
      || !["Pendiente", "Contactado"].includes(current.networking_status) || pastCafes.has(contact.id)
      || future.noInvite.has(contact.id) || commitments.has(contact.id)) continue;
    const id = "invite:" + cycle.id + ":" + contact.id;
    if (omitted.has(id) || shownThreeDays.has(id)) continue;
    const channels = planningContactChannels(contact);
    if (!channels.email && !channels.whatsapp) continue;
    const historyAt = proof.get(contact.id);
    const days = historyAt === undefined || (uncertain.get(contact.id) ?? -Infinity) > historyAt ? null : today - ordinal(historyAt);
    const priority = contextualPriority(contact.id);
    const hasPriorities = priorities.size > 0;
    const context = joinCompact([cleanContactRole(contact.role), cleanContactCompany(contact.company)]);
    const linked = registered.get(contact.id);
    const referredBy = linked ? { id: linked.referrerId, name: linked.referrer } : undefined;
    if (linked && current.networking_status === "Pendiente" && !anyCommunication.has(contact.id) && !priorContactState.has(contact.id)) {
      invites.push({ id, contact, ...channels, referredBy, tier: 1,
        reason: linked.referrer + " te recomendó hablar con " + contact.display_name.trim() + ".",
        age: linked.age, deficit: null });
    } else if (days !== null && (priority || !hasPriorities)) {
      const reason = priority
        ? "Ya hay un contacto registrado y " + priority.title + " sigue bajo su meta."
        : "Ya hay un contacto registrado. Puedes retomarla con un café.";
      invites.push({ id, contact, ...channels, referredBy, tier: 2, reason, age: days, deficit: priority?.missing ?? null });
    } else if (days !== null && days > 60 && !priority) {
      invites.push({ id, contact, ...channels, referredBy, tier: 3, reason: "Hace " + days + " días fue el último contacto registrado.",
        age: days, deficit: null });
    } else if (current.networking_status === "Pendiente" && !anyCommunication.has(contact.id) && !priorContactState.has(contact.id) && (priority || context)) {
      const added = created.get(contact.id);
      const reason = priority ? "Está en " + priority.title + " y no hay un primer contacto registrado."
        : "No hay un primer contacto registrado. Puedes invitarle a conversar.";
      invites.push({ id, contact, ...channels, referredBy, tier: 4, reason,
        age: added === undefined ? null : today - ordinal(added), deficit: priority?.missing ?? null });
    }
  }
  const ranked = invites.sort((a, b) => a.tier - b.tier || (b.deficit ?? 0) - (a.deficit ?? 0)
    || (b.age ?? -1) - (a.age ?? -1) || a.id.localeCompare(b.id));
  return input.includeAll ? ranked : ranked.slice(0, defaultLimit);
}
