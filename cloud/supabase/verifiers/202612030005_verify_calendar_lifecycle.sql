begin read only;
do $$ begin
 if (select count(*) from pg_class where oid in ('shared_calendar_v1.file_import'::regclass,'shared_calendar_v1.file_origin'::regclass,'shared_calendar_v1.file_member'::regclass,'shared_calendar_v1.file_participant'::regclass)
 and relrowsecurity)=4 and exists(select from pg_trigger where tgrelid='public.interactions'::regclass and tgname='protect_synced_dismiss' and tgenabled='O')
 and not exists(select from pg_proc p cross join unnest(array['anon','authenticated','service_role','cc_calendar_runtime']) r where p.pronamespace='shared_calendar_v1'::regnamespace
 and has_function_privilege(r,p.oid,'EXECUTE') and not(r='cc_calendar_runtime' and p.oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure))
 and has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 and not exists(select from unnest(array['file_import','file_member','file_origin','file_participant']) t cross join unnest(array['anon','authenticated','service_role','cc_calendar_runtime']) r
 where has_table_privilege(r,'shared_calendar_v1.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))
 and has_function_privilege('authenticated','public.apply_ics_file_v3(jsonb,jsonb,uuid,text)','EXECUTE')
 and not has_function_privilege('anon','public.apply_ics_file_v3(jsonb,jsonb,uuid,text)','EXECUTE')
 and exists(select from shared_calendar_v1.gate where singleton and manager_enabled and v2_retired and manual_engine)
 then return;end if;
 raise exception 'STOP: unexpected lifecycle installation/ACL';
end $$;
select 'PASS: lifecycle installed; V2 retired';
rollback;
