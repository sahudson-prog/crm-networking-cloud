"use client";
import {useState,useEffect,useRef} from "react";
import {listSources,syncSources,localTime,type Inventory} from "../lib/calendarSourceLifecycle";
import {supabase} from "../lib/supabaseClient";
import {ProgressBar} from "./ui/ProgressBar";
import {Button} from "./ui/Button";
import {MeetingManagerEntry} from "./MeetingManager";
export function CalendarSyncSection({onOpen}:{onOpen:()=>void}){
 const [data,setData]=useState<Inventory|null>(null),[error,setError]=useState(false),[result,setResult]=useState(""),[busy,setBusy]=useState(false),lock=useRef(false);
 useEffect(()=>{let n=0;const refresh=()=>{const i=++n;listSources().then(d=>{if(i===n){setData(d);setError(false);}},()=>{if(i===n)setError(true);});};
 refresh();window.addEventListener("calendar-sources-changed",refresh);return()=>{n++;window.removeEventListener("calendar-sources-changed",refresh);};},[]);
 async function sync(){
  if(lock.current)return;lock.current=true;setBusy(true);setError(false);setResult("");
  try{
   const user=(await supabase?.auth.getSession())?.data.session?.user.id;if(!user)throw Error();
   const r=await syncSources(user,"manual");
   setResult([r.failed ? (r.done ? "Actualización parcial." : "Actualización no confirmada.") :
     r.skipped ? "Lectura pendiente." : !r.done ? "Sin calendarios activos." : r.changes ? "Actualización completada." : "Sin cambios.",
     r.done > 0 && `Citas incorporadas o actualizadas: ${r.changes}.`,
     r.failed > 0 && `Sin confirmación: ${r.failed}.`, r.skipped > 0 && `Con otra lectura en curso: ${r.skipped}.`].filter(Boolean).join(" "));
  }catch{setError(true);}finally{lock.current=false;setBusy(false);}
 }
 useEffect(()=>{const run=()=>{void sync();};window.addEventListener("calendar-sync-manual",run);return ()=>window.removeEventListener("calendar-sync-manual",run);},[]);
 const active=data?.calendars.filter(c=>!c.disconnected&&!c.paused),times=active?.flatMap(c=>c.lastSuccess?[c.lastSuccess]:[]).sort();
 return <section aria-label="Citas"><strong>Citas</strong>{busy && <ProgressBar compact indeterminate label="Obteniendo y actualizando citas…" />}<p className="meta" role="status">{busy?null:error?"No pudimos leer el estado de actualización.":result||
 (active?.some(c=>c.failed)?"Hay calendarios sin actualizar.":active?.length===0?"Sin calendarios activos.":!active?"Consultando estado…":"Disponible para actualizar.")}</p>
 {times?.length ? <p className="meta">Última actualización: {localTime(times[times.length-1])}</p>:null}
 {data && !result && active?.some(c=>c.changes!=null) && <small>{new Set(active.flatMap(c=>c.changedEvents??[])).size} citas incorporadas o actualizadas en las últimas lecturas.</small>}
 <MeetingManagerEntry onOpen={onOpen}/><Button disabled={busy||(!error&&!active?.length)} onClick={sync}>{error?"Reintentar":"Actualizar citas"}</Button></section>;
}
