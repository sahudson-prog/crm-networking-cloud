import { cleanContactCompany, cleanContactRole, joinCompact } from "./format.ts";
import { isCoffeeGoal } from "./planningCoffeeGoals.ts";
import { planningContactChannels } from "./planningRecommendations.ts";
import type { ContactRow } from "./readModel.ts";
import type { TrackingSnapshot } from "./trackingModel.ts";
import { localDateTimeValue } from "./networkingCycleTime.ts";
import { buildTracking, coffeeEligibility, coffeeStates, excludedFromTracking } from "./trackingModel.ts";
import { evidenceInstant } from "./gamificationModel.ts";
import { planningFutureCoffeeEvidence, type LinkedPlanningReferral } from "./planningFutureCoffee.ts";

export type FutureCoffeeInvite = ReturnType<typeof planningContactChannels> & {
  id: string; contact: ContactRow; tier: 1 | 2 | 3 | 4;
  reason: string; age: number | null; deficit: number | null; referredBy?: { id: string; name: string };
};
const defaultLimit = 5;
const day = 86_400_000;
type ReferralEvidence = { referrer: string; referrerId: string; at: number | null; age: number | null; id: string };
type RankedCandidate = Omit<FutureCoffeeInvite, "tier" | "reason" | "age" | "deficit"> & {
  referral?: ReferralEvidence; neverContacted: boolean; firstRecordAt: number | null; lastContactAt: number | null; days: number | null;
};
const unknownLast = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity) || 0;

/** Uses the published progress metric, not the calendar's future dates. */
function rankCoffeesForPlanificar(snapshot: TrackingSnapshot, candidates: RankedCandidate[], batch: number, allowed?: ReadonlySet<string> | null) {
  if (batch <= 0) return [];
  let tracking: ReturnType<typeof buildTracking>;
  try { tracking = buildTracking(snapshot); } catch { return null; }
  if (tracking.state !== "ready") return null;
  const completed = new Map(tracking.priorities.map(row => [row.id, row.coffeeCount]));
  const defined = snapshot.priorities.flatMap((p, order) =>
    ["INDUSTRY","COMPANY","ROLE"].includes(p.objective_type) && isCoffeeGoal(p.coffee_goal) && (!allowed || allowed.has(p.id))
      ? [{ id: p.id, title: p.objective_name, goal: p.coffee_goal, order }] : []);
  if (defined.some(p => !completed.has(p.id))) return null;
  const overdue = defined.map(p => ({ ...p, deficit: p.goal - completed.get(p.id)! })).filter(p => p.deficit > 0)
    .sort((a,b) => b.deficit-a.deficit || a.order-b.order || a.id.localeCompare(b.id));
  const priorityOrder = new Map(overdue.map((p,index)=>[p.id,index]));
  const claimed = new Map<string, number>();
  for (const row of snapshot.assignments) {
    const index = priorityOrder.get(row.objective_id);
    if (index !== undefined && index < (claimed.get(row.contact_id) ?? Infinity)) claimed.set(row.contact_id,index);
  }
  const asCard = (candidate: RankedCandidate, tier: FutureCoffeeInvite["tier"], reason: string,
    age: number | null = null, deficit: number | null = null): FutureCoffeeInvite => ({
    id:candidate.id, contact:candidate.contact, email:candidate.email, whatsapp:candidate.whatsapp,
    referredBy:candidate.referredBy, tier, reason, age, deficit
  });
  const byOldestFicha = (a: RankedCandidate,b: RankedCandidate) =>
    unknownLast(a.firstRecordAt,b.firstRecordAt) || a.id.localeCompare(b.id);
  const referralCandidates = candidates.filter(c=>c.referral && c.neverContacted);
  const referrals = referralCandidates
    .sort((a,b) => unknownLast(a.referral!.at,b.referral!.at) || a.id.localeCompare(b.id))
    .map(c => asCard(c,1,"Te lo recomendó " + c.referral!.referrer,c.referral!.age));
  const referralIds = new Set(referrals.map(c=>c.id));
  const regular = candidates.filter(c=>!referralIds.has(c.id));
  const queues: RankedCandidate[][] = overdue.map(()=>[]);
  for (const candidate of regular) {
    const index = claimed.get(candidate.contact.id);
    if (index !== undefined && (candidate.lastContactAt !== null || candidate.neverContacted)) queues[index].push(candidate);
  }
  const withinPriority = (a: RankedCandidate,b: RankedCandidate) =>
    Number(a.lastContactAt===null)-Number(b.lastContactAt===null)
    || (a.lastContactAt !== null && b.lastContactAt !== null
      ? a.lastContactAt-b.lastContactAt || a.id.localeCompare(b.id) : byOldestFicha(a,b));
  const ordered: FutureCoffeeInvite[] = [];
  const availableQueues = queues.map((queue,index)=>({ index, queue:queue.sort(withinPriority), cursor:0 }));
  let rotating = availableQueues.filter(group=>group.queue.length);
  while (rotating.length) {
    for (const group of rotating) {
      const candidate = group.queue[group.cursor++];
      const priority = overdue[group.index];
      ordered.push(asCard(candidate,2,candidate.lastContactAt !== null
        ? "Ya hay un contacto registrado y " + priority.title + " sigue bajo su meta."
        : "Está en " + priority.title + " y no hay un primer contacto registrado.",candidate.days,priority.deficit));
    }
    rotating = rotating.filter(group=>group.cursor < group.queue.length);
  }
  if (!defined.length) for (const candidate of regular.filter(c=>c.neverContacted).sort(byOldestFicha)) {
    ordered.push(asCard(candidate,4,"No hay un primer contacto registrado. Puedes invitarle a conversar."));
  }
  const coldest = regular.filter(c=>c.lastContactAt !== null && (c.days ?? 0)>90)
    .sort((a,b) => unknownLast(a.lastContactAt,b.lastContactAt) || a.id.localeCompare(b.id))[0];
  if (!coldest) return [...referrals,...ordered];
  const seats = Math.max(0,batch-referrals.length);
  const tentative = ordered.slice(0,seats);
  if (tentative.some(c=>c.id===coldest.id)) return [...referrals,...ordered];
  if (seats && tentative.length===seats) {
    // Remove the weakest priority among the tentative picks. At a tie, the
    // last pick loses the slot. The removed candidate stays in the original queue.
    let displaced = 0;
    for (let i=1;i<tentative.length;i++) if ((tentative[i].deficit ?? 0) <= (tentative[displaced].deficit ?? 0)) displaced=i;
    tentative.splice(displaced,1);
  }
  const shown = new Set([coldest.id,...tentative.map(c=>c.id)]);
  const cold = asCard(coldest,3,"Hace " + coldest.days + " días fue el último contacto registrado.",coldest.days);
  return [...referrals,cold,...tentative,...ordered.filter(c=>!shown.has(c.id))];
}

