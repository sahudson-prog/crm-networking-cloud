-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin read only;
set local search_path=pg_catalog;
set local lock_timeout='4s';
do $state$
declare g shared_calendar_v1.gate; n integer; old boolean;
begin
 select * into strict g from shared_calendar_v1.gate where singleton;
 select count(*) into n from shared_calendar_v1.rollout_owner;
 old:=has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE');
 if old=g.v2_retired or g.manager_enabled<>g.manual_engine or
 (g.manual_engine and (not g.v2_retired or n=0 or not (select rolcanlogin from pg_roles where rolname='cc_calendar_runtime'))) or
 (not g.v2_retired and n<>0) or not has_function_privilege('service_role','public.finalize_google_connected_account_verified(uuid,text,text[])','EXECUTE')
 then raise exception 'STOP: inconsistent gates or privileges';end if;
end $state$;
select v2_retired,manual_engine,manager_enabled,(select count(*) from shared_calendar_v1.rollout_owner) as admitted,
 (select rolcanlogin from pg_roles where rolname='cc_calendar_runtime') as runtime_login from shared_calendar_v1.gate where singleton;
select exists(select from shared_calendar_v1.rollout_owner where owner_id=:'calendar_owner'::uuid) as enrolled;
rollback;
select 'PASS: observed cohort membership';
