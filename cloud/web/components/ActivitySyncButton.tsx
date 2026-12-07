"use client";
import {CalendarSyncSection} from "./CalendarSyncSection";
import {lifecycleEnabled,lifecycleAvailable} from "../lib/calendarSourceLifecycle";
import { MeetingManagerEntry } from "./MeetingManager";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { updateCalendarV2 } from "../lib/calendarManualSyncData";
import { CalendarV2Error, calendarV2Diagnostic } from "../lib/calendarManualSync";
import { startCalendarRunControl, endCalendarRunControl, cancelCalendarRun, setCalendarRunProgress } from "../lib/activitySyncExecution";
import {
  GoogleInteractionClientError
} from "../lib/googleInteractionClient";
import {
  syncGoogleInteractions,
  type SyncGoogleInteractionsResult
} from "../lib/googleInteractionSyncFlow";
import {
  ACTIVITY_SYNC_MAX_CALENDAR_EVENTS,
  ACTIVITY_SYNC_MAX_CALENDAR_PAGES,
  ACTIVITY_SYNC_MAX_MAIL_MESSAGES,
  ACTIVITY_SYNC_MAX_MAIL_PAGES
} from "../lib/interactionSyncLimits";
import {
  GLOBAL_SYNC_SUMMARY_DURATION_MS,
  activityServicesFromPreferences,
  buildGlobalActivitySyncRows,
  deriveGlobalActivityIconState,
  globalActivityPrimaryAction,
  resolveActivitySyncSelection
} from "../lib/activitySyncStatus";
import {
  activitySyncExecutionHasErrors,
  activitySyncExecutionSummary,
  allActivitySyncServicesSucceeded,
  bindGlobalActivitySyncScope,
  clearGlobalActivitySyncFeedback,
  executeActivitySyncServices,
  freshnessAfterActivitySync,
  getGlobalActivitySyncServerSnapshot,
  getGlobalActivitySyncSnapshot,
  startGlobalActivitySync,
  subscribeGlobalActivitySync,
  type ActivitySyncService,
  type ActivitySyncServiceOutcome
} from "../lib/activitySyncExecution";
import {
  actionableInteractionPreviewChanges,
  externalIdsFromInteractionPreview
} from "../lib/interactionSyncPreview";
import { googleConnectionHasCapability, readCurrentGoogleConnectionState } from "../lib/connectedAccounts";
import { invalidateActiveGoogleDataAuthorization, readGoogleDataConnectionReturn } from "../lib/googleAuthSession";
import {
  beginActivitySyncAuthorization,
  clearPendingActivitySyncAuthorization,
  readPendingActivitySyncAuthorization
} from "../lib/activitySyncAuthorization";
import { readGoogleOAuthOperationEligibility, requireGoogleConnectedSyncOperations } from "../lib/googleSyncAuthorization";
import { GOOGLE_GMAIL_ENABLED } from "../lib/googleProductPolicy";
import type { ContactRow } from "../lib/readModel";
import {
  calendarRollingWindowIso,
  latestIsoInstant,
  NetworkingStartConfigurationError,
  readCalendarPeriodicStartIso,
  requirePeriodicNetworkingStartIso
} from "../lib/syncDate";
import { createSyncRunId, writeSyncRunLogStep } from "../lib/syncRunLog";
import { loadActivitySyncLimitValues } from "../lib/usageLimitSettings";
import {
  readGlobalActivityServiceFreshness,
  recordGlobalActivitySyncSuccess,
  type GlobalActivityServiceFreshness
} from "../lib/syncCursorStore";
import { useInteractionSyncPreferences } from "./InteractionSyncPreferencesProvider";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";

type ActivitySyncButtonProps = {
  contact?: ContactRow;
  onNoticeChange?: (notice: ActivitySyncNotice | null) => void;
  onSynced?: () => void;
  showMessage?: boolean;
  square?: boolean;
  variant: "focus_incremental" | "single_contact";
};

export type ActivitySyncNotice = {
  busy?: boolean;
  text: string;
  tone: "error" | "info";
};

type ActivitySyncAttempt = {
  error: string;
  reauthorizationRequired: boolean;
  result: SyncGoogleInteractionsResult | null;
};

type ActivitySyncState = {
  accessToken: string;
  applying: boolean;
  calendarAvailable: boolean;
  connectionKnown: boolean;
  connectedAccountId: string | null;
  error: string;
  gmailAvailable: boolean;
  loading: boolean;
  message: string;
  reauthorizationRequired: boolean;
  serviceFreshness: GlobalActivityServiceFreshness;
  serviceReauthorizationRequired: Record<ActivitySyncService, boolean>;
  transientError: boolean;
  transientSummary: string;
  userEmail: string;
};

const initialState: ActivitySyncState = {
  accessToken: "",
  applying: false,
  calendarAvailable: false,
  connectionKnown: false,
  connectedAccountId: null,
  error: "",
  gmailAvailable: false,
  loading: false,
  message: "",
  reauthorizationRequired: false,
  serviceFreshness: { calendar: null, mail: null },
  serviceReauthorizationRequired: { calendar: false, mail: false },
  transientError: false,
  transientSummary: "",
  userEmail: ""
};