/** Evidence-based first or next café. Unknown input is not an empty recommendation set. */
export function planningFutureInvites(input: {
  snapshot: TrackingSnapshot; now: number; contacts: readonly ContactRow[]; includeAll?: boolean; planificarBatch?: number;
  interactions: readonly import("./readModel.ts").InteractionRow[];
  referrals: readonly LinkedPlanningReferral[] | null; eligibleContactIds?: ReadonlySet<string> | null; eligibleObjectiveIds?: ReadonlySet<string> | null; commitments: ReadonlySet<string>; omitted: ReadonlySet<string>; shownThreeDays: ReadonlySet<string>;
}): FutureCoffeeInvite[] | null {
  const { snapshot, contacts, commitments, omitted, shownThreeDays } = input;
  const now = input.planificarBatch === undefined ? input.now : Date.parse(snapshot.as_of);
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
  const registered = new Map<string, ReferralEvidence>();
  for (const relation of input.referrals) {
    const referrer = contactNames.get(relation.referredByContactId);
    if (!referrer || relation.linkedContactId === relation.referredByContactId) continue;
    const rawAt = Date.parse(relation.createdAt);
    const at = Number.isFinite(rawAt) && rawAt <= now ? rawAt : null;
    const age = at === null ? null : today - ordinal(at);
    const current = registered.get(relation.linkedContactId);
    const order = input.planificarBatch === undefined ? (current?.age ?? -1) - (age ?? -1) : unknownLast(at,current?.at ?? null);
    if (!current || order < 0 || (order === 0 && relation.id < current.id)) {
      registered.set(relation.linkedContactId, { referrer, referrerId: relation.referredByContactId, at, age, id: relation.id });
    }
  }
  const invites: FutureCoffeeInvite[] = [];
  const newCandidates = new Map<string, RankedCandidate>();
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
    const neverContacted = current.networking_status === "Pendiente" && !anyCommunication.has(contact.id) && !priorContactState.has(contact.id);
    if (input.planificarBatch !== undefined) {
      newCandidates.set(contact.id,{ id, contact, ...channels, referredBy, referral:linked, neverContacted,
        firstRecordAt:created.get(contact.id) ?? null, lastContactAt: days === null ? null : historyAt ?? null, days });
      continue;
    }
    if (linked && neverContacted) {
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
  if (input.planificarBatch !== undefined) return rankCoffeesForPlanificar(snapshot,[...newCandidates.values()],input.planificarBatch,input.eligibleObjectiveIds);
  const ranked = invites.sort((a, b) => a.tier - b.tier || (b.deficit ?? 0) - (a.deficit ?? 0)
    || (b.age ?? -1) - (a.age ?? -1) || a.id.localeCompare(b.id));
  return input.includeAll ? ranked : ranked.slice(0, defaultLimit);
}
