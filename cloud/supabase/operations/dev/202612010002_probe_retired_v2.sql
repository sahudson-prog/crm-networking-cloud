-- DEV operator, after the retirement COMMIT and before activation. No calendar contents.
begin read only;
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
rollback;