export function ActivitySyncButton({
  contact,
  onNoticeChange,
  onSynced,
  showMessage = false,
  square = false,
  variant
}: ActivitySyncButtonProps) {
  const originalPreferences=useInteractionSyncPreferences();
  const [sourceAccess,setSourceAccess]=useState(false);
  useEffect(()=>{
    if(!lifecycleEnabled)return;
    let active=true;
    lifecycleAvailable().then(ok=>{if(active)setSourceAccess(ok);},()=>{if(active)setSourceAccess(false);});
    return ()=>{active=false;};
  },[]);
  const syncPreferences=useMemo(()=>sourceAccess?{...originalPreferences,preferences:{...originalPreferences.preferences,calendarEnabled:false}}:originalPreferences,[originalPreferences,sourceAccess]);
  const [state, setState] = useState<ActivitySyncState>(initialState);
  const [calendarAdminEligible, setCalendarAdminEligible] = useState(false);
  useEffect(() => {
    let active = true;
    void readGoogleOAuthOperationEligibility("calendar").then(allowed => {
      if (active) setCalendarAdminEligible(allowed);
    }).catch(() => { if (active) setCalendarAdminEligible(false); });
    return () => { active = false; };
  }, []);
  const globalSync = useSyncExternalStore(
    subscribeGlobalActivitySync,
    getGlobalActivitySyncSnapshot,
    getGlobalActivitySyncServerSnapshot
  );
  const [popoverOpen, setPopoverOpen] = useState(false);
  const controlRef = useRef<HTMLSpanElement | null>(null);
  const resumeAuthorizationRef = useRef(false);
  const transientTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selection = useMemo(() => resolveActivitySyncSelection({
    calendarAvailable: state.calendarAvailable,
    contactFocused: contact?.networking_focus,
    gmailAvailable: state.gmailAvailable,
    preferences: syncPreferences.preferences,
    variant
  }), [
    contact?.networking_focus,
    state.calendarAvailable,
    state.gmailAvailable,
    syncPreferences.preferences,
    variant
  ]);
  const enabledGlobalServices = useMemo(
    () => activityServicesFromPreferences(syncPreferences.preferences),
    [syncPreferences.preferences]
  );
  const globalOutcomes = state.connectionKnown ? globalSync.outcomes : [];
  const globalFreshness = useMemo(
    () => freshnessAfterActivitySync(state.serviceFreshness, globalOutcomes, globalSync.lastSuccess),
    [globalOutcomes, state.serviceFreshness, globalSync.lastSuccess]
  );
  const globalServiceStates = useMemo(() => ({
    calendar: {
      authorized: state.calendarAvailable,
      error: serviceOutcomeError(globalOutcomes, "calendar"),
      reauthorizationRequired: state.serviceReauthorizationRequired.calendar
        || serviceOutcomeRequiresAuthorization(globalOutcomes, "calendar")
    },
    mail: {
      authorized: state.gmailAvailable,
      error: serviceOutcomeError(globalOutcomes, "mail"),
      reauthorizationRequired: state.serviceReauthorizationRequired.mail
        || serviceOutcomeRequiresAuthorization(globalOutcomes, "mail")
    }
  }), [
    state.calendarAvailable,
    state.gmailAvailable,
    state.serviceReauthorizationRequired,
    globalOutcomes
  ]);
  const authorizationRequired = Boolean(
    state.connectionKnown
    && !state.error
    && enabledGlobalServices.some((service) => (
      !globalServiceStates[service].authorized
      || globalServiceStates[service].reauthorizationRequired
    ))
  );
  const globalHasError = Boolean(
    state.error
    || globalSync.error
    || enabledGlobalServices.some((service) => (
      Boolean(globalServiceStates[service].error)
      && !globalServiceStates[service].reauthorizationRequired
    ))
  );
  const globalIconState = deriveGlobalActivityIconState({
    authorizationRequired,
    hasError: globalHasError,
    running: globalSync.running,
    successFeedback: Boolean(globalSync.completedAt) && globalOutcomes.length > 0
      && allActivitySyncServicesSucceeded(globalOutcomes)
  });
  const globalRows = useMemo(() => buildGlobalActivitySyncRows({
    freshness: globalFreshness,
    globalError: Boolean(state.error || globalSync.error),
    outcomes: globalOutcomes.length ? globalOutcomes : undefined,
    preferences: syncPreferences.preferences,
    services: globalServiceStates
  }), [globalFreshness, globalOutcomes, globalServiceStates, globalSync.error, state.error, syncPreferences.preferences]);
  const globalPrimaryAction = globalActivityPrimaryAction({
    anyServiceEnabled: enabledGlobalServices.length > 0,
    iconState: globalIconState,
    ready: state.connectionKnown && !syncPreferences.loading
  });
  const notice = useMemo(
    () => activitySyncNotice(state, {
      connectionRequired: selection.connectionRequired,
      preferencesError: syncPreferences.error,
      preferencesLoading: syncPreferences.loading,
      syncDisabled: selection.syncDisabled,
      variant
    }),
    [selection.connectionRequired, selection.syncDisabled, state, syncPreferences.error, syncPreferences.loading, variant]
  );

  useEffect(() => {
    let active = true;
    if (syncPreferences.loading) return () => {
      active = false;
    };
    readCurrentGoogleConnectionState({ registerRememberedScopes: true }).then(async (googleConnection) => {
        const serviceFreshness = variant === "focus_incremental"
          ? await readGlobalActivityServiceFreshness(googleConnection.account?.id ?? null)
          : { calendar: null, mail: null };
        if (!active) return;
        bindGlobalActivitySyncScope(googleConnection.account?.id ?? null);
        setState((current) => ({
          ...current,
          accessToken: googleConnection.accessToken,
          calendarAvailable: googleConnectionHasCapability(googleConnection, "calendar_read"),
          connectionKnown: true,
          connectedAccountId: googleConnection.account?.id ?? null,
          gmailAvailable: googleConnectionHasCapability(googleConnection, "gmail_read"),
          serviceFreshness,
          userEmail: googleConnection.userEmail
        }));

        if (variant !== "focus_incremental") return;
        const pendingAuthorization = readPendingActivitySyncAuthorization();
        if (!pendingAuthorization) return;
        const oauthReturn = readGoogleDataConnectionReturn(window.location.href);
        if (oauthReturn.status === "invalid") {
          clearPendingActivitySyncAuthorization();
          setPopoverOpen(true);
          setState((current) => ({
            ...current,
            serviceReauthorizationRequired: pendingAuthorization.services.reduce(
              (services, service) => ({ ...services, [service]: true }),
              current.serviceReauthorizationRequired
            )
          }));
          return;
        }
        if (oauthReturn.status !== "completed" || resumeAuthorizationRef.current) return;

        const requestedServices = pendingAuthorization.services.filter((service) => (
          service === "mail"
            ? syncPreferences.preferences.gmailEnabled
            : syncPreferences.preferences.calendarEnabled
        ));
        const missingServices = requestedServices.filter((service) => !connectionHasService(googleConnection, service));
        setPopoverOpen(true);
        if (!requestedServices.length) {
          clearPendingActivitySyncAuthorization();
          return;
        }
        if (missingServices.length || !googleConnection.accessToken || !googleConnection.userEmail) {
          clearPendingActivitySyncAuthorization();
          setState((current) => ({
            ...current,
            serviceReauthorizationRequired: missingServices.reduce(
              (services, service) => ({ ...services, [service]: true }),
              current.serviceReauthorizationRequired
            )
          }));
          return;
        }

        try {
          await requireGoogleConnectedSyncOperations(
            googleConnection.account?.id,
            requestedServices.map((service) => service === "mail" ? "email" : "calendar")
          );
          if (!active) return;
          resumeAuthorizationRef.current = true;
          clearPendingActivitySyncAuthorization();
          // OAuth only restores authorization. Data reads/writes require a new click.
          setState((current) => ({ ...current, message: "Conexión lista. Pulsa Actualizar." }));
        } catch (error) {
          if (!active) return;
          clearPendingActivitySyncAuthorization();
          setState((current) => ({
            ...current,
            error: error instanceof Error ? error.message : "No pude reanudar la actualización."
          }));
        }
      }).catch((error) => {
        if (!active) return;
        const pendingAuthorization = variant === "focus_incremental"
          ? readPendingActivitySyncAuthorization()
          : null;
        const oauthReturn = readGoogleDataConnectionReturn(window.location.href);
        if (pendingAuthorization && oauthReturn.status !== "none") {
          clearPendingActivitySyncAuthorization();
          setPopoverOpen(true);
          setState((current) => ({
            ...current,
            connectionKnown: true,
            error: "",
            serviceReauthorizationRequired: pendingAuthorization.services.reduce(
              (services, service) => ({ ...services, [service]: true }),
              current.serviceReauthorizationRequired
            )
          }));
          return;
        }
        setState((current) => ({
          ...current,
          connectionKnown: true,
          error: error instanceof Error ? error.message : "No pude revisar la conexión Google."
        }));
      });
    return () => {
      active = false;
      if (transientTimerRef.current) clearTimeout(transientTimerRef.current);
    };
  }, [syncPreferences.loading, syncPreferences.preferences, variant]);

  useEffect(() => {
    if (!popoverOpen || variant !== "focus_incremental") return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!controlRef.current?.contains(event.target as Node)) setPopoverOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPopoverOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [popoverOpen, variant]);

  useEffect(() => {
    if (variant !== "focus_incremental" || !globalSync.completedAt) return;
    setState((current) => ({
      ...current,
      serviceFreshness: freshnessAfterActivitySync(current.serviceFreshness, globalOutcomes),
      serviceReauthorizationRequired: updateServiceAuthorizationState(
        current.serviceReauthorizationRequired,
        globalOutcomes
      )
    }));

    const elapsed = Date.now() - globalSync.completedAt;
    const remaining = GLOBAL_SYNC_SUMMARY_DURATION_MS - elapsed;
    if (remaining <= 0) {
      clearGlobalActivitySyncFeedback();
      return;
    }
    const timer = setTimeout(clearGlobalActivitySyncFeedback, remaining);
    return () => clearTimeout(timer);
  }, [globalOutcomes, globalSync.completedAt, globalSync.runId, variant]);

  useEffect(() => {
    onNoticeChange?.(notice);
  }, [notice, onNoticeChange]);

  useEffect(() => {
    return () => onNoticeChange?.(null);
  }, [onNoticeChange]);

  const label = variant === "single_contact" ? "Actualizar interacciones contacto" : "Actualizar interacciones";

  function openSyncSettings() {
    window.location.assign("/cuenta#interaction-sync-preferences");
  }

  async function reviewSync() {
    if (syncPreferences.loading || selection.syncDisabled) return;
    if (!state.connectionKnown || (selection.connectionRequired && !state.error)) {
      if (variant === "focus_incremental") {
        setPopoverOpen(true);
        setState((current) => ({
          ...current,
          serviceReauthorizationRequired: {
            calendar: selection.includeCalendar && !state.calendarAvailable
              ? true
              : current.serviceReauthorizationRequired.calendar,
            mail: selection.includeMail && !state.gmailAvailable
              ? true
              : current.serviceReauthorizationRequired.mail
          }
        }));
      } else {
        openSyncSettings();
      }
      return;
    }
    if (variant === "focus_incremental") {
      await reviewGlobalSync();
      return;
    }
    setState((current) => ({
      ...current,
      error: "",
      loading: true,
      message: "Conectando con Google...",
      reauthorizationRequired: false,
      transientError: false,
      transientSummary: ""
    }));
    try {
      const googleConnection = await readCurrentGoogleConnectionState({ registerRememberedScopes: true });
      const currentSelection = resolveActivitySyncSelection({
        calendarAvailable: googleConnectionHasCapability(googleConnection, "calendar_read"),
        contactFocused: contact?.networking_focus,
        gmailAvailable: googleConnectionHasCapability(googleConnection, "gmail_read"),
        preferences: syncPreferences.preferences,
        variant
      });
      setState((current) => ({
        ...current,
        accessToken: googleConnection.accessToken,
        calendarAvailable: googleConnectionHasCapability(googleConnection, "calendar_read"),
        connectionKnown: true,
        connectedAccountId: googleConnection.account?.id ?? null,
        gmailAvailable: googleConnectionHasCapability(googleConnection, "gmail_read"),
        userEmail: googleConnection.userEmail
      }));
      if (currentSelection.connectionRequired || !googleConnection.connected || !googleConnection.accessToken) {
        setState((current) => ({
          ...current,
          error: "",
          reauthorizationRequired: true,
          serviceReauthorizationRequired: {
            calendar: currentSelection.includeCalendar && !googleConnectionHasCapability(googleConnection, "calendar_read"),
            mail: currentSelection.includeMail && !googleConnectionHasCapability(googleConnection, "gmail_read")
          }
        }));
        openSyncSettings();
        return;
      }

      if (!googleConnection.userEmail) {
        setState((current) => ({
          ...current,
          error: "No pude identificar el correo del usuario conectado."
        }));
        return;
      }

      if (!contact?.id) {
        setState((current) => ({ ...current, error: "No pude identificar el contacto que se debe actualizar." }));
        return;
      }

      await requireGoogleConnectedSyncOperations(
        googleConnection.account?.id,
        [
          ...(currentSelection.includeMail ? ["email" as const] : []),
          ...(currentSelection.includeCalendar ? ["calendar" as const] : [])
        ]
      );

      await runContactSync({
        accessToken: googleConnection.accessToken,
        connectedAccountId: googleConnection.account?.id ?? null,
        includeCalendar: currentSelection.includeCalendar,
        includeMail: currentSelection.includeMail,
        userEmail: googleConnection.userEmail
      });
    } catch (error) {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "No pude actualizar las interacciones."
      }));
    } finally {
      setState((current) => ({
        ...current,
        applying: false,
        loading: false,
        message: ""
      }));
    }
  }

  async function reviewGlobalSync() {
    setPopoverOpen(true);
    setState((current) => ({
      ...current,
      error: "",
      serviceReauthorizationRequired: { calendar: false, mail: false }
    }));
    await startGlobalActivitySync(async () => {
      const googleConnection = await readCurrentGoogleConnectionState({ registerRememberedScopes: true });
      if ((googleConnection.account?.id ?? null) !== state.connectedAccountId) {
        throw new Error("La cuenta Google cambió. Vuelve a abrir Actualizar.");
      }
      const currentSelection = resolveActivitySyncSelection({
        calendarAvailable: googleConnectionHasCapability(googleConnection, "calendar_read"),
        gmailAvailable: googleConnectionHasCapability(googleConnection, "gmail_read"),
        preferences: syncPreferences.preferences,
        variant: "focus_incremental"
      });
      if (currentSelection.connectionRequired || !googleConnection.connected || !googleConnection.accessToken) {
        return requestedServiceOutcomes(currentSelection, (service) => ({
          created: 0,
          error: `${activityServiceLabel(service)} requiere reconexión.`,
          reauthorizationRequired: true,
          service,
          success: false,
          syncedAt: null
        }));
      }
      if (!googleConnection.userEmail) {
        throw new Error("No pude identificar el correo del usuario conectado.");
      }
      await requireGoogleConnectedSyncOperations(
        googleConnection.account?.id,
        [
          ...(currentSelection.includeMail ? ["email" as const] : []),
          ...(currentSelection.includeCalendar ? ["calendar" as const] : [])
        ]
      );
      return runGlobalSync({
        accessToken: googleConnection.accessToken,
        connectedAccountId: googleConnection.account?.id ?? null,
        includeCalendar: currentSelection.includeCalendar,
        includeMail: currentSelection.includeMail,
        userEmail: googleConnection.userEmail
      });
    }).promise;
  }

  async function runGlobalSync(input: {
    accessToken: string;
    connectedAccountId: string | null;
    includeCalendar: boolean;
    includeMail: boolean;
    userEmail: string;
  }) {
    return runIndependentActivitySync(input, "global");
  }

  async function runContactSync(input: {
    accessToken: string;
    connectedAccountId: string | null;
    includeCalendar: boolean;
    includeMail: boolean;
    userEmail: string;
  }) {
    await runIndependentActivitySync(input, "contact");
  }

  async function runIndependentActivitySync(
    input: {
      accessToken: string;
      connectedAccountId: string | null;
      includeCalendar: boolean;
      includeMail: boolean;
      userEmail: string;
    },
    scope: "global" | "contact"
  ) {
    if (scope === "contact") {
      clearTransientSummary();
      setState((current) => ({
        ...current,
        applying: false,
        error: "",
        loading: true,
        message: "Actualizando…",
        reauthorizationRequired: false,
        transientError: false,
        transientSummary: ""
      }));
    }
    const outcomes = await executeActivitySyncServices({
      includeCalendar: input.includeCalendar,
      includeMail: input.includeMail,
      runService: (service) => runActivityService(input, scope, service)
    });

    if (scope === "global" && allActivitySyncServicesSucceeded(outcomes)) {
      try {
        await recordGlobalActivitySyncSuccess({
          connectedAccountId: input.connectedAccountId,
          services: includedGoogleActivityServices(input),
          syncedAt: new Date().toISOString()
        });
      } catch {}
    }

    if (scope === "global") return outcomes;

    const transientSummary = activitySyncExecutionSummary(outcomes);
    const transientError = activitySyncExecutionHasErrors(outcomes);
    const reauthorizationRequired = outcomes.some((outcome) => outcome.reauthorizationRequired);
    const anySuccess = outcomes.some((outcome) => outcome.success);
    setState((current) => {
      const serviceReauthorizationRequired = { ...current.serviceReauthorizationRequired };
      for (const outcome of outcomes) {
        if (outcome.success) {
          serviceReauthorizationRequired[outcome.service] = false;
        } else if (outcome.reauthorizationRequired) {
          serviceReauthorizationRequired[outcome.service] = true;
        } else {
          serviceReauthorizationRequired[outcome.service] = false;
        }
      }
      return {
        ...current,
        accessToken: reauthorizationRequired ? "" : current.accessToken,
        applying: false,
        calendarAvailable: reauthorizationRequired ? false : current.calendarAvailable,
        error: "",
        gmailAvailable: reauthorizationRequired ? false : current.gmailAvailable,
        loading: false,
        message: "",
        reauthorizationRequired,
        serviceReauthorizationRequired,
        transientError,
        transientSummary
      };
    });
    transientTimerRef.current = setTimeout(() => {
      setState((current) => ({
        ...current,
        transientError: false,
        transientSummary: ""
      }));
      transientTimerRef.current = null;
    }, GLOBAL_SYNC_SUMMARY_DURATION_MS);
    if (anySuccess) onSynced?.();
    return outcomes;
  }

  async function runActivityService(
    input: {
      accessToken: string;
      connectedAccountId: string | null;
      includeCalendar: boolean;
      includeMail: boolean;
      userEmail: string;
    },
    scope: "global" | "contact",
    service: ActivitySyncService
  ): Promise<ActivitySyncServiceOutcome> {
    if (service === "calendar") {
      const signal = startCalendarRunControl();
      const runId = createSyncRunId();
      try {
        if (scope !== "global") throw new CalendarV2Error("CALENDAR_MANUAL_V2_REQUIRED", "begin");
        if (!input.connectedAccountId) throw new CalendarV2Error("CALENDAR_ACCOUNT_REQUIRED", "begin");
        const window = calendarRollingWindowIso();
        const since = latestIsoInstant(window.since, await readCalendarPeriodicStartIso());
        const result = await updateCalendarV2({ accessToken: input.accessToken, connectedAccountId: input.connectedAccountId,
          timeMin: since!, timeMax: window.until, signal,
          progress: ({ phase, pages, processed }) => setCalendarRunProgress(input.connectedAccountId!,
            phase === "saving" ? `Guardando citas: ${processed} procesadas.` : `Leyendo Calendar: ${pages} paginas.`) });
        await writeSyncRunLogStep({ provider: "google", resourceType: "calendar", operation: "apply", runId,
          scopeLabel: "foco", step: "Calendar completo", stepOrder: 1, status: "success",
          detail: `${result.created} citas nuevas; ${result.updated} actualizadas.`, metadata: { created: result.created, updated: result.updated, skipped: result.skipped } });
        return { service, created: result.created, error: "", reauthorizationRequired: false, success: true, syncedAt: result.synced_at,
          notice: result.associations_preserved ? "Se conservaron vinculos protegidos por Oportunidades." : undefined };
      } catch (error) {
        const failure = error instanceof CalendarV2Error ? error : new CalendarV2Error("CALENDAR_UNCERTAIN", "runtime", error, "calendar.runtime");
        await writeSyncRunLogStep({ provider: "google", resourceType: "calendar", operation: "apply", runId,
          scopeLabel: "foco", step: "Calendar incompleto", stepOrder: 1, status: "warning", detail: failure.message,
          metadata: calendarV2Diagnostic(failure) });
        return { service, created: failure.created, error: failure.message, reauthorizationRequired: failure.code === "CALENDAR_AUTH", success: false, syncedAt: null };
      } finally { endCalendarRunControl(); }
    }
    const serviceInput = {
      ...input,
      includeCalendar: false,
      includeMail: true
    };
    if (scope === "contact") {
      setState((current) => ({ ...current, applying: false, loading: true, message: "Actualizando…" }));
    }
    const reviewed = await runSync({ ...serviceInput, dryRun: true });
    if (!reviewed.result || !reviewed.result.ok) {
      return failedServiceOutcome(service, reviewed);
    }

    if (service === "mail") {
      const snapshot = scope === "global"
        ? reviewed.result.gmailFocusedSnapshot
        : reviewed.result.gmailContactSnapshot;
      if (!snapshot?.complete) {
        return {
          created: 0,
          error: scope === "global"
            ? "Gmail no pudo completar la lectura. Intenta nuevamente."
            : "Gmail no pudo completar la lectura de los últimos 14 días. Intenta nuevamente.",
          reauthorizationRequired: false,
          service,
          success: false,
          syncedAt: null
        };
      }
    }

    const externalIds = externalIdsFromInteractionPreview(actionableInteractionPreviewChanges(reviewed.result));
    if (scope === "contact") {
      setState((current) => ({ ...current, applying: true, loading: false, message: "Actualizando…" }));
    }
    const applied = await runSync({
      ...serviceInput,
      dryRun: false,
      externalIds,
      gmailContactSnapshot: scope === "contact" ? reviewed.result.gmailContactSnapshot : undefined,
      gmailFocusedSnapshot: scope === "global" ? reviewed.result.gmailFocusedSnapshot : undefined,
      calendarRollingSnapshot: reviewed.result.calendarRollingSnapshot
    });
    if (!applied.result || !applied.result.ok) {
      return failedServiceOutcome(service, applied);
    }

    const serviceResult = applied.result.mail;
    return {
      created: serviceResult?.counts.created ?? 0,
      error: "",
      reauthorizationRequired: false,
      service,
      success: true,
      syncedAt: new Date().toISOString()
    };
  }

  function clearTransientSummary() {
    if (transientTimerRef.current) {
      clearTimeout(transientTimerRef.current);
      transientTimerRef.current = null;
    }
  }

  async function authorizeAndSync() {
    const missingServices = enabledGlobalServices.filter((service) => (
      !globalServiceStates[service].authorized
      || globalServiceStates[service].reauthorizationRequired
    ));
    if (!missingServices.length) {
      await reviewSync();
      return;
    }

    setPopoverOpen(true);
    setState((current) => ({ ...current, error: "" }));
    try {
      await beginActivitySyncAuthorization(enabledGlobalServices, missingServices, window.location.href);
    } catch (error) {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "No pude abrir la autorización de Google.",
        serviceReauthorizationRequired: missingServices.reduce(
          (services, service) => ({ ...services, [service]: true }),
          current.serviceReauthorizationRequired
        )
      }));
    }
  }

  async function runGlobalPrimaryAction() {
    if (!globalPrimaryAction || globalPrimaryAction.disabled) return;
    if (globalPrimaryAction.kind === "authorize") {
      await authorizeAndSync();
      return;
    }
    if(sourceAccess)window.dispatchEvent(new Event("calendar-sync-manual"));
    await reviewSync();
  }

  async function runSync(input: {
    accessToken: string;
    connectedAccountId: string | null;
    dryRun: boolean;
    externalIds?: string[];
    gmailContactSnapshot?: SyncGoogleInteractionsResult["gmailContactSnapshot"];
    gmailFocusedSnapshot?: SyncGoogleInteractionsResult["gmailFocusedSnapshot"];
    calendarRollingSnapshot?: SyncGoogleInteractionsResult["calendarRollingSnapshot"];
    includeCalendar: boolean;
    includeMail: boolean;
    userEmail: string;
  }): Promise<ActivitySyncAttempt> {
    const runId = createSyncRunId();
    const scopeLabel = variant === "single_contact" ? `contacto:${contact?.display_name ?? contact?.id ?? ""}` : "foco";
    let stepOrder = 0;
    const logStep = (step: string, detail?: string | null, status: "info" | "running" | "success" | "warning" | "error" = "info", metadata?: Record<string, unknown>) => {
      stepOrder += 1;
      void writeSyncRunLogStep({
        detail,
        metadata,
        operation: input.dryRun ? "review" : "apply",
        provider: "google",
        resourceType: "activity",
        runId,
        scopeLabel,
        status,
        step,
        stepOrder
      });
    };
    logStep("Inicio", input.dryRun ? "Actualizacion solicitada." : `${input.externalIds?.length ?? 0} elemento(s) seleccionados.`, "running");

    try {
      const networkingStart = input.includeMail
        ? await requirePeriodicNetworkingStartIso()
        : await readCalendarPeriodicStartIso();
      const calendarWindow = input.includeCalendar ? calendarRollingWindowIso() : null;
      const calendarTimeMin = latestIsoInstant(calendarWindow?.since, networkingStart);
      const syncLimits = await loadActivitySyncLimitValues();
      logStep("Parametros", input.includeCalendar
        ? `Ventana Calendar: ${formatLogDate(calendarWindow?.since ?? null)} a ${formatLogDate(calendarWindow?.until ?? null)}.`
        : "Calendar no participa en esta unidad.", "info", {
        calendar_events_limit: syncLimits.calendarEvents,
        contact_id: contact?.id ?? null,
        mail_messages_limit: syncLimits.mailMessages,
        variant
      });
      const result = await syncGoogleInteractions({
        accessToken: input.accessToken,
        calendarQuery: null,
        calendarFutureTimeMax: calendarWindow?.until ?? null,
        calendarFutureTimeMin: null,
        calendarRollingWindowSync: input.includeCalendar ? (variant === "focus_incremental" ? "global" : "contact") : undefined,
        calendarRollingSnapshot: input.dryRun ? null : input.calendarRollingSnapshot,
        calendarTimeMin,
        connectedAccountId: input.connectedAccountId,
        contactIds: variant === "single_contact" && contact?.id ? [contact.id] : undefined,
        dryRun: input.dryRun,
        focusedOnly: variant === "focus_incremental" || input.includeCalendar,
        globalFocusedMailSync: variant === "focus_incremental",
        contactRecentMailSync: variant === "single_contact",
        gmailContactSnapshot: input.dryRun ? null : input.gmailContactSnapshot,
        gmailFocusedSnapshot: input.dryRun ? null : input.gmailFocusedSnapshot,
        gmailQuery: null,
        gmailSince: networkingStart,
        includeCalendar: input.includeCalendar,
        includeMail: input.includeMail && (
          input.dryRun
          || Boolean(input.gmailContactSnapshot)
          || Boolean(input.gmailFocusedSnapshot)
        ),
        maxCalendarEvents: syncLimits.calendarEvents || ACTIVITY_SYNC_MAX_CALENDAR_EVENTS,
        maxMailMessages: syncLimits.mailMessages || ACTIVITY_SYNC_MAX_MAIL_MESSAGES,
        maxPages: input.includeCalendar
          ? syncLimits.calendarPages || ACTIVITY_SYNC_MAX_CALENDAR_PAGES
          : syncLimits.mailPages || ACTIVITY_SYNC_MAX_MAIL_PAGES,
        ...(input.externalIds?.length ? { externalIds: input.externalIds } : {}),
        saveCursors: variant === "focus_incremental" || input.includeMail,
        saveReadDiagnostics: input.dryRun,
        userEmail: input.userEmail
      });
      const authFailure = hasGoogleInteractionAuthFailure(result);
      if (authFailure) {
        invalidateActiveGoogleDataAuthorization();
        logStep("Autorización Google requerida", "Permiso vencido o insuficiente.", "warning", {
          errors: result.errors
        });
        return {
          error: serviceSyncErrorMessage(result, requestedActivityService(input)),
          reauthorizationRequired: true,
          result
        };
      }
      logStep(input.dryRun ? "Preview listo" : "Aplicacion terminada", activityLogSummary(result), result.ok ? "success" : "warning", {
        errors: result.errors,
        warnings: result.warnings
      });
      return {
        error: result.ok ? "" : serviceSyncErrorMessage(result, requestedActivityService(input)),
        reauthorizationRequired: false,
        result
      };
    } catch (error) {
      logStep("Error", error instanceof Error ? error.message : "No pude actualizar la actividad.", "error");
      if (error instanceof GoogleInteractionClientError && error.code === "GOOGLE_INTERACTIONS_AUTH_REQUIRED") {
        invalidateActiveGoogleDataAuthorization();
        logStep("Autorización Google requerida", "Permiso vencido o insuficiente.", "warning");
        return {
          error: serviceThrownErrorMessage(requestedActivityService(input), error),
          reauthorizationRequired: true,
          result: null
        };
      }
      return {
        error: serviceThrownErrorMessage(requestedActivityService(input), error),
        reauthorizationRequired: false,
        result: null
      };
    }
  }

  if (variant === "focus_incremental") {
    if (!sourceAccess && !calendarAdminEligible && !GOOGLE_GMAIL_ENABLED) return null;
    const accessibleState = globalIconState === "syncing"
      ? "actualizando"
      : globalIconState === "auth_required"
        ? "requiere autorización"
        : globalIconState === "error"
          ? "con error"
          : globalIconState === "success"
            ? "actualización completada"
            : "estado normal";
    return (
      <span className="activity-sync-control global-activity-sync-control" ref={controlRef}>
        <Button
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          aria-label={`Sincronización: ${accessibleState}`}
          className={`global-activity-sync state-${globalIconState}`}
          icon="sync"
          onClick={() => setPopoverOpen(true)}
          onFocus={() => setPopoverOpen(true)}
          square
          tone="secondary"
        />
        {globalIconState === "auth_required" ? (
          <span aria-hidden="true" className="activity-sync-badge auth-required">
            <Icon name="linkOff" />
          </span>
        ) : null}
        {globalIconState === "error" ? (
          <span aria-hidden="true" className="activity-sync-badge error">!</span>
        ) : null}
        {globalIconState === "success" ? (
          <span aria-hidden="true" className="activity-sync-badge success">
            <Icon name="check" />
          </span>
        ) : null}
        {popoverOpen ? (
          <section aria-label="Estado de sincronización" className="activity-sync-popover" role="dialog">
            <div className="activity-sync-popover-heading">
              <strong>Sincronización</strong>
              <span className="sr-only" role="status">{accessibleState}</span>
            </div>
            <div className="activity-sync-service-list">
              {sourceAccess?<CalendarSyncSection onOpen={()=>setPopoverOpen(false)}/>:<MeetingManagerEntry onOpen={()=>setPopoverOpen(false)} />}
              {globalSync.running && globalSync.progress ? <p className="meta" role="status">{globalSync.progress}</p> : null}
              {globalRows.filter(row=>!sourceAccess || (row.key!=="calendar"&&row.key!=="disabled")).map((row) => (
                <div className={`activity-sync-service-row ${row.tone}`} key={row.key}>
                  <span className="activity-sync-service-icon" aria-hidden="true">
                    <Icon name={row.icon} />
                  </span>
                  {row.label ? <strong>{row.label}</strong> : null}
                  <span>{row.status}{row.lastSuccess ? <small className="meta"> · {row.lastSuccess}</small> : null}</span>
                </div>
              ))}
            </div>
            {globalSync.running && globalSync.progress ? <Button tone="secondary" onClick={cancelCalendarRun}>Cancelar</Button> : null}
            {globalPrimaryAction ? (
              <Button
                disabled={globalPrimaryAction.disabled}
                onClick={() => void runGlobalPrimaryAction()}
                tone="primary"
              >
                {globalPrimaryAction.label}
              </Button>
            ) : (
              <a className="activity-sync-configure" href="/cuenta#interaction-sync-preferences">
                Configurar
              </a>
            )}
          </section>
        ) : null}
      </span>
    );
  }

  return (
    <span className="activity-sync-control">
      <Button
        aria-label={label}
        disabled={syncPreferences.loading || !state.connectionKnown || !selection.canSync || state.loading || state.applying}
        icon="sync"
        onClick={reviewSync}
        square={square}
        tone="secondary"
      >
        {square ? null : state.loading ? "Revisando..." : state.applying ? "Aplicando..." : label}
      </Button>
      {showMessage && notice ? (
        <span className={`activity-sync-message ${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
        </span>
      ) : null}
      {state.reauthorizationRequired || (state.connectionKnown && selection.connectionRequired) ? (
        <button className="activity-sync-reauthorize" onClick={openSyncSettings} type="button">
          {state.reauthorizationRequired ? "Reautorizar" : "Configurar"}
        </button>
      ) : null}
    </span>
  );
}

function hasGoogleInteractionAuthFailure(result: SyncGoogleInteractionsResult) {
  return result.errors.some((error) => error.code === "GOOGLE_INTERACTIONS_AUTH_REQUIRED");
}

function connectionHasService(
  connection: Awaited<ReturnType<typeof readCurrentGoogleConnectionState>>,
  service: ActivitySyncService
) {
  return googleConnectionHasCapability(
    connection,
    service === "mail" ? "gmail_read" : "calendar_read"
  );
}

function includedGoogleActivityServices(input: { includeCalendar: boolean; includeMail: boolean }) {
  const services: Array<"calendar" | "mail"> = [];
  if (input.includeMail) services.push("mail");
  if (input.includeCalendar) services.push("calendar");
  return services.sort();
}

function requestedServiceOutcomes(
  input: { includeCalendar: boolean; includeMail: boolean },
  outcome: (service: ActivitySyncService) => ActivitySyncServiceOutcome
) {
  return includedGoogleActivityServices(input).map(outcome);
}

function serviceOutcomeError(outcomes: ActivitySyncServiceOutcome[], service: ActivitySyncService) {
  const outcome = outcomes.find((item) => item.service === service);
  return outcome && !outcome.success && !outcome.reauthorizationRequired ? outcome.error : "";
}

function serviceOutcomeRequiresAuthorization(outcomes: ActivitySyncServiceOutcome[], service: ActivitySyncService) {
  return outcomes.some((outcome) => outcome.service === service && outcome.reauthorizationRequired);
}

function updateServiceAuthorizationState(
  current: Record<ActivitySyncService, boolean>,
  outcomes: ActivitySyncServiceOutcome[]
) {
  const next = { ...current };
  for (const outcome of outcomes) {
    next[outcome.service] = outcome.reauthorizationRequired;
  }
  return next;
}

function failedServiceOutcome(service: ActivitySyncService, attempt: ActivitySyncAttempt): ActivitySyncServiceOutcome {
  return {
    created: (service === "calendar" ? attempt.result?.calendar : attempt.result?.mail)?.counts.created ?? 0,
    error: attempt.error || `Error al actualizar ${activityServiceLabel(service)}`,
    reauthorizationRequired: attempt.reauthorizationRequired,
    service,
    success: false,
    syncedAt: null
  };
}

function requestedActivityService(input: { includeCalendar: boolean; includeMail: boolean }): ActivitySyncService {
  return input.includeMail ? "mail" : "calendar";
}

function serviceSyncErrorMessage(result: SyncGoogleInteractionsResult, service: ActivitySyncService) {
  const serviceResult = service === "mail" ? result.mail : result.calendar;
  const codes = new Set([
    ...result.errors.map((error) => error.code),
    ...(serviceResult?.errors ?? []).map((error) => error.code)
  ]);
  const label = activityServiceLabel(service);
  if (codes.has("GOOGLE_CALENDAR_RECONCILIATION_PENDING")) {
    return result.errors.find(error => error.code === "GOOGLE_CALENDAR_RECONCILIATION_PENDING")!.message;
  }
  if (codes.has("GOOGLE_INTERACTIONS_AUTH_REQUIRED")) return `${label} requiere reconexión.`;
  if (codes.has("GOOGLE_INTERACTIONS_RATE_LIMITED")) {
    return `${label} alcanzó temporalmente su límite de uso. Intenta nuevamente más tarde.`;
  }
  if (codes.has("GOOGLE_INTERACTIONS_INVALID_RESPONSE")) {
    return `${label} devolvió una respuesta inesperada. Intenta nuevamente.`;
  }
  if ((serviceResult?.counts.failed ?? 0) > 0 || (serviceResult?.errors.length ?? 0) > 0) {
    return service === "mail"
      ? "No pude guardar algunos correos. Intenta nuevamente."
      : "No pude guardar algunas citas. Intenta nuevamente.";
  }
  return `Error al actualizar ${label}`;
}

function serviceThrownErrorMessage(service: ActivitySyncService, error: unknown) {
  const label = activityServiceLabel(service);
  if (error instanceof NetworkingStartConfigurationError) return error.message;
  if (error instanceof GoogleInteractionClientError) {
    if (error.code === "GOOGLE_INTERACTIONS_AUTH_REQUIRED") return `${label} requiere reconexión.`;
    if (error.code === "GOOGLE_INTERACTIONS_RATE_LIMITED") {
      return `${label} alcanzó temporalmente su límite de uso. Intenta nuevamente más tarde.`;
    }
    if (error.code === "GOOGLE_INTERACTIONS_INVALID_RESPONSE") {
      return `${label} devolvió una respuesta inesperada. Intenta nuevamente.`;
    }
  }
  return `Error al actualizar ${label}`;
}

function activityServiceLabel(service: ActivitySyncService) {
  return service === "mail" ? "Gmail" : "Calendar";
}

function activitySyncNotice(state: ActivitySyncState, input: {
  connectionRequired: boolean;
  preferencesError: string;
  preferencesLoading: boolean;
  syncDisabled: boolean;
  variant: ActivitySyncButtonProps["variant"];
}): ActivitySyncNotice | null {
  if (input.preferencesError) {
    return { text: input.preferencesError, tone: "error" };
  }
  if (input.preferencesLoading || !state.connectionKnown) return null;
  if (input.connectionRequired) {
    return { text: "Requiere conexión", tone: "error" };
  }
  if (input.syncDisabled) {
    return {
      text: input.variant === "focus_incremental" ? "Sincronización desactivada" : "Sin servicios habilitados para este contacto",
      tone: "info"
    };
  }
  if (state.error) {
    return { text: state.error, tone: "error" };
  }
  if (state.transientSummary) {
    return { text: state.transientSummary, tone: state.transientError ? "error" : "info" };
  }
  if (state.reauthorizationRequired) {
    return { text: "Requiere conexión", tone: "error" };
  }
  if (!state.message) {
    return null;
  }
  return { busy: state.loading || state.applying, text: state.message, tone: "info" };
}

function activityLogSummary(result: SyncGoogleInteractionsResult) {
  const mail = result.mail;
  const calendar = result.calendar;
  const newCount = (mail?.counts.created ?? 0) + (calendar?.counts.created ?? 0);
  const modifiedCount = (mail?.counts.updated ?? 0) + (calendar?.counts.updated ?? 0);
  const skippedCount = (mail?.counts.skipped ?? 0) + (calendar?.counts.skipped ?? 0);
  const failedCount = (mail?.counts.failed ?? 0) + (calendar?.counts.failed ?? 0);
  return `${result.googleRead.mailMessages} correos y ${result.googleRead.calendarEvents} citas leidas; ${newCount} nuevos, ${modifiedCount} modificados, ${skippedCount} omitidos, ${failedCount} fallidos.`;
}

function formatLogDate(value: string | null) {
  if (!value) return "sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("es-CL");
}
