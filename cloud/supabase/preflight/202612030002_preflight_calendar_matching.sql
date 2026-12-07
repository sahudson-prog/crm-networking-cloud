begin read only;
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine and manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 or not exists(select from pg_proc where oid='public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)'::regprocedure and prosecdef
 and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='a02502b91beec6b9222f2e225a3b2afe')
 or to_regclass('shared_calendar_v1.match_work') is not null
 or exists(select from (values ('shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure,'78ee00d956e0be76446f1ae89b9ad1c0',true),
 ('shared_calendar_v1.refresh_projection(uuid,uuid)'::regprocedure,'b8df5a06449924b9b141cb5577101aa1',false)) v(fn,body,definer)
 left join pg_proc p on p.oid=v.fn where p.proowner is distinct from 'postgres'::regrole or p.prosecdef is distinct from v.definer
 or p.proconfig is distinct from array['search_path=""'] or md5(replace(p.prosrc,E'\r\n',E'\n')) is distinct from v.body)
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 then raise exception 'STOP: expected corrected DEV manager 202612030001; do not replay migrations'; end if;
 perform m.guest_key,m.contact_id,m.evidence from shared_calendar_v1.manager_lines m limit 0;
 perform e.user_id,e.contact_id,e.normalized_email,e.is_primary,e.source from public.contact_emails e limit 0;
 if not exists(select from pg_index i where i.indrelid='public.contact_emails'::regclass and i.indisunique and i.indisvalid and i.indpred is null
 and (select array_agg(a.attname::text order by a.attname) from unnest(i.indkey) k join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k)=array['contact_id','normalized_email','user_id'])
 then raise exception 'STOP: missing per-contact email uniqueness'; end if;
end $baseline$;
select 'PASS' preflight;
commit;
