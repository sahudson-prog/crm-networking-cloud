"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { prodOrigin } from "../lib/sharedCalendarEnvironment";
import { lifecycleAvailable, lifecycleEnabled } from "../lib/calendarSourceLifecycle";
import { Button } from "./ui/Button";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { ImportTabs } from "./ImportTabs";
import { IcsImportPanel } from "./IcsImportPanel";
import { ImportResult, type ImportReceipt } from "./ImportResult";
import { MeetingManagerEntry } from "./MeetingManager";
import { FileCalendarHelp } from "./CalendarGuides";
import { CalendarManagementPreview } from "./CalendarManagementPreview";
import { CalendarSources } from "./CalendarSources";
import { SharedCalendarPreview, type CalendarRecord, type ConnectionSample } from "./SharedCalendarPreview";

export function CalendarImportButton({ fileEnabled, calendars = [], sample, secondary }: { fileEnabled: boolean; calendars?: readonly CalendarRecord[]; sample?: ConnectionSample; secondary?: (connect?: () => void) => ReactNode }) {
  const [preview, setPreview] = useState(false);
  const [view, setView] = useState<"import" | "manage" | "sources" | "shared" | null>(null);
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL === prodOrigin) {
      let active=true;
      if(lifecycleEnabled) void lifecycleAvailable().then(ok=>{if(active)setPreview(ok);},()=>{if(active)setPreview(false);});
      return ()=>{active=false;};
    }
    setPreview(["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
      && process.env.NEXT_PUBLIC_SUPABASE_URL === "https://wwlbxrdnrojqkhdxkzdx.supabase.co");
  }, []);
  return <>
    <Button disabled={!fileEnabled && !preview} aria-haspopup="dialog" onClick={() => setView("import")}><CalendarDays size={16} aria-hidden="true" />Importar y sincronizar citas</Button>
    {secondary?.(preview ? () => setView("shared") : undefined)}
    {preview && calendars.length > 0 && <button type="button" className="vcard-help-link calendar-manage-link" aria-haspopup="dialog" onClick={() => setView("manage")}>{calendars.length} {calendars.length === 1 ? "calendario conectado" : "calendarios conectados"}</button>}
    {(view === "import" || view === "shared") && <CalendarImportDialog fileEnabled={fileEnabled} preview={preview} initialShared={preview && (view === "shared" || !!sample)} sample={preview ? sample : undefined} onManage={() => setView("sources")} onClose={() => setView(null)} />}
    {view === "sources" && <CalendarSources onClose={() => setView(null)} onConnect={() => setView("shared")}/>}
    {preview && view === "manage" && <CalendarManagementPreview calendars={calendars} onAdd={() => setView("shared")} onClose={() => setView(null)} />}
  </>;
}

function CalendarImportDialog({ fileEnabled, preview, initialShared, sample, onClose, onManage }: { fileEnabled: boolean; preview: boolean; initialShared: boolean; sample?: ConnectionSample; onClose: () => void; onManage: () => void }) {
  const id = useId();
  const [method, select] = useState<"file" | "shared">(initialShared ? "shared" : "file");
  const [reading, setReading] = useState(false);
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  if (receipt) return <ImportDialogFrame compact title={method === "file" ? "Importar citas" : "Calendario compartido"} onClose={onClose}>
    <ImportResult receipt={receipt} onDone={onClose} destination={<MeetingManagerEntry onOpen={onClose} resultAction />} />
  </ImportDialogFrame>;
  return <ImportDialogFrame compact title={method === "file" ? "Importa tus citas" : "Conecta tu calendario"} onClose={onClose} busy={reading}>
    {preview && <ImportTabs id={id} label="Método de importación" items={["file", "shared"] as const}
      labels={{ file: "Desde archivo", shared: "Calendario compartido" }} value={method} onChange={select} disabled={reading} />}
    <div className="contact-import-content">
      {method === "file" && <div className="contact-import-file-panel" role={preview ? "tabpanel" : undefined}
        id={`${id}-file-panel`} aria-labelledby={preview ? `${id}-file` : undefined}>
        {fileEnabled ? <IcsImportPanel sourceHelp={<FileCalendarHelp />} onReading={setReading} onResult={setReceipt} />
          : <p className="meta">La importación desde archivo no está habilitada.</p>}
      </div>}
      {preview && method === "shared" && <section className="contact-import-file-panel" role="tabpanel" id={`${id}-shared-panel`} aria-labelledby={`${id}-shared`}>
        <SharedCalendarPreview sample={sample} manual={!sample && process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED === "1"} onBusy={setReading} onResult={setReceipt} onManage={onManage} />
      </section>}
    </div>
  </ImportDialogFrame>;
}
