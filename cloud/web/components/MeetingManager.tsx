"use client";

import { reviewCoffeeDateAfterLink } from "../lib/coffeeCoach";
import { sharedCalendarBuild } from "../lib/sharedCalendarEnvironment";
import {useEffect,useMemo,useRef,useState} from "react";
import {CalendarSecondaryAction,CalendarSourcesEntry} from "./CalendarSources";
import {lifecycleEnabled} from "../lib/calendarSourceLifecycle";
import {Plus,TriangleAlert} from "lucide-react";
import {manualRequest} from "../lib/sharedCalendarClient";
import {Button} from "./ui/Button";
import {ViewSkeleton} from "./ui/ViewSkeleton";
import {ContactSearchSelect} from "./ui/ContactSearchSelect";
import {ContactEditorDialog} from "./ContactEditorDialog";
import {useBodyScrollLock} from "./useBodyScrollLock";
import {MeetingIdentity,MeetingLinkPopover} from "./MeetingLinkPopover";
import {MeetingLinks} from "./MeetingLinks";
import {MeetingManagerControls} from "./MeetingManagerControls";
import {readAllActiveContacts} from "../lib/cloudData";
import type {ContactRow} from "../lib/readModel";
import {notifyNetworkingDataChanged,subscribeNetworkingDataRevision} from "../lib/networkingDataRevision";
import {loadMeetingLines,saveMeetingLine,meetingEmailOptions,statusOf,type MeetingLine,type EmailOption,type LinkIntent} from "../lib/meetingManager";

