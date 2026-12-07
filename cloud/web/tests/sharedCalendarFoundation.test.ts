import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parseIcsCalendar,readSharedCalendarSnapshot as read } from "../lib/icsImport.ts";
import { openFeed,pinnedAddress,readAndReconcile,sealFeed } from "../lib/server/sharedCalendarFeed.ts";

const wrap=(...items:string[])=>["BEGIN:VCALENDAR","VERSION:2.0","X-WR-CALNAME:Networking",...items,"END:VCALENDAR"].join("\r\n");
const item=(...props:string[])=>["BEGIN:VEVENT","UID:synthetic-1","SUMMARY:Conversación",...props,"END:VEVENT"].join("\r\n");
const future="DTSTART:20991203T160000Z",guest="ATTENDEE;CN=Invitada:mailto:guest@events.example";
const url="https://calendar.google.com/calendar/ical/test/private-fixture/basic.ics";
const ctx={owner:"fixture",source:"calendar"},keys={version:1,encryption:randomBytes(32),fingerprint:randomBytes(32)};

test("Google, iCloud y archivo conservan invitados; Outlook no inventa participantes",()=>{
 for(const method of ["PRODID:Google","PRODID:iCloud","PRODID:Archivo"]) {
  const e=read(wrap(method,item(future,"ORGANIZER:mailto:owner@events.example",guest)));
  assert.equal(e.name,"Networking");assert.equal(e.events[0].guests[0].email,"guest@events.example");assert.match(e.events[0].start!,/^2099/);
 }
 assert.deepEqual(read(wrap(item(future,"DESCRIPTION:guest@events.example"))).events[0].guests,[]);
});
test("enriquecimiento: DESCRIPTION solo aporta opciones explícitas, sin almacenar el texto",()=>{
 const event=read(wrap(item(future,guest,"DESCRIPTION:Prueba OP@red.example y op@red.example"))).events[0];
 assert.deepEqual(event.descriptionEmails,["op@red.example"]);
 assert.deepEqual(event.guests.map(g=>g.email),["guest@events.example"]);
 assert.ok(!JSON.stringify(event).includes("Prueba OP"));
});
test("mismo decodificador ante exportaciones de los tres proveedores",()=>{
 for(const provider of ["google","outlook","apple"]) {
   const file=readFileSync(new URL("./fixtures/ics/"+provider+".ics",import.meta.url),"utf8");
   const legacy=parseIcsCalendar(file), snap=read(file);
   assert.deepEqual(snap.events.map(e=>e.uid),legacy.events.map(e=>e.uid));
   assert.deepEqual(snap.events.map(e=>e.guests.map(g=>g.email)),legacy.events.map(e=>e.attendees.map(g=>g.email)));
 }
});
test("serie y excepciones sin expansión; día completo y horas dudosas",()=>{
 const series=wrap(item(future,"RRULE:FREQ=WEEKLY",guest),item(future,"RECURRENCE-ID:20991204T160000Z","ATTENDEE:mailto:other@events.example"));
 const [s]=read(series).events;assert.ok(s.recurring);assert.equal(s.guests.length,2);assert.equal(s.start,null);
 assert.equal(parseIcsCalendar(series).counts.recurrent,2);
 assert.equal(read(wrap(item("DTSTART;VALUE=DATE:20261201"))).excludedAllDay,1);
 for(const date of ["DTSTART:20301103T013000","DTSTART;TZID=America/New_York:20301103T013000","DTSTART;TZID=Unknown/X:20301103T013000"])
   assert.equal(read(wrap(item(date))).events[0].start,null);
 const invalidEnd=read(wrap(item(future,"DTEND:20990101T160000Z"))).events[0];assert.equal(invalidEnd.timeReliable,false);
 assert.equal(read(wrap(item(future,"DTEND:20991203T170000Z"))).events[0].end,"2099-12-03T17:00:00.000Z");
 assert.equal(read(wrap(item("STATUS:CANCELLED"))).events[0].cancelled,true);assert.deepEqual(read(wrap()).events,[]);
 assert.throws(()=>read(wrap(item(future)).replace("END:VCALENDAR","")));
});
test("Outlook Windows TZID needs corroboration from VTIMEZONE and an unambiguous IANA instant",()=>{
 const ms=readFileSync(new URL("./fixtures/ics/outlook.ics",import.meta.url),"utf8");
 const get=(ics:string)=>read(ics).events[0];
 assert.equal(get(ms).start,"2026-06-10T15:30:00.000Z");
 for(const wall of ["20261101T013000","20260308T023000"]){
   assert.equal(get(ms.replace("20260610T083000",wall)).start,null);
 }
 assert.equal(get(ms.replace(/BEGIN:VTIMEZONE[\s\S]*?END:VTIMEZONE/,"")).start,null);
 assert.equal(get(ms.replaceAll("Pacific Standard Time","Unverified Custom Zone")).start,null);
 const chile=ms.replaceAll("Pacific Standard Time","Pacific SA Standard Time")
   .replace(/BEGIN:STANDARD[\s\S]*?END:DAYLIGHT/,["BEGIN:STANDARD","DTSTART:19700101T000000",
    "TZOFFSETFROM:-0400","TZOFFSETTO:-0400","END:STANDARD"].join("\r\n"));
 assert.equal(get(chile).start,"2026-06-10T12:30:00.000Z");
 assert.equal(get(chile.replaceAll("-0400","-0300")).timeReliable,false);
});
test("cifrado autenticado por fuente y usuario, huella independiente del nonce",()=>{
 const a=sealFeed(url,ctx,keys),b=sealFeed(url,ctx,keys);assert.notEqual(a.ciphertext,b.ciphertext);assert.equal(a.fingerprint,b.fingerprint);
 assert.equal(openFeed(a,ctx,keys.encryption).href,url);
 for(const bad of [{...ctx,owner:"other"},{...ctx,source:"other"}])assert.throws(()=>openFeed(a,bad,keys.encryption));
 assert.throws(()=>openFeed({...a,version:2},ctx,keys.encryption));
 assert.notEqual(sealFeed(url,{...ctx,owner:"other"},keys).fingerprint,a.fingerprint);
});
test("validación de destino antes del transporte, sin usar red",()=>{
 for(const bad of ["https://outlook.live.com.invalid/owa/calendar/a/test.ics",url+"?secret",url.replace("https","http"),"https://127.0.0.1/calendar.ics"])
   assert.throws(()=>sealFeed(bad,ctx,keys));
 assert.equal(pinnedAddress(["1.1.1.1"]),"1.1.1.1");
 for(const ip of ["127.0.0.1","10.0.0.1","169.254.169.254","::1","224.0.0.1"])assert.throws(()=>pinnedAddress(["1.1.1.1",ip]));
});
test("lectura común entrega una instantánea completa o no llama al escritor",async()=>{
 const ticket={...ctx,run:"run",generation:1,expectedRevision:0,history:{cycle_id:"test",context:"test",revision:1,max_months:6,timezone:"UTC",effective_start:"2026-01-01T00:00:00Z"}};
 const sealed=sealFeed(url,ctx,keys);let calls=0;
 const commit=async()=>{calls++;};
 await readAndReconcile(ticket,sealed,keys.encryption,commit,async()=>wrap(item(future,guest)));
 await assert.rejects(readAndReconcile(ticket,sealed,keys.encryption,commit,async()=>"incomplete"));
 assert.equal(calls,1);
});
