-- Separate authorization AFTER retirement and negative smoke. DEV manual canary only.
begin;
set local lock_timeout='3s';
do $gate$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine for update)
 or has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
 or not exists(select from pg_roles where rolname='cc_calendar_runtime' and rolcanlogin and not rolsuper and not rolbypassrls
  and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit)
 or exists(select from pg_auth_members where member='cc_calendar_runtime'::regrole)
 then raise exception 'STOP: retirement or executor not ready'; end if;
 update shared_calendar_v1.gate set manual_engine=true where singleton;
end $gate$;
commit;
select 'PASS: DB manual gate ON';
