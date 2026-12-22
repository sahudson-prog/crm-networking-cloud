"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createOnboardingCycleFlow } from "../lib/onboardingCycle";
import { readCyclesForOnboarding, startNetworkingCycle } from "../lib/networkingCycles";
import { readHistoryPolicy } from "../lib/historyPolicy";
import { validateStartingPoint } from "../lib/startingPoint";
import { readCurrentUserStartingPoint } from "../lib/startingPointActions";
import { peekSharedView } from "../lib/indicatorReads";
import { subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision } from "../lib/networkingDataRevision";
import { readContactListRows } from "../lib/cloudData";
import { currentOnboardingStep, type OnboardingRouteId } from "../lib/onboarding";
import type { ContactListRow } from "../lib/readModel";
import { AuthGate } from "./AuthGate";
import { BRAND_ACCESSIBLE_NAME, BrandBetaWordmark } from "./ui/BrandBetaWordmark";
import { CoachModule } from "./CoachPreview";
import { ContactTable } from "./ContactTable";
import { OnboardingPriorities } from "./OnboardingPriorities";
import { OnboardingIntroSlides } from "./OnboardingIntroSlides";
import { OnboardingProvider, useOnboarding } from "./OnboardingProvider";
import { ShellHeader } from "./ShellHeader";
import { StartingPointFields, type StartingPointFieldsHandle } from "./StartingPointFields";
import { Button } from "./ui/Button";
import { ViewSkeleton } from "./ui/ViewSkeleton";
import { Panel } from "./ui/Panel";

export const GUIDED_COPY = {
  starting_point: "Cuéntame quién eres y en qué momento de tu carrera estás.",
  objectives: "¿Cuáles son tus prioridades para esta búsqueda laboral? Elige al menos una industria, cargo o empresa que te interese",
  google: "Partamos con lo más fácil: agrega a la persona que te invitó a Coffeecito. Después suma 2 o 3 contactos más que quieras tener presentes en tu búsqueda.",
  contacts: "Este es tu tablero: acá vive tu red. Arrastra tu contacto a 'Contactado' y mira cómo funciona.",
  success: '¡Eso! Así se mueve tu red. Tu networking ya partió 🎉 Aprieta "Empezar" y sigamos con los próximos pasos.'
};
const guidedSteps = ["starting_point", "objectives", "google", "contacts"] as const;
const stepNames = ["Tu perfil", "Tu búsqueda", "Carga tu red", "Tu tablero"];

export function OnboardingRoutePage({ routeId }: { routeId: OnboardingRouteId }) {
  const content = <OnboardingRouteContent routeId={routeId} />;
  return routeId === "intro" ? <AuthGate><OnboardingProvider>{content}</OnboardingProvider></AuthGate> : content;
}

function OnboardingRouteContent({ routeId }: { routeId: OnboardingRouteId }) {
  const onboarding = useOnboarding();
  if (onboarding.loadFailed) return <section className="onboarding-route onboarding-route-gate" role="alert">
    <p>{onboarding.error}</p><Button onClick={onboarding.retry}>Reintentar</Button></section>;
  if (onboarding.loading || !onboarding.routeReady) return <main className="app-shell onboarding-guided"><ViewSkeleton kind="list" rows={3} label="Tutorial" /></main>;
  if (routeId === "intro") return <OnboardingIntro />;
  const step = currentOnboardingStep(routeId);
  if (step === "starting_point") return <OnboardingProfileStep />;
  return step === "objectives" ? <OnboardingObjectiveStep /> : <OnboardingNetworkStep key={step} step={step === "google" ? "google" : "contacts"} />;
}

