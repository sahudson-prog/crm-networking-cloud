-- Candidate only. Aggregate scope; no identifiers. Not a substitute for environment approval.
begin transaction read only;
set local search_path = pg_catalog;
set local statement_timeout = '20s';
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

-- Cost estimate, not authorization. Closed/archived counts may overlap.
select 'review_exclusive_rewrite' as baseline,
  pg_catalog.pg_total_relation_size('public.objectives'::regclass) as current_bytes_including_indexes,
  count(*) as physical_rows,
  count(*) filter (where o.objective_type in ('INDUSTRY','COMPANY','ROLE')) as to_initialize,
  count(*) filter (where o.objective_type in ('INDUSTRY','COMPANY','ROLE') and not o.is_active) as archived,
  count(*) filter (where o.objective_type in ('INDUSTRY','COMPANY','ROLE') and c.status='closed') as closed_cycle,
  count(*) filter (where o.objective_type='FUNCTION') as legacy_untouched
from public.objectives o left join public.networking_cycles c on c.id = o.cycle_id and c.user_id = o.user_id;
rollback;
