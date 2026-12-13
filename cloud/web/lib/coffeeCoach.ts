import {supabase} from "./supabaseClient.ts";
import {notifyNetworkingDataChanged} from "./networkingDataRevision.ts";
import {coffeeEligibility, type TrackingInteraction} from "./trackingModel.ts";
import {readCompletePages} from "./completeRead.ts";
import type {TodoRow} from "./readModel.ts";

export const COFFEE_TODO_TYPE="CONTACT_COFFEE_DATE";
type LinkedCoffee = { id:string; interaction_id:string; created_at:string; is_coffee_date:boolean; interactions:TrackingInteraction };
export function pickCoffeeCoachCandidate(rows:LinkedCoffee[],transitionAt:string,now:number,excluded:Set<string>) {
  if(rows.some(row=>row.is_coffee_date) || !Number.isFinite(Date.parse(transitionAt)))return null;
  return rows.filter(row=>{
    const date=Date.parse(row.interactions.occurred_at??"");
    return Number.isFinite(date) && date<now && Date.parse(row.created_at)>Date.parse(transitionAt)
      && !excluded.has(row.interaction_id) && coffeeEligibility(row.interactions,[])==="valid";
  }).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id))[0]??null;
}

export async function executeCoffeeDateTodo(todo:TodoRow,userId:string) {
  if(!supabase || !todo.object_id) return "unsupported" as const;
  let appointment:unknown;
  try{appointment=JSON.parse(todo.suggested_state??"{}").interaction_id;}catch{return "unsupported" as const;}
  if(typeof appointment!=="string")return "unsupported" as const;
  const {data,error:todoError}=await supabase.from("todos").select("id").eq("id",todo.id).eq("user_id",userId).eq("status","active").maybeSingle();
  if(todoError||!data)throw new Error("La sugerencia ya no está disponible.");
  const {error}=await supabase.rpc("select_contact_coffee_date_v1",{p_contact_id:todo.object_id,p_interaction_id:appointment,p_only_unselected:true});
  if(error)throw new Error("No se pudo elegir la cita. Revisa si sigue vinculada o si ya elegiste otra.");
  const {error:resolve}=await supabase.from("todos").update({status:"done",resolved_at:new Date().toISOString()}).eq("id",todo.id).eq("user_id",userId).eq("status","active");
  notifyNetworkingDataChanged();
  if(resolve)throw resolve;
  return "executed" as const;
}

/** Never falls back to the meeting date to decide when it was linked. */
export async function reviewCoffeeDateAfterLink(contactId:string,appointmentId?:string) {
  try{
    if(!supabase)return;
    const client=supabase;
    const auth=await client.auth.getUser(),owner=auth.data.user?.id;
    if(auth.error||!owner)return;
    const [contact,config,transitions]=await Promise.all([
      client.from("contacts").select("display_name").eq("id",contactId).eq("user_id",owner).eq("is_active",true)
        .in("networking_status",["Cita concretada","Agradecimiento enviado"]).maybeSingle(),
      client.from("todo_configs").select("enabled,user_mode").eq("user_id",owner).eq("todo_type",COFFEE_TODO_TYPE).maybeSingle(),
      readCompletePages<{id:string;changed_at:string;event_kind:string;previous_status:string|null;changed_fields:string[]|null}>(async(from,to)=>
        await client.from("contact_networking_transitions").select("id,changed_at,event_kind,previous_status,changed_fields",{count:"exact"})
          .eq("user_id",owner).eq("contact_id",contactId).eq("next_status","Cita concretada").order("id").range(from,to).returns<Array<{id:string;changed_at:string;event_kind:string;previous_status:string|null;changed_fields:string[]|null}>>())
    ]);
    if(contact.error||config.error||!contact.data||config.data?.enabled===false||config.data?.user_mode==="do_not_suggest")return;
    const transition=transitions.filter(t=>t.event_kind!=="initialized"&&t.previous_status!=="Cita concretada"&&(!t.changed_fields||t.changed_fields.includes("networking_status")))
      .sort((a,b)=>Date.parse(a.changed_at)-Date.parse(b.changed_at))[0];
    if(!transition)return;
    const linked=await readCompletePages<LinkedCoffee>(async(from,to)=>
      await client.from("interaction_participants")
        .select("id,interaction_id,created_at,is_coffee_date,interactions!inner(id,interaction_type,occurred_at,is_deleted,metadata)",{count:"exact"})
        .eq("user_id",owner).eq("contact_id",contactId).eq("interactions.interaction_type","calendar").order("id").range(from,to).returns<LinkedCoffee[]>());
    if(linked.some(p=>p.is_coffee_date))return;
    const recent=linked.filter(p=>(!appointmentId||p.interaction_id===appointmentId)&&Date.parse(p.created_at)>Date.parse(transition.changed_at));
    if(!recent.length)return;
    const deleted=await readCompletePages<{id:string;interaction_id:string}>(async(from,to)=>
      await client.from("external_interaction_sources").select("id,interaction_id",{count:"exact"}).eq("user_id",owner)
        .eq("sync_status","deleted_at_source").in("interaction_id",[...new Set(recent.map(p=>p.interaction_id))]).order("id").range(from,to).returns<Array<{id:string;interaction_id:string}>>());
    const candidate=pickCoffeeCoachCandidate(recent,transition.changed_at,Date.now(),new Set(deleted.map(s=>s.interaction_id)));
    if(!candidate)return;
    const row={user_id:owner,todo_type:COFFEE_TODO_TYPE,engine_type:"RULE",object_type:"contact",object_id:contactId,
      status:"active",summary:contact.data.display_name,
      reason:"Se vinculó una cita pasada después de concretar el café. Puedes usar la fecha de esa cita.",
      suggested_state:JSON.stringify({interaction_id:candidate.interaction_id}),
      evidence:JSON.stringify({regla:COFFEE_TODO_TYPE,interacciones:[candidate.interaction_id]}),
      dedup_key:COFFEE_TODO_TYPE+":"+contactId+":"+candidate.interaction_id};
    const previous=await client.from("todos").select("id,status").eq("user_id",owner).eq("object_id",contactId)
      .eq("todo_type",COFFEE_TODO_TYPE).eq("status","active").limit(1);
    if(previous.error||previous.data?.length)return;
    const inserted=await client.from("todos").insert(row).select("id,todo_type,engine_type,status,object_type,object_id,summary,reason,created_at,suggested_state").single();
    if(inserted.error){if(inserted.error.code!=="23505")throw inserted.error;return;}
    if(config.data?.user_mode==="execute_without_asking")await executeCoffeeDateTodo(inserted.data as TodoRow,owner);
    else notifyNetworkingDataChanged();
  }catch(error){console.warn("No pudimos revisar la regla de fecha del café.",{code:"coffee_coach_review_failed"});}
}