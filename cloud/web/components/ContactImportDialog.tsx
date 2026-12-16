"use client";

import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { ImportResult, type ImportReceipt } from "./ImportResult";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { ImportTabs } from "./ImportTabs";
import { FileUp } from "lucide-react";
import { availableContactPicker, type Picker } from "../lib/contactPicker";
import { readCurrentGoogleConnectionState, googleConnectionHasCapability } from "../lib/connectedAccounts";
import { readGoogleOAuthOperationEligibility } from "../lib/googleSyncAuthorization";
import { googleDataSessionEligibility, GOOGLE_DATA_SESSION_REQUIRED_MESSAGE } from "../lib/googleDataSessionGuard";
import { supabase } from "../lib/supabaseClient";
import { GoogleContactsSyncPanel } from "./GoogleContactsSyncPanel";
import { VCardImportPanel } from "./VCardImportPanel";
import { VCardHelp } from "./VCardHelp";
import { Button } from "./ui/Button";

type GoogleImportOptions = ComponentProps<typeof GoogleContactsSyncPanel> & { enabled: boolean };

/** One entry component, shared by Contactos, Cuenta and the import tutorial step. */
export function ContactImportButton({ google, label = "Importar contactos", contactsDestination = false, onImported, onClosed }: { google?: GoogleImportOptions; contactsDestination?: boolean; onImported?: () => void; label?: string; onClosed?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (google?.resumeImport) setOpen(true); }, [google?.resumeImport]);
  return <>
    <Button aria-haspopup="dialog" onClick={event => { trigger.current = event.currentTarget; setOpen(true); }}><FileUp aria-hidden="true" size={16} />{label}</Button>
    {open && <ContactImportDialog google={google} contactsDestination={contactsDestination} onImported={onImported} onClose={() => { setOpen(false); trigger.current?.focus(); onClosed?.(); }} />}
  </>;
}

function ContactImportDialog({ google: suppliedGoogle, onClose, contactsDestination, onImported }: { google?: GoogleImportOptions; contactsDestination: boolean; onImported?: () => void; onClose: () => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [method, setMethod] = useState<"file" | "google">(suppliedGoogle?.resumeImport ? "google" : "file");
  const [googleMounted, setGoogleMounted] = useState(Boolean(suppliedGoogle?.resumeImport));
  const [loadedGoogle, setLoadedGoogle] = useState<GoogleImportOptions>({ enabled: false });
  const [gateMessage, setGateMessage] = useState("");
  const google = suppliedGoogle ?? loadedGoogle;
  const pickRef = useRef<((picker: Picker) => void) | null>(null);
  const [picker, setPicker] = useState<Picker | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void availableContactPicker().then(value => { if (current) setPicker(value); });
    return () => { current = false; };
  }, []);
  const googleOpen = google.enabled && method === "google";

  // Contactos has no AccountPage state. Read the same effective gates only on opening.
  // Authorization and callback resumption remain in the existing panel and Cuenta flow.
  useEffect(() => {
    if (suppliedGoogle) return;
    let active = true;
    void (async () => {
      try {
        const enabled = await readGoogleOAuthOperationEligibility("contacts");
        if (!enabled || !active) return;
        const [connection, session] = await Promise.all([
          readCurrentGoogleConnectionState({ registerRememberedScopes: false }),
          supabase?.auth.getSession()
        ]);
        if (active) setLoadedGoogle({
          enabled,
          authorizationRedirectPath: "/cuenta",
          googleAccessToken: connection.accessToken,
          googleCapabilityAvailable: googleConnectionHasCapability(connection, "contacts_read"),
          googleDisabledReason: googleDataSessionEligibility(session?.data.session?.user).allowed ? "" : GOOGLE_DATA_SESSION_REQUIRED_MESSAGE
        });
      } catch {
        if (active) setGateMessage("No pudimos verificar la disponibilidad de Google Contacts. Puedes importar desde archivo o cerrar y reintentar.");
      }
    })();
    return () => { active = false; };
  }, [suppliedGoogle]);

  useEffect(() => { if (google.resumeImport) setMethod("google"); }, [google.resumeImport]);
  useEffect(() => { if (method === "google") setGoogleMounted(true); }, [method]);

  const finish = () => { onClose(); onImported?.(); };
  if (receipt) return <ImportDialogFrame title="Importar contactos" onClose={finish}>
    <ImportResult receipt={receipt} onDone={finish} destination={contactsDestination ? <a className="button primary" href="/contactos">Ver contactos</a> : undefined} />
  </ImportDialogFrame>;
  return <ImportDialogFrame title="Importar contactos" onClose={onClose} busy={busy}>
    {picker ? (
      <div role="group" aria-label="Método de importación" className="vcard-help-tabs contact-picker-methods">
        <Button id={`${id}-file`} disabled={busy} aria-pressed={!googleOpen} onClick={() => setMethod("file")}>Desde archivo</Button>
        <Button data-import-trigger="picker" disabled={busy} aria-haspopup="dialog" onClick={() => {
          setMethod("file");
          pickRef.current?.(picker);
        }}>Desde el celular</Button>
        {google.enabled && <Button id={`${id}-google`} disabled={busy} aria-pressed={googleOpen} onClick={() => setMethod("google")}>Desde Google</Button>}
      </div>
    ) : <ImportTabs id={id} label="Método de importación" items={google.enabled ? ["file", "google"] as const : ["file"] as const} labels={{ file: "Desde archivo", google: "Desde Google" }} value={google.enabled ? method : "file"} disabled={busy} onChange={setMethod} />}
    <div className={`contact-import-content${!googleOpen ? " contact-file-mode" : ""}`}>
      <div className="contact-import-file-panel" hidden={googleOpen} role={picker ? "region" : "tabpanel"} aria-labelledby={`${id}-file`} id={`${id}-file-panel`}>
        <VCardImportPanel pickRef={pickRef} onBusy={setBusy} onResult={setReceipt} presentation="dialog" sourceHelp={<VCardHelp inline />} />
      </div>
      {google.enabled && <div className="contact-import-google-panel" hidden={!googleOpen} role={picker ? "region" : "tabpanel"} aria-labelledby={`${id}-google`} id={`${id}-google-panel`}>
        {(googleMounted || method === "google") && <GoogleContactsSyncPanel {...google} compact iconOnlyActions={false} registerRememberedScopes={false} />}
      </div>}
      {gateMessage && <p className="meta" role="status">{gateMessage}</p>}
    </div>
  </ImportDialogFrame>;
}
