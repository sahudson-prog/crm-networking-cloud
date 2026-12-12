"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Coffee } from "lucide-react";
import { readSharedCoffeeHistory, getSharedReadOwner, subscribeSharedReadOwner } from "../lib/indicatorReads";
import { getNetworkingDataRevision, getServerNetworkingDataRevision, subscribeNetworkingDataRevision, notifyNetworkingDataChanged } from "../lib/networkingDataRevision";
import { coffeeDateStates, contactCoffeeChoices, type FirstCoffeeHistory } from "../lib/trackingModel";
import { supabase } from "../lib/supabaseClient";
import type { ContactRow } from "../lib/readModel";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { MeetingManagerEntry } from "./MeetingManager";

export function useCoffeeHistory(enabled:boolean) {
  const revision=useSyncExternalStore(subscribeNetworkingDataRevision,getNetworkingDataRevision,getServerNetworkingDataRevision);
  const owner=useSyncExternalStore(subscribeSharedReadOwner,getSharedReadOwner,()=>null);
  const [state,setState]=useState<{owner:string|null;history:FirstCoffeeHistory}|null>(null);
  useEffect(()=>{
    if (!enabled) return;
    let live=true;
    readSharedCoffeeHistory().then(history=>{if(live)setState({owner:getSharedReadOwner(),history});})
      .catch(()=>{if(live)setState(null);});
    return ()=>{live=false;};
  },[enabled,owner,revision]);
  return enabled && state?.owner===owner ? state?.history ?? null : null;
}
export function CoffeeQuestionIcon({size=16}:{size?:number}) {
  return <span className="coffee-question-icon" aria-hidden="true"><Coffee size={size}/><span>?</span></span>;
}
export function CoffeeWithoutAppointmentMark({size=16}:{size?:number}) {
  return <span className="coffee-without-appointment-mark" role="img" aria-label="Café sin cita" title="Café sin cita"><CoffeeQuestionIcon size={size}/></span>;
}
type CoffeeContact=Pick<ContactRow,"id"|"display_name">;
export function ContactCoffeeDate({contact,status,history,onSaved,onCreate,variant="profile",zone="America/Santiago"}:{
  contact:CoffeeContact; status:string; history:FirstCoffeeHistory|null; onSaved?:()=>void; onCreate?:()=>void;
  variant?:"profile"|"board"|"choose"; zone?:string;
}) {
  const [open,setOpen]=useState(false),[create,setCreate]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(false);
  if(!coffeeDateStates.has(status) || !history) return null;
  const choices=contactCoffeeChoices(history,contact.id,status),chosen=choices[0];
  const chosenAt=chosen?.at ?? null;
  if(variant==="board" && chosen)return null;
  const dateFormat=new Intl.DateTimeFormat("es-CL",{day:"numeric",month:"short",year:"numeric",timeZone:zone});
  const format=new Intl.DateTimeFormat("es-CL",{dateStyle:"medium",timeStyle:"short",timeZone:zone});
  const shownDate=chosenAt===null?"sin cita":dateFormat.format(chosenAt);
  const label=variant==="choose"?`Elegir cita para ${contact.display_name}`:
    chosen?`Fecha del café: ${shownDate}`:"Café sin cita. Elegir cita";
  async function choose(id:string) {
    if(!supabase||saving)return;
    setSaving(true);setError(false);
    try{
      const {error}=await supabase.rpc("select_contact_coffee_date_v1",{p_contact_id:contact.id,p_interaction_id:id});
      if(error)throw error;
      notifyNetworkingDataChanged();onSaved?.();
    }catch{setError(true);}
    finally{setSaving(false);}
  }
  return <><Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild><button type="button" className={`${variant==="profile"?"":"button secondary "}coffee-date-trigger coffee-date-${variant} ${chosen?"is-confirmed":"is-without-appointment"}`} title={label} aria-label={label}
      draggable={false} onClick={e=>e.stopPropagation()}>{variant==="board"?<CoffeeQuestionIcon/>:variant==="choose"?"Elegir cita":<><Coffee size={16} aria-hidden="true"/>{chosenAt===null?<span>{shownDate}</span>:<time dateTime={new Date(chosenAt).toISOString()}>{shownDate}</time>}</>}</button></Popover.Trigger>
    <Popover.Portal><Popover.Content className="contact-medium-popover coffee-date-options" aria-label="Elegir fecha del café" sideOffset={6} collisionPadding={12}>
      <strong>Elegir cita</strong>
      {choices.length?<ul>{choices.map(choice=><li key={choice.id}>
        <button className="button secondary" type="button" disabled={saving||choice.chosen} onClick={()=>void choose(choice.id)}>{format.format(new Date(choice.date))}{choice.id===chosen?.id?" · Es la fecha":""}</button>
      </li>)}</ul>:<p>No hay citas válidas vinculadas.</p>}
      <MeetingManagerEntry resultAction onOpen={()=>setOpen(false)} actionLabel="Asignar una cita existente"/>
      <button className="button secondary" type="button" onClick={()=>{setOpen(false);if(onCreate)onCreate();else setCreate(true);}}>Crear cita</button>
      {error?<p role="alert">No se pudo elegir esta cita. Revisa que siga vinculada y vuelve a intentar.</p>:null}
    </Popover.Content></Popover.Portal>
  </Popover.Root>
  {create?<InteractionEditorDialog contact={contact} coffeePreset open onClose={()=>setCreate(false)} onSaved={onSaved}/>:null}</>;
}