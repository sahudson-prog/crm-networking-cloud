"use client";
import {Link2,Pencil} from "lucide-react";
import {useState} from "react";
import type {MeetingLine} from "../lib/meetingManager";
import type {ContactRow} from "../lib/readModel";
import {Button} from "./ui/Button";
import {MeetingIdentity,MeetingLinkPopover} from "./MeetingLinkPopover";

export function MeetingLinks({line,people,busy,change,unlink}:{line:MeetingLine;people:ContactRow[];busy:boolean;change:()=>void;unlink:()=>void}){
 const [open,setOpen]=useState<{kind:"more"|"info"|"edit";anchor:HTMLButtonElement}|null>(null);
 const contacts=(line.links??[]).map(link=>({link,person:people.find(p=>p.id===link.id)}));
 const first=contacts[0];if(!first)return null;
 const href=(id:string)=>"/contactos?contactId="+encodeURIComponent(id);
 const backed=first.link.backed;
 return <div className="mm-linked">
 <MeetingIdentity name={first.person?.display_name||"Contacto"} company={first.person?.company} href={href(first.link.id)}>
 {contacts.length>1&&<button type="button" className="mm-count" aria-haspopup="dialog" aria-label={`Ver los ${contacts.length} contactos vinculados`} onClick={e=>setOpen({kind:"more",anchor:e.currentTarget})}>+{contacts.length-1}</button>}</MeetingIdentity>
 <button type="button" className="mm-link-icon" aria-haspopup="dialog" aria-label={backed?"Vinculado por correo":"Editar vínculo"} onClick={e=>setOpen({kind:backed?"info":"edit",anchor:e.currentTarget})}>{backed?<Link2 className="mm-backed" size={16}/>:<Pencil size={15}/>}</button>
 {open&&<MeetingLinkPopover title={open.kind==="more"?"También vinculada a":backed?"Vinculado por correo electrónico":"Editar vínculo"} anchor={open.anchor} close={()=>setOpen(null)}>
 {open.kind==="more"?contacts.slice(1).map(p=><div key={p.link.id} className="mm-person-row"><MeetingIdentity name={p.person?.display_name||"Contacto"} company={p.person?.company} href={href(p.link.id)}/></div>):
 backed?<p>Puedes omitir esta cita o modificar el correo en la ficha del contacto</p>:<div className="mm-menu-actions"><Button tone="ghost" disabled={busy||line.series} onClick={()=>{setOpen(null);change();}}>Cambiar contacto</Button><Button tone="ghost" disabled={busy||line.series} onClick={()=>{setOpen(null);unlink();}}>Desvincular contacto</Button></div>}</MeetingLinkPopover>}
 </div>;
}