import {guestDisplayName,meetingOrder,overlappingEvents} from "../lib/meetingSchedule";
const overlapText="Traslape de citas. Esta cita coincide en horario con otra de tus citas";
const states=["Pendientes","Vinculadas","Omitidas"] as const;
const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const format=(d:Date,o:Intl.DateTimeFormatOptions)=>d.toLocaleString("es-CL",o);
const enabled=process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED==="1" && sharedCalendarBuild();
export function MeetingManagerEntry({onOpen,onConnect,resultAction=false,actionLabel="Gestionar citas"}:{onOpen?:()=>void;onConnect?:()=>void;resultAction?:boolean;actionLabel?:string}){
 const [pending,setPending]=useState<number|null>(null);
 useEffect(()=>{if(!enabled)return;let generation=0;
   const refresh=()=>{const current=++generation;manualRequest({operation:"manager_status"}).then(r=>{
     if(current===generation)setPending(r?.available===true && r.matching===true && Number.isSafeInteger(r.pending) && r.pending>=0 ? r.pending : null);
   },()=>{if(current===generation)setPending(null);});};
   refresh();const unsubscribe=subscribeNetworkingDataRevision(refresh);
   return ()=>{generation++;unsubscribe();};},[]);
 if(pending===null)return null;
 if(resultAction)return <Button tone="primary" onClick={()=>{onOpen?.();window.dispatchEvent(new Event("open-meeting-manager"));}}>{actionLabel}</Button>;
 return <><CalendarSecondaryAction onClick={()=>{onOpen?.();window.dispatchEvent(new Event("open-meeting-manager"));}}>Gestionar citas{(lifecycleEnabled || (!onOpen && pending>0)) ? " ("+pending+")" : ""}</CalendarSecondaryAction>{lifecycleEnabled&&!onOpen && <CalendarSourcesEntry onConnect={onConnect}/>}</>;
}
export function MeetingManagerHost(){
 const [open,setOpen]=useState(false);
 useEffect(()=>{if(!enabled)return;const show=()=>setOpen(true);window.addEventListener("open-meeting-manager",show);
 return ()=>window.removeEventListener("open-meeting-manager",show);},[]);
 return open?<Manager onClose={()=>setOpen(false)}/>:null;
}
function Manager({onClose}:{onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),alive=useRef(true),generation=useRef(0),saving=useRef(false);
 const [rows,setRows]=useState<MeetingLine[]>([]),[people,setPeople]=useState<ContactRow[]>([]);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [tab,setTab]=useState<typeof states[number]>("Pendientes"),[source,setSource]=useState(""),[query,setQuery]=useState(""),[recent,setRecent]=useState(false);
 const [editing,setEditing]=useState(0),[creating,setCreating]=useState<MeetingLine|null>(null);
 const [pendingToggle,setPendingToggle]=useState<{id:number;value:boolean}|null>(null),[undo,setUndo]=useState<{old:MeetingLine;revision:number}|null>(null);
 const [offer,setOffer]=useState<{line:MeetingLine;id:string;options:EmailOption[];anchor:HTMLElement}|null>(null);
 useBodyScrollLock(true);
 async function choose(line:MeetingLine,id:string,created=false){
  if(!ready||saving.current)return;
  const anchor=ref.current?.querySelector<HTMLElement>(`[data-line="${line.import_order}"] .contact-search-select input`);
  saving.current=true;setBusy(true);setError("");
  try{
   if(created){const current=(await loadMeetingLines()).find(r=>r.event_id===line.event_id&&r.guest_key===line.guest_key);
    if(!current)throw Error();if(current.links?.some(x=>x.id===id)){setEditing(0);await load();return;}line=current;}
   const result=await meetingEmailOptions(line,id);
   if(!alive.current)return;
   if(!Array.isArray(result.options))throw Error();
   if(result.options.length){if(!anchor)throw Error();setOffer({line,id,options:result.options,anchor});return;}
   saving.current=false;await save(line,id,"link");
  }catch{if(alive.current){setError("No pudimos confirmar el vínculo. Revisa la cita antes de reintentar.");await load();}}
  finally{saving.current=false;if(alive.current)setBusy(false);}
 }
 async function load(){
   const serial=++generation.current;
   try{
     const [items,contacts]=await Promise.all([loadMeetingLines(),readAllActiveContacts(true)]);
     if(alive.current && serial===generation.current){setRows(items);setPeople(contacts);setReady(true);}
   }catch(e){if(alive.current && serial===generation.current){setReady(false);setError(e instanceof Error && e.message==="disabled"?"El gestor aún no está habilitado.":"No pudimos leer el gestor.");}}
 }
 useEffect(()=>{alive.current=true;const node=ref.current;node?.showModal();void load();
  const unsubscribe=subscribeNetworkingDataRevision(()=>{if(!saving.current)void load();});
  return ()=>{unsubscribe();alive.current=false;generation.current++;node?.close();};},[]);
 useEffect(()=>{if(!undo)return;const timer=setTimeout(()=>setUndo(null),10000);return()=>clearTimeout(timer);},[undo]);
 async function save(l:MeetingLine,c:string|null,intent:LinkIntent,addEmail?:string){
   if(saving.current||!ready)return;
   saving.current=true;if(intent==="toggle"||intent==="undo")setPendingToggle({id:l.import_order,value:!l.omitted});setBusy(true);setError("");setUndo(null);
   try{
     const result=await saveMeetingLine(l,c,intent,addEmail);
     if(!alive.current)return;
     setEditing(0);
     if(result.revision!==l.revision+1){setError("La cita cambió. Revisa su estado antes de volver a guardar.");}
     else {notifyNetworkingDataChanged();if(intent==="link"&&c)void reviewCoffeeDateAfterLink(c);if(intent==="toggle")setUndo({old:l,revision:result.revision});}
     await load();
   }catch{if(alive.current){setPendingToggle(null);setError("No pudimos confirmar el cambio. Revisa el estado actualizado antes de reintentar.");await load();}}
   finally{saving.current=false;if(alive.current){setBusy(false);setPendingToggle(null);}}
 }
 const sources=new Map(rows.flatMap(r=>r.sources.map(s=>[s.id,s.name] as const)));
 const filtered=rows.filter(r=>(!source||r.sources.some(s=>s.id===source))&&fold([r.title,r.guest_name,r.guest_key].join(" ")).includes(fold(query.trim())));
 const overlaps=useMemo(()=>overlappingEvents(rows),[rows]);
 const visible=filtered.filter(r=>statusOf(r)===tab).sort(meetingOrder(Date.now(),recent));
 return <dialog className="mm-dialog modal-card" ref={ref} aria-labelledby="mm-title" aria-describedby="mm-subtitle" onCancel={e=>{e.preventDefault();if(!busy&&!creating)onClose();}}>
 <header className="modal-head"><div><h2 id="mm-title">Gestionar citas</h2><p id="mm-subtitle">Revisa y gestiona los contactos vinculados a tus citas</p></div>
 <Button icon="close" square disabled={busy} aria-label="Cerrar gestor" onClick={onClose}/></header>
<MeetingManagerControls sources={[...sources].map(([id,name])=>({id,name}))} source={source} selectSource={setSource} tab={tab} selectTab={setTab} count={s=>ready?filtered.filter(r=>statusOf(r)===s).length:null} query={query} search={setQuery} recent={recent} sort={()=>setRecent(!recent)}/>
 {error&&<div role="alert" className="form-error">{error} <Button disabled={busy} onClick={()=>{setError("");void load();}}>Releer</Button></div>}
 <div className="mm-list" aria-busy={!ready&&!error || busy}><div className="mm-grid mm-labels" aria-hidden="true"><span>Fecha</span><span>Cita</span><span>Invitado</span><span>Contacto</span><span>Omitir</span></div>
 {!ready&&!error&&<ViewSkeleton kind="list" rows={3} label="Citas sincronizadas" />}
 {ready && visible.map(r=>{const d=r.starts_at?new Date(r.starts_at):null,email=r.guest_key.includes("@")?r.guest_key:"",name=guestDisplayName(r.guest_name);
 return <article className="mm-row mm-grid" key={r.import_order} data-line={r.import_order}><div className="mm-date">{d?<><span>{format(d,{weekday:"short"})}</span><b>{d.getDate()}</b><span>{format(d,{month:"short"})}</span></>:"—"}</div>
 <div className="mm-title"><strong>{r.title||"Sin título"} {overlaps.has(r.event_id)&&<span className="mm-overlap" role="img" tabIndex={0} aria-label={overlapText}><TriangleAlert size={14} aria-hidden="true"/><span role="tooltip">{overlapText}</span></span>}</strong><small>{r.series&&<span className="mm-series">Serie</span>}{d?format(d,{hour:"2-digit",minute:"2-digit"}):""} · {r.sources.map(s=>s.provider+" · "+s.name).join(" / ")}</small></div>
 <div className="mm-guest">{name&&<strong>{name}</strong>}{email?<span>{email}</span>:!name&&"Sin invitado identificado"}</div>
 <div className="mm-contact">{!!r.links?.length&&(editing!==r.import_order||r.links[0].backed)?<MeetingLinks line={r} people={people} busy={busy} change={()=>setEditing(r.import_order)} unlink={()=>void save(r,null,"unlink")}/>
 :r.omitted&&editing!==r.import_order?<small>Sin vincular</small>:<div className="mm-link-actions"><ContactSearchSelect disabled={busy} value="" emptyOption={null} placeholder="Vincular contacto" contacts={people} onChange={id=>{if(id)void choose(r,id);}}/><Button disabled={busy} onClick={()=>setCreating(r)}><Plus size={13}/> Crear contacto</Button></div>}</div>
 <label className="mm-omit">{r.series&&<small>Omitir serie</small>}<button type="button" className="mm-toggle" role="switch" aria-label={r.omitted?"Restaurar asociación":"Omitir asociación"} aria-busy={pendingToggle?.id===r.import_order} aria-checked={pendingToggle?.id===r.import_order ? pendingToggle.value : r.omitted} disabled={busy||r.series} onClick={()=>void save(r,null,"toggle")}><span/></button></label>
 </article>;})}
 {ready&&!visible.length&&<p className="mm-empty">No hay citas {tab.toLowerCase()}{source||query?" con estos filtros":""}.</p>}</div>
 <footer className="mm-footer">{ready&&<span>{visible.length} {visible.length===1?"asociación":"asociaciones"} · {tab}</span>}{undo&&<div className="mm-toast" role="status">Decisión guardada. <button disabled={busy} onClick={()=>{const cur=rows.find(r=>r.import_order===undo.old.import_order);if(cur?.revision===undo.revision && cur.evidence===undo.old.evidence)void save(cur,null,"undo");else{setUndo(null);setError("La asociación cambió.");}}}>Deshacer</button></div>}</footer>
 {offer&&<MeetingEmailOffer anchor={offer.anchor} person={people.find(p=>p.id===offer.id)} options={offer.options} onClose={()=>setOffer(null)} onPick={email=>{setOffer(null);void save(offer.line,offer.id,"link",email);}}/>}
 {creating&&<ContactEditorDialog open initialValues={{displayName:guestDisplayName(creating.guest_name),emails:creating.guest_key.includes("@")?[creating.guest_key]:[]}} onClose={()=>setCreating(null)} onSaved={id=>void choose(creating,id,true)}/>}
 </dialog>;
}
function MeetingEmailOffer({options,person,anchor,onPick,onClose}:{options:EmailOption[];person?:ContactRow;anchor:HTMLElement;onPick:(email?:string)=>void;onClose:()=>void}){
 const [selected,setSelected]=useState<string|null>(null);
 return <MeetingLinkPopover title="Agregar correo al contacto" anchor={anchor} close={onClose}>
 <div className="mm-person-row"><MeetingIdentity name={person?.display_name||"Contacto"} company={person?.company}/></div>
 <p>Esta cita incluye un correo que aún no está en la ficha de este contacto</p>
 <fieldset className="mm-options" aria-label="Opciones de vínculo">{[...options,{email:"",kind:"guest",shared:false}].map(o=><label key={o.email}>
 <input type="radio" name="mm-address" checked={selected===o.email} onChange={()=>setSelected(o.email)}/>
 <span>{o.email||"Vincular sin agregar correo"}{o.kind==="description"&&<small>Correo en la descripción</small>}{o.shared&&<small>Compartido con otra ficha</small>}</span></label>)}</fieldset>
 <small>Se conservarán los correos que ya tienes registrados</small>
 <footer><Button tone="ghost" onClick={onClose}>Cancelar</Button><Button tone="primary" disabled={selected===null} onClick={()=>{if(selected!==null)onPick(selected||undefined);}}>{selected?"Vincular y agregar correo":"Vincular contacto"}</Button></footer></MeetingLinkPopover>;
}
