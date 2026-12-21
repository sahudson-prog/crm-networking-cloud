// Only bundled by the local browser test. The production writer calls this in-memory adapter.
import { forwardRef, useMemo, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { notifyNetworkingDataChanged } from "../../lib/networkingDataRevision";
import { Button } from "../../components/ui/Button";
import { Panel } from "../../components/ui/Panel";
import { coffee, trackingFixture } from "../trackingFixtures";
import { defaultCoffeeGoal, planningDevelopmentBands } from "../../lib/planningCoffeeGoals";
import type { ContactRow, InteractionRow, ProductObjectiveType } from "../../lib/readModel";
import { buildTracking, validateTrackingSnapshot, type TrackingSnapshot } from "../../lib/trackingModel";
export { devOrigin, prodOrigin } from "../../lib/sharedCalendarEnvironment.ts";
export { NETWORKING_STATUSES } from "../../lib/networkingStatuses";
export { buildHeadhunterCompanies } from "../../lib/cloudData";
export { OBJECTIVE_TYPES, objectiveTypeLabel, saveObjectiveCoffeeGoal } from "../../lib/cycleObjectiveActions";

import { PlanningRecommendationsPanel as Recommendations } from "../../components/PlanningRecommendationsPanel";
import type { PlanningOmissionTransport } from "../../components/useAccountPlanningOmissions";
import type { PlanningOmission, PlanningOmissionScope, PlanningOmissionState } from "../../lib/planningOmissionStore";
import { PlanningPriorityCards as Cards } from "../../components/PlanningPriorityCards";

import { GamificationPanel } from "../../components/GamificationPanel";
import { EditorialFeed as FictitiousEditorial } from "../../components/EditorialFeed.tsx";
import { buildGamification, known, unavailable, weeklyGoals } from "../../lib/gamificationModel";

const params = new URLSearchParams(location.search);
const streakFixtureEditorial = {status:"ready",slides:[{id:"streak-qa-editorial",srcdoc:'<!doctype html><html lang="es"><body style="padding:16px;font:16px system-ui"><h2>Organiza tus próximos cafés</h2><p>Noticia de muestra para revisar Inicio sin usar datos reales.</p></body></html>'}]};

type OmissionFixtureRequest =
  | { operation: "read"; scope: PlanningOmissionScope }
  | { operation: "write"; scope: PlanningOmissionScope; episode: string; state: PlanningOmissionState; previous: PlanningOmission | null };
const omissionFixture = (request: OmissionFixtureRequest) => {
  const run = (window as unknown as { omissionFixtureRequest?: (request: OmissionFixtureRequest) => Promise<unknown> }).omissionFixtureRequest;
  if (!run) throw Error("Missing isolated omission fixture");
  return run(request);
};
const omissionPersistence: PlanningOmissionTransport = {
  read: scope => omissionFixture({ operation: "read", scope }) as Promise<PlanningOmission[]>,
  write: (scope, episode, state, previous) =>
    omissionFixture({ operation: "write", scope, episode, state, previous }) as Promise<PlanningOmission>,
};
export function PlanningRecommendationsPanel(props: ComponentProps<typeof Recommendations>) {
  return <Recommendations {...props} omissionPersistence={params.has("fakeAccountOmissions") ? omissionPersistence : undefined}/>;
}

// Width stress case only. Exercise the long badge at three digits without changing the default bands.
const fit120 = params.has("fit120");
export function PlanningPriorityCards(props: ComponentProps<typeof Cards>) {
  return <Cards {...props} bands={params.has("unrated") ? undefined : { cooling: 60, cold: fit120 ? 121 : 120 }} />;
}

const source = trackingFixture();
const agendaToday = params.get("agendaToday");
if (agendaToday && ["2026-10-26", "2026-10-27", "2026-11-01"].includes(agendaToday)) source.as_of = agendaToday + "T16:00:00Z";
else if (params.has("todayWeekend")) source.as_of = "2026-10-31T16:00:00Z";
const now = Date.parse(source.as_of);
const coffeeAge = params.get("coffeeTone") === "critical" ? 40 : params.get("coffeeTone") === "neutral" ? 12 : params.get("coffeeTone") === "week" ? 6 * 24 : params.get("coffeeTone") === "old" ? 8 * 24 : 24;
source.contacts = [];
source.assignments = [];
source.transitions = [];
source.opportunities = [];
source.priorities = [];
const missingGoals: Record<string, number | null> = params.has("compactGoals")
  ? { tech: 999, salud: 1, alimentos: null, construccion: 0 } : params.has("withoutGoal")
  ? { alimentos: null, cobalto: 0, ops: null } : {};
const daysAgo = (days: number) => new Date(now - days * 86400000).toISOString();
function add(id: string, name: string, type: ProductObjectiveType, count: number, age?: number) {
  const goal = id in missingGoals ? missingGoals[id] : defaultCoffeeGoal[type];
  source.priorities.push({ id, objective_name: name, objective_type: type, priority_level: "HIGH",
    ...params.has("legacy") ? {} : { coffee_goal: goal, coffee_goal_version: source.as_of, coffee_goal_editable: !params.has("readonly") } });
  for (let i=0; i<count; i++) {
    const person = id + i;
    source.assignments.push({ contact_id: person, objective_id: id });
    source.contacts.push({ id: person, company: "", networking_status: i % 2 ? "Cita concretada" : "Agradecimiento enviado",
      networking_focus: true, is_headhunter: false, headhunter_domains: [], contact_emails: [] });
    if (age !== undefined) coffee(source, "cita-" + person, daysAgo(age + Math.sign(2*i+1-count)), person);
  }
}
add("tech", "Tecnología", "INDUSTRY", 22, 6);
add("salud", "Salud", "INDUSTRY", 14, 9);
add("log", "Logística", "INDUSTRY", 9, 16);
add("energia", "Energía", "INDUSTRY", 9, fit120 ? 120 : 88);
add("alimentos", "Alimentos", "INDUSTRY", 2, 145);
add("fin", "Servicios financieros", "INDUSTRY", 3);
// Three dated appointments. The later message changes the median from 28 to 12 days.
[12, 28, 54].forEach((age, i) => coffee(source, "cita-fin" + i, daysAgo(age), "fin" + i));
source.interactions.push({ id: "mensaje-fin2", interaction_type: "message", metadata: {}, occurred_at: daysAgo(2) });
source.participants.push({ interaction_id: "mensaje-fin2", contact_id: "fin2" });
add("construccion", "Construcción", "INDUSTRY", params.has("compactGoals") ? 0 : 3); // Legacy statuses without dated history.
add("anden", "Andén Nativo", "COMPANY", 4, 14);
add("cobalto", "Bodega Cobalto", "COMPANY", 1, params.has("withoutGoal") ? 1 : 7);
add("ops", params.has("longName")
  ? "Gerencia de operaciones, distribución y desarrollo de alianzas comerciales regionales"
  : "Gerencia de operaciones", "ROLE", 3, 15);
if (!params.has("single")) add("com", "Dirección comercial", "ROLE", 0);

const overflowCohort = params.has("pairOverflow") ? [
  { id: "qa-belen", name: "Belén Lagos Rojas", role: "Directora", company: "Bosque Sur", status: "Agradecimiento enviado" },
  { id: "qa-ignacio", name: "Ignacio Ruiz Toro", role: "Analista", company: "Bodega Costa", status: "Agradecimiento enviado" },
  { id: "qa-lorena", name: "Lorena Fuentes Gil", role: "Gerenta de personas", company: "Mercado Norte", status: "Agradecimiento enviado" }
] : [];
const weeklyCount = params.has("weeklyCount") ? Number(params.get("weeklyCount")) : null;
const capacityPeople = Array.from({length: weeklyCount ?? 0}, (_,i)=>({
  id:"qa-weekly-"+i, name:"Contacto ficticio "+i, role:"Especialista", company:"Sur", status:"Agendado"
}));
const cohort = [
  ...capacityPeople,
  ...Array.from({length: params.has("pagedCandidates") ? 6 : 0},(_,i)=>({
    id:"qa-paged-"+i, name:"Candidato adicional "+i, role:"Especialista", company:"Patagonia", status:"Pendiente"
  })),
  { id: "qa-fernanda", name: params.has("longFollowup") ? "Fernanda Ignacia Soto Neira de la Fuente y Montenegro" : "Fernanda Soto Neira", role: "Directora de operaciones", company: "Nodo Arrayán", status: "Cita concretada" },
  { id: "qa-bruno", name: "Bruno Orellana Lira", role: "Jefe de transporte", company: "Ruta de Cobre", status: "Cita concretada" },
  { id: "qa-matias", name: "Matías Oyarzún Lagos", role: "Jefe de expansión", company: "Paseo Cordillera", status: "Agradecimiento enviado" },
  { id: "qa-julia", name: "Julia Mardones Gil", role: "Gerenta de ingeniería", company: "Código Bahía", status: "Agendado" },
  ...overflowCohort,
  ...(params.has("futureCoach") ? [
    { id:"qa-future-uno", name:"Claudia Rubio Araya", role:"Analista", company:"Parque Austral", status:"Agendado" },
    { id:"qa-future-dos", name:"Francisco Narea Díaz", role:"Ejecutivo", company:"Canal del Sur", status:"Agendado" },
    { id:"qa-invite-linked", name:"Inés Palma Salazar", role:"Jefa de comercialización", company:"Litoral Verde", status:"Pendiente" },
    { id:"qa-invite-priority", name:"Esteban Saavedra Muñoz", role:"Jefe de operaciones", company:"Puerto Andino", status:"Contactado" },
    { id:"qa-invite-cool", name:"Rebeca Loyola Silva", role:"Analista de proyectos", company:"Taller Costero", status:"Contactado" },
    { id:"qa-invite-new", name:"Marcelo Concha Reyes", role:"Gerente de área", company:"Valle Austral", status:"Pendiente" }
  ] : []),
  ...(params.has("headhunterRadar") ? [{ id:"qa-radar", name:"Paula Valdés Soto", role:"Consultora de selección", company:"Cordillera Talento", status:"Contactado" }] : [])
];
const knownContacts = new Map(cohort.map(c => [c.id, c]));
const planningSmoke = params.has("planificarSmoke");
const fixtureReferrals = [
  { id: "qa-isidora", name: "Isidora Mella Pino", email: "isidora@planificar-qa.example" },
  { id: "qa-cristobal", name: "Cristóbal Torres Rojas", email: "cristobal@planificar-qa.example" },
  ...overflowCohort.map((r,i) => ({ id: "qa-referido-extra-" + i, name: "Sofía Mella " + r.name.split(" ")[1], email: "", referrerId: r.id }))
].map(r => ({ id: r.id, referredByContactId: "referrerId" in r ? r.referrerId : "qa-matias", referredName: r.name, referredCompany: "",
  referredRole: "", referredEmail: r.id === "qa-isidora" || params.has("referralMatch") ? r.email : "", referredPhone: "", notes: "", status: "active", linkedContactId: null,
  linkedContactActive: false, linkedContactName: "", linkedContactStatus: "", referrerName: "Matías Oyarzún Lagos",
  referrerStatus: "Agradecimiento enviado", linkedContactCompany: "", linkedContactRole: "", createdAt: daysAgo(params.has("oldReferral") ? 20 : 2), updatedAt: daysAgo(2) }));
if (planningSmoke) {
  for (const row of cohort) {
    const domain = "planificar-qa.example";
    source.contacts.push({ id: row.id, company: row.company, networking_status: row.status,
      networking_focus: row.id !== "qa-invite-linked", is_headhunter: row.id === "qa-radar", headhunter_domains: [], contact_emails: row.id === "qa-matias" && params.has("noReferrerChannel") ? [{ email: "correo inválido", domain: "" }] : [{ email: row.id === "qa-julia" && params.has("referralMatch") ? "cristobal@" + domain : row.id + "@" + domain, domain }] });
  }
  coffee(source, "qa-date-fernanda", new Date(now - coffeeAge * 3600000).toISOString(), "qa-fernanda");
  coffee(source, "qa-date-bruno", daysAgo(1), "qa-bruno");
  coffee(source, "qa-date-julia", new Date(now + (params.has("todayWeekend") ? 0 : 86400000)).toISOString(), "qa-julia");
  coffee(source, "qa-date-julia-next", new Date(now + 8 * 86400000).toISOString(), "qa-julia");
  if (params.has("futureCoach")) {
    source.participants = source.participants.map(row => row.interaction_id === "qa-date-julia-next" ? { ...row, contact_id: "qa-future-uno" } : row);
    coffee(source, "qa-date-julia-later", new Date(now + 91 * 86400000).toISOString(), "qa-future-dos");
    source.participants.push({ interaction_id: "qa-date-julia-later", contact_id: "qa-fernanda" });
    source.priorities.push({id:"qa-invite-ops",objective_name:"Operaciones de terreno",objective_type:"ROLE",priority_level:"MEDIUM",coffee_goal:2});
    source.assignments.push(
      ...cohort.filter(person=>person.id.startsWith("qa-paged-")||person.id==="qa-invite-new")
        .map(person=>({contact_id:person.id,objective_id:"qa-invite-ops"})),
      { contact_id: "qa-invite-priority", objective_id: "salud" },
      { contact_id: "qa-invite-priority", objective_id: "cobalto" },
      { contact_id: "qa-julia", objective_id: "salud" },
      { contact_id: "qa-julia", objective_id: "log" },
      { contact_id: "qa-julia", objective_id: "cobalto" },
      { contact_id: "qa-future-uno", objective_id: "log" }
    );
    for (const [id, age] of [["qa-invite-priority", 58], ["qa-invite-cool", 91]] as const) {
      source.interactions.push({ id: id + "-touch", interaction_type: "email", occurred_at: daysAgo(age), metadata: {} });
      source.participants.push({ interaction_id: id + "-touch", contact_id: id });
    }
  }
  if (params.has("busyAgenda")) {
    for (let i=0; i<9; i++) coffee(source,"qa-busy-"+i, new Date(now+i*60000).toISOString(), "qa-fernanda");
  }
  if (params.has("agendaPairs")) {
    for (const [id,date,contact] of [
      ["pair-early","2026-10-26T08:30:00Z","qa-julia"],
      ["pair-late","2026-10-27T02:50:00Z","qa-bruno"],
      ["pair-same-one","2026-10-28T02:15:00Z","qa-julia"],
      ["pair-same-two","2026-10-28T02:15:00Z","qa-bruno"],
      ["pair-near-one","2026-10-29T02:32:00Z","qa-julia"],
      ["pair-near-two","2026-10-29T02:33:00Z","qa-bruno"],
    ] as const) coffee(source,id,date,contact);
  }
  if (params.has("agendaTimes")) {
    for (const [id, date, contact] of [
      ["timeline-ten", "2026-10-27T13:00:00Z", "qa-fernanda"],
      ["timeline-noon", "2026-10-28T15:00:00Z", "qa-bruno"],
      ["timeline-other-noon", "2026-10-26T15:00:00Z", "qa-julia"],
      ["timeline-near-noon", "2026-10-28T15:04:00Z", "qa-matias"],
      ["timeline-same-noon", "2026-10-28T15:00:00Z", "qa-fernanda"],
      ["timeline-afternoon", "2026-10-30T19:00:00Z", "qa-julia"]
    ] as const) coffee(source,id,date,contact);
  }
  for (const [i, person] of capacityPeople.entries()) {
    coffee(source, person.id + "-date", new Date(now + (i+1)*3600000).toISOString(), person.id);
  }
  if (params.get("appointmentOrigin") !== "conflict") source.sources = source.sources.filter(s => s.interaction_id !== "qa-date-julia");
}
const cycle = source.cycle!;
source.coffeeHistory = { participants: source.participants, interactions: source.interactions, sources: source.sources, transitions: [] };

if (planningSmoke) {
  const historical = source.coffeeHistory!;
  historical.participants = source.participants.map(p => ({ ...p, is_coffee_date: p.interaction_id === "qa-date-fernanda" && !params.has("empty") }));
  if (weeklyCount !== null) {
    const disabled = new Set(["qa-date-fernanda", "qa-date-julia"]);
    historical.interactions = historical.interactions.filter(row=>!disabled.has(row.id));
    historical.participants = historical.participants.filter(row=>!disabled.has(row.interaction_id));
  }
  if (params.has("capacityUnavailable")) source.coffeeHistoryError = true;
  historical.transitions = ["qa-fernanda", "qa-bruno"].map(id => ({ id: id + "-done",
    contact_id: id, previous_status: "Agendado", next_status: "Cita concretada", changed_at: new Date(now - Math.min(23, coffeeAge - 1) * 3600000).toISOString(),
    changed_fields: ["networking_status"], event_kind: "changed" }));
}

// The hidden priority component remains independently testable.
export function PriorityCardsFixture() {
  const snapshot = validateTrackingSnapshot(source);
  const model = buildTracking(snapshot);
  const bands = planningDevelopmentBands(process.env.NODE_ENV, process.env.NEXT_PUBLIC_SUPABASE_URL);
  return <Panel title="Avance por prioridad" className="functional-block planning-goals-panel">
    {model.state === "ready" && <Cards snapshot={snapshot} model={model} bands={bands} onSaved={() => { throw Error("Read-only fixture"); }}/>}
  </Panel>;
}
const contacts = source.contacts.map(c => ({...c, display_name: knownContacts.get(c.id)?.name ?? ("Contacto " + c.id),
  company: knownContacts.get(c.id)?.company ?? "", role: knownContacts.get(c.id)?.role ?? "", is_active: true,
  updated_at: source.as_of, contact_phones: c.id === "qa-invite-linked" && params.has("futureDual") ? [{ phone: "+56900000000" }]
    : c.id === "qa-fernanda" && !params.has("singleChannel") ? [{ phone: "+56900000000" }]
    : c.id === "qa-matias" && !params.has("noReferrerChannel") && !params.has("singleChannel") ? [{ phone: "+56912345678" }]
    : c.id === "qa-matias" && params.has("noReferrerChannel") ? [{phone:"123"}] : [], contact_objective_assignments: source.assignments.filter(a=>a.contact_id===c.id) }));
const bootRead = { hold: params.has("slowBoot"), waits: [] as Array<() => void>, reject: false };
let bootCache: TrackingSnapshot | null = null;
const syntheticThanks: Array<{row:InteractionRow;contact_id:string}> = [];
const test = { thankAttempt: null as {episodeId:string;coffeeAt:string;contactId:string;direction:string} | null, reads: 0, calls: 0, failure: false, stale: false, contactWrites: 0, interactionWrites: 0, referralWrites: 0, bootRead, refresh: notifyNetworkingDataChanged };
Object.assign(window, { goalTest: test });

export const expectedNetworkingContext = async () => ({ cycleId: test.stale ? "different" : cycle.id, token: "snapshot" });
export const supabase = {
  async rpc(name: string, args: Record<string, unknown>) {
    if (name !== "set_objective_coffee_goal_r2b") throw Error("Unexpected call");
    test.calls++;
    await new Promise(resolve => setTimeout(resolve, 140));
    const p = source.priorities.find(item => item.id === args.p_objective_id);
    if (test.failure || !p?.coffee_goal_editable || args.p_expected_cycle_id !== cycle.id ||
        args.p_expected_context !== "snapshot" || args.p_expected_updated_at !== p.coffee_goal_version ||
        typeof args.p_goal !== "number" || !Number.isInteger(args.p_goal) || args.p_goal < 1 || args.p_goal > 999)
      return { data: null, error: Error("Rejected") };
    p.coffee_goal = args.p_goal;
    p.coffee_goal_version = new Date(now + test.calls).toISOString();
    return { data: { id: p.id, coffee_goal: p.coffee_goal, coffee_goal_version: p.coffee_goal_version }, error: null };
  }
};
export const readSharedTrackingSnapshot = async (): Promise<TrackingSnapshot> => {
  test.reads++;
  if (bootRead.hold) await new Promise<void>(resolve => { bootRead.waits.push(resolve); });
  if (bootRead.reject) throw new Error("Lectura sintética rechazada");
  const result = validateTrackingSnapshot(structuredClone(source));
  if (params.has("slowBoot")) bootCache = result;
  return result;
};
export const expectedNetworkingCycleId = async () => cycle.id;
export const readAllActiveContacts = async () => contacts;
export const readWorkspaceTodos = async () => [];
export const readObjectives = async () => source.priorities;
const radarCommunication = { id:"qa-radar-contact", interaction_type:"email" as const, direction:"outbound" as const,
  occurred_at: daysAgo(params.has("radarYoung") ? 34 : 35), subject:null };
export const readAllInteractions = async () => {
  if (params.has("appointmentReadFailure")) throw Error("Synthetic appointment details failure");
  const origin = params.get("appointmentOrigin");
  const items = source.interactions.map(item => item.id === "qa-date-julia" ? { ...item,
    provider: origin === "shared" ? "shared_calendar" : origin === "unknown" ? null : "app" } : item.id.startsWith("qa-invite-") ? { ...item, direction: "outbound" } : item);
  if (syntheticThanks.length) return [...items,...syntheticThanks.map(value=>value.row)];
  if (params.has("headhunterRadar")) return [...items, radarCommunication];
  return params.has("newerOutbound") ? [...items, { id: "later-mail",interaction_type:"email",occurred_at:new Date(now-3600000).toISOString(),metadata:{},direction:"outbound",subject:null }] : items;
};
export const readInteractionParticipants = async () => syntheticThanks.length
  ? [...source.participants,...syntheticThanks.map(value=>({interaction_id:value.row.id,contact_id:value.contact_id}))] : params.has("headhunterRadar")
  ? [...source.participants, { interaction_id: radarCommunication.id, contact_id:"qa-radar" }] : params.has("newerOutbound") ? [...source.participants,{ interaction_id:"later-mail",contact_id:"qa-fernanda" }] : source.participants;
export const readExternalSourcesForInteractions = async () => [];
export const readDashboardReferrals = async () => [];
export const readPlanningReferrals = async () => {
  if (params.has("planningFailure")) throw Error("Synthetic referral read failure");
  return planningSmoke && !params.has("empty") ? fixtureReferrals : [];
};
export const readLinkedPlanningReferrals = async () => {
  if (params.has("linkedFailure")) throw Error("Synthetic linked referral failure");
  return params.has("futureCoach") ? [
    { id: "qa-linked-one", linkedContactId: "qa-invite-linked", referredByContactId: "qa-matias", createdAt: daysAgo(2) },
    { id: "qa-linked-later", linkedContactId: "qa-invite-linked", referredByContactId: "qa-julia", createdAt: daysAgo(1) },
    { id: "qa-linked-contacted", linkedContactId: "qa-invite-priority", referredByContactId: "qa-julia", createdAt: daysAgo(1) }
  ] : [];
};
export const readPlanningReferral = async (id: string) => fixtureReferrals.find(r => r.id === id) ?? null;
export { normalizeEmail, isValidEmail } from "../../lib/emailValidation";
export { isValidPhone } from "../../lib/phoneValidation";
export const normalizePhone = (phone: string) => phone.replace(/[^\d+]/g, "");
export const readHeadhunterCompanyMaster = async () => [];
export const lifecycleEnabled = params.has("googleShared") || params.has("icalShared") || params.has("sourceFailure");
export const listSources = async () => {
  if (params.has("sourceFailure")) throw new Error("fixture failure");
  return {calendars: [{provider: params.has("googleShared") ? "google" : "icalendar", paused: false, disconnected: false}]};
};
export const connectedCalendars = (inventory: Awaited<ReturnType<typeof listSources>>) => inventory.calendars.filter(source => !source.disconnected);
export const lifecycleAvailable = async () => false;
export const manualRequest = forbidden;
export const dismissInteraction = forbidden, deactivateContacts = forbidden;
export function contactToEditorInput(contact: ContactRow) {
  const emails = (contact.contact_emails ?? []).map(row => row.email);
  return { contactId: contact.id, displayName: contact.display_name, company: contact.company, role: contact.role,
    networkingStatus: contact.networking_status, networkingFocus: contact.networking_focus, isHeadhunter: contact.is_headhunter,
    headhunterDomains: contact.headhunter_domains ?? [], originalEmails: emails, emails,
    phones: (contact.contact_phones ?? []).map(row => row.phone),
    objectiveIds: (contact.contact_objective_assignments ?? []).map(row => row.objective_id), source: "contact_profile" };
}
export async function saveContactFromEditor(input: { displayName: string; company: string; role: string; emails: string[]; phones: string[] }) {
  test.contactWrites++;
  const contactId = "qa-created-" + test.contactWrites;
  contacts.push({ id: contactId, display_name: input.displayName, company: input.company, role: input.role, is_active: true, networking_focus: true,
    networking_status: "Pendiente", is_headhunter: false, headhunter_domains: [], updated_at: source.as_of,
    contact_emails: input.emails.map(email=>({email,domain:email.split("@")[1]})),
    contact_phones: input.phones.map(phone=>({phone})), contact_objective_assignments: [] });
  return { contactId };
}
export async function saveInteractionFromEditor(input: {
  thankYou?: {episodeId:string;coffeeAt:string};contactId:string;occurredAt:string;
  direction:InteractionRow["direction"];interactionType:InteractionRow["interaction_type"];
}) {
  test.interactionWrites++;
  if (!params.has("recordThanks") || !input.thankYou || !input.direction) return forbidden();
  test.thankAttempt = {...input.thankYou,contactId:input.contactId,direction:input.direction};
  if (test.interactionWrites === 1) throw Error("Error de guardado simulado");
  const id="qa-registered-thank-you";
  syntheticThanks.push({row:{id,provider:"app",occurred_at:input.occurredAt,interaction_type:input.interactionType,
    direction:input.direction,subject:"Título editable",metadata:{coach_thank_you_episode:input.thankYou.episodeId}},contact_id:input.contactId});
  notifyNetworkingDataChanged();
  return {interactionId:id};
}
export function saveReferralFromEditor() { test.referralWrites++; return forbidden(); }

export const getSharedReadOwner = () => params.get("fixtureOwner") ?? "planning-qa-owner";
export const subscribeSharedReadOwner = () => noop;
export const readSharedView = <T,>(_: string, read: () => Promise<T>) => read();
export const peekSharedView = () => null, peekTrackingSnapshot = () => bootCache;

const pass = ({ children }: { children: ReactNode }) => children;
const noop = () => null;
export const AuthGate = pass, SystemAccessProvider = pass, OnboardingProvider = pass;
export const useSystemAccess = () => ({ status: "ready", grantedCapabilities: [] });
export const useOnboarding = () => ({ routeReady: true, loading: false, replay: noop });
export const CalendarEntryRead = noop, MeetingManagerHost = noop;
export const ActivitySyncButton = () => <span className="meta">DEV · Guardado simulado</span>;
export const InvitationButton = noop, PublicLanding = noop;
export function EditorialFeed() {
  return params.has("streak") ? <FictitiousEditorial fixture={streakFixtureEditorial}/> : null;
}
export const useHomeRefresh = noop, ReferralActions = noop;
export function HomeGamification({snapshot,children}:{snapshot:TrackingSnapshot|null;children?:ReactNode}) {
  const raw=params.get("streak");
  if(raw===null||!snapshot)return null;
  const now=Date.parse(snapshot.as_of);
  const model=buildGamification({
    contacts:snapshot.contacts,interactions:snapshot.interactions,participants:snapshot.participants,sources:snapshot.sources,
    extra:{cycles:snapshot.cycle?[{...snapshot.cycle,objective_type:"JOB_SEARCH",status:"active"}]:[],opportunities:snapshot.opportunities,priorities:snapshot.priorities,assignments:snapshot.assignments.map((a,i)=>({...a,id:"racha-fixture-"+i})),transitions:snapshot.transitions},
    history:null
  },now,snapshot.cycle?.timezone_name||"America/Santiago");
  if(model.route)model.route=model.route.map(m=>({...m,done:true}));
  model.goals=weeklyGoals(known(1),known(2),4,12);
  model.temporal={...model.temporal,initial:raw==="initial",average:raw==="initial"||raw==="unknown"?null:Number(raw),averageDays:28,
    streak:raw==="initial"?known(0):raw==="unknown"||raw==="NaN"?unavailable("unknown"):known(7)};
  return <GamificationPanel model={model}>{children}</GamificationPanel>;
}
export const ReadOnlyContacts = noop, OpportunityWorkspace = noop, RecentContactsCarousel = noop;
export const CoachModule = noop, CoachFace = noop, groupCoachTodos = () => [];
export function IndustryReviewEntry({ children }: { children: ReactNode | ((launcher: ReactNode) => ReactNode) }) {
  return typeof children === "function" ? children(<Button disabled icon="assignIndustries"
    className="industry-review-panel-button">Asignar industrias</Button>) : children;
}

function forbidden(): never { throw Error("Unexpected live operation in planning fixture"); }
export const invalidateIndicatorReads = noop;
export const sharedCalendarBuild = forbidden;
export const networkingContextFromCycles = forbidden, readNetworkingCycles = forbidden;
export const readObjectiveAssignmentsForContacts = forbidden;
const idle = { lastSuccess: null };
export const getGlobalActivitySyncSnapshot = () => idle, getGlobalActivitySyncServerSnapshot = () => idle;
export const subscribeGlobalActivitySync = () => noop;

const subscribe = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  return () => window.removeEventListener("popstate", notify);
};
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);
export function useSearchParams() {
  const query = useSyncExternalStore(subscribe, () => location.search);
  return useMemo(() => new URLSearchParams(query), [query]);
}
function push(href: string) {
  history.pushState(null, "", href);
  dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}
export const useRouter = () => ({ push: forbidden });
export default forwardRef<HTMLAnchorElement, ComponentProps<"a">>(function LocalLink({ href, ...props }, ref) {
  const target = href && (["/", "/planificar"].includes(href.split("?")[0]) || /^\/contactos\?contactId=qa-[\w-]+$/.test(href)) ? href : undefined;
  return <a {...props} ref={ref} href={target} data-fixture-destination={href} aria-disabled={!target || undefined}
    onClick={event => { event.preventDefault(); if (target) push(target); }} />;
});

// These controls are outside the Racha fixture and cannot call real transport.
export async function readSharedCoffeeHistory() { return null; }
export function MeetingManagerEntry() { return null; }
