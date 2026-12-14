import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
export async function rehearse({sql,file,request,equal,denied,docker,name}){
 const steps=n=>file('operations/prod/cal-shared/bundle/'+n+'.sql');
 docker(['exec','-i',name,'psql','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','supabase_auth_admin','-d','postgres'],{input:'alter table auth.users add column if not exists banned_until timestamptz; create table if not exists auth.identities(user_id uuid,provider text,identity_data jsonb); grant select on auth.identities to postgres;'});
 for(const m of ['202611060001_calendar_independent','202611060002_calendar_reconciliation_v1','202611060003_calendar_manual_sync_v2','202611060004_calendar_admin_only','202611060005_calendar_write_boundary']) sql(file('migrations/'+m+'.sql'));
 sql('grant execute on function public.finalize_google_connected_account_verified(uuid,text,text[]) to service_role;');
 for(const m of ['202611190001_public_registration_v1','202611200002_public_registration_single_switch']) sql(file('migrations/'+m+'.sql'));
 const ids=[randomUUID(),randomUUID()];
 for(const id of ids){
 sql(`insert into public.app_access_allowlist(email_normalized) values('${id}@example.invalid'); insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values('${id}','${id}@example.invalid',now(),now(),now()); update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${id}'; insert into public.user_capability_overrides(user_id,capability_code,override_mode) values('${id}','interactions.sync_calendar','grant');`);
 }
 sql(`select public.set_r2b_rollout_gate('test_only','${ids[0]}'); select public.set_r2b_rollout_gate('open',null);`);
 if(process.argv.includes('--prod-population')){
   const deniedId=randomUUID();
   sql(`insert into auth.users(id,email,created_at,updated_at) values('${deniedId}','${deniedId}@example.invalid',now(),now());
     insert into public.connected_accounts(user_id,provider,account_email,scopes) select u,'google',u::text||'@example.invalid',array['https://www.googleapis.com/auth/calendar.readonly'] from unnest(array['${ids[0]}'::uuid,'${deniedId}'::uuid]) u;
     insert into public.calendar_sync_state_v2(user_id,account_id) select user_id,id from public.connected_accounts where user_id='${ids[0]}';`);
   const raw=file('operations/prod/cal-shared/population.sql');
   const read=s=>sql('begin read only;'+s+'rollback;');
   equal(read(raw),'2|2|1|1|2|1');
   sql(`create schema shared_calendar_v1; create table shared_calendar_v1.rollout_owner(owner_id uuid primary key);insert into shared_calendar_v1.rollout_owner values('${ids[0]}');`);
   const coverage=()=>sql(steps('08-coverage')).split('\n')[0];
   equal(coverage(),'2|2|1|1|1|0');
   sql(`insert into shared_calendar_v1.rollout_owner values('${ids[1]}');`);equal(coverage(),'2|2|1|1|0|0');
   console.log('PASS: distinct V2 reach, eligibility, exclusion and outstanding coverage; isolated counts only.');return;
 }
 const history=randomUUID();
 const seedHistory=id=>sql(`insert into public.interactions(id,user_id,provider,interaction_type,occurred_at,subject,user_notes_raw) values('${id}','${ids[0]}','icalendar','calendar',now(),'Fixture','Keep');
 insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id,metadata)
 values('${ids[0]}','${id}','icalendar','ics_import','calendar_event','${id}','{"ics_import":{"uid":"fixture","organizer":{"email":"guest@example.invalid"}}}');`);
 seedHistory(history);
 const run=(n,id)=>sql((id?"\\set calendar_owner "+id+"\n":"")+steps(n));
 for(const n of ['01-preflight','02-install-off','03-verify-off'])assert.match(run(n),/PASS/);
 denied(()=>run('02-install-off'),/STOP/);
 const provision='03b-provision.sql';
 docker(['cp',fileURLToPath(new URL('../../operations/prod/cal-shared/bundle/'+provision,import.meta.url)),name+':/tmp/provision.sql']);
 docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','postgres','-d','postgres','-f','/tmp/provision.sql'],{input:'synthetic-test-only\nsynthetic-test-only\n'});
 equal(sql("select rolcanlogin and rolpassword like 'SCRAM-SHA-256$%' from pg_authid where rolname='cc_calendar_runtime'"),'t');
 const state=()=>sql('select v2_retired,manual_engine,manager_enabled from shared_calendar_v1.gate');
 denied(()=>run('04-cutover',randomUUID()),/owner not eligible/);equal(state(),'f|f|f');
 const conflict=randomUUID();seedHistory(conflict);
 denied(()=>run('04-cutover',ids[0]),/ambiguous origin/);equal(state(),'f|f|f');
 sql(`update public.external_interaction_sources set is_active=false where interaction_id='${conflict}'`);
 assert.match(run('04-cutover',ids[0]),/PASS/);
 equal(sql(`select count(*) from shared_calendar_v1.history_origin where owner_id='${ids[0]}' and interaction_id='${history}'`),'1');
 equal(sql(`select count(*) from public.interactions where id in ('${history}','${conflict}') and user_notes_raw='Keep'`),'2');
 const available=(id,op='audience_status')=>docker(['exec','-i',name,'psql','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','cc_calendar_runtime','-d','postgres'],{input:`select shared_calendar_v1.manual_request('${id}','${op}','{}')->>'available';`});
 equal(available(ids[0],'manager_status'),'true');
 denied(()=>available(ids[1],'manager_status'),/CAL_DENIED/);
 assert.match(run('07b-member',ids[1]),/\nf\n|^f\n/m);
 equal(available(ids[0]),'true');equal(available(ids[1]),'false');
 if(process.argv.includes('--access-profiles')){
   await (await import('./access_profiles_postgres_cases.mjs')).testAccessProfiles({sql,file,request,equal,denied,docker,name,ids});
   assert.match(run('06-stop'),/PASS/);equal(state(),'t|f|f');
   equal(available(ids[0]),'false');equal(available(ids[1]),'false');return;
 }
 assert.match(run('05-expand',ids[1]),/PASS/);equal(available(ids[1]),'true');denied(()=>run('05-expand',ids[1]),/duplicate key/);
 assert.match(run('07-status'),/PASS/);assert.match(run('06-stop'),/PASS/);equal(state(),'t|f|f');equal(available(ids[0]),'false');assert.match(run('07-status'),/PASS/);
 console.log('PASS: PROD installation OFF, negative atomic cutover, old writer denied, isolated canary/expansion and emergency OFF.');
}
