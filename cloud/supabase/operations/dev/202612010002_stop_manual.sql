-- Emergency isolation: no deletion, no implicit V2 restart. In-flight apply rechecks gate.
begin;
set local lock_timeout='5s';
update shared_calendar_v1.gate set manual_engine=false where singleton;
do $$begin
 if (select manual_engine from shared_calendar_v1.gate where singleton) is distinct from false then raise exception 'STOP: gate'; end if;
end$$;
commit;
select 'PASS: manual engine OFF';
