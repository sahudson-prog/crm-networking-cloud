import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {calendarKeys,registerFeed,runFeed,type ManualPort} from "../lib/server/sharedCalendarStore.ts";
import {openFeed} from "../lib/server/sharedCalendarFeed.ts";

test("two reads acknowledge the committed revisions, inherit the name and omit recurring guests from single-event counts",async()=>{
 const owner="tester", url="https://calendar.google.com/calendar/ical/test/private-test/basic.ics";
 let stored:Record<string,any>={},revision=0;
 const db:ManualPort=async<T>(op:string,data:object)=>{
   const p=data as Record<string,any>;
   if(op==="connect"){stored=p;return {id:p.source} as T;}
   if(op==="claim")return {...stored,generation:1,revision,history:{}} as T;
   assert.equal(op,"apply");assert.equal(p.revision,revision);return {revision:++revision} as T;
 };
 const event=(uid:string,repeat=false)=>["BEGIN:VEVENT","UID:"+uid,"DTSTART:20261202T120000Z","ATTENDEE:mailto:test@example.org",
   ...(repeat?["RRULE:FREQ=WEEKLY"]:[]),"END:VEVENT"];
 const ics=["BEGIN:VCALENDAR","VERSION:2.0","X-WR-CALNAME:Agenda de prueba",...event("single"),...event("series",true),"END:VCALENDAR"].join("\r\n");
 const {id}=await registerFeed(db,owner,url,keys(1));
 for(const revision of [1,2]) assert.deepEqual(await runFeed(db,owner,id,keys(1),async()=>ics),
   {revision,name:"Agenda de prueba",individualEvents:1,identifiedGuests:1,excludedSeries:1});
});

const one=randomBytes(32),two=randomBytes(32),h=randomBytes(32),hash=createHash("sha256").update(h).digest("hex");
const ring=(active:number)=>JSON.stringify({active,keys:{1:one.toString("base64"),2:two.toString("base64")}});
const keys=(v:number)=>calendarKeys(ring(v),h.toString("base64"),hash);
test("custody: fail closed on missing old key, wrong fingerprint key, invalid version or reused material",()=>{
 assert.throws(()=>keys(2).byVersion(3));assert.throws(()=>keys(3));assert.throws(()=>calendarKeys(ring(2),two.toString('base64'),hash));
 assert.throws(()=>calendarKeys(ring(2),one.toString('base64'),createHash('sha256').update(one).digest('hex')));
});
test("manual connect/read, rotation keeps identity, failed download never applies",async()=>{
 const url="https://calendar.google.com/calendar/ical/test/private-test/basic.ics",owner="fixture";
 let stored:any,count=0,rotated=0;
 const db:ManualPort=async<T>(op:string,input:object)=>{
   const p=input as Record<string,any>;let result:unknown={};
   if(op==="connect"){stored={...p};result={id:p.source};assert.ok(!JSON.stringify(p).includes(url));}
   if(op==="claim")result={...stored,generation:1,revision:0,history:{}};
   if(op==="rewrap"){assert.equal(p.fingerprint,stored.fingerprint);assert.equal(p.oldCiphertext,stored.ciphertext);stored={...stored,...p};rotated++;}
   if(op==="apply")result={revision:++count};
   return result as T;
 };
 const {id}=await registerFeed(db,owner,url,keys(1));
 const summary=await runFeed(db,owner,id,keys(2),async(u)=>{assert.equal(u.href,url);return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR";});
 assert.deepEqual(summary,{revision:1,name:null,individualEvents:0,identifiedGuests:0,excludedSeries:0});
 assert.equal(rotated,1);assert.equal(count,1);assert.equal(openFeed(stored,{owner,source:id},two).href,url);
 await assert.rejects(runFeed(db,owner,id,keys(2),async()=>{throw Error();}));assert.equal(count,1);assert.equal(rotated,1);
});
