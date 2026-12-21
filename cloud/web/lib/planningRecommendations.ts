import { isValidEmail, normalizeEmail } from "./emailValidation.ts";
import { localDateTimeValue } from "./networkingCycleTime.ts";
import { isValidPhone, whatsappPhoneForLink } from "./phoneValidation.ts";
import type { ContactReferralRow, ContactRow, InteractionParticipantRow, InteractionRow } from "./readModel.ts";
import { coffeeEligibility, coffeeStates, contactedStates, type TrackingSnapshot } from "./trackingModel.ts";

const hour = 3_600_000;
const day = 24 * hour;
const freshCoffeeWindow = 48 * hour;
const approachingCoffeeWindow = 24 * hour;
const criticalCoffeeWindow = 36 * hour;
const planningDefaultZone = "America/Santiago";
const thankFollowupWindow = 7 * day;
const referralFollowupWindow = 14 * day;
const radarWaitingPeriod = 35 * day;
const planLimits = { today: 3, week: 4 } as const;

export function limitPlanningRecommendations(cards: { today: PlanningRecommendation[]; week: PlanningRecommendation[]; pending?: PlanningRecommendation[] }, followUp = false) {
  const overflow = cards.week.slice(planLimits.week).filter(card => card.kind === "reconnect" || card.kind === "referral");
  const pending = [...(cards.pending ?? []), ...overflow];
  if (followUp) pending.sort(compareFollowUpRecommendations);
  return { today: cards.today.slice(0, planLimits.today), week: cards.week.slice(0, planLimits.week), pending };
}

export type PlanningReferral = ContactReferralRow & { createdAt: string; updatedAt?: string };
type Importance = {
  level: "high" | "medium" | "base";
  opportunityStage: number;
  inPriority: boolean;
};
type Attention = "neutral" | "approaching" | "critical";
type Urgency =
  | { level: "today"; reason: "fresh_coffee"; attention: Attention }
  | { level: "week"; reason: "coffee_followup" | "referral_missing_channel" | "headhunter_radar" | "coffee_reconnect"; attention: "neutral" };

export type PlanningRecommendation = { urgency: Urgency; importance: Importance } & (
  | { kind: "thank"; id: string; contact: ContactRow; when: string; at: number; email?: string; whatsapp?: string }
  | { kind: "reconnect"; id: string; contact: ContactRow; at: number; after: number; email?: string; whatsapp?: string }
  | { kind: "referral"; id: string; contact: ContactRow; referral: PlanningReferral; at: number; count: number }
  | { kind: "radar"; id: string; contact: ContactRow; at: number; email?: string; whatsapp?: string }
);

function recommendationUrgency(kind: PlanningRecommendation["kind"], at: number, now: number, persistent = false): Urgency | null {
  const age = now - at;
  if (!Number.isFinite(age) || age < 0) return null;
  if (kind === "radar") return age >= radarWaitingPeriod ? { level: "week", reason: "headhunter_radar", attention: "neutral" } : null;
  if (kind === "referral") {
    return persistent || age <= referralFollowupWindow ? { level: "week", reason: "referral_missing_channel", attention: "neutral" } : null;
  }
  if (kind === "reconnect") return { level: "week", reason: "coffee_reconnect", attention: "neutral" };
  if (age <= freshCoffeeWindow) {
    const attention = age >= criticalCoffeeWindow ? "critical" : age >= approachingCoffeeWindow ? "approaching" : "neutral";
    return { level: "today", reason: "fresh_coffee", attention };
  }
  return !persistent && age <= thankFollowupWindow ? { level: "week", reason: "coffee_followup", attention: "neutral" } : null;
}

function recommendationImportance(opportunityStage: number, inPriority: boolean): Importance {
  return { level: opportunityStage >= 3 ? "high" : opportunityStage > 0 || inPriority ? "medium" : "base",
    opportunityStage, inPriority };
}

const followUpOrder: Record<PlanningRecommendation["kind"], number> = { referral: 0, thank: 1, reconnect: 2, radar: 3 };
export function compareFollowUpRecommendations(a: PlanningRecommendation, b: PlanningRecommendation) {
  const aAt = Number.isFinite(a.at) ? a.at : Infinity;
  const bAt = Number.isFinite(b.at) ? b.at : Infinity;
  return followUpOrder[a.kind] - followUpOrder[b.kind] || aAt - bAt || a.id.localeCompare(b.id);
}

