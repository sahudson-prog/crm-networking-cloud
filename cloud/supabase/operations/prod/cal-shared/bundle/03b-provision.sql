-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin;
set local search_path=pg_catalog;
set local lock_timeout='4s';
-- The runner must also pin the connection to project ppowxoglqspwvsgyxlft with verify-full.
do $prod$
begin
 if current_user <> 'postgres' or session_user <> 'postgres' or
    not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
    or exists(select from pg_attribute where attrelid='public.r2b_rollout_gate'::regclass and attname='additional_test_user_ids' and not attisdropped)
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.set_r2b_rollout_gate(text,uuid)'))
       is distinct from '867ff4ec5f934c919d7787342e74a70f'
    or to_regprocedure('public.bootstrap_public_registration_v1()') is null
 then raise exception 'STOP: expected integrated PROD baseline; never change R2-B to satisfy this check';end if;
end $prod$;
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
set local password_encryption='scram-sha-256';
\password cc_calendar_runtime
alter role cc_calendar_runtime login;
commit;
select 'PASS: dedicated LOGIN only; gates unchanged';
