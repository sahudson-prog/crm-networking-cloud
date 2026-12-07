-- Recovery only; separate owner authorization after disabling the DEV manual route.
begin;
set local lock_timeout='3s';
do $recover$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine for update)
 or exists(select from shared_calendar_v1.source where active_run is not null and (lease_until is null or lease_until>clock_timestamp()))
 then raise exception 'STOP: unsafe to resume V2'; end if;
 update shared_calendar_v1.gate set v2_retired=false where singleton;
 grant execute on function public.calendar_manual_sync_v2(uuid,uuid,text,jsonb) to authenticated;
end $recover$;
commit;
select 'PASS: V2 restored, shared engine remains OFF';
