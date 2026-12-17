-- PROD CONTRACT CHANGE RED. Candidate only, no EXECUTE grant for the new writer.
-- Separate owner decision: maintenance window for a one-time physical rewrite (including
-- indexes, disk and WAL), initializing this new field even on archived and closed cycles.
-- If not approved, STOP. A smaller active-cycle-only DML backfill cannot cover closed cycles.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
lock table public.objectives in access exclusive mode;
-- Recheck the same snapshot body, invoker and ACL in the installation transaction.
do $baseline$
declare
  snapshot oid := pg_catalog.to_regprocedure('public.current_user_tracking_snapshot_v1()');
begin
  if exists (select 1 from (values ('anon'),('authenticated'),('service_role'),('supabase_auth_admin')) r(name)
      where pg_catalog.to_regrole(r.name) is null) then raise exception 'STOP: role baseline'; end if;
  if current_user <> 'postgres' or not exists (
    select 1 from pg_catalog.pg_proc p where p.oid = snapshot and not p.prosecdef
      and p.provolatile = 's' and p.prorettype = 'jsonb'::regtype
      and p.proowner = 'postgres'::regrole and p.proconfig in (array['search_path='],array['search_path=""'])
      and pg_catalog.md5(replace(replace(p.prosrc, chr(13)||chr(10), chr(10)), chr(13), chr(10))) = 'd626092644173bd309046760bb0c3436'
      and pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      and not exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        where a.grantee <> p.proowner and (a.grantee <> 'authenticated'::regrole or a.is_grantable))
  ) then raise exception 'STOP: planning snapshot baseline'; end if;

  if exists (select 1 from (values
    ('objectives','id','uuid'), ('objectives','user_id','uuid'), ('objectives','cycle_id','uuid'),
    ('objectives','objective_type','text'), ('objectives','is_active','bool'), ('objectives','updated_at','timestamptz'),
    ('networking_cycles','id','uuid'), ('networking_cycles','user_id','uuid'), ('networking_cycles','status','text')
  ) dependency(rel,col,typ) where not exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid
    where c.oid = pg_catalog.to_regclass('public.'||dependency.rel)
      and c.relrowsecurity and c.relowner = 'postgres'::regrole
      and pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT')
      and a.attname = dependency.col and not a.attisdropped and a.atttypid = dependency.typ::regtype
  )) or not exists (
    select 1 from pg_catalog.pg_trigger where tgrelid='public.objectives'::regclass
    and tgfoid='public.guard_objective_write_r2b()'::regprocedure and tgenabled in ('O','A') and (tgtype & 23) = 23
  ) or not exists (
    select 1 from pg_catalog.pg_trigger where tgrelid='public.objectives'::regclass
    and tgfoid='public.set_updated_at()'::regprocedure and tgenabled in ('O','A') and (tgtype & 19) = 19
  ) or pg_catalog.to_regprocedure('public.assert_networking_context_r2b(uuid,uuid,text)') is null
    or pg_catalog.to_regprocedure('public.current_networking_context_r2b(uuid)') is null
    or pg_catalog.to_regprocedure('public.current_user_has_app_access()') is null
    or pg_catalog.to_regprocedure('auth.uid()') is null
    then raise exception 'STOP: planning dependencies or guards'; end if;

  if exists (select 1 from pg_catalog.pg_attribute where attrelid='public.objectives'::regclass
               and attname='coffee_goal' and not attisdropped)
    or exists (select 1 from pg_catalog.pg_proc where pronamespace='public'::regnamespace
               and proname in ('init_objective_coffee_goal','set_objective_coffee_goal_r2b'))
    or exists (select 1 from pg_catalog.pg_trigger where tgrelid='public.objectives'::regclass
               and tgname='init_objective_coffee_goal')
    or exists (select 1 from pg_catalog.pg_constraint where conrelid='public.objectives'::regclass
               and conname='objectives_coffee_goal_range')
    then raise exception 'STOP: existing or partial planning goals install'; end if;

  -- First installation only. No repairs or reinterpretation of an existing column.
  if current_setting('server_version_num')::integer < 130000
    or not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid=c.oid
      where c.oid='public.objectives'::regclass and c.relkind='r' and not c.relispartition
        and a.attname='objective_type' and a.attgenerated='' and not a.attisdropped)
    or exists (select 1 from pg_catalog.pg_inherits where 'public.objectives'::regclass in (inhrelid,inhparent))
    then raise exception 'STOP: unsupported objectives initialization'; end if;
  if exists (select 1 from public.objectives o
    left join public.networking_cycles c on c.id=o.cycle_id and c.user_id=o.user_id
    where o.objective_type in ('INDUSTRY','COMPANY','ROLE')
      and (c.status is null or c.status not in ('active','closed')))
    then raise exception 'STOP: priority without a verified owner and cycle'; end if;
