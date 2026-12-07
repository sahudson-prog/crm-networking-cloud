-- DEV wwlbxrdnrojqkhdxkzdx only. One read-only statement; inspect the project in the editor first.
-- This describes the present catalog, not a past connection attempt. No password/hash inspection.
with runtime as (
  select oid,rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolinherit,rolreplication,rolbypassrls,rolvaliduntil,rolconnlimit
  from pg_catalog.pg_roles where rolname='cc_calendar_runtime'
), admin_role as (
  select oid,rolsuper,rolcreaterole from pg_catalog.pg_roles where rolname='postgres'
), gates as (
  select count(*) as gate_rows, bool_or(v2_retired) as v2_retired, bool_or(manual_engine) as manual_engine
  from shared_calendar_v1.gate where singleton
), objects as (
  select pg_catalog.to_regnamespace('shared_calendar_v1') as ns,
         pg_catalog.to_regprocedure('shared_calendar_v1.manual_request(uuid,text,jsonb)') as rpc
)
select jsonb_build_object(
  'db_is_postgres',current_database()='postgres',
  'editor_session_is_postgres',session_user='postgres',
  'editor_effective_is_postgres',current_user='postgres',
  'db_writable',not pg_catalog.pg_is_in_recovery() and not current_setting('transaction_read_only')::boolean,
  'singleton_rows',g.gate_rows,'v2_retired',g.v2_retired,'manual_engine',g.manual_engine,
  'role_exists',r.oid is not null,'runtime_login',r.rolcanlogin,
  'runtime_restrictions',jsonb_build_object(
    'nosuper',not r.rolsuper,'nocreaterole',not r.rolcreaterole,'nocreatedb',not r.rolcreatedb,
    'noinherit',not r.rolinherit,'noreplication',not r.rolreplication,'nobypassrls',not r.rolbypassrls,
    'no_expiry',r.rolvaliduntil is null and r.oid is not null,'default_connlimit',r.rolconnlimit=-1,
    'memberships_as_member',(select count(*) from pg_catalog.pg_auth_members m where m.member=r.oid),
    'non_postgres_members',(select count(*) from pg_catalog.pg_auth_members m where m.roleid=r.oid and m.member<>a.oid)),
  'schema_usage',pg_catalog.has_schema_privilege(r.oid,o.ns,'USAGE'),
  'manual_rpc_execute',pg_catalog.has_function_privilege(r.oid,o.rpc,'EXECUTE'),
  'database_connect',pg_catalog.has_database_privilege(r.oid,current_database(),'CONNECT'),
  'postgres_can_manage_role',a.rolsuper or (a.rolcreaterole and
    (current_setting('server_version_num')::int<160000 or pg_catalog.pg_has_role(a.oid,r.oid,'MEMBER WITH ADMIN OPTION')))
) as diagnosis
from gates g cross join objects o left join runtime r on true left join admin_role a on true;
