-- Immediate post-install check, not an activation verifier.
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
do $dark$
declare ns oid:='shared_calendar_v1'::regnamespace; own oid:='postgres'::regrole; t text; nonempty boolean;
  tables text[]:=array['gate','source','secret','event','observation','guest','guest_evidence','decision','receipt','conflict_resolution'];
begin
  if (select count(*) from shared_calendar_v1.gate)<>1 or
     (select manual_engine from shared_calendar_v1.gate where singleton) is distinct from false or
     not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE') or
     not has_function_privilege('authenticated','public.apply_ics_import_v2(jsonb,jsonb)','EXECUTE') then
    raise exception 'STOP: unexpected initial gate or existing writer unavailable';
  end if;
  -- Include PUBLIC and custom grantees, not just the currently known API roles.
  if exists(select from pg_namespace n where n.oid=ns and (n.nspowner<>own or exists
      (select from aclexplode(coalesce(n.nspacl,acldefault('n',own))) a where a.grantee<>own)))
    or exists(select from pg_class c where c.relnamespace=ns and (c.relowner<>own or exists
      (select from aclexplode(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,own))) a where a.grantee<>own)))
    or exists(select from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace=ns and a.attacl is not null)
    or exists(select from pg_proc p where p.pronamespace=ns and (p.proowner<>own or p.prosecdef or
      p.proconfig is distinct from array['search_path=""'] or exists
      (select from aclexplode(coalesce(p.proacl,acldefault('f',own))) a where a.grantee<>own))) then
    raise exception 'STOP: private object ownership, security or ACL drift';
  end if;
  if exists(select from unnest(array['anon','authenticated','service_role','supabase_auth_admin']) as roles(r)
    where has_schema_privilege(r,ns,'USAGE,CREATE') or pg_has_role(r,own,'MEMBER')) then
    raise exception 'STOP: effective access to private schema';
  end if;
  if (select count(*) from pg_class where relnamespace=ns and relkind='r')<>cardinality(tables)
    or not exists(select from pg_class where oid='shared_calendar_v1.line_state'::regclass and relkind='v' and 'security_invoker=true'=any(reloptions))
    or pg_get_serial_sequence('shared_calendar_v1.guest','import_order') is null then
    raise exception 'STOP: incomplete foundation inventory';
  end if;
  foreach t in array tables loop
    if not exists(select from pg_class where oid=('shared_calendar_v1.'||t)::regclass and relkind='r' and relrowsecurity)
    then raise exception 'STOP: missing table/RLS: %',t; end if;
    if t='gate' then
      if exists(select from pg_policy where polrelid='shared_calendar_v1.gate'::regclass) then raise exception 'STOP: gate policy'; end if;
    else
      if (select count(*) from pg_policy where polrelid=('shared_calendar_v1.'||t)::regclass)<>1
        or not exists(select from pg_policy where polrelid=('shared_calendar_v1.'||t)::regclass and polname='owner_only' and polcmd='*'
          and pg_get_expr(polqual,polrelid)='(owner_id = auth.uid())' and pg_get_expr(polwithcheck,polrelid)='(owner_id = auth.uid())')
      then raise exception 'STOP: ownership policy: %',t; end if;
      execute format('select exists(select from shared_calendar_v1.%I)',t) into nonempty;
      if nonempty then raise exception 'STOP: expected empty foundation: %',t; end if;
    end if;
  end loop;
end $dark$;
commit;
select 'PASS: dark install; existing Calendar writer preserved';
