"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { subscribeGlobalActivitySync, getGlobalActivitySyncSnapshot, getGlobalActivitySyncServerSnapshot } from "../lib/activitySyncExecution";
import { Building2, ChartColumn, ChartSpline, Handshake, MessagesSquare } from "lucide-react";
import { readSharedTrackingSnapshot, invalidateIndicatorReads, peekTrackingSnapshot, peekSharedView, getSharedReadOwner } from "../lib/indicatorReads";
import {getNetworkingDataRevision,getServerNetworkingDataRevision,subscribeNetworkingDataRevision} from "../lib/networkingDataRevision";
import { buildTracking, defaultTrackingFilters, type TrackingSnapshot } from "../lib/trackingModel";
import { selectNetworkingContacts } from "../lib/networkingScope";
import { useWorkspace } from "./WorkspaceState";
import { EditorialFeed } from "./EditorialFeed";
import { HomeGamification, useHomeRefresh } from "./HomeGamification";
import { useTrackingViewFilters } from "./useTrackingViewFilters";
import { readDashboardDetails, type DashboardDetails } from "../lib/dashboardDetails";
import { buildHeadhunterCompanies } from "../lib/cloudData";
import { DEFAULT_CONTACT_FILTERS, filterContacts, type ContactFilters } from "../lib/contactFilters";
import type { ObjectiveRow } from "../lib/readModel";
import { ContactFilterControls } from "./ContactFilterControls";
import { TrackingView, TrackingPyramid, TrackingBars } from "./TrackingView";
import { PlanningCoffeeCreation } from "./PlanningCoffeeCreation";
import { PlanningWeekPanel } from "./PlanningWeekPanel";
import { planningWeekAnchor } from "../lib/planningWeek";
import { planningWeekFutureCoffeeCount } from "../lib/planningFutureCoffee";
import { weeklyProjectedCoffeeTarget } from "../lib/gamificationModel";
import { PlanningRecommendationsPanel } from "./PlanningRecommendationsPanel";
import type { PlanningOmissionTransport } from "./useAccountPlanningOmissions";
import { readPlanningOmissions, writePlanningOmission } from "../lib/planningOmissionStore";
import { supabase } from "../lib/supabaseClient";
import { planningOmissionRuntime } from "../lib/planningOmissionRuntime";
import { readLinkedPlanningReferrals } from "../lib/planningLinkedReferralRead";
import { readPlanningReferrals } from "../lib/planningReferralRead";
import type { PlanningReferral } from "../lib/planningRecommendations";
import { HeadhunterCompanies } from "./HeadhunterCompanies";
import { InteractionTimelineList, groupParticipantsByInteraction, groupSourcesByInteraction } from "./InteractionTimelineList";
import { ReferralActions } from "./ReferralActions";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { ViewSkeleton } from "./ui/ViewSkeleton";

const noSelectedDomains = new Set<string>();

const omissionBuild = {
  buildMode: process.env.NODE_ENV,
  vercelEnvironment: process.env.NEXT_PUBLIC_VERCEL_ENV,
  supabaseOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL,
  devOptIn: process.env.NEXT_PUBLIC_PLANIFICAR_ACCOUNT_OMISSIONS_DEV,
  prodOptIn: process.env.NEXT_PUBLIC_PLANIFICAR_ACCOUNT_OMISSIONS_PROD,
};
const unchangedOrigin = () => () => {};
const serverAppOrigin = () => "";
const browserAppOrigin = () => typeof window === "undefined" ? "" : window.location.origin;
const omissionClient = supabase;
const omissionTransport: PlanningOmissionTransport | undefined = omissionClient ? {
  read: async scope => {
    const rows = await readPlanningOmissions(omissionClient, scope);
    if (planningOmissionRuntime(omissionBuild) === "dev") {
      console.debug("[Planificar DEV] GET user_settings confirmado (cuenta y prefijo de omisiones)");
    }
    return rows;
  },
  write: (scope, episode, state, previous) => writePlanningOmission(omissionClient, scope, episode, state, previous),
} : undefined;

