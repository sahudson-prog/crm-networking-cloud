"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision } from "../lib/networkingDataRevision";
import { BriefcaseBusiness, EllipsisVertical, Handshake, Megaphone } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  adoptConfirmedOwnClose, closeNetworkingCycle, localDateTimeValue,
  readNetworkingCycles, startNetworkingCycle, type NetworkingCycle
} from "../lib/networkingCycles";
import { suggestedName, NETWORKING_CYCLE_RESULTS, type NetworkingCycleResult } from "../lib/networkingCycleModel";
import { createCycleCloseFlow } from "../lib/networkingCycleCloseFlow";
import { readMyNetworkingPlanNotices, requestNetworkingPlanNotice, withdrawNetworkingPlanNotice } from "../lib/networkingPlanNotice";
import { reconcileNetworkingPlanNotice, type FutureNetworkingPlan } from "../lib/networkingPlanNoticeFlow";
import { cycleDateError, cycleInputMax, cycleCloseInputMin, cycleStartFromDate, firstSelectableStartInstant, localDateTimeCandidates, localDateTimeToIso,
  cycleDay, timezoneOffsetLabel, type RepeatedTimeChoice } from "../lib/networkingCycleTime";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { readHistoryPolicy, type HistoryPolicy } from "../lib/historyPolicy";
import { readViewCycle, peekViewCycle } from "../lib/viewCycleRead";
import { ViewSkeleton } from "./ui/ViewSkeleton";
import { OperationStatus } from "./ui/OperationStatus";
import { reportReadFailure } from "../lib/readDiagnostics";

const futurePlans: Array<{ code: FutureNetworkingPlan; label: string }> = [
  { code: "BUSINESS_DEVELOPMENT", label: "Generación de negocios" },
  { code: "PERSONAL_BRAND", label: "Posicionamiento o marca personal" }
];

export type EditCycle = (original: NetworkingCycle, name: string) => Promise<void>;

