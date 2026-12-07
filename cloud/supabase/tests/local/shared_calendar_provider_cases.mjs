import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {registerFeed,runFeed} from '../../../web/lib/server/sharedCalendarStore.ts';

export async function testProviders({sql,call,u,c,d}){
 const email='invitee@qa.example', organizer='organizer@qa.example';
 const add=(id,address)=>sql(`insert into public.contact_emails(user_id,contact_id,email,normalized_email) values('${u}','${id}','${address}','${address}')`);
 add(c,email);add(d,organizer);
 const keys={current:{version:1,encryption:randomBytes(32),fingerprint:randomBytes(32)},byVersion:()=>keys.current.encryption};
 const db=async(op,body)=>call(op,body);
 const records=()=>call('manager_list',{after:0}).rows;
 const participants=id=>sql(`select contact_id from public.interaction_participants where interaction_id=(select interaction_id from shared_calendar_v1.projection where owner_id='${u}' and event_id='${id}') order by contact_id`);
 for(const provider of (process.argv.includes('--outlook-only')?['Outlook']:['Outlook','Apple'])){
   const apple=provider==='Apple', title='Fixture '+provider;
   const link=apple?'webcal://p01-caldav.icloud.com/published/2/synthetic':'https://outlook.live.com/owa/calendar/synthetic/calendar.ics';
   const body=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//QA//EN','X-WR-CALNAME:'+title,
    ...(!apple?['BEGIN:VTIMEZONE','TZID:Pacific SA Standard Time','BEGIN:STANDARD','DTSTART:19700101T000000',
      'TZOFFSETFROM:-0400','TZOFFSETTO:-0400','END:STANDARD','END:VTIMEZONE']:[]),'BEGIN:VEVENT','UID:fixture-'+provider,'SUMMARY:'+title,
    ...(apple?['DTSTART;TZID=America/New_York:20990715T090000','ORGANIZER;CN=Organizer:mailto:'+organizer,
      'ATTENDEE;CN="Invited Person";PARTSTAT=ACCEPTED:mailto:'+email.toUpperCase()]:
      ['DTSTART;TZID="Pacific SA Standard Time":20990715T090000','DESCRIPTION:Contact '+email]),'END:VEVENT','END:VCALENDAR'].join('\r\n');
   const {id}=await registerFeed(db,u,link,keys,true);
   const result=await runFeed(db,u,id,keys,async url=>{assert.equal(url.protocol,'https:');assert.equal(url.hostname,new URL(link).hostname);return body;});
   assert.equal(result.name,title);assert.equal(result.identifiedGuests,apple?1:0);
   const lines=records().filter(l=>l.title===title);assert.equal(lines.length,1);
   const [line]=lines;assert.equal(line.guest_key,apple?email:'');
   assert.equal(line.sources.some(s=>s.provider===provider),true);
   assert.equal(sql(`select starts_at=timestamptz '2099-07-15 13:00Z' from shared_calendar_v1.observation where event_id='${line.event_id}'`),'t');
   const args={event:line.event_id,guest:line.guest_key,revision:line.revision,evidence:line.evidence};
   if(apple){
     assert.deepEqual(line.links.map(l=>[l.id,l.backed]),[[c,true]]);
     assert.equal(participants(line.event_id),c);
     console.log('PASS iCloud fixture: webcal to HTTPS, inherited name, TZID, exact ATTENDEE link and projection, organizer not treated as invitee.');
   }else{
     assert.equal(line.links.length,0);assert.equal(participants(line.event_id),'');
     const options=call('manager_options',{...args,contact:d}).options;assert.ok(options.some(o=>o.email===email));
     call('manager_edit',{...args,contact:c,intent:'link'});
     assert.deepEqual(records().find(l=>l.event_id===line.event_id).links.map(l=>[l.id,l.backed]),[[c,false]]);
     assert.equal(participants(line.event_id),c);
     const src=call('source_list',{}).calendars.find(r=>r.id===id);
     call('source_edit',{source:id,action:'unlink',generation:src.generation,revision:src.revision});
     console.log('PASS Outlook fixture: published ICS, inherited name, one unidentified invitee; DESCRIPTION not an automatic link; explicit manual link projects.');
   }
 }
}
