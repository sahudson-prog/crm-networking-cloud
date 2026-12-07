// Server-side only: no public route, browser transport, service-role key or scheduler.
import {classifiedError} from "./calendarReadDiagnostic.ts";
import { BlockList, isIPv4 } from "node:net";
import { resolve4 } from "node:dns/promises";
import { request } from "node:https";
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { calendarLinkFormat } from "../calendarLinkFormat.ts";
import { MAX_ICS_FILE_BYTES, readSharedCalendarSnapshot } from "../icsImport.ts";

function canonical(link: string) {
  if (link.length > 4096 || /[\\\s\x00-\x1f]/.test(link) || calendarLinkFormat(link).status !== "recognized")
    throw new Error("calendar_url_invalid");
  const u = new URL(link.replace(/^webcal:/i,"https:"));
  if (u.search || /%(?:00|0a|0d|2f|5c)/i.test(u.pathname)) throw new Error("calendar_url_invalid");
  return u;
}
export type SecretContext = { owner: string; source: string };
type Keys = { version: number; encryption: Buffer; fingerprint: Buffer };
const aad = (ctx: SecretContext, version: number) => Buffer.from(JSON.stringify(["shared-calendar",ctx.owner,ctx.source,version]));
export function sealFeed(link: string, ctx: SecretContext, keys: Keys) {
  if (keys.encryption.length!==32 || keys.fingerprint.length!==32 || keys.encryption.equals(keys.fingerprint) || !Number.isSafeInteger(keys.version) || keys.version<1) throw new Error("calendar_keys_invalid");
  const url = canonical(link).href;
  const iv = randomBytes(12), cipher=createCipheriv("aes-256-gcm",keys.encryption,iv);
  cipher.setAAD(aad(ctx,keys.version));
  const body=Buffer.concat([cipher.update(url,"utf8"),cipher.final()]);
  return { version:keys.version, ciphertext:Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64"),
    fingerprint:createHmac("sha256",keys.fingerprint).update(JSON.stringify([ctx.owner,url])).digest("hex") };
}
export function openFeed(secret: {version:number; ciphertext:string}, ctx:SecretContext, key:Buffer) {
  try {
    const data=Buffer.from(secret.ciphertext,"base64");
    const d=createDecipheriv("aes-256-gcm",key,data.subarray(0,12));
    d.setAAD(aad(ctx,secret.version)); d.setAuthTag(data.subarray(12,28));
    return canonical(Buffer.concat([d.update(data.subarray(28)),d.final()]).toString("utf8"));
  } catch {throw new Error("calendar_secret_invalid");}
}

// IPv4-only by design; deny special-use space. Resolve once, connect to the chosen IP,
// but retain the allowed host for HTTP Host, TLS SNI and certificate verification.
const blocked = new BlockList();
for(const [net,prefix] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
  ["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],
  ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]
] as const) blocked.addSubnet(net,prefix,"ipv4");
export function pinnedAddress(addresses: string[]) {
  if (!addresses.length || addresses.some(ip=>!isIPv4(ip)||blocked.check(ip,"ipv4"))) throw new Error("calendar_destination_denied");
  return addresses[0];
}
export async function fetchFeed(url: URL) {
  const u=canonical(url.href), signal=AbortSignal.timeout(15000);
  try {
    const addresses = await Promise.race([resolve4(u.hostname),new Promise<never>((_,reject)=>signal.addEventListener("abort",()=>reject(new Error()),{once:true}))]);
    const ip=pinnedAddress(addresses);
    return await new Promise<string>((resolve,reject)=>{
      const req=request({hostname:ip, port:443, servername:u.hostname, rejectUnauthorized:true, path:u.pathname,
        agent:false, signal, headers:{Host:u.hostname,Accept:"text/calendar","Accept-Encoding":"identity"}},res=>{
        if(res.statusCode!==200 || (res.headers["content-encoding"] && res.headers["content-encoding"]!=="identity")
          || Number(res.headers["content-length"]??0)>MAX_ICS_FILE_BYTES) {res.destroy();reject(new Error());return;}
        const chunks:Buffer[]=[];let size=0;
        res.on("error",reject);res.on("aborted",()=>reject(new Error()));
        res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_ICS_FILE_BYTES){res.destroy();reject(new Error());}else chunks.push(chunk);});
        res.on("end",()=>{try {if(!res.complete)throw new Error();resolve(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));}catch{reject(new Error());}});
      });req.on("error",reject);req.end();
    });
  } catch {throw new Error("calendar_read_failed");}
}

export type FeedSnapshot = ReturnType<typeof readSharedCalendarSnapshot>;
export type ReadTicket = SecretContext & { run:string; generation:number; expectedRevision:number;
  history: {cycle_id:string; context:string; effective_start:string; revision:number; timezone:string; max_months:number} };
export async function readAndReconcile<T>(ticket: ReadTicket, secret: Parameters<typeof openFeed>[0], key:Buffer,
  commit:(ticket:ReadTicket,snapshot:FeedSnapshot)=>Promise<T>, download=fetchFeed) {
  const url=openFeed(secret,ticket,key);
  let snapshot: FeedSnapshot;
  let stage:"download"|"parse"="download";
  try { const body=await download(url); stage="parse";snapshot=readSharedCalendarSnapshot(body); }
  catch {
    throw classifiedError("calendar_snapshot_failed",{stage});
  }
  // The internal SQL writer checks the ticket, current history context and cutoff under lock.
  return commit(ticket,snapshot);
}