const importanceOrder: Record<Importance["level"], number> = { high: 3, medium: 2, base: 1 };
const compareWithinSection = (a: PlanningRecommendation, b: PlanningRecommendation) =>
  Number(a.kind === "radar") - Number(b.kind === "radar")
  || importanceOrder[b.importance.level] - importanceOrder[a.importance.level]
  || b.importance.opportunityStage - a.importance.opportunityStage
  || Number(b.importance.inPriority) - Number(a.importance.inPriority)
  || b.at - a.at || a.id.localeCompare(b.id);

// Calendar dates describe when it happened. Escalation above still uses real
// elapsed milliseconds, not day labels (which may change at midnight or DST).
export function planningElapsedLabel(at: number, now: number, zone = planningDefaultZone): string | null {
  const first = new Date(at), last = new Date(now);
  if (!Number.isFinite(first.getTime()) || !Number.isFinite(last.getTime()) || at > now) return null;
  const difference = (timeZone: string) => {
    const key = (date: Date) => localDateTimeValue(date, timeZone).slice(0, 10);
    return (Date.parse(key(last)) - Date.parse(key(first))) / day;
  };
  let days: number;
  try { days = difference(zone); }
  catch { days = difference(planningDefaultZone); }
  return days === 0 ? "Hoy" : days === 1 ? "Ayer" : days > 1 ? "Hace " + days + " días" : null;
}

export function planningReferralRegisteredLabel(at: number, now: number, zone?: string | null): string | null {
  const age = planningElapsedLabel(at, now, zone ?? planningDefaultZone);
  return age ? "Registrado " + age.toLocaleLowerCase("es-CL") : null;
}

// Informational only: this explains the existing R04 threshold without changing ranking.
export function planningUrgencyDetail(card: PlanningRecommendation, now: number): string | null {
  if (card.kind !== "thank" || card.urgency.level !== "today") return null;
  const age = now - card.at;
  if (!Number.isFinite(age) || age < 0 || age > freshCoffeeWindow) return null;
  if (age >= criticalCoffeeWindow) return "Ya es urgente: conviene agradecer hoy.";
  const remaining = criticalCoffeeWindow - age;
  const minutes = Math.ceil(remaining / 60_000);
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  const span = [hours ? hours + " h" : "", rest ? rest + " min" : ""].filter(Boolean).join(" ");
  return remaining < 60_000 ? "Pasa a urgente en menos de 1 min." : "Pasa a urgente en " + span + ".";
}

export function planningRecommendationCopy(card: PlanningRecommendation, now: number, zone?: string | null) {
  if (card.kind === "radar") {
    const days = Math.floor((now - card.at) / day);
    return { prefix: null, detail: "Hace " + days + " días fue tu último contacto registrado. Si tienes una novedad profesional, cuéntasela para seguir en su radar." };
  }
  if (card.kind === "reconnect") {
    return { prefix: planningElapsedLabel(card.at, now, zone ?? planningDefaultZone), detail: "Cuéntale qué te sirvió de lo que conversaron en el café." };
  }
  if (card.kind === "referral") {
    const referrer = card.contact.display_name.trim().split(/\s+/)[0];
    return { prefix: null, detail: "Te falta el dato de contacto de un referido" + (referrer ? " de " + referrer : ".") };
  }
  const prefix = planningElapsedLabel(card.at, now, zone ?? planningDefaultZone);
  const next = card.urgency.attention === "critical" ? "agradécele hoy y menciona algo que te sirvió."
    : card.urgency.attention === "approaching" ? "agradécele pronto y menciona algo que te sirvió."
    : card.urgency.reason === "fresh_coffee" ? "agradécele y menciona algo que te sirvió."
    : "agradécele y retoma algo de lo que conversaron.";
  return { prefix, detail: (prefix ? "tuviste un café; " : "Tuviste un café; ") + next };
}

function emailValue(value: string) {
  const email = normalizeEmail(value);
  return email && isValidEmail(email) ? email : undefined;
}
export function planningContactChannels(contact: ContactRow) {
  return {
    email: contact.contact_emails?.map(row => emailValue(row.email)).find(Boolean),
    whatsapp: contact.contact_phones?.map(row => whatsappPhoneForLink(row.phone)).find(Boolean),
  };
}
export function hasReferralChannel(referral: PlanningReferral) {
  return Boolean(emailValue(referral.referredEmail) || (referral.referredPhone.trim() && isValidPhone(referral.referredPhone)));
}

