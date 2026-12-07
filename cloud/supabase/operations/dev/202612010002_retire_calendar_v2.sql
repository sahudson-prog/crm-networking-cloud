-- Separate operator authorization. Requires dormant bridge deployed and old pre-bridge transactions drained.
begin;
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
commit;
select 'PASS: V2 retired; shared engine still OFF';
