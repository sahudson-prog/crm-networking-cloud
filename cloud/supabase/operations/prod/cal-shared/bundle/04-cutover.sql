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

set local lock_timeout='3s';
set local search_path=pg_catalog;
do $cut$
declare gate shared_calendar_v1.gate; f text; r text;
begin
 select * into strict gate from shared_calendar_v1.gate where singleton for update;
 if current_user<>'postgres' or gate.manual_engine or gate.v2_retired then raise exception 'STOP: unexpected gate'; end if;
 -- A pre-bridge transaction may not have taken the row lock. Use a short quiet window.
 if exists(select from pg_stat_activity where datid=(select oid from pg_database where datname=current_database())
   and pid<>pg_backend_pid() and backend_type='client backend' and
   (state is null or state='disabled' or xact_start is not null)) then
   raise exception 'STOP: active or unobservable client transaction; retry in a quiet window'; end if;
 if exists(select from public.calendar_sync_state_v2 where active_run is not null and
   (lease_until is null or lease_until>clock_timestamp())) then raise exception 'STOP: live or ambiguous V2 lease'; end if;
 if not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE') or
    not has_function_privilege('service_role','public.finalize_google_connected_account_verified(uuid,text,text[])','EXECUTE')
 then raise exception 'STOP: legacy boundary drift'; end if;
 revoke execute on function public.calendar_manual_sync_v2(uuid,uuid,text,jsonb) from authenticated;
 foreach f in array array['public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)',
  'public.apply_calendar_discovery_v1(uuid,jsonb)','public.reconcile_calendar_event_v1(uuid,uuid,timestamptz,timestamptz,jsonb,integer)',
  'public.apply_google_interaction_sync_internal_v2(uuid,jsonb)'] loop
  foreach r in array array['anon','authenticated','service_role','supabase_auth_admin','cc_calendar_runtime'] loop
    if has_function_privilege(r,f,'EXECUTE') then raise exception 'STOP: live Calendar writer % / %',r,f; end if;
  end loop;
 end loop;
 update shared_calendar_v1.gate set v2_retired=true where singleton;
end $cut$;

set local search_path=pg_catalog;
do $acl$
declare f regprocedure; r text;
begin
 if not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine)
 then raise exception 'STOP: not in retirement-only state'; end if;
 foreach f in array array[
   'public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)'::regprocedure,
   'public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)'::regprocedure,
   'public.apply_calendar_discovery_v1(uuid,jsonb)'::regprocedure,
   'public.prepare_calendar_reconciliation_v1(uuid,timestamptz,timestamptz,jsonb,boolean)'::regprocedure,
   'public.reconcile_calendar_event_v1(uuid,uuid,timestamptz,timestamptz,jsonb,integer)'::regprocedure,
   'public.finish_calendar_reconciliation_v1(uuid,timestamptz,timestamptz)'::regprocedure,
   'public.apply_google_interaction_sync_internal_v2(uuid,jsonb)'::regprocedure
 ] loop
   if (select proowner from pg_proc where oid=f)<>'postgres'::regrole or
      exists(select from pg_proc p,lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
             where p.oid=f and a.grantee<>p.proowner)
   then raise exception 'STOP: legacy writer not owner-only'; end if;
   foreach r in array array['anon','authenticated','service_role','supabase_auth_admin','cc_calendar_runtime'] loop
     if has_function_privilege(r,f,'EXECUTE') then raise exception 'STOP: inherited legacy access'; end if;
   end loop;
 end loop;
end $acl$;
-- Same PostgREST role for an ordinary authenticated actor and an application administrator.
set local role authenticated;
do $old_client$
begin
 begin
   perform public.calendar_manual_sync_v2(null::uuid,null::uuid,'status','{}'::jsonb);
   raise exception 'STOP: old RPC callable';
 exception when insufficient_privilege then
   if sqlerrm not like 'permission denied for function calendar_manual_sync_v2%' then raise; end if;
 end;
end $old_client$;
reset role;
do $first$
begin
 if exists(select from shared_calendar_v1.rollout_owner) or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine and not manager_enabled for update)
 then raise exception 'STOP: expected initial cut';end if;
 update shared_calendar_v1.gate set manual_engine=true,manager_enabled=true where singleton;
end $first$;
set local statement_timeout='60s';
select set_config('coffeecito.release_owner', :'calendar_owner',true) is not null as owner_parameter_bound;
do $admit$
declare u uuid:=current_setting('coffeecito.release_owner')::uuid; e uuid;
begin
 if not exists(select from shared_calendar_v1.gate where singleton and manual_engine and manager_enabled and v2_retired for update)
 or not exists(select from pg_roles where rolname='cc_calendar_runtime' and rolcanlogin and not (rolsuper or rolbypassrls or rolreplication or rolcreaterole or rolcreatedb or rolinherit))
 or exists(select from pg_auth_members where member='cc_calendar_runtime'::regrole)
 or has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
 then raise exception 'STOP: gate/executor not ready';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 if not exists(select from auth.users where id=u and email_confirmed_at is not null)
 or not coalesce(public.current_user_has_app_access(),false)
 or not coalesce(public.current_user_has_capability('interactions.sync_calendar'),false)
 then raise exception 'STOP: owner not eligible; do not grant permissions';end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));
 if exists(select from shared_calendar_v1.history_input where owner_id=u and not recurring
   and nullif(trim(ics#>>'{organizer,email}'),'') is not null and nullif(ics->>'uid','') is not null
   group by lower(trim(ics#>>'{organizer,email}')),ics->>'uid' having count(distinct interaction_id)>1)
 then raise exception 'STOP: ambiguous origin spans distinct history records; no automatic merge';end if;
 insert into shared_calendar_v1.rollout_owner(owner_id) values(u);
 perform shared_calendar_v1.require_engine();
 perform shared_calendar_v1.prepare_history(u);
 perform shared_calendar_v1.ensure_fallback(u);
 for e in select distinct event_id from shared_calendar_v1.manager_matches where owner_id=u and not omitted and not series and links<>'[]' order by 1 loop
  perform shared_calendar_v1.refresh_projection(u,e);
 end loop;
end $admit$;
commit;
select 'PASS: V2 denied; first cohort admitted';
