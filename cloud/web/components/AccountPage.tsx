"use client";
import { ContactImportButton } from "./ContactImportDialog";
import Link from "next/link";
import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { resetCurrentUserAppData } from "../lib/accountDataActions";
import { clearRememberedGoogleRequestedScopes } from "../lib/googleAuthSession";
import { isIcsImportEnabled } from "../lib/icsImportFeature";
import { HistoryImportAvailabilityFeedback, useHistoryImportAvailability } from "./HistoryImportNotice";
import { isOnboardingTestResetAvailable } from "../lib/onboarding";
import { supabase } from "../lib/supabaseClient";
import { ContactDuplicateReviewPanel } from "./ContactDuplicateReviewPanel";
import { CalendarImportButton } from "./CalendarImportDialog";
import { MeetingManagerEntry } from "./MeetingManager";
import { IcsImportPanel } from "./IcsImportPanel";
import { StartingPointFields } from "./StartingPointFields";
import { NetworkingCyclePanel } from "./NetworkingCyclePanel";
import { useOnboarding } from "./OnboardingProvider";
import { Button } from "./ui/Button";
import { Icon, type IconName } from "./ui/Icon";

type AccountState = { email: string; message: string; resettingData: boolean };
const initialAccount: AccountState = { email: "", message: "", resettingData: false };

export function AccountPage({ view = "full" }: { view?: "full" | "google-onboarding" } = {}) {
  const onboarding = useOnboarding();
  const [account, setAccount] = useState(initialAccount);
  const history = useHistoryImportAvailability();

  useEffect(() => {
    if (!supabase) return;
    let pending = true;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      pending = false;
      if (event === "SIGNED_OUT") setAccount(initialAccount);
      else setAccount(current => ({ ...current, email: session?.user.email ?? "" }));
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (pending) setAccount(current => ({ ...current, email: data.session?.user.email ?? "" }));
    }).catch(() => {
      if (pending) setAccount(current => ({ ...current, message: "No pude leer la cuenta." }));
    });
    return () => { pending = false; data.subscription.unsubscribe(); };
  }, []);

  if (view === "google-onboarding") {
    return <div className="account-page onboarding-google-account"><ImportSection accountSettings={false} /></div>;
  }

  return (
    <div className="account-page">
      <section className="page-heading">
        <h1>Cuenta</h1>
      </section>

      <section className="account-section" aria-labelledby="account-profile-title">
        <div className="account-section-title">
          <h2 id="account-profile-title">Tu cuenta</h2>
        </div>
        <div className="account-inline-list">
          <div>
            <span>Usuario</span>
            <strong>{account.email || "Sesión activa"}</strong>
          </div>
          <div>
            <span>Plan</span>
            <strong>Beta personal</strong>
          </div>
        </div>
        <StartingPointFields
          mode="account"
        />
        <NetworkingCyclePanel title="Mis objetivos" />
      </section>

      {isOnboardingTestResetAvailable() ? (
        <section className="account-section" aria-labelledby="account-development-title">
          <div className="account-section-title">
            <h2 id="account-development-title">Herramientas de desarrollo</h2>
          </div>
          <div className="toolbar">
            <Button onClick={() => void onboarding.resetForDevelopment()} tone="ghost">
              Reiniciar onboarding de prueba
            </Button>
          </div>
          {onboarding.error ? <p className="form-error" role="alert">{onboarding.error}</p> : null}
        </section>
      ) : null}

      <HistoryImportAvailabilityFeedback status={history.status} retry={history.retry} />
      <ImportSection accountSettings />
      {account.message ? <p className="meta">{account.message}</p> : null}

      <section className="account-section" aria-labelledby="account-quality-title">
        <div className="account-section-title">
          <h2 id="account-quality-title">Fusionar contactos duplicados</h2>
        </div>
        <ContactDuplicateReviewPanel embedded />
      </section>

      <section className="account-section" aria-labelledby="account-privacy-title">
        <div className="account-section-title">
          <h2 id="account-privacy-title">Datos y privacidad</h2>
        </div>
        <div className="account-danger-list">
          <div className="account-danger-row">
            <div>
              <strong>Reiniciar datos</strong>
              <span>Borra contactos, interacciones, objetivos, sugerencias, conexiones, logs y configuración personal. Conserva usuario y plan.</span>
            </div>
            <Button
              disabled={account.resettingData}
              icon="trash"
              onClick={() => resetMyAppData(setAccount)}
              tone="danger"
            >
              {account.resettingData ? "Reiniciando..." : "Reiniciar datos"}
            </Button>
          </div>
          <div className="account-danger-row">
            <div>
              <strong>Eliminar cuenta</strong>
              <span>Para eliminar tu cuenta, escríbenos a través del <Link href="/contacto">formulario de contacto</Link> y te ayudaremos. El envío inicia una solicitud; no elimina tu cuenta automáticamente.</span>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}

function ImportSection({ accountSettings }: { accountSettings: boolean }) {
  return (
    <section className="account-section account-section-primary" aria-labelledby="account-import-title">
      <div className="account-section-title">
        <h2 id="account-import-title">Importación y sincronización</h2>
        {!accountSettings ? <span>Fuentes desde las que Coffeecito puede leer datos para tu networking.</span> : null}
      </div>

      <div className="account-data-group">
        {!accountSettings ? <h3>Importar datos</h3> : null}
        <div className={`account-data-grid${accountSettings ? " account-import-grid" : ""}`}>
          <AccountDataBlock title="Contactos">
            <ContactImportButton contactsDestination={accountSettings} />
          </AccountDataBlock>

          <AccountDataBlock title="Citas">
            {accountSettings ? <CalendarImportButton fileEnabled={isIcsImportEnabled()} secondary={connect => <div className="calendar-source-links"><MeetingManagerEntry onConnect={connect}/></div>} /> : isIcsImportEnabled()
              ? <IcsImportPanel />
              : <SourcePlaceholder icon="file" title="iCalendar (.ics)" />}
          </AccountDataBlock>
        </div>
      </div>
    </section>
  );
}

function AccountDataBlock({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="account-data-block" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function SourcePlaceholder({ icon, title }: { icon: IconName; title: string }) {
  return (
    <div aria-disabled="true" className="account-source-row account-source-placeholder">
      <div className="account-source-main">
        <span className="connected-service-logo"><Icon name={icon} /></span>
        <div><strong>{title}</strong></div>
      </div>
      <span className="account-source-status">Próximamente</span>
    </div>
  );
}

async function resetMyAppData(setAccount: Dispatch<SetStateAction<AccountState>>) {
  const warningAccepted = window.confirm(
    "Esto borrara tus contactos, interacciones, objetivos, sugerencias, conexiones, logs y configuracion personal dentro de la app. No borra tu usuario ni tu plan. Continuar?"
  );
  if (!warningAccepted) return;

  const confirmation = window.prompt('Para confirmar, escribe exactamente: BORRAR MIS DATOS');
  if (confirmation !== "BORRAR MIS DATOS") return;

  setAccount((current) => ({ ...current, message: "", resettingData: true }));
  try {
    const result = await resetCurrentUserAppData(confirmation);
    clearRememberedGoogleRequestedScopes();
    const deletedRows = result.reduce((total, row) => total + row.deletedRowCount, 0);
    window.alert(`Datos reiniciados. Se borraron ${deletedRows} registros de tu espacio de trabajo.`);
    window.location.reload();
  } catch (error) {
    setAccount((current) => ({
      ...current,
      message: error instanceof Error ? error.message : "No pude reiniciar tus datos.",
      resettingData: false
    }));
  }
}
