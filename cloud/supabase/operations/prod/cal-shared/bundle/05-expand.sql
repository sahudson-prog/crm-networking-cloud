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
select 'PASS: approved owner admitted';