export function NetworkingCyclePanel({ onEditCycle, onReadyChange, onCycleChange, onLoadingChange, title = "Mi objetivo", className = "", mode = "standard" }: {
  onEditCycle?: EditCycle;
  onReadyChange?: (ready: boolean) => void;
  onCycleChange?: () => void;
  onLoadingChange?: (loading: boolean) => void;
  title?: string;
  className?: string;
  mode?: "standard" | "onboarding" | "objectives";
}) {
  const dataRevision = useSyncExternalStore(subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision);
  const loadVersion = useRef(0);
  const [cached] = useState(peekViewCycle);
  const [cycles, setCycles] = useState<NetworkingCycle[]>(cached?.cycles ?? []);
  const [resolved, setResolved] = useState(Boolean(cached));
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [policy, setPolicy] = useState<HistoryPolicy | null>(null);
  const [error, setError] = useState("");
  const [notices, setNotices] = useState<Set<FutureNetworkingPlan>>(new Set());
  const [noticesLoading, setNoticesLoading] = useState(true);
  const [noticeReadFailed, setNoticeReadFailed] = useState(false);
  const [noticeWorking, setNoticeWorking] = useState(false);
  const [noticeError, setNoticeError] = useState("");
  const [noticeInformation, setNoticeInformation] = useState<FutureNetworkingPlan | null>(null);
  const noticeLock = useRef(false);
  const noticeDialog = useRef<HTMLDialogElement>(null);
  const [startFieldError, setStartFieldError] = useState("");
  const [endFieldError, setEndFieldError] = useState("");
  const [stale, setStale] = useState(cached?.stale ?? false);
  const [name, setName] = useState(suggestedName);
  const [start, setStart] = useState(() => localDateTimeValue().slice(0, 10));
  const [resetStatus, setResetStatus] = useState(false);
  const [clearFocus, setClearFocus] = useState(false);
  const [editing, setEditing] = useState<NetworkingCycle | null>(null);
  const startPending = useRef(false);
  const policyVersion = useRef(0);
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState(false);
  const [end, setEnd] = useState(() => localDateTimeValue().slice(0, 16));
  const [endChoice, setEndChoice] = useState<RepeatedTimeChoice | "">("");
  const [result, setResult] = useState<NetworkingCycleResult | "">("");
  const requestId = useRef<string>(crypto.randomUUID());
  const closeRequestId = useRef<string>(crypto.randomUUID());
  const closeSubmitPending = useRef(false);
  const closeFlow = useRef(createCycleCloseFlow(closeNetworkingCycle, readNetworkingCycles, adoptConfirmedOwnClose));
  const createDialog = useRef<HTMLDialogElement>(null);
  const closeDialog = useRef<HTMLDialogElement>(null);
  const active = cycles.find((cycle) => cycle.status === "active") ?? null;
  const showActiveBanner = mode === "objectives" && active !== null;
  // With no cached active cycle, wait for a confirmed absence before showing the three plans.
  const showPlanGrid = mode !== "objectives" || (resolved && !loading && !stale);
  const needsConfiguration = Boolean(active && !active.started_at);
  const ready = Boolean(active?.started_at && !stale);
  const hasHistory = cycles.some((cycle) => cycle.status === "closed");
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const startZone = editing?.timezone_name || timezone;
  const nameError = editing && (!name.trim() || name.trim().length > 120) ? "Escribe un nombre de hasta 120 caracteres." : "";
  const displayName = active?.cycle_name || "Búsqueda laboral";
  const activeStart = showActiveBanner && active?.started_at
    ? cycleDay(active.started_at, active.timezone_name || "UTC") : null;
  const previousClosedAt = cycles.filter((cycle) => cycle.status === "closed" && cycle.closed_at)
    .reduce<string | null>((latest, cycle) => !latest || Date.parse(cycle.closed_at!) > Date.parse(latest)
      ? cycle.closed_at : latest, null);
  const lowerStart = !needsConfiguration && policy && (!previousClosedAt || Date.parse(policy.earliest_start) > Date.parse(previousClosedAt))
    ? policy.earliest_start : previousClosedAt;
  const startMinimum = lowerStart ? localDateTimeValue(new Date(firstSelectableStartInstant(lowerStart)), startZone).slice(0, 10) : undefined;
  const validateStart = () => {
    try { cycleStartFromDate(start, startZone, lowerStart); return ""; }
    catch (cause) { return cause instanceof Error ? cause.message : "Selecciona una fecha válida."; }
  };
  const startDateError = editing ? "" : startFieldError || validateStart();
  const endCandidates = candidatesFor(end, timezone);
  const validateEnd = () => cycleDateError(end, timezone, { choice: endChoice || undefined,
    minimum: active?.started_at, exclusiveMinimum: true, minimumMessage: "El fin debe ser posterior al inicio del proceso." });
  const endDateError = endFieldError || validateEnd();
  const endMinimum = active?.started_at ? cycleCloseInputMin(active.started_at, timezone) : undefined;

  useEffect(() => { onReadyChange?.(ready); }, [onReadyChange, ready]);
  useEffect(() => { onLoadingChange?.(loading); }, [loading, onLoadingChange]);
  useEffect(() => { void load(); return () => { loadVersion.current++; }; }, [dataRevision]);
  useEffect(() => { if (mode !== "onboarding") void loadNotices(); }, [mode]);
  useEffect(() => { if (noticeInformation && !noticeDialog.current?.open) noticeDialog.current?.showModal(); }, [noticeInformation]);
  useEffect(() => { if (creating && !createDialog.current?.open) createDialog.current?.showModal(); }, [creating]);
  useEffect(() => { if (closing && !closeDialog.current?.open) closeDialog.current?.showModal(); }, [closing]);

  function openCreate() { openStartDialog(null); }

  function openStartDialog(original: NetworkingCycle | null) {
    const zone = original?.timezone_name || timezone;
    const version = ++policyVersion.current;
    setEditing(original);
    setPolicy(null);
    if (!original) void readHistoryPolicy(zone).then(value => {
      if (version === policyVersion.current) setPolicy(value);
    }).catch(cause => {
      if (version === policyVersion.current) setError(messageFor(cause));
    });
    if (original) setName(original.cycle_name ?? "");
    setStart(localDateTimeValue(original?.started_at ? new Date(original.started_at) : new Date(), zone).slice(0, 10));
    setResetStatus(false);
    setClearFocus(false);
    setError("");
    setStartFieldError("");
    setCreating(true);
  }

  async function loadNotices() {
    setNoticesLoading(true);
    setNoticeError("");
    try {
      setNotices(await readMyNetworkingPlanNotices());
      setNoticeReadFailed(false);
    } catch {
      setNoticeReadFailed(true);
      setNoticeError("No pudimos leer tus avisos. Intenta nuevamente.");
    } finally {
      setNoticesLoading(false);
    }
  }

  async function changeNotice(modality: FutureNetworkingPlan) {
    if (noticeLock.current || noticesLoading || noticeReadFailed) return;
    noticeLock.current = true;
    setNoticeWorking(true);
    setNoticeError("");
    const desired = !notices.has(modality);
    try {
      const outcome = await reconcileNetworkingPlanNotice({ modality, desired,
        request: requestNetworkingPlanNotice, withdraw: withdrawNetworkingPlanNotice,
        read: readMyNetworkingPlanNotices });
      setNotices(outcome.notices);
      setNoticeReadFailed(false);
      if (!outcome.confirmed) {
        setNoticeError("No pudimos confirmar el cambio. Revisa el estado e intenta nuevamente.");
      } else if (desired) {
        setNoticeInformation(modality);
      }
    } catch {
      setNoticeReadFailed(true);
      setNoticeError("No pudimos confirmar el cambio. Actualiza los avisos antes de reintentar.");
    } finally {
      noticeLock.current = false;
      setNoticeWorking(false);
    }
  }

  function openClose() {
    setEndFieldError("");
    setEnd(localDateTimeValue().slice(0, 16));
    setEndChoice("");
    setResult("");
    setError("");
    setClosing(true);
  }

  async function load() {
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    try {
      const { cycles: rows, stale: changed } = await readViewCycle();
      if (version !== loadVersion.current) return;
      setCycles(rows);
      setResolved(true);
      setStale(changed);
      if (changed) setError("El ciclo cambió en otra pestaña. Actualiza esta página antes de guardar.");
    } catch (cause) {
      if (version !== loadVersion.current) return;
      setStale(true);
      setError(messageFor(cause));
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }

  async function saveProcess() {
    if (startPending.current || working || stale || !name.trim() || nameError) return;
    const invalid = editing ? "" : validateStart();
    if (!editing && (invalid || !policy)) { setStartFieldError(invalid || "Espera a que se cargue el límite vigente."); return; }
    startPending.current = true;
    setWorking(true);
    setError("");
    setStartFieldError("");
    try {
      if (editing) {
        if (!onEditCycle || name.trim() === editing.cycle_name) return;
        if (!editing.started_at || active?.id !== editing.id || active.started_at !== editing.started_at
          || active.cycle_name !== editing.cycle_name || active.timezone_name !== editing.timezone_name) {
          setError("El proceso cambió. Cierra y vuelve a abrir el diálogo.");
          return;
        }
        await onEditCycle(editing, name.trim());
      } else {
        const resolvedStart = cycleStartFromDate(start, startZone, lowerStart);
        await startNetworkingCycle({
          requestId: requestId.current, name, localStart: resolvedStart.localStart,
          repeatedTimeChoice: resolvedStart.repeatedTimeChoice,
          resetStatus: needsConfiguration ? false : resetStatus,
          clearFocus: needsConfiguration ? false : clearFocus,
          legacyCycleId: needsConfiguration ? active?.id : undefined
        });
        requestId.current = crypto.randomUUID();
      }
      createDialog.current?.close();
      await load();
      onCycleChange?.();
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("networking_cycle_date_overlap")) {
        setStartFieldError("La fecha se superpone con otro proceso. Actualiza la página y vuelve a elegir el inicio.");
      } else {
        setError(messageFor(cause));
      }
    } finally {
      startPending.current = false;
      setWorking(false);
    }
  }

  async function finish() {
    if (!active || !result || closeSubmitPending.current) return;
    const invalid = validateEnd();
    if (invalid) { setEndFieldError(invalid); return; }
    try {
      localDateTimeToIso(end, timezone, endChoice || undefined);
    } catch (cause) {
      setError(messageFor(cause));
      return;
    }
    closeSubmitPending.current = true;
    setWorking(true);
    setError("");
    try {
      const outcome = await closeFlow.current({ requestId: closeRequestId.current, cycleId: active.id,
        localEnd: end, result, repeatedTimeChoice: endChoice || undefined });
      if (outcome.kind === "ignored") return;
      if (outcome.kind === "failed") {
        setError(messageFor(outcome.error));
        return;
      }
      if (outcome.kind === "unconfirmed") {
        setStale(true);
        setError("No pudimos confirmar si el cierre se guardó. Recarga la página antes de intentar otra acción.");
        return;
      }
      closeRequestId.current = crypto.randomUUID();
      setClosing(false);
      if (closeDialog.current?.open) closeDialog.current.close();
      setResult("");
      setName(suggestedName());
      setStart(localDateTimeValue().slice(0, 10));
      setResetStatus(false);
      setClearFocus(false);
      if (outcome.kind === "closed" || outcome.kind === "closed_elsewhere") {
        setCycles(outcome.cycles);
        setStale(outcome.kind === "closed_elsewhere");
        if (outcome.kind === "closed_elsewhere") {
          setError("El proceso fue finalizado en otra pestaña. Actualiza esta página antes de iniciar otro.");
        }
        onCycleChange?.();
      } else {
        setStale(true);
        setError("El proceso se finalizó, pero no pudimos actualizar la vista. Recarga la página para confirmar su estado.");
      }
    } finally {
      closeSubmitPending.current = false;
      setWorking(false);
    }
  }

  return (
    <section className={`networking-cycle-panel ${showActiveBanner ? "has-active-objective" : ""} ${className}`} aria-labelledby="my-cycle-title">
      <div className="panel-header">
        <h2 className="panel-title" id="my-cycle-title"><Icon name="target" /> {title}<OperationStatus label={title} resolved={resolved} busy={loading || working} confirming={working} error={error || (stale ? "El ciclo cambió. Revisa el estado antes de continuar." : "")} onRetry={() => void load()} /></h2>
      </div>
      {showActiveBanner ? (
        <article className="networking-active-banner">
          <p className="networking-active-eyebrow">Encontrar tu próximo trabajo</p>
          <h3 className="networking-active-title">{displayName}</h3>
          <p className="networking-active-meta">{activeStart && active?.started_at ? (
            <>Día {activeStart.day} · desde el <time dateTime={activeStart.date}>{activeStart.label}</time></>
          ) : <>Inicio: {formatDate(active?.started_at ?? null, active?.timezone_name ?? null)}</>}</p>
          <div className="networking-active-actions">
            <span className="networking-active-badge">Activo</span>
            {active?.started_at ? <Menu.Root modal={false}>
              <Menu.Trigger asChild>
                <Button square className="networking-active-trigger" aria-label="Acciones del proceso" disabled={working || stale}>
                  <EllipsisVertical size={18} aria-hidden="true" />
                </Button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content className="priority-context-menu" align="end" sideOffset={6} collisionPadding={8}>
                  {(onEditCycle || process.env.NODE_ENV === "development") && (
                    <Menu.Item className="priority-context-item" disabled={loading} onSelect={() => openStartDialog(active)}>Editar</Menu.Item>
                  )}
                  <Menu.Item className="priority-context-item" onSelect={openClose}>Finalizar proceso</Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root> : <Button className="networking-process-action" disabled={working || stale || loading} onClick={openCreate} tone="primary">Comenzar proceso</Button>}
          </div>
        </article>
      ) : showPlanGrid ? <div className="networking-plan-grid">
        <article className={`networking-plan ${active ? "is-active" : ""}`}>
          <div className="networking-plan-heading">
            <BriefcaseBusiness className="networking-plan-icon" size={22} strokeWidth={1.8} aria-hidden="true" />
            <h3>Encontrar tu próximo trabajo</h3>
          </div>
          {!resolved ? loading ? <ViewSkeleton kind="list" rows={1} label="Objetivo actual" /> : <div className="view-loading-region" /> : active ? (
            <div className="networking-process-summary">
              <strong>{active.cycle_name || "Búsqueda laboral"}</strong>
              <span>Inicio: {formatDate(active.started_at, active.timezone_name)}</span>
            </div>
          ) : <p>{hasHistory ? "Tu búsqueda anterior terminó. Puedes comenzar otra cuando quieras." : "Organiza tu búsqueda laboral en un proceso."}</p>}
          {resolved && (!active?.started_at || mode !== "onboarding") ? <div className="networking-plan-actions">
            {active?.started_at ? (
              <Button className="networking-process-action" disabled={working || stale} onClick={openClose}>Finalizar proceso</Button>
            ) : (
              <Button className="networking-process-action" disabled={working || stale || loading} onClick={openCreate} tone="primary">Comenzar proceso</Button>
            )}
          </div> : null}
        </article>
        {mode !== "onboarding" && <>
          <article className="networking-plan is-unavailable">
            <div className="networking-plan-heading"><Handshake className="networking-plan-icon" size={22} strokeWidth={1.8} aria-hidden="true" /><h3>Generar nuevos negocios</h3></div>
            <span className="networking-plan-status">Próximamente</span>
            <Button className="networking-plan-notice" disabled={noticesLoading || noticeWorking || noticeReadFailed}
              aria-pressed={notices.has("BUSINESS_DEVELOPMENT")}
              onClick={() => void changeNotice("BUSINESS_DEVELOPMENT")}
              tone={notices.has("BUSINESS_DEVELOPMENT") ? "positive" : "secondary"}>
              {noticesLoading ? <ViewSkeleton kind="inline" label="Aviso de negocios" /> : notices.has("BUSINESS_DEVELOPMENT") ? "✓ Te avisaremos" : "Avísame"}
            </Button>
          </article>
          <article className="networking-plan is-unavailable">
            <div className="networking-plan-heading"><Megaphone className="networking-plan-icon" size={22} strokeWidth={1.8} aria-hidden="true" /><h3>Posicionar tu marca</h3></div>
            <span className="networking-plan-status">Próximamente</span>
            <Button className="networking-plan-notice" disabled={noticesLoading || noticeWorking || noticeReadFailed}
              aria-pressed={notices.has("PERSONAL_BRAND")}
              onClick={() => void changeNotice("PERSONAL_BRAND")}
              tone={notices.has("PERSONAL_BRAND") ? "positive" : "secondary"}>
              {noticesLoading ? <ViewSkeleton kind="inline" label="Aviso de marca personal" /> : notices.has("PERSONAL_BRAND") ? "✓ Te avisaremos" : "Avísame"}
            </Button>
          </article>
        </>}
      </div> : loading ? <ViewSkeleton kind="list" rows={1} label="Objetivo actual" /> : null}
      {noticeError && !showActiveBanner && showPlanGrid ? <div className="networking-notice-error" role="alert"><span>{noticeError}</span>
        <Button disabled={noticesLoading || noticeWorking} onClick={() => void loadNotices()}>Actualizar</Button>
      </div> : null}
      {noticeInformation ? (
        <dialog ref={noticeDialog} className="modal-card networking-notice-dialog" aria-labelledby="networking-notice-title"
          onClose={() => setNoticeInformation(null)}>
          <h2 id="networking-notice-title">Te avisaremos</h2>
          <p>Te notificaremos al correo registrado en Coffeecito cuando tengamos novedades o pruebas disponibles de {futurePlans.find((plan) => plan.code === noticeInformation)?.label}.</p>
          <footer className="modal-actions"><Button onClick={() => noticeDialog.current?.close()} tone="primary">Cerrar</Button></footer>
        </dialog>
      ) : null}
      {!creating && !closing && error ? <p className="form-error" role="alert">{error} <Button disabled={loading} onClick={() => void load()}>Reintentar</Button></p> : null}
      {creating ? (
        <dialog ref={createDialog} className="modal-card networking-process-dialog" aria-labelledby="create-process-title"
          onCancel={(event) => { if (working) event.preventDefault(); }} onClose={() => {
            policyVersion.current++;
            if (editing) setName(suggestedName());
            setCreating(false);
            setEditing(null);
          }}>
          <header className="modal-head">
            <h2 id="create-process-title">{editing ? "Editar proceso" : needsConfiguration ? "Completar proceso" : "Comenzar proceso"}</h2>
            <Button icon="close" square aria-label="Cerrar diálogo" disabled={working} onClick={() => createDialog.current?.close()} />
          </header>
          <p>{editing
            ? onEditCycle ? "Actualiza el nombre de tu búsqueda laboral." : "Vista previa de DEV. El cambio de nombre aún no se puede guardar."
            : needsConfiguration
            ? "Este proceso conserva tus Prioridades. Su fecha de inicio aún es desconocida."
            : "Define el inicio de tu búsqueda laboral."}</p>
          <div className="networking-cycle-form">
            <label className="field"><span>Nombre del proceso</span>
              <input maxLength={120} aria-invalid={Boolean(nameError)} disabled={working} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            {nameError && <small className="form-error" role="alert">{nameError}</small>}
            {editing ? (
              <label className="field"><span>Fecha de inicio</span>
                <input type="text" readOnly value={formatDate(editing.started_at, startZone)} />
              </label>
            ) : <>
              <label className="field"><span>Fecha de inicio</span>
                <input type="date" disabled={working} min={startMinimum}
                  max={localDateTimeValue(new Date(), startZone).slice(0, 10)} value={start}
                  aria-invalid={Boolean(startDateError)}
                  aria-describedby={[previousClosedAt ? "start-boundary-help" : "", startDateError ? "start-boundary-error" : ""].filter(Boolean).join(" ") || undefined}
                  onChange={(event) => { setStart(event.target.value); setStartFieldError(""); }} />
              </label>
              {policy ? <small>{needsConfiguration ? `La importación histórica tiene un máximo de ${policy.max_months} meses.` : `Puedes elegir una fecha de hasta ${policy.max_months} meses atrás.`}</small> : <ViewSkeleton kind="inline" label="Límite de fecha" />}
              {needsConfiguration ? <small>Este proceso existente admite su inicio real, aunque sea anterior al límite de importación.</small> : null}
              {previousClosedAt ? <small id="start-boundary-help">Cierre anterior: {formatDate(previousClosedAt, startZone)}.
                Puedes iniciar otro proceso el mismo día; su inicio respetará el cierre anterior.</small> : null}
              {startDateError ? <small className="form-error" id="start-boundary-error" role="alert">{startDateError}</small> : null}
              <small>Zona horaria: {startZone}. Puedes indicar un inicio anterior a tu uso de Coffeecito.</small>
            </>}
            {!editing && !needsConfiguration && hasHistory ? (
              <div className="networking-cycle-options">
                <label><input type="checkbox" checked={resetStatus} disabled={working}
                  onChange={(event) => setResetStatus(event.target.checked)} /> Reiniciar estados a Pendiente</label>
                <label><input type="checkbox" checked={clearFocus} disabled={working}
                  onChange={(event) => setClearFocus(event.target.checked)} /> Limpiar foco de networking</label>
                <small>Estas opciones afectan solo a contactos activos, incluidos headhunters.</small>
              </div>
            ) : null}
          </div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <footer className="modal-actions">
            <Button disabled={working} onClick={() => createDialog.current?.close()}>Cancelar</Button>
            <Button disabled={working || stale || !name.trim() || Boolean(nameError)
              || (editing ? !onEditCycle || name.trim() === editing.cycle_name : !policy || Boolean(startDateError))} tone="primary" onClick={() => void saveProcess()}>
              {working ? "Guardando..." : editing ? "Guardar" : needsConfiguration ? "Completar proceso" : "Comenzar proceso"}
            </Button>
          </footer>
        </dialog>
      ) : null}
      {closing && active ? (
        <dialog ref={closeDialog} className={showActiveBanner ? "modal-card networking-process-dialog objectives-close-dialog" : "modal-card networking-process-dialog"} aria-labelledby="close-process-title"
          onCancel={(event) => { if (closeSubmitPending.current) event.preventDefault(); }} onClose={() => setClosing(false)}>
          <header className="modal-head">
            <h2 id="close-process-title">Finalizar proceso</h2>
            <Button icon="close" square aria-label="Cerrar diálogo" disabled={working}
              onClick={() => { if (!closeSubmitPending.current) closeDialog.current?.close(); }} />
          </header>
          <p>Las Prioridades quedan en este proceso; contactos e interacciones se conservan. No se iniciará otro automáticamente.</p>
          <label className="field"><span>Fin: fecha y hora</span>
            <input type="datetime-local" step="60" value={end} min={endMinimum} max={cycleInputMax(new Date(), timezone)?.slice(0, 16)} disabled={working}
              aria-invalid={Boolean(endDateError)} aria-describedby={endDateError ? "end-boundary-error" : undefined}
              onChange={(event) => { setEnd(event.target.value); setEndChoice(""); setEndFieldError(""); }} />
          </label>
          {endDateError ? <small className="form-error" id="end-boundary-error" role="alert">{endDateError}</small> : null}
          {endCandidates.length > 1 ? (
            <label className="field"><span>Hora repetida: elige el instante</span>
              <select value={endChoice} onChange={(event) => { setEndChoice(event.target.value as RepeatedTimeChoice | ""); setEndFieldError(""); }}>
                <option value="">Selecciona una opción</option>
                <option value="earlier">Primera vez ({timezoneOffsetLabel(endCandidates[0], timezone)})</option>
                <option value="later">Segunda vez ({timezoneOffsetLabel(endCandidates[endCandidates.length - 1], timezone)})</option>
              </select>
            </label>
          ) : null}
          <label className="field"><span>Resultado</span>
            <select value={result} disabled={working} onChange={(event) => setResult(event.target.value as NetworkingCycleResult | "")}>
              <option value="">Selecciona un resultado</option>
              {NETWORKING_CYCLE_RESULTS.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
          </label>
          <small>Si eliges un fin anterior, el estado y foco observados hoy no representan necesariamente esa fecha.</small>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <footer className="modal-actions">
            <Button disabled={working} onClick={() => { if (!closeSubmitPending.current) closeDialog.current?.close(); }}>Cancelar</Button>
            <Button disabled={working || stale || Boolean(endDateError) || !end || !result || !endCandidates.length
              || (endCandidates.length > 1 && !endChoice)} tone="primary" onClick={() => void finish()}>
              {working ? "Finalizando..." : "Finalizar proceso"}
            </Button>
          </footer>
        </dialog>
      ) : null}
    </section>
  );
}

function formatDate(value: string | null, zone: string | null) {
  if (!value) return "Desconocido";
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: zone || "UTC" }).format(new Date(value));
}

