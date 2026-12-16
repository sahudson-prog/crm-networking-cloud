"use client";

import { useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { chooseContacts, type Picker } from "../lib/contactPicker";
import { readAllActiveContacts } from "../lib/cloudData";
import { saveContactFromEditor } from "../lib/contactActions";
import type { SyncPreviewChange } from "../lib/syncOrchestrator";
import { contactFileAccept, readContactFile } from "../lib/contactFileImport";
import {
  buildVCardPreviewChanges,
  importSelectedVCardContacts,
  mapPickedContact,
  selectVCardContacts,
  type VCardImportContact
} from "../lib/vcardImport";
import { SyncPreviewDialog, type SyncPreviewTabDefinition } from "./SyncPreviewDialog";
import { Button } from "./ui/Button";
import { ProgressBar } from "./ui/ProgressBar";
import type { ImportReceipt } from "./ImportResult";
import { Icon } from "./ui/Icon";

const VCARD_PREVIEW_TABS: readonly SyncPreviewTabDefinition[] = [
  {
    key: "new",
    label: "Nuevos",
    matches: (change) => change.metadata?.vcardCategory === "new"
  },
  {
    description: "Coinciden por correo o teléfono con contactos existentes. Puedes importarlos igualmente como nuevos.",
    key: "possible_duplicate",
    label: "Posibles duplicados",
    matches: (change) => change.metadata?.vcardCategory === "possible_duplicate"
  }
];

export function VCardImportPanel({
  actionLabel = "Importar",
  compactAction = false,
  description = "Compatible con exportaciones de Google, Apple Contacts, Outlook y otros servicios.",
  sourceLabel = "Importar contactos desde archivo vCard o CSV",
  sourceHelp,
  picker,
  onBusy, onResult,
  presentation = "source"
}: {
  onBusy?: (busy: boolean) => void;
  picker?: Picker | null;
  onResult?: (receipt: ImportReceipt) => void;
  actionLabel?: string;
  compactAction?: boolean;
  description?: string;
  sourceLabel?: string;
  sourceHelp?: ReactNode;
  presentation?: "source" | "dialog";
} = {}) {
  const locked = useRef(false);
  const [phase, setPhase] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const [applying, setApplying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [changes, setChanges] = useState<SyncPreviewChange[]>([]);
  const [contactsById, setContactsById] = useState<Map<string, VCardImportContact>>(new Map());
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackTone, setFeedbackTone] = useState<"error" | "info">("info");
  const [invalidCount, setInvalidCount] = useState(0);
  const [open, setOpen] = useState(false);
  const tabs = useMemo(
    () => VCARD_PREVIEW_TABS.filter((tab) => tab.key === "new" || changes.some(tab.matches)),
    [changes]
  );

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked.current) return;

    setFeedbackMessage("");
    setFeedbackTone("info");
    await preparePreview(file);
  }

  async function preparePreview(source: File | Picker) {
    if (locked.current) return;
    setFeedbackMessage("");
    locked.current = true;
    onBusy?.(true);
    try {
      let parsed;
      if (source instanceof File) {
        setPhase("Leyendo archivo…");
        setLoading(true);
        parsed = await readContactFile(source);
      } else {
        const people = await chooseContacts(source);
        if (!people) return;
        const contacts = people.map(mapPickedContact).filter((item): item is VCardImportContact => item !== null);
        if (!contacts.length) {
          setFeedbackTone("error");
          setFeedbackMessage("El nombre es obligatorio.");
          return;
        }
        parsed = { contacts, invalidCount: people.length - contacts.length };
        setLoading(true);
      }
      setPhase("Identificando posibles duplicados…");
      const existingContacts = await readAllActiveContacts();
      const nextChanges = buildVCardPreviewChanges(parsed.contacts, existingContacts);
      setChanges(nextChanges);
      setContactsById(new Map(parsed.contacts.map((contact) => [contact.id, contact])));
      setInvalidCount(parsed.invalidCount);
      setOpen(true);
    } catch (error) {
      setFeedbackMessage(source instanceof File
        ? (error instanceof Error ? error.message : "No pudimos leer el archivo.")
        : "No pudimos leer los contactos.");
      setFeedbackTone("error");
    } finally {
      locked.current = false;
      onBusy?.(false);
      setLoading(false);
    }
  }

  async function applySelection(selectedChanges: SyncPreviewChange[]) {
    const selectedContacts = selectVCardContacts(
      [...contactsById.values()],
      selectedChanges.map((change) => change.id)
    );
    if (!selectedContacts.length || locked.current) return;
    locked.current = true;
    onBusy?.(true);
    setProgress({ done: 0, total: selectedContacts.length });

    setApplying(true);
    setFeedbackMessage("");
    try {
      const result = await importSelectedVCardContacts(selectedContacts, saveContactFromEditor,
        done => setProgress({ done, total: selectedContacts.length }));
      const detail = [
        `Contactos importados: ${result.importedCount}.`,
        result.failedCount && `Sin confirmación: ${result.failedCount}. Revisa tus contactos antes de volver a importar.`,
        invalidCount && `Registros inválidos omitidos: ${invalidCount}.`,
        changes.length > selectedContacts.length && `No seleccionados: ${changes.length - selectedContacts.length}.`
      ].filter(Boolean).join(" ");
      const partial = Boolean(result.failedCount || invalidCount);
      onResult?.({ title: !result.importedCount ? "Importación no confirmada" : partial ? "Importación parcial" : "Importación completada", detail, attention: partial });
      setFeedbackMessage(detail);
      setFeedbackTone(result.failedCount ? "error" : "info");
      setOpen(false);
      setChanges([]);
      setContactsById(new Map());
    } finally {
      locked.current = false;
      onBusy?.(false);
      setApplying(false);
    }
  }

  if (loading) return <ProgressBar compact indeterminate label={phase} />;
  const feedback = feedbackMessage ? (
    <p className={feedbackTone === "error" ? "form-error" : "meta"} role={feedbackTone === "error" ? "alert" : "status"}>
      {feedbackMessage}
    </p>
  ) : null;

  const formats = <p className="meta">Formatos compatibles: vCard (.vcf) y CSV (.csv).</p>;
  const fromPicker = changes.length > 0 && contactsById.get(changes[0].id)?.format === "picker";
  return (
    <>
      {presentation === "dialog" ? <div className="contact-import-file">
        {!picker && <input accept={contactFileAccept} aria-label="Seleccionar archivo vCard o CSV" hidden onChange={(event) => void handleFileSelection(event)} ref={inputRef} type="file" />}
        <div className="contact-import-instructions">
          {picker ? <p className="meta">Elige uno o más contactos de tu agenda. Podrás revisarlos antes de importarlos a Coffeecito.</p>
            : <>{formats}{sourceHelp}</>}
          {feedback}
        </div>
        <footer className="modal-actions contact-import-file-actions">
          <Button data-import-trigger={picker ? "picker" : "file"} disabled={loading || applying}
            onClick={() => picker ? void preparePreview(picker) : inputRef.current?.click()} tone="primary">
            {picker ? "Abrir contactos" : "Subir archivo"}
          </Button>
        </footer>
      </div> : <div className="account-source-row">
        <div className="account-source-main">
          <span className="connected-service-logo active">
            <Icon name="file" />
          </span>
          <div>
            <div className="vcard-source-title"><strong>{sourceLabel}</strong>{sourceHelp ? <> {sourceHelp}</> : null}</div>
            <span>{description}</span>
            {formats}
          </div>
        </div>
        <div className="account-source-actions">
          <input
            accept={contactFileAccept}
            aria-label="Seleccionar archivo vCard o CSV"
            className="sr-only"
            onChange={(event) => void handleFileSelection(event)}
            ref={inputRef}
            type="file"
          />
          <Button
            aria-label={loading ? "Leyendo archivo" : actionLabel}
            disabled={loading || applying}
            icon="plus"
            onClick={() => inputRef.current?.click()}
            square={compactAction}
            tone="secondary"
          >
            {compactAction ? null : loading ? "Leyendo..." : actionLabel}
          </Button>
        </div>
      </div>}

      {presentation !== "dialog" ? feedback : null}

      <SyncPreviewDialog
        applyLabel="Importar selección"
        applying={applying}
        applyingLabel="Importando…"
        progress={applying ? { label: "Importando contactos", value: progress.done, max: progress.total, detail: `${progress.done} de ${progress.total}` } : undefined}
        changes={changes}
        description={`Selecciona los contactos que quieres agregar a Coffeecito.${invalidCount ? ` ${invalidCount} ${invalidCount === 1 ? "registro inválido fue omitido" : "registros inválidos fueron omitidos"}.` : ""}`}
        onApply={(selectedChanges) => void applySelection(selectedChanges)}
        onClose={() => setOpen(false)}
        open={open}
        tabs={tabs}
        title={fromPicker ? "Importar contactos" : "Importar contactos desde archivo"}
      />
    </>
  );
}
