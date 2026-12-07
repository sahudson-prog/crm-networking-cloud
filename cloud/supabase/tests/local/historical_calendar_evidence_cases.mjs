import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

// Exercise only 004. Every event and address below is generated inside the isolated local cluster.
export function testHistorical({sql,file,call,equal,denied,u,c,d,x,g}){
 const pre='preflight/202612030004_preflight_historical_participants.sql',mig='migrations/202612030004_historical_participants.sql',ver='verifiers/202612030004_verify_historical_participants.sql';
 const notes='synthetic note', cases=[], ids=[], setup=[];
 const org={email:g,commonName:null}, att=(role)=>({email:g,role});
 function event(tag,{ics=false,role=null,snapshot=null,onInteraction=false,positive=false,sibling=false,proof='',type='calendar',foreign=false,address=g}={}){
  const i=randomUUID(),s=randomUUID(),p=randomUUID(),provider=ics?'icalendar':'google',meta=snapshot?JSON.stringify({ics_import:snapshot}):'{}';
  setup.push(`insert into public.interactions(id,user_id,provider,provider_event_id,interaction_type,subject,occurred_at,user_notes_raw,metadata)
   values('${i}','${u}','${provider}','${tag}','${type}','${tag}',${tag==='v2-FROM'?"timestamptz '2026-12-01T00:00:00Z'":"now()"},'${notes}','${onInteraction?meta:'{}'}');
   insert into public.external_interaction_sources(id,user_id,interaction_id,provider,source_service,external_object_type,external_id,metadata)
   values('${s}','${u}','${i}','${provider}','${foreign?'gmail':ics?'ics_import':'calendar'}','${foreign?'email_message':'calendar_event'}','${tag}','${onInteraction?'{}':meta}');`);
  if(role)setup.push(`insert into public.interaction_participants(id,user_id,interaction_id,contact_id,email_identity,role) values('${p}','${u}','${i}','${c}','${address}','${role}');`);
  if(sibling)setup.push(`insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id) values('${u}','${i}','google','gmail','email_message','mail-${tag}');`);
  if(proof)setup.push(`insert into public.calendar_participant_provenance_v1 select id,'${s}',${proof==='valid'?'md5(jsonb_build_array(id,contact_id,email_identity,role)::text)':"repeat('0',32)"} from public.interaction_participants where id='${p}';`);
  cases.push({tag,positive,i,s,p:role?p:null});ids.push(i);
 }
 for(const role of ['TO',' FROM ','MATCH','CC','BCC','MANUAL','UNKNOWN'])event('v2-'+role.trim(),{role,positive:['TO',' FROM '].includes(role)});
 event('ambiguous',{role:'FROM',sibling:true});event('proof',{role:'FROM',sibling:true,proof:'valid',positive:true});event('stale-proof',{role:'FROM',proof:'stale'});
 event('mail-source',{role:'FROM',foreign:true,type:'email'});event('wrong-type',{role:'FROM',type:'email'});
 for(const role of ['ORGANIZER','ATTENDEE','REQ-PARTICIPANT','OPT-PARTICIPANT','CHAIR','NON-PARTICIPANT','TO','MATCH','FROM','X-CUSTOM'])
   event('ics-'+role,{ics:true,role,positive:!['MATCH','FROM','X-CUSTOM'].includes(role)});
 event('snapshot-org',{ics:true,snapshot:{organizer:org},positive:true});
 event('interaction-org',{ics:true,onInteraction:true,snapshot:{organizer:org},positive:true});
 event('custom-attendee',{ics:true,snapshot:{attendees:[att('X-CUSTOM')]},positive:true});
 event('both',{ics:true,role:'ORGANIZER',snapshot:{organizer:org,attendees:[att('REQ-PARTICIPANT')]},positive:true});
 event('authoritative-empty',{ics:true,role:'ATTENDEE',snapshot:{attendees:[]}});
 event('foreign-snapshot',{snapshot:{organizer:org}});
 event('mixed-ics',{ics:true,sibling:true,role:'ORGANIZER'});
 event('self',{role:'FROM',address:u+'@example.invalid'});
 sql(setup.join('\n'));sql(`insert into public.contact_emails(user_id,contact_id,email,normalized_email) select '${u}',v,'${g}','${g}' from unnest(array['${c}','${x}']::uuid[]) v;`);
 const rows=()=>call('manager_list',{after:0}).rows, find=(rs,tag,key=g)=>rs.find(l=>l.title===tag&&l.guest_key===key);
 const edit=(l,intent,contact=null)=>call('manager_edit',{event:l.event_id,guest:l.guest_key,revision:l.revision,evidence:l.evidence,contact,intent});
 let rs=rows();const old=find(rs,'v2-FROM');equal(old.links[0].backed,false);
 edit(old,'toggle');edit(find(rs,'ics-ORGANIZER'),'link',d);
 const blank=find(rs,'snapshot-org','');edit(blank,'toggle');
 equal(JSON.parse(sql(file(pre))).installation_state,'003_intact');denied(()=>sql(file(mig)),/historical decision requires review/);
 equal(sql("select to_regclass('shared_calendar_v1.historical_participant_emails') is null"),'t');
 edit(find(rows(),'snapshot-org',''),'toggle');sql(file(mig));equal(sql(file(ver)),'PASS|NOT CONFIRMED: no unique line');
 rs=rows();
 for(const {tag,positive,i,p} of cases){
  const ls=rs.filter(l=>l.title===tag&&l.guest_key===g);assert.ok(ls.length<=1,tag);
  assert.deepEqual((ls[0]?.links??[]).filter(l=>l.backed).map(l=>l.id).sort(),positive?[c,x].sort():[],tag);
  if(tag==='self'||tag==='mail-source')assert.equal(rs.some(l=>l.title===tag&&l.guest_key.includes('@')),false,tag);
 }
 const locked=find(rs,'v2-FROM');equal(locked.omitted,true);equal(locked.event_id,old.event_id);equal(locked.import_order,old.import_order);
 denied(()=>edit(locked,'unlink'),/EMAIL_BACKED/);denied(()=>edit(locked,'link',d),/EMAIL_BACKED/);
 edit(locked,'toggle');denied(()=>edit(find(rows(),'v2-FROM'),'unlink'),/EMAIL_BACKED/);
 const independent=find(rs,'ics-ORGANIZER');equal(independent.links[0],{id:d,backed:false});edit(independent,'unlink');
 equal(find(rows(),'ics-ORGANIZER').links.length,2);
 const inList=xs=>xs.map(v=>"'"+v+"'").join(',');
 equal(Number(sql(`select count(*) from public.interactions where id in (${inList(ids)}) and user_notes_raw='${notes}'`)),ids.length);
 const pids=cases.map(o=>o.p).filter(Boolean);equal(Number(sql(`select count(*) from public.interaction_participants where id in (${inList(pids)})`)),pids.length);
 const participants=sql("select count(*) from public.interaction_participants");rows();equal(sql("select count(*) from public.interaction_participants"),participants);
 equal(sql(`select count(*) from public.interaction_participants where interaction_id='${cases.find(o=>o.tag==='v2-FROM').i}' and contact_id='${x}'`),'1');
 equal(sql(file(ver)),'PASS|PASS');
 console.log('PASS: '+cases.length+' historical variants; guarded rollback, exact links, edit rejection, omission, independent manual decision, stable IDs/notes and participants.');
}
