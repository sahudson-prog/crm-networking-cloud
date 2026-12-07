import {recordReadFailure} from "../../../../lib/server/calendarReadDiagnostic";
import {createClient} from "@supabase/supabase-js";
import {bindManual,devOrigin,prodOrigin,productionCalendarRuntime,uuid} from "../../../../lib/server/sharedCalendarExecutor";
import {calendarKeys,registerFeed,replacement,runFeed} from "../../../../lib/server/sharedCalendarStore";

export const runtime="nodejs";
const reply=(status:number,data:object)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
let active=0;
async function input(req:Request) {
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json")throw Error();
  const reader=req.body?.getReader(); if(!reader)throw Error();
  let size=0;const chunks:Uint8Array[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;
    size+=value.length;if(size>8192){await reader.cancel();throw Error();}chunks.push(value);}}
  finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function POST(req:Request){
  const env=process.env;
  const prod=productionCalendarRuntime(env);
  if(!prod && (env.VERCEL_ENV==="production" || !!env.SHARED_CALENDAR_PROD_MANUAL || env.SHARED_CALENDAR_DEV_MANUAL!=="1"||env.NEXT_PUBLIC_SUPABASE_URL!==devOrigin||!uuid.test(env.SHARED_CALENDAR_DEV_TESTER??"")))return reply(404,{error:"not_available"});
  const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization")??"")?.[1];
  if(!token)return reply(401,{error:"session_required"});
  if(active>=4)return reply(429,{error:"busy"});
  active++;
  try{
    const client=createClient(prod?prodOrigin:devOrigin,(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
      {auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
    const {data,error}=await client.auth.getUser(token);
    if(error||!data.user)return reply(401,{error:"invalid_session"});
    const owner=data.user.id;
    let body;try{body=await input(req);}catch{return reply(400,{error:"invalid_request"});}
    if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"invalid_request"});
    if(prod && (body.operation==="availability" || body.operation==="lifecycle_status") && Object.keys(body).length===1){
      const status=await bindManual(owner,env)<{available:boolean}>("audience_status",{});
      return reply(200,{available:status.available===true && (body.operation!=="lifecycle_status" || env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE==="1")});
    }
    if(body.operation==="lifecycle_status" && Object.keys(body).length===1)return reply(200,{available:env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE==="1" && owner===env.SHARED_CALENDAR_DEV_TESTER});
    if(!prod && owner!==env.SHARED_CALENDAR_DEV_TESTER)return reply(403,{error:"not_allowed"});
    if(body.operation==="availability" && Object.keys(body).length===1)return reply(200,{available:true});
    const db=bindManual(owner,env);
    if(body.operation==="manager_status" && Object.keys(body).length===1)return reply(200,await db("manager_status",{}));
    if(body.operation==="manager_list" && Object.keys(body).length===2 && Number.isSafeInteger(body.after) && body.after>=0){
      return reply(200,await db("manager_list",{after:body.after}));
    }
    if((body.operation==="manager_options"||body.operation==="manager_edit") &&
      Object.keys(body).every(k=>["operation","event","guest","contact","revision","evidence",...(body.operation==="manager_edit"?["intent","add_email"]:[])].includes(k)) &&
      uuid.test(body.event) && typeof body.guest==="string" && body.guest.length<=320 && Number.isSafeInteger(body.revision) && body.revision>=0 &&
      /^[0-9a-f]{32}$/.test(body.evidence) && (body.operation==="manager_options"||body.intent==="link"?uuid.test(body.contact):body.contact===null) &&
      (body.operation!=="manager_edit"||["link","unlink","toggle","undo"].includes(body.intent)) &&
      (body.add_email===undefined || (body.intent==="link" && typeof body.add_email==="string" && body.add_email.length<=320))){
      const {operation,...args}=body;return reply(200,await db(operation,args));
    }
    if(body.operation==="manager_save" && Object.keys(body).every(k=>["operation","event","guest","contact","omitted","revision","evidence","undo"].includes(k))
      && (body.undo===undefined || typeof body.undo==="boolean")
      && uuid.test(body.event) && typeof body.guest==="string" && body.guest.length<=320 && (body.contact===null || uuid.test(body.contact))
      && typeof body.omitted==="boolean" && Number.isSafeInteger(body.revision) && body.revision>=0 && /^[0-9a-f]{32}$/.test(body.evidence)){
      const {operation,...decision}=body;return reply(200,await db(operation,decision));
    }
    const lifecycle=env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE==="1";
    if(lifecycle && body.operation==="removal_scope" && uuid.test(body.source) && Object.keys(body).length===2)return reply(200,await db("removal_scope",{source:body.source}));
    if(lifecycle && body.operation==="source_list" && Object.keys(body).length===1)return reply(200,await db("source_list",{}));
    if(lifecycle && body.operation==="profile_lines" && uuid.test(body.contact) && uuid.test(body.interaction) && Object.keys(body).length===3)
      return reply(200,await db("profile_lines",{contact:body.contact,interaction:body.interaction}));
    if(lifecycle && body.operation==="source_edit" && uuid.test(body.source)){
      const {source,action,generation,revision}=body;
      if(action==="remove_file" && /^[a-f0-9]{32}$/.test(body.token) && Object.keys(body).length===4)return reply(200,await db("source_edit",{source,action,token:body.token}));
      if(!Number.isSafeInteger(generation)||generation<1||!Number.isSafeInteger(revision)||revision<0)return reply(400,{error:"invalid_request"});
      if(action==="remove" && /^[a-f0-9]{32}$/.test(body.token) && Object.keys(body).length===6)return reply(200,await db("source_edit",{source,action,generation,revision,token:body.token}));
      if(["pause","resume","unlink"].includes(action) && Object.keys(body).length===5)
        return reply(200,await db("source_edit",{source,action,generation,revision}));
      if(action==="replace" && typeof body.link==="string" && Object.keys(body).length===6){
        const keys=calendarKeys(env.SHARED_CALENDAR_KEYRING,env.SHARED_CALENDAR_HMAC_KEY,env.SHARED_CALENDAR_HMAC_SHA256);
        return reply(200,await db("source_edit",{source,action,generation,revision,...replacement(body.link,owner,source,keys)}));
      }
      return reply(400,{error:"invalid_request"});
    }
    const keys=calendarKeys(env.SHARED_CALENDAR_KEYRING,env.SHARED_CALENDAR_HMAC_KEY,env.SHARED_CALENDAR_HMAC_SHA256);
    if(body.operation==="connect"&&typeof body.link==="string"&&Object.keys(body).length===2)
      return reply(200,await registerFeed(db,owner,body.link,keys,lifecycle));
    if(lifecycle && body.operation==="sync_source" && uuid.test(body.source) && ["entry","manual"].includes(body.mode) && Object.keys(body).length===3){
      try {
        const r=await runFeed(db,owner,body.source,keys,undefined,body.mode);return reply(200,"skipped" in r?{skipped:true}:{changes:r.changes,changedEvents:r.changedEvents});
      } catch(error){await recordReadFailure(error);throw error;}
    }
    if(body.operation==="read"&&typeof body.source==="string"&&uuid.test(body.source)&&Object.keys(body).length===2){
      const summary=await runFeed(db,owner,body.source,keys);return reply(200,{status:"read",...summary});
    }
    return reply(400,{error:"invalid_request"});
  }catch(error){
    if(error instanceof Error && error.message==="calendar_slot_occupied")return reply(409,{error:"calendar_slot_occupied"});
    return reply(503,{error:"calendar_unavailable"});
  }
  finally{active--;}
}
