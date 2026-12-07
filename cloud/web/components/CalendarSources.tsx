"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {CalendarDays,FileText,Link2,MoreHorizontal,Pause,Play,Plus,Trash2,Unlink} from "lucide-react";
import {ImportDialogFrame} from "./ImportDialogFrame";
import {ImportTabs} from "./ImportTabs";
import {Button} from "./ui/Button";
import {manualRequest} from "../lib/sharedCalendarClient";
import {connectedCalendars,listSources,sourceDate,type Feed,type ImportedFile,type Inventory} from "../lib/calendarSourceLifecycle";
import {notifyNetworkingDataChanged} from "../lib/networkingDataRevision";
type Action="pause"|"resume"|"replace"|"unlink"|"remove"|"remove_file";
const labels:Record<Action,string>={pause:"Pausar sincronización",resume:"Reanudar sincronización",replace:"Cambiar enlace",unlink:"Desvincular calendario",remove:"Quitar calendario",remove_file:"Eliminar importación"};
const tabs=["Calendarios","Archivos"] as const;
export function CalendarSecondaryAction({children,onClick}:{children:ReactNode;onClick:()=>void}){
 return <button className="vcard-help-link calendar-secondary-action" type="button" aria-haspopup="dialog" onClick={onClick}>{children}</button>;
}
export function CalendarSourcesEntry({onConnect}:{onConnect?:()=>void}){
 const [open,setOpen]=useState(false);
 return <><CalendarSecondaryAction onClick={()=>setOpen(true)}>Calendarios y archivos</CalendarSecondaryAction>
 {open && <CalendarSources onClose={()=>setOpen(false)} onConnect={onConnect && (()=>{setOpen(false);onConnect();})}/>}</>;
}

function SourceMenu({name,actions,onChoose}:{name:string;actions:Action[];onChoose:(a:Action)=>void}){
 const [container,setContainer]=useState<HTMLDialogElement|null>(null);
 const icons={pause:Pause,resume:Play,replace:Link2,unlink:Unlink,remove:Unlink,remove_file:Trash2};
 return <Menu.Root modal={false}><Menu.Trigger asChild><button ref={node=>{if(node)setContainer(node.closest("dialog"));}} type="button" className="button secondary square" aria-label={"Opciones de "+name}><MoreHorizontal size={18}/></button></Menu.Trigger>
 <Menu.Portal container={container}><Menu.Content className="shell-menu calendar-source-menu" align="end" sideOffset={4} collisionPadding={8}>
 {actions.map(action=>{const Icon=icons[action];return <Menu.Item key={action} data-danger={action==="remove"||action==="remove_file"?true:undefined} onSelect={()=>onChoose(action)}><Icon aria-hidden="true"/>{labels[action]}</Menu.Item>;})}
 </Menu.Content></Menu.Portal></Menu.Root>;
}

