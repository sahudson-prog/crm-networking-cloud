-- Recovery only: keep the original manual reader, saved decisions and historical data.
begin;
set local lock_timeout='4s';
do $$ begin
 if current_user<>'postgres' or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only') then raise exception 'STOP: DEV only'; end if;
 update shared_calendar_v1.gate set manager_enabled=false where singleton and manager_enabled and manual_engine and v2_retired;
 if not found then raise exception 'STOP: unexpected state'; end if;
end $$;
commit;
