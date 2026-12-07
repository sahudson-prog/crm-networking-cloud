begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
-- Prevent a new admission between checking legacy state and building the index.
lock table shared_calendar_v1.source in share mode;
do $gate$
declare affected bigint;
begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
   where singleton and g.manual_engine and g.manager_enabled and g.v2_retired and r.mode='test_only' and r.test_user_id is not null)
   or to_regprocedure('shared_calendar_v1.removal_scope(uuid,uuid,boolean)') is null
   or to_regclass('shared_calendar_v1.one_connected_feed_per_owner') is not null then
   raise exception 'STOP: expected DEV lifecycle 005 before slot installation';
 end if;
 select count(*) into affected from (select owner_id from shared_calendar_v1.source
   where kind = 'feed' and disconnected_at is null and removed_at is null group by owner_id having count(*) > 1) conflicts;
 if affected > 0 then raise exception 'STOP: % user(s) with multiple connected calendars; no automatic changes', affected; end if;
end $gate$;
create unique index one_connected_feed_per_owner on shared_calendar_v1.source (owner_id)
where kind = 'feed' and disconnected_at is null and removed_at is null;
commit;
