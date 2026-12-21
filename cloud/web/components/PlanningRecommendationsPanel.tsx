"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import type { DashboardDetails } from "../lib/dashboardDetails";
import { cleanContactCompany, cleanContactRole, joinCompact } from "../lib/format";
import { hasReferralChannel, limitPlanningRecommendations, planningContactChannels, planningReferralRegisteredLabel, planningRecommendationCopy, planningRecommendations, planningUrgencyDetail, type PlanningRecommendation, type PlanningReferral } from "../lib/planningRecommendations";
import { planningFutureCoffeeFilters, type FutureCoffeeType } from "../lib/planningFutureCoffeeFilters";
import { planningFutureInvites, type FutureCoffeeInvite } from "../lib/planningFutureInvites";
import { planningFutureCoffeeEvidence, type LinkedPlanningReferral } from "../lib/planningFutureCoffee";
import { readAllActiveContacts } from "../lib/cloudData";
import { getSharedReadOwner, subscribeSharedReadOwner } from "../lib/indicatorReads";
import { readPlanningReferral } from "../lib/planningReferralRead";
import { weeklyProjectedCoffeeTarget } from "../lib/gamificationModel";
import { localDateTimeValue } from "../lib/networkingCycleTime";
import type { TrackingSnapshot } from "../lib/trackingModel";
import { CoachMokaAvatar } from "./CoachMokaAvatar";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { ReferralEditorDialog } from "./ReferralEditorDialog";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { ImportTabs } from "./ImportTabs";
import { Button } from "./ui/Button";
import { PlanningCoffeeAction } from "./PlanningCoffeeCreation";
import { Icon } from "./ui/Icon";
import { Panel } from "./ui/Panel";
import { ViewSkeleton } from "./ui/ViewSkeleton";
import { useAccountPlanningOmissions, type PlanningOmissionTransport } from "./useAccountPlanningOmissions";

type Props = {
  snapshot: TrackingSnapshot | null; details: DashboardDetails | null;
  referrals: PlanningReferral[] | null; busy: boolean; failed: boolean; onRetry: () => void;
  calendarBusy: boolean; calendarFailed: boolean;
  linkedReferrals: LinkedPlanningReferral[] | null; linkedBusy: boolean;
  onlyUpcoming?: boolean;
  agenda?: ReactNode;
  weeklyCapacity?: number | "past" | null;
  weekMonday?: string | null;
  onNextWeek?: () => void;
  detailsOwner?: string | null;
  // Omitted by the live view until account persistence is separately enabled.
  omissionPersistence?: PlanningOmissionTransport;
};
type InviteCard = FutureCoffeeInvite & { kind: "invite" };
type CoachCard = PlanningRecommendation | InviteCard;
type ReferralCard = Extract<PlanningRecommendation, { kind: "referral" }>;
type ThankCard = Extract<PlanningRecommendation, { kind: "thank" | "reconnect" }>;
const coachTabs = ["commitments", "upcoming"] as const;
const futureCoffeeGoal = 5;
const thanksMessage = "Hola, gracias por el café y por tu tiempo.";
const thanksSubject = "Agradecimiento por el café";

const omissionPrefix = "coffeecito.planificar.omit.v1:";
const exposurePrefix = "coffeecito.planificar.invite-exposure.v1:";
const noOwner = () => null;
type Exposures = Record<string, string[]>;
function readExposures(key: string): Exposures {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).flatMap(([id, days]) =>
      id.startsWith("invite:") && Array.isArray(days)
        ? [[id, [...new Set(days.filter((day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort().slice(0,3)]] : []));
  } catch { return {}; }
}
const noOmissions: ReadonlySet<string> = new Set();
function inviteOmissionGroups(entries: Record<string, number>) {
  const groups = new Map<string, { id: string; cycle: string }[]>();
  for (const id of Object.keys(entries)) {
    const parsed = /^invite:([\w-]+):([\w-]+)$/.exec(id);
    if (!parsed) continue;
    const [,cycle,contact] = parsed;
    const rows = groups.get(contact) ?? [];
    rows.push({ id, cycle });
    groups.set(contact, rows);
  }
  return groups;
}
function followUpOmission(id: string) {
  const thank = /^thank:([\w-]+):([\w-]+):[\w-]+$/.exec(id);
  if (thank) return { id, kind: "thank" as const, contactId: thank[1], source: thank[2] };
  const referral = /^referral:([\w-]+):([\w-]+)$/.exec(id);
  if (referral) return { id, kind: "referral" as const, contactId: referral[1], source: referral[2] };
  const radar = /^radar:([\w-]+):(-?\d+)$/.exec(id);
  if (radar) return { id, kind: "radar" as const, contactId: radar[1], source: radar[2] };
  return null;
}
function readOmissions(owner: string): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(omissionPrefix + owner) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, expiration]) => /^(thank|referral|radar|invite):/.test(id) &&
      typeof expiration === "number" && Number.isFinite(expiration) && expiration > Date.now()));
  } catch { return {}; }
}

function RecommendationAge({ prefix, attention, detail }: {
  prefix: string; attention: PlanningRecommendation["urgency"]["attention"]; detail: string | null;
}) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const closeTimer = useRef<number | undefined>(undefined);
  const clearCloseTimer = () => window.clearTimeout(closeTimer.current);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  return <strong className="planning-recommendation-age" data-attention={attention}>
    {detail ? <Popover.Root open={open} onOpenChange={next => { clearCloseTimer(); setOpen(next); }}>
      <Popover.Trigger asChild>
        <button type="button" className="planning-recommendation-age-trigger"
          aria-label={prefix + ": ver urgencia del agradecimiento"} aria-describedby={open ? descriptionId : undefined}
          onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setOpen(true); }}
          onPointerEnter={event => { if (event.pointerType === "mouse") { clearCloseTimer(); setOpen(true); } }}
          onPointerLeave={event => {
            if (event.pointerType === "mouse" && !event.currentTarget.matches(":focus-visible")) {
              clearCloseTimer();
              closeTimer.current = window.setTimeout(() => setOpen(false), 180);
            }
          }}>{prefix}</button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="planning-recommendation-urgency-popup" aria-label="Urgencia del agradecimiento"
          align="start" sideOffset={5} collisionPadding={12} onPointerEnter={clearCloseTimer}
          onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}
          onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}>
          <span id={descriptionId}>{detail}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root> : prefix}
  </strong>;
}