export function OnboardingFrame({ step, children, ready, busy = false, message, onNext }: {
  step: (typeof guidedSteps)[number]; children: ReactNode; ready: boolean; busy?: boolean; message: string; onNext: () => void;
}) {
  const onboarding = useOnboarding();
  const index = guidedSteps.indexOf(step);
  const disabled = busy || onboarding.moving || onboarding.completing;
  const [showProgress, setShowProgress] = useState(false);
  useEffect(() => {
    if (!disabled) {
      setShowProgress(false);
      return;
    }
    const timer = window.setTimeout(() => setShowProgress(true), 400);
    return () => window.clearTimeout(timer);
  }, [disabled]);
  return <main className="app-shell application-shell-v2 onboarding-guided">
    <div className="shell-top-region onboarding-guided-top">
        <ShellHeader linkedBrand={false} />
        <div className="onboarding-tracker">
          <strong>Paso {index + 1} de {guidedSteps.length} · {stepNames[index]}</strong>
          <ol aria-label="Avance del tour">{stepNames.map((name, position) => <li key={name} aria-label={name} aria-current={position === index ? "step" : undefined} className={position < index ? "complete" : position === index ? "current" : "pending"} />)}</ol>
          <Button tone="ghost" disabled={disabled} icon="arrowRight" onClick={() => void onboarding.skip()}>Saltar el tour</Button>
        </div>
    </div>
    <div className="onboarding-guided-body">
      <CoachModule mode="onboarding"><p>{message}</p></CoachModule>
      {children}
      <OnboardingError />
    </div>
    <nav className="onboarding-bottom-navigation" aria-label="Navegación del tour">
      <div>{index > 0 ? <Button disabled={disabled} icon="arrowLeft" onClick={() => void onboarding.moveTo(guidedSteps[index - 1])}>Anterior</Button> : null}</div>
      <Button disabled={disabled || !ready} aria-busy={disabled} data-progress={disabled && showProgress} tone="primary"
        icon={disabled && showProgress ? "sync" : step === "contacts" ? "check" : "arrowRight"} onClick={onNext}>
        {step === "contacts" ? "Empezar!" : "Siguiente"}
      </Button>
    </nav>
  </main>;
}

function OnboardingProfileStep() {
  const onboarding = useOnboarding();
  const fields = useRef<StartingPointFieldsHandle>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ensureCycle] = useState(() => createOnboardingCycleFlow(readCyclesForOnboarding, readHistoryPolicy, startNetworkingCycle));
  const [cycleError, setCycleError] = useState("");
  const pending = useRef(false);
  async function next() {
    if (pending.current || !profileReady) return;
    pending.current = true;
    setSaving(true);
    setCycleError("");
    try {
      if (!await fields.current?.save()) return;
      try {
        await ensureCycle();
      } catch (cause) {
        setCycleError(cause instanceof Error && /^(El proceso|No pudimos confirmar)/.test(cause.message)
          ? cause.message : "Tu perfil se guardó, pero no pudimos confirmar tu búsqueda. Vuelve a intentarlo.");
        return;
      }
      await onboarding.moveTo("objectives");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return <OnboardingFrame step="starting_point" message={GUIDED_COPY.starting_point} ready={profileReady} busy={saving} onNext={() => void next()}>
    <section className="panel onboarding-objective-content">
      <StartingPointFields mode="onboarding" ref={fields} onReadyChange={setProfileReady} requireComplete showSaveAction={false} />
      {cycleError && <p className="form-error" role="alert">{cycleError}</p>}
    </section>
  </OnboardingFrame>;
}

function OnboardingObjectiveStep() {
  const onboarding = useOnboarding();
  const [cycleReady, setCycleReady] = useState(false);
  const [priorityReady, setPriorityReady] = useState(false);
  const [priorityBusy, setPriorityBusy] = useState(false);
  const [cycleError, setCycleError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setCycleError("");
    void readCyclesForOnboarding().then(cycles => {
      if (!current) return;
      const active = cycles.find(cycle => cycle.status === "active");
      if (active?.started_at) setCycleReady(true);
      else setCycleError(active
        ? "El proceso activo no tiene fecha. Salta el tour y completa la fecha en Objetivos."
        : "Vuelve al paso anterior y pulsa Siguiente para iniciar tu búsqueda.");
    }).catch(() => {
      if (current) setCycleError("No pudimos verificar tu búsqueda. Reintenta o actualiza la página.");
    });
    return () => { current = false; };
  }, [retry]);
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  async function next() {
    if (saving || priorityBusy || !cycleReady || !priorityReady) return;
    setSaving(true);
    setProfileError("");
    try {
      // Older sessions can resume at objectives before ever saving the profile.
      const profile = await readCurrentUserStartingPoint();
      if (Object.keys(validateStartingPoint(profile)).length) {
        setProfileError("Vuelve al paso anterior para completar tu perfil.");
        return;
      }
      await onboarding.moveTo("google");
    } catch {
      setProfileError("No pudimos verificar tu perfil. Vuelve a intentarlo.");
    } finally { setSaving(false); }
  }
  return <OnboardingFrame step="objectives" message={GUIDED_COPY.objectives} ready={cycleReady && priorityReady} busy={saving || priorityBusy} onNext={() => void next()}>
    <section className="panel onboarding-objective-content onboarding-search">
      {cycleError && <p className="form-error" role="alert">{cycleError} <Button onClick={() => setRetry(v => v + 1)}>Reintentar</Button></p>}
      <OnboardingPriorities key={String(cycleReady)} enabled={cycleReady} onReadyChange={setPriorityReady} onBusyChange={setPriorityBusy} />
      {profileError && <p className="form-error" role="alert">{profileError}</p>}
    </section>
  </OnboardingFrame>;
}

