// Optional live QA. The published test link arrives only on stdin. No database or logging of the feed.
import {randomBytes, randomUUID} from 'node:crypto';
import {calendarLinkFormat} from '../../../lib/calendarLinkFormat.ts';
import {registerFeed,runFeed} from '../../../lib/server/sharedCalendarStore.ts';
import {safeFailure} from '../../../lib/server/calendarReadDiagnostic.ts';
import {fetchFeed} from '../../../lib/server/sharedCalendarFeed.ts';
import ICAL from 'ical.js';

async function check(provider){
 if(!['Outlook','Apple'].includes(provider))throw Error();
 let link='';for await(const chunk of process.stdin){link+=chunk;if(link.length>4096)throw Error();}
 link=link.trim();
 if(calendarLinkFormat(link).provider!==provider)throw Error('format');
 const owner=randomUUID(),current={version:1,encryption:randomBytes(32),fingerprint:randomBytes(32)};
 let sealed,counts;
 const db=async(op,p)=>{
   if(op==='source_hint')return {source:null};
   if(op==='connect'){sealed=p;return {id:p.source};}
   if(op==='claim')return {...sealed,generation:1,revision:0,history:{}};
   if(op!=='apply'||counts)throw Error();
   const items=p.snapshot.events.filter(e=>!e.cancelled&&!e.recurring);
   counts={individual:items.length,structured:items.filter(e=>e.guests.length>0).length,
    organizer:items.filter(e=>e.organizer).length,descriptionOnly:items.filter(e=>!e.guests.length&&e.descriptionEmails.length>0).length,
    noTrustedStart:items.filter(e=>!e.timeReliable).length};
   return {revision:1};
 };
 const keys={current,byVersion:()=>current.encryption};
 const {id}=await registerFeed(db,owner,link,keys,true);link='';
 const result=await runFeed(db,owner,id,keys,async url=>{
   const body=await fetchFeed(url);
   if(process.argv.includes('--time-shape')){
     const cal=new ICAL.Component(ICAL.parse(body)),known=new Set(JSON.parse(process.env.QA_WINDOWS_ZONE_IDS||'[]'));
     const shapes=cal.getAllSubcomponents('vevent').flatMap(e=>['dtstart','dtend'].map(field=>{
       const p=e.getFirstProperty(field),tz=p?.getFirstParameter('tzid');
       return JSON.stringify({field,tz:known.has(tz)?tz:tz?'other':'none',embedded:!!tz&&!!cal.getTimeZoneByID(tz),utc:p?.getFirstValue()?.zone?.tzid==='UTC'});
     }));
     console.log('Time shape: '+[...new Set(shapes)].join(' '));
   }
   return body;
 });
 console.log(JSON.stringify({provider,read:'PASS',persisted:false,named:!!result.name,...counts}));
}
check(process.argv[2]).catch(e=>{console.error('STOP: '+(e.message==='format'?'unrecognized provider format':safeFailure(e).stage));process.exitCode=1;});
