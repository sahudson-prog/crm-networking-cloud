import { isValidEmail, normalizeEmail } from "./emailValidation.ts";
import { phoneIdentitySet, phoneMatchesSet } from "./phoneIdentity.ts";
import { isValidPhone, whatsappPhoneForLink } from "./phoneValidation.ts";
import type { ContactReferralRow, ContactRow, InteractionParticipantRow, InteractionRow } from "./readModel.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

const hour = 3_600_000;
const day = 24 * hour;
const freshCoffeeWindow = 48 * hour;
const thankFollowupWindow = 7 * day;
const referralFollowupWindow = 14 * day;
const planLimits = { today: 3, week: 4 } as const;

export type PlanningReferral = ContactReferralRow & { createdAt: string };
type Importance = {
  level: "high" | "medium" | "base";
  opportunityStage: number;
  inPriority: boolean;
};
type Urgency =
  | { level: "today"; reason: "fresh_coffee" }
  | { level: "week"; reason: "coffee_followup" | "referral_ready" };

export type PlanningRecommendation = { urgency: Urgency; importance: Importance } & (
  | { kind: "thank"; id: string; contact: ContactRow; when: string; at: number; email?: string; whatsapp?: string }
  | { kind: "referral"; id: string; contact: ContactRow; referral: PlanningReferral; at: number; count: number; matchId: string | null }
);

function recommendationUrgency(kind: PlanningRecommendation["kind"], at: number, now: number): Urgency | null {
  const age = now - at;
  if (!Number.isFinite(age) || age < 0) return null;
  if (kind === "referral") {
    return age <= referralFollowupWindow ? { level: "week", reason: "referral_ready" } : null;
  }
  if (age <= freshCoffeeWindow) return { level: "today", reason: "fresh_coffee" };
  return age <= thankFollowupWindow ? { level: "week", reason: "coffee_followup" } : null;
}

function recommendationImportance(opportunityStage: number, inPriority: boolean): Importance {
  return { level: opportunityStage >= 3 ? "high" : opportunityStage > 0 || inPriority ? "medium" : "base",
    opportunityStage, inPriority };
}

const importanceOrder: Record<Importance["level"], number> = { high: 3, medium: 2, base: 1 };
const compareWithinSection = (a: PlanningRecommendation, b: PlanningRecommendation) =>
  importanceOrder[b.importance.level] - importanceOrder[a.importance.level]
  || b.importance.opportunityStage - a.importance.opportunityStage
  || Number(b.importance.inPriority) - Number(a.importance.inPriority)
  || b.at - a.at || a.id.localeCompare(b.id);

export function planningRecommendationCopy(card: PlanningRecommendation, now: number) {
  const firstName = card.contact.display_name.trim().split(/\s+/)[0];
  if (card.kind === "thank") {
    const days = Math.max(0, Math.floor((now - card.at) / day));
    const age = days === 0 ? "Se reunieron hace menos de un día" : days === 1 ? "Se reunieron hace un día" : "Se reunieron hace " + days + " días";
    return {
      title: "Agradece el café con " + firstName,
      reason: age + (card.urgency.reason === "fresh_coffee"
        ? ". Escríbele mientras la conversación está fresca."
        : ". Retoma algo de la conversación para no perder el hilo."),
      todayUntil: card.urgency.level === "today" ? card.at + freshCoffeeWindow : null,
      expiresAt: card.at + thankFollowupWindow,
    };
  }
  const name = card.referral.referredName.trim();
  return {
    title: "Suma a " + name + " a tu red",
    reason: firstName + (card.count > 1 ? " te recomendó a " + card.count + " personas. Empieza por aquí y menciona su nombre al escribirle." :
      " te recomendó a esta persona. Menciona su nombre al escribirle para abrir la conversación."),
    todayUntil: null,
    expiresAt: card.at + referralFollowupWindow,
  };
}

function emailValue(value: string) {
  const email = normalizeEmail(value);
  return email && isValidEmail(email) ? email : undefined;
}
function hasReferralChannel(referral: PlanningReferral) {
  return Boolean(emailValue(referral.referredEmail) || (referral.referredPhone.trim() && isValidPhone(referral.referredPhone)));
}