export function ReadOnlyDashboard({ view = "all" }: { view?: "all" | "home" | "planning" | "interactions" | "referrals" } = {}) {
  const appOrigin = useSyncExternalStore(unchangedOrigin, browserAppOrigin, serverAppOrigin);
  const omissionMode = planningOmissionRuntime({ ...omissionBuild, appOrigin });
  const planningOmissionPersistence = omissionMode === "local" ? undefined : omissionTransport;
  const workspace=useWorkspace();
  const dataRevision=useSyncExternalStore(subscribeNetworkingDataRevision,getNetworkingDataRevision,getServerNetworkingDataRevision);
  const [homeHH,setHomeHH]=useState<"all"|"only"|"exclude">("all");
  const [homeGrouped,setHomeGrouped]=useState(false);
  const calendarSyncedAt = useSyncExternalStore(subscribeGlobalActivitySync, getGlobalActivitySyncSnapshot,
    getGlobalActivitySyncServerSnapshot).lastSuccess?.calendar;
  const [snapshot, setSnapshot] = useState<TrackingSnapshot | null>(peekTrackingSnapshot);
  const [snapshotKey,setSnapshotKey]=useState(`0:${dataRevision}:${calendarSyncedAt??""}`);
  const [detailFrame, setDetailFrame] = useState(() => ({ scope: view, owner: getSharedReadOwner(), value: peekSharedView<DashboardDetails>(`dashboard-details:${view}`) }));
  const details = detailFrame.scope === view ? detailFrame.value : null;
  const savedFilters = useTrackingViewFilters();
  const { setFilters, setQuickQuery, setSelectedDomains } = savedFilters;
  const hideFilters = view === "interactions" || view === "referrals";
  // These embedded blocks have no filter controls. Ignore optional URL selections
  // without clearing the state still editable in Inicio/Planificar. Foco and cycle rules remain below.
  const filters = hideFilters || view === "home" ? defaultTrackingFilters : savedFilters.filters;
  const quickQuery = hideFilters ? "" : savedFilters.quickQuery;
  const selectedDomains = hideFilters ? noSelectedDomains : savedFilters.selectedDomains;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true), [error, setError] = useState(false);
  const [detailLoading, setDetailLoading] = useState(true), [detailError, setDetailError] = useState(false);
  const [revision, setRevision] = useState(0);
  const readKey=`${revision}:${dataRevision}:${calendarSyncedAt??""}`;
  const refreshHome = useCallback(() => {invalidateIndicatorReads();setRevision(value => value + 1);}, []);
  useHomeRefresh(view === "home", snapshot?.cycle?.timezone_name, refreshHome);
  const generation = useRef(0);
  const displayedSnapshot = useRef(snapshot);
  displayedSnapshot.current = snapshot;
  useEffect(() => {
    const current = ++generation.current;
    setLoading(true); setError(false); setDetailLoading(view !== "home"); setDetailError(false);
    const publishSnapshot = (value: TrackingSnapshot) => {
      if (generation.current !== current) return;
      setSnapshot(value);
      setSnapshotKey(readKey);
      setFilters(f => ({ ...f, priorityIds: f.priorityIds.filter(id => value.priorities.some(p => p.id === id)) }));
    };
    const primary = readSharedTrackingSnapshot();
    if (view === "home") {
      primary.then(publishSnapshot).catch(() => { if (generation.current === current) setError(true); })
        .finally(() => { if (generation.current === current) setLoading(false); });
    } else {
      // Initial metrics need not wait for supplemental detail. Refreshes publish a
      // complete pair so new cycle/filter inputs never combine with old detail.
      primary.then(value => {
        if (!displayedSnapshot.current) publishSnapshot(value);
      }).catch(() => {}).finally(() => { if (generation.current === current) setLoading(false); });
      Promise.allSettled([primary, readDashboardDetails(view)]).then(([main, detail]) => {
        if (generation.current !== current) return;
        setError(main.status === "rejected");
        setDetailError(detail.status === "rejected");
        if (main.status === "fulfilled" && detail.status === "fulfilled") {
          publishSnapshot(main.value);
          setDetailFrame({ scope: view, owner: getSharedReadOwner(), value: detail.value });
        }
        setDetailLoading(false);
      });
    }
    return () => { generation.current++; };
  }, [revision, dataRevision, calendarSyncedAt, view]);
  const [planningReferrals, setPlanningReferrals] = useState<{ key: string; items: PlanningReferral[] | null; failed: boolean } | null>(null);
  const planningCycleStart = snapshot?.cycle?.started_at ?? null;
  const hasPlanningSnapshot = snapshot !== null;
  const referralReadKey = readKey + ":" + (planningCycleStart ?? "");
  useEffect(() => {
    if (view !== "planning" || !hasPlanningSnapshot) return;
    let active = true;
    readPlanningReferrals(planningCycleStart).then(
      items => { if (active) setPlanningReferrals({ key: referralReadKey, items, failed: false }); },
      () => { if (active) setPlanningReferrals({ key: referralReadKey, items: null, failed: true }); }
    );
    return () => { active = false; };
  }, [view, referralReadKey, planningCycleStart, hasPlanningSnapshot]);
  const [linkedReferrals, setLinkedReferrals] = useState<{ key: string; items: Awaited<ReturnType<typeof readLinkedPlanningReferrals>> | null } | null>(null);
  useEffect(() => {
    if (view !== "planning") return;
    let active = true;
    readLinkedPlanningReferrals().then(
      items => { if (active) setLinkedReferrals({ key: readKey, items }); },
      () => { if (active) setLinkedReferrals({ key: readKey, items: null }); },
    );
    return () => { active = false; };
  }, [view, readKey]);
  const linkedRead = linkedReferrals?.key === readKey ? linkedReferrals : null;
  const referralRead = planningReferrals?.key === referralReadKey ? planningReferrals : null;
  const modeled = useMemo(() => {try{return {value:snapshot?buildTracking(snapshot,filters):null,failed:false};}catch{return {value:null,failed:true};}}, [snapshot, filters]);
  const model=modeled.value;
  // A missing response is not a legacy snapshot. Keep the Planificar shell stable.
  const homeChartModel=useMemo(()=>{if(view!=="home"||modeled.failed)return null;if(homeHH==="all"&&!homeGrouped)return model;try{return snapshot?buildTracking(snapshot,{...defaultTrackingFilters,headhunters:homeHH,groupHeadhunters:homeGrouped}):null;}catch{return null;}},[view,model,modeled.failed,snapshot,homeHH,homeGrouped]);
  const objectives = useMemo<ObjectiveRow[]>(() => (snapshot?.priorities ?? []).filter(p => p.objective_type !== "FUNCTION").map(p => ({
    ...p, objective_name_normalized: p.objective_name, objective_description: "", is_active: true, created_at: "", updated_at: ""
  })), [snapshot]);
  const contactFilterValues = useMemo<ContactFilters>(() => ({ ...DEFAULT_CONTACT_FILTERS,
    networkingFocus: "true", objectiveIds: filters.priorityIds,
    isHeadhunter: filters.headhunters === "only" ? "true" : filters.headhunters === "exclude" ? "false" : "all"
  }), [filters]);
  const baseContacts = useMemo(() => filterContacts(view === "referrals" ? details?.contacts ?? [] : selectNetworkingContacts(details?.contacts ?? []), "", {
    ...DEFAULT_CONTACT_FILTERS, objectiveIds: filters.priorityIds,
    isHeadhunter: filters.headhunters === "all" ? "all" : filters.headhunters === "only" ? "true" : "false"
  }), [details, filters, view]);
  const filteredContacts = useMemo(() => filterContacts(baseContacts, quickQuery, { ...DEFAULT_CONTACT_FILTERS }), [baseContacts, quickQuery]);
  const cycleInteractions = useMemo(() => {
    const start = snapshot?.cycle?.started_at;
    return (details?.interactions ?? []).filter(i => !start || (i.occurred_at && Date.parse(i.occurred_at) >= Date.parse(start)));
  }, [details, snapshot]);
  const contactIds = useMemo(() => new Set(filteredContacts.map(c => c.id)), [filteredContacts]);
  const participants = useMemo(() => (details?.participants ?? []).filter(p => p.contact_id && contactIds.has(p.contact_id)), [details, contactIds]);
  const interactionIds = useMemo(() => new Set(participants.map(p => p.interaction_id)), [participants]);
  const interactions = useMemo(() => cycleInteractions.filter(i => interactionIds.has(i.id)), [cycleInteractions, interactionIds]);
  const companies = useMemo(() => buildHeadhunterCompanies(filteredContacts, interactions, participants), [filteredContacts, interactions, participants]);
  const latest = useMemo(() => {
    if (!selectedDomains.size) return interactions.slice(0, 12);
    const ids = new Set(companies.filter(c => selectedDomains.has(c.domain)).flatMap(c => c.interactionIds));
    return interactions.filter(i => ids.has(i.id)).slice(0, 12);
  }, [interactions, companies, selectedDomains]);
  const contactMap = useMemo(() => new Map((details?.contacts ?? []).map(c => [c.id, c])), [details]);
  const participantMap = useMemo(() => groupParticipantsByInteraction(details?.participants ?? []), [details]);
  const sourceMap = useMemo(() => groupSourcesByInteraction(details?.sources ?? []), [details]);
  const referrals = useMemo(() => (details?.referrals ?? []).filter(r => contactIds.has(r.referredByContactId) || Boolean(r.linkedContactId && contactIds.has(r.linkedContactId))), [details, contactIds]);
  const detailFeedback = <div className="tracking-feedback" aria-live="polite">
    {detailError ? <span role="alert" className="danger-text">No pudimos actualizar el detalle. {details ? "Se conserva la lectura anterior." : ""} <Button onClick={() => setRevision(v => v + 1)}>Reintentar detalle</Button></span>
      : null}
  </div>;
  const cycleFeedback = <>
    {model?.state === "no_cycle" ? <p className="empty-value">No hay una búsqueda activa. Puedes iniciarla en Objetivos.</p> : null}
    {model?.state === "unknown_start" ? <p className="empty-value">Configura el inicio y la zona horaria en Objetivos para ver tus avances.</p> : null}
  </>;
  const [weekPage, setWeekPage] = useState(0);
  const [requestedDay, setRequestedDay] = useState<string | null>(null);
  const weekLabel = useRef<HTMLSpanElement>(null);
  const moveWeek = useCallback((offset: number, focusCalendar = false) => {
    setRequestedDay(null);
    setWeekPage(page => page + offset);
    if (focusCalendar) requestAnimationFrame(() => weekLabel.current?.focus({ preventScroll: true }));
  }, []);
  const weekMonday = useMemo(() => view === "planning" && snapshot
    ? planningWeekAnchor(snapshot.as_of, snapshot.cycle?.timezone_name || "America/Santiago", weekPage).monday : null,
    [view, snapshot, weekPage]);
  const projected = useMemo(() => {
    if (!weekMonday || !snapshot || loading || error || detailLoading || detailError || snapshotKey !== readKey) return null;
    return planningWeekFutureCoffeeCount(snapshot, weekMonday);
  }, [weekMonday, snapshot, loading, error, detailLoading, detailError, snapshotKey, readKey]);
  const weeklyCapacity = projected !== null && projected >= weeklyProjectedCoffeeTarget ? 0
    : weekPage < 0 ? "past" : projected === null ? null : weeklyProjectedCoffeeTarget - projected;
  const blockClass = view === "all" ? "" : "functional-block";
  const operationalStatus = {
    resolved: Boolean(model && details), busy: loading || detailLoading,
    error: error || modeled.failed || detailError ? "No pudimos confirmar todos los datos de este bloque." : "",
    onRetry: refreshHome
  };
  return <div className={`grid tracking-dashboard ${view === "all" ? "" : "structural-view"}${view === "planning" ? " planning-agenda-container" : ""}`} aria-label={view === "all" ? "Seguimiento" : "Filtros y bloques de seguimiento"}>
    {!hideFilters && !workspace && view !== "home" ? <div className="dashboard-filter-bar">
      <ContactFilterControls filters={contactFilterValues} filtersOpen={filtersOpen} onFiltersOpenChange={setFiltersOpen}
        objectiveOptions={objectives} quickQuery={quickQuery} onQuickQueryChange={setQuickQuery}
        quickSearchLabel="Buscar en interacciones y empresas" quickSearchDisabled={!details}
        focusLocked showStatusFilter={false}
        onFiltersChange={next => setFilters(current => ({ ...current, priorityIds: next.objectiveIds,
          headhunters: next.isHeadhunter === "true" ? "only" : next.isHeadhunter === "false" ? "exclude" : "all" }))} />
    </div> : null}
    <div className="tracking-feedback" aria-live="polite">
      {error || modeled.failed || (view === "home" && detailError) || snapshot?.coffeeHistoryError ? <span role="alert" className="danger-text">{snapshot?.coffeeHistoryError&&!error?"No pudimos actualizar las fechas de tus cafés.":"No pudimos actualizar tus avances."} {error&&snapshot ? "Se conserva la última lectura, sin actualizar." : ""} <Button onClick={refreshHome}>Reintentar</Button></span>
        : null}
    </div>
    {view === "home" ? <div className="structural-home-blocks editorial-home-grid">
      <HomeGamification snapshot={snapshot} snapshotKey={snapshotKey} readKey={readKey} loading={loading} error={error} onRetry={refreshHome}><EditorialFeed/></HomeGamification>
      <Panel title="Indicadores de avance" icon={<ChartColumn aria-hidden="true" />} className={`${blockClass} home-pyramid-block`}>
        {model?.state === "ready" ? <TrackingPyramid model={model} /> : cycleFeedback}
      </Panel>
      <Panel title="Evolución de contactos Coffeecitados" icon={<ChartSpline aria-hidden="true" />} className={`${blockClass} home-chart-block`}>
        {homeChartModel?.state === "ready" ? <TrackingBars key={snapshot!.cycle!.id} model={homeChartModel} standalone
          headhunterFilter={homeHH} onHeadhunterFilterChange={setHomeHH} groupHeadhunters={homeGrouped}
          onGroupChange={setHomeGrouped} /> : cycleFeedback}
      </Panel>
    </div> : null}
    {view === "all" ? <Panel title="¿Cómo voy?" className="tracking-main-panel">
      {model?.state === "ready" ? <TrackingView key={snapshot!.cycle!.id} model={model}
        groupHeadhunters={filters.groupHeadhunters}
        onGroupChange={value => setFilters(current => ({ ...current, groupHeadhunters: value }))} /> : null}
      {model?.state === "no_cycle" ? <p className="empty-value">No hay una búsqueda activa. Puedes iniciarla en Objetivos.</p> : null}
      {model?.state === "unknown_start" ? <p className="empty-value">Configura el inicio y la zona horaria en Objetivos para ver tus avances.</p> : null}
    </Panel> : null}
    {view === "planning" ? <div className="planning-layout planning-layout--agenda"><PlanningCoffeeCreation contacts={details?.contacts ?? null} onSaved={refreshHome}>
      <PlanningRecommendationsPanel snapshot={snapshot} details={details} referrals={referralRead?.items ?? null}
        omissionPersistence={planningOmissionPersistence} onlyUpcoming weeklyCapacity={weeklyCapacity} weekMonday={weekMonday} onNextWeek={() => moveWeek(1,true)} detailsOwner={detailFrame.owner}
        agenda={<PlanningWeekPanel snapshot={snapshot} details={details} failed={error || detailError} onSaved={refreshHome}
          weekPage={weekPage} setWeekPage={setWeekPage} requestedDay={requestedDay}
          setRequestedDay={setRequestedDay} moveWeek={moveWeek} weekLabel={weekLabel}/>}
        busy={loading || detailLoading || !referralRead || snapshotKey !== readKey} failed={Boolean(error || detailError || modeled.failed || referralRead?.failed || snapshot?.coffeeHistoryError)} linkedReferrals={linkedRead?.items ?? null} linkedBusy={!linkedRead}
        calendarBusy={loading || detailLoading || snapshotKey !== readKey}
        calendarFailed={Boolean(error || detailError || modeled.failed || snapshot?.coffeeHistoryError)} onRetry={refreshHome} />
    </PlanningCoffeeCreation></div> : null}
    {view !== "home" ? detailFeedback : null}
    {view === "all" || view === "interactions" ? <Panel status={operationalStatus} title="Últimas interacciones" icon={<MessagesSquare aria-hidden="true" />} className={blockClass} caption={hideFilters ? "Interacciones de contactos en foco" : selectedDomains.size ? "Filtradas por empresas headhunter seleccionadas" : "Interacciones según filtros actuales"}>
      {details&&model ? <InteractionTimelineList contactsById={contactMap} interactions={latest} participantsByInteraction={participantMap} sourcesByInteraction={sourceMap} showContactContext
        emptyMessage="Sin interacciones para los filtros actuales." /> : detailLoading||loading?<ViewSkeleton kind="list" label="Interacciones"/>:null}
    </Panel> : null}
    {view === "all" ? <Panel status={operationalStatus} title="Empresas headhunter" icon={<Building2 aria-hidden="true" />} className={blockClass} caption="Resumen por empresa/dominio headhunter">
      {details&&model ? <HeadhunterCompanies rows={companies} selectedDomains={selectedDomains}
        onToggleDomain={domain => setSelectedDomains(old => { const next = new Set(old); if (next.has(domain)) next.delete(domain); else next.add(domain); return next; })}
        onClearSelection={() => setSelectedDomains(new Set())} /> : detailLoading||loading?<ViewSkeleton label="Empresas"/>:null}
    </Panel> : null}
    {view === "all" || view === "referrals" ? <Panel status={operationalStatus} title={view === "all" ? "Contactos referidos" : "Referidos"} icon={<Handshake aria-hidden="true" />} className={blockClass} caption={hideFilters ? "Referidos de contactos en foco" : "Referidos según filtros actuales"}>
      {details&&model ? <ReferralActions rows={referrals} /> : detailLoading||loading?<ViewSkeleton label="Referidos"/>:null}
    </Panel> : null}
  </div>;
}
