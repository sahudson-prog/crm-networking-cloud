-- Installation OFF only; no secrets, V2 drain or data reads required.
begin read only;
set local search_path=pg_catalog;
-- Shared prerequisite manifest. Inspect catalogs only; never call an application writer.
do $deps$
declare r record; issue text[]:='{}'; n oid; rid oid; fn pg_proc%rowtype; role_name text;
begin
  if current_user <> 'postgres' or current_setting('server_version_num')::integer < 150000 then
    raise exception 'STOP: use the expected owner and PostgreSQL 15+';
  end if;
  if not has_database_privilege(current_user,current_database(),'CREATE') or
     not has_schema_privilege(current_user,'public','USAGE') or not has_schema_privilege(current_user,'auth','USAGE')
     or not current_setting('check_function_bodies')::boolean then
    issue:=array_append(issue,'database CREATE/schema USAGE/function body validation');
  end if;
  foreach role_name in array array['authenticated','anon','service_role','supabase_auth_admin'] loop
    if to_regrole(role_name) is null then issue:=array_append(issue,'role '||role_name); end if;
  end loop;
  for r in select * from (values
    ('profiles','id:uuid'),
    ('contacts','id:uuid user_id:uuid is_active:boolean'),
    ('interactions','id:uuid user_id:uuid interaction_type:text occurred_at:timestamptz subject:text metadata:jsonb'),
    ('interaction_participants','user_id:uuid interaction_id:uuid contact_id:uuid email_identity:text'),
    ('external_interaction_sources','user_id:uuid interaction_id:uuid provider:text source_service:text external_object_type:text is_active:boolean prevent_reimport:boolean sync_status:text'),
    ('calendar_sync_state_v2','active_run:uuid lease_until:timestamptz')
  ) t(rel,columns) loop
    n:=to_regclass('public.'||r.rel);
    if not exists(select from pg_class where oid=n and relkind in ('r','p') and relrowsecurity)
      or not coalesce(has_table_privilege(current_user,n,'SELECT'),false) then
      issue:=array_append(issue,'table/RLS/SELECT public.'||r.rel);
    end if;
    for role_name in select unnest(string_to_array(r.columns,' ')) loop
      if not exists(select from pg_attribute where attrelid=n and attnum>0 and not attisdropped
        and attname=split_part(role_name,':',1) and atttypid=to_regtype(split_part(role_name,':',2))) then
        issue:=array_append(issue,r.rel||'.'||role_name);
      end if;
    end loop;
    if r.rel in ('contacts','interactions') and not coalesce(has_any_column_privilege(current_user,n,'UPDATE'),false)
    then issue:=array_append(issue,'FOR SHARE privilege public.'||r.rel); end if;
    if r.rel in ('profiles','contacts') and not exists(select from pg_index ix join pg_attribute a
        on a.attrelid=ix.indrelid and a.attname='id' and not a.attisdropped where ix.indrelid=n
        and ix.indisunique and ix.indisvalid and ix.indimmediate and ix.indpred is null
        and ix.indnkeyatts=1 and ix.indkey[0]=a.attnum and has_column_privilege(current_user,n,a.attnum,'REFERENCES')) then
      issue:=array_append(issue,'FK target '||r.rel||'.id');
    end if;
  end loop;
  if exists(select from pg_attribute where attrelid=to_regclass('public.interactions')
    and not attisdropped and attname in ('is_deleted','prevent_reimport') and atttypid<>'boolean'::regtype)
  then issue:=array_append(issue,'interactions optional lifecycle flags must be boolean if present'); end if;

  for r in select * from (values
    ('auth.uid()','uuid',null::boolean),
    ('public.current_user_has_app_access()','boolean',true),
    ('public.current_user_has_capability(text)','boolean',true),
    ('public.current_user_history_window_v1()','jsonb',true),
    ('public.assert_history_context_v1(jsonb)','timestamptz',false),
    ('public.opportunity_interaction_active_v1(jsonb)','boolean',false),
    ('public.apply_ics_import_v2(jsonb,jsonb)','jsonb',true),
    ('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','jsonb',true),
    ('public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)','jsonb',false),
    ('public.apply_calendar_discovery_v1(uuid,jsonb)','jsonb',false),
    ('public.reconcile_calendar_event_v1(uuid,uuid,timestamptz,timestamptz,jsonb,integer)','jsonb',false),
    ('public.apply_google_interaction_sync_internal_v2(uuid,jsonb)','jsonb',false)
  ) t(sig,result,client) loop
    select * into fn from pg_proc where oid=to_regprocedure(r.sig);
    if not found or fn.prokind<>'f' or fn.proretset or fn.prorettype<>to_regtype(r.result)
      or not has_function_privilege(current_user,fn.oid,'EXECUTE') then
      issue:=array_append(issue,'signature/result/EXECUTE '||r.sig); continue;
    end if;
    if r.client is null then continue; end if; -- auth.uid is managed by Supabase.
    if fn.proowner<>'postgres'::regrole or fn.prosecdef<>(r.sig<>'public.opportunity_interaction_active_v1(jsonb)')
      or fn.proconfig is distinct from array['search_path=""'] then
      issue:=array_append(issue,'ownership/security '||r.sig);
    end if;
    if exists(select from aclexplode(coalesce(fn.proacl,acldefault('f',fn.proowner))) ac
      where ac.grantee<>fn.proowner and (not r.client or ac.grantee is distinct from to_regrole('authenticated') or ac.is_grantable))
    then issue:=array_append(issue,'unexpected grant '||r.sig); end if;
    if r.sig='public.opportunity_interaction_active_v1(jsonb)' and
      md5(replace(fn.prosrc,E'\r\n',E'\n'))<>'02cd2b943a1f120ef3303192a953ab59' then
      issue:=array_append(issue,'lifecycle contract '||r.sig);
    end if;
    foreach role_name in array array['authenticated','anon','service_role','supabase_auth_admin'] loop
      rid:=to_regrole(role_name);
      if rid is not null and has_function_privilege(rid,fn.oid,'EXECUTE')<>(role_name='authenticated' and r.client)
      then issue:=array_append(issue,'EXECUTE '||role_name||' '||r.sig); end if;
    end loop;
  end loop;
  if cardinality(issue)>0 then raise exception 'STOP: incompatible shared calendar dependencies: %',array_to_string(issue,'; '); end if;
