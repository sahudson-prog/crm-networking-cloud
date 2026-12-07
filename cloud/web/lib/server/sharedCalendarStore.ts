// Only the authenticated server adapter supplies the owner's bound operation port.
import { createHash, randomUUID } from "node:crypto";
import { calendarLinkFormat } from "../calendarLinkFormat.ts";
import { openFeed, readAndReconcile, sealFeed, type ReadTicket } from "./sharedCalendarFeed.ts";

export type ManualPort = <T>(operation:"audience_status"|"connect"|"claim"|"apply"|"rewrap"|"manager_status"|"manager_list"|"manager_save"|"manager_edit"|"manager_options"|"removal_scope"|"source_hint"|"source_edit"|"source_list"|"profile_lines"|"claim_due"|"claim_active"|"read_error", data:object)=>Promise<T>;
type SealingKey = Parameters<typeof sealFeed>[2];
export type CalendarKeys = {current:SealingKey; byVersion:(version:number)=>Buffer};
export function calendarKeys(raw:string|undefined,hmac:string|undefined,expectedFingerprintKeyHash:string|undefined):CalendarKeys {
  function key(value:unknown) {
    if(typeof value!=="string"||!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw Error();
    const k=Buffer.from(value,"base64"); if(k.length!==32||k.toString("base64")!==value) throw Error(); return k;
  }
  try {
    const {active,keys}=JSON.parse(raw??""); const fingerprint=key(hmac);
    if(createHash("sha256").update(fingerprint).digest("hex")!==expectedFingerprintKeyHash)throw Error();
    if(!Number.isInteger(active)||active<1||active>2147483647||!keys||Array.isArray(keys))throw Error();
    const map=new Map<number,Buffer>(),seen=new Set([fingerprint.toString("base64")]);
    for(const [v,s] of Object.entries(keys)){
      if(!/^[1-9]\d*$/.test(v)||Number(v)>2147483647||seen.has(String(s)))throw Error();
      map.set(Number(v),key(s));seen.add(String(s));
    }
    const byVersion=(v:number)=>{const k=map.get(v);if(!k)throw Error("calendar_key_unavailable");return k;};
    return {current:{version:active,encryption:byVersion(active),fingerprint},byVersion};
  }catch{throw Error("calendar_keys_invalid");}
}
export async function registerFeed(db:ManualPort,owner:string,link:string,keys:CalendarKeys,lifecycle=false) {
  let source:string=randomUUID(), sealed=sealFeed(link,{owner,source},keys.current);
  if(lifecycle){const hint=await db<{source:string|null}>("source_hint",{fingerprint:sealed.fingerprint});
    if(hint.source){source=hint.source;sealed=sealFeed(link,{owner,source},keys.current);}}
  return db<{id:string}>("connect",{source,provider:calendarLinkFormat(link).provider,...sealed});
}
export async function runFeed(db:ManualPort,owner:string,source:string,keys:CalendarKeys,
  download?:Parameters<typeof readAndReconcile>[4], mode?:"manual"|"entry") {
  const run=randomUUID(),ctx={owner,source};
  const row=await db<{generation:number;revision:number;history:ReadTicket["history"];version:number;ciphertext:string;fingerprint:string;skipped?:boolean}>(mode==="entry"?"claim_due":mode==="manual"?"claim_active":"claim",{source,run});
  if(row.skipped)return {skipped:true};
  try{
  const k=keys.byVersion(row.version);
  const url=openFeed(row,ctx,k);
  const sealed=sealFeed(url.href,ctx,keys.current);
  if(sealed.fingerprint!==row.fingerprint||row.version>keys.current.version)throw Error("calendar_key_conflict");
  if(row.version!==keys.current.version)await db("rewrap",{source,...sealed,oldVersion:row.version,oldCiphertext:row.ciphertext});
  const ticket={...ctx,run,generation:row.generation,expectedRevision:row.revision,history:row.history};
  return await readAndReconcile(ticket,row,k,async(_,snapshot)=>{
    const receipt=await db<{revision:number;changes?:number;changedEvents?:string[]}>("apply",{source,run,generation:row.generation,revision:row.revision,history:row.history,snapshot});
    if(receipt?.revision!==row.revision+1)throw Error("calendar_receipt_invalid");
    // Feed counts, not counts of new database rows: the SQL writer also applies the history window.
    const individual=snapshot.events.filter(e=>!e.recurring && !e.cancelled);
    return {revision:receipt.revision,...(receipt.changes===undefined?{}:{changes:receipt.changes,changedEvents:receipt.changedEvents}),name:snapshot.name,individualEvents:individual.length,
      identifiedGuests:individual.reduce((n,event)=>n+event.guests.length,0),
      excludedSeries:snapshot.events.filter(e=>e.recurring).length};
  },download);
  }catch(error){
    if(mode)await db("read_error",{source,run,generation:row.generation}).catch(()=>{});
    throw error;
  }
}
export function replacement(link:string,owner:string,source:string,keys:CalendarKeys){
  return {provider:calendarLinkFormat(link).provider,...sealFeed(link,{owner,source},keys.current)};
}