function OnboardingNetworkStep({ step }: { step: "google" | "contacts" }) {
  const onboarding = useOnboarding();
  const cached = peekSharedView<ContactListRow[]>("contact-list");
  const [contacts, setContacts] = useState<ContactListRow[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [resolved, setResolved] = useState(Boolean(cached));
  const loadVersion = useRef(0);
  const revision = useSyncExternalStore(subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision);
  const [error, setError] = useState("");
  const [tableBusy, setTableBusy] = useState(false);
  const [progressBusy, setProgressBusy] = useState(false);
  const progressWrite = useRef<Promise<boolean> | null>(null);
  const busy = tableBusy || progressBusy;
  const [confirmed, setConfirmed] = useState(false);
  const [progressError, setProgressError] = useState("");
  const exercise = Boolean(onboarding.state.boardExerciseCompleted);
  const reload = useCallback(async () => {
    const version = ++loadVersion.current;
    setError("");
    try {
      const rows = await readContactListRows();
      if (version !== loadVersion.current) return;
      setContacts(rows); setResolved(true);
    }
    catch { if (version === loadVersion.current) setError("No pudimos leer tus contactos. Reintenta antes de continuar."); }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, []);
  useEffect(() => { void reload(); return () => { loadVersion.current++; }; }, [reload, revision]);
  function saveExercise() {
    if (progressWrite.current) return progressWrite.current;
    setProgressError("");
    setProgressBusy(true);
    const pending = Promise.resolve().then(() => onboarding.confirmBoardExercise())
      .then(() => true)
      .catch(() => { setProgressError("El contacto quedó guardado, pero no tu avance. Reintenta sin moverlo otra vez."); return false; })
      .finally(() => { progressWrite.current = null; setProgressBusy(false); });
    progressWrite.current = pending;
    return pending;
  }
  async function onStatusSaved(change: { previous: string; next: string }) {
    if (exercise || change.previous !== "Pendiente" || change.next !== "Contactado") return;
    setConfirmed(true);
    if (!await saveExercise()) throw Error("onboarding_progress_not_confirmed");
  }
  return <OnboardingFrame step={step} message={step === "contacts" && exercise ? GUIDED_COPY.success : GUIDED_COPY[step]}
    ready={resolved && !loading && !error && (step === "google" ? contacts.length > 0 : exercise)} busy={busy}
    onNext={() => void (step === "google" ? onboarding.moveTo("contacts") : onboarding.complete())}>
    {!resolved ? <Panel title={step === "google" ? "Contactos" : "Tu tablero"}
      status={{ resolved: false, busy: loading, error, onRetry: () => void reload() }}>
      {loading ? <ViewSkeleton kind={step === "google" ? "table" : "board"} rows={4} label={step === "google" ? "Contactos" : "Tu tablero"} /> : null}
    </Panel> : null}
    {error ? <p role="alert">{error} <Button onClick={() => void reload()}>Reintentar</Button></p> : null}
    {resolved ? <ContactTable contacts={contacts} view={step === "google" ? "contacts" : "states"} tutorial={step === "google" ? "list" : "board"}
      readState={{ resolved, busy: loading || progressBusy, confirming: progressBusy, error: error || progressError, onRetry: () => void reload() }}
      onReload={reload} onStatusSaved={onStatusSaved} onBusyChange={setTableBusy} /> : null}
    {progressError && confirmed ? <p role="alert">{progressError} <Button disabled={busy} onClick={() => void saveExercise()}>Reintentar</Button></p> : null}
  </OnboardingFrame>;
}

function OnboardingIntro() {
  const onboarding = useOnboarding();
  return (
    <main className="onboarding-intro-shell">
      <div aria-hidden="true" className="onboarding-intro-background" />
      <section className="onboarding-intro" aria-labelledby="onboarding-intro-title">
        <div className="onboarding-intro-layout">
          <div className="onboarding-intro-editorial">
            <div aria-label={BRAND_ACCESSIBLE_NAME} className="onboarding-brand-lockup">
              <img aria-hidden="true" src="/brand/coffeecito-isotipo.svg" />
              <BrandBetaWordmark />
            </div>
            <h1 id="onboarding-intro-title">Así funciona Coffeecito.</h1>
          </div>
          <OnboardingIntroSlides
            onExit={onboarding.replaying ? () => void onboarding.exit() : undefined}
            onStart={() => void onboarding.start()}
          />
        </div>
        <OnboardingError />
      </section>
    </main>
  );
}

function OnboardingError() {
  const onboarding = useOnboarding();
  return onboarding.error ? <p className="form-error" role="alert">{onboarding.error}</p> : null;
}
