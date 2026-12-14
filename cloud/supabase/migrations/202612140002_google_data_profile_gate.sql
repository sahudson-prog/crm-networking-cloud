-- Candidate: provider OAuth for data, not Google sign-in. Preserve all other requirements.
begin;
do $patch$
declare
  target regprocedure := to_regprocedure('public.user_has_provider_rollout_for_user_v1(uuid,text)');
  source text;
  ddl text;
  needle constant text := 'where p_user_id is not null';
  role_check constant text := 'where p_user_id is not null
      and exists (
        select 1 from public.user_role_assignments a join public.app_roles r using (role_code)
        where a.user_id = p_user_id and a.role_code in (''system_admin'', ''beta_tester'')
          and a.is_active and r.is_active and a.starts_at <= now()
          and (a.expires_at is null or a.expires_at > now())
      )';
begin
  select replace(p.prosrc, chr(13), '') into source from pg_catalog.pg_proc p where p.oid=target;
  if md5(source) is distinct from '80d831fcd4a29397287059032f1afa99'
     or length(source)-length(replace(source,needle,'')) <> length(needle)
  then raise exception 'STOP: Google data rollout baseline differs'; end if;
  ddl:=replace(pg_get_functiondef(target),chr(13),'');
  execute replace(ddl,needle,role_check);
end $patch$;
commit;
