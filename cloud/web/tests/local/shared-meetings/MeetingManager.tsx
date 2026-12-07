"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownUp, ChevronDown, Ellipsis, Plus, Search } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { ContactSearchSelect } from "../../../components/ui/ContactSearchSelect";
import { ContactEditorDialog } from "../../../components/ContactEditorDialog";
import { ContactProfile } from "../../../components/ContactProfile";
import { useBodyScrollLock } from "../../../components/useBodyScrollLock";
import {MeetingManagerControls} from "../../../components/MeetingManagerControls";
import { contacts, exampleLines, sources, tabOf, type Line } from "./fixtures";
import type { ContactRow } from "../../../lib/readModel";

const states = ["Pendientes", "Vinculadas", "Omitidas"] as const;
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const initials = (name: string) => name.trim().split(/\s+/).slice(0,2).map(p=>p[0]).join("");
const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleString("es-CL", options);
type Undo = { previous: Line; message: string };
type Props = { savedContact: (id: string) => ContactRow };

export function MeetingManager({ savedContact }: Props) {
  const [open,setOpen] = useState(!location.search.includes('entry=account'));
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows,setRows] = useState(exampleLines);
  const [people,setPeople] = useState(contacts);
  const [tab,setTab] = useState<typeof states[number]>("Pendientes");
  const [source,setSource] = useState("");
  const [query,setQuery] = useState("");
  const [recent,setRecent] = useState(false);
  const [editing,setEditing] = useState("");
  const [creating,setCreating] = useState<Line | null>(null);
  const [profile,setProfile] = useState<ContactRow | null>(null);
  const [undo,setUndo] = useState<Undo | null>(null);
  useBodyScrollLock(open);
  useEffect(() => {
    const show = () => { setSource(""); setQuery(""); setTab("Pendientes"); setOpen(true); };
    window.addEventListener("open-meeting-manager", show);
    return () => window.removeEventListener("open-meeting-manager", show);
  }, []);
  useEffect(()=>{ const node=dialog.current; if(open && node && !node.open) node.showModal(); return ()=>node?.close(); },[open]);
  useEffect(()=>{ if(!undo) return; const t=setTimeout(()=>setUndo(null),8000); return ()=>clearTimeout(t); },[undo]);
  const filtered=rows.filter(r=>(source==="" || r.meeting.sources.includes(Number(source)))
    && fold([r.meeting.title,r.name,r.email].join(" ")).includes(fold(query.trim())));
  const now=Date.now();
  const visible=filtered.filter(r=>tabOf(r)===tab).sort((a,b)=>{
    const x=+a.meeting.start,y=+b.meeting.start;
    if(recent) return y-x;
    if((x>=now)!==(y>=now)) return x>=now?-1:1;
    return x>=now?x-y:y-x;
  });
  function update(row: Line, change: Partial<Pick<Line,"contactId"|"omitted">>, message: string) {
    setRows(prev=>prev.map(r=>r.key===row.key?{...r,...change}:r));setEditing("");setUndo({previous:row,message});
  }
  function link(row: Line,id: string) { if(id) update(row,{contactId:id},`Contacto vinculado a «${row.meeting.title}».`); }
  function close() { if(profile){setProfile(null);return;}setOpen(false);setEditing("");setUndo(null); }
  const shownMeetings = profile ? [...new Map(rows.filter(r=>!r.omitted && r.contactId===profile.id).map(r=>[r.meeting.key,r.meeting])).values()] : [];
  return <>
    {open && <dialog ref={dialog} aria-labelledby="mm-title" aria-describedby={profile?undefined:"mm-subtitle"} className="mm-dialog modal-card"
      onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();close()}}}>
      <header className="modal-head"><div><h2 id="mm-title">{profile?"Ficha del contacto":"Gestionar citas"}</h2>
        {!profile && <p id="mm-subtitle">Revisa y gestiona los contactos vinculados a tus citas</p>}</div>
        <Button icon="close" square aria-label={profile?"Volver al gestor":"Cerrar gestor"} onClick={close}/></header>
      {profile ? <div className="mm-profile"><ContactProfile profile={{contact:profile,interactions:shownMeetings.map(m=>({id:m.key,interaction_type:"calendar",subject:m.title,occurred_at:m.start.toISOString(),direction:null})),referrals:[],todos:[],interactionParticipants:[],externalInteractionSources:[]}} onReload={()=>{}}/></div> : <>
<MeetingManagerControls sources={sources.map((s,i)=>({id:String(i),name:s.name}))} source={source} selectSource={v=>{setSource(v);setEditing("");}} tab={tab} selectTab={v=>{setTab(v);setEditing("");}} count={s=>filtered.filter(r=>tabOf(r)===s).length} query={query} search={setQuery} recent={recent} sort={()=>setRecent(!recent)}/>
        <div className="mm-list" aria-label={tab}>
          <div className="mm-grid mm-labels" aria-hidden="true"><span>Fecha</span><span>Cita</span><span>Invitado</span><span>Contacto</span><span>Omitir</span></div>
          {visible.map(row=>{
            const m=row.meeting, d=m.start,origins=m.sources.map(i=>sources[i]),contact=people.find(c=>c.id===row.contactId);
            return <article className="mm-grid mm-row" key={row.key} aria-label={`${m.title}, ${row.name || row.email || "Sin invitado identificado"}`}>
              <time className="mm-date" dateTime={d.toISOString()} title={format(d,{dateStyle:"full"})}>
                <span>{format(d,{weekday:"short"}).replace(".","")}</span><b>{d.getDate()}</b><span>{format(d,{month:"short"}).replace(".","")}</span></time>
              <div className="mm-title"><strong>{m.title}</strong><small>{m.series && <span className="mm-series">Serie</span>}{format(d,{hour:"2-digit",minute:"2-digit"})} · {origins.map(s=>s.provider+" · "+s.name).join(" / ")}</small></div>
              <div className="mm-guest"><strong>{row.name || row.email || "Sin invitado identificado"}</strong>{row.name && row.email && <small>{row.email}</small>}</div>
              <div className="mm-contact">{contact && editing!==row.key ? <div className="mm-linked"><span className="mm-avatar">{initials(contact.display_name)}</span>
                <div><button type="button" className="mm-name" onClick={()=>setProfile(contact)}>{contact.display_name}</button><small>{contact.company}</small></div>
                {!row.omitted && <details><summary aria-label={`Opciones de ${contact.display_name}`}><Ellipsis size={16}/></summary><Button onClick={()=>setEditing(row.key)}>Cambiar contacto</Button></details>}</div>
                : row.omitted ? <small>Sin vincular</small> : <div className="mm-link-actions">
                  <ContactSearchSelect value="" contacts={people} emptyOption={null} placeholder="Vincular contacto" onChange={id=>link(row,id)} />
                  <Button onClick={()=>setCreating(row)}><Plus size={13}/> Crear contacto</Button></div>}</div>
              <label className="mm-omit">{m.series && <small>Omitir serie</small>}<button className="mm-toggle" type="button" role="switch" aria-label={`${m.series?"Omitir serie":"Omitir asociación"}: ${m.title}, ${row.name || row.email || "sin invitado"}`}
                aria-checked={row.omitted} onClick={()=>update(row,{omitted:!row.omitted},row.omitted?"Asociación restaurada.":`Omitiste «${m.title}»${row.name?" para "+row.name:""}.`)}><span/></button></label>
            </article>})}
          {!visible.length && <p className="mm-empty">No hay citas {tab.toLowerCase()}{query||source?" con estos filtros":""}.</p>}
        </div>
        <footer className="mm-footer"><span>{visible.length} {visible.length===1?"asociación":"asociaciones"} · {tab}</span>
          {undo && <div className="mm-toast" role="status">{undo.message}<button type="button" onClick={()=>{setRows(prev=>prev.map(r=>r.key===undo.previous.key?undo.previous:r));setUndo(null)}}>Deshacer</button></div>}</footer>
      </>}
      {creating && <ContactEditorDialog open initialValues={{displayName:creating.name,emails:creating.email?[creating.email]:[]}}
        onClose={()=>setCreating(null)} onSaved={id=>{setPeople(prev=>[...prev,savedContact(id)]);link(creating,id)}}/>}
    </dialog>}
  </>;
}
