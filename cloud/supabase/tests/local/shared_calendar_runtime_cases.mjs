import {randomUUID as id} from 'node:crypto';
import assert from 'node:assert/strict';

export function testManualRuntime({sql,file,request,equal,denied,docker,name}){
 const stage=file('migrations/202612010002_shared_calendar_manual_runtime.sql');
 const ops='operations/dev/202612010002_',cut=file(ops+'retire_calendar_v2.sql'),on=file(ops+'enable_manual.sql'),off=file(ops+'stop_manual.sql');
 const u=id(),v=id(),s=id(),r=id(),other=id(),acct=id();
 for(const who of [u,v]){
   sql(`insert into public.app_access_allowlist(email_normalized) values('${who}@example.invalid');
    insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values('${who}','${who}@example.invalid',now(),now(),now());
    update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${who}';
    insert into public.user_capability_overrides(user_id,capability_code,override_mode) values('${who}','interactions.sync_calendar','grant'),('${who}','contacts.sync_external','grant'),('${who}','interactions.sync_email','grant');`);
 }
 sql(`select public.set_r2b_rollout_gate('test_only','${u}');select public.set_r2b_rollout_gate('open',null)`);
 request(u,`select public.start_networking_cycle_r2b('${id()}','Fixture',now()-interval '1 day','UTC',null,'none:initial',false,false);`);
 const call=(op,p,who=u)=>docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','cc_calendar_runtime','-d','postgres'],
   {input:"select shared_calendar_v1.manual_request($1::uuid,$2,convert_from(decode($3,'base64'),'UTF8')::jsonb)\n\\bind '"+who+"' '"+op+"' '"+Buffer.from(JSON.stringify(p)).toString('base64')+"'\n\\g\n"});
 const connect={source:s,provider:'Google',version:1,ciphertext:Buffer.alloc(44,3).toString('base64'),fingerprint:'ab'.repeat(32)};
 assert.match(sql(stage),/PASS/);const verify=file('verifiers/202612010002_verify_shared_calendar_runtime.sql');equal(sql(verify),'f|f|f');assert.match(sql('alter role cc_calendar_runtime login'),/^$/);
 denied(()=>call('connect',connect),/OFF_OR_DENIED/);
 denied(()=>request(u,`select shared_calendar_v1.manual_request('${u}','connect','{}');`),/permission denied/);
 denied(()=>sql('set role cc_calendar_runtime;select * from shared_calendar_v1.secret'),/permission denied/);
 const scopes=['contacts.readonly','calendar.events.owned.readonly'].map(x=>'https://www.googleapis.com/auth/'+x);
 const finalize=(sc)=>sql(`select scopes from public.finalize_google_connected_account_verified('${u}','${u}@example.invalid',array['${sc.join("','")}']);`);
 assert.match(finalize(scopes),/calendar.events.owned/);
 const account=sql(`select id from public.connected_accounts where user_id='${u}'`);
 sql(`insert into public.calendar_sync_state_v2(user_id,account_id,active_run,lease_until) values('${u}','${account}','${acct}',now()+interval '1 minute')`);
 denied(()=>sql(cut),/live or ambiguous/);
 sql("update public.calendar_sync_state_v2 set lease_until=now()-interval '1 second'");
 assert.match(sql(cut),/PASS/);
 denied(()=>request(u,`select public.calendar_manual_sync_v2('${account}','${acct}','status','{}');`),/permission denied/);
 assert.doesNotMatch(finalize(scopes),/calendar/);assert.match(finalize(scopes),/contacts.readonly/);
 assert.match(finalize(['https://www.googleapis.com/auth/gmail.readonly',scopes[1]]),/gmail.readonly/);
 denied(()=>finalize(scopes.slice(1)),/verified Google data scope/);
 denied(()=>call('connect',connect),/OFF_OR_DENIED/); sql('alter role cc_calendar_runtime nologin');denied(()=>sql(on),/not ready/);
 sql('alter role cc_calendar_runtime login');sql(on);
 equal(JSON.parse(call('connect',connect)).id,s);
 equal(JSON.parse(call('connect',{...connect,source:id()})).id,s);
 denied(()=>call('claim',{source:s,run:r},v),/no rows/);
 const ticket=JSON.parse(call('claim',{source:s,run:r}));
 const rewrap={source:s,oldVersion:1,oldCiphertext:connect.ciphertext,version:2,ciphertext:Buffer.alloc(44,5).toString('base64'),fingerprint:connect.fingerprint};
 call('rewrap',rewrap);denied(()=>call('rewrap',rewrap),/KEY_CONFLICT/);
 const apply={source:s,run:r,revision:0,generation:1,history:ticket.history,snapshot:{events:[]}};
 equal(JSON.parse(call('apply',apply)).revision,1);equal(JSON.parse(call('apply',apply)).revision,1);
 call('claim',{source:s,run:other});sql(off);equal(sql(verify),'t|f|t');
 denied(()=>call('apply',{...apply,run:other,revision:1}),/OFF_OR_DENIED/);
 const resume=file(ops+'resume_v2.sql');
 denied(()=>sql(resume),/unsafe to resume/);
 sql("update shared_calendar_v1.source set lease_until=now()-interval '1 second' where active_run is not null");
 assert.match(sql(resume),/PASS/);equal(sql(verify),'f|f|t');
 equal(sql('select count(*) from public.interactions'),'0');
 console.log('PASS runtime SQL: dark boundary, scoped executor, old clients, live lease STOP, Calendar-only denial, mixed Contacts finalization, ownership, idempotence, key CAS, OFF during read.');
}
