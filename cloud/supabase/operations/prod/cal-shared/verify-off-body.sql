do $off$
declare n oid:='shared_calendar_v1'::regnamespace; rt oid:='cc_calendar_runtime'::regrole; a text;
begin
 if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manager_enabled and not manual_engine)
 or exists(select from shared_calendar_v1.rollout_owner) or exists(select from shared_calendar_v1.source)
 or not exists(select from pg_roles where oid=rt and not (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolinherit))
 or exists(select from pg_auth_members where member=rt or (roleid=rt and member<>'postgres'::regrole))
 or not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
 or not has_function_privilege('service_role','public.finalize_google_connected_account_verified(uuid,text,text[])','EXECUTE')
 or to_regclass('shared_calendar_v1.one_connected_feed_per_owner') is null
 or exists(select from pg_class where relnamespace=n and relkind='r' and not relrowsecurity)
 or exists(select from pg_proc where pronamespace=n and prosrc like '%test_only%')
 or not has_function_privilege(rt,'shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 or exists(select from pg_proc where pronamespace=n and oid<>'shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and has_function_privilege(rt,oid,'EXECUTE'))
 or exists(select from pg_class where relnamespace=n and relkind in ('r','v') and has_any_column_privilege(rt,oid,'SELECT,INSERT,UPDATE,REFERENCES'))
 then raise exception 'STOP: dark install or ownership/ACL drift';end if;
 foreach a in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
  if has_schema_privilege(a,n,'USAGE') then raise exception 'STOP: private schema exposed';end if;
 end loop;
end $off$;
