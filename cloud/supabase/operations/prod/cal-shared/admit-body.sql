do $first$
begin
 if exists(select from shared_calendar_v1.rollout_owner) or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine and not manager_enabled for update)
 then raise exception 'STOP: expected initial cut';end if;
 update shared_calendar_v1.gate set manual_engine=true,manager_enabled=true where singleton;
end $first$;
