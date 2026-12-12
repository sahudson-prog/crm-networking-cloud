"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Coffee } from "lucide-react";
import { readSharedCoffeeHistory, getSharedReadOwner, subscribeSharedReadOwner } from "../lib/indicatorReads";
import { getNetworkingDataRevision, getServerNetworkingDataRevision, subscribeNetworkingDataRevision, notifyNetworkingDataChanged } from "../lib/networkingDataRevision";
import { coffeeEligibility, networkingContactIds, selectFirstCoffee, type FirstCoffeeHistory } from "../lib/trackingModel";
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
const coffeeIndex=new WeakMap<FirstCoffeeHistory,{links:Map<string, Map<string, boolean>>;dates:Map<string,string>}>();
export function contactCoffeeChoices(history:FirstCoffeeHistory,contactId:string,now=Date.now()) {
  let index=coffeeIndex.get(history);
  if(!index){
    const links=new Map<string,Map<string,boolean>>();
    for(const p of history.participants){
      const own=links.get(p.contact_id)??new Map<string,boolean>();
      own.set(p.interaction_id, Boolean(p.is_coffee_date)||Boolean(own.get(p.interaction_id)));
      links.set(p.contact_id,own);
    }
    const deleted=new Set(history.sources.filter(s=>s.sync_status==="deleted_at_source").map(s=>s.interaction_id));
    const dates=new Map(history.interactions.filter(i=>!deleted.has(i.id)&&coffeeEligibility(i,[])==="valid").map(i=>[i.id,i.occurred_at??""]));
    coffeeIndex.set(history,index={links,dates});
  }
  const choices=[...(index.links.get(contactId)??[])].flatMap(([id,chosen])=>{
    const date=index.dates.get(id);
    return date&&Date.parse(date)<now?[{id,date,chosen}]:[];
  });
  return choices.sort((a,b)=>Number(b.chosen)-Number(a.chosen)||Date.parse(a.date)-Date.parse(b.date)||a.id.localeCompare(b.id));
}
const estimatedIndex=new WeakMap<FirstCoffeeHistory,Map<string,number>>();
function estimatedDate(history:FirstCoffeeHistory,contactId:string) {
  let dates=estimatedIndex.get(history);
  if(!dates){
    const ids=new Set(Object.keys(history.contactCreation??{}));
    for(const row of history.transitions)if(row.contact_id)ids.add(row.contact_id);
    dates=selectFirstCoffee([...ids].map(id=>({id,networking_status:"Cita concretada"})),{
      ...history,interactions:[],participants:[],sources:[]
    },new Date().toISOString()).dates;
    estimatedIndex.set(history,dates);
  }
  return dates.get(contactId);
}
export function isEstimatedCoffee(history:FirstCoffeeHistory|null,id:string,status:string) {
  return Boolean(history && networkingContactIds([{id,networking_status:status}]).coffees.size
    && contactCoffeeChoices(history,id).length===0 && estimatedDate(history,id)!==undefined);
}
export function CoffeeQuestionIcon({size=16}:{size?:number}) {
  return <span className="coffee-question-icon" aria-hidden="true"><Coffee size={size}/><span>?</span></span>;
}
export function EstimatedCoffeeMark({size=16}:{size?:number}) {
  return <span className="coffee-estimated-mark" role="img" aria-label="Fecha del café estimada" title="Fecha del café estimada"><CoffeeQuestionIcon size={size}/></span>;
}
type CoffeeContact=Pick<ContactRow,"id"|"display_name">;
export function ContactCoffeeDate({contact,status,history,onSaved,onCreate,variant="profile",zone="America/Santiago"}:{
  contact:CoffeeContact; status:string; history:FirstCoffeeHistory|null; onSaved?:()=>void; onCreate?:()=>void;
  variant?:"profile"|"board"|"choose"; zone?:string;
}) {
  const [open,setOpen]=useState(false),[create,setCreate]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(false);
  if(!networkingContactIds([{id:contact.id,networking_status:status}]).coffees.size || !history) return null;
  const choices=contactCoffeeChoices(history,contact.id),chosen=choices[0];
  const chosenAt=chosen?Date.parse(chosen.date):estimatedDate(history,contact.id);
  if(variant!=="choose"&&(chosenAt===undefined || (variant==="board"&&chosen)))return null;
  const dateFormat=new Intl.DateTimeFormat("es-CL",{day:"numeric",month:"short",year:"numeric",timeZone:zone});
  const format=new Intl.DateTimeFormat("es-CL",{dateStyle:"medium",timeStyle:"short",timeZone:zone});
  const shownDate=chosenAt===undefined?"":dateFormat.format(chosenAt);
  const label=variant==="choose"?`Elegir cita para ${contact.display_name}`:
    `Fecha del café ${chosen?"de cita":"estimada"}: ${shownDate}`;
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
    <Popover.Trigger asChild><button type="button" className={`${variant==="profile"?"":"button secondary "}coffee-date-trigger coffee-date-${variant} ${chosen?"is-confirmed":"is-estimated"}`} title={label} aria-label={label}
      draggable={false} onClick={e=>e.stopPropagation()}>{variant==="board"?<CoffeeQuestionIcon/>:variant==="choose"?"Elegir cita":<><Coffee size={16} aria-hidden="true"/><time dateTime={chosenAt===undefined?undefined:new Date(chosenAt).toISOString()}>{shownDate}</time>{!chosen&&<span aria-hidden="true">?</span>}</>}</button></Popover.Trigger>
    <Popover.Portal><Popover.Content className="contact-medium-popover coffee-date-options" aria-label="Elegir fecha del café" sideOffset={6} collisionPadding={12}>
      <strong>Fecha del café</strong>
      {choices.length?<ul>{choices.map(choice=><li key={choice.id}>
        <button className="button secondary" type="button" disabled={saving||choice.chosen} onClick={()=>void choose(choice.id)}>{format.format(new Date(choice.date))}{choice.id===chosen?.id?" · Es la fecha":""}</button>
      </li>)}</ul>:<p>Sin citas pasadas válidas.</p>}
      <MeetingManagerEntry resultAction onOpen={()=>setOpen(false)} actionLabel="Asignar una cita existente"/>
      <button className="button secondary" type="button" onClick={()=>{setOpen(false);if(onCreate)onCreate();else setCreate(true);}}>Crear cita</button>
      {error?<p role="alert">No se pudo elegir esta cita. Revisa que siga vinculada y vuelve a intentar.</p>:null}
    </Popover.Content></Popover.Portal>
  </Popover.Root>
  {create?<InteractionEditorDialog contact={contact} coffeePreset open onClose={()=>setCreate(false)} onSaved={onSaved}/>:null}</>;
}