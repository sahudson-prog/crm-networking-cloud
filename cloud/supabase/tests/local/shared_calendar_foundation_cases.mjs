import { randomUUID as id } from 'node:crypto';
import assert from 'node:assert/strict';
import { readSharedCalendarSnapshot } from '../../../web/lib/icsImport.ts';

export async function testFoundation({sql,file,request,equal,denied,docker,name}) {
 for(const m of ['202611060001_calendar_independent','202611060002_calendar_reconciliation_v1','202611060003_calendar_manual_sync_v2',
  '202611060004_calendar_admin_only','202611060005_calendar_write_boundary'])sql(file('migrations/'+m+'.sql'));
 const base='202612010001_', pre=file('preflight/'+base+'preflight_shared_calendar_foundation.sql'),
   migration=file('migrations/'+base+'shared_calendar_foundation.sql'),verify=file('verifiers/'+base+'verify_shared_calendar_foundation.sql');
 if(process.argv.includes('--shared-manager')){
   sql('alter table public.interactions drop column is_deleted,drop column deleted_at,drop column deleted_by,drop column delete_reason,drop column prevent_reimport');
   sql(migration);
   return (await import('./shared_calendar_manager_cases.mjs')).managerCases({sql,file,request,equal,denied,docker,name});
 }
 if (process.argv.includes('--shared-runtime-install')) {
   // Model the observed DEV catalog in the disposable cluster, before reconstructing 001.
   sql('alter table public.interactions drop column is_deleted, drop column deleted_at, drop column deleted_by, drop column delete_reason, drop column prevent_reimport');
   sql(migration);
   const pre2=file('preflight/202612010002_preflight_shared_calendar_manual_runtime_dev.sql'),stage=file('migrations/202612010002_shared_calendar_manual_runtime.sql');
   const tester=id();
   sql(`insert into public.app_access_allowlist(email_normalized) values('${tester}@example.invalid');
     insert into auth.users(id,email,created_at,updated_at) values('${tester}','${tester}@example.invalid',now(),now());
     select public.set_r2b_rollout_gate('test_only','${tester}');`);
   // DEV's attested Calendar-only exception, not an installation instruction.
   denied(()=>sql(pre2),/EXECUTE service_role public.finalize_google_connected_account_verified/);
   sql('grant execute on function public.finalize_google_connected_account_verified(uuid,text,text[]) to service_role');
   const guard=pre2.match(/do \$runtime_pre\$[\s\S]+?end \$runtime_pre\$;/)[0];
   assert.ok(stage.indexOf(guard)>=0 && stage.indexOf(guard)<stage.indexOf('create role cc_calendar_runtime'));
   denied(()=>sql('begin; grant execute on function shared_calendar_v1.claim(uuid,bigint,bigint,uuid) to authenticated;'+guard),/002 prerequisites/);
   assert.match(sql(pre2),/PASS: DEV 002 prerequisites/);assert.match(sql(stage),/PASS: manual boundary installed OFF, V2 live/);
   equal(sql(file('verifiers/202612010002_verify_shared_calendar_runtime.sql')),'f|f|f');
   console.log('PASS: corrected 001 + 14 DEV columns; 002 preflight rejects ACL drift; install and verifier OFF/OFF/NOLOGIN.');
   return;
 }
 if (process.argv.includes('--shared-runtime')) {
   sql(migration); // Reconstruct installed OFF state in an isolated cluster; do not replay installation QA.
   const {testManualRuntime}=await import('./shared_calendar_runtime_cases.mjs');
   return testManualRuntime({sql,file,request,equal,denied,docker,name});
 }
 if (process.argv.includes('--shared-dev-compat')) {
   const deps=pre.match(/do \$deps\$[\s\S]+?end \$deps\$;/)[0];
   assert.ok(migration.includes(deps)&&verify.includes(deps));
   const user=id(),contact=id(),event=id(),source=id(),history=id(),guest='guest@example.invalid';
   sql(`insert into public.app_access_allowlist(email_normalized) values('${user}@example.invalid');
     insert into auth.users(id,email,email_confirmed_at,created_at,updated_at)
       values('${user}','${user}@example.invalid',now(),now(),now());
     update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${user}';
     select public.set_r2b_rollout_gate('test_only','${user}');`);
   request(user,`select public.start_networking_cycle_r2b('${id()}','Synthetic',now()-interval '1 day','UTC',null,'none:initial',false,false);`);
   sql(`insert into public.contacts(id,user_id,display_name,networking_write_context) values
     ('${contact}','${user}','Fixture',public.current_networking_context_r2b('${user}'));
     insert into public.interactions(id,user_id,interaction_type,subject,occurred_at) values ('${history}','${user}','calendar','Fixture',now());
     insert into public.interaction_participants(user_id,interaction_id,contact_id,email_identity)
       values ('${user}','${history}','${contact}','${guest}');
     insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id)
       values ('${user}','${history}','icalendar','ics_import','calendar_event','synthetic');`);
   for(const narrow of [false,true]){
     if(narrow){
       sql('alter table public.interactions drop column is_deleted, drop column prevent_reimport, drop column deleted_at, drop column deleted_by, drop column delete_reason');
       equal(sql("select string_agg(attname,',' order by attnum) from pg_attribute where attrelid='public.interactions'::regclass and attnum>0 and not attisdropped"),
         'id,user_id,provider,provider_event_id,provider_thread_id,interaction_type,direction,occurred_at,subject,source_detail,user_notes_raw,metadata,created_at,updated_at');
     }
     for(const [fault,reason] of [
       ['alter table public.interaction_participants rename email_identity to unexpected',/interaction_participants.email_identity/],
       ['alter table public.external_interaction_sources alter column sync_status type varchar',/external_interaction_sources.sync_status/],
       ['grant execute on function public.apply_calendar_discovery_v1(uuid,jsonb) to authenticated',/EXECUTE authenticated/],
       ['alter table public.contacts disable row level security',/RLS\/SELECT public.contacts/]
     ]) denied(()=>sql('begin;'+fault+';'+deps),reason);
     assert.match(sql(pre),/PASS/);
     const install=migration.slice(0,migration.lastIndexOf('commit;')), audit=verify.match(/do \$dark\$[\s\S]+?end \$dark\$;/)[0];
     const seed=`set local request.jwt.claim.sub='${user}';
       insert into shared_calendar_v1.source(owner_id,id,kind,provider) values('${user}','${source}','ics','ICS');
       insert into shared_calendar_v1.event(owner_id,id,identity_key) values('${user}','${event}','e');
       insert into shared_calendar_v1.observation(owner_id,source_id,event_id,uid,organizer,title,starts_at,time_reliable,recurring,cancelled)
         values('${user}','${source}','${event}','e','','Fixture',now(),true,false,false);
       insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values('${user}','${event}','${guest}'),('${user}','${event}','');`;
     const find=(key,selected)=>`select count(*) from shared_calendar_v1.possible_duplicates('${event}','${key}',${selected},public.current_user_history_window_v1())
       where kind='historical' and target='${history}';`;
     const probes=[['',1],["update public.external_interaction_sources set provider='google',source_service='calendar'",1],
       ["update public.external_interaction_sources set source_service='gmail'",0],
       ...['deleted','dismissed','prevent_reimport'].map(k=>[`update public.interactions set metadata=jsonb_build_object('${k}',true)`,0]),
       ...['prevent_reimport=true','is_active=false',"sync_status='deleted_at_source'","sync_status='ignored'"].map(v=>['update public.external_interaction_sources set '+v,0]),
       ...(narrow?[]:[['update public.interactions set is_deleted=true',0],['update public.interactions set prevent_reimport=true',0]])];
     const rows=sql(install+audit+'\n'+seed+probes.map(([q])=>'savepoint probe;'+(q?q+';':'')+find(guest,'null')+find('',"'"+contact+"'")+'rollback to probe;').join('\n')+'rollback;');
     equal(rows.split(/\s+/),probes.flatMap(([,n])=>[String(n),String(n)]));
     equal(sql("select to_regnamespace('shared_calendar_v1') is null"),'t');
   }
   assert.match(sql(migration),/PASS: foundation installed OFF/);assert.match(sql(verify),/PASS: dark install/);
   console.log('PASS: wide and DEV 14-column baseline, preflight/catalog faults, OFF install/rollback/verifier, ICS/Google historical candidates by attendee and contact, deletion, dismissal, provenance and reimport suppression.');
   return;
 }
 if (process.argv.includes('--shared-off-install')) {
   const audit=verify.match(/do \$dark\$[\s\S]+?end \$dark\$;/)[0],baseline=pre.match(/do \$baseline\$[\s\S]+?end \$baseline\$;/)[0];
   assert.ok(migration.includes(baseline)&&migration.includes(audit));
   const u=id(),i=id();
   sql(`insert into public.app_access_allowlist(email_normalized) values('${u}@example.invalid');
     insert into auth.users(id,email,created_at,updated_at) values('${u}','${u}@example.invalid',now(),now());
     insert into public.interactions(id,user_id,interaction_type,subject,user_notes_raw) values('${i}','${u}','calendar','Fixture','Private fixture note');
     insert into public.interaction_participants(user_id,interaction_id,email_identity) values('${u}','${i}','fixture@example.invalid');`);
   const snapshot=()=>sql(`select md5((select to_jsonb(h)::text from public.interactions h where id='${i}') ||
     (select jsonb_agg(to_jsonb(p))::text from public.interaction_participants p where interaction_id='${i}') ||
     (select string_agg(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''),'' order by p.oid)
     from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'));`);
   const before=snapshot();assert.match(before,/^[0-9a-f]{32}$/);
   assert.match(sql(pre),/PASS/);
   sql('create role synthetic_calendar_reader');
   for(const [drift,reason] of [
     ['grant select on shared_calendar_v1.line_state to synthetic_calendar_reader',/ACL drift/],
     ['grant usage on sequence shared_calendar_v1.guest_import_order_seq to authenticated',/ACL drift/],
     ['grant select(ciphertext) on shared_calendar_v1.secret to synthetic_calendar_reader',/ACL drift/],
     ['alter policy owner_only on shared_calendar_v1.secret using (true)',/ownership policy/],
     [`insert into shared_calendar_v1.source(owner_id,kind,provider) values ('${u}','ics','ICS')`,/expected empty foundation/],
     ['update shared_calendar_v1.gate set manual_engine=true',/unexpected initial gate/]
   ]) {
     denied(()=>sql(migration.replace(audit,()=>drift+';\n'+audit)),reason);
     equal(sql("select to_regnamespace('shared_calendar_v1') is null"),'t');
   }
   sql('alter default privileges grant execute on functions to synthetic_calendar_reader');
   denied(()=>sql(pre),/unexpected global default grant/);
   denied(()=>sql(migration),/unexpected global default grant/);
   sql('alter default privileges revoke execute on functions from synthetic_calendar_reader');
   assert.match(sql(migration),/PASS: foundation installed OFF/);
   assert.match(sql(verify),/PASS: dark install/);
   denied(()=>sql(migration),/already or partially installed/);
   equal(snapshot(),before);
   console.log('PASS: OFF install, independent preflight, precommit rollback on six faults, view/sequence/column ACL, unknown defaults, RLS policy, zero data, unchanged legacy notes, participants and public functions/ACLs.');
   return;
 }
 assert.match(sql(pre),/PASS/);sql(migration);assert.match(sql(verify),/PASS/);denied(()=>sql(pre),/STOP/);
 const user=id(),other=id(),source=id(),second=id(),contact=id();
 for(const u of [user,other])sql(`insert into public.app_access_allowlist(email_normalized) values('${u}@example.invalid');
 insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values('${u}','authenticated','authenticated','${u}@example.invalid',now(),'{"provider":"google","providers":["google"]}','{}',now(),now());
 update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${u}';
 insert into public.user_capability_overrides(user_id,capability_code,override_mode) values('${u}','interactions.sync_calendar','grant');`);
 sql(`select public.set_r2b_rollout_gate('test_only','${user}');select public.set_r2b_rollout_gate('open',null)`);
 request(user,`select public.start_networking_cycle_r2b('${id()}','Synthetic',now()-interval '1 day','UTC',null,'none:initial',false,false);`);
 sql(`insert into public.contacts(id,user_id,display_name,networking_focus,networking_write_context)
 values('${contact}','${user}','Synthetic',false,public.current_networking_context_r2b('${user}'));
 insert into shared_calendar_v1.source(owner_id,id,kind,provider) values('${user}','${source}','feed','Google'),('${user}','${second}','feed','Apple');`);
 const ctx='public.current_user_history_window_v1()';
 const actor=(q,u=user)=>sql(`begin;set local request.jwt.claim.sub='${u}';${q};commit`);
 const claim=(s,rev,run)=>`select shared_calendar_v1.claim('${s}',1,${rev},'${run}')`;
 const apply=(s,rev,run,payload)=>`select shared_calendar_v1.apply_snapshot('${s}',1,${rev},'${run}',${ctx},'${JSON.stringify(payload).replaceAll("'","''")}'::jsonb)`;
 denied(()=>actor(claim(source,0,id())),/OFF_OR_DENIED/);
 denied(()=>request(user,'select * from shared_calendar_v1.secret'),/permission denied/);
 sql('update shared_calendar_v1.gate set manual_engine=true');denied(()=>actor(claim(source,0,id())),/V2_NOT_RETIRED/);
 // Simulate the future cutover ONLY in the temporary isolated cluster.
 sql('revoke execute on function public.calendar_manual_sync_v2(uuid,uuid,text,jsonb) from authenticated');
 denied(()=>actor(claim(source,0,id()),other),/BUSY_OR_STALE/);
 const e=(uid,extra,date='20990101T160000Z')=>['BEGIN:VEVENT','UID:'+uid,'SUMMARY:Encuentro','DTSTART:'+date,...extra,'END:VEVENT'].join('\r\n');
 const parse=(...ev)=>readSharedCalendarSnapshot(['BEGIN:VCALENDAR','VERSION:2.0',...ev,'END:VCALENDAR'].join('\r\n'));
 const guest='ATTENDEE:mailto:guest@events.example', org='ORGANIZER:mailto:owner@events.example';
 const feed=parse(e('one',[guest,org]),e('two',[guest,'RRULE:FREQ=DAILY']),e('three',[]),e('old',[guest],'20010101T130000Z'));
 const r=id();actor(claim(source,0,r));denied(()=>actor(claim(source,0,id())),/BUSY_OR_STALE/);
 equal(actor(apply(source,0,r,feed)),'1');equal(actor(apply(source,0,r,feed)),'1');
 denied(()=>actor(apply(source,0,r,parse())),/CAL_REPLAY_MISMATCH/);
 equal(sql('select count(*) from shared_calendar_v1.line_state where mandatory_omission and state=\'omitted\''), '1');
 equal(sql('select count(*) from shared_calendar_v1.event'),'3');
 const key=u=>sql(`select event_id from shared_calendar_v1.observation where source_id='${source}' and uid='${u}'`);
 const first=key('one'),series=key('two'),empty=key('three');
 const decision=(event,g,con)=>`insert into shared_calendar_v1.decision(owner_id,event_id,guest_key,contact_id,omitted,origin)
 values('${user}','${event}','${g}','${con}',true,'manual')`;
 denied(()=>sql(decision(series,'guest@events.example',contact)),/SERIES_OMITTED/);
 sql(decision(first,'guest@events.example',contact));
 const cross=id();actor(claim(second,0,cross));actor(apply(second,0,cross,parse(e('one',[org,guest]),e('different',[guest]))));
 equal(sql('select count(*) from shared_calendar_v1.event'),'4');
 const dup=sql(`select event_id from shared_calendar_v1.observation where uid='different'`);
 const find=(event,who,con='null')=>actor(`select count(*) from shared_calendar_v1.possible_duplicates('${event}','${who}',${con},${ctx})`);
 equal(find(dup,'guest@events.example'),'1');equal(find(empty,'',"'"+contact+"'"),'1');
 const r2=id();actor(claim(source,1,r2));actor(apply(source,1,r2,parse()));
 equal(sql(`select present::text||':'||cancelled::text from shared_calendar_v1.observation where uid='one' and source_id='${source}'`),'false:false');
 const r3=id();actor(claim(source,2,r3));
 denied(()=>actor(apply(source,2,r3,feed).replace(ctx,"'{}'::jsonb")),/history_context_stale/);
 equal(sql(`select revision from shared_calendar_v1.source where id='${source}'`),'2');
 actor(apply(source,2,r3,feed));
 equal(sql('select count(*) from shared_calendar_v1.decision where omitted'),'1');
 equal(sql('select count(*) from public.interactions'),'0');
 console.log('PASS shared foundation: real migrations 001-005, gate, ACL, ownership, context, leases, receipt, history, recurrence, dedupe, manual contact, withdrawal, decisions; no interaction writes.');
}
