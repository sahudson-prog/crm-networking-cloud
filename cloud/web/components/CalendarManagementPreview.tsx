"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { Button } from "./ui/Button";
import { displayName, LinkField, type CalendarRecord } from "./SharedCalendarPreview";
import type { CalendarProvider } from "../lib/calendarLinkFormat";

export function CalendarManagementPreview({ calendars, onClose, onAdd }: {
  calendars: readonly CalendarRecord[]; onClose: () => void; onAdd: () => void;
}) {
  const [action, setAction] = useState<{ record: CalendarRecord; kind: "replace" | "unlink" | "pause" } | null>(null);
  const [provider, select] = useState<CalendarProvider>("Google");
  const [remove, setRemove] = useState(false);
  const title = !action ? "Calendarios conectados" : action.kind === "replace" ? "Cambiar enlace" : action.kind === "unlink" ? "Desvincular calendario"
    : action.record.paused ? "Reanudar sincronización" : "Pausar sincronización";
  return <ImportDialogFrame compact title={title} onClose={onClose}>
    <div className="contact-import-instructions calendar-import-instructions">
      {!action ? calendars.map(record => <div key={record.id} className="calendar-list-row">
        <div><strong>{displayName(record)}</strong><p className="meta">{record.provider} · {record.paused ? "Sincronización pausada" : "Conectado"}</p>
          <small>Última actualización: {record.lastSuccess}</small></div>
        <details><summary aria-label={`Opciones de ${displayName(record)}`}><MoreHorizontal size={18} aria-hidden="true" /></summary>
          <div className="calendar-menu">{(["replace", "pause", "unlink"] as const).map(kind =>
            <Button key={kind} onClick={() => {select(record.provider); setRemove(false); setAction({ record, kind });}}>
              {kind === "replace" ? "Cambiar enlace" : kind === "unlink" ? "Desvincular calendario" : record.paused ? "Reanudar sincronización" : "Pausar sincronización"}
            </Button>)}</div></details>
      </div>) : <>
        <strong>{displayName(action.record)}</strong>
        {action.kind === "replace" ? <><p>Introduce el nuevo enlace. El anterior no se muestra.</p><LinkField provider={provider} select={select} /></>
          : action.kind === "pause" ? <p>{action.record.paused ? "Volverás a recibir cambios de este calendario." : "Dejarás de recibir cambios. Las citas registradas se conservarán."}</p>
          : <fieldset><legend>¿Qué quieres hacer con las citas registradas?</legend>
              <label><input type="radio" name="calendar-removal" checked={!remove} onChange={() => setRemove(false)} /> Conservar todas las citas</label>
              <label><input type="radio" name="calendar-removal" checked={remove} onChange={() => setRemove(true)} /> Eliminar solo las citas que procedan exclusivamente de este calendario</label>
              {remove && <p role="status">Esto cambiaría tu historial y tus indicadores de networking. No se eliminarían contactos, citas manuales ni citas vinculadas a otra fuente.</p>}
            </fieldset>}
      </>}
    </div>
    <footer className="modal-actions contact-import-file-actions">{action
      ? <><Button onClick={() => setAction(null)}>Volver</Button><Button disabled tone="primary">{title}</Button></>
      : <Button onClick={onAdd}>Conectar otro calendario</Button>}</footer>
  </ImportDialogFrame>;
}
