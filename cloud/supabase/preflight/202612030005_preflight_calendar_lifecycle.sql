begin read only;
do $gate$
begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
 where singleton and g.manual_engine and g.manager_enabled and g.v2_retired and r.mode='test_only' and r.test_user_id is not null)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and prosecdef
 and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='b9344e215108e1e0d05704083e1bef5e')
 or not exists(select from pg_proc where oid='shared_calendar_v1.prepare_history(uuid)'::regprocedure and md5(replace(prosrc,E'\r\n',E'\n'))='20aca941505b2b10e8188c925550f454')
 or not has_function_privilege('authenticated','public.apply_ics_import_v2(jsonb,jsonb)','EXECUTE')
 or to_regclass('shared_calendar_v1.file_import') is not null then raise exception 'STOP: lifecycle requires intact DEV 004'; end if;
 perform object_id,actor,object_type from public.audit_log limit 0;
end $gate$;
select 'PASS: DEV lifecycle baseline';
rollback;