export function referralMatchEvidence(referral: PlanningReferral, contact: ContactRow) {
  const email = emailValue(referral.referredEmail);
  const phone = referral.referredPhone.trim();
  const phones = phone && isValidPhone(phone) ? phoneIdentitySet([phone]) : new Set<string>();
  return {
    email: email && contact.contact_emails?.some(row => emailValue(row.email) === email) ? email : undefined,
    phone: phones.size > 0 && contact.contact_phones?.some(row => phoneMatchesSet(phones, row.phone)) ? phone : undefined,
  };
}

export function matchingReferralContacts(referral: PlanningReferral, contacts: readonly ContactRow[]) {
  return contacts.filter(contact => {
    if (!contact.is_active) return false;
    const { email, phone } = referralMatchEvidence(referral, contact);
    return Boolean(email || phone);
  });
}

function instant(at?: string | null) {
  return at ? Date.parse(at) : NaN;
}

export function planningRecommendations(snapshot: TrackingSnapshot, contacts: readonly ContactRow[], referrals: readonly PlanningReferral[],
  interactions: readonly InteractionRow[], now: number,
  participants: readonly Pick<InteractionParticipantRow, "contact_id" | "interaction_id">[]) {
  const today: PlanningRecommendation[] = [], week: PlanningRecommendation[] = [];
  const start = instant(snapshot.cycle?.started_at);
  const evidence = snapshot.coffeeHistory;
  if (!Number.isFinite(start) || start > now) return { today, week };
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
  const interactionById = new Map(interactions.map(i => [i.id, i]));
  for (const participant of participants) {
    if (!participant.contact_id) continue;
    const item = interactionById.get(participant.interaction_id);
    if (!item || (item.interaction_type !== "message" && item.interaction_type !== "email" && item.interaction_type !== "call")
      || item.metadata?.deleted || item.metadata?.dismissed || item.direction === "internal") continue;
    const at = instant(item.occurred_at);
    if (Number.isFinite(at) && at <= now) latestMessages.set(participant.contact_id, Math.max(latestMessages.get(participant.contact_id) ?? -Infinity, at));
  }
  const referralsByContact = new Map<string, PlanningReferral[]>();
  for (const referral of referrals) {
    const at = instant(referral.createdAt);
    if (referral.status !== "active" || referral.linkedContactId || !referral.referredName.trim() || !hasReferralChannel(referral)
      || at < start || !recommendationUrgency("referral", at, now)) continue;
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
    let thank: Extract<PlanningRecommendation, { kind: "thank" }> | undefined;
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
      const email = contact.contact_emails?.map(row => emailValue(row.email)).find(Boolean);
      const whatsapp = contact.contact_phones?.map(row => whatsappPhoneForLink(row.phone)).find(Boolean);
      const urgency = recommendationUrgency("thank", at, now);
      if (urgency && meeting?.occurred_at && coffeeEligibility(meeting, sourcesByInteraction.get(meeting.id) ?? []) === "valid"
        && !temporal?.allDay && /^\d{4}-\d{2}-\d{2}T/i.test(meeting.occurred_at)
        && at >= start && at < now
        && (!Number.isFinite(end) || (end <= now && end <= marked))
        && transition?.next_status === status && marked >= at && marked <= now
        && (latestMessages.get(id) ?? -Infinity) <= at && (email || whatsapp)) {
        thank = { kind: "thank", id: "thank:" + id + ":" + meeting.id + ":" + transition.id, contact, urgency, importance, at, when: meeting.occurred_at, email, whatsapp };
        if (urgency.level === "today") {
          today.push(thank);
          continue;
        }
      }
    }
    const children = referralsByContact.get(id)?.flatMap(referral => {
      const matches = matchingReferralContacts(referral, contacts);
      if (matches.length > 1 || matches[0]?.id === id) return [];
      return [{ referral, matchId: matches[0]?.id ?? null }];
    }).sort((a,b) => instant(b.referral.createdAt) - instant(a.referral.createdAt) || a.referral.id.localeCompare(b.referral.id));
    const first = children?.[0];
    if (first && children) {
      const at = instant(first.referral.createdAt);
      const urgency = recommendationUrgency("referral", at, now);
      if (urgency) {
        // In Week, a usable referral opens a new contact; prefer it to a coffee already outside its timely window.
        week.push({ kind: "referral", id: "referral:" + id + ":" + first.referral.id, contact, urgency, importance,
          at, referral: first.referral, count: children.length, matchId: first.matchId });
        continue;
      }
    }
    if (thank) week.push(thank);
  }
  return {
    today: today.sort(compareWithinSection).slice(0, planLimits.today),
    week: week.sort(compareWithinSection).slice(0, planLimits.week)
  };
}
