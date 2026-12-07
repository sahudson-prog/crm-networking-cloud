"use client";
import {ArrowUp,ArrowDown,ChevronDown,Search} from "lucide-react";
export const meetingTabs=["Pendientes","Vinculadas","Omitidas"] as const;
type Tab=typeof meetingTabs[number];
export function MeetingManagerControls(p:{sources:{id:string;name:string}[];source:string;selectSource:(v:string)=>void;
 tab:Tab;selectTab:(v:Tab)=>void;count:(v:Tab)=>number|null;query:string;search:(v:string)=>void;recent:boolean;sort:()=>void}){
 return <div className="mm-controls">
 <label className="mm-source"><span>Calendario</span><select value={p.source} onChange={e=>p.selectSource(e.target.value)}>
 <option value="">Todos los calendarios</option>{p.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown size={14}/></label>
 <div className="mm-states" role="group" aria-label="Estado">{meetingTabs.map(t=><button key={t} type="button" aria-pressed={t===p.tab} onClick={()=>p.selectTab(t)}>{t} {p.count(t)!==null&&<span>{p.count(t)}</span>}</button>)}</div>
 <label className="mm-search"><Search size={16}/><input type="search" aria-label="Buscar por cita o invitado" placeholder="Buscar cita o invitado" value={p.query} onChange={e=>p.search(e.target.value)}/></label>
 <button className="mm-sort button secondary" type="button" title={p.recent?"Orden inverso":"Próximas primero"} aria-label={p.recent?"Orden inverso. Mostrar próximas primero":"Próximas primero. Invertir orden"} aria-pressed={p.recent} onClick={p.sort}>{p.recent?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</button></div>;
}