end $deps$;
do $baseline$
begin
  if current_user <> 'postgres' or current_setting('server_version_num')::integer < 150000 then
    raise exception 'STOP: use the expected owner and PostgreSQL 15+';
  end if;
  if to_regnamespace('shared_calendar_v1') is not null then raise exception 'STOP: foundation already or partially installed'; end if;
  if to_regprocedure('public.assert_history_context_v1(jsonb)') is null
    or to_regprocedure('public.current_user_history_window_v1()') is null
    or to_regprocedure('public.current_user_has_app_access()') is null
    or to_regprocedure('public.current_user_has_capability(text)') is null
    or to_regprocedure('public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)') is null
    or to_regprocedure('public.apply_google_interaction_sync_internal_v2(uuid,jsonb)') is null
    or to_regprocedure('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)') is null
    or to_regprocedure('public.apply_ics_import_v2(jsonb,jsonb)') is null then
    raise exception 'STOP: incomplete foundation prerequisites';
  end if;
  if not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.apply_ics_import_v2(jsonb,jsonb)','EXECUTE') then
    raise exception 'STOP: existing runtime boundary differs';
  end if;
  -- Namespace-specific defaults for public do not apply to a newly created schema.
  if exists(select from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
    where d.defaclrole='postgres'::regrole and d.defaclnamespace=0 and d.defaclobjtype in ('n','r','S','f')
      and a.grantee not in (0,'postgres'::regrole,'authenticated'::regrole,'anon'::regrole,'service_role'::regrole,'supabase_auth_admin'::regrole))
  then raise exception 'STOP: unexpected global default grant; review without changing permissions'; end if;
end $baseline$;
commit;
select 'PASS: shared calendar expansion preflight';