function instant(at?: string | null) {
  return at ? Date.parse(at) : NaN;
}

function datedInteraction(value: string | null | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? instant(value) : NaN;
}

export function planningRecommendations(snapshot: TrackingSnapshot, contacts: readonly ContactRow[], referrals: readonly PlanningReferral[],
  interactions: readonly InteractionRow[], now: number,
  participants: readonly Pick<InteractionParticipantRow, "contact_id" | "interaction_id">[], omitted: ReadonlySet<string> = new Set(), limitResults = true, ordering: "legacy" | "follow-up" = "legacy") {
  const today: PlanningRecommendation[] = [], week: PlanningRecommendation[] = [], pending: PlanningRecommendation[] = [];
  const start = instant(snapshot.cycle?.started_at);
  const evidence = snapshot.coffeeHistory;
  if (!Number.isFinite(start) || start > now) return { today, week, pending };
  const currentScope = new Map(snapshot.contacts.map(c => [c.id, c]));
  const opportunities = new Map<string, number>();
  for (const opportunity of snapshot.opportunities) {
    if (opportunity.situation !== "active" || opportunity.result) continue;
    const rank = opportunity.stage === "offer_received" ? 4 : opportunity.stage === "in_process" ? 3
      : opportunity.stage === "applied" ? 2 : opportunity.stage === "identified" ? 1 : 0;
    for (const id of opportunity.contact_ids) opportunities.set(id, Math.max(opportunities.get(id) ?? 0, rank));
  }
  const priorityIds = new Set(snapshot.priorities.map(row => row.id));
  const priorityContacts = new Set(snapshot.assignments.filter(row => priorityIds.has(row.objective_id)).map(row => row.contact_id));
  const transitionByContact = new Map<string, NonNullable<typeof evidence>["transitions"][number]>();
  const meetingsByContact = new Map<string, Set<string>>();
  const historyById = new Map(evidence?.interactions.map(item => [item.id, item]) ?? []);
  const sourcesByInteraction = new Map<string, TrackingSnapshot["sources"]>();
  for (const source of evidence?.sources ?? []) {
    const list = sourcesByInteraction.get(source.interaction_id) ?? [];
    list.push(source);
    sourcesByInteraction.set(source.interaction_id, list);
  }
  for (const transition of evidence?.transitions ?? []) {
    if (!transition.contact_id || !transition.changed_fields?.includes("networking_status") || transition.event_kind !== "changed"
      || transition.previous_status === transition.next_status) continue;
    const last = transitionByContact.get(transition.contact_id);
    if (!last || instant(last.changed_at) < instant(transition.changed_at)
      || (last.changed_at === transition.changed_at && last.id < transition.id)) transitionByContact.set(transition.contact_id, transition);
  }
  for (const participant of evidence?.participants ?? []) {
    if (!participant.is_coffee_date) continue;
    const ids = meetingsByContact.get(participant.contact_id) ?? new Set<string>();
    ids.add(participant.interaction_id);
    meetingsByContact.set(participant.contact_id, ids);
  }
  const latestMessages = new Map<string, number>();
  const recordedThanks = new Map<string, number>();
  const persistent = ordering === "follow-up";
  const latestRadarProof = new Map<string, number>();
  const latestUncertainTouch = new Map<string, number>();
  const futureCalendarIds = new Set<string>();
  const futureExcluded = new Set(snapshot.sources.filter(source => source.sync_status === "deleted_at_source").map(source => source.interaction_id));
  for (const item of snapshot.interactions) {
    if (!futureExcluded.has(item.id) && instant(item.occurred_at) > now && coffeeEligibility(item, sourcesByInteraction.get(item.id) ?? []) === "valid") futureCalendarIds.add(item.id);
  }
  const upcomingByContact = new Set(snapshot.participants.filter(p => futureCalendarIds.has(p.interaction_id)).map(p => p.contact_id));
  const interactionById = new Map(interactions.map(i => [i.id, i]));
  for (const participant of participants) {
    if (!participant.contact_id) continue;
    const item = interactionById.get(participant.interaction_id);
    if (!item || (item.interaction_type !== "message" && item.interaction_type !== "email" && item.interaction_type !== "call")
      || item.metadata?.deleted || item.metadata?.dismissed || item.direction === "internal") continue;
    const at = instant(item.occurred_at);
    if (Number.isFinite(at) && at <= now) latestMessages.set(participant.contact_id, Math.max(latestMessages.get(participant.contact_id) ?? -Infinity, at));
    const proofTime = datedInteraction(item.occurred_at);
    const historical = historyById.get(item.id);
    if (item.is_deleted || historical?.is_deleted || historical?.metadata?.deleted || historical?.metadata?.dismissed
      || !Number.isFinite(proofTime) || proofTime > now) continue;
    const completion = item.metadata?.coach_thank_you_episode;
    if (persistent && item.provider === "app" && item.direction === "outbound" && typeof completion === "string"
      && completion.startsWith("thank:" + participant.contact_id + ":")) {
      recordedThanks.set(completion, Math.max(recordedThanks.get(completion) ?? -Infinity, proofTime));
    }
    const radar = item.direction === "inbound" || item.direction === "outbound" ? latestRadarProof : latestUncertainTouch;
    radar.set(participant.contact_id, Math.max(radar.get(participant.contact_id) ?? -Infinity, proofTime));
  }
  const referralsByContact = new Map<string, PlanningReferral[]>();
  for (const referral of referrals) {
    const at = instant(referral.createdAt);
    if (referral.status !== "active" || referral.linkedContactId || !referral.referredName.trim() || referral.referredName.trim() === "Referido sin nombre" || hasReferralChannel(referral)
      || at < start || !recommendationUrgency("referral", at, now, persistent)) continue;
    const list = referralsByContact.get(referral.referredByContactId) ?? [];
    list.push(referral);
    referralsByContact.set(referral.referredByContactId, list);
  }
  for (const contact of contacts) {
    const tracked = currentScope.get(contact.id);
    const { id, networking_status: status } = contact;
    if (!contact.is_active || !contact.networking_focus || !tracked?.networking_focus || status !== tracked.networking_status
      || !contact.display_name.trim() || (status !== "Cita concretada" && status !== "Agradecimiento enviado")) continue;
    const opportunity = opportunities.get(id) ?? 0;
    let coffeeFollowUp: Extract<PlanningRecommendation, { kind: "thank" | "reconnect" }> | undefined;
    if (contact.is_headhunter && opportunity < 3) continue;
    const importance = recommendationImportance(opportunity, priorityContacts.has(id));
    if (status === "Cita concretada") {
      const chosen = meetingsByContact.get(id);
      const appointmentId = chosen?.size === 1 ? [...chosen][0] : undefined;
      const meeting = appointmentId ? historyById.get(appointmentId) : undefined;
      const at = instant(meeting?.occurred_at), transition = transitionByContact.get(id);
      const marked = instant(transition?.changed_at);
      const temporal = meeting?.metadata?.ics_import as { allDay?: unknown; end?: { instant?: unknown; ambiguity?: unknown } } | undefined;
      const recordedEnd = temporal?.end?.instant;
      const end = !temporal?.end?.ambiguity && typeof recordedEnd === "string" ? instant(recordedEnd) : NaN;
      const { email, whatsapp } = planningContactChannels(contact);
      const episodeId = "thank:" + id + ":" + appointmentId + ":" + transition?.id;
      const reconnect = persistent && now - at > freshCoffeeWindow;
      const urgency = recommendationUrgency(reconnect ? "reconnect" : "thank", at, now, persistent);
      if (urgency && meeting?.occurred_at && coffeeEligibility(meeting, sourcesByInteraction.get(meeting.id) ?? []) === "valid"
        && !temporal?.allDay && /^\d{4}-\d{2}-\d{2}T/i.test(meeting.occurred_at)
        && at >= start && at < now
        && (!Number.isFinite(end) || (end <= now && end <= marked))
        && transition?.next_status === status && marked >= at && marked <= now
        && (persistent ? recordedThanks.get(episodeId) ?? -Infinity : latestMessages.get(id) ?? -Infinity) <= at
        && (email || whatsapp)) {
        if (!omitted.has(episodeId) && (!reconnect || (latestRadarProof.get(id) ?? -Infinity) <= at + freshCoffeeWindow)) {
          coffeeFollowUp = reconnect
            ? { kind: "reconnect", id: episodeId, contact, urgency, importance, at, after: at + freshCoffeeWindow, email, whatsapp }
            : { kind: "thank", id: episodeId, contact, urgency, importance, at, when: meeting.occurred_at, email, whatsapp };
        }
        if (coffeeFollowUp && urgency.level === "today") {
          today.push(coffeeFollowUp);
          continue;
        }
      }
    }
    const children = (referralsByContact.get(id) ?? []).filter(referral => !omitted.has("referral:" + id + ":" + referral.id))
      .sort((a, b) => (ordering === "follow-up" ? instant(a.createdAt) - instant(b.createdAt)
        : instant(b.createdAt) - instant(a.createdAt)) || a.id.localeCompare(b.id));
    const recent = children.find(item => now - instant(item.createdAt) <= referralFollowupWindow);
    const first = recent ?? children[0];
    const visibleCoffee = coffeeFollowUp && (coffeeFollowUp.kind !== "reconnect" || now - coffeeFollowUp.at <= thankFollowupWindow);
    if (first && (recent || !visibleCoffee)) {
      const at = instant(first.createdAt);
      const urgency = recommendationUrgency("referral", at, now, persistent);
      if (urgency) {
        // Current confirmed-coffee status qualifies; no direct link to a specific coffee is inferred.
        (recent ? week : pending).push({ kind: "referral", id: "referral:" + id + ":" + first.id, contact, urgency, importance,
          at, referral: first, count: children.length });
        continue;
      }
    }
    if (coffeeFollowUp) (visibleCoffee ? week : pending).push(coffeeFollowUp);
  }
  // The active cycle above is selected by the tracking RPC. Radar is the only
  // family that permits an explicit headhunter without an active opportunity.
  if (!snapshot.coffeeHistoryError) {
    const alreadyRecommended = new Set([...today, ...week, ...pending].map(card => card.contact.id));
    for (const contact of contacts) {
      const { id, networking_status: status } = contact, tracked = currentScope.get(id);
      if (!contact.is_headhunter || !tracked?.is_headhunter || !contact.is_active || !contact.networking_focus || !tracked.networking_focus
        || !contact.display_name.trim() || status !== tracked.networking_status || !contactedStates.has(status)
        || alreadyRecommended.has(id) || upcomingByContact.has(id)) continue;
      let at = latestRadarProof.get(id) ?? -Infinity;
      if (coffeeStates.has(status)) {
        const chosen = meetingsByContact.get(id);
        const meeting = chosen?.size === 1 ? historyById.get([...chosen][0]) : undefined;
        const coffeeAt = datedInteraction(meeting?.occurred_at);
        const transition = transitionByContact.get(id), marked = instant(transition?.changed_at);
        const detail = meeting?.metadata?.ics_import as { allDay?: unknown; end?: { instant?: string; ambiguity?: unknown } } | undefined;
        const end = datedInteraction(detail?.end?.instant);
        if (meeting && coffeeAt < now && transition?.next_status === status && marked >= coffeeAt && marked <= now
          && !detail?.allDay && !detail?.end?.ambiguity && (!Number.isFinite(end) || end <= marked)
          && coffeeEligibility(meeting, sourcesByInteraction.get(meeting.id) ?? []) === "valid") at = Math.max(at, coffeeAt);
      }
      // A later real communication without direction blocks an older claim. It
      // does not establish a new anchor until there is reliable provenance.
      if ((latestUncertainTouch.get(id) ?? -Infinity) > at) continue;
      const urgency = recommendationUrgency("radar", at, now), cardId = "radar:" + id + ":" + at;
      const { email, whatsapp } = planningContactChannels(contact);
      if (!urgency || omitted.has(cardId) || (!email && !whatsapp)) continue;
      week.push({ kind: "radar", id: cardId, contact, urgency, at, email, whatsapp, importance: recommendationImportance(0, false) });
      alreadyRecommended.add(id);
    }
  }
  const compare = ordering === "follow-up" ? compareFollowUpRecommendations : compareWithinSection;
  const ranked = { today: today.sort(compare), week: week.sort(compare), pending: pending.sort(compare) };
  return limitResults ? limitPlanningRecommendations(ranked, persistent) : ranked;
}
