"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, Coffee } from "lucide-react";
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
type CoffeeChoice = ReturnType<typeof contactCoffeeChoices>[number];
function CoffeeAppointmentList({choices,currentId,saving,format,onChoose}:{
  choices:CoffeeChoice[]; currentId:string|undefined; saving:boolean;
  format:Intl.DateTimeFormat; onChoose:(id:string)=>void;
}) {
  const owner=useSyncExternalStore(subscribeSharedReadOwner,getSharedReadOwner,()=>null);
  const idsKey=choices.map(choice=>choice.id).sort().join(",");
  const requestKey=owner?owner+":"+idsKey:"";
  const [loaded,setLoaded]=useState<{key:string;titles:Map<string,string>}|null>(null);
  useEffect(()=>{
    const client=supabase;
    if(!client||!owner||!idsKey)return;
    let live=true;
    async function load(){
      const ids=idsKey.split(","), titles=new Map<string,string>();
      for(let i=0;i<ids.length;i+=50){
        const {data,error}=await client!.from("interactions").select("id,subject")
          .eq("user_id",owner!).eq("interaction_type","calendar").in("id",ids.slice(i,i+50));
        if(!live)return;
        if(error)throw error;
        for(const row of data??[])if(typeof row.subject==="string"&&row.subject.trim())titles.set(row.id,row.subject.trim());
      }
      if(live)setLoaded({key:requestKey,titles});
    }
    void load().catch(()=>{if(live)setLoaded({key:requestKey,titles:new Map()});});
    return ()=>{live=false;};
  },[idsKey,owner,requestKey]);

  if(!choices.length)return <p>Este contacto no tiene citas todavía</p>;
  const titles=loaded?.key===requestKey?loaded.titles:null;
  const waiting=Boolean(owner&&supabase&&!titles);
  return <ul className="coffee-appointment-list" aria-busy={waiting}>{choices.map(choice=>{
    const current=choice.id===currentId;
    return <li key={choice.id}><button type="button" className="coffee-appointment-choice"
      aria-pressed={current} disabled={saving||choice.chosen||waiting} onClick={()=>onChoose(choice.id)}>
      <span className="coffee-appointment-date"><time dateTime={choice.date}>{format.format(choice.at)}</time> - </span>
      {waiting?<span className="coffee-appointment-title-skeleton" aria-hidden="true"/>:<span>{titles?.get(choice.id)??"Cita"}</span>}
      {current?<Check size={13} aria-hidden="true"/>:null}
    </button></li>;
  })}</ul>;
}
type CoffeeContact=Pick<ContactRow,"id"|"display_name">;
export function ContactCoffeeDate({contact,status,history,onSaved,onCreate,variant="profile",zone="America/Santiago"}:{
  contact:CoffeeContact; status:string; history:FirstCoffeeHistory|null; onSaved?:()=>void; onCreate?:()=>void;
  variant?:"profile"|"choose"; zone?:string;
}) {
  const [open,setOpen]=useState(false),[create,setCreate]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(false);
  if(!coffeeDateStates.has(status) || !history) return null;
  const choices=contactCoffeeChoices(history,contact.id,status),chosen=choices[0];
  const chosenAt=chosen?.at ?? null;
  const dateFormat=new Intl.DateTimeFormat("es-CL",{day:"numeric",month:"short",year:"numeric",timeZone:zone});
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
      draggable={false} onClick={e=>e.stopPropagation()}>{variant==="choose"?"Elegir cita":<><Coffee size={16} aria-hidden="true"/>{chosenAt===null?<span>{shownDate}</span>:<time dateTime={new Date(chosenAt).toISOString()}>{shownDate}</time>}</>}</button></Popover.Trigger>
    <Popover.Portal><Popover.Content className="coffee-date-options" aria-label="Elegir fecha del café" sideOffset={6} collisionPadding={12}>
      <strong>Elegir cita</strong>
      <CoffeeAppointmentList choices={choices} currentId={chosen?.id} saving={saving} format={dateFormat}
        onChoose={id=>void choose(id)}/>
      <div className="coffee-appointment-actions">
        {choices.length>0?<MeetingManagerEntry resultAction onOpen={()=>setOpen(false)} actionLabel="Asignar una cita existente"/>:null}
        <button className="button secondary" type="button" onClick={()=>{setOpen(false);if(onCreate)onCreate();else setCreate(true);}}>Crear cita</button>
      </div>
      {error?<p role="alert">No se pudo elegir esta cita. Revisa que siga vinculada y vuelve a intentar.</p>:null}
    </Popover.Content></Popover.Portal>
  </Popover.Root>
  {create?<InteractionEditorDialog contact={contact} coffeePreset open onClose={()=>setCreate(false)} onSaved={onSaved}/>:null}</>;
}