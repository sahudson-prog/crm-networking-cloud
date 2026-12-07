"use client";

import { useRef, useState, type ReactNode, type ChangeEvent } from "react";

import {lifecycleAvailable} from "../lib/calendarSourceLifecycle";
import { MAX_ICS_FILE_BYTES, parseIcsCalendar } from "../lib/icsImport";
import { applyIcsImportSelection, IcsImportApplyError, MAX_ICS_APPLY_ITEMS, type IcsApplyResult } from "../lib/icsImportApply";
import { buildIcsImportReviewFromPersistedData } from "../lib/icsImportData";
import type { IcsImportReviewSnapshot } from "../lib/icsImportReview";
import { readHistoryWindow } from "../lib/historyPolicy";
import { HistoryImportNotice } from "./HistoryImportNotice";
import { IcsImportPreviewDialog } from "./IcsImportPreviewDialog";
import { Button } from "./ui/Button";
import { ProgressBar } from "./ui/ProgressBar";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { ImportResult, type ImportReceipt } from "./ImportResult";
import { MeetingManagerEntry } from "./MeetingManager";
import { Icon } from "./ui/Icon";

export function IcsImportPanel({ sourceHelp, onReading, onResult }: { sourceHelp?: ReactNode; onResult?: (r: ImportReceipt) => void; onReading?: (value: boolean) => void } = {}) {
  const lock = useRef(false);
  const [stage, setStage] = useState("");
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const finish = onResult ?? setReceipt;
  const fileRef=useRef<{id:string;name:string}|undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const [applying, setApplying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; tone: "error" | "info" }>({
    message: "",
    tone: "info"
  });
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<IcsImportReviewSnapshot | null>(null);
  const [historyMonths, setHistoryMonths] = useState<number | null>(null);

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    await readFile(file);
  }

  async function readFile(file?: File) {
    if (!file || lock.current || open) return;

    setFeedback({ message: "", tone: "info" });
    setPreviewError("");
    if (!file.name.toLowerCase().endsWith(".ics")) {
      setFeedback({ message: "Selecciona un archivo con extensión .ics.", tone: "error" });
      return;
    }
    if (file.size > MAX_ICS_FILE_BYTES) {
      setFeedback({ message: "El archivo iCalendar supera el límite de 5 MB.", tone: "error" });
      return;
    }

    lock.current = true;
    setStage("Leyendo archivo…");
    setLoading(true);
    onReading?.(true);
    try {
      const historyWindow = await readHistoryWindow();
      setHistoryMonths(historyWindow.max_months);
      const minimumStartIso = historyWindow.effective_start;
      const parsed = parseIcsCalendar(await file.text());
      setStage("Identificando posibles coincidencias…");
      const lifecycle=await lifecycleAvailable();
      const nextSnapshot = await buildIcsImportReviewFromPersistedData({ minimumStartIso, parsed });
      fileRef.current=lifecycle?{id:crypto.randomUUID(),name:file.name}:undefined;
      setSnapshot({ ...nextSnapshot, historyWindow });
      if (nextSnapshot.changes.some(c => !c.blocking && c.type !== "unchanged" && c.type !== "skipped")) setOpen(true);
      else finish({ title: "Sin cambios", detail: `Citas leídas: ${nextSnapshot.sourceCounts.total}. Ya registradas sin cambios: ${nextSnapshot.changes.filter(c => c.type === "unchanged").length}. No hay citas para importar.` });
    } catch (error) {
      setFeedback({
        message: reviewErrorMessage(error),
        tone: "error"
      });
    } finally {
      lock.current = false;
      setLoading(false);
      onReading?.(false);
    }
  }

  async function applySelection(changeIds: string[]) {
    if (!snapshot || lock.current) return;
    lock.current = true;
    onReading?.(true);
    setApplying(true);
    setPreviewError("");
    try {
      const result = await applyIcsImportSelection({ snapshot, selectedChangeIds: changeIds,file:fileRef.current });
      const ids = new Set(changeIds);
      if (result.items.length !== ids.size || new Set(result.items.map(i=>i.changeId)).size !== ids.size ||
          result.items.some(i=>!ids.has(i.changeId)) ||
          (["created","updated","unchanged"] as const).some(k=>result.items.filter(i=>i.outcome===k).length !== result[`${k}Count`])) throw Error();
      const outside = snapshot.sourceCounts.total - result.items.length;
      finish({ title: result.createdCount + result.updatedCount ? "Importación completada" : "Sin cambios",
        detail: resultMessage(result) + (outside > 0 ? ` Fuera de la selección: ${outside}.` : "") });
      setOpen(false);
      setSnapshot(null);
    } catch (error) {
      if (error instanceof IcsImportApplyError && ["limit_exceeded","invalid_selection"].includes(error.code)) {
        setPreviewError(error.message);
      } else {
        setOpen(false); setSnapshot(null);
        finish({ title: "Importación no confirmada", attention: true, detail: error instanceof IcsImportApplyError ? error.message : "Revisa tus citas antes de volver a importar el archivo." });
      }
    } finally {
      lock.current = false;
      onReading?.(false);
      setApplying(false);
    }
  }

  if (receipt) return <ImportDialogFrame title="Importar citas" onClose={() => setReceipt(null)}>
    <ImportResult receipt={receipt} onDone={() => setReceipt(null)} destination={<MeetingManagerEntry resultAction onOpen={() => setReceipt(null)} />} />
  </ImportDialogFrame>;
  if (loading) return <ProgressBar compact indeterminate label={stage} />;
  const fileInput = (
    <input
      accept=".ics,text/calendar"
      aria-label="Seleccionar archivo iCalendar"
      className="sr-only"
      tabIndex={-1}
      onChange={(event) => void handleFileSelection(event)}
      ref={inputRef}
      type="file"
    />
  );
  const notice = <>
    <HistoryImportNotice months={historyMonths} kind={sourceHelp ? "file" : "default"} />
    <p className="account-import-limits">
      {sourceHelp ? `Hasta ${MAX_ICS_APPLY_ITEMS} citas por importación. Si necesitas importar más, puedes hacerlo en varios archivos.` : "Hasta 500 citas, 5 MB de datos normalizados y 5.000 participantes por importación."}
    </p>
    {feedback.message ? (
      <p className={feedback.tone === "error" ? "form-error" : "form-success"} role={feedback.tone === "error" ? "alert" : "status"}>
        {feedback.message}
      </p>
    ) : null}
  </>;

  return (
    <>
      {sourceHelp ? <div className="contact-import-file">
        <div className="contact-import-instructions calendar-import-instructions">
          <p>Sube un archivo para traer tus citas pasadas. Es una importación única: no se mantiene sincronizado como el calendario compartido.</p>
          {notice}
          {sourceHelp}
        </div>
        <footer className="modal-actions contact-import-file-actions">{fileInput}
          <Button className="calendar-file-drop" icon="file" disabled={loading || applying}
            onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault();
              if (event.dataTransfer.files.length !== 1) {
                setFeedback({ message: "Elige un solo archivo .ics a la vez.", tone: "error" }); return;
              }
              void readFile(event.dataTransfer.files[0]);
            }} onClick={() => inputRef.current?.click()}>
            {loading ? "Leyendo archivo…" : "Arrastra tu archivo .ics aquí o haz clic para elegirlo"}
          </Button>
        </footer>
      </div> : <>
        <div className="account-source-row">
          <div className="account-source-main">
            <span className="connected-service-logo active"><Icon name="file" /></span>
            <div>
              <strong>iCalendar (.ics)</strong>
              <span>Importación histórica puntual; no crea una sincronización continua.</span>
            </div>
          </div>
          <div className="account-source-actions">
            {fileInput}
            <Button
              aria-label={loading ? "Leyendo archivo iCalendar" : "Importar archivo iCalendar"}
              disabled={loading || applying}
              icon="plus"
              onClick={() => inputRef.current?.click()}
              square
              tone="secondary"
            />
          </div>
        </div>

        {notice}
      </>}

      <IcsImportPreviewDialog
        applying={applying}
        feedbackMessage={previewError}
        onClose={() => {
          if (!applying) setOpen(false);
        }}
        onConfirmSelection={(changeIds) => void applySelection(changeIds)}
        open={open}
        snapshot={snapshot}
      />
    </>
  );
}

function resultMessage(result: IcsApplyResult) {
  return [
    `${result.createdCount} ${result.createdCount === 1 ? "cita creada" : "citas creadas"}`,
    `${result.updatedCount} ${result.updatedCount === 1 ? "actualizada" : "actualizadas"}`,
    `${result.unchangedCount} sin cambios`
  ].join(", ") + ".";
}

function reviewErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const code = "code" in error && typeof error.code === "string" ? error.code : "";
    if (code === "42501") return "No tienes permisos para revisar las citas existentes.";
    if (code === "PGRST301") return "Tu sesión ya no está disponible. Vuelve a ingresar.";
  }
  return "No pudimos revisar el archivo iCalendar. Inténtalo nuevamente.";
}
