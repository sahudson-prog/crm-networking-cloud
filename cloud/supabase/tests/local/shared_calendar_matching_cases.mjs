import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
export async function matchingCases({u,c,d,x,s,e,g,sql,file,call,request,denied,equal,name}){
 const second='second@example.invalid', outsider=randomUUID();
 const ctx=sql(`select public.current_networking_context_r2b('${u}')`);
 const asUser=q=>request(u,q+';'), add=(cid,mail)=>asUser(`insert into public.contact_emails(user_id,contact_id,email,normalized_email) values('${u}','${cid}','${mail}','${mail}')`);
 const rows=()=>call('manager_list',{after:0}).rows, line=(key=g)=>rows().find(r=>r.event_id===e&&r.guest_key===key);
 const edit=(l,intent,contact=null,extra={})=>call('manager_edit',{event:e,guest:l.guest_key,evidence:l.evidence,revision:l.revision,intent,contact,...extra});
 const choices=(l,contact)=>call('manager_options',{event:e,guest:l.guest_key,revision:l.revision,evidence:l.evidence,contact}).options;
 const pcount=()=>Number(sql(`select count(*) from public.interaction_participants where interaction_id=(select interaction_id from shared_calendar_v1.projection where event_id='${e}')`));
 add(c,g);sql(file('preflight/202612030002_preflight_calendar_matching.sql'));sql(file('migrations/202612030002_calendar_matching.sql'));
 equal(line().links.length,1);equal(pcount(),1);
 const h=sql(`select interaction_id from shared_calendar_v1.projection where event_id='${e}'`);sql(`update public.interactions set user_notes_raw='KEEP' where id='${h}'`);
 asUser(`insert into public.contacts(id,user_id,display_name,networking_focus,networking_write_context) values('${outsider}','${u}','Fixture',false,'${ctx}');insert into public.contact_emails(user_id,contact_id,email,normalized_email) values('${u}','${outsider}','${g}','${g}');`);
 equal(line().links.length,2);equal(pcount(),2);denied(()=>edit(line(),'unlink'),/EMAIL_BACKED/);
 add(c,second);equal(pcount(),2);edit(line(),'toggle');equal(pcount(),1);equal(line().links.length,2);
 asUser(`delete from public.contact_emails where user_id='${u}' and contact_id='${outsider}'`);equal(line().omitted,true);
 edit(line(),'toggle');equal(pcount(),1);
 asUser(`update public.contact_emails set normalized_email='changed@example.invalid',email='changed@example.invalid' where user_id='${u}' and normalized_email='${g}'`);
 equal(line().links.length,0);assert.ok(choices(line(),d).some(o=>o.email===g));edit(line(),'link',d);equal(line().links[0].backed,false);
 add(x,g);equal(line().links.length,2);edit(line(),'link',outsider);equal(line().contact_id,outsider);
 edit(line(),'toggle');edit(line(),'unlink');equal(line().omitted,true);asUser(`delete from public.contact_emails where contact_id='${x}'`);
 equal(line().links.length,0);edit(line(),'toggle');equal(line().omitted,false);
 const before=line();denied(()=>edit(before,'link',d,{add_email:'forged@example.invalid'}),/EMAIL_STALE/);
 edit(before,'link',d,{add_email:g});equal(edit(before,'link',d,{add_email:g}).stale,true);
 equal(line().links[0].backed,true);denied(()=>edit(line(),'unlink'),/EMAIL_BACKED/);
 asUser(`update public.contacts set is_active=false,networking_write_context='${ctx}' where id='${d}'`);equal(line().links.length,0);
 asUser(`update public.contacts set is_active=true,networking_write_context='${ctx}' where id='${d}'`);equal(line().links.length,1);
 asUser(`delete from public.contact_emails where contact_id='${d}'`);equal(line().links[0].backed,false);
 equal(sql(`select user_notes_raw from public.interactions where id='${h}'`),'KEEP');equal(sql('select count(*) from public.interactions'),'1');
 denied(()=>call('manager_list',{after:0},outsider),/DENIED/);
 // A stale contact editor only removes addresses it actually saw, preserving a later enrichment and its original primary.
 asUser(`select public.contact_email_delta_v1('${x}','{}',array['base@example.invalid']);
 select public.contact_email_delta_v1('${x}','{}',array['concurrent@example.invalid']);
 select public.contact_email_delta_v1('${x}',array['base@example.invalid'],array['replacement@example.invalid']);`);
 equal(sql(`select string_agg(normalized_email,',' order by normalized_email) from public.contact_emails where contact_id='${x}'`),'concurrent@example.invalid,replacement@example.invalid');
 equal(sql(`select normalized_email from public.contact_emails where contact_id='${x}' and is_primary`),'replacement@example.invalid');
 await Promise.all(['one','two'].map(tag=>promisify(execFile)('docker',['exec',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-h','127.0.0.1','-U','postgres','-d','postgres','-c',`begin;set local role authenticated;set local request.jwt.claim.sub='${u}';
  select public.contact_email_delta_v1('${x}','{}',array['${tag}@example.invalid']);select pg_sleep(0.3);commit;`],{timeout:15000})));
 equal(sql(`select count(*) from public.contact_emails where contact_id='${x}' and normalized_email in('one@example.invalid','two@example.invalid')`),'2');
 equal(sql(`select normalized_email from public.contact_emails where contact_id='${x}' and is_primary`),'replacement@example.invalid');
 // Real merge writer retains its own validation; reconcile once after its participant moves and deduplication.
 asUser(`delete from public.contact_emails where contact_id='${c}' and normalized_email='${second}'`);
 edit(line(second),'link',outsider);add(outsider,g);
 asUser(`select public.merge_contacts_deep_r2b('${ctx.split(':')[1]}','${ctx}','${x}',array['${outsider}']::uuid[],
  '{"name":"Merged","networkingStatus":"Pendiente","focus":false,"emails":["${g}"]}','fixture');`);
 equal(line(second).contact_id,x);equal(line().links.filter(v=>v.backed).map(v=>v.id),[x]);
 equal(sql(`select count(*) from public.interaction_participants where interaction_id='${h}' and contact_id='${x}'`),'1');
 // Capture an ICS Apply transaction AFTER both source and participants exist. Don't infer identity from free text.
 const legacy=randomUUID();sql(`insert into public.interactions(id,user_id,interaction_type,subject,occurred_at) values('${legacy}','${u}','calendar','ICS',now())`);
 asUser(`insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id,source_detail,metadata)
 values('${u}','${legacy}','icalendar','ics_import','calendar_event','fixture-ics','write to description@example.invalid',
 '{"ics_import":{"uid":"fixture-ics","attendees":[{"email":"${g}"}]}}')`);
 equal(sql(`select count(*) from public.interaction_participants where interaction_id='${legacy}' and contact_id='${x}'`),'1');
 const run=randomUUID();sql(`insert into shared_calendar_v1.secret values('${u}','${s}',1,decode(repeat('ab',40),'hex'),decode(repeat('cd',32),'hex'))`);
 const t=call('claim',{source:s,run}), args={source:s,run,revision:t.revision,generation:t.generation,history:t.history,
 snapshot:{name:'Synthetic',events:[{uid:'fresh',title:'Fresh',start:new Date().toISOString(),timeReliable:true,recurring:false,cancelled:false,guests:[{email:g}],descriptionEmails:['free@example.invalid']},
 {uid:'series',title:'Recurring',recurring:true,cancelled:false,timeReliable:false,guests:[{email:g}]}]}};
 call('apply',args);call('apply',args);
 const fresh=rows().find(z=>z.title==='Fresh'),series=rows().find(z=>z.title==='Recurring');equal(fresh.links.map(v=>v.id),[x]);equal(series.links.length,0);equal(series.omitted,true);
 equal(sql(`select count(*) from shared_calendar_v1.projection where event_id='${fresh.event_id}'`),'1');
 equal(sql(`select count(*) from shared_calendar_v1.calendar_addresses('${u}','${fresh.event_id}') where kind='description'`),'1');
 equal(sql(file('verifiers/202612030002_verify_calendar_matching.sql')),'PASS');
 // 05 corrective: history imported with the attendee snapshot only on the interaction, or a legacy TO role.
 const historical=[];
 for(const [kind,role] of [['ics','CHAIR'],['calendar',' TO '],['calendar','MATCH']]){
  const hid=randomUUID(),external=randomUUID();
  sql(`insert into public.interactions(id,user_id,interaction_type,subject,occurred_at,metadata)
    values('${hid}','${u}','calendar','${external}',now(),'${kind==='ics'?JSON.stringify({ics_import:{attendees:[{email:g}]}}):'{}'}');
    insert into public.external_interaction_sources(user_id,interaction_id,provider,source_service,external_object_type,external_id)
    values('${u}','${hid}','${kind==='ics'?'icalendar':'google'}','${kind==='ics'?'ics_import':'calendar'}','calendar_event','${external}');
    insert into public.interaction_participants(user_id,interaction_id,contact_id,email_identity,role) values('${u}','${hid}','${x}','${g}','${role}');`);
  historical.push(external);
 }
 const historicLine=i=>rows().find(r=>r.title===historical[i]&&r.guest_key===g);
 equal(historicLine(0).links[0].backed,false);equal(historicLine(1).links[0].backed,false);
 equal(sql(file('preflight/202612030003_preflight_calendar_link_evidence.sql')),'PASS');
 sql(file('migrations/202612030003_calendar_link_evidence.sql'));
 const onLine=(l,intent,contact=null)=>call('manager_edit',{event:l.event_id,guest:l.guest_key,revision:l.revision,evidence:l.evidence,intent,contact});
 for(const i of [0,1]){
  equal(historicLine(i).links[0].backed,true);
  denied(()=>onLine(historicLine(i),'link',c),/EMAIL_BACKED/);denied(()=>onLine(historicLine(i),'unlink'),/EMAIL_BACKED/);
  onLine(historicLine(i),'toggle');equal(historicLine(i).omitted,true);denied(()=>onLine(historicLine(i),'unlink'),/EMAIL_BACKED/);
  onLine(historicLine(i),'toggle');equal(historicLine(i).omitted,false);
 }
 equal(historicLine(2).links[0].backed,false);onLine(historicLine(2),'unlink');
 // A dormant manual decision must not unlock the active backed primary returned on this line.
 asUser(`delete from public.contact_emails where contact_id='${x}' and normalized_email='${g}'`);
 onLine(historicLine(1),'link',d);add(c,g);
 asUser(`update public.contacts set is_active=false,networking_write_context='${ctx}' where id='${d}'`);
 equal(historicLine(1).contact_id,d);equal(historicLine(1).links[0],{id:c,backed:true});
 denied(()=>onLine(historicLine(1),'unlink'),/EMAIL_BACKED/);denied(()=>onLine(historicLine(1),'link',x),/EMAIL_BACKED/);
 asUser(`update public.contacts set is_active=true,networking_write_context='${ctx}' where id='${d}'`);
 equal(historicLine(1).links[0],{id:d,backed:false});onLine(historicLine(1),'unlink');
 equal(historicLine(1).links,[{id:c,backed:true}]);
 equal(sql(file('verifiers/202612030003_verify_calendar_link_evidence.sql')),'PASS');
 console.log('PASS: ICS/V2 historical email, omit/restore, server-side lock, inference excluded.');
 console.log('PASS: matching/enrichment, concurrency preconditions, distinct participants, manual provenance, omission, lifecycle, history, ACL.');
}
