import {writeFile} from "node:fs/promises";
import {join} from "node:path";

// The detached DEV launcher discards stderr. Keep only the last classified failure,
// in the ignored Next build directory. Never retain an upstream error or request.
export type ReadFailure={
 stage:"download"|"parse"|"keys"|"receipt"|"database"|"unknown";
 reason?:string;
 operation?:string;
 frames?:string[];
};
export function classifiedError(message:string,failure:ReadFailure){
 return Object.assign(new Error(message),{calendarFailure:failure});
}
const reasons=["timeout","query_cancelled","lock","ambiguous_column","undefined_column","undefined_function","unique","foreign_key","not_null","denied","invalid_text","cardinality","conflict_target","invalid_parameter","database","CAL_BUSY_OR_STALE","CAL_STALE","CAL_HISTORY_REQUIRED","CAL_REPLAY_MISMATCH","CAL_IDENTITY_CONFLICT","CAL_LIMIT","CAL_INVALID_EVENT","CAL_INVALID","CAL_DENIED","CAL_RUN_REQUIRED","CAL_KEY_CONFLICT"] as const;
const operations=["claim_due","claim_active","claim","apply","rewrap"];
const routines=["apply_snapshot","core_request","manual_request","manager_request_05","source_content","ensure_fallback","prepare_history","refresh_projection","flush_matches","queue_match","calendar_addresses","require_engine","lifecycle_actor","claim_read"];
const safeFrame=(value:string)=>routines.some(r=>value.split(":")[0]===r)&&/^[a-z_0-9]+:[0-9]{1,5}$/.test(value);
export function databaseFailure(error:unknown,operation?:string):ReadFailure{
 const {code,message,where}=(error??{}) as {code?:string;message?:string;where?:string};
 const frames=typeof where==="string"?Array.from(where.matchAll(/^PL\/pgSQL function (?:shared_calendar_v1\.)?([a-z_0-9]+)\([^\n)]*\) line (\d{1,5})\b/gm),m=>m[1]+":"+m[2]).filter(safeFrame).slice(0,8):[];
 const states:Record<string,string>={"57014":message==="canceling statement due to statement timeout"?"timeout":"query_cancelled","55P03":"lock","42702":"ambiguous_column","42703":"undefined_column","42883":"undefined_function","23505":"unique","23503":"foreign_key","23502":"not_null","42501":"denied","22P02":"invalid_text","21000":"cardinality","42P10":"conflict_target","22023":"invalid_parameter"};
 return {stage:"database",reason:reasons.find(r=>r===message&&r.startsWith("CAL_"))??(code && Object.hasOwn(states,code)?states[code]:"database"),...(operation&&operations.includes(operation)?{operation}:{}),...(frames.length?{frames}:{})};
}
export function safeFailure(error:unknown):ReadFailure{
 const e=error as {message?:string;calendarFailure?:ReadFailure}|null;
 const f=e?.calendarFailure;
 if(f && ["download","parse","database"].includes(f.stage))return {stage:f.stage,reason:reasons.find(r=>r===f.reason),
   ...(f.operation&&operations.includes(f.operation)?{operation:f.operation}:{}),
   ...(Array.isArray(f.frames)&&f.frames.length?{frames:f.frames.filter(s=>typeof s==="string"&&safeFrame(s)).slice(0,8)}:{})};
 return {stage:e?.message==="calendar_receipt_invalid"?"receipt":["calendar_secret_invalid","calendar_key_conflict","calendar_key_unavailable"].some(k=>k===e?.message)?"keys":"unknown"};
}
export async function recordReadFailure(error:unknown){
 if(process.env.NODE_ENV!=="development"||process.env.NEXT_PUBLIC_SUPABASE_URL!=="https://wwlbxrdnrojqkhdxkzdx.supabase.co")return;
 await writeFile(join(process.cwd(),".next","dev","logs","calendar-last-failure.json"),
   JSON.stringify({at:new Date().toISOString(),...safeFailure(error)}),{mode:0o600}).catch(()=>{});
}
