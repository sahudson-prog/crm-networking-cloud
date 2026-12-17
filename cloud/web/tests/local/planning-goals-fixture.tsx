// Only bundled by the local browser test. The production writer calls this in-memory adapter.
import { forwardRef, useMemo, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { coffee, trackingFixture } from "../trackingFixtures";
import { defaultCoffeeGoal } from "../../lib/planningCoffeeGoals";
import type { ProductObjectiveType } from "../../lib/readModel";
import { validateTrackingSnapshot, type TrackingSnapshot } from "../../lib/trackingModel";
export { NETWORKING_STATUSES } from "../../lib/networkingStatuses";
export { buildHeadhunterCompanies } from "../../lib/cloudData";
export { OBJECTIVE_TYPES, objectiveTypeLabel, saveObjectiveCoffeeGoal } from "../../lib/cycleObjectiveActions";

import { PlanningPriorityCards as Cards } from "../../components/PlanningPriorityCards";

const params = new URLSearchParams(location.search);
// Width stress case only. Exercise the long badge at three digits without changing the default bands.
const fit120 = params.has("fit120");
export function PlanningPriorityCards(props: ComponentProps<typeof Cards>) {
  return <Cards {...props} bands={params.has("unrated") ? undefined : { cooling: 60, cold: fit120 ? 121 : 120 }} />;
}

const source = trackingFixture();
const now = Date.parse(source.as_of);
source.contacts = [];
source.assignments = [];
source.transitions = [];
source.opportunities = [];
source.priorities = [];
const missingGoals: Record<string, number | null> = params.has("withoutGoal")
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
add("construccion", "Construcción", "INDUSTRY", 3); // Legacy statuses without dated history.
add("anden", "Andén Nativo", "COMPANY", 4, 14);
add("cobalto", "Bodega Cobalto", "COMPANY", 1, params.has("withoutGoal") ? 1 : 7);
add("ops", params.has("longName")
  ? "Gerencia de operaciones, distribución y desarrollo de alianzas comerciales regionales"
  : "Gerencia de operaciones", "ROLE", 3, 15);
if (!params.has("single")) add("com", "Dirección comercial", "ROLE", 0);
const cycle = source.cycle!;
source.coffeeHistory = { participants: source.participants, interactions: source.interactions, sources: source.sources, transitions: [] };
const contacts = source.contacts.map(c => ({...c, display_name: "Contacto " + c.id, company: "", role: "", is_active: true,
  updated_at: source.as_of, contact_phones: [], contact_objective_assignments: source.assignments.filter(a=>a.contact_id===c.id) }));
const test = { reads: 0, calls: 0, failure: false, stale: false };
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
  return validateTrackingSnapshot(structuredClone(source));
};
export const expectedNetworkingCycleId = async () => cycle.id;
export const readAllActiveContacts = async () => contacts;
export const readWorkspaceTodos = async () => [];
export const readObjectives = async () => source.priorities;
export const readAllInteractions = async () => source.interactions;
export const readInteractionParticipants = async () => source.participants;
export const readExternalSourcesForInteractions = async () => [];
export const readDashboardReferrals = async () => [];
export const readSharedView = <T,>(_: string, read: () => Promise<T>) => read();
export const peekSharedView = () => null, peekTrackingSnapshot = () => null;

const pass = ({ children }: { children: ReactNode }) => children;
const noop = () => null;
export const AuthGate = pass, SystemAccessProvider = pass, OnboardingProvider = pass;
export const useSystemAccess = () => ({ status: "ready", grantedCapabilities: [] });
export const useOnboarding = () => ({ routeReady: true, loading: false, replay: noop });
export const CalendarEntryRead = noop, MeetingManagerHost = noop;
export const ActivitySyncButton = () => <span className="meta">DEV · Guardado simulado</span>;
export const InvitationButton = noop, PublicLanding = noop, EditorialFeed = noop;
export const HomeGamification = noop, useHomeRefresh = noop, ReferralActions = noop;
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
  const target = href && ["/", "/planificar"].includes(href.split("?")[0]) ? href : undefined;
  return <a {...props} ref={ref} href={target} aria-disabled={!target || undefined}
    onClick={event => { event.preventDefault(); if (target) push(target); }} />;
});
