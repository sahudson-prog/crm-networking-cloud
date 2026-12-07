-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin;
set local search_path=pg_catalog;
set local lock_timeout='4s';
do $$begin if current_user<>'postgres' or session_user<>'postgres' then raise exception 'STOP: operator';end if;end $$;
update shared_calendar_v1.gate set manual_engine=false,manager_enabled=false where singleton and v2_retired;
do $$begin if not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine and not manager_enabled) then raise exception 'STOP: not retired';end if;end $$;
commit;
select 'PASS: engine stopped; V2 remains retired';