export function CalendarSources({onClose,onConnect}:{onClose:()=>void;onConnect?:()=>void}){
 const id=useId(),[tab,setTab]=useState<typeof tabs[number]>("Calendarios"),[data,setData]=useState<Inventory|null>(null);
 const [selected,setSelected]=useState<{record:Feed|ImportedFile;action:Action}|null>(null),[link,setLink]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),lock=useRef(false),sequence=useRef(0);
 async function load(){
   const gen=++sequence.current;
   try{const next=await listSources();if(gen===sequence.current){setData(next);setError("");}}
   catch{if(gen===sequence.current)setError("No pudimos leer las fuentes.");}
 }
 useEffect(()=>{void load();window.addEventListener("calendar-sources-changed",load);return ()=>{sequence.current++;window.removeEventListener("calendar-sources-changed",load);};},[]);
 const [scope,setScope]=useState<{exclusive:number;shared:number;token:string}|null>(null);
 const [removeEvents,setRemoveEvents]=useState(false);
 const destructive=(selected?.action==="remove" && removeEvents)||selected?.action==="remove_file";
 const alreadyUnlinked=selected?.action==="remove" && "disconnected" in selected.record && selected.record.disconnected && !removeEvents;
 useEffect(()=>{let active=true;setScope(null);if(selected&&destructive){
   manualRequest({operation:"removal_scope",source:selected.record.id}).then(r=>{
    if(!Number.isSafeInteger(r.exclusive)||!Number.isSafeInteger(r.shared)||r.exclusive<0||r.shared<0||typeof r.token!=="string"||!/^[0-9a-f]{32}$/.test(r.token))throw Error();
    if(active)setScope(r);}).catch(()=>{if(active)setError("No pudimos confirmar el alcance. Cancela y vuelve a abrir la acción.");});}
   return ()=>{active=false;};},[selected,destructive]);
 function choose(record:Feed|ImportedFile,action:Action){setScope(null);setRemoveEvents(false);setSelected({record,action});setError("");setLink("");}
 async function confirm(){
  if(!selected||alreadyUnlinked||lock.current||(destructive&&!scope))return;lock.current=true;setBusy(true);setError("");
  const {record}=selected;
  const action=selected.action==="remove"&&!removeEvents?"unlink":selected.action;
  try{
   await manualRequest({operation:"source_edit",action,source:record.id,...(destructive?{token:scope?.token}:{}),...("generation" in record?{revision:record.revision,generation:record.generation}:{}),...(action==="replace"?{link:link.trim()}:{})});
   setLink("");setSelected(null);notifyNetworkingDataChanged();window.dispatchEvent(new Event("calendar-sources-changed"));
  }catch{setSelected(null);setLink("");await load();setError("No pudimos confirmar el cambio. Revisa el estado antes de volver a intentarlo.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <ImportDialogFrame compact busy={busy} title={selected?labels[selected.action]:"Calendarios y archivos"} onClose={onClose}>
 {!selected && <ImportTabs commonPanel id={id} label="Fuentes de citas" items={tabs} value={tab} onChange={setTab}/>}
 <div className="contact-import-instructions calendar-import-instructions calendar-source-body" id={id+"-panel"} role={selected?undefined:"tabpanel"} aria-labelledby={selected?undefined:id+"-"+tab}>
 {selected?<>{selected.action==="remove"?<>
 <p>Coffeecito dejará de sincronizar el calendario <strong>{selected.record.name||"sin nombre"}</strong>.</p>
 <label className="calendar-removal-choice"><input type="checkbox" checked={removeEvents} disabled={busy} onChange={e=>{setScope(null);setError("");setRemoveEvents(e.target.checked);}}/>Eliminar también las citas importadas desde este calendario</label>
 <p>{removeEvents?"Se retirarán las citas exclusivas de este calendario. Tus notas, contactos y citas respaldadas por otras fuentes se conservarán.":"Las citas que ya tienes en Coffeecito se conservarán."}</p>
 <p className="meta">Tu calendario original no se modificará. Puedes volver a conectarlo cuando quieras.</p>
 {alreadyUnlinked && <p className="meta">Este calendario ya está desvinculado.</p>}
 </>:<strong>{selected.record.name||"Calendario"}</strong>}
 {selected.action==="replace"?<label className="field"><span>Nuevo enlace del calendario</span><input autoFocus autoComplete="off" type="password" spellCheck={false} value={link} onChange={e=>setLink(e.target.value)}/></label>:
 selected.action==="remove"?null:<p>{selected.action==="pause"?"Las citas se conservarán. No se leerá el calendario mientras esté pausado.":selected.action==="resume"?"El calendario volverá a incluirse en las actualizaciones.":selected.action==="unlink"?"Dejarás de recibir cambios. Todas las citas registradas se conservarán.":
 "Se retirarán solo las citas exclusivas de esta fuente. Se conservarán las citas con otras procedencias, las notas y los aportes independientes. No se eliminarán contactos."}</p>}
 {destructive && scope && <p>{scope.exclusive} citas sin otra fuente · {scope.shared} respaldadas por otras fuentes</p>}
 </>:!data?(!error && <span role="status">Leyendo fuentes…</span>):<>
 {tab==="Calendarios"?data.calendars.length?data.calendars.map(c=><div className="calendar-list-row" key={c.id}>
 <CalendarDays aria-hidden="true"/><div><strong>{c.name||c.provider}</strong><p className="meta">{c.provider.toLowerCase()==="google"?"Google Calendar":c.provider} · {c.count} {c.count===1?"cita":"citas"}</p>
 <p className="meta">{c.lastSuccess?"Última actualización exitosa: "+sourceDate(c.lastSuccess):"Sin actualización confirmada"}</p>
 {(c.disconnected||c.paused) && <p className="meta">{c.disconnected?"Desvinculado":"En pausa"}</p>}
 {c.failed && <p className="calendar-source-failure">No se pudo actualizar</p>}</div>
 <SourceMenu name={c.name||c.provider} actions={c.disconnected?["remove"]:["replace",c.paused?"resume":"pause","remove"]} onChoose={a=>choose(c,a)}/>
 </div>):<p>No hay calendarios conectados.</p>:data.files.length?data.files.map(f=><div className="calendar-list-row" key={f.id}>
 <FileText aria-hidden="true"/><div><strong>{f.name}</strong><p className="meta">Importado: {sourceDate(f.date)} · {f.count} {f.count===1?"cita":"citas"}</p></div>
 <SourceMenu name={f.name} actions={["remove_file"]} onChoose={a=>choose(f,a)}/></div>):
 <div className="calendar-source-empty"><strong>No hay archivos importados</strong><p className="meta">Aquí verás los archivos de calendario que hayas importado</p></div>}</>}
 {error && <p role="alert" className="form-error">{error} <button className="vcard-help-link" onClick={load}>Actualizar</button></p>}</div>
 {!selected && tab==="Calendarios" && onConnect && data && !error && !connectedCalendars(data).length && <footer className="modal-actions"><Button onClick={onConnect}><Plus size={16} aria-hidden="true"/>Conectar calendario</Button></footer>}
 {selected && <footer className="modal-actions"><Button disabled={busy} onClick={()=>{setSelected(null);setLink("");}}>Cancelar</Button>
 <Button tone="primary" disabled={busy||alreadyUnlinked||(destructive&&!scope)||(selected.action==="replace"&&!link.trim())} onClick={confirm}>{selected.action==="remove"&&removeEvents?"Quitar calendario y sus citas":labels[selected.action]}</Button></footer>}
 </ImportDialogFrame>;
}
