"use client";

import { useEffect, useId, useRef, useState } from "react";
import { manualRequest } from "../lib/sharedCalendarClient";
import { connectedCalendars, lifecycleEnabled, listSources, type Feed } from "../lib/calendarSourceLifecycle";
import { notifyNetworkingDataChanged } from "../lib/networkingDataRevision";
import { calendarLinkFormat, calendarProviders, type CalendarProvider } from "../lib/calendarLinkFormat";
import { CalendarSteps, guides } from "./CalendarGuides";
import { HistoryImportNotice } from "./HistoryImportNotice";
import { ImportTabs } from "./ImportTabs";
import { ProgressBar } from "./ui/ProgressBar";
import type { ImportReceipt } from "./ImportResult";
import { Button } from "./ui/Button";

export type CalendarRecord = { id: string; provider: CalendarProvider; name?: string; paused: boolean; lastSuccess: string };
export type ConnectionSample = { state: "connecting" | "error"; provider: CalendarProvider }
  | { state: "duplicate"; calendar: CalendarRecord }
  | { state: "connected"; counts: { imported: number; registered: number; review: number } };
export const displayName = (record: CalendarRecord) => record.name || `Calendario de ${record.provider}`;

export function LinkField({ provider, select, onLink, disabled }: { provider: CalendarProvider; select: (p: CalendarProvider) => void; onLink?: (value: string) => void; disabled?: boolean }) {
  const id = useId();
  const [status, setStatus] = useState<ReturnType<typeof calendarLinkFormat>["status"]>("empty");
  const message = status === "public-google" ? "Esta es la dirección pública. Copia la dirección secreta en formato iCal."
    : status === "invalid" ? "Revisa el formato del enlace del calendario."
    : status === "recognized" ? "Formato reconocido. Aún no se ha conectado." : "";
  return <div className="field"><label htmlFor={id}>{provider === "Google" ? "Enlace secreto del calendario (formato iCal)" : "Enlace compartido del calendario"}</label>
    <input id={id} type="password" inputMode="url" autoComplete="off" spellCheck={false} disabled={disabled}
      placeholder={provider === "Google" ? "Pega aquí la dirección secreta en formato iCal" : provider === "Outlook" ? "Pega aquí el enlace ICS" : "Pega aquí el enlace de tu calendario"}
      aria-describedby={`${id}-feedback`} aria-invalid={status === "invalid" || status === "public-google"}
      onChange={event => {
        const result = calendarLinkFormat(event.currentTarget.value);
        if (result.provider) select(result.provider);
        setStatus(result.status);
        onLink?.(result.status === "recognized" ? event.currentTarget.value.trim() : "");
      }} />
    <span id={`${id}-feedback`} className="meta" role="status">{message}</span>
  </div>;
}



