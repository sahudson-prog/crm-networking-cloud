begin;
set local lock_timeout='4s';
do $$ begin
 if current_user<>'postgres' or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 then raise exception 'STOP: unexpected environment'; end if;
 update shared_calendar_v1.gate set manager_enabled=true where singleton and v2_retired and manual_engine and not manager_enabled;
 if not found then raise exception 'STOP: manager state'; end if;
end $$;
commit;
