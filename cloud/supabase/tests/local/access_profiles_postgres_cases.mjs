import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';

export function testAccessProfiles({sql,file,request,equal,denied,docker,name,ids}){
 const [admin,user]=ids, tester=id(), blocked=id();
 const roles=(u)=>sql("select string_agg(role_code,',' order by role_code) from public.user_role_assignments where user_id='"+u+"' and is_active");
 for(const who of [tester,blocked])sql("insert into public.app_access_allowlist(email_normalized) values('"+who+"@example.invalid'); insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values('"+who+"','"+who+"@example.invalid',now(),now(),now());");
 sql("insert into public.user_role_assignments(user_id,role_code) values('"+admin+"','system_admin'),('"+admin+"','beta_tester'); update public.user_access_profiles set account_status='paused' where user_id='"+blocked+"'; delete from public.user_capability_overrides where user_id='"+user+"' and capability_code='interactions.sync_calendar';");
 for(const step of [
   'operations/prod/pr74/001_contact_coffee_date_prod_transport.sql',
   'migrations/202612120002_contact_coffee_date_lifecycle_compat.sql',
   'migrations/202612120003_coffee_appointment_only.sql',
   'operations/prod/pr74/verify_003.sql',
   'migrations/202612140001_tester_role_control.sql',
   'migrations/202612140002_google_data_profile_gate.sql',
   'operations/prod/cal-shared/09-open-existing-functions-candidate.sql'
 ]){
   console.log('Testing fixture step: '+step);
   const output=sql(file(step));
   if(step.endsWith("verify_003.sql"))assert.equal(JSON.parse(output).resultado,"PASS_003");
 }
 const set=(who,subject,v)=>request(who,"select public.admin_set_user_tester_v1('"+subject+"',"+v+");");
 equal(roles(admin),'beta_tester,system_admin,user');
 equal(roles(user),'user');equal(roles(tester),'user');
 denied(()=>set(user,user,true),/admin.manage_access/);
 denied(()=>set(admin,admin,false),/cannot change tester/);
 denied(()=>set(admin,blocked,true),/active base user/);
 equal(set(admin,tester,true),'t');equal(set(admin,tester,true),'f');
 denied(()=>set(tester,user,true),/admin.manage_access/);
 denied(()=>request(admin,"insert into public.user_role_assignments(user_id,role_code) values('"+user+"','system_admin');"),/permission denied/);
 equal(roles(tester),'beta_tester,user');
 const oauth=(who)=>request(who,"select public.current_user_can_start_connected_oauth_v1('google');");
 equal(oauth(admin),'t');equal(oauth(tester),'t');equal(oauth(user),'f');equal(oauth(blocked),'f');
 sql("insert into public.subscription_plan_capabilities(plan_code,capability_code) values('beta_personal','connectors.google.use') on conflict do nothing; update public.user_access_profiles set plan_code='beta_personal' where user_id='"+user+"';");
 equal(oauth(user),'f');
 const cap=(who,c)=>request(who,"select public.current_user_has_capability('"+c+"');");
 for(const c of ['admin.manage_access','admin.manage_contact_requests','admin.manage_global_masters','admin.view_diagnostics']){
   equal(cap(admin,c),'t');equal(cap(tester,c),'f');equal(cap(user,c),'f');
 }
 equal(cap(user,'interactions.sync_calendar'),'f');
 const call=(owner,op,p={})=>JSON.parse(docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','cc_calendar_runtime','-d','postgres'],{input:"select shared_calendar_v1.manual_request('"+owner+"','"+op+"',convert_from(decode('"+Buffer.from(JSON.stringify(p)).toString('base64')+"','base64'),'UTF8')::jsonb);"}));
 for(const who of [admin,tester,user]){
   assert.equal(call(who,'audience_status').available,true);
   assert.equal(call(who,'manager_status').available,true);
   assert.ok(Array.isArray(call(who,'source_list').files));
   assert.ok(Array.isArray(call(who,'manager_list',{after:0}).rows));
 }
 assert.equal(call(blocked,'audience_status').available,false);
 denied(()=>call(blocked,'source_list'),/CAL_DENIED/);
 const history=id();
 sql("insert into public.interactions(id,user_id,provider,interaction_type,occurred_at,subject,user_notes_raw) values('"+history+"','"+user+"','icalendar','calendar',now(),'Owner fixture','Preserve'); insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id,metadata) values('"+user+"','"+history+"','icalendar','ics_import','calendar_event','"+history+"','{\"ics_import\":{\"uid\":\"owner-only-test\",\"organizer\":{\"email\":\"organizer@example.invalid\"}}}');");
 const lines=()=>call(user,'manager_list',{after:0}).rows.filter(l=>l.title==='Owner fixture');
 const [line]=lines();assert.ok(line);assert.equal(lines().length,1);
 assert.equal(call(tester,'manager_list',{after:0}).rows.some(l=>l.title==='Owner fixture'),false);
 const edit=(l,intent,contact=null)=>({event:l.event_id,guest:l.guest_key,revision:l.revision,evidence:l.evidence,contact,intent});
 const contact=id(), other=id();
 sql("insert into public.contacts(id,user_id,display_name) values('"+contact+"','"+user+"','Fixture Owner'),('"+other+"','"+tester+"','Fixture Other');");
 denied(()=>call(user,'manager_edit',edit(line,'link',other)),/CAL_/);
 call(user,'manager_edit',edit(line,'link',contact));
 const linked=lines()[0];assert.ok(linked.links.some(l=>l.id===contact));
 call(user,'manager_edit',edit(linked,'toggle')); assert.equal(lines()[0].omitted,true);
 call(user,'manager_edit',edit(lines()[0],'undo')); assert.equal(lines()[0].omitted,false);
 equal(sql("select user_notes_raw from public.interactions where id='"+history+"';"),'Preserve');
 const feed=id(), feedPayload={source:feed,provider:'Google',version:1,ciphertext:Buffer.alloc(48,2).toString('base64'),fingerprint:'ab'.repeat(32)};
 assert.equal(call(user,'connect',feedPayload).id,feed);
 assert.equal(call(user,'source_list').calendars.find(c=>c.id===feed).provider,'Google');
 assert.equal(call(tester,'source_list').calendars.some(c=>c.id===feed),false);
 const row=call(user,'source_list').calendars.find(c=>c.id===feed);
 denied(()=>call(tester,'source_edit',{source:feed,action:'unlink',revision:row.revision,generation:row.generation}),/CAL_|no rows/);
 const token=call(user,'removal_scope',{source:feed}).token;
 call(user,'source_edit',{source:feed,action:'remove',revision:row.revision,generation:row.generation,token});
 assert.equal(call(user,'source_list').calendars.some(c=>c.id===feed),false);
 const fixture=file('verifiers/202610140001_verify_ics_networking_start_behavior.sql');
 const helper=fixture.slice(fixture.indexOf('create function pg_temp.ics_networking_start_item'),fixture.indexOf('do $verify$'));
 const fid=id(), item='ics-profile-fixture@example.invalid';
 request(user,"select public.start_networking_cycle_r2b('"+id()+"','Synthetic networking',now()-interval '2 days','UTC',null,'none:initial',false,false);");
 sql("insert into public.contact_emails(user_id,contact_id,email,normalized_email) values('"+user+"','"+contact+"','focus@example.invalid','focus@example.invalid'); update public.contacts set networking_focus=true,networking_write_context=public.current_networking_context_r2b('"+user+"') where id='"+contact+"';");
 const applied=JSON.parse(sql(helper+"begin; set local role authenticated; set local request.jwt.claim.sub='"+user+"'; select public.apply_ics_file_v3(jsonb_build_array(pg_temp.ics_networking_start_item('"+item+"','ics-review:ics-1',current_date,'"+contact+"')),public.current_user_history_window_v1(),'"+fid+"','Synthetic.ics');commit;"));
 assert.equal(applied.createdCount,1);
 assert.ok(call(user,'source_list').files.some(f=>f.id===fid));
 assert.equal(call(tester,'source_list').files.some(f=>f.id===fid),false);
 const fileToken=call(user,'removal_scope',{source:fid}).token;
 call(user,'source_edit',{action:'remove_file',source:fid,token:fileToken});
 assert.equal(call(user,'source_list').files.some(f=>f.id===fid),false);
 equal(set(admin,tester,false),'t');equal(roles(tester),'user');equal(oauth(tester),'f');
 assert.equal(call(tester,'audience_status').available,true);
 equal(sql("select count(*) from public.audit_log where action='access.tester.set' and object_id='"+tester+"' and user_id='"+admin+"';"),'2');
 equal(sql('select count(*) from shared_calendar_v1.rollout_owner;'),'1');
 assert.match(sql(file('operations/prod/cal-shared/10-verify-existing-function-coverage-candidate.sql')),/^t\|t\|3\|1\|0$/);
 const conflict=id();
 sql("insert into public.interactions(id,user_id,provider,interaction_type,occurred_at,subject,user_notes_raw) values('"+conflict+"','"+user+"','icalendar','calendar',now(),'Another fixture','Preserve too'); insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id,metadata) values('"+user+"','"+conflict+"','icalendar','ics_import','calendar_event','"+conflict+"','{\"ics_import\":{\"uid\":\"owner-only-test\",\"organizer\":{\"email\":\"organizer@example.invalid\"}}}');");
 const countOrigin=()=>sql("select count(*) from shared_calendar_v1.history_origin where owner_id='"+user+"';");
 const beforeConflict=countOrigin();
 denied(()=>call(user,'manager_status'),/CAL_HISTORY_AMBIGUOUS/);
 equal(countOrigin(),beforeConflict);
 equal(sql("select user_notes_raw from public.interactions where id='"+conflict+"';"),'Preserve too');
 console.log('PASS: perfiles, OAuth, calendario abierto sin piloto, aislamiento de dueño y auditoría.');
}
