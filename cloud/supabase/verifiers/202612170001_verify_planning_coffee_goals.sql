-- Read only. Expected immediately after installation, before any approval of writer access.
begin transaction read only;
set local search_path = pg_catalog;
set local statement_timeout = '20s';
do $verify$
declare
  writer oid := 'public.set_objective_coffee_goal_r2b(uuid,text,uuid,timestamptz,integer)'::regprocedure;
  initializer oid := 'public.init_objective_coffee_goal()'::regprocedure;
begin
  if not exists (select 1 from pg_catalog.pg_proc p
      where p.oid='public.current_user_tracking_snapshot_v1()'::regprocedure and not p.prosecdef
        and p.provolatile='s' and p.proowner='postgres'::regrole
        and p.proconfig in (array['search_path='],array['search_path=""'])
        and pg_catalog.md5(replace(replace(p.prosrc, chr(13)||chr(10), chr(10)), chr(13), chr(10)))='9c6b5c0fd28b864a17a780a44b780868'
        and pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
        and not exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
          where a.grantee <> p.proowner and (a.grantee <> 'authenticated'::regrole or a.is_grantable)))
    then raise exception 'STOP: snapshot postcondition'; end if;

  if pg_catalog.has_function_privilege('authenticated',writer,'EXECUTE')
    or exists (select 1 from pg_catalog.pg_proc p where p.oid in (writer,initializer)
      and (p.proowner <> 'postgres'::regrole or p.prosecdef <> (p.oid=writer)
        or p.proconfig is null or p.proconfig not in (array['search_path='],array['search_path=""'])
        or exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
          where a.grantee <> p.proowner)))
    then raise exception 'STOP: goal writer or initializer privileges'; end if;

  if not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid=c.oid
      where c.oid='public.objectives'::regclass and c.relrowsecurity and a.attname='coffee_goal'
      and a.atttypid='integer'::regtype and a.attgenerated='' and not a.atthasdef
      and not a.attnotnull and not a.attisdropped)
    or not exists (select 1 from pg_catalog.pg_constraint where conrelid='public.objectives'::regclass
      and conname='objectives_coffee_goal_range' and convalidated)
    or not exists (select 1 from pg_catalog.pg_trigger where tgrelid='public.objectives'::regclass
      and tgfoid=initializer and tgenabled in ('O','A') and tgtype=7)
    or not exists (select 1 from pg_catalog.pg_trigger where tgrelid='public.objectives'::regclass
      and tgfoid='public.guard_objective_write_r2b()'::regprocedure and tgenabled in ('O','A') and (tgtype & 23)=23)
    then raise exception 'STOP: objective contract'; end if;

  -- Check every owner, including archived priorities and closed cycles, before enabling edits.
  if exists (select 1 from public.objectives o
    where o.coffee_goal is distinct from
      case o.objective_type when 'INDUSTRY' then 20 when 'COMPANY' then 5 when 'ROLE' then 10 end)
    then raise exception 'STOP: incomplete or unexpected priority initialization'; end if;
end;
$verify$;
select 'PASS: planning goals installed; writer restricted' as verification;
rollback;