end;
$baseline$;

-- Materialize defaults once as part of the new column, not as edits to closed cycles.
-- DROP EXPRESSION retains the stored integers and makes the field editable. No row
-- trigger, timestamp, owner/cycle guard, RLS policy or application privilege is overridden.
alter table public.objectives add column coffee_goal integer generated always as
  (case objective_type when 'INDUSTRY' then 20 when 'COMPANY' then 5 when 'ROLE' then 10 end) stored;
alter table public.objectives alter column coffee_goal drop expression;
alter table public.objectives
  add constraint objectives_coffee_goal_range check (coffee_goal between 0 and 999);

-- Initialize only on creation. Later reads and ordinary edits never replace null or zero.
create function public.init_objective_coffee_goal() returns trigger
language plpgsql security invoker set search_path = '' as $init$
begin
  if coalesce(new.coffee_goal,0)=0 and new.objective_type in ('INDUSTRY','COMPANY','ROLE') then
    new.coffee_goal := case new.objective_type when 'INDUSTRY' then 20 when 'COMPANY' then 5 when 'ROLE' then 10 end;
  end if;
  return new;
end;
$init$;
revoke all on function public.init_objective_coffee_goal() from public,anon,authenticated,service_role,supabase_auth_admin;
create trigger init_objective_coffee_goal before insert on public.objectives
  for each row execute function public.init_objective_coffee_goal();

-- Same authorization and transaction lock as save_objective_r2b, never rewrite an entire priority.
create function public.set_objective_coffee_goal_r2b(
  p_expected_cycle_id uuid, p_expected_context text, p_objective_id uuid,
  p_expected_updated_at timestamptz, p_goal integer
) returns jsonb language plpgsql security definer set search_path = '' as $writer$
declare v_owner uuid := auth.uid(); v_result jsonb;
begin
  if v_owner is null or public.current_user_has_app_access() is not true then
    raise exception 'app_access_denied' using errcode='42501';
  end if;
  if p_expected_cycle_id is null or p_goal is null or p_goal not between 1 and 999 then
    raise exception 'objective_value_invalid' using errcode='22023';
  end if;
  perform public.assert_networking_context_r2b(v_owner,p_expected_cycle_id,p_expected_context);
  update public.objectives o set coffee_goal=p_goal
    where o.user_id=v_owner and o.cycle_id=p_expected_cycle_id and o.id=p_objective_id
      and o.updated_at=p_expected_updated_at and o.is_active and o.objective_type in ('INDUSTRY','COMPANY','ROLE')
    returning pg_catalog.jsonb_build_object('id',o.id,'coffee_goal',o.coffee_goal,'coffee_goal_version',o.updated_at)
      into v_result;
  if not found then raise exception 'networking_context_stale' using errcode='40001'; end if;
  return v_result;
end;
$writer$;
revoke all on function public.set_objective_coffee_goal_r2b(uuid,text,uuid,timestamptz,integer)
  from public,anon,authenticated,service_role,supabase_auth_admin;

-- Keep v1 identity, invoker, ACL, scope and entire body apart from the pinned priority projection.
do $projection$
declare
  original text := pg_catalog.pg_get_functiondef('public.current_user_tracking_snapshot_v1()'::regprocedure);
  anchor text := $before$select o.id,o.objective_name,o.objective_type,o.priority_level$before$;
  addition text := $after$select o.id,o.objective_name,o.objective_type,o.priority_level,o.coffee_goal,
      o.updated_at as coffee_goal_version,
      pg_catalog.has_function_privilege('public.set_objective_coffee_goal_r2b(uuid,text,uuid,timestamptz,integer)','EXECUTE') as coffee_goal_editable$after$;
begin
  if cardinality(string_to_array(original,anchor)) <> 2 then raise exception 'STOP: snapshot projection'; end if;
  execute replace(original,anchor,addition);
end;
$projection$;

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
commit;