function messageFor(cause: unknown) {
  const message = cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string"
    ? cause.message : "No pudimos guardar el ciclo.";
  if (message.includes("networking_context_stale")) return "El ciclo cambió en otra pestaña. Actualiza antes de guardar.";
  if (message.includes("cycle_already_closed")) return "Este proceso ya fue finalizado en otra sesión. Recarga la página para ver el cierre.";
  if (message.includes("cycle_request_conflict")) return "El intento de cierre tiene datos distintos a los ya registrados. Recarga la página antes de continuar.";
  if (message.includes("networking_cycle_date_overlap")) return "El período se superpone con otro ciclo.";
  if (message.includes("cycle_end_invalid")) return "El fin debe ser posterior al inicio y no puede estar en el futuro.";
  if (message.includes("cycle_name_invalid")) return "Escribe un nombre de hasta 120 caracteres.";
  if (message.includes("cycle_start_invalid")) return "El inicio no puede estar en el futuro.";
  if (message.includes("cycle_start_outside_policy")) return "El inicio supera el límite vigente o está en el futuro. Vuelve a abrir el formulario para actualizar el límite.";
  reportReadFailure("networkingCycle.ui", cause);
  return "No pudimos guardar el ciclo.";
}

function candidatesFor(value: string, timezone: string) {
  try { return localDateTimeCandidates(value, timezone); } catch { return []; }
}
