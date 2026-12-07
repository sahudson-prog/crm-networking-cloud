"use client";
import {useEffect} from "react";
import {lifecycleEnabled,lifecycleAvailable,syncSources} from "../lib/calendarSourceLifecycle";
import {supabase} from "../lib/supabaseClient";
// Document lifetime only. Remounts and token refreshes are not new admissions.
let lastOwner:string|null=null;
export function CalendarEntryRead(){
 useEffect(()=>{
  if(!lifecycleEnabled||!supabase)return;
  const {data}=supabase.auth.onAuthStateChange((event,session)=>{
   if(event==="SIGNED_OUT"){lastOwner=null;return;}
   if(!session || !["INITIAL_SESSION","SIGNED_IN"].includes(event)||lastOwner===session.user.id)return;
   const owner=session.user.id;lastOwner=owner;
   void lifecycleAvailable(owner).then(async available=>{if(available && lastOwner===owner)await syncSources(owner,"entry");}).catch(()=>{});
  });
  return ()=>data.subscription.unsubscribe();
 },[]);
 return null;
}