export function SharedCalendarPreview({ sample, manual = false, onBusy, onManage, onResult }: { onResult: (r: ImportReceipt) => void; sample?: ConnectionSample; manual?: boolean; onBusy?: (value:boolean)=>void; onManage?:()=>void }) {
  const id = useId();
  const [provider, select] = useState<CalendarProvider>(sample && "provider" in sample ? sample.provider : "Google");
  const [fieldVersion, reset] = useState(0);
  const [access,setAccess]=useState<"checking"|"ready"|"denied">("checking");
  const [attempt,recheck]=useState(0);
  const link=useRef(""),active=useRef(false);
  const [valid,setValid]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [source,setSource]=useState("");
  const [occupied,setOccupied]=useState<Feed[]>([]);
  useEffect(()=>{
    if(!manual)return;
    let mounted=true;
    setAccess("checking");
    (async()=>{
      if((await manualRequest({operation:"availability"}))?.available!==true)throw Error();
      const feeds=lifecycleEnabled?connectedCalendars(await listSources()):[];
      if(mounted){setOccupied(feeds);setAccess("ready");}
    })().catch(()=>{if(mounted)setAccess("denied");});
    return ()=>{mounted=false;};
  },[manual,attempt]);
  function changeLink(value:string){link.current=value;setValid(!!value);setFailed(false);}
  async function sync(){
    if(!manual || access!=="ready" || active.current || (!source && !link.current))return;
    active.current=true;setBusy(true);onBusy?.(true);setFailed(false);
    let id=source;
    try{
      if(!id){
        const connected=await manualRequest({operation:"connect",link:link.current});
        if(typeof connected?.id!=="string" || !connected.id)throw Error();
        id=connected.id;setSource(id);link.current="";setValid(false);
      }
      const r=await manualRequest({operation:"read",source:id});
      if(r?.status!=="read" || !Number.isSafeInteger(r.revision) || r.revision<1 ||
        !(r.name===null || typeof r.name==="string") ||
        ![r.individualEvents,r.identifiedGuests,r.excludedSeries].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error();
      if (r.changes !== undefined && (!Number.isSafeInteger(r.changes) || r.changes < 0)) throw Error();
      onResult({ title: r.changes === 0 ? "Calendario conectado sin cambios" : "Calendario conectado",
        detail: [r.name && `Calendario: ${r.name}.`, r.changes !== undefined && `Citas incorporadas o actualizadas: ${r.changes}.`,
          `Citas individuales leídas: ${r.individualEvents}. Invitados identificados: ${r.identifiedGuests}. Series omitidas: ${r.excludedSeries}.`].filter(Boolean).join(" ") });
      notifyNetworkingDataChanged();
    }catch{
      setFailed(true);
      // Another tab may have occupied the slot, or the connect receipt may have been lost.
      // Never replay a write from this screen after a lost receipt.
      if (id || lifecycleEnabled) {
        let detail = "Revisa el estado del calendario en Cuenta antes de volver a conectarlo.";
        if (lifecycleEnabled) {
          try {
            const feeds = connectedCalendars(await listSources());
            detail = feeds.some(f => !id || f.id === id)
              ? "El calendario figura conectado. Revisa sus citas y la última actualización antes de sincronizar nuevamente."
              : "No figura un calendario conectado. Vuelve a Cuenta para revisar la conexión.";
          } catch { /* No authoritative inventory: keep the result unconfirmed. */ }
        }
        onResult({ title: "Sincronización no confirmada", attention: true, detail });
      }
    }finally{active.current=false;setBusy(false);onBusy?.(false);}
  }
  if (manual && busy) return <ProgressBar compact indeterminate label={source ? "Obteniendo y actualizando citas…" : "Conectando calendario…"} />;
  if(manual && lifecycleEnabled && !source){
    if(access!=="ready")return <div className="contact-import-instructions calendar-import-instructions">
      {access==="checking"?<span role="status">Consultando calendario…</span>:<p role="alert">No pudimos consultar tus calendarios. <Button onClick={()=>recheck(v=>v+1)}>Reintentar</Button></p>}
    </div>;
    if(occupied.length)return <div className="contact-import-file"><div className="contact-import-instructions calendar-import-instructions">
      {occupied.map(c=><div key={c.id}><strong>{c.name||`Calendario de ${c.provider}`}</strong><p className="meta">{c.provider==="Google"?"Google Calendar":c.provider} · {c.paused?"En pausa":"Conectado"}</p></div>)}
      <p>Ya tienes un calendario conectado. Si quieres utilizar otro, primero debes quitar el actual.</p></div>
      <footer className="modal-actions contact-import-file-actions"><Button tone="primary" onClick={onManage}>Administrar calendario</Button></footer></div>;
  }

  if (sample?.state === "connected") {
    const { imported, registered, review } = sample.counts;
    return <div className="contact-import-instructions calendar-import-instructions">
      <strong>¡Tu calendario está conectado!</strong>
      <p>A partir de ahora, Coffeecito incorporará tus citas y las mantendrá actualizadas automáticamente.</p>
      <ul>{[[imported, "incorporadas"], [registered, "ya registradas"], [review, "por revisar"]].map(([n,label]) => Number(n) > 0 && <li key={label}>{n} citas {label}</li>)}</ul>
      <p>Coffeecito revisará tu calendario periódicamente. También podrás actualizarlo desde el botón de sincronización.</p>
      <p>Las citas con contactos identificados aparecerán en sus historiales. Las demás estarán en «Citas por revisar» para que indiques con quién te reuniste.</p>
      <p>Podrás pausar o desvincular el calendario desde Cuenta.</p>
    </div>;
  }
  if (sample?.state === "duplicate") return <div><p>Este calendario ya está conectado a Coffeecito.</p><strong>{displayName(sample.calendar)}</strong><p className="meta">{sample.calendar.provider}</p></div>;
  return <div className="contact-import-file">
    <div className="contact-import-instructions calendar-import-instructions">
      <p>{manual ? "Importa las citas y los invitados de tu calendario. Las series se omiten. Las citas vinculadas aparecen en el historial del contacto. Tu calendario es de solo lectura." : "Coffeecito leerá las citas de tu calendario y las incorporará automáticamente al historial de tus contactos. Si una cita vinculada cambia, se actualizará automáticamente. Tu calendario es de solo lectura: nunca lo modificamos."}</p>
      <HistoryImportNotice kind="shared" />
      <strong>¿Dónde está tu calendario?</strong>
      <div className="calendar-provider-tabs contact-import-help calendar-import-help"><ImportTabs id={id} label="¿Dónde está tu calendario?" items={calendarProviders} value={provider} commonPanel
        disabled={busy} onChange={p => { if (p !== provider) { select(p); changeLink(""); reset(v => v + 1); } }} /></div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${provider}`} className="calendar-provider-body">
        <details className="contact-import-help calendar-import-help">
          <summary>Ver pasos para {guides[provider].name}</summary><CalendarSteps provider={provider} method="shared" />
        </details>
        <p className="calendar-tip">Te recomendamos crear un calendario exclusivo para networking en vez de compartir el tuyo principal. Así solo compartes lo que quieres y Coffeecito se centra en tus citas de networking.</p>
        <LinkField key={fieldVersion} provider={provider} select={select} onLink={manual ? changeLink : undefined} disabled={manual && (access!=="ready" || busy)} />
        <p className="meta">{guides[provider].privacy}</p>
        {manual && access==="denied" && <p role="alert">No se pudo habilitar la conexión para esta sesión. <Button onClick={()=>recheck(v=>v+1)}>Reintentar</Button></p>}
        {manual && failed && <p role="alert">No pudimos confirmar la conexión. Puedes volver a intentarlo con el mismo enlace.</p>}
        {sample?.state === "error" && <p role="alert" className="form-error">{guides[provider].error}</p>}
      </div>
    </div>
    <footer className="modal-actions contact-import-file-actions">{manual
      ? <Button tone="primary" onClick={sync} disabled={!valid || busy || access!=="ready"}>{busy?"Conectando…":"Conectar calendario"}</Button>
      : <><small>Vista previa · Sin conexión</small><Button disabled tone="primary">{sample?.state === "connecting" ? "Conectando..." : "Conectar calendario"}</Button></>}</footer>
  </div>;
}
