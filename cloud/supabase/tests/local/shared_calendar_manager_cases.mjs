import {randomUUID as id} from 'node:crypto';
import {matchingCases} from './shared_calendar_matching_cases.mjs';
import assert from 'node:assert/strict';
export function managerCases({sql,file,request,equal,denied,docker,name}){
 const providers=process.argv.includes('--provider-differences');
 const u=id(),c=id(),d=id(),x=id(),s=id(),e=id(),other=id(),g='guest@example.invalid';
 sql(`insert into public.app_access_allowlist(email_normalized) values('${u}@example.invalid');
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values('${u}','${u}@example.invalid',now(),now(),now());
 update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${u}';
 select public.set_r2b_rollout_gate('test_only','${u}');
 insert into public.user_capability_overrides(user_id,capability_code,override_mode) values('${u}','interactions.sync_calendar','grant');
 grant execute on function public.finalize_google_connected_account_verified(uuid,text,text[]) to service_role;`);
 sql(file('migrations/202612010002_shared_calendar_manual_runtime.sql'));
 sql("alter role cc_calendar_runtime login;revoke execute on function public.calendar_manual_sync_v2(uuid,uuid,text,jsonb) from authenticated;update shared_calendar_v1.gate set v2_retired=true,manual_engine=true");
 request(u,`select public.start_networking_cycle_r2b('${id()}','Fixture',now()-interval '2 days','UTC',null,'none:initial',false,false);`);
 sql(`insert into public.contacts(id,user_id,display_name,networking_write_context) select id,'${u}','Fixture',public.current_networking_context_r2b('${u}') from unnest(array['${c}','${d}','${x}']::uuid[]) id;`);
 if(!providers)sql(`insert into shared_calendar_v1.source(owner_id,id,kind,provider) values('${u}','${s}','feed','Google');
 insert into shared_calendar_v1.event(owner_id,id,identity_key) values('${u}','${e}','fixture');
 insert into shared_calendar_v1.observation(owner_id,source_id,uid,event_id,organizer,title,starts_at,time_reliable,recurring,cancelled)
 values('${u}','${s}','sample','${e}','','Fixture',now(),true,false,false);
 insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values('${u}','${e}','${g}'),('${u}','${e}','second@example.invalid');
 insert into shared_calendar_v1.guest_evidence(owner_id,source_id,event_id,guest_key) select owner_id,'${s}',event_id,guest_key from shared_calendar_v1.guest;`);
 sql(file('preflight/202612020001_preflight_meeting_manager_dev.sql'));sql(file('migrations/202612020001_shared_calendar_manager.sql'));
 const slot=process.argv.includes('--single-calendar-slot');
 const anchor=process.argv.includes('--history-anchor'),historical=providers||slot||process.argv.includes('--source-lifecycle')||anchor||process.argv.includes('--historical-evidence');
 if(!historical)equal(sql(file('verifiers/202612020001_verify_meeting_manager.sql')),'f|t|t');
 const call=(op,p,owner=u)=>JSON.parse(docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','cc_calendar_runtime','-d','postgres'],
 {input:`select shared_calendar_v1.manual_request('${owner}','${op}',convert_from(decode('${Buffer.from(JSON.stringify(p)).toString('base64')}','base64'),'UTF8')::jsonb)`}));
 if(!historical)equal(call('manager_list',{}).disabled,true);
 sql(file('operations/dev/202612020001_enable_meeting_manager.sql'));
 if(historical||process.argv.includes('--matching')){
   docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','supabase_auth_admin','-d','postgres'],
    {input:"create table if not exists auth.identities(user_id uuid,provider text,identity_data jsonb);grant select on auth.identities to postgres;"});
   sql(file('migrations/202612030001_meeting_schedule.sql'));
   if(historical){
    sql(file('migrations/202612030002_calendar_matching.sql'));sql(file('migrations/202612030003_calendar_link_evidence.sql'));
    if(providers||slot){
      sql(file('migrations/202612030004_historical_participants.sql'));sql(file('migrations/202612030005_source_lifecycle.sql'));
      if(providers){
       sql(file('migrations/202612040001_single_calendar_slot.sql'));
       return import('./shared_calendar_provider_cases.mjs').then(({testProviders})=>testProviders({sql,call,u,c,d}));
      }
      return import('./single_calendar_slot_cases.mjs').then(({testSlot})=>testSlot({sql,file,call,u,s,name}));
    }
    if(process.argv.includes('--source-lifecycle')){
      sql(file('migrations/202612030004_historical_participants.sql'));
      return import('./source_lifecycle_cases.mjs').then(({testSources})=>testSources({sql,file,request,call,u,s,e,c,d,denied}));
    }
    if(anchor)return import('./historical_anchor_cases.mjs').then(({testAnchor})=>testAnchor({sql,file,docker,name,equal,denied}));
    return import('./historical_calendar_evidence_cases.mjs').then(({testHistorical})=>testHistorical({sql,file,call,equal,denied,u,c,d,x,g}));
   }
   return matchingCases({u,c,d,x,s,e,g,sql,file,call,request,denied,equal,name});
 }
 denied(()=>call('manager_list',{},other),/DENIED/);
 const list=()=>call('manager_list',{}).rows,rows=list();equal(rows.length,2);
 const save=(row,contact,omitted=false,extra={})=>call('manager_save',{event:row.event_id,guest:row.guest_key,revision:row.revision,evidence:row.evidence,contact,omitted,...extra});
 equal(save(rows[0],c).revision,1);equal(save(rows[0],d).stale,true);
 const h=sql('select id from public.interactions');sql(`update public.interactions set user_notes_raw='KEEP' where id='${h}';
 insert into public.interaction_participants(user_id,interaction_id,contact_id) values('${u}','${h}','${x}');`);
 save(rows[1],c);save(list()[0],d);
 const count=()=>Number(sql('select count(*) from public.interaction_participants'));equal(count(),3);
 save(list()[1],c,true);equal(count(),2);save(list()[1],c,false);equal(count(),3);
 equal(sql("select id||':'||user_notes_raw from public.interactions"),h+':KEEP');
 sql(`update shared_calendar_v1.observation set recurring=true;select shared_calendar_v1.refresh_projection('${u}','${e}');`);
 equal(count(),1);assert.ok(list().every(l=>l.omitted && l.series));denied(()=>save(list()[0],c),/CAL_SERIES_OMITTED/);
 sql('update shared_calendar_v1.observation set recurring=false');
 const history=id();sql(`insert into public.interactions(id,user_id,interaction_type,subject,occurred_at) values('${history}','${u}','calendar','Fixture',now());
 insert into public.interaction_participants(user_id,interaction_id,contact_id) values('${u}','${history}','${d}');
 insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id)
 values('${u}','${history}','icalendar','ics_import','calendar_event','other');`);
 if(process.argv.includes('--manager-corrections')){
   // The isolated image has auth.users but not GoTrue's linked identity catalog.
   docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','supabase_auth_admin','-d','postgres'],
    {input:"create table if not exists auth.identities(user_id uuid,provider text,identity_data jsonb); grant select,insert on auth.identities to postgres;"});
   const own=u+'@example.invalid',single=id();
   sql(`insert into shared_calendar_v1.event(owner_id,id,identity_key) values('${u}','${single}','only-self');
   insert into shared_calendar_v1.observation(owner_id,source_id,uid,event_id,organizer,title,starts_at,time_reliable,recurring,cancelled)
   values('${u}','${s}','self','${single}','','Self',now(),true,false,false);
   insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values('${u}','${single}','${own}'),('${u}','${e}','${own}');
   insert into shared_calendar_v1.guest_evidence(owner_id,source_id,event_id,guest_key) values('${u}','${s}','${single}','${own}'),('${u}','${s}','${e}','${own}');
   insert into shared_calendar_v1.conflict_resolution(owner_id,event_id,guest_key,target_kind,target_id,target_guest,same_event) values('${u}','${e}','${g}','historical','${history}','','false');
   insert into public.contact_emails(user_id,contact_id,email,normalized_email) values('${u}','${x}','${own}','${own}');
   update public.interactions set user_notes_raw='LEGACY' where id='${history}';`);
   const v2=id(),alias='linked@example.invalid';
   sql(`insert into auth.identities(user_id,provider,identity_data) values('${u}','google',jsonb_build_object('email','${alias}','email_verified',true));
   insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values('${u}','${e}','${alias}');
   insert into shared_calendar_v1.guest_evidence(owner_id,source_id,event_id,guest_key) values('${u}','${s}','${e}','${alias}');
   insert into public.interactions(id,user_id,interaction_type,occurred_at,subject,user_notes_raw) values('${v2}','${u}','calendar',now(),'Legacy','V2KEEP');
   insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id)
   values('${u}','${v2}','google','calendar','calendar_event','legacy');`);
   const oldOwn=list().find(r=>r.guest_key===own && r.event_id===single);
   save(oldOwn,c);const ownHistory=sql(`select interaction_id from shared_calendar_v1.projection where event_id='${single}'`);
   sql(`update public.interactions set user_notes_raw='PRESERVE' where id='${ownHistory}'`);
   sql(file('migrations/202612030001_meeting_schedule.sql'));
   equal(sql(`select count(*) from public.interaction_participants where interaction_id='${ownHistory}'`),'0');
   equal(sql(`select user_notes_raw from public.interactions where id='${ownHistory}'`),'PRESERVE');
   const result=list();assert.ok(result.every(r=>r.guest_key!==own && r.guest_key!==alias && !('conflicts' in r)));
   const blank=result.filter(r=>r.event_id===single);equal(blank.length,1);equal(blank[0].guest_key,'');
   equal(result.filter(r=>r.event_id===e).length,2);
   equal(call('manager_status',{}).pending,result.filter(r=>!r.contact_id&&!r.omitted).length);
   const historical=result.find(r=>r.sources[0].provider==='ICS');assert.ok(historical);equal(historical.contact_id,d);
   denied(()=>save(blank[0],x),/CAL_OWN_CONTACT/);
   equal(save(result.find(r=>r.event_id===e),d).conflicts,undefined);
   const prior=list().find(r=>r.event_id===e);save(prior,d,true);save(list().find(r=>r.import_order===prior.import_order),d,false,{undo:true});
   equal(sql('select count(*) from shared_calendar_v1.conflict_resolution'),'1');
   const legacy=result.find(r=>r.title==='Legacy');assert.ok(legacy);equal(legacy.ends_at,null);
   save(legacy,c);save(list().find(r=>r.event_id===legacy.event_id),c,true);
   equal(sql(`select count(*) from public.interaction_participants where interaction_id='${v2}'`),'0');
   equal(sql(`select user_notes_raw from public.interactions where id='${v2}'`),'V2KEEP');
   save(historical,c);equal(sql('select count(*) from public.interactions'),'4');
   equal(sql(`select user_notes_raw from public.interactions where id='${history}'`),'LEGACY');
   equal(list().length,result.length);denied(()=>call('manager_status',{},other),/DENIED/);
   // A known organizer + UID joins the already-stored canonical event, not a heuristic match.
   sql(`update shared_calendar_v1.event set identity_key=jsonb_build_array('ical','org@example.invalid','stable')::text where id='${e}';
   insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id,metadata)
   values('${u}','${h}','icalendar','ics_import','calendar_event','stable',
    '{"ics_import":{"uid":"stable","organizer":{"email":"org@example.invalid"},"attendees":[{"email":"guest@example.invalid"}]}}');`);
   const merged=list().filter(l=>l.event_id===e && l.guest_key===g);equal(merged.length,1);equal(merged[0].sources.length,2);
   const counts=sql('select count(*) from shared_calendar_v1.event');list();equal(sql('select count(*) from shared_calendar_v1.event'),counts);
   assert.ok(sql(file('verifiers/202612030001_verify_meeting_schedule.sql')).startsWith('PASS|'));
   console.log('PASS: corrected manager, own identities, fallback, count, historical link, archive, notes, stale writes and owner isolation');return;
 }
 const conflict=save(list()[0],d);equal(conflict.conflicts.length,1);
 save(list()[0],d,false,{choices:{[conflict.conflicts[0].key]:'same'}});equal(list()[0].omitted,true);
 save(list()[0],d,true,{undo:true});equal(list()[0].omitted,false);
 const retry=save(list()[0],d);equal(retry.conflicts.length,1);
 save(list()[0],d,false,{choices:{[retry.conflicts[0].key]:'different'}});
 equal(save(list()[0],d).conflicts,undefined);
 sql(`insert into shared_calendar_v1.secret values('${u}','${s}',1,decode(repeat('ab',40),'hex'),decode(repeat('cd',32),'hex'))`);
 const run=id(),ticket=call('claim',{source:s,run});
 call('apply',{source:s,run,revision:ticket.revision,generation:ticket.generation,history:ticket.history,
   snapshot:{name:'Synthetic',events:[]}});
 equal(list().length,0);equal(sql(`select count(*) from public.interaction_participants where interaction_id='${h}'`),'1');
 equal(sql(`select user_notes_raw from public.interactions where id='${h}'`),'KEEP');
 equal(sql('select count(*) from public.interactions'),'2');equal(sql(ver),'t|t|t');
 console.log('PASS: manager gate, ownership, stale writes, link/relink, shared participants, omit/restore, preserved notes/IDs, series and explicit historical conflict.');
}