export function PlanningRecommendationsPanel({ snapshot, details, referrals, busy, failed, calendarBusy, calendarFailed, linkedReferrals, linkedBusy, onRetry, onlyUpcoming = false, agenda, weeklyCapacity, weekMonday, detailsOwner, onNextWeek, omissionPersistence }: Props) {
  const [tab, setTab] = useState<(typeof coachTabs)[number]>("commitments");
  const activeTab = onlyUpcoming ? "upcoming" : tab;
  const [futureType, setFutureType] = useState<FutureCoffeeType | null>(null);
  const [futureObjective, setFutureObjective] = useState<string | null>(null);
  const tabId = useId();
  const list = useRef<HTMLDivElement>(null);
  function selectTab(item: (typeof coachTabs)[number]) {
    setTab(item);
    if (list.current) list.current.scrollTop = 0;
  }
  const owner = useSyncExternalStore(subscribeSharedReadOwner, getSharedReadOwner, noOwner);
  const cycleId = snapshot?.cycle?.id ?? null;
  const account = useAccountPlanningOmissions(omissionPersistence, detailsOwner === owner ? owner : null, cycleId);
  const accountEnabled = Boolean(omissionPersistence);
  const dialogScope = accountEnabled && cycleId && owner ? JSON.stringify([owner,cycleId]) : owner;
  const [omissions, setOmissions] = useState<{ owner: string; entries: Record<string, number> } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editor, setEditor] = useState<{ card: ReferralCard } | null>(null);
  const [thanks, setThanks] = useState<ThankCard | null>(null);
  const [pending, setPending] = useState(false);
  const [exposures, setExposures] = useState<{ key: string; entries: Exposures } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [commitmentAnnouncement, setCommitmentAnnouncement] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const omittedToggle = useRef<HTMLButtonElement | null>(null);
  const omittedDialog = useRef<HTMLDivElement | null>(null);
  const [omittedDialogOwner, setOmittedDialogOwner] = useState<string | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState("");
  const followUpOmittedTrigger = useRef<HTMLButtonElement | null>(null);
  const followUpOmittedBody = useRef<HTMLDivElement | null>(null);
  const [followUpOmittedOwner, setFollowUpOmittedOwner] = useState<string | null>(null);
  const [followUpRestored, setFollowUpRestored] = useState("");
  const [omissionAnnouncement, setOmissionAnnouncement] = useState("");
  useEffect(() => {
    if (followUpOmittedOwner && followUpOmittedOwner !== dialogScope) { setFollowUpOmittedOwner(null); setFollowUpRestored(""); }
  }, [followUpOmittedOwner, dialogScope]);
  useEffect(() => {
    if (omittedDialogOwner && omittedDialogOwner !== dialogScope) { setOmittedDialogOwner(null); setRestoreFeedback(""); }
  }, [omittedDialogOwner, dialogScope]);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);

  useEffect(() => {
    if (!owner || accountEnabled) return;
    const sync = () => setOmissions({ owner, entries: readOmissions(owner) });
    const onStorage = (event: StorageEvent) => { if (event.key === omissionPrefix + owner || event.key === null) sync(); };
    sync();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [owner, accountEnabled]);
  const exposureKey = owner && snapshot?.cycle ? exposurePrefix + owner + ":" + snapshot.cycle.id : null;
  const exposureDay = useMemo(() => {
    try { return localDateTimeValue(new Date(now), snapshot?.cycle?.timezone_name || "America/Santiago").slice(0, 10); }
    catch { return null; }
  }, [now, snapshot?.cycle?.timezone_name]);
  const scopedExposures = exposures?.key === exposureKey ? exposures?.entries : null;
  useEffect(() => {
    if (!exposureKey) return;
    const sync = () => setExposures({ key: exposureKey, entries: readExposures(exposureKey) });
    const onStorage = (event: StorageEvent) => { if (event.key === exposureKey || event.key === null) sync(); };
    sync();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [exposureKey]);
  const restoredDays = useMemo(() => {
    const days = new Map<string, string>();
    for (const row of account.frame?.confirmed?.values() ?? []) {
      if (row.state === "restored" && row.episode.startsWith("invite:")) {
        try { days.set(row.episode, localDateTimeValue(new Date(row.updatedAt), snapshot?.cycle?.timezone_name || "America/Santiago").slice(0,10)); }
        catch { /* Keep the browser exposure unchanged if its time zone is not valid. */ }
      }
    }
    return days;
  }, [account.frame?.confirmed, snapshot?.cycle?.timezone_name]);
  const exposureAfterRestore = (id: string, day: string) => day > (restoredDays.get(id) ?? "");
  const suppressedByExposure = useMemo(() => exposureDay && scopedExposures
    ? new Set(Object.entries(scopedExposures).filter(([id, days]) => days.filter(day => day < exposureDay && day > (restoredDays.get(id) ?? "")).length >= 3).map(([id]) => id))
    : noOmissions, [exposureDay, scopedExposures, restoredDays]);
  const scoped = useMemo(() => {
    if (!accountEnabled) return owner && omissions?.owner === owner ? omissions : null;
    if (!owner || !account.frame?.confirmed) return null;
    const entries: Record<string, number> = {};
    for (const row of account.frame.confirmed.values()) {
      if (row.state === "omitted") entries[row.episode] = Number.MAX_SAFE_INTEGER;
    }
    for (const [episode, state] of account.frame.pending) {
      if (state === "omitted") entries[episode] = Number.MAX_SAFE_INTEGER;
      else delete entries[episode];
    }
    return { owner, entries };
  }, [accountEnabled, account.frame, omissions, owner]);
  const omissionReadError = accountEnabled && account.frame?.readFailed;
  const omissionWriteError = accountEnabled && account.frame?.writeFailed;
  const omissionWaiting = accountEnabled && Boolean(cycleId) && !scoped;
  const omissionError = omissionReadError || omissionWriteError ? <p className="planning-recommendation-feedback" role="alert">
    {omissionReadError ? "No pudimos actualizar los omitidos." : "No pudimos guardar el cambio."}{" "}
    {omissionReadError && <button type="button" onClick={account.retry}>Reintentar</button>}
  </p> : null;
  const omitted = useMemo(() => scoped ? new Set(Object.keys(scoped.entries)) : noOmissions, [scoped]);
  const omissionHistory = useMemo(() => scoped ? inviteOmissionGroups(scoped.entries) : null, [scoped]);
  const omittedContacts = useMemo(() => {
    if (!omissionHistory || !owner || detailsOwner !== owner || !details) return [];
    return details.contacts.filter(c => c.is_active && c.display_name.trim() && omissionHistory.has(c.id))
      .sort((a,b) => a.display_name.localeCompare(b.display_name, "es-CL") || a.id.localeCompare(b.id));
  }, [details, detailsOwner, omissionHistory, owner]);
  const unavailableOmissions = (omissionHistory?.size ?? 0) - omittedContacts.length;
  const followUpOmissions = useMemo(() => scoped
    ? Object.keys(scoped.entries).map(followUpOmission).filter(item => item !== null) : null, [scoped]);
  const followUpOmittedRows = useMemo(() => {
    if (!followUpOmissions || !owner || detailsOwner !== owner || !details) return [];
    const names = new Map(details.contacts.filter(c => c.is_active && c.display_name.trim()).map(c => [c.id, c.display_name]));
    const registeredReferrals = new Map((referrals ?? []).map(r => [r.id, r]));
    const coffeeDates = new Map(snapshot?.coffeeHistory?.interactions.map(i => [i.id, i.occurred_at]));
    const dateLabel = (instant: number) => {
      if (!Number.isFinite(instant)) return "";
      const day = new Date(instant);
      try { return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: snapshot?.cycle?.timezone_name || "America/Santiago" }).format(day); }
      catch { return ""; }
    };
    return followUpOmissions.flatMap(item => {
      const name = names.get(item.contactId);
      if (!name) return [];
      const ref = item.kind === "referral" ? registeredReferrals.get(item.source) : null;
      const label = item.kind === "referral" ? "Referido sin datos" + (ref?.referredByContactId === item.contactId ? " · " + ref.referredName : "")
        : item.kind === "radar" ? joinCompact(["Radar", dateLabel(Number(item.source))], " · ")
        : joinCompact(["Seguimiento del café", dateLabel(Date.parse(coffeeDates.get(item.source) ?? ""))], " · ");
      return [{ id: item.id, name, label }];
    }).sort((a,b) => a.name.localeCompare(b.name, "es-CL") || a.label.localeCompare(b.label, "es-CL") || a.id.localeCompare(b.id));
  }, [details, detailsOwner, followUpOmissions, owner, referrals, snapshot]);
  function closeFollowUpOmitted() {
    setFollowUpOmittedOwner(null);
    setFollowUpRestored("");
    requestAnimationFrame(() => followUpOmittedTrigger.current?.focus());
  }
  function restoreFollowUp(id: string) {
    if (!scoped || followUpOmittedOwner !== dialogScope || getSharedReadOwner() !== scoped.owner
      || !followUpOmittedRows.some(row => row.id === id)) return;
    if (accountEnabled) {
      void account.decide(id, "restored");
      requestAnimationFrame(() => followUpOmittedBody.current?.querySelector<HTMLElement>("button")?.focus());
      return;
    }
    const entries = { ...scoped.entries, ...readOmissions(scoped.owner) };
    if (!(id in entries) || !followUpOmission(id)) return;
    delete entries[id];
    try { localStorage.setItem(omissionPrefix + scoped.owner, JSON.stringify(entries)); }
    catch { /* The restoration remains scoped to this view. */ }
    setOmissions({ owner: scoped.owner, entries });
    setFollowUpRestored("Seguimiento restituido. Se mostrará si aún corresponde.");
    requestAnimationFrame(() => followUpOmittedBody.current?.querySelector<HTMLElement>("button")?.focus());
  }
  function closeOmitted() {
    setOmittedDialogOwner(null);
    setRestoreFeedback("");
    requestAnimationFrame(() => omittedToggle.current?.focus());
  }
  function restore(contactId: string) {
    if (!scoped || omittedDialogOwner !== dialogScope || getSharedReadOwner() !== scoped.owner
      || !omittedContacts.some(contact => contact.id === contactId)) return;
    if (accountEnabled && cycleId) {
      void account.decide("invite:" + cycleId + ":" + contactId, "restored");
      requestAnimationFrame(() => omittedDialog.current?.querySelector<HTMLElement>("button")?.focus());
      return;
    }
    // Keep other kinds of dismissals intact, and never scan storage keys
    // for accounts/cycles: only use this owner and cycles proven by these IDs.
    const entries = { ...scoped.entries, ...readOmissions(scoped.owner) };
    const explicit = inviteOmissionGroups(entries).get(contactId);
    if (!explicit?.length) return;
    const cycles = new Set(explicit.map(row => row.cycle));
    if (snapshot?.cycle?.id) cycles.add(snapshot.cycle.id);
    for (const { id } of explicit) delete entries[id];
    try {
      for (const cycle of cycles) {
        const key = exposurePrefix + scoped.owner + ":" + cycle;
        if (key === exposureKey) continue;
        const prior = readExposures(key);
        const anchor = "invite:" + cycle + ":" + contactId;
        if (!(anchor in prior)) continue;
        delete prior[anchor];
        localStorage.setItem(key, JSON.stringify(prior));
      }
      localStorage.setItem(omissionPrefix + scoped.owner, JSON.stringify(entries));
    } catch { /* Restore remains scoped to this view if storage is blocked. */ }
    if (exposureKey && snapshot?.cycle?.id) {
      const anchor = "invite:" + snapshot.cycle.id + ":" + contactId;
      setExposures(current => {
        const next = { ...readExposures(exposureKey), ...(current?.key === exposureKey ? current.entries : {}) };
        delete next[anchor];
        return { key: exposureKey, entries: next };
      });
    }
    setOmissions({ owner: scoped.owner, entries });
    setRestoreFeedback("Candidato restituido. Volverá a competir si sigue siendo elegible.");
    requestAnimationFrame(() => omittedDialog.current?.querySelector<HTMLElement>("button")?.focus());
  }
  function omit(card: CoachCard, button: HTMLButtonElement) {
    if (!scoped || getSharedReadOwner() !== scoped.owner) return;
    if (accountEnabled) {
      void account.decide(card.id, "omitted");
      requestAnimationFrame(() => (card.kind === "invite" ? omittedToggle.current : followUpOmittedTrigger.current)?.focus());
      return;
    }
    const entries = { ...readOmissions(scoped.owner), ...scoped.entries };
    if (card.kind === "radar") {
      // Keep only the last dismissed Radar anchor per person, without reviving
      // an unchanged recommendation at the existing 90-day generic expiry.
      const key = "radar:" + card.contact.id + ":";
      for (const id of Object.keys(entries)) if (id.startsWith(key)) delete entries[id];
    }
    entries[card.id] = agenda || card.kind === "radar" || card.kind === "invite" ? Number.MAX_SAFE_INTEGER : Date.now() + 90 * 86_400_000;
    try { localStorage.setItem(omissionPrefix + scoped.owner, JSON.stringify(entries)); }
    catch { /* In-memory only if this browser blocks localStorage. */ }
    setOmissions({ owner: scoped.owner, entries });
    if (agenda && card.kind !== "invite") {
      setCommitmentAnnouncement("");
      setOmissionAnnouncement("Sugerencia omitida");
    } else setAnnouncement("Se omitió esta sugerencia en este navegador.");
    const panel = button.closest(".planning-recommendations-panel, .planning-commitments-panel");
    requestAnimationFrame(() => {
      const next = [...(panel?.querySelectorAll<HTMLElement>(".planning-recommendation-primary:not([disabled])") ?? [])].find(el => el.getClientRects().length);
      (next ?? (agenda && card.kind !== "invite" ? followUpOmittedTrigger.current
        : panel?.querySelector<HTMLElement>(".planning-recommendation-feedback[role=status]")))?.focus();
    });
  }

  const followUpMode = Boolean(agenda);
  const allCommitments = useMemo(() => !busy && !failed && snapshot && details && referrals
    ? planningRecommendations(snapshot, details.contacts, referrals, details.interactions, now, details.participants, noOmissions, false, followUpMode ? "follow-up" : "legacy")
    : null, [busy, failed, snapshot, details, referrals, now, followUpMode]);
  const cards = useMemo(() => {
    if (!allCommitments || !snapshot || !details || !referrals || omissionWaiting) return null;
    // Omitting a commitment can expose an alternative for the same person;
    // preserve that behavior, while suggestions still exclude all eligible commitments.
    if ([...omitted].some(id => !id.startsWith("invite:"))) {
      return planningRecommendations(snapshot, details.contacts, referrals, details.interactions, now, details.participants, omitted, true, followUpMode ? "follow-up" : "legacy");
    }
    return limitPlanningRecommendations(allCommitments, followUpMode);
  }, [allCommitments, snapshot, details, referrals, now, omitted, followUpMode, omissionWaiting]);
  const committedPeople = useMemo(() => new Set(allCommitments ? [...allCommitments.today, ...allCommitments.week, ...allCommitments.pending].map(card => card.contact.id) : []),
    [allCommitments]);
  const freshFuture = useMemo(() => !calendarBusy && !calendarFailed && snapshot
    ? planningFutureCoffeeEvidence(snapshot, now) : null, [calendarBusy, calendarFailed, snapshot, now]);
  const [lastFuture, setLastFuture] = useState<{ owner: string; data: NonNullable<typeof freshFuture> } | null>(null);
  useEffect(() => {
    if (owner && freshFuture) setLastFuture({ owner, data: freshFuture });
  }, [owner, freshFuture]);
  // A retry cannot turn a previously known agenda into a confirmed zero.
  const retainedFuture = owner && lastFuture?.owner === owner ? lastFuture.data : null;
  const future = freshFuture ?? retainedFuture;
  const futureFilters = useMemo(() => !onlyUpcoming && snapshot ? planningFutureCoffeeFilters(snapshot, freshFuture) : null, [onlyUpcoming, snapshot, freshFuture]);
  const typeFilter = futureFilters?.types.find(item => item.id === futureType);
  const availableObjectives = useMemo(() => futureFilters?.objectives.filter(item => item.type === futureType) ?? [], [futureFilters, futureType]);
  const objectiveFilter = availableObjectives.find(item => item.id === futureObjective);
  const futureContactIds = objectiveFilter?.contactIds ?? typeFilter?.contactIds ?? null;
  const futureObjectiveIds = useMemo(() => futureType === null ? null
    : new Set(objectiveFilter ? [objectiveFilter.id] : availableObjectives.map(item => item.id)), [futureType, objectiveFilter, availableObjectives]);
  const batchSize = typeof weeklyCapacity === "number" ? Math.min(3, weeklyCapacity) : null;
  const inviteOptions = useMemo(() => {
    if (busy || failed || linkedBusy || !snapshot || !details || !referrals || !linkedReferrals
      || (owner && (!scoped || exposureKey && !scopedExposures))) return null;
    return planningFutureInvites({ snapshot, contacts: details.contacts, interactions: details.interactions, now,
      referrals: linkedReferrals, eligibleContactIds: futureContactIds, eligibleObjectiveIds: futureObjectiveIds,
      commitments: committedPeople, omitted, shownThreeDays: suppressedByExposure, includeAll: onlyUpcoming, planificarBatch: onlyUpcoming ? batchSize ?? 0 : undefined });
  }, [busy, failed, linkedBusy, snapshot, details, referrals, linkedReferrals, now, omitted, owner, scoped, exposureKey, scopedExposures, suppressedByExposure, futureContactIds, futureObjectiveIds, onlyUpcoming, batchSize, committedPeople]);
  const pageKey = onlyUpcoming ? JSON.stringify([owner, snapshot?.cycle?.id, weekMonday, weeklyCapacity]) : null;
  const [paging, setPaging] = useState<{ key: string; limit: number; added: readonly string[] } | null>(null);
  const currentPage = pageKey && paging?.key === pageKey ? paging : null;
  const displayedInvites = useMemo(() => weeklyCapacity === undefined ? inviteOptions
    : batchSize && inviteOptions
      ? inviteOptions.slice(0, currentPage?.limit ?? batchSize) : null, [weeklyCapacity, batchSize, inviteOptions, currentPage?.limit]);
  const hasNext = Boolean(displayedInvites?.length && inviteOptions && inviteOptions.length > displayedInvites.length);
  const appendTarget = useRef<{ key: string; id: string; collapse?: boolean } | null>(null);
  const [appendAnnouncement, setAppendAnnouncement] = useState("");
  useEffect(() => {
    setPaging(current => current?.key === pageKey ? current : null);
    setAppendAnnouncement("");
    if (appendTarget.current?.key !== pageKey) appendTarget.current = null;
  }, [pageKey]);
  useEffect(() => {
    const target = appendTarget.current;
    const rail = list.current;
    if (!target || target.key !== pageKey || !rail
      || (target.collapse ? currentPage !== null : !currentPage?.added.includes(target.id))) return;
    const frame = requestAnimationFrame(() => {
      const card = Array.from(rail.querySelectorAll<HTMLElement>("[data-invite-id]")).find(el => el.dataset.inviteId === target.id);
      if (!card || appendTarget.current !== target) return;
      appendTarget.current = null;
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
      card.focus({ preventScroll: true });
      if (/(auto|scroll)/.test(getComputedStyle(rail).overflowY)) {
        if (target.collapse) rail.scrollTo({ top: 0, behavior });
        else rail.scrollBy({ top: card.getBoundingClientRect().top - rail.getBoundingClientRect().top - 3, behavior });
      } else {
        card.scrollIntoView({ behavior, block: "start" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pageKey, currentPage, displayedInvites]);
  function appendInvitePage() {
    if (!pageKey || !hasNext || !displayedInvites || !inviteOptions || !batchSize || appendTarget.current) return;
    const added = inviteOptions.slice(displayedInvites.length, displayedInvites.length + batchSize).map(card => card.id);
    if (!added.length) return;
    appendTarget.current = { key: pageKey, id: added[0] };
    setPaging({ key: pageKey, limit: displayedInvites.length + added.length, added });
    setAppendAnnouncement(added.length === 1 ? "Se agregó un candidato." : "Se agregaron " + added.length + " candidatos.");
  }
  function collapseInvitePages() {
    if (!pageKey || !currentPage || !displayedInvites?.length) return;
    appendTarget.current = { key: pageKey, id: displayedInvites[0].id, collapse: true };
    setPaging(null);
    setAppendAnnouncement("Se muestran los candidatos del cupo inicial.");
  }
  const capacityMessage = weeklyCapacity === "past" ? "Esta semana ya terminó."
    : weeklyCapacity === null ? "Aún no podemos confirmar cuántos cafés faltan esta semana."
    : weeklyCapacity === 0 ? "Tu semana está completa"
    : typeof weeklyCapacity === "number"
    ? (weeklyCapacity === 1 ? "Te falta " : "Te faltan ") + weeklyCapacity + " para tu meta de " + weeklyProjectedCoffeeTarget + " cafés esta semana." : null;
  useEffect(() => {
    const rail = list.current;
    if (activeTab !== "upcoming" || !exposureKey || !exposureDay || !scopedExposures || !displayedInvites?.length || !rail) return;
    const eligible = new Set(displayedInvites.map(card => card.id));
    const visible = new Map<HTMLElement, number>();
    const timers = new Map<HTMLElement, number>();
    const clear = (element: HTMLElement) => { const id = timers.get(element); if (id !== undefined) window.clearTimeout(id); timers.delete(element); };
    const consider = (element: HTMLElement, ratio: number) => {
      clear(element);
      const id = element.dataset.inviteId;
      if (!id || !eligible.has(id) || ratio < 0.6 || document.visibilityState !== "visible"
        || !exposureAfterRestore(id, exposureDay)
        || (scopedExposures[id]?.filter(day => exposureAfterRestore(id, day)).length ?? 0) >= 3
        || scopedExposures[id]?.includes(exposureDay)) return;
      const activeOwner = owner;
      timers.set(element, window.setTimeout(() => {
        timers.delete(element);
        if (!element.isConnected || document.visibilityState !== "visible" || getSharedReadOwner() !== activeOwner) return;
        const persisted = readExposures(exposureKey);
        setExposures(current => {
          if (current?.key !== exposureKey) return current;
          const entries = { ...persisted, ...current.entries };
          const days = [...new Set([...(persisted[id] ?? []), ...(current.entries[id] ?? []), exposureDay])].filter(day => exposureAfterRestore(id, day)).sort().slice(0,3);
          if (current.entries[id]?.join() === days.join()) return current;
          entries[id] = days;
          return { key: exposureKey, entries };
        });
      }, 1000));
    };
    // Root is the visible viewport, so an offscreen panel is not an impression
    // even if a card intersects the inner scroller's own dimensions.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        visible.set(element, entry.intersectionRatio);
        consider(element, entry.intersectionRatio);
      }
    }, { threshold: 0.6 });
    for (const element of rail.querySelectorAll<HTMLElement>("[data-invite-id]")) observer.observe(element);
    const onVisibility = () => { for (const [element, ratio] of visible) consider(element, ratio); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      for (const element of timers.keys()) clear(element);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeTab, exposureKey, exposureDay, scopedExposures, displayedInvites, owner, restoredDays]);
  useEffect(() => {
    if (!exposureKey || exposures?.key !== exposureKey) return;
    try { localStorage.setItem(exposureKey, JSON.stringify(exposures.entries)); }
    catch { /* The frame stays scoped in memory if storage is blocked. */ }
  }, [exposureKey, exposures]);
  function returnFocus() {
    const button = opener.current;
    opener.current = null;
    requestAnimationFrame(() => { if (button?.isConnected) button.focus(); });
  }

  async function editReferral(card: ReferralCard, button: HTMLButtonElement) {
    if (pending) return;
    opener.current = button;
    setPending(true);
    (agenda ? setCommitmentAnnouncement : setAnnouncement)("");
    try {
      const [referral, contacts] = await Promise.all([readPlanningReferral(card.referral.id, card.contact.id), readAllActiveContacts(true)]);
      if (!referral?.updatedAt || hasReferralChannel(referral)) {
        (agenda ? setCommitmentAnnouncement : setAnnouncement)("Este referido ya no está pendiente.");
        onRetry();
        return;
      }
      const currentReferrer = contacts.find(contact => contact.id === card.contact.id);
      if (!currentReferrer?.is_active || !currentReferrer.networking_focus
        || !["Cita concretada", "Agradecimiento enviado"].includes(currentReferrer.networking_status)) {
        (agenda ? setCommitmentAnnouncement : setAnnouncement)("Este referido ya no está pendiente.");
        onRetry();
        return;
      }
      setEditor({ card: { ...card, contact: currentReferrer, referral } });
    } catch {
      (agenda ? setCommitmentAnnouncement : setAnnouncement)("No pudimos abrir el referido. Intenta de nuevo.");
    } finally { setPending(false); }
  }

  function row(card: CoachCard) {
    const { contact } = card;
    const subtitle = joinCompact([cleanContactRole(contact.role), cleanContactCompany(contact.company)]);
    const compactFollowUp = followUpMode && card.kind !== "invite";
    const initials = contact.display_name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toLocaleUpperCase("es-CL");
    const copy = card.kind === "invite" ? { prefix: null, detail: card.reason }
      : compactFollowUp && card.kind === "referral" ? { prefix: null, detail: "Te falta el dato de contacto del referido." }
      : planningRecommendationCopy(card, now, snapshot?.cycle?.timezone_name);
    const referralAge = compactFollowUp && card.kind === "referral"
      ? planningReferralRegisteredLabel(card.at, now, snapshot?.cycle?.timezone_name) : null;
    const channels = card.kind === "referral" ? planningContactChannels(contact) : card;
    const subject = card.kind === "thank" ? thanksSubject : card.kind === "reconnect" ? "Retomemos la conversación" : card.kind === "radar" ? "Una novedad profesional" : card.kind === "invite" ? "¿Coordinamos un café?" : "Datos de contacto del referido";
    const message = card.kind === "thank" ? thanksMessage
      : card.kind === "reconnect" ? "Hola, quería retomar nuestra conversación y contarte qué me sirvió del café:\n\n[Agrega un detalle de lo que conversaron]"
      : card.kind === "radar" ? "Hola, espero que estés bien. Quería contarte una novedad profesional:\n\n[Completa tu novedad aquí]"
      : card.kind === "invite" ? "Hola, ¿te tinca que coordinemos un café para conversar?"
      : "Hola, ¿me podrías compartir los datos de contacto de " + card.referral.referredName.trim().replace(/\s+/g, " ") + "? ¡Gracias!";
    const email = channels.email ? "mailto:" + encodeURIComponent(channels.email)
      + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(message) : null;
    const whatsapp = channels.whatsapp ? "https://wa.me/" + channels.whatsapp + "?text=" + encodeURIComponent(message) : null;
    return <li key={card.id} className={"planning-recommendation" + (compactFollowUp ? " planning-followup-row" : "")} data-invite-id={card.kind === "invite" ? card.id : undefined}
      tabIndex={card.kind === "invite" ? -1 : undefined} data-new-invite={card.kind === "invite" && currentPage?.added.includes(card.id) || undefined}>
      {!compactFollowUp && <span className="planning-recommendation-avatar" aria-hidden="true">{initials}</span>}
      <div className="planning-recommendation-body">
        {card.kind === "invite" ? <div className="planning-candidate-heading">
          <h4 className="planning-recommendation-name">
            <Link href={"/contactos?contactId=" + encodeURIComponent(contact.id)}>{contact.display_name}</Link>
          </h4>
          {card.referredBy && <Link className="planning-candidate-referrer"
            href={"/contactos?contactId=" + encodeURIComponent(card.referredBy.id)}
            aria-label={"Referido por " + card.referredBy.name + ": ver ficha"}>Referido</Link>}
        </div> : <h4 className="planning-recommendation-name">{card.kind === "reconnect" ? "Retoma con " + contact.display_name : contact.display_name}</h4>}
        {!compactFollowUp && subtitle && <span className="planning-recommendation-meta">{subtitle}</span>}
        <p>{referralAge && <><span className="planning-referral-age" title="Días desde el registro del referido">{referralAge}</span>{" "}</>}{copy.prefix && card.kind !== "invite" && <>{card.kind === "reconnect"
          ? <span className="planning-reconnect-age" title="Días desde el café confirmado">Café <span className="sr-only">confirmado </span>{copy.prefix.toLocaleLowerCase("es-CL")}</span>
          : <RecommendationAge prefix={copy.prefix} attention={card.urgency.attention} detail={planningUrgencyDetail(card, now)}/>}{" "}</>}{copy.detail}</p>
      </div>
      <div className="planning-recommendation-action">
        {email && whatsapp ? <Popover.Root>
          <Popover.Trigger asChild><Button className="planning-recommendation-primary" aria-label={"Escribir a " + contact.display_name}>Escribir</Button></Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="planning-write-menu" align="end" sideOffset={5} collisionPadding={12}
              aria-label={"Cómo escribir a " + contact.display_name}>
              <a href={email}><Icon name="mail" className="mail" />Correo</a>
              <a target="_blank" rel="noreferrer" href={whatsapp}><Icon name="whatsapp" className="whatsapp" />WhatsApp</a>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root> : email ? <a className="button secondary planning-recommendation-primary" href={email}>Escribir</a>
          : whatsapp ? <a className="button secondary planning-recommendation-primary" target="_blank" rel="noreferrer" href={whatsapp}>Escribir</a> : null}
        {card.kind === "thank" || card.kind === "reconnect" ? <Button className="planning-recommendation-primary" disabled={pending} onClick={event => {
          opener.current = event.currentTarget;
          setThanks(card);
        }}>{card.kind === "reconnect" ? "Registrar contacto" : "Registrar"}</Button> : card.kind === "referral" ? <Button className="planning-recommendation-primary" disabled={pending}
          onClick={event => void editReferral(card, event.currentTarget)}>Actualizar referido</Button> : null}
        {card.kind === "invite" && <PlanningCoffeeAction contact={contact} className="button secondary planning-recommendation-primary planning-candidate-cite"/>}
        {scoped && <button className="planning-recommendation-omit" type="button" disabled={Boolean(omissionReadError) || account.frame?.pending.has(card.id)} aria-label={"Omitir sugerencia para " + contact.display_name}
          onClick={event => omit(card, event.currentTarget)}>Omitir</button>}
      </div>
    </li>;
  }

  const commitCount = cards ? cards.today.length + cards.week.length : null;
  const countBadge = (count: number | null) => count === null ? null
    : <span className="planning-coach-count">{count}</span>;
  const commitmentContent = <>
        {omissionError}
        {omissionWaiting && omissionReadError ? null : failed ? <div className="planning-recommendation-feedback" role="alert"><p>No pudimos cargar las sugerencias.</p><Button onClick={onRetry}>Reintentar</Button></div>
          : busy || !cards ? <ViewSkeleton kind="list" label="Sugerencias"/>
          : !cards.today.length && !cards.week.length && !cards.pending.length ? <p className="planning-recommendation-feedback">
            {snapshot?.cycle ? "Por ahora no hay un próximo paso que podamos sugerirte." : "Inicia una búsqueda para ver a quién contactar."}</p>
          : <>{cards.today.length > 0 && <section aria-label="Hoy"><h3>Hoy</h3><ul>{cards.today.map(row)}</ul></section>}
            {cards.week.length > 0 && <section aria-label="Esta semana"><h3>Esta semana</h3><ul>{cards.week.map(row)}</ul></section>}
            {followUpMode && cards.pending.length > 0 && <details className="planning-followup-pending">
              <summary>Siguen abiertos ({cards.pending.length})</summary>
              <ul>{cards.pending.map(row)}</ul>
            </details>}</>}
  </>;
  return <>
    {agenda}
    <Panel title={onlyUpcoming ? "Candidatos para cafés" : "Recomendaciones del Coach"} className="planning-recommendations-panel"
    headerAction={onlyUpcoming ? <button ref={omittedToggle} type="button" className="planning-omitted-trigger" aria-haspopup="dialog"
      disabled={!omissionHistory} onClick={() => { if (owner) { setRestoreFeedback(""); setOmittedDialogOwner(dialogScope); } }}>
      {omissionHistory ? "Omitidos (" + omissionHistory.size + ")" : "Omitidos"}
    </button> : undefined} icon={<span className="planning-recommendations-moka"><CoachMokaAvatar mini /></span>}>
    {onlyUpcoming && owner && dialogScope === omittedDialogOwner && omissionHistory && <ImportDialogFrame title="Candidatos omitidos" compact onClose={closeOmitted} closeLabel="Cerrar candidatos omitidos">
      <div ref={omittedDialog} className="planning-omitted-body">
        {accountEnabled ? <><p className="meta">Las omisiones se guardan en tu cuenta.</p>{omissionError}</> : <p className="meta">Los candidatos omitidos se guardan en este navegador.</p>}
        {omissionHistory.size === 0 && <p>No tienes candidatos omitidos.</p>}
        {!!omittedContacts.length && <ul>{omittedContacts.map(contact => <li key={contact.id}>
          <span>{contact.display_name}</span>
          <Button disabled={Boolean(omissionReadError)} aria-label={"Restituir a " + contact.display_name} onClick={() => restore(contact.id)}>Restituir</Button>
        </li>)}</ul>}
        {unavailableOmissions > 0 && <p className="meta">{unavailableOmissions === 1 ? "1 contacto no disponible."
          : unavailableOmissions + " contactos no disponibles."} Sus fichas no están disponibles en esta vista.</p>}
        <p className="meta" role="status">{restoreFeedback}</p>
        <div className="modal-actions"><Button onClick={closeOmitted}>Cerrar</Button></div>
      </div>
    </ImportDialogFrame>}
    {!onlyUpcoming && <ImportTabs id={tabId} className="planning-coach-tabs" label="Tipos de recomendaciones"
      items={coachTabs} labels={{
        commitments: <>Compromisos{countBadge(commitCount)}</>,
        upcoming: <>Próximos Cafés{countBadge(inviteOptions?.length ?? null)}</>
      }} value={activeTab} onChange={selectTab}/>}
    <div ref={list} className="planning-recommendations-scroll" data-upcoming={activeTab === "upcoming" || undefined} role="region" aria-label="Lista de sugerencias"
      tabIndex={tab === "upcoming" || cards && (cards.today.length || cards.week.length) ? 0 : undefined}>
      <div className="planning-recommendations-content">
        {!onlyUpcoming && <div className="planning-coach-tab-panel" hidden={activeTab !== "commitments"} role="tabpanel"
          id={tabId + "-commitments-panel"} aria-labelledby={tabId + "-commitments"}>
        {commitmentContent}
        </div>}
        <div className="planning-coach-tab-panel planning-future-panel" hidden={activeTab !== "upcoming"} role={onlyUpcoming ? undefined : "tabpanel"}
          id={onlyUpcoming ? undefined : tabId + "-upcoming-panel"} aria-labelledby={onlyUpcoming ? undefined : tabId + "-upcoming"}>
          {omissionError}
          {capacityMessage && <div className="planning-week-capacity">
            <span role="status">{capacityMessage}</span>
            {weeklyCapacity === 0 && onNextWeek && <button type="button" className="planning-capacity-next" onClick={onNextWeek}>Ver siguiente semana</button>}
          </div>}
          {weeklyCapacity !== "past" && (calendarFailed || (!calendarBusy && !freshFuture))
            ? <div className="planning-recommendation-feedback" role="alert"><p>{onlyUpcoming ? "No pudimos confirmar los candidatos para cafés." : retainedFuture ? "No pudimos actualizar los próximos cafés. Se muestra la última lectura." : "No pudimos confirmar los próximos cafés."}</p><Button onClick={onRetry}>Reintentar</Button></div> : null}
          {calendarBusy && !calendarFailed && !future ? <ViewSkeleton kind="list" label={onlyUpcoming ? "Candidatos para cafés" : "Próximos Cafés"}/> : null}
          {future ? <>
              {!onlyUpcoming && <div className="planning-future-toolbar">
                <div className="planning-future-summary">
                  <strong>{future.scheduled.length} de {futureCoffeeGoal} cafés futuros</strong>
                  <progress aria-label="Meta de cafés futuros" value={Math.min(future.scheduled.length, futureCoffeeGoal)} max={futureCoffeeGoal} />
                </div>
                {futureFilters && <div className="planning-future-chip-list planning-future-types" role="group" aria-label="Filtrar por tipo de prioridad">
                  {futureFilters.types.map(item => <button key={item.id} type="button" aria-pressed={futureType === item.id}
                    onClick={() => {
                      setFutureType(futureType === item.id ? null : item.id); setFutureObjective(null);
                    }}>{item.label}{countBadge(item.count)}</button>)}
                </div>}
              </div>}
              {!onlyUpcoming && futureType !== null && availableObjectives.length > 0 && <div className="planning-future-chip-list planning-future-objectives" role="group" aria-label="Filtrar por objetivo">
                <button type="button" aria-pressed={!objectiveFilter} onClick={() => setFutureObjective(null)}>
                  Todos{countBadge(typeFilter?.count ?? null)}
                </button>
                {availableObjectives.map(item => <button key={item.id} type="button" aria-pressed={objectiveFilter?.id === item.id}
                  onClick={() => setFutureObjective(item.id)}>{item.name}{countBadge(item.count)}</button>)}
              </div>}
              {!onlyUpcoming && future.unresolved > 0 && <p className="planning-recommendation-feedback">Hay contactos en Agendado sin una fecha futura identificable.</p>}
              {freshFuture && (weeklyCapacity === undefined || typeof weeklyCapacity === "number" && weeklyCapacity > 0) && <section className="planning-future-invites" aria-label="Para agendar">{!onlyUpcoming && <h3>Para agendar</h3>}
                {omissionWaiting && omissionReadError ? null : busy || linkedBusy || omissionWaiting ? <ViewSkeleton kind="list" label="Sugerencias para agendar"/>
                  : !inviteOptions ? <div className="planning-recommendation-feedback" role="alert"><p>No pudimos confirmar a quién invitar.</p><Button onClick={onRetry}>Reintentar</Button></div>
                                    : displayedInvites?.length ? <ul>
                    {displayedInvites.map(item => row({ ...item, kind: "invite" }))}</ul>
                  : <p className="planning-recommendation-feedback">{objectiveFilter ? "No hay sugerencias para " + objectiveFilter.name + "."
                    : futureType !== null && typeFilter ? "No hay sugerencias para " + typeFilter.label + "."
                    : "Por ahora no hay sugerencias para agendar."}</p>}
                {onlyUpcoming && <span className="sr-only" role="status">{appendAnnouncement}</span>}
              </section>}
            </> : null}
        </div>
        {announcement && <p className="planning-recommendation-feedback" role="status" tabIndex={-1}>{announcement}</p>}
      </div>
    </div>
      {onlyUpcoming && !!displayedInvites?.length && (hasNext || currentPage) && <div className="planning-invite-more-actions">
        {currentPage && <button type="button" className="planning-invite-next" onClick={collapseInvitePages}>Ver menos</button>}
        {hasNext && <button type="button" className="planning-invite-next" onClick={appendInvitePage}>Ver más</button>}
      </div>}
    {thanks && <InteractionEditorDialog contact={thanks.contact}
      thanksType={thanks.kind === "thank" ? (thanks.email ? "email" : "message") : undefined}
      reconnectType={thanks.kind === "reconnect" ? (thanks.email ? "email" : "message") : undefined}
      reconnectAfter={thanks.kind === "reconnect" ? thanks.after : undefined}
      thankYou={followUpMode && thanks.kind === "thank" ? { episodeId: thanks.id, coffeeAt: thanks.when } : undefined} open
      onClose={() => { setThanks(null); returnFocus(); }} onSaved={onRetry}/>}
    {editor && <ReferralEditorDialog open contacts={[]} referral={editor.card.referral}
      detailsOnlyExpectedUpdatedAt={editor.card.referral.updatedAt}
      referrerContact={editor.card.contact} onClose={() => { setEditor(null); returnFocus(); }} onSaved={onRetry}/>}
    </Panel>
    {agenda && <Panel title="Seguimientos" className="planning-commitments-panel" icon={<span className="planning-recommendations-moka"><CoachMokaAvatar mini /></span>}
      headerAction={<button ref={followUpOmittedTrigger} type="button" className="planning-omitted-trigger" aria-haspopup="dialog"
        disabled={!followUpOmissions} onClick={() => { if (owner) { setFollowUpRestored(""); setFollowUpOmittedOwner(dialogScope); } }}>
        {followUpOmissions ? "Omitidos (" + followUpOmissions.length + ")" : "Omitidos"}
      </button>}>
        <div className="planning-followup-scroll" role="region" aria-label="Lista de seguimientos" tabIndex={0}>
          {commitmentContent}
          {commitmentAnnouncement && <p className="planning-recommendation-feedback" role="status" tabIndex={-1}>{commitmentAnnouncement}</p>}
          <span className="sr-only" role="status">{omissionAnnouncement}</span>
        </div>
        {owner && followUpOmittedOwner === dialogScope && followUpOmissions && <ImportDialogFrame title="Seguimientos omitidos" compact onClose={closeFollowUpOmitted} closeLabel="Cerrar seguimientos omitidos">
          <div ref={followUpOmittedBody} className="planning-omitted-body">
            {accountEnabled ? <><p className="meta">Las omisiones se guardan en tu cuenta.</p>{omissionError}</> : <p className="meta">Los seguimientos omitidos se guardan en este navegador.</p>}
            {!followUpOmissions.length && <p>No tienes seguimientos omitidos.</p>}
            {!!followUpOmittedRows.length && <ul>{followUpOmittedRows.map(row => <li key={row.id}>
              <span>{row.name}<small className="planning-omitted-context">{row.label}</small></span>
              <Button disabled={Boolean(omissionReadError)} aria-label={"Restituir seguimiento de " + row.name + ": " + row.label} onClick={() => restoreFollowUp(row.id)}>Restituir</Button>
            </li>)}</ul>}
            {followUpOmissions.length > followUpOmittedRows.length && <p className="meta">Seguimientos sin ficha disponible en esta vista: {followUpOmissions.length - followUpOmittedRows.length}.</p>}
            <p className="meta" role="status">{followUpRestored}</p>
            <div className="modal-actions"><Button onClick={closeFollowUpOmitted}>Cerrar</Button></div>
          </div>
        </ImportDialogFrame>}
      </Panel>}
  </>;
}
