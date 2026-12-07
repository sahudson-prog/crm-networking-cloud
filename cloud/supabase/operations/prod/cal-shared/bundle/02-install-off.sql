-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin;
set local search_path=pg_catalog;
set local lock_timeout='4s';
-- The runner must also pin the connection to project ppowxoglqspwvsgyxlft with verify-full.
do $prod$
begin
 if current_user <> 'postgres' or session_user <> 'postgres' or
    not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
    or exists(select from pg_attribute where attrelid='public.r2b_rollout_gate'::regclass and attname='additional_test_user_ids' and not attisdropped)
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.set_r2b_rollout_gate(text,uuid)'))
       is distinct from '867ff4ec5f934c919d7787342e74a70f'
    or to_regprocedure('public.bootstrap_public_registration_v1()') is null
 then raise exception 'STOP: expected integrated PROD baseline; never change R2-B to satisfy this check';end if;
end $prod$;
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
do $external$
declare r record; f pg_proc%rowtype; own oid:='postgres'::regrole; norm text; who text; issues text[]:='{}';
begin
 if to_regrole('cc_calendar_runtime') is not null or to_regprocedure('public.apply_ics_file_v3(jsonb,jsonb,uuid,text)') is not null
 or to_regprocedure('public.contact_email_delta_v1(uuid,text[],text[])') is not null then raise exception 'STOP: existing release objects';end if;
  for r in select * from (values
  ('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','a803c67d432b24eb74d8c242d26631e4','jsonb','authenticated',true,'plpgsql'),
  ('public.finalize_google_connected_account_verified(uuid,text,text[])','4705a448d879fcfa35155d9deb3fc654','record','service_role',true,'plpgsql'),
  ('public.current_user_can_sync_connected_account_v1(uuid,text)','3080b157198b77d076185c513ce0cb74','boolean','authenticated',true,'sql'),
  ('public.current_user_can_sync_connected_account_base_v1(uuid,text)','87b109e1eb93bbcd347255f55af637e1','boolean','',true,'sql'),
  ('public.current_user_can_use_calendar_admin_v1()','27bd7b911459f42a2478456fee0015b9','boolean','authenticated',true,'sql'),
  ('public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)','8c73989d12bd0fc2b7967461fdfd8781','jsonb','',true,'plpgsql'),
  ('public.current_user_history_window_v1()','84ef14bf59078c840b7ce8359c52ea4b','jsonb','authenticated',true,'plpgsql'),
  ('shared_calendar_v1.require_engine()','37077faf879dab7e631170ad0578a6a1','uuid','',false,'plpgsql'),
  ('shared_calendar_v1.claim(uuid,bigint,bigint,uuid)','8636a6be5482fa3224f99bfd6cc7fea8','void','',false,'plpgsql'),
  ('shared_calendar_v1.apply_snapshot(uuid,bigint,bigint,uuid,jsonb,jsonb)','73319c8e3f5c682bb82945944e99a32f','bigint','',false,'plpgsql')
 ) t(sig,hash,result,client,definer,lang) where sig like 'public.%' loop
  select * into f from pg_proc where oid=to_regprocedure(r.sig);
  if not found then issues:=array_append(issues,'missing '||r.sig); continue; end if;
  norm:=replace(f.prosrc,E'\r\n',E'\n');
  if f.prokind<>'f' or md5(norm)<>r.hash or f.proowner<>own or f.prosecdef<>r.definer or f.prorettype<>to_regtype(r.result)
    or f.proconfig is distinct from array['search_path=""'] or f.proretset<>(r.result='record')
    or f.prolang<>(select oid from pg_language where lanname=r.lang)
    or (r.result='record' and pg_get_function_result(f.oid)<>'TABLE(id uuid, provider text, account_email text, scopes text[], capabilities jsonb, status text, connected_at timestamp with time zone, revoked_at timestamp with time zone, updated_at timestamp with time zone)')
    or (r.sig like '%current_user_can_sync_connected_account_v1(%' and f.proargnames is distinct from array['p_connected_account_id','p_operation'])
    or (r.sig like '%finalize_google%' and f.proargnames[1:3] is distinct from array['p_user_id','p_account_email','p_effective_scopes'])
    or ((r.sig like '%finalize_google%' or r.sig like '%calendar_manual_sync_v2(%') and strpos(norm,E'\nbegin\n')=0)
  then issues:=array_append(issues,'function contract '||r.sig); end if;
  if exists(select from aclexplode(coalesce(f.proacl,acldefault('f',own))) a where a.grantee<>own
       and (r.client='' or a.grantee is distinct from to_regrole(nullif(r.client,'')) or a.is_grantable))
  then issues:=array_append(issues,'ACL '||r.sig); end if;
  foreach who in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
    if has_function_privilege(who,f.oid,'EXECUTE')<>(r.client=who) then issues:=array_append(issues,'EXECUTE '||who||' '||r.sig); end if;
  end loop;
 end loop;
 if cardinality(issues)>0 then raise exception 'STOP: %',issues;end if;
 if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)'))
 is distinct from 'a02502b91beec6b9222f2e225a3b2afe' then raise exception 'STOP: deep merge contract';end if;
 perform user_id,provider,identity_data from auth.identities limit 0;
 perform participant_id,source_id,fingerprint from public.calendar_participant_provenance_v1 limit 0;
end $external$;
-- 202612010001

set local lock_timeout='5s';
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
create schema shared_calendar_v1;
revoke all on schema shared_calendar_v1 from public, anon, authenticated, service_role, supabase_auth_admin;
set local search_path = shared_calendar_v1, pg_catalog, pg_temp;
create table gate (
  singleton boolean primary key default true check(singleton),
  manual_engine boolean not null default false
);
insert into gate default values;

create table source (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  id uuid not null default gen_random_uuid(), kind text not null check(kind in ('feed','ics','legacy_v2')),
  provider text not null check(provider in ('Google','Outlook','Apple','ICS')),
  inherited_name text, paused boolean not null default false, generation bigint not null default 1,
  revision bigint not null default 0, active_run uuid, lease_until timestamptz, last_success timestamptz,
  primary key(owner_id,id), check ((active_run is null)=(lease_until is null))
);
create table secret (
  owner_id uuid not null, source_id uuid not null, key_version integer not null check(key_version>0),
  ciphertext bytea not null check(octet_length(ciphertext) between 29 and 8192),
  fingerprint bytea not null check(octet_length(fingerprint)=32),
  primary key(owner_id,source_id), unique(owner_id,fingerprint),
  foreign key(owner_id,source_id) references source on delete cascade
);
create table event (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  id uuid not null default gen_random_uuid(), identity_key text not null,
  first_imported_at timestamptz not null default clock_timestamp(),
  primary key(owner_id,id), unique(owner_id,identity_key)
);
-- Current source evidence, not user-authored fields. Cancellation is source-specific.
create table observation (
  owner_id uuid not null, source_id uuid not null, uid text not null, event_id uuid not null,
  organizer text not null, title text not null, starts_at timestamptz, wall_time text, sequence_no bigint, ends_at timestamptz, time_reliable boolean not null,
  recurring boolean not null, cancelled boolean not null, present boolean not null default true,
  primary key(owner_id,source_id,uid), unique(owner_id,source_id,event_id),
  foreign key(owner_id,source_id) references source on delete cascade,
  foreign key(owner_id,event_id) references event on delete cascade
);
create index observation_event on observation(owner_id,event_id);
create table guest (
  owner_id uuid not null, event_id uuid not null, guest_key text not null,
  first_imported_at timestamptz not null default clock_timestamp(),
  import_order bigint generated always as identity, primary key(owner_id,event_id,guest_key),
  foreign key(owner_id,event_id) references event on delete cascade
);
create table guest_evidence (
  owner_id uuid not null, source_id uuid not null,event_id uuid not null,guest_key text not null,
  display_name text, primary key(owner_id,source_id,event_id,guest_key),
  foreign key(owner_id,event_id,guest_key) references guest on delete cascade,
  foreign key(owner_id,source_id,event_id) references observation(owner_id,source_id,event_id) on delete cascade
);
-- No decision writer is exposed. Omitting is orthogonal to the previous link.
create table decision (
  owner_id uuid not null,event_id uuid not null,guest_key text not null,
  contact_id uuid references public.contacts(id) on delete set null,
  omitted boolean not null default false, origin text not null check(origin in ('manual','automatic')),
  revision bigint not null default 1, primary key(owner_id,event_id,guest_key),
  foreign key(owner_id,event_id,guest_key) references guest on delete cascade
);
create function check_contact_owner() returns trigger language plpgsql set search_path='' as $$
begin
  if (tg_op='INSERT' or new.contact_id is not null) and exists(select from shared_calendar_v1.observation where owner_id=new.owner_id and event_id=new.event_id and recurring)
  then raise exception 'CAL_SERIES_OMITTED'; end if;
  if new.contact_id is not null and not exists(select 1 from public.contacts where id=new.contact_id and user_id=new.owner_id and is_active for share)
  then raise exception 'CAL_CONTACT_OWNER'; end if;
  return new;
end $$;
create trigger owned_contact before insert or update on decision
for each row execute function check_contact_owner();
create table receipt (
  owner_id uuid not null,source_id uuid not null,run uuid not null,generation bigint not null,revision bigint not null, request_hash bytea not null,
  primary key(owner_id,source_id,run), foreign key(owner_id,source_id) references source on delete cascade
);
create function require_engine() returns uuid language plpgsql set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.current_user_has_app_access(),false) or
    not coalesce(public.current_user_has_capability('interactions.sync_calendar'),false) or
    not exists(select from shared_calendar_v1.gate where singleton and manual_engine for share)
  then raise exception 'CAL_ENGINE_OFF_OR_DENIED'; end if;
  -- Even an accidental toggle cannot enable a second live calendar writer.
  if exists(select from unnest(array['anon','authenticated','service_role','supabase_auth_admin']) as roles(r)
    cross join unnest(array['public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)',
      'public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)',
      'public.apply_calendar_discovery_v1(uuid,jsonb)',
      'public.reconcile_calendar_event_v1(uuid,uuid,timestamptz,timestamptz,jsonb,integer)',
      'public.apply_google_interaction_sync_internal_v2(uuid,jsonb)']) as funcs(f)
    where has_function_privilege(r,f,'EXECUTE'))
    or exists(select from public.calendar_sync_state_v2 where active_run is not null and lease_until>clock_timestamp())
  then raise exception 'CAL_V2_NOT_RETIRED'; end if;
  return auth.uid();
end $$;
create function claim(p_source uuid,p_generation bigint,p_revision bigint,p_run uuid) returns void
language plpgsql set search_path='' as $$
declare actor uuid:=shared_calendar_v1.require_engine();
begin
  if p_run is null then raise exception 'CAL_RUN_REQUIRED'; end if;
  update shared_calendar_v1.source set active_run=p_run,lease_until=clock_timestamp()+interval '2 minutes'
  where owner_id=actor and id=p_source and kind='feed' and not paused and generation=p_generation and revision=p_revision
    and (active_run is null or lease_until<=clock_timestamp() or active_run=p_run)
    and not exists(select from shared_calendar_v1.receipt where owner_id=actor and source_id=p_source and run=p_run);
  if not found then raise exception 'CAL_BUSY_OR_STALE'; end if;
end $$;
create function apply_snapshot(p_source uuid,p_generation bigint,p_revision bigint,p_run uuid,p_context jsonb,p_snapshot jsonb)
returns bigint language plpgsql set search_path='' as $$
declare actor uuid:=shared_calendar_v1.require_engine(); src shared_calendar_v1.source; prior shared_calendar_v1.observation;
  applied bigint; saved_hash bytea;
  input_hash bytea:=sha256(convert_to(jsonb_build_array(p_revision,p_context,p_snapshot)::text,'UTF8')); cutoff timestamptz; item jsonb; g jsonb; eid uuid; k text; atime timestamptz;
  series boolean; cancelled boolean; seq bigint; accepted text[]:='{}'; gu text; org text; u text;
begin
  select * into strict src from shared_calendar_v1.source where owner_id=actor and id=p_source for update;
  select revision,request_hash into applied,saved_hash from shared_calendar_v1.receipt where owner_id=actor and source_id=p_source and run=p_run and generation=p_generation;
  if found then
    if saved_hash<>input_hash then raise exception 'CAL_REPLAY_MISMATCH'; end if;
    return applied;
  end if;
  if src.kind<>'feed' or src.paused or src.generation is distinct from p_generation or src.revision is distinct from p_revision or
    src.active_run is distinct from p_run or p_run is null or src.lease_until<=clock_timestamp() then raise exception 'CAL_STALE'; end if;
  cutoff:=public.assert_history_context_v1(p_context);
  if cutoff is null or not isfinite(cutoff) then raise exception 'CAL_HISTORY_REQUIRED'; end if;
  if jsonb_typeof(p_snapshot->'events') is distinct from 'array' or jsonb_array_length(p_snapshot->'events')>5000
    or octet_length(p_snapshot::text)>10485760 then raise exception 'CAL_LIMIT'; end if;
  for item in select value from jsonb_array_elements(p_snapshot->'events') order by value->>'uid' loop
    u:=item->>'uid'; org:=coalesce(item->>'organizer',''); atime:=(item->>'start')::timestamptz;
    series:=(item->>'recurring')::boolean; cancelled:=(item->>'cancelled')::boolean; seq:=(item->>'sequence')::bigint;
    if nullif(u,'') is null or length(u)>1024 or length(org)>320 or u=any(accepted)
      or jsonb_typeof(item->'guests') is distinct from 'array' then raise exception 'CAL_INVALID_EVENT'; end if;
    accepted:=array_append(accepted,u);
    select * into prior from shared_calendar_v1.observation where owner_id=actor and source_id=p_source and uid=u for update;
    if prior.event_id is not null then
      eid:=prior.event_id;
      if prior.organizer<>'' and org<>'' and prior.organizer<>org then raise exception 'CAL_IDENTITY_CONFLICT'; end if;
      if seq<prior.sequence_no then
        update shared_calendar_v1.observation set present=true where owner_id=actor and source_id=p_source and uid=u;
        continue;
      end if;
      -- A missing master/sequence is not evidence of an intentional conversion to single.
      series:=series or (prior.recurring and not coalesce(seq>prior.sequence_no,false));
    else
      if (atime<cutoff or cancelled) and not series then continue; end if;
      -- Unknown instants are not evidence for historical admission. Never invent midnight.
      if atime is null and not series and (nullif(item->>'wall','') is null or
        (left(item->>'wall',10))::date <= (cutoff at time zone (p_context->>'timezone'))::date) then continue; end if;
      k:=case when org<>'' then jsonb_build_array('ical',org,u) else jsonb_build_array('source',p_source,u) end;
      insert into shared_calendar_v1.event(owner_id,identity_key) values(actor,k) on conflict do nothing;
      select id into strict eid from shared_calendar_v1.event where owner_id=actor and identity_key=k;
    end if;
    insert into shared_calendar_v1.observation values(actor,p_source,u,eid,org,coalesce(item->>'title',''),atime,item->>'wall',seq,(item->>'end')::timestamptz,(item->>'timeReliable')::boolean,series,cancelled,true)
    on conflict(owner_id,source_id,uid) do update set present=true,
      organizer=coalesce(nullif(excluded.organizer,''),observation.organizer),
      title=case when excluded.cancelled then observation.title else excluded.title end,
      starts_at=case when excluded.cancelled then observation.starts_at else excluded.starts_at end,
      ends_at=case when excluded.cancelled then observation.ends_at else excluded.ends_at end,
      time_reliable=case when excluded.cancelled then observation.time_reliable else excluded.time_reliable end,
      wall_time=case when excluded.cancelled then observation.wall_time else excluded.wall_time end,
      sequence_no=coalesce(excluded.sequence_no,observation.sequence_no),recurring=excluded.recurring,cancelled=excluded.cancelled;
    if cancelled then continue; end if;
    delete from shared_calendar_v1.guest_evidence where owner_id=actor and source_id=p_source and event_id=eid;
    for g in select value from jsonb_array_elements(case when jsonb_array_length(item->'guests')=0 then '[{"email":""}]'::jsonb else item->'guests' end) loop
      gu:=lower(trim(g->>'email'));
      insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values(actor,eid,gu) on conflict do nothing;
      insert into shared_calendar_v1.guest_evidence values(actor,p_source,eid,gu,g->>'name') on conflict do nothing;
    end loop;
  end loop;
  update shared_calendar_v1.observation set present=false where owner_id=actor and source_id=p_source and present and not(uid=any(accepted));
  update shared_calendar_v1.source set revision=revision+1,last_success=clock_timestamp(),active_run=null,lease_until=null,
    inherited_name=nullif(p_snapshot->>'name','') where owner_id=actor and id=p_source returning revision into applied;
  insert into shared_calendar_v1.receipt values(actor,p_source,p_run,p_generation,applied,input_hash);
  return applied;
end $$;

-- Directional, durable resolution belongs to the incoming guest, not every guest at an event.
create table conflict_resolution (
  owner_id uuid not null,event_id uuid not null,guest_key text not null,
  target_kind text not null check(target_kind in ('canonical','historical')),target_id uuid not null,
  target_guest text not null, same_event boolean not null,revision bigint not null default 1,
  primary key(owner_id,event_id,guest_key,target_kind,target_id,target_guest),
  foreign key(owner_id,event_id,guest_key) references guest on delete cascade
);
create function check_conflict_target() returns trigger language plpgsql set search_path='' as $$
begin
  if new.target_kind='canonical' then
    if new.event_id=new.target_id or not exists(select from shared_calendar_v1.guest where
      (owner_id,event_id,guest_key)=(new.owner_id,new.target_id,new.target_guest) for share)
    then raise exception 'CAL_INVALID_TARGET'; end if;
  elsif not exists(select from public.interactions where id=new.target_id and user_id=new.owner_id for share)
    then raise exception 'CAL_INVALID_TARGET'; end if;
  return new;
end $$;
create trigger owned_conflict before insert or update on conflict_resolution for each row execute function check_conflict_target();

-- Read-only candidate query, not contact matching. No "same" decision is inferred.
create function possible_duplicates(p_event uuid,p_guest text,p_selected_contact uuid,p_context jsonb)
returns table(kind text,target uuid, target_guest text) language sql stable set search_path='' as $$
 with owned as (select auth.uid() as owner_id, public.current_user_history_window_v1() as ctx),
 incoming as (
   select distinct o.owner_id,o.event_id,g.guest_key,g.import_order,
     (o.starts_at at time zone (a.ctx->>'timezone'))::date as day,
     lower(regexp_replace(trim(o.title),'[[:space:]]+',' ','g')) as title,a.ctx->>'timezone' as zone
   from shared_calendar_v1.observation o join owned a using(owner_id)
   join shared_calendar_v1.guest g using(owner_id,event_id)
   where o.event_id=p_event and g.guest_key=p_guest and o.starts_at is not null and trim(o.title)<>''
   and o.time_reliable and not o.recurring and not o.cancelled and a.ctx=p_context
   and (p_selected_contact is null or exists(select from public.contacts c where c.id=p_selected_contact and c.user_id=a.owner_id and c.is_active))
 ), candidates as (
   select 'canonical'::text k,b.event_id id,b.guest_key g from incoming i
   join shared_calendar_v1.guest b on b.owner_id=i.owner_id and b.import_order<i.import_order and b.event_id<>i.event_id
   join shared_calendar_v1.guest_evidence ge on (ge.owner_id,ge.event_id,ge.guest_key)=(b.owner_id,b.event_id,b.guest_key)
   join shared_calendar_v1.observation o on (o.owner_id,o.source_id,o.event_id)=(ge.owner_id,ge.source_id,ge.event_id)
   left join shared_calendar_v1.decision d on (d.owner_id,d.event_id,d.guest_key)=(b.owner_id,b.event_id,b.guest_key)
   where o.time_reliable and not o.cancelled and not o.recurring and (o.starts_at at time zone i.zone)::date=i.day
    and lower(regexp_replace(trim(o.title),'[[:space:]]+',' ','g'))=i.title
    and ((i.guest_key<>'' and b.guest_key=i.guest_key) or d.contact_id=p_selected_contact)
   union
   select 'historical',h.id,coalesce(p.email_identity,p.contact_id::text,'') from incoming i
   join public.interactions h on h.user_id=i.owner_id and h.interaction_type='calendar'
     and public.opportunity_interaction_active_v1(to_jsonb(h))
     and not coalesce((to_jsonb(h)->>'prevent_reimport')::boolean,false)
     and (h.metadata->'prevent_reimport') is distinct from 'true'::jsonb
   join public.interaction_participants p on p.user_id=i.owner_id and p.interaction_id=h.id
   where exists(select from public.external_interaction_sources s where s.user_id=i.owner_id and s.interaction_id=h.id
     and (s.provider,s.source_service) in (('icalendar','ics_import'),('google','calendar'))
     and s.external_object_type='calendar_event' and s.is_active and not s.prevent_reimport
     and s.sync_status not in ('ignored','deleted_at_source'))
    and not exists(select from public.external_interaction_sources t where t.user_id=i.owner_id and t.interaction_id=h.id
      and t.is_active and t.provider='google' and t.source_service='calendar' and t.sync_status='deleted_at_source')
    and (h.occurred_at at time zone i.zone)::date=i.day and lower(regexp_replace(trim(h.subject),'[[:space:]]+',' ','g'))=i.title
    and ((i.guest_key<>'' and lower(trim(p.email_identity))=i.guest_key) or p.contact_id=p_selected_contact)
 )
 select distinct k,id,g from candidates c where not exists(select from shared_calendar_v1.conflict_resolution r
   where r.owner_id=auth.uid() and (r.event_id,r.guest_key,r.target_kind,r.target_id,r.target_guest)=(p_event,p_guest,c.k,c.id,c.g))
$$;

-- One logical line even across multiple observations. A series cannot be restored by a decision.
create view shared_calendar_v1.line_state with (security_invoker=true) as
 select g.owner_id,g.event_id,g.guest_key,g.import_order,g.first_imported_at,
   case when flags.series then null else d.contact_id end as contact_id,
   case when flags.series or d.omitted then 'omitted' when d.contact_id is not null then 'linked' else 'pending' end as state,
   flags.series as mandatory_omission
 from shared_calendar_v1.guest g
 left join shared_calendar_v1.decision d using(owner_id,event_id,guest_key)
 join lateral (select bool_or(o.recurring) series from shared_calendar_v1.observation o
   where (o.owner_id,o.event_id)=(g.owner_id,g.event_id)) flags on true
 where exists(select from shared_calendar_v1.guest_evidence ge where
   (ge.owner_id,ge.event_id,ge.guest_key)=(g.owner_id,g.event_id,g.guest_key))
 and (g.guest_key<>'' or d.contact_id is not null or not exists(select from shared_calendar_v1.guest_evidence identified
   where (identified.owner_id,identified.event_id)=(g.owner_id,g.event_id) and identified.guest_key<>''));

do $$ declare t text; begin
  foreach t in array array['source','secret','event','observation','guest','guest_evidence','decision','receipt','conflict_resolution'] loop
    execute format('alter table shared_calendar_v1.%I enable row level security',t);
    execute format('create policy owner_only on shared_calendar_v1.%I using(owner_id=auth.uid()) with check(owner_id=auth.uid())',t);
  end loop;
end $$;
alter table gate enable row level security;
revoke all on all tables in schema shared_calendar_v1 from public, anon, authenticated, service_role, supabase_auth_admin;
revoke all on all sequences in schema shared_calendar_v1 from public, anon, authenticated, service_role, supabase_auth_admin;
revoke all on all functions in schema shared_calendar_v1 from public, anon, authenticated, service_role, supabase_auth_admin;
set local search_path=pg_catalog;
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
-- 202612010002

set local lock_timeout='5s';
set local search_path=pg_catalog;
-- Direct dependencies of 002; do not re-run the 001 installation verifier.
do $runtime_pre$
declare n oid:=to_regnamespace('shared_calendar_v1'); own oid:='postgres'::regrole;
  r record; f pg_proc%rowtype; who text; issues text[]:='{}'; shape text; norm text;
begin
 if current_user<>'postgres' or not exists(select from pg_roles where oid=own and (rolsuper or rolcreaterole))
    or not current_setting('check_function_bodies')::boolean or current_setting('server_version_num')::int<150000
    or not has_schema_privilege(own,'public','CREATE') then raise exception 'STOP: installer privileges or PostgreSQL settings'; end if;
 if n is null or not exists(select from pg_namespace where oid=n and nspowner=own)
    or to_regrole('cc_calendar_runtime') is not null or exists(select from pg_proc where pronamespace=n and proname='manual_request')
 then raise exception 'STOP: foundation absent, wrong owner or 002 already/partially installed'; end if;
 foreach who in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
   if to_regrole(who) is null or has_schema_privilege(who,n,'USAGE') then raise exception 'STOP: API role/schema boundary %',who; end if;
 end loop;
 for r in select * from (values
  ('gate','singleton:boolean,manual_engine:boolean'),
  ('source','owner_id:uuid,id:uuid,kind:text,provider:text,inherited_name:text,paused:boolean,generation:bigint,revision:bigint,active_run:uuid,lease_until:timestamp with time zone,last_success:timestamp with time zone'),
  ('secret','owner_id:uuid,source_id:uuid,key_version:integer,ciphertext:bytea,fingerprint:bytea')
 ) t(tbl,expected) loop
  select string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod),',' order by a.attnum) into shape
   from pg_class c join pg_attribute a on a.attrelid=c.oid where c.relnamespace=n and c.relname=r.tbl
   and c.relkind='r' and c.relowner=own and c.relrowsecurity and a.attnum>0 and not a.attisdropped;
  if shape is distinct from r.expected then issues:=array_append(issues,'table/owner/RLS '||r.tbl); end if;
 end loop;
 if cardinality(issues)=0 and (select count(*) from shared_calendar_v1.gate where singleton and manual_engine is false)<>1 then
   issues:=array_append(issues,'expected singleton engine OFF');
 end if;
 for r in select * from (values
  ('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','a803c67d432b24eb74d8c242d26631e4','jsonb','authenticated',true,'plpgsql'),
  ('public.finalize_google_connected_account_verified(uuid,text,text[])','4705a448d879fcfa35155d9deb3fc654','record','service_role',true,'plpgsql'),
  ('public.current_user_can_sync_connected_account_v1(uuid,text)','3080b157198b77d076185c513ce0cb74','boolean','authenticated',true,'sql'),
  ('public.current_user_can_sync_connected_account_base_v1(uuid,text)','87b109e1eb93bbcd347255f55af637e1','boolean','',true,'sql'),
  ('public.current_user_can_use_calendar_admin_v1()','27bd7b911459f42a2478456fee0015b9','boolean','authenticated',true,'sql'),
  ('public.calendar_manual_sync_internal_v2(uuid,uuid,text,jsonb)','8c73989d12bd0fc2b7967461fdfd8781','jsonb','',true,'plpgsql'),
  ('public.current_user_history_window_v1()','84ef14bf59078c840b7ce8359c52ea4b','jsonb','authenticated',true,'plpgsql'),
  ('shared_calendar_v1.require_engine()','37077faf879dab7e631170ad0578a6a1','uuid','',false,'plpgsql'),
  ('shared_calendar_v1.claim(uuid,bigint,bigint,uuid)','8636a6be5482fa3224f99bfd6cc7fea8','void','',false,'plpgsql'),
  ('shared_calendar_v1.apply_snapshot(uuid,bigint,bigint,uuid,jsonb,jsonb)','73319c8e3f5c682bb82945944e99a32f','bigint','',false,'plpgsql')
 ) t(sig,hash,result,client,definer,lang) loop
  select * into f from pg_proc where oid=to_regprocedure(r.sig);
  if not found then issues:=array_append(issues,'missing '||r.sig); continue; end if;
  norm:=replace(f.prosrc,E'\r\n',E'\n');
  if f.prokind<>'f' or md5(norm)<>r.hash or f.proowner<>own or f.prosecdef<>r.definer or f.prorettype<>to_regtype(r.result)
    or f.proconfig is distinct from array['search_path=""'] or f.proretset<>(r.result='record')
    or f.prolang<>(select oid from pg_language where lanname=r.lang)
    or (r.result='record' and pg_get_function_result(f.oid)<>'TABLE(id uuid, provider text, account_email text, scopes text[], capabilities jsonb, status text, connected_at timestamp with time zone, revoked_at timestamp with time zone, updated_at timestamp with time zone)')
    or (r.sig like '%current_user_can_sync_connected_account_v1(%' and f.proargnames is distinct from array['p_connected_account_id','p_operation'])
    or (r.sig like '%finalize_google%' and f.proargnames[1:3] is distinct from array['p_user_id','p_account_email','p_effective_scopes'])
    or ((r.sig like '%finalize_google%' or r.sig like '%calendar_manual_sync_v2(%') and strpos(norm,E'\nbegin\n')=0)
  then issues:=array_append(issues,'function contract '||r.sig); end if;
  if exists(select from aclexplode(coalesce(f.proacl,acldefault('f',own))) a where a.grantee<>own
       and (r.client='' or a.grantee is distinct from to_regrole(nullif(r.client,'')) or a.is_grantable))
  then issues:=array_append(issues,'ACL '||r.sig); end if;
  foreach who in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
    if has_function_privilege(who,f.oid,'EXECUTE')<>(r.client=who) then issues:=array_append(issues,'EXECUTE '||who||' '||r.sig); end if;
  end loop;
 end loop;
 -- A new role has no memberships; before CREATE ROLE, audit what PUBLIC would confer.
 if exists(select from pg_namespace x,lateral aclexplode(coalesce(x.nspacl,acldefault('n',x.nspowner))) a
   where x.oid in (n,'public'::regnamespace) and a.grantee=0 and a.privilege_type='CREATE')
 or exists(select from pg_database d,lateral aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a
   where d.datname=current_database() and a.grantee=0 and a.privilege_type='CREATE')
 or exists(select from pg_class c,lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
   where c.relnamespace in (n,'public'::regnamespace) and c.relkind in ('r','p','v','m','f') and a.grantee=0)
 or exists(select from pg_attribute x join pg_class c on c.oid=x.attrelid,lateral aclexplode(x.attacl) a
   where c.relnamespace in (n,'public'::regnamespace) and not x.attisdropped and a.grantee=0)
 or exists(select from pg_proc p,lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0
   and (p.pronamespace=n or (p.pronamespace='public'::regnamespace and p.prosecdef and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype))))
 or exists(select from pg_default_acl d,lateral aclexplode(d.defaclacl) a where d.defaclrole=own and d.defaclobjtype='f'
    and d.defaclnamespace in (0,n) and a.grantee not in (0,own,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole,'supabase_auth_admin'::regrole))
 then issues:=array_append(issues,'PUBLIC/default privileges incompatible with a minimal executor'); end if;
 if cardinality(issues)>0 then raise exception 'STOP: 002 prerequisites: %',array_to_string(issues,'; '); end if;
end $runtime_pre$;
create role cc_calendar_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
alter table shared_calendar_v1.gate add column v2_retired boolean not null default false;

-- Both old writers and finalizers take a shared transaction lock on the gate.
-- An exclusive cut waits for requests already inside either function.
do $bridge$
declare r record; body text; original text; anchor text:=E'\nbegin\n'; position integer;
begin
 for r in select * from (values
 ('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','a803c67d432b24eb74d8c242d26631e4',true),
 ('public.finalize_google_connected_account_verified(uuid,text,text[])','4705a448d879fcfa35155d9deb3fc654',false)
 ) t(sig,hash,manual) loop
   select replace(pg_get_functiondef(p.oid),E'\r\n',E'\n'),replace(p.prosrc,E'\r\n',E'\n') into strict body,original
     from pg_proc p where oid=to_regprocedure(r.sig) and p.proowner='postgres'::regrole and p.prosecdef
       and p.proconfig=array['search_path=""'] and p.proretset<>r.manual;
   if md5(original)<>r.hash or has_function_privilege('authenticated',r.sig,'EXECUTE')<>r.manual
     or has_function_privilege('service_role',r.sig,'EXECUTE')=r.manual
     or has_function_privilege('anon',r.sig,'EXECUTE') then raise exception 'STOP: Calendar boundary drift %',r.sig; end if;
   position:=strpos(original,anchor);
   if position=0 then raise exception 'STOP: Calendar boundary anchor'; end if;
   execute replace(body,original,overlay(original placing anchor||
     case when r.manual then
       '  if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired for share) then raise exception ''CALENDAR_V2_RETIRED'' using errcode=''42501''; end if;'
     else
       '  if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired for share) then
            p_effective_scopes:=array_remove(array_remove(p_effective_scopes,''https://www.googleapis.com/auth/calendar.readonly''),''https://www.googleapis.com/auth/calendar.events.owned.readonly'');
          end if;'
     end||E'\n' from position for length(anchor)));
 end loop;
end $bridge$;

create function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare s uuid:=(p->>'source')::uuid; r uuid:=(p->>'run')::uuid; result jsonb;
  gen bigint; rev bigint; fp bytea; prior uuid;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_INVALID'; end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 if shared_calendar_v1.require_engine() is distinct from p_owner
    or not exists(select from shared_calendar_v1.gate where singleton and v2_retired for share)
 then raise exception 'CAL_ENGINE_OFF_OR_DENIED'; end if;
 case p_op
 when 'connect' then
   fp:=decode(p->>'fingerprint','hex');
   perform pg_advisory_xact_lock(hashtext(p_owner::text),hashtext(encode(fp,'hex')));
   select source_id into prior from shared_calendar_v1.secret where owner_id=p_owner and fingerprint=fp;
   if found then return jsonb_build_object('id',prior); end if;
   insert into shared_calendar_v1.source(owner_id,id,kind,provider) values(p_owner,s,'feed',p->>'provider');
   insert into shared_calendar_v1.secret values(p_owner,s,(p->>'version')::integer,decode(p->>'ciphertext','base64'),fp);
   result:=jsonb_build_object('id',s);
 when 'claim' then
   select generation,revision into strict gen,rev from shared_calendar_v1.source where owner_id=p_owner and id=s;
   perform shared_calendar_v1.claim(s,gen,rev,r);
   select jsonb_build_object('generation',gen,'revision',rev,'history',public.current_user_history_window_v1(),
     'version',key_version,'ciphertext',encode(ciphertext,'base64'),'fingerprint',encode(fingerprint,'hex'))
     into strict result from shared_calendar_v1.secret where owner_id=p_owner and source_id=s;
 when 'apply' then
   result:=jsonb_build_object('revision',shared_calendar_v1.apply_snapshot(s,(p->>'generation')::bigint,
     (p->>'revision')::bigint,r,p->'history',p->'snapshot'));
 when 'rewrap' then
   update shared_calendar_v1.secret set key_version=(p->>'version')::integer,ciphertext=decode(p->>'ciphertext','base64')
     where owner_id=p_owner and source_id=s and key_version=(p->>'oldVersion')::integer
     and key_version<(p->>'version')::integer and ciphertext=decode(p->>'oldCiphertext','base64')
     and fingerprint=decode(p->>'fingerprint','hex');
   if not found then raise exception 'CAL_KEY_CONFLICT'; end if;
   result:='{}'::jsonb;
 else raise exception 'CAL_INVALID';
 end case;
 return result;
end $f$;
revoke all on function shared_calendar_v1.manual_request(uuid,text,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;
grant usage on schema shared_calendar_v1 to cc_calendar_runtime;
grant execute on function shared_calendar_v1.manual_request(uuid,text,jsonb) to cc_calendar_runtime;
do $acl$
begin
 if exists(select from pg_proc p, lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where p.oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and
   (a.grantee not in ('postgres'::regrole,'cc_calendar_runtime'::regrole) or (a.is_grantable and a.grantee<>p.proowner)))
 or exists(select from pg_auth_members where member='cc_calendar_runtime'::regrole or (roleid='cc_calendar_runtime'::regrole and member<>'postgres'::regrole))
 or exists(select from pg_class where relnamespace='shared_calendar_v1'::regnamespace and relkind in ('r','v')
   and has_any_column_privilege('cc_calendar_runtime',oid,'SELECT,INSERT,UPDATE,REFERENCES'))
 then raise exception 'STOP: executor ACL'; end if;
end $acl$;
-- Same-account Contacts/Gmail still delegate to the unchanged base policy.
do $policy$
declare p pg_proc%rowtype;
begin
 select * into strict p from pg_proc where oid='public.current_user_can_sync_connected_account_v1(uuid,text)'::regprocedure;
 if md5(replace(p.prosrc,E'\r\n',E'\n'))<>'3080b157198b77d076185c513ce0cb74' or not p.prosecdef or p.proowner<>'postgres'::regrole
   or p.proconfig<>array['search_path=""'] then raise exception 'STOP: Calendar capability contract drift'; end if;
end $policy$;
create or replace function public.current_user_can_sync_connected_account_v1(p_connected_account_id uuid,p_operation text)
returns boolean language sql stable security definer set search_path='' as $f$
 select (lower(btrim(coalesce(p_operation,'')))<>'calendar' or
   (exists(select from shared_calendar_v1.gate where singleton and not v2_retired) and public.current_user_can_use_calendar_admin_v1()))
 and public.current_user_can_sync_connected_account_base_v1(p_connected_account_id,p_operation);
$f$;
do $installed$
begin
 if (select count(*) from shared_calendar_v1.gate)<>1 or not exists(select from shared_calendar_v1.gate where singleton and not manual_engine and not v2_retired)
    or (select rolcanlogin from pg_roles where rolname='cc_calendar_runtime') is distinct from false
    or not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
 then raise exception 'STOP: invalid 002 installation state'; end if;
end $installed$;
-- 202612020001

set local lock_timeout='4s';
set local search_path=pg_catalog;
-- Read only. Reused in the installation transaction; the installation does not change either active gate.
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
 or to_regprocedure('shared_calendar_v1.core_request(uuid,text,jsonb)') is not null
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
   and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""']
   and md5(replace(prosrc,E'\r\n',E'\n'))='46ffcba8fce6d3393db6e4557960a2b5')
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 or not exists(select from pg_roles where rolname='cc_calendar_runtime' and not rolcanlogin)
 then raise exception 'STOP: DEV manager baseline mismatch'; end if;
 perform i.id,i.user_id,i.subject,i.occurred_at,i.user_notes_raw,i.metadata from public.interactions i limit 0;
 perform p.id,p.interaction_id,p.contact_id,p.role,p.email_identity from public.interaction_participants p limit 0;
 perform d.revision,l.mandatory_omission from shared_calendar_v1.decision d,shared_calendar_v1.line_state l limit 0;
end $baseline$;
alter table shared_calendar_v1.gate add column manager_enabled boolean not null default false;
alter table shared_calendar_v1.decision add column manager_previous jsonb;

-- Tombstone survives a manual deletion: never recreate history deleted by the user.
create table shared_calendar_v1.projection (
 owner_id uuid not null,event_id uuid not null, interaction_id uuid unique references public.interactions(id) on delete set null,
 last_title text,last_start timestamptz,primary key(owner_id,event_id),
 foreign key(owner_id,event_id) references shared_calendar_v1.event on delete cascade
);
create table shared_calendar_v1.managed_participant (
 owner_id uuid not null,event_id uuid not null,contact_id uuid not null,
 participant_id uuid unique references public.interaction_participants(id) on delete set null,
 primary key(owner_id,event_id,contact_id),
 foreign key(owner_id,event_id) references shared_calendar_v1.projection on delete cascade
);
alter table shared_calendar_v1.projection enable row level security;
alter table shared_calendar_v1.managed_participant enable row level security;
create view shared_calendar_v1.manager_lines with(security_invoker=true) as
 select g.owner_id,g.event_id,g.guest_key,g.import_order,d.contact_id,coalesce(d.revision,0) revision,
 bool_or(ls.mandatory_omission) or coalesce(d.omitted,false) omitted,bool_or(ls.mandatory_omission) series,
 (array_agg(o.title order by o.time_reliable desc,s.last_success desc nulls last,s.id))[1] title,
 (array_agg(o.starts_at order by o.time_reliable desc,s.last_success desc nulls last,s.id))[1] starts_at,
 max(ge.display_name) guest_name,
 jsonb_agg(jsonb_build_object('id',s.id,'name',coalesce(s.inherited_name,s.provider),'provider',s.provider) order by s.id) sources,
 md5(string_agg(s.id::text||':'||s.revision::text,',' order by s.id)) evidence
 from shared_calendar_v1.guest g join shared_calendar_v1.guest_evidence ge using(owner_id,event_id,guest_key)
 join shared_calendar_v1.observation o using(owner_id,source_id,event_id)
 join shared_calendar_v1.source s on (s.owner_id,s.id)=(o.owner_id,o.source_id)
 join shared_calendar_v1.line_state ls on (ls.owner_id,ls.event_id,ls.guest_key)=(g.owner_id,g.event_id,g.guest_key)
 left join shared_calendar_v1.decision d on (d.owner_id,d.event_id,d.guest_key)=(g.owner_id,g.event_id,g.guest_key)
 where o.present and not o.cancelled
 group by g.owner_id,g.event_id,g.guest_key,g.import_order,d.contact_id,d.revision,d.omitted;
-- No grants to browser/API roles. Internal helpers are invoker functions.
create function shared_calendar_v1.refresh_projection(u uuid,e uuid) returns void language plpgsql set search_path='' as $$
declare pr shared_calendar_v1.projection; h public.interactions; o shared_calendar_v1.observation;
 wanted uuid[]; c uuid; pid uuid; m record;
begin
 select * into pr from shared_calendar_v1.projection where owner_id=u and event_id=e for update;
 select * into o from shared_calendar_v1.observation where owner_id=u and event_id=e and present and not cancelled
   and time_reliable and starts_at is not null and not recurring order by source_id limit 1;
 select coalesce(array_agg(distinct l.contact_id),'{}'::uuid[]) into wanted from shared_calendar_v1.manager_lines l
 join public.contacts ct on ct.id=l.contact_id and ct.user_id=u and ct.is_active
 where l.owner_id=u and l.event_id=e and not l.omitted and o.event_id is not null
 and not exists(select from shared_calendar_v1.observation x where x.owner_id=u and x.event_id=e and x.recurring)
 and exists(select from shared_calendar_v1.guest_evidence ge join shared_calendar_v1.observation z using(owner_id,event_id,source_id)
  where ge.owner_id=u and ge.event_id=e and ge.guest_key=l.guest_key and z.present and not z.cancelled and z.time_reliable and z.starts_at=o.starts_at);
 if pr.event_id is null then
   if cardinality(wanted)=0 then return; end if;
   insert into public.interactions(user_id,provider,interaction_type,occurred_at,subject)
     values(u,'shared_calendar','calendar',o.starts_at,o.title) returning * into h;
   insert into shared_calendar_v1.projection values(u,e,h.id,o.title,o.starts_at) returning * into pr;
 else
   select * into h from public.interactions where id=pr.interaction_id and user_id=u for update;
   if not found or not public.opportunity_interaction_active_v1(to_jsonb(h))
     or coalesce((to_jsonb(h)->>'prevent_reimport')::boolean,false) or h.metadata->'prevent_reimport'='true'::jsonb then return; end if;
   -- Only follow provider-owned fields if the user has not edited them. Never update notes or metadata.
   if cardinality(wanted)>0 and (o.title,o.starts_at) is distinct from (pr.last_title,pr.last_start) then
     update public.interactions set subject=case when subject is not distinct from pr.last_title then o.title else subject end,
       occurred_at=case when occurred_at is not distinct from pr.last_start then o.starts_at else occurred_at end
       where id=h.id and user_id=u;
     update shared_calendar_v1.projection set last_title=o.title,last_start=o.starts_at where owner_id=u and event_id=e;
   end if;
 end if;
 foreach c in array wanted loop
   if not exists(select from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=c)
   and not exists(select from public.interaction_participants where user_id=u and interaction_id=h.id and contact_id=c) then
     insert into public.interaction_participants(user_id,interaction_id,contact_id,role) values(u,h.id,c,'attendee') returning id into pid;
     insert into shared_calendar_v1.managed_participant values(u,e,c,pid);
   end if;
 end loop;
 for m in select * from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and not(contact_id=any(wanted)) loop
   -- If independently adopted, release ownership without removing the historical participation.
   if not exists(select from public.external_interaction_sources where user_id=u and interaction_id=h.id and is_active)
   and not exists(select from public.opportunity_interactions oi join public.opportunity_contacts oc using(user_id,opportunity_id)
     where oi.user_id=u and oi.interaction_id=h.id and oc.contact_id=m.contact_id) then
     delete from public.interaction_participants where user_id=u and id=m.participant_id and interaction_id=h.id
       and contact_id=m.contact_id and role='attendee' and email_identity is null;
   end if;
   delete from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=m.contact_id;
 end loop;
end $$;

create function shared_calendar_v1.manager_conflicts(e uuid,g text,c uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('key',jsonb_build_array(b.kind,b.target,b.target_guest)::text,
 'title',coalesce(old.title,h.subject),'start',coalesce(old.starts_at,h.occurred_at),'origin',
 coalesce(old.sources->0->>'name',src.source_service),'contact',ct.id,'name',ct.display_name) order by b.kind,b.target,b.target_guest),'[]')
 from shared_calendar_v1.possible_duplicates(e,g,c,public.current_user_history_window_v1()) b
 left join shared_calendar_v1.manager_lines old on b.kind='canonical' and old.owner_id=auth.uid() and old.event_id=b.target and old.guest_key=b.target_guest
 left join public.interactions h on b.kind='historical' and h.user_id=auth.uid() and h.id=b.target
 left join lateral(select p.contact_id from public.interaction_participants p where p.user_id=h.user_id and p.interaction_id=h.id
   and coalesce(p.email_identity,p.contact_id::text,'')=b.target_guest order by p.id limit 1) pp on true
 left join lateral(select s.source_service from public.external_interaction_sources s where s.user_id=h.user_id and s.interaction_id=h.id
  and s.is_active order by s.id limit 1) src on true
 left join public.contacts ct on ct.user_id=auth.uid() and ct.id=coalesce(old.contact_id,pp.contact_id)
 where old.event_id is not null or h.id is not null;
$$;
alter function shared_calendar_v1.manual_request(uuid,text,jsonb) rename to core_request;
revoke execute on function shared_calendar_v1.core_request(uuid,text,jsonb) from cc_calendar_runtime;
create function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare enabled boolean; ret jsonb; l shared_calendar_v1.manager_lines; selected uuid; omit boolean;
 cand record; choices jsonb; key text; options jsonb:='[]'; expected integer:=0; same boolean:=false;
 e uuid; previous jsonb; saved jsonb; rev bigint;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_INVALID'; end if;
 if p_op not in ('manager_status','manager_list','manager_save','apply') then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 select manager_enabled into strict enabled from shared_calendar_v1.gate where singleton for share;
 if p_op='apply' and not enabled then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 if not enabled then return jsonb_build_object('disabled',true); end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||p_owner::text,0));
 if p_op='apply' then
   ret:=shared_calendar_v1.core_request(p_owner,p_op,p);
   for e in select distinct o.event_id from shared_calendar_v1.observation o join shared_calendar_v1.decision d using(owner_id,event_id)
       where o.owner_id=p_owner and o.source_id=(p->>'source')::uuid loop
     perform shared_calendar_v1.refresh_projection(p_owner,e);
   end loop;
   return ret;
 end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 if shared_calendar_v1.require_engine() is distinct from p_owner or not exists(select from public.r2b_rollout_gate
    where singleton and mode='test_only' and test_user_id=p_owner) then raise exception 'CAL_DENIED'; end if;
 if p_op='manager_status' then return jsonb_build_object('available',true); end if;
 if p_op='manager_list' then
   return jsonb_build_object('rows',coalesce((select jsonb_agg((to_jsonb(x)-'owner_id')||jsonb_build_object('conflicts',
        case when not x.omitted and x.contact_id is null then shared_calendar_v1.manager_conflicts(x.event_id,x.guest_key,null) else '[]'::jsonb end) order by x.import_order)
      from (select * from shared_calendar_v1.manager_lines where owner_id=p_owner and import_order>coalesce((p->>'after')::bigint,0)
       order by import_order limit 200) x),'[]'::jsonb));
 end if;
 select * into l from shared_calendar_v1.manager_lines where owner_id=p_owner and event_id=(p->>'event')::uuid and guest_key=p->>'guest';
 if not found or l.revision is distinct from (p->>'revision')::bigint or l.evidence is distinct from p->>'evidence'
 then return jsonb_build_object('stale',true); end if;
 if l.series then raise exception 'CAL_SERIES_OMITTED'; end if;
 select jsonb_build_object('contact',l.contact_id,'omitted',l.omitted,'resolutions',coalesce(jsonb_agg(to_jsonb(r)),'[]'))
 into previous from shared_calendar_v1.conflict_resolution r where (r.owner_id,r.event_id,r.guest_key)=(p_owner,l.event_id,l.guest_key);
 if p->'undo'='true'::jsonb then
   select manager_previous into strict saved from shared_calendar_v1.decision where (owner_id,event_id,guest_key)=(p_owner,l.event_id,l.guest_key);
   if saved is null or saved->>'evidence' is distinct from l.evidence then return jsonb_build_object('stale',true); end if;
   delete from shared_calendar_v1.conflict_resolution where (owner_id,event_id,guest_key)=(p_owner,l.event_id,l.guest_key);
   insert into shared_calendar_v1.conflict_resolution select * from jsonb_populate_recordset(null::shared_calendar_v1.conflict_resolution,saved->'resolutions');
   update shared_calendar_v1.decision set contact_id=(saved->>'contact')::uuid,omitted=(saved->>'omitted')::boolean,
     manager_previous=null,revision=revision+1 where (owner_id,event_id,guest_key)=(p_owner,l.event_id,l.guest_key) returning revision into rev;
   perform shared_calendar_v1.refresh_projection(p_owner,l.event_id);
   return jsonb_build_object('revision',rev);
 end if;
 selected:=(p->>'contact')::uuid; omit:=(p->>'omitted')::boolean;
 if omit is null or (omit and selected is distinct from l.contact_id) then raise exception 'CAL_INVALID'; end if;
 if selected is not null and not exists(select from public.contacts where user_id=p_owner and id=selected and is_active for share)
 then raise exception 'CAL_CONTACT_OWNER'; end if;
 choices:=coalesce(p->'choices','{}'); if jsonb_typeof(choices)<>'object' then raise exception 'CAL_INVALID'; end if;
 if not omit and (selected is not null or choices<>'{}'::jsonb) then
   options:=shared_calendar_v1.manager_conflicts(l.event_id,l.guest_key,selected);
   if jsonb_array_length(options)>0 and choices='{}'::jsonb then return jsonb_build_object('conflicts',options); end if;
   for cand in select value as v from jsonb_array_elements(options) loop
     key:=cand.v->>'key';
     if (choices->>key) is null or choices->>key not in ('same','different') then raise exception 'CAL_CONFLICT_CHANGED'; end if;
     insert into shared_calendar_v1.conflict_resolution(owner_id,event_id,guest_key,target_kind,target_id,target_guest,same_event)
       values(p_owner,l.event_id,l.guest_key,(key::jsonb)->>0,((key::jsonb)->>1)::uuid,(key::jsonb)->>2,choices->>key='same');
     same:=same or choices->>key='same'; expected:=expected+1;
   end loop;
   if expected<>(select count(*) from jsonb_object_keys(choices)) then raise exception 'CAL_CONFLICT_CHANGED'; end if;
 end if;
 -- "Same" keeps the older record untouched and suppresses only this incoming guest.
 if not omit and l.omitted and not same then
   delete from shared_calendar_v1.conflict_resolution where owner_id=p_owner and event_id=l.event_id and guest_key=l.guest_key and same_event;
   if found then selected:=null; end if;
 end if;
 insert into shared_calendar_v1.decision(owner_id,event_id,guest_key,contact_id,omitted,origin,manager_previous)
 values(p_owner,l.event_id,l.guest_key,case when same then l.contact_id else selected end,omit or same,'manual',previous||jsonb_build_object('evidence',l.evidence))
 on conflict(owner_id,event_id,guest_key) do update set contact_id=excluded.contact_id,omitted=excluded.omitted,origin='manual',
 manager_previous=excluded.manager_previous,revision=shared_calendar_v1.decision.revision+1 returning revision into rev;
 perform shared_calendar_v1.refresh_projection(p_owner,l.event_id);
 return jsonb_build_object('revision',rev);
end $$;
revoke all on shared_calendar_v1.projection,shared_calendar_v1.managed_participant,shared_calendar_v1.manager_lines
 from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
revoke all on function shared_calendar_v1.manager_conflicts(uuid,text,uuid),shared_calendar_v1.refresh_projection(uuid,uuid),shared_calendar_v1.manual_request(uuid,text,jsonb)
 from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
grant execute on function shared_calendar_v1.manual_request(uuid,text,jsonb) to cc_calendar_runtime;
-- 202612030001

set local lock_timeout='4s';
set local search_path=pg_catalog;
do $$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine and not manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
 and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='7f1158c435dc3fdc7d385cd6244fac9a')
 or not exists(select from pg_proc where oid='shared_calendar_v1.refresh_projection(uuid,uuid)'::regprocedure
 and proowner='postgres'::regrole and not prosecdef and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='4209e9094a8311d8780f1fb03ff127e1')
 then raise exception 'STOP: unexpected manager baseline'; end if;
end $$;
create view shared_calendar_v1.owner_mail with(security_invoker=true) as
 select id owner_id,lower(btrim(email)) email from auth.users where email_confirmed_at is not null and nullif(trim(email),'') is not null
 union select user_id,lower(trim(identity_data->>'email')) from auth.identities
 where provider='google' and identity_data->>'email_verified'='true' and nullif(trim(identity_data->>'email'),'') is not null
 union select user_id,lower(trim(account_email)) from public.connected_accounts where provider='google' and status='active' and revoked_at is null
 and effective_scopes_verified_at is not null and effective_scopes_verification_method='google_tokeninfo_userinfo_v0_1' and nullif(trim(account_email),'') is not null;
create view shared_calendar_v1.own_contacts with(security_invoker=true) as
 select distinct c.user_id owner_id,c.contact_id from public.contact_emails c join shared_calendar_v1.owner_mail m
 on (m.owner_id,m.email)=(c.user_id,c.normalized_email);

-- Materialize only private references/evidence for previously imported history, never copy an interaction.
create table shared_calendar_v1.history_origin (
 owner_id uuid not null, external_id uuid not null, source_id uuid not null,event_id uuid not null,interaction_id uuid not null,signature text not null,filter_id uuid not null,
 primary key(owner_id,external_id),foreign key(owner_id,source_id,event_id) references shared_calendar_v1.observation(owner_id,source_id,event_id) on delete cascade
);
alter table shared_calendar_v1.history_origin enable row level security;
alter table shared_calendar_v1.guest_evidence add column historical_contact uuid;
create view shared_calendar_v1.history_input with(security_invoker=true) as
 select h.user_id owner_id,h.id interaction_id,x.id external_id,x.external_id provider_key,x.source_service,h.occurred_at,h.subject,
 coalesce(x.metadata->'ics_import',h.metadata->'ics_import','{}') ics,
 (coalesce(x.metadata->>'recurringEventId',h.metadata->>'recurringEventId','')<>'' or
 coalesce(x.metadata#>>'{ics_import,recurring}',h.metadata#>>'{ics_import,recurring}','false')='true') recurring,
 md5(jsonb_build_array(h.user_id,x.source_service,coalesce(x.connected_account_id::text,''))::text)::uuid filter_id,x.id source_id
 from public.external_interaction_sources x join public.interactions h on (h.user_id,h.id)=(x.user_id,x.interaction_id)
 where (x.provider,x.source_service) in (('icalendar','ics_import'),('google','calendar')) and x.external_object_type='calendar_event'
 and x.is_active and not x.prevent_reimport and x.sync_status not in ('ignored','deleted_at_source')
 and public.opportunity_interaction_active_v1(to_jsonb(h)) and not coalesce((to_jsonb(h)->>'prevent_reimport')::boolean,false)
 and h.metadata->'prevent_reimport' is distinct from 'true'::jsonb
 and lower(coalesce(x.metadata#>>'{calendar_reconciliation_v1,event_status}',''))<>'cancelled'
 and upper(coalesce(x.metadata#>>'{ics_import,status}',h.metadata#>>'{ics_import,status}',''))<>'CANCELLED'
 and upper(coalesce(x.metadata#>>'{ics_import,method}',h.metadata#>>'{ics_import,method}',''))<>'CANCEL'
 and coalesce(x.metadata#>>'{ics_import,allDay}',h.metadata#>>'{ics_import,allDay}','false')<>'true';
create function shared_calendar_v1.prepare_history(u uuid) returns void language plpgsql set search_path='' as $$
declare r record; k text; org text; uid text; eid uuid; persons jsonb; sig text; person jsonb; end_time timestamptz;
begin
 for r in
   with participants as (
    select ip.interaction_id,jsonb_agg(jsonb_build_object('email',lower(trim(ip.email_identity)),'cid',ct.id) order by ip.id) persons
    from public.interaction_participants ip left join public.contacts ct on (ct.user_id,ct.id)=(ip.user_id,ip.contact_id)
    where ip.user_id=u and not exists(select from shared_calendar_v1.managed_participant mp where mp.participant_id=ip.id)
    group by ip.interaction_id
   ), snapshots as (
    select h.*,coalesce(pp.persons,'[]') people,
    md5(jsonb_build_array(h.occurred_at,h.subject,h.ics,h.provider_key,h.recurring,pp.persons)::text) signature
    from shared_calendar_v1.history_input h left join participants pp using(interaction_id) where h.owner_id=u
   )
   select snap.*,x.event_id prior_event from snapshots snap left join shared_calendar_v1.history_origin x using(owner_id,external_id)
   left join shared_calendar_v1.observation o on (o.owner_id,o.source_id,o.event_id)=(x.owner_id,x.source_id,x.event_id)
   where x.signature is distinct from snap.signature or o.present is not true order by snap.external_id
 loop
   persons:=r.people;sig:=r.signature;
   org:=lower(trim(coalesce(r.ics#>>'{organizer,email}','')));uid:=coalesce(nullif(r.ics->>'uid',''),r.provider_key);
   k:=case when org<>'' and r.ics->>'uid' is not null then jsonb_build_array('ical',org,uid)
     else jsonb_build_array('historical',r.interaction_id) end;
   insert into shared_calendar_v1.source(owner_id,id,kind,provider,inherited_name)
    values(u,r.source_id,case when r.source_service='calendar' then 'legacy_v2' else 'ics' end,
    case when r.source_service='calendar' then 'Google' else 'ICS' end,case when r.source_service='calendar' then 'Calendar histórico' else 'Archivo ICS' end) on conflict do nothing;
   if r.prior_event is not null then eid:=r.prior_event;
   else
    select event_id into eid from shared_calendar_v1.projection where owner_id=u and interaction_id=r.interaction_id;
    if eid is null then
     insert into shared_calendar_v1.event(owner_id,identity_key) values(u,k) on conflict do nothing;
     select id into strict eid from shared_calendar_v1.event where owner_id=u and identity_key=k;
    end if;
   end if;
   end_time:=null;
   if r.ics#>>'{end,ambiguity}' is null and r.ics#>>'{end,instant}' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then
    begin end_time:=(r.ics#>>'{end,instant}')::timestamptz; exception when invalid_datetime_format or datetime_field_overflow then end_time:=null; end;
   end if;
   insert into shared_calendar_v1.observation(owner_id,source_id,uid,event_id,organizer,title,starts_at,ends_at,time_reliable,recurring,cancelled)
   values(u,r.source_id,r.external_id::text,eid,org,coalesce(r.subject,''),case when r.ics#>>'{start,ambiguity}' is null then r.occurred_at end,end_time,r.occurred_at is not null and r.ics#>>'{start,ambiguity}' is null,r.recurring,false)
   on conflict(owner_id,source_id,event_id) do update set present=true,title=excluded.title,starts_at=excluded.starts_at,ends_at=excluded.ends_at,time_reliable=excluded.time_reliable,recurring=excluded.recurring;
   insert into shared_calendar_v1.history_origin values(u,r.external_id,r.source_id,eid,r.interaction_id,sig,r.filter_id)
    on conflict(owner_id,external_id) do update set signature=excluded.signature;
   insert into shared_calendar_v1.projection(owner_id,event_id,interaction_id) values(u,eid,r.interaction_id) on conflict do nothing;
   delete from shared_calendar_v1.guest_evidence where (owner_id,source_id,event_id)=(u,r.source_id,eid);
   for person in select jsonb_build_object('email',key,'name',max(n),'contact',case when count(distinct c)=1 then min(c) end)
    from (select lower(trim(a->>'email')) key,a->>'commonName' n,null::text c from jsonb_array_elements(
     case when jsonb_typeof(r.ics->'attendees')='array' then r.ics->'attendees' else '[]'::jsonb end) a
     union all select coalesce(nullif(a->>'email',''), 'contact:'||(a->>'cid')),null,a->>'cid' from jsonb_array_elements(persons) a) z
    where nullif(key,'') is not null group by key loop
     insert into shared_calendar_v1.guest(owner_id,event_id,guest_key) values(u,eid,person->>'email') on conflict do nothing;
     insert into shared_calendar_v1.guest_evidence(owner_id,source_id,event_id,guest_key,display_name,historical_contact)
     values(u,r.source_id,eid,person->>'email',person->>'name',(person->>'contact')::uuid);
   end loop;
 end loop;
 update shared_calendar_v1.observation o set present=false where o.owner_id=u and o.present and exists(
 select from shared_calendar_v1.history_origin x where (x.owner_id,x.source_id,x.event_id)=(u,o.source_id,o.event_id))
 and not exists(select from shared_calendar_v1.history_origin x join shared_calendar_v1.history_input h using(owner_id,external_id)
 where (x.owner_id,x.source_id,x.event_id)=(u,o.source_id,o.event_id));
end $$;

-- Keep one durable fallback identity; only expose it when no visible external evidence survives.
create function shared_calendar_v1.ensure_fallback(u uuid) returns void language plpgsql set search_path='' as $$
begin
 insert into shared_calendar_v1.guest(owner_id,event_id,guest_key)
 select u,e.id,'' from shared_calendar_v1.event e where e.owner_id=u and not exists(select from shared_calendar_v1.guest g where (g.owner_id,g.event_id,g.guest_key)=(u,e.id,'')) on conflict do nothing;
 insert into shared_calendar_v1.guest_evidence(owner_id,source_id,event_id,guest_key)
 select u,source_id,event_id,'' from shared_calendar_v1.observation where owner_id=u and present and not cancelled on conflict do nothing;
end $$;
create or replace view shared_calendar_v1.manager_lines with(security_invoker=true) as
 with eligible as (
 select ge.*,o.title,o.starts_at,o.ends_at,o.time_reliable,s.revision src_rev,s.provider,s.inherited_name,s.last_success,coalesce(ho.filter_id,s.id) filter_id,
 exists(select from shared_calendar_v1.observation z where (z.owner_id,z.event_id)=(o.owner_id,o.event_id) and z.recurring) series
 from shared_calendar_v1.guest_evidence ge join shared_calendar_v1.observation o using(owner_id,event_id,source_id)
 join shared_calendar_v1.source s on (s.owner_id,s.id)=(ge.owner_id,ge.source_id)
 left join shared_calendar_v1.history_origin ho on (ho.owner_id,ho.external_id)=(s.owner_id,s.id)
 where o.present and not o.cancelled and not exists(select from shared_calendar_v1.owner_mail m where (m.owner_id,m.email)=(ge.owner_id,ge.guest_key))
 and not exists(select from shared_calendar_v1.own_contacts c where (c.owner_id,c.contact_id)=(ge.owner_id,ge.historical_contact))
 ), ranked as (select *,bool_or(guest_key<>'') over(partition by owner_id,event_id) has_guest from eligible),
 lines as (select r.owner_id,r.event_id,r.guest_key,g.import_order,
 case when d.revision is not null then d.contact_id when count(distinct r.historical_contact)=1 then min(r.historical_contact::text)::uuid end contact_id,
 coalesce(d.revision,0) revision,bool_or(r.series) or coalesce(d.omitted,false) omitted,bool_or(r.series) series,
 max(r.display_name) guest_name,jsonb_agg(distinct jsonb_build_object('id',r.filter_id,'provider',r.provider,'name',coalesce(r.inherited_name,r.provider))) sources,
 md5(string_agg(jsonb_build_array(r.source_id,r.src_rev,r.title,r.starts_at,r.ends_at,r.historical_contact,r.series)::text,',' order by r.source_id)) evidence
 from ranked r join shared_calendar_v1.guest g using(owner_id,event_id,guest_key) left join shared_calendar_v1.decision d using(owner_id,event_id,guest_key)
 where not r.has_guest or r.guest_key<>'' or (d.contact_id is not null and not exists(select from shared_calendar_v1.own_contacts sc where (sc.owner_id,sc.contact_id)=(d.owner_id,d.contact_id))) group by r.owner_id,r.event_id,r.guest_key,g.import_order,d.revision,d.contact_id,d.omitted)
 select l.owner_id,l.event_id,l.guest_key,l.import_order,case when sc.contact_id is null then l.contact_id end contact_id,l.revision,l.omitted,l.series,slot.title,slot.starts_at,l.guest_name,l.sources,
 md5(jsonb_build_array(l.evidence,slot.title,slot.starts_at,slot.ends_at)::text) evidence,slot.ends_at
 from lines l cross join lateral (
  select o.title,o.starts_at,case when o.time_reliable and o.ends_at>o.starts_at then o.ends_at end ends_at
  from shared_calendar_v1.observation o join shared_calendar_v1.source s on (s.owner_id,s.id)=(o.owner_id,o.source_id)
  where (o.owner_id,o.event_id)=(l.owner_id,l.event_id) and o.present and not o.cancelled
  order by (o.starts_at is not null) desc,o.time_reliable desc,s.last_success desc nulls last,s.id limit 1
 ) slot left join shared_calendar_v1.own_contacts sc on (sc.owner_id,sc.contact_id)=(l.owner_id,l.contact_id);
create or replace function shared_calendar_v1.refresh_projection(u uuid,e uuid) returns void language plpgsql set search_path='' as $$
declare pr shared_calendar_v1.projection; h public.interactions; o shared_calendar_v1.observation;
 wanted uuid[]; c uuid; pid uuid; m record;
begin
 select * into pr from shared_calendar_v1.projection where owner_id=u and event_id=e for update;
 select * into o from shared_calendar_v1.observation where owner_id=u and event_id=e and present and not cancelled
   and time_reliable and starts_at is not null and not recurring order by source_id limit 1;
 select coalesce(array_agg(distinct l.contact_id),'{}'::uuid[]) into wanted from shared_calendar_v1.manager_lines l
 join public.contacts ct on ct.id=l.contact_id and ct.user_id=u and ct.is_active
 where l.owner_id=u and l.event_id=e and not l.omitted and o.event_id is not null
 and not exists(select from shared_calendar_v1.observation x where x.owner_id=u and x.event_id=e and x.recurring)
 and exists(select from shared_calendar_v1.guest_evidence ge join shared_calendar_v1.observation z using(owner_id,event_id,source_id)
  where ge.owner_id=u and ge.event_id=e and ge.guest_key=l.guest_key and z.present and not z.cancelled and z.time_reliable and z.starts_at=o.starts_at);
 if pr.event_id is null then
   if cardinality(wanted)=0 then return; end if;
   insert into public.interactions(user_id,provider,interaction_type,occurred_at,subject)
     values(u,'shared_calendar','calendar',o.starts_at,o.title) returning * into h;
   insert into shared_calendar_v1.projection values(u,e,h.id,o.title,o.starts_at) returning * into pr;
 else
   select * into h from public.interactions where id=pr.interaction_id and user_id=u for update;
   if not found or not public.opportunity_interaction_active_v1(to_jsonb(h))
     or coalesce((to_jsonb(h)->>'prevent_reimport')::boolean,false) or h.metadata->'prevent_reimport'='true'::jsonb then return; end if;
   -- Only follow provider-owned fields if the user has not edited them. Never update notes or metadata.
   if cardinality(wanted)>0 and not exists(select from shared_calendar_v1.history_origin ho where ho.owner_id=u and ho.interaction_id=h.id) and (o.title,o.starts_at) is distinct from (pr.last_title,pr.last_start) then
     update public.interactions set subject=case when subject is not distinct from pr.last_title then o.title else subject end,
       occurred_at=case when occurred_at is not distinct from pr.last_start then o.starts_at else occurred_at end
       where id=h.id and user_id=u;
     update shared_calendar_v1.projection set last_title=o.title,last_start=o.starts_at where owner_id=u and event_id=e;
   end if;
 end if;
 foreach c in array wanted loop
   if not exists(select from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=c)
   and not exists(select from public.interaction_participants where user_id=u and interaction_id=h.id and contact_id=c) then
     insert into public.interaction_participants(user_id,interaction_id,contact_id,role) values(u,h.id,c,'attendee') returning id into pid;
     insert into shared_calendar_v1.managed_participant values(u,e,c,pid);
   end if;
 end loop;
 for m in select * from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and not(contact_id=any(wanted)) loop
   -- If independently adopted, release ownership without removing the historical participation.
   if not exists(select from public.external_interaction_sources x where x.user_id=u and x.interaction_id=h.id and x.is_active
     and not exists(select from shared_calendar_v1.history_origin ho join public.interaction_participants ip on ip.id=m.participant_id
       where (ho.owner_id,ho.external_id,ho.interaction_id)=(u,x.id,h.id) and x.updated_at<ip.created_at))
   and not exists(select from public.opportunity_interactions oi join public.opportunity_contacts oc using(user_id,opportunity_id)
     where oi.user_id=u and oi.interaction_id=h.id and oc.contact_id=m.contact_id) then
     delete from public.interaction_participants where user_id=u and id=m.participant_id and interaction_id=h.id
       and contact_id=m.contact_id and role='attendee' and email_identity is null;
   end if;
   delete from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=m.contact_id;
 end loop;
end $$;

create or replace function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare enabled boolean; ret jsonb; l shared_calendar_v1.manager_lines; selected uuid; omit boolean;
 e uuid; previous jsonb; saved jsonb; rev bigint;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_INVALID'; end if;
 if p_op not in ('manager_status','manager_list','manager_save','apply') then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 select manager_enabled into strict enabled from shared_calendar_v1.gate where singleton for share;
 if p_op='apply' and not enabled then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 if not enabled then return jsonb_build_object('disabled',true); end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||p_owner::text,0));
 if p_op='apply' then
   ret:=shared_calendar_v1.core_request(p_owner,p_op,p);
   perform shared_calendar_v1.ensure_fallback(p_owner);
   for e in select distinct o.event_id from shared_calendar_v1.observation o join shared_calendar_v1.decision d using(owner_id,event_id)
       where o.owner_id=p_owner and o.source_id=(p->>'source')::uuid loop
     perform shared_calendar_v1.refresh_projection(p_owner,e);
   end loop;
   return ret;
 end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 if shared_calendar_v1.require_engine() is distinct from p_owner or not exists(select from public.r2b_rollout_gate
    where singleton and mode='test_only' and test_user_id=p_owner) then raise exception 'CAL_DENIED'; end if;
 if p_op<>'manager_list' or coalesce((p->>'after')::bigint,0)=0 then
   perform shared_calendar_v1.prepare_history(p_owner);
   perform shared_calendar_v1.ensure_fallback(p_owner);
 end if;
 if p_op='manager_status' then return jsonb_build_object('available',true,'pending',(select count(*) from shared_calendar_v1.manager_lines where owner_id=p_owner and not omitted and contact_id is null)); end if;
 if p_op='manager_list' then
   return jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x)-'owner_id' order by x.import_order)
      from (select * from shared_calendar_v1.manager_lines where owner_id=p_owner and import_order>coalesce((p->>'after')::bigint,0)
       order by import_order limit 200) x),'[]'::jsonb));
 end if;
 select * into l from shared_calendar_v1.manager_lines where owner_id=p_owner and event_id=(p->>'event')::uuid and guest_key=p->>'guest';
 if not found or l.revision is distinct from (p->>'revision')::bigint or l.evidence is distinct from p->>'evidence'
 then return jsonb_build_object('stale',true); end if;
 if l.series then raise exception 'CAL_SERIES_OMITTED'; end if;
 previous:=jsonb_build_object('contact',l.contact_id,'omitted',l.omitted);
 if p->'undo'='true'::jsonb then
   select manager_previous into strict saved from shared_calendar_v1.decision where (owner_id,event_id,guest_key)=(p_owner,l.event_id,l.guest_key);
   if saved is null or saved->>'evidence' is distinct from l.evidence then return jsonb_build_object('stale',true); end if;
   selected:=(saved->>'contact')::uuid;omit:=(saved->>'omitted')::boolean;
 else
   selected:=(p->>'contact')::uuid;omit:=(p->>'omitted')::boolean;
 end if;
 if omit is null or (p ? 'choices') or (not coalesce((p->>'undo')::boolean,false) and omit and selected is distinct from l.contact_id) then raise exception 'CAL_INVALID'; end if;
 if selected is not null and not exists(select from public.contacts where user_id=p_owner and id=selected and is_active for share)
 then raise exception 'CAL_CONTACT_OWNER'; end if;
 if exists(select from shared_calendar_v1.own_contacts c where (c.owner_id,c.contact_id)=(p_owner,selected)) then raise exception 'CAL_OWN_CONTACT'; end if;
 insert into shared_calendar_v1.decision(owner_id,event_id,guest_key,contact_id,omitted,origin,manager_previous)
 values(p_owner,l.event_id,l.guest_key,selected,omit,'manual',case when p->'undo'='true'::jsonb then null else previous||jsonb_build_object('evidence',l.evidence) end)
 on conflict(owner_id,event_id,guest_key) do update set contact_id=excluded.contact_id,omitted=excluded.omitted,origin='manual',
 manager_previous=excluded.manager_previous,revision=shared_calendar_v1.decision.revision+1 returning revision into rev;
 perform shared_calendar_v1.refresh_projection(p_owner,l.event_id);
 return jsonb_build_object('revision',rev);
end $$;
revoke all on shared_calendar_v1.owner_mail,shared_calendar_v1.own_contacts,shared_calendar_v1.history_input,shared_calendar_v1.history_origin
 from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
revoke all on function shared_calendar_v1.prepare_history(uuid),shared_calendar_v1.ensure_fallback(uuid)
 from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
-- Reconcile only existing projections containing a now-ineligible managed link. No feed or provider access.
-- No previous shared decisions on clean install; reconcile per admission.
-- 202612030002

set local lock_timeout='4s';
set local search_path=pg_catalog;
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine and not manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
 or not exists(select from pg_proc where oid='public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)'::regprocedure and prosecdef
 and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='a02502b91beec6b9222f2e225a3b2afe')
 or to_regclass('shared_calendar_v1.match_work') is not null
 or exists(select from (values ('shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure,'78ee00d956e0be76446f1ae89b9ad1c0',true),
 ('shared_calendar_v1.refresh_projection(uuid,uuid)'::regprocedure,'b8df5a06449924b9b141cb5577101aa1',false)) v(fn,body,definer)
 left join pg_proc p on p.oid=v.fn where p.proowner is distinct from 'postgres'::regrole or p.prosecdef is distinct from v.definer
 or p.proconfig is distinct from array['search_path=""'] or md5(replace(p.prosrc,E'\r\n',E'\n')) is distinct from v.body)
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 then raise exception 'STOP: expected corrected DEV manager 202612030001; do not replay migrations'; end if;
 perform m.guest_key,m.contact_id,m.evidence from shared_calendar_v1.manager_lines m limit 0;
 perform e.user_id,e.contact_id,e.normalized_email,e.is_primary,e.source from public.contact_emails e limit 0;
 if not exists(select from pg_index i where i.indrelid='public.contact_emails'::regclass and i.indisunique and i.indisvalid and i.indpred is null
 and (select array_agg(a.attname::text order by a.attname) from unnest(i.indkey) k join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k)=array['contact_id','normalized_email','user_id'])
 then raise exception 'STOP: missing per-contact email uniqueness'; end if;
end $baseline$;
-- A legacy participant may be an organizer or a manual addition. Match only attendee evidence.
create view shared_calendar_v1.structured_guests with(security_invoker=true) as
 select distinct ge.owner_id,ge.event_id,ge.guest_key from shared_calendar_v1.guest_evidence ge
 join shared_calendar_v1.observation o using(owner_id,source_id,event_id)
 join shared_calendar_v1.source s on (s.owner_id,s.id)=(ge.owner_id,ge.source_id)
 left join shared_calendar_v1.history_origin ho on (ho.owner_id,ho.source_id,ho.event_id)=(ge.owner_id,ge.source_id,ge.event_id)
 left join public.external_interaction_sources x on (x.user_id,x.id)=(ho.owner_id,ho.external_id)
 where o.present and not o.cancelled and ge.guest_key ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 and (s.kind='feed' or exists(select from jsonb_array_elements(case when jsonb_typeof(x.metadata#>'{ics_import,attendees}')='array'
   then x.metadata#>'{ics_import,attendees}' else '[]'::jsonb end) a where lower(trim(a->>'email'))=ge.guest_key)
 or exists(select from public.interaction_participants ip where (ip.user_id,ip.interaction_id)=(ho.owner_id,ho.interaction_id)
   and lower(ip.role) in ('to','attendee','req-participant','opt-participant') and lower(trim(ip.email_identity))=ge.guest_key));
-- Exact matches are evidence, not decisions. Removing an address never removes a manual choice.
create view shared_calendar_v1.manager_matches with(security_invoker=true) as
 select l.*, coalesce(link.items,'[]'::jsonb) links,
 md5(jsonb_build_array(l.evidence,link.items)::text) link_version
 from shared_calendar_v1.manager_lines l cross join lateral (
  select jsonb_agg(jsonb_build_object('id',c.id,'backed',x.backed) order by (c.id is not distinct from l.contact_id) desc,c.id) items
  from (select id,bool_or(backed) backed from (
   select l.contact_id id,false backed where l.contact_id is not null
   union all select ce.contact_id,true from public.contact_emails ce where ce.user_id=l.owner_id and ce.normalized_email=l.guest_key
     and lower(trim(ce.email))=l.guest_key and l.guest_key ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     and exists(select from shared_calendar_v1.structured_guests sg where (sg.owner_id,sg.event_id,sg.guest_key)=(l.owner_id,l.event_id,l.guest_key))
     and not l.series
  ) keys group by id) x join public.contacts c on c.id=x.id and c.user_id=l.owner_id and c.is_active
  where not exists(select from shared_calendar_v1.own_contacts oc where (oc.owner_id,oc.contact_id)=(l.owner_id,c.id))
 ) link;

-- Shared with the editor: apply the user's edits to its original list, never replace unseen addresses.
create function public.contact_email_delta_v1(p_contact uuid,p_before text[],p_after text[]) returns void
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid();first_mail text;chosen text;
begin
 if u is null or not coalesce(public.current_user_has_app_access(),false) or not coalesce(public.current_user_has_capability('contacts.manage'),false)
 then raise exception 'CAL_CONTACT_OWNER';end if;
 -- The manager acquires this lock before the contact row; use the same order in the editor.
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));
 if not exists(select from public.contacts where user_id=u and id=p_contact and is_active for update) then raise exception 'CAL_CONTACT_OWNER';end if;
 if p_before is null or p_after is null or cardinality(p_before)>500 or cardinality(p_after)>500 then raise exception 'CAL_INVALID';end if;
 if exists(select from unnest(p_after) a where a is null or a<>lower(trim(a)) or length(a)>320 or a !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'CAL_INVALID_EMAIL';end if;
 select normalized_email into first_mail from public.contact_emails where user_id=u and contact_id=p_contact and is_primary order by id limit 1;
 delete from public.contact_emails where user_id=u and contact_id=p_contact and normalized_email=any(p_before) and not(normalized_email=any(p_after));
 insert into public.contact_emails(user_id,contact_id,email,normalized_email,domain,is_primary,source)
 select distinct u,p_contact,a,a,substring(a from position('@' in a)),false,'app' from unnest(p_after) a where not(a=any(p_before))
 on conflict(user_id,contact_id,normalized_email) do nothing;
 chosen:=case when first_mail is null or first_mail=any(p_before) and p_before[1] is distinct from p_after[1] then p_after[1] else first_mail end;
 if not exists(select from public.contact_emails where user_id=u and contact_id=p_contact and normalized_email=chosen) then
  select normalized_email into chosen from public.contact_emails where user_id=u and contact_id=p_contact order by is_primary desc,created_at,id limit 1;
 end if;
 update public.contact_emails set is_primary=(normalized_email=chosen) where user_id=u and contact_id=p_contact and is_primary is distinct from (normalized_email=chosen);
end $$;
revoke all on function public.contact_email_delta_v1(uuid,text[],text[]) from public,anon,service_role,supabase_auth_admin,cc_calendar_runtime;
grant execute on function public.contact_email_delta_v1(uuid,text[],text[]) to authenticated;

alter table shared_calendar_v1.observation add column description_emails text[] not null default '{}';
create function shared_calendar_v1.calendar_addresses(u uuid,e uuid) returns table(email text,kind text) language sql stable set search_path='' as $$
 with candidates as (
 select l.guest_key email,0 rank from shared_calendar_v1.manager_lines l join shared_calendar_v1.structured_guests using(owner_id,event_id,guest_key) where (l.owner_id,l.event_id)=(u,e)
 union all select unnest(o.description_emails),1 from shared_calendar_v1.observation o where (o.owner_id,o.event_id)=(u,e) and o.present and not o.cancelled
 union all select lower(hit[1]),1 from shared_calendar_v1.history_origin ho
 join public.external_interaction_sources x on (x.user_id,x.id)=(ho.owner_id,ho.external_id)
 join shared_calendar_v1.observation o using(owner_id,source_id,event_id)
 cross join lateral regexp_matches(left(x.source_detail,32768),'([[:alnum:]_.%+!-]+@[[:alnum:]-]+(?:\.[[:alnum:]-]+)+)','gi') hit
 where ho.owner_id=u and ho.event_id=e and x.source_service='ics_import' and o.present and not o.cancelled
 )
 select email,case min(rank) when 0 then 'guest' else 'description' end from candidates c
 where length(c.email)<=320 and c.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 and not exists(select from shared_calendar_v1.owner_mail m where (m.owner_id,m.email)=(u,c.email))
 group by email order by min(rank),email
$$;
create index shared_guest_email on shared_calendar_v1.guest(owner_id,guest_key,event_id);

create or replace function shared_calendar_v1.refresh_projection(u uuid,e uuid) returns void language plpgsql set search_path='' as $$
declare pr shared_calendar_v1.projection; h public.interactions; o shared_calendar_v1.observation;
 wanted uuid[]; c uuid; pid uuid; m record;
begin
 select * into pr from shared_calendar_v1.projection where owner_id=u and event_id=e for update;
 select * into o from shared_calendar_v1.observation where owner_id=u and event_id=e and present and not cancelled
   and time_reliable and starts_at is not null and not recurring order by source_id limit 1;
 select coalesce(array_agg(distinct ct.id),'{}'::uuid[]) into wanted from shared_calendar_v1.manager_matches l cross join lateral jsonb_array_elements(l.links) matched
 inner join public.contacts ct on ct.id=(matched->>'id')::uuid and ct.user_id=u and ct.is_active
 where l.owner_id=u and l.event_id=e and not l.omitted and o.event_id is not null
 and not exists(select from shared_calendar_v1.observation x where x.owner_id=u and x.event_id=e and x.recurring)
 and exists(select from shared_calendar_v1.guest_evidence ge join shared_calendar_v1.observation z using(owner_id,event_id,source_id)
  where ge.owner_id=u and ge.event_id=e and ge.guest_key=l.guest_key and z.present and not z.cancelled and z.time_reliable and z.starts_at=o.starts_at);
 if pr.event_id is null then
   if cardinality(wanted)=0 then return; end if;
   insert into public.interactions(user_id,provider,interaction_type,occurred_at,subject)
     values(u,'shared_calendar','calendar',o.starts_at,o.title) returning * into h;
   insert into shared_calendar_v1.projection values(u,e,h.id,o.title,o.starts_at) returning * into pr;
 else
   select * into h from public.interactions where id=pr.interaction_id and user_id=u for update;
   if not found or not public.opportunity_interaction_active_v1(to_jsonb(h))
     or coalesce((to_jsonb(h)->>'prevent_reimport')::boolean,false) or h.metadata->'prevent_reimport'='true'::jsonb then return; end if;
   -- Only follow provider-owned fields if the user has not edited them. Never update notes or metadata.
   if cardinality(wanted)>0 and not exists(select from shared_calendar_v1.history_origin ho where ho.owner_id=u and ho.interaction_id=h.id) and (o.title,o.starts_at) is distinct from (pr.last_title,pr.last_start) then
     update public.interactions set subject=case when subject is not distinct from pr.last_title then o.title else subject end,
       occurred_at=case when occurred_at is not distinct from pr.last_start then o.starts_at else occurred_at end
       where id=h.id and user_id=u;
     update shared_calendar_v1.projection set last_title=o.title,last_start=o.starts_at where owner_id=u and event_id=e;
   end if;
 end if;
 -- Deep merge may reassign a participant ID. Follow only the exact row already owned, never adopt another row.
 delete from shared_calendar_v1.managed_participant mp where mp.owner_id=u and mp.event_id=e and mp.participant_id is null
 and exists(select from shared_calendar_v1.managed_participant old join public.interaction_participants ip on ip.id=old.participant_id
 where old.owner_id=u and old.event_id=e and ip.user_id=u and ip.interaction_id=h.id and ip.contact_id=mp.contact_id and old.contact_id<>mp.contact_id);
 update shared_calendar_v1.managed_participant mp set contact_id=ip.contact_id from public.interaction_participants ip
 where mp.owner_id=u and mp.event_id=e and ip.id=mp.participant_id and ip.user_id=u and ip.interaction_id=h.id
 and ip.contact_id is not null and ip.contact_id<>mp.contact_id and not exists(select from shared_calendar_v1.managed_participant existing
 where (existing.owner_id,existing.event_id,existing.contact_id)=(u,e,ip.contact_id));
 foreach c in array wanted loop
   if not exists(select from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=c)
   and not exists(select from public.interaction_participants where user_id=u and interaction_id=h.id and contact_id=c) then
     insert into public.interaction_participants(user_id,interaction_id,contact_id,role) values(u,h.id,c,'attendee') returning id into pid;
     insert into shared_calendar_v1.managed_participant values(u,e,c,pid);
   end if;
 end loop;
 for m in select * from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and not(contact_id=any(wanted)) loop
   -- If independently adopted, release ownership without removing the historical participation.
   if not exists(select from public.external_interaction_sources x where x.user_id=u and x.interaction_id=h.id and x.is_active
     and not exists(select from shared_calendar_v1.history_origin ho join public.interaction_participants ip on ip.id=m.participant_id
       where (ho.owner_id,ho.external_id,ho.interaction_id)=(u,x.id,h.id) and x.updated_at<ip.created_at))
   and not exists(select from public.opportunity_interactions oi join public.opportunity_contacts oc using(user_id,opportunity_id)
     where oi.user_id=u and oi.interaction_id=h.id and oc.contact_id=m.contact_id) then
     delete from public.interaction_participants where user_id=u and id=m.participant_id and interaction_id=h.id
       and contact_id=m.contact_id and role='attendee' and email_identity is null;
   end if;
   delete from shared_calendar_v1.managed_participant where owner_id=u and event_id=e and contact_id=m.contact_id;
 end loop;
end $$;


-- Coalesce all changes in one contact edit, deep merge or ICS Apply. Flush before COMMIT, not on a UI visit.
create table shared_calendar_v1.match_work (
 tx xid8 not null, owner_id uuid not null, kind text not null, key text not null, primary key(tx,owner_id,kind,key)
);
alter table shared_calendar_v1.match_work enable row level security;
create function shared_calendar_v1.queue_match() returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid:=coalesce(new.user_id,old.user_id); t xid8;
begin
 if u is distinct from auth.uid() or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
 where g.singleton and g.manager_enabled and g.manual_engine and g.v2_retired and r.mode='test_only' and r.test_user_id=u)
 or not coalesce(public.current_user_has_app_access(),false) or not coalesce(public.current_user_has_capability('interactions.sync_calendar'),false)
 then return null;end if;
 t:=pg_current_xact_id();
 if tg_table_name='contact_emails' then
  insert into shared_calendar_v1.match_work select distinct t,u,k,v from (values
    ('email',old.normalized_email),('email',new.normalized_email),('contact',old.contact_id::text),('contact',new.contact_id::text)) a(k,v)
    where v is not null on conflict do nothing;
 elsif tg_table_name='contacts' then
  insert into shared_calendar_v1.match_work values(t,u,'contact',coalesce(new.id,old.id)::text) on conflict do nothing;
 else
  insert into shared_calendar_v1.match_work values(t,u,'ics',coalesce(new.id,old.id)::text) on conflict do nothing;
 end if;
 return null;
end $$;
create function shared_calendar_v1.flush_matches() returns trigger language plpgsql security definer set search_path='' as $$
declare mails text[]; contacts uuid[]; historical uuid[]; e uuid; u uuid:=new.owner_id;
begin
 if not exists(select from shared_calendar_v1.match_work where tx=new.tx and owner_id=u) then return null;end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));
 if shared_calendar_v1.require_engine() is distinct from u then raise exception 'CAL_DENIED';end if;
 with batch as (delete from shared_calendar_v1.match_work where tx=new.tx and owner_id=u returning kind,key)
 select array_agg(key) filter(where kind='email'),array_agg(key::uuid) filter(where kind='contact'),array_agg(key::uuid) filter(where kind='ics') into mails,contacts,historical from batch;
 if historical is not null then perform shared_calendar_v1.prepare_history(u);perform shared_calendar_v1.ensure_fallback(u);end if;
 for e in select event_id from shared_calendar_v1.guest where owner_id=u and
  (guest_key=any(mails) or guest_key in(select normalized_email from public.contact_emails where user_id=u and contact_id=any(contacts)))
 union select event_id from shared_calendar_v1.decision where owner_id=u and contact_id=any(contacts)
 union select event_id from shared_calendar_v1.managed_participant where owner_id=u and contact_id=any(contacts)
 union select event_id from shared_calendar_v1.history_origin where owner_id=u and external_id=any(historical)
 order by 1 loop perform shared_calendar_v1.refresh_projection(u,e);end loop;
 return null;
end $$;
create trigger shared_match_email after insert or update of normalized_email,email,contact_id or delete on public.contact_emails for each row execute function shared_calendar_v1.queue_match();
create trigger shared_match_lifecycle after update of is_active on public.contacts for each row when(old.is_active is distinct from new.is_active) execute function shared_calendar_v1.queue_match();
create trigger shared_match_ics after insert or update on public.external_interaction_sources for each row when(new.provider='icalendar' and new.source_service='ics_import') execute function shared_calendar_v1.queue_match();
create constraint trigger flush_matches after insert on shared_calendar_v1.match_work deferrable initially deferred for each row execute function shared_calendar_v1.flush_matches();

create or replace function public.merge_contacts_deep_r2b(
  p_expected_cycle_id uuid, p_expected_context text, p_target_contact_id uuid, p_source_contact_ids uuid[],
  p_result jsonb, p_source text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_opp uuid; v_before jsonb; v_after jsonb; v_sources uuid[];
begin
  if v_user is null or not public.current_user_has_app_access() then
    raise exception 'app_access_denied' using errcode = '42501'; end if;
  perform public.assert_networking_context_r2b(v_user,p_expected_cycle_id,p_expected_context);
  if not public.current_user_has_app_access() then raise exception 'app_access_denied' using errcode='42501'; end if;
  if not public.current_user_has_capability('contacts.manage') then raise exception 'contacts_manage_denied' using errcode='42501'; end if;
  select coalesce(pg_catalog.array_agg(distinct x),array[]::uuid[]) into v_sources
    from pg_catalog.unnest(coalesce(p_source_contact_ids,array[]::uuid[])) x where x is not null;
  if pg_catalog.cardinality(v_sources) not between 1 and 2 or p_target_contact_id is null
    or p_target_contact_id=any(v_sources) or
    (select pg_catalog.count(*) from public.contacts where user_id=v_user and id=any(v_sources || p_target_contact_id))
      <> pg_catalog.cardinality(v_sources)+1 then
    raise exception 'invalid_contact_merge' using errcode='42501'; end if;
  for v_opp in select distinct oc.opportunity_id from public.opportunity_contacts oc
    where oc.user_id=v_user and oc.contact_id=any(v_sources) order by oc.opportunity_id loop
    -- Invalidate editors opened before the merge, including historical cycles.
    update public.opportunities set updated_at=greatest(pg_catalog.clock_timestamp(),updated_at+interval '1 microsecond')
      where id=v_opp and user_id=v_user;
    select coalesce(pg_catalog.jsonb_agg(contact_id order by contact_id),'[]'::jsonb) into v_before
      from public.opportunity_contacts where opportunity_id=v_opp;
    insert into public.opportunity_contacts(user_id,opportunity_id,contact_id)
      values(v_user,v_opp,p_target_contact_id) on conflict do nothing;
    delete from public.opportunity_contacts where opportunity_id=v_opp and contact_id=any(v_sources);
    select coalesce(pg_catalog.jsonb_agg(contact_id order by contact_id),'[]'::jsonb) into v_after
      from public.opportunity_contacts where opportunity_id=v_opp;
    insert into public.opportunity_events(user_id,opportunity_id,actor_id,kind,before_state,after_state)
      values(v_user,v_opp,v_user,'merge_contacts',pg_catalog.jsonb_build_object('contacts',v_before),
        pg_catalog.jsonb_build_object('contacts',v_after));
  end loop;
  perform pg_catalog.set_config('app.networking_context','merge:' || p_expected_context,true);
  if exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
     where g.singleton and g.manager_enabled and g.manual_engine and g.v2_retired and r.mode='test_only' and r.test_user_id=v_user)
     and public.current_user_has_capability('interactions.sync_calendar') then
    perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||v_user::text,0));
    -- If native merge dedupes an owned attendee with independent evidence, the survivor must stay independent.
    delete from shared_calendar_v1.managed_participant m using public.interaction_participants ip
     where m.owner_id=v_user and m.participant_id=ip.id and ip.contact_id=any(v_sources||p_target_contact_id)
     and exists(select from public.interaction_participants other where other.user_id=v_user and other.interaction_id=ip.interaction_id
      and other.contact_id=any(v_sources||p_target_contact_id) and other.id<>ip.id and coalesce(other.role,'')=coalesce(ip.role,'')
      and coalesce(other.email_identity,'')=coalesce(ip.email_identity,'')
      and not exists(select from shared_calendar_v1.managed_participant owned where owned.owner_id=v_user and owned.participant_id=other.id));
    update shared_calendar_v1.decision d set contact_id=p_target_contact_id,revision=revision+1,manager_previous=null
     where owner_id=v_user and contact_id=any(v_sources)
     and not exists(select from shared_calendar_v1.observation o where o.owner_id=v_user and o.event_id=d.event_id and o.recurring);
    insert into shared_calendar_v1.match_work values(pg_current_xact_id(),v_user,'contact',p_target_contact_id::text) on conflict do nothing;
  end if;
  return public.merge_contacts_deep(p_target_contact_id,p_source_contact_ids,p_result,p_source);
end; $$;

create or replace function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare enabled boolean; ret jsonb; l shared_calendar_v1.manager_matches; selected uuid; omit boolean;
 action text:=p->>'intent'; addr text:=p->>'add_email'; opts jsonb; e uuid; previous jsonb; saved jsonb; rev bigint;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_INVALID'; end if;
 if p_op not in ('manager_status','manager_list','manager_save','manager_edit','manager_options','apply') then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 select manager_enabled into strict enabled from shared_calendar_v1.gate where singleton for share;
 if p_op='apply' and not enabled then return shared_calendar_v1.core_request(p_owner,p_op,p); end if;
 if not enabled then return jsonb_build_object('disabled',true); end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||p_owner::text,0));
 if p_op='apply' then
   if not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id=p_owner) then raise exception 'CAL_DENIED';end if;
   ret:=shared_calendar_v1.core_request(p_owner,p_op,p);
   perform shared_calendar_v1.ensure_fallback(p_owner);
   update shared_calendar_v1.observation o set description_emails=array(select distinct lower(trim(a)) from jsonb_array_elements_text(coalesce(item->'descriptionEmails','[]')) a
     where length(a)<=320 and a ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' order by 1 limit 32)
   from jsonb_array_elements(p#>'{snapshot,events}') item,shared_calendar_v1.source s
   where o.owner_id=p_owner and (s.owner_id,s.id)=(o.owner_id,o.source_id) and s.revision=(ret->>'revision')::bigint
     and o.source_id=(p->>'source')::uuid and o.uid=item->>'uid' and o.present and not o.cancelled and not o.recurring
     and (o.sequence_no is null or (item->>'sequence')::bigint>=o.sequence_no);
   for e in select distinct o.event_id from shared_calendar_v1.observation o
       where o.owner_id=p_owner and o.source_id=(p->>'source')::uuid loop
     perform shared_calendar_v1.refresh_projection(p_owner,e);
   end loop;
   return ret;
 end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 if shared_calendar_v1.require_engine() is distinct from p_owner or not exists(select from public.r2b_rollout_gate
    where singleton and mode='test_only' and test_user_id=p_owner) then raise exception 'CAL_DENIED'; end if;
 if p_op<>'manager_list' or coalesce((p->>'after')::bigint,0)=0 then
   perform shared_calendar_v1.prepare_history(p_owner);
   perform shared_calendar_v1.ensure_fallback(p_owner);
 end if;
 if p_op='manager_status' then return jsonb_build_object('available',true,'matching',true,'pending',(select count(*) from shared_calendar_v1.manager_matches where owner_id=p_owner and not omitted and links='[]'));end if;
 if p_op='manager_list' then return jsonb_build_object('matching',true,'rows',coalesce((select jsonb_agg((to_jsonb(x)-'owner_id'-'link_version')||jsonb_build_object('evidence',x.link_version) order by x.import_order)
 from (select * from shared_calendar_v1.manager_matches where owner_id=p_owner and import_order>coalesce((p->>'after')::bigint,0) order by import_order limit 200) x),'[]'));end if;
 if p_op='manager_save' then raise exception 'CAL_MANAGER_VERSION';end if;
 select * into l from shared_calendar_v1.manager_matches where owner_id=p_owner and event_id=(p->>'event')::uuid and guest_key=p->>'guest';
 if not found or l.revision is distinct from (p->>'revision')::bigint or l.link_version is distinct from p->>'evidence' then return jsonb_build_object('stale',true);end if;
 if l.series then raise exception 'CAL_SERIES_OMITTED';end if;
 selected:=(p->>'contact')::uuid; omit:=l.omitted;
 if p_op='manager_options' or action='link' then
  if selected is null or not exists(select from public.contacts where user_id=p_owner and id=selected and is_active for update)
   or exists(select from shared_calendar_v1.own_contacts where owner_id=p_owner and contact_id=selected) then raise exception 'CAL_CONTACT_OWNER';end if;
  if exists(select from jsonb_array_elements(l.links) x where x->>'backed'='true' and (l.contact_id is null or (x->>'id')::uuid=l.contact_id))
   then raise exception 'CAL_EMAIL_BACKED';end if;
  select coalesce(jsonb_agg(jsonb_build_object('email',a.email,'kind',a.kind,'shared',exists(select from public.contact_emails ce
    where ce.user_id=p_owner and ce.contact_id<>selected and ce.normalized_email=a.email)) order by (a.kind='guest') desc,a.email),'[]') into opts
  from shared_calendar_v1.calendar_addresses(p_owner,l.event_id) a
  where public.current_user_has_capability('contacts.manage') and not exists(select from public.contact_emails ce where ce.user_id=p_owner and ce.contact_id=selected and ce.normalized_email in(a.email,l.guest_key));
  if p_op='manager_options' then return jsonb_build_object('options',opts);end if;
  if addr is not null then
   if not exists(select from jsonb_array_elements(opts) x where x->>'email'=addr) then raise exception 'CAL_EMAIL_STALE';end if;
   perform public.contact_email_delta_v1(selected,'{}',array[addr]);
  end if;
 elsif action='unlink' then
  if l.contact_id is null or exists(select from jsonb_array_elements(l.links) x where (x->>'id')::uuid=l.contact_id and x->>'backed'='true')
  then raise exception 'CAL_EMAIL_BACKED';end if;
  selected:=null;
 elsif action='toggle' then selected:=l.contact_id;omit:=not l.omitted;
 elsif action='undo' then
  select manager_previous into saved from shared_calendar_v1.decision where (owner_id,event_id,guest_key)=(p_owner,l.event_id,l.guest_key);
  if saved->>'intent' is distinct from 'toggle' or saved->>'evidence' is distinct from l.link_version then return jsonb_build_object('stale',true);end if;
  selected:=l.contact_id;omit:=(saved->>'omitted')::boolean;
 else raise exception 'CAL_INVALID';end if;
 if action<>'link' and addr is not null then raise exception 'CAL_INVALID';end if;
 insert into shared_calendar_v1.decision(owner_id,event_id,guest_key,contact_id,omitted,origin,manager_previous)
 values(p_owner,l.event_id,l.guest_key,selected,omit,'manual',case when action='toggle' then jsonb_build_object('intent',action,'omitted',l.omitted,'evidence',l.link_version) end)
 on conflict(owner_id,event_id,guest_key) do update set contact_id=excluded.contact_id,omitted=excluded.omitted,origin='manual',
 manager_previous=excluded.manager_previous,revision=shared_calendar_v1.decision.revision+1 returning revision into rev;
 perform shared_calendar_v1.refresh_projection(p_owner,l.event_id);return jsonb_build_object('revision',rev);
end $$;
revoke all on shared_calendar_v1.structured_guests,shared_calendar_v1.match_work,shared_calendar_v1.manager_matches from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
revoke all on function shared_calendar_v1.calendar_addresses(uuid,uuid),shared_calendar_v1.queue_match(),shared_calendar_v1.flush_matches()
 from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
-- No previous shared decisions on clean install; reconcile per admission.
-- 202612030003

set local lock_timeout='4s';
set local search_path=pg_catalog;
do $$ begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine and not manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
 and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='bee1951d0c33960ec2c351952c4f6fd2')
 then raise exception 'STOP: expected DEV matching contract 202612030002';end if;
end $$;
create or replace view shared_calendar_v1.structured_guests with(security_invoker=true) as
 select distinct ge.owner_id,ge.event_id,ge.guest_key from shared_calendar_v1.guest_evidence ge
 join shared_calendar_v1.observation o using(owner_id,source_id,event_id)
 join shared_calendar_v1.source s on (s.owner_id,s.id)=(ge.owner_id,ge.source_id)
 left join shared_calendar_v1.history_origin ho on (ho.owner_id,ho.source_id,ho.event_id)=(ge.owner_id,ge.source_id,ge.event_id)
 left join shared_calendar_v1.history_input x on (x.owner_id,x.external_id)=(ho.owner_id,ho.external_id)
 where o.present and not o.cancelled and ge.guest_key ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 and (s.kind='feed' or exists(select from jsonb_array_elements(case when jsonb_typeof(x.ics->'attendees')='array'
   then x.ics->'attendees' else '[]'::jsonb end) a where lower(trim(a->>'email'))=ge.guest_key)
 or exists(select from public.interaction_participants ip where (ip.user_id,ip.interaction_id)=(ho.owner_id,ho.interaction_id)
   and ((s.kind='legacy_v2' and lower(trim(ip.role))='to') or (s.kind='ics' and lower(trim(ip.role)) in ('to','attendee','req-participant','opt-participant','chair'))) and lower(trim(ip.email_identity))=ge.guest_key));
-- Exact matches are evidence, not decisions. Removing an address never removes a manual choice.
create or replace view shared_calendar_v1.manager_matches with(security_invoker=true) as
 select l.*, coalesce(link.items,'[]'::jsonb) links,
 md5(jsonb_build_array(l.evidence,link.items)::text) link_version
 from shared_calendar_v1.manager_lines l cross join lateral (
  select jsonb_agg(jsonb_build_object('id',c.id,'backed',x.backed) order by (c.id is not distinct from l.contact_id) desc,c.id) items
  from (select id,bool_or(backed) backed from (
   select l.contact_id id,false backed where l.contact_id is not null
   union all select ce.contact_id,true from public.contact_emails ce where ce.user_id=l.owner_id and lower(trim(ce.normalized_email))=l.guest_key and l.guest_key ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     and exists(select from shared_calendar_v1.structured_guests sg where (sg.owner_id,sg.event_id,sg.guest_key)=(l.owner_id,l.event_id,l.guest_key))
     and not l.series
  ) keys group by id) x join public.contacts c on c.id=x.id and c.user_id=l.owner_id and c.is_active
  where not exists(select from shared_calendar_v1.own_contacts oc where (oc.owner_id,oc.contact_id)=(l.owner_id,c.id))
 ) link;


-- Keep the guard bound to the same primary link returned by manager_list, also on omitted lines.
do $$ declare src text:=pg_get_functiondef('shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure);begin
 src:=replace(src,$old$exists(select from jsonb_array_elements(l.links) x where x->>'backed'='true' and (l.contact_id is null or (x->>'id')::uuid=l.contact_id))$old$,$new$coalesce((l.links#>>'{0,backed}')::boolean,false)$new$);
 src:=replace(src,$old$exists(select from jsonb_array_elements(l.links) x where (x->>'id')::uuid=l.contact_id and x->>'backed'='true')$old$,$new$coalesce((l.links#>>'{0,backed}')::boolean,false)$new$);
 execute src;
end $$;
-- Normalize work keys too, including deletes and edits of legacy mixed-case addresses.
do $$ declare src text:=pg_get_functiondef('shared_calendar_v1.queue_match()'::regprocedure);
begin
 if strpos(src,'(''email'',old.normalized_email),(''email'',new.normalized_email)')=0 then raise exception 'STOP: unexpected queue';end if;
 execute replace(src,'(''email'',old.normalized_email),(''email'',new.normalized_email)','(''email'',lower(trim(old.normalized_email))),(''email'',lower(trim(new.normalized_email)))');
end $$;
do $$ declare src text:=pg_get_functiondef('shared_calendar_v1.flush_matches()'::regprocedure);
begin
 if strpos(src,'guest_key in(select normalized_email from public.contact_emails')=0 then raise exception 'STOP: unexpected contact lifecycle reader';end if;
 execute replace(src,'guest_key in(select normalized_email from public.contact_emails','guest_key in(select lower(trim(normalized_email)) from public.contact_emails');
end $$;
-- No previous shared decisions on clean install; reconcile per admission.
-- 202612030004

set local lock_timeout='4s';
set local search_path=pg_catalog;
do $$ declare
 anchor text:=replace($anchor$select h.*,coalesce(pp.persons,'[]') people,
    md5(jsonb_build_array(h.occurred_at,h.subject,h.ics,h.provider_key,h.recurring,pp.persons)::text) signature
    from shared_calendar_v1.history_input h left join participants pp using(interaction_id) where h.owner_id=u$anchor$,E'\r\n',E'\n');
 body text; attrs boolean; n integer; view_sig text; rpc_ok boolean;
 helper boolean:=to_regclass('shared_calendar_v1.historical_participant_emails') is not null;
begin
 select replace(prosrc,E'\r\n',E'\n'),not prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""']
 into body,attrs from pg_proc where oid=to_regprocedure('shared_calendar_v1.prepare_history(uuid)');
 n:=(length(body)-length(replace(body,anchor,'')))/length(anchor);
 view_sig:=md5(replace(pg_get_viewdef(to_regclass('shared_calendar_v1.structured_guests'),false),E'\r\n',E'\n'));
 select prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='b9344e215108e1e0d05704083e1bef5e'
 into rpc_ok from pg_proc where oid=to_regprocedure('shared_calendar_v1.manual_request(uuid,text,jsonb)');
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manual_engine and not manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
 then raise exception 'STOP: expected DEV tester gates';end if;
 if helper or md5(body) is distinct from 'b130e87047577bbeb3a6e758312ad8c4' or attrs is not true or n is distinct from 1
 or view_sig is distinct from '6296c84a26ae00b9b2e9914cdbaeab34' or rpc_ok is not true then
  raise exception 'STOP: not an intact 003 baseline; do not retry' using detail=jsonb_build_object(
   'helper_004_exists',helper,'prepare_history_body_hash',md5(body),'prepare_history_security_ok',attrs,
   'normalized_anchor_occurrences',n,'structured_guests_hash',view_sig,'rpc_003_ok',rpc_ok)::text;
 end if;
 perform p.participant_id,p.source_id,p.fingerprint from public.calendar_participant_provenance_v1 p limit 0;
end $$;
create view shared_calendar_v1.historical_participant_emails with(security_invoker=true) as
 with historical as (
  select h.owner_id,h.source_id,h.interaction_id,h.source_service,i.provider,i.provider_event_id,x.external_id,
    not exists(select from public.external_interaction_sources other where other.user_id=x.user_id
      and other.interaction_id=i.id and other.id<>x.id) single_source,
    x.metadata->'ics_import' source_snapshot,i.metadata->'ics_import' interaction_snapshot
  from shared_calendar_v1.history_input h join public.interactions i on (i.user_id,i.id)=(h.owner_id,h.interaction_id)
  join public.external_interaction_sources x on (x.user_id,x.id,x.interaction_id)=(h.owner_id,h.source_id,h.interaction_id)
  where i.interaction_type='calendar'
 ), sources as (
  select h.*,case when h.source_service='ics_import' then
    (case when single_source and (provider is null or provider='icalendar') and (provider_event_id is null or provider_event_id=external_id)
      and jsonb_typeof(interaction_snapshot)='object' then interaction_snapshot else '{}'::jsonb end)
     || coalesce(source_snapshot,'{}'::jsonb) else '{}'::jsonb end snapshot
  from historical h
 ), evidence as (
  select owner_id,source_id,snapshot#>>'{organizer,email}' address from sources
  union all
  select s.owner_id,s.source_id,a->>'email' from sources s cross join lateral jsonb_array_elements(
   case when jsonb_typeof(snapshot->'attendees')='array' then snapshot->'attendees' else '[]'::jsonb end) a
  union all
  select s.owner_id,s.source_id,p.email_identity from sources s join public.interaction_participants p
    on (p.user_id,p.interaction_id)=(s.owner_id,s.interaction_id)
  left join public.calendar_participant_provenance_v1 proof on proof.participant_id=p.id
  where (case when proof.participant_id is not null then s.source_service='calendar' and proof.source_id=s.source_id
      and proof.fingerprint=md5(jsonb_build_array(p.id,p.contact_id,p.email_identity,p.role)::text)
    else s.single_source and (s.provider is null or s.provider=case s.source_service when 'calendar' then 'google' else 'icalendar' end)
      and (s.provider_event_id is null or s.provider_event_id=s.external_id) end)
   and case s.source_service when 'calendar' then upper(trim(p.role)) in ('FROM','TO')
    when 'ics_import' then case when upper(trim(p.role))='ORGANIZER' then not (snapshot ? 'organizer')
      else upper(trim(p.role)) in ('ATTENDEE','REQ-PARTICIPANT','OPT-PARTICIPANT','NON-PARTICIPANT','CHAIR','TO') and not (snapshot ? 'attendees') end
    else false end
 )
 select distinct owner_id,source_id,lower(trim(address)) email from evidence
 where length(trim(address))<=320 and trim(address) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
revoke all on shared_calendar_v1.historical_participant_emails from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
do $$ declare src text:=pg_get_functiondef('shared_calendar_v1.prepare_history(uuid)'::regprocedure);old_part text:=replace($anchor$select h.*,coalesce(pp.persons,'[]') people,
    md5(jsonb_build_array(h.occurred_at,h.subject,h.ics,h.provider_key,h.recurring,pp.persons)::text) signature
    from shared_calendar_v1.history_input h left join participants pp using(interaction_id) where h.owner_id=u$anchor$,E'\r\n',E'\n');begin
 src:=replace(src,E'\r\n',E'\n');if (length(src)-length(replace(src,old_part,'')))/length(old_part)<>1 then raise exception 'STOP: history snapshot anchor';end if;
 execute replace(src,old_part,replace($body$select h.*,coalesce(pp.persons,'[]') || coalesce(em.extra,'[]') people,
    md5(jsonb_build_array(h.occurred_at,h.subject,h.ics,h.provider_key,h.recurring,case when em.extra is null then pp.persons else coalesce(pp.persons,'[]') || em.extra end)::text) signature
    from shared_calendar_v1.history_input h left join participants pp using(interaction_id)
    left join lateral (
     select jsonb_agg(jsonb_build_object('email',ep.email) order by ep.email) extra
     from shared_calendar_v1.historical_participant_emails ep
     where ep.owner_id=h.owner_id and ep.source_id=h.source_id
      and not exists(select from jsonb_array_elements(coalesce(pp.persons,'[]')) p where p->>'email'=ep.email)
      and not exists(select from jsonb_array_elements(case when jsonb_typeof(h.ics->'attendees')='array' then h.ics->'attendees' else '[]' end) a
        where lower(trim(a->>'email'))=ep.email)
    ) em on true where h.owner_id=u$body$,E'\r\n',E'\n'));
 if (select md5(replace(prosrc,E'\r\n',E'\n')) from pg_proc where oid='shared_calendar_v1.prepare_history(uuid)'::regprocedure)
    is distinct from '20aca941505b2b10e8188c925550f454' then raise exception 'STOP: unexpected patched history body';end if;
end $$;
create or replace view shared_calendar_v1.structured_guests with(security_invoker=true) as
 select distinct ge.owner_id,ge.event_id,ge.guest_key from shared_calendar_v1.guest_evidence ge
 join shared_calendar_v1.observation o using(owner_id,source_id,event_id)
 join shared_calendar_v1.source s on (s.owner_id,s.id)=(ge.owner_id,ge.source_id)
 where o.present and not o.cancelled and ge.guest_key ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 and (s.kind='feed' or exists(select from shared_calendar_v1.historical_participant_emails ep
      where (ep.owner_id,ep.source_id,ep.email)=(ge.owner_id,ge.source_id,ge.guest_key)));
-- No prior shared links to migrate on a fresh target.
select 'PASS' installation;
-- 202612030005

set local lock_timeout='4s';
set local search_path=pg_catalog;
do $gate$
begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
 where singleton and not v2_retired and not manual_engine and not manager_enabled and r.mode='open' and r.test_user_id is null)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and prosecdef
 and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='b9344e215108e1e0d05704083e1bef5e')
 or not exists(select from pg_proc where oid='shared_calendar_v1.prepare_history(uuid)'::regprocedure and md5(replace(prosrc,E'\r\n',E'\n'))='20aca941505b2b10e8188c925550f454')
 or not has_function_privilege('authenticated','public.apply_ics_import_v2(jsonb,jsonb)','EXECUTE')
 or to_regclass('shared_calendar_v1.file_import') is not null then raise exception 'STOP: lifecycle requires intact DEV 004'; end if;
 perform object_id,actor,object_type from public.audit_log limit 0;
end $gate$;
alter table shared_calendar_v1.source add column disconnected_at timestamptz, add column removed_at timestamptz,
 add column retired_fingerprint bytea, add column last_failed timestamptz, add column last_changes integer, add column changed_events uuid[];
create unique index retired_source_identity on shared_calendar_v1.source(owner_id,retired_fingerprint) where retired_fingerprint is not null;
create table shared_calendar_v1.file_import(owner_id uuid references public.profiles(id) on delete cascade,
 id uuid not null, name text not null, imported_at timestamptz not null default clock_timestamp(),
 request_hash bytea not null, result jsonb not null, primary key(owner_id,id));
create table shared_calendar_v1.file_member(owner_id uuid, file_id uuid, external_id uuid not null,
 primary key(owner_id,file_id,external_id),foreign key(owner_id,file_id) references shared_calendar_v1.file_import on delete cascade);
create index file_member_origin on shared_calendar_v1.file_member(owner_id,external_id);
-- Only a proven creation can be claimed exclusively. Updating an older import never adopts its origin.
create table shared_calendar_v1.file_origin(owner_id uuid references public.profiles(id) on delete cascade,external_id uuid,
 original_state bytea not null, retired boolean not null default false, primary key(owner_id,external_id),local_interaction uuid,uid_digest bytea);
create unique index retained_file_uid on shared_calendar_v1.file_origin(owner_id,uid_digest) where retired;
create table shared_calendar_v1.file_participant(owner_id uuid,external_id uuid,participant_id uuid not null,state bytea not null,
 primary key(owner_id,external_id,participant_id), foreign key(owner_id,external_id) references shared_calendar_v1.file_origin on delete cascade);
alter table shared_calendar_v1.file_participant enable row level security;
alter table shared_calendar_v1.file_import enable row level security;
alter table shared_calendar_v1.file_member enable row level security;
alter table shared_calendar_v1.file_origin enable row level security;
revoke all on shared_calendar_v1.file_participant,shared_calendar_v1.file_import,shared_calendar_v1.file_member,shared_calendar_v1.file_origin from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

create function shared_calendar_v1.lifecycle_actor(u uuid) returns void language plpgsql set search_path='' as $$
begin
 if u is null or u is distinct from shared_calendar_v1.require_engine() or not exists(select from shared_calendar_v1.gate g
 join public.r2b_rollout_gate r using(singleton) where singleton and g.manager_enabled and g.v2_retired and r.mode='test_only' and r.test_user_id=u)
 then raise exception 'CAL_DENIED';end if;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));
end $$;

create function shared_calendar_v1.file_signature(u uuid,i uuid) returns bytea language sql stable set search_path='' as $$
 select sha256(convert_to(jsonb_build_array(to_jsonb(h)-'updated_at',(select jsonb_agg(to_jsonb(p) order by p.id)
 from public.interaction_participants p where p.user_id=u and p.interaction_id=i and not exists(select from shared_calendar_v1.managed_participant m where m.owner_id=u and m.participant_id=p.id)))::text,'UTF8'))
 from public.interactions h where h.user_id=u and h.id=i
$$;

create function public.apply_ics_file_v3(p_items jsonb,p_context jsonb,p_file uuid,p_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); res jsonb; saved shared_calendar_v1.file_import; x jsonb; ext uuid; i uuid;
 target public.interactions; fresh public.interactions; item jsonb; idx integer; preserve boolean; written uuid[]; redundant integer;
 digest bytea:=sha256(convert_to(jsonb_build_array(p_items,p_context,p_name)::text,'UTF8'));
begin
 perform shared_calendar_v1.lifecycle_actor(u);
 if p_file is null or p_name is null or length(p_name) not between 5 and 255 or p_name !~* '\.ics$' or p_name ~ '[[:cntrl:]/]' or strpos(p_name,chr(92))>0 then raise exception 'ICS_FILE_INVALID';end if;
 select * into saved from shared_calendar_v1.file_import where owner_id=u and id=p_file;
 if found then if digest<>saved.request_hash then raise exception 'ICS_FILE_STALE';end if;return saved.result;end if;
 res:=public.apply_ics_import_v2(p_items,p_context);
 if jsonb_typeof(res->'items') is distinct from 'array' or jsonb_array_length(res->'items')<>jsonb_array_length(p_items) then raise exception 'ICS_RECEIPT_INVALID';end if;
 insert into shared_calendar_v1.file_import(owner_id,id,name,request_hash,result) values(u,p_file,p_name,digest,res);
 for x,idx in select value,(ordinality-1)::int from jsonb_array_elements(res->'items') with ordinality loop
   i:=(x->>'interactionId')::uuid;
   select id into strict ext from public.external_interaction_sources where user_id=u and interaction_id=i and source_service='ics_import' and provider='icalendar'
    and external_object_type='calendar_event' and metadata#>>'{ics_import,uid}'=(select val#>>'{event,uid}' from jsonb_array_elements(p_items) val where val->>'changeId'=x->>'changeId');
   preserve:=false;written:=null;
   if x->>'outcome'='created' then select array_agg(id) into written from public.interaction_participants where user_id=u and interaction_id=i;end if;
   select val into strict item from jsonb_array_elements(p_items) val where val->>'changeId'=x->>'changeId';
   if x->>'outcome'='created' then
     select h.* into target from shared_calendar_v1.file_origin f join public.interactions h on (h.user_id,h.id)=(f.owner_id,f.local_interaction)
       where f.owner_id=u and f.retired and f.uid_digest=sha256(convert_to(item#>>'{event,uid}','UTF8')) for update of h;
     if target.id is null and nullif(trim(item#>>'{event,organizer,email}'),'') is not null then
     -- A strong shared UID/organizer may already have a projected history ID. Never merge by contact, date or title.
     select h.* into target from shared_calendar_v1.event ev join shared_calendar_v1.projection pr on (pr.owner_id,pr.event_id)=(ev.owner_id,ev.id)
       join public.interactions h on (h.user_id,h.id)=(pr.owner_id,pr.interaction_id)
       where ev.owner_id=u and ev.identity_key=jsonb_build_array('ical',lower(trim(item#>>'{event,organizer,email}')),item#>>'{event,uid}')::text for update of h;
     end if;
     if target.id is not null and target.id<>i then
       if not public.opportunity_interaction_active_v1(to_jsonb(target)) or exists(select from public.external_interaction_sources where user_id=u and interaction_id=target.id)
        then raise exception 'ICS_EXISTING_ORIGIN_REVIEW';end if;
       select * into strict fresh from public.interactions where user_id=u and id=i;
       preserve:=target.provider is distinct from 'shared_calendar' or coalesce(target.metadata,'{}')<>'{}' or exists(select from public.interaction_participants ip
        where ip.user_id=u and ip.interaction_id=target.id and not exists(select from shared_calendar_v1.managed_participant mp where mp.owner_id=u and mp.participant_id=ip.id));
       update public.external_interaction_sources set interaction_id=target.id where user_id=u and id=ext;
       delete from public.interaction_participants fresh_p using public.interaction_participants prior_p
        where fresh_p.user_id=u and fresh_p.interaction_id=i and prior_p.user_id=u and prior_p.interaction_id=target.id
        and (fresh_p.role,fresh_p.email_identity,fresh_p.contact_id) is not distinct from (prior_p.role,prior_p.email_identity,prior_p.contact_id);
       get diagnostics redundant=row_count;
       update public.interaction_participants set interaction_id=target.id where user_id=u and interaction_id=i;
       delete from public.interactions where user_id=u and id=i;
       update public.interactions set provider='icalendar',provider_event_id=fresh.provider_event_id,metadata=coalesce(metadata,'{}')||fresh.metadata
         where user_id=u and id=target.id;
       delete from shared_calendar_v1.file_origin where owner_id=u and retired and local_interaction=target.id and uid_digest=sha256(convert_to(item#>>'{event,uid}','UTF8'));
       i:=target.id;
       res:=jsonb_set(res,array['items',idx::text],x||jsonb_build_object('interactionId',i,'outcome','updated','participantsInserted',greatest(0,(x->>'participantsInserted')::int-redundant)));
       res:=res||jsonb_build_object('createdCount',(res->>'createdCount')::int-1,'updatedCount',(res->>'updatedCount')::int+1,
        'participantsInserted',greatest(0,(res->>'participantsInserted')::int-redundant));
     end if;
   end if;
   insert into shared_calendar_v1.file_member values(u,p_file,ext);
   if x->>'outcome'='created' then insert into shared_calendar_v1.file_origin values(u,ext,case when preserve then decode('00','hex') else shared_calendar_v1.file_signature(u,i) end,false);
     insert into shared_calendar_v1.file_participant select u,ext,ip.id,sha256(convert_to(to_jsonb(ip)::text,'UTF8'))
    from public.interaction_participants ip where ip.user_id=u and ip.interaction_id=i and ip.id=any(written);
   else update shared_calendar_v1.file_origin set retired=false where owner_id=u and external_id=ext;end if;
 end loop;
 update shared_calendar_v1.file_import set result=res where owner_id=u and id=p_file;
 perform shared_calendar_v1.prepare_history(u);perform shared_calendar_v1.ensure_fallback(u);
 return res;
end $$;
revoke all on function public.apply_ics_file_v3(jsonb,jsonb,uuid,text) from public,anon,service_role,supabase_auth_admin,cc_calendar_runtime;
grant execute on function public.apply_ics_file_v3(jsonb,jsonb,uuid,text) to authenticated;

create function shared_calendar_v1.source_content(u uuid,s uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(o.event_id,jsonb_build_array(o.title,o.starts_at,o.ends_at,o.organizer,o.wall_time,o.time_reliable,
 (select jsonb_agg(jsonb_build_array(g.guest_key,g.display_name) order by g.guest_key) from shared_calendar_v1.guest_evidence g
 where (g.owner_id,g.source_id,g.event_id)=(u,s,o.event_id) and g.guest_key<>''))), '{}')
 from shared_calendar_v1.observation o where o.owner_id=u and o.source_id=s and o.present and not o.recurring and not o.cancelled
$$;

create function shared_calendar_v1.remove_origin(u uuid,s uuid) returns void language plpgsql set search_path='' as $$
declare e uuid; ext uuid; was_file boolean; h public.interactions; pr shared_calendar_v1.projection; proven boolean; keep boolean;
begin
 select kind='ics' into strict was_file from shared_calendar_v1.source where owner_id=u and id=s for update;
 for e in select event_id from shared_calendar_v1.observation where owner_id=u and source_id=s order by event_id loop
   select * into pr from shared_calendar_v1.projection where owner_id=u and event_id=e for update;
   select * into h from public.interactions where user_id=u and id=pr.interaction_id for update;
   ext:=null; proven:=false;
   if was_file then
     select external_id into strict ext from shared_calendar_v1.history_origin where owner_id=u and source_id=s and event_id=e;
     if not exists(select from public.external_interaction_sources where user_id=u and id=ext and interaction_id=h.id) then
       raise exception 'CAL_HISTORY_IDENTITY_REVIEW';end if;
     select original_state=shared_calendar_v1.file_signature(u,h.id) into strict proven from shared_calendar_v1.file_origin where owner_id=u and external_id=ext;
   end if;
   keep:=h.id is not null and (nullif(trim(h.user_notes_raw),'') is not null
    or exists(select from public.opportunity_interactions where user_id=u and interaction_id=h.id)
    or exists(select from public.audit_log where user_id=u and actor='user' and object_type='interaction' and object_id=h.id)
    or exists(select from public.external_interaction_sources where user_id=u and interaction_id=h.id and id is distinct from ext)
    or case when was_file then not proven else h.provider is distinct from 'shared_calendar' or h.subject is distinct from pr.last_title or h.occurred_at is distinct from pr.last_start
      or h.interaction_type<>'calendar' or coalesce(h.metadata,'{}')<>'{}' or coalesce(h.direction,'unknown')<>'unknown'
      or exists(select from public.interaction_participants p where p.user_id=u and p.interaction_id=h.id and not exists(select from shared_calendar_v1.managed_participant m
       where m.owner_id=u and m.event_id=e and m.participant_id=p.id and m.contact_id=p.contact_id and p.role='attendee' and p.email_identity is null)) end);
   if h.id is not null then keep:=coalesce(keep,true);end if;
   delete from shared_calendar_v1.observation where owner_id=u and source_id=s and event_id=e;
   if was_file then
     if keep then
       update shared_calendar_v1.file_origin f set retired=true,local_interaction=h.id,uid_digest=sha256(convert_to(x.metadata#>>'{ics_import,uid}','UTF8'))
        from public.external_interaction_sources x where f.owner_id=u and f.external_id=ext and x.user_id=u and x.id=ext and nullif(x.metadata#>>'{ics_import,uid}','') is not null;
       if not found then raise exception 'CAL_FILE_IDENTITY_REVIEW';end if;
       delete from public.external_interaction_sources where user_id=u and id=ext;
       if h.provider='icalendar' and not exists(select from public.external_interaction_sources where user_id=u and interaction_id=h.id) then
         update public.interactions set provider=case when exists(select from shared_calendar_v1.observation where owner_id=u and event_id=e and present and not cancelled) then 'shared_calendar' else 'app' end,
          provider_event_id=null,metadata=coalesce(metadata,'{}')-array['source','external_provider','external_source_service','ics_import'] where id=h.id and user_id=u;
       end if;
     else
       delete from public.interaction_participants ip using shared_calendar_v1.file_participant proof
        where ip.user_id=u and ip.interaction_id=h.id and proof.owner_id=u and proof.external_id=ext and proof.participant_id=ip.id
         and proof.state=sha256(convert_to(to_jsonb(ip)::text,'UTF8'));
       delete from public.external_interaction_sources where user_id=u and id=ext;
       delete from shared_calendar_v1.file_origin where owner_id=u and external_id=ext;end if;
   end if;
   if exists(select from shared_calendar_v1.observation where owner_id=u and event_id=e and present and not cancelled) then
     if was_file and not keep and h.provider='icalendar' and not exists(select from public.external_interaction_sources where user_id=u and interaction_id=h.id) then
       update public.interactions set provider='shared_calendar',provider_event_id=null,metadata=coalesce(metadata,'{}')-array['source','external_provider','external_source_service','ics_import']
       where user_id=u and id=h.id;
       update shared_calendar_v1.projection set last_title=h.subject,last_start=h.occurred_at where owner_id=u and event_id=e;
     end if;
     perform shared_calendar_v1.refresh_projection(u,e);
   elsif h.id is not null then
     -- Release ownership before touching history. No delete cascades, email changes, or permanent dismissal.
     delete from shared_calendar_v1.managed_participant where owner_id=u and event_id=e;
     if keep then
       update shared_calendar_v1.projection set last_title=null,last_start=null where owner_id=u and event_id=e;
       if not was_file and not exists(select from public.external_interaction_sources where user_id=u and interaction_id=h.id and id is distinct from ext) then
         update public.interactions set provider='app' where user_id=u and id=h.id;
       end if;
     else
       delete from shared_calendar_v1.projection where owner_id=u and event_id=e;
       update public.interactions set provider='app',provider_event_id=null,metadata=coalesce(metadata,'{}')||'{"is_deleted":true,"deleted":true}'::jsonb where user_id=u and id=h.id;
     end if;
   end if;
 end loop;
end $$;
create function shared_calendar_v1.removal_scope(u uuid,s uuid,is_file boolean) returns jsonb language sql stable set search_path='' as $$
 with members as (
  select m.external_id source_id,exists(select from shared_calendar_v1.file_origin f where f.owner_id=u and f.external_id=m.external_id)
   and not exists(select from shared_calendar_v1.file_member other where other.owner_id=u and other.external_id=m.external_id and other.file_id<>s) removable
  from shared_calendar_v1.file_member m where is_file and m.owner_id=u and m.file_id=s
  union all select s,true where not is_file
 ), events as (
  select distinct o.event_id from shared_calendar_v1.observation o join members m using(source_id)
  where o.owner_id=u and o.present and not o.cancelled and not o.recurring
 ), classified as (
  select e.event_id, exists(select from shared_calendar_v1.observation o where o.owner_id=u and o.event_id=e.event_id and o.present and not o.cancelled
    and not exists(select from members m where m.removable and m.source_id=o.source_id)) supported from events e
 )
 select jsonb_build_object('exclusive',count(*) filter(where not supported),'shared',count(*) filter(where supported),
 'token',md5(coalesce(jsonb_agg(jsonb_build_array(event_id,supported) order by event_id)::text,'[]'))) from classified
$$;
create function shared_calendar_v1.is_synced(u uuid,i uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from shared_calendar_v1.projection pr join shared_calendar_v1.observation o using(owner_id,event_id)
 where pr.owner_id=u and pr.interaction_id=i) or exists(select from public.external_interaction_sources x where x.user_id=u and x.interaction_id=i
 and x.external_object_type='calendar_event' and (x.provider,x.source_service) in (('google','calendar'),('icalendar','ics_import'))
 and not exists(select from shared_calendar_v1.file_origin f where f.owner_id=u and f.external_id=x.id and f.retired))
$$;
-- Filter historical participants in the profile query before pagination. Keep their row/ID for restoration.
create function public.calendar_history_participant_visible_v1(p public.interaction_participants) returns boolean
language sql stable security definer set search_path='' as $$
 select p.user_id=auth.uid() and coalesce(public.current_user_has_app_access(),false) and not exists(
 select from public.interaction_participants ip join shared_calendar_v1.history_origin ho
 on (ho.owner_id,ho.interaction_id)=(ip.user_id,ip.interaction_id)
 join shared_calendar_v1.manager_matches l on (l.owner_id,l.event_id)=(ho.owner_id,ho.event_id)
 where ip.id=p.id and ip.user_id=auth.uid() and ip.contact_id=p.contact_id and l.omitted
 and exists(select from jsonb_array_elements(l.links) a where a->>'id'=ip.contact_id::text)
 and exists(select from shared_calendar_v1.guest_evidence ge where (ge.owner_id,ge.event_id,ge.source_id,ge.guest_key)=(ho.owner_id,ho.event_id,ho.source_id,l.guest_key)
 and ge.historical_contact=ip.contact_id and (ge.guest_key=lower(trim(ip.email_identity)) or (ip.email_identity is null and ge.guest_key='contact:'||ip.contact_id::text)))
 and (exists(select from shared_calendar_v1.file_participant p0 where p0.owner_id=ip.user_id and p0.external_id=ho.external_id and p0.participant_id=ip.id
       and p0.state=sha256(convert_to(to_jsonb(ip)::text,'UTF8')))
  or exists(select from public.calendar_participant_provenance_v1 proof where proof.participant_id=ip.id and proof.source_id=ho.external_id
       and proof.fingerprint=md5(jsonb_build_array(ip.id,ip.contact_id,ip.email_identity,ip.role)::text))
  or exists(select from shared_calendar_v1.historical_participant_emails ep join public.external_interaction_sources x
       on (x.user_id,x.id)=(ep.owner_id,ep.source_id) where ep.owner_id=ip.user_id and ep.source_id=ho.external_id and ep.email=l.guest_key
       and ip.created_at<=x.updated_at and upper(trim(ip.role)) in ('FROM','TO','ORGANIZER','ATTENDEE','REQ-PARTICIPANT','OPT-PARTICIPANT','NON-PARTICIPANT','CHAIR')))
 and not exists(select from public.opportunity_interactions oi join public.opportunity_contacts oc using(user_id,opportunity_id)
 where oi.user_id=ip.user_id and oi.interaction_id=ip.interaction_id and oc.contact_id=ip.contact_id)
 and not exists(select from public.external_interaction_sources x where x.user_id=ip.user_id and x.interaction_id=ip.interaction_id
 and not exists(select from shared_calendar_v1.history_origin other where other.owner_id=x.user_id and other.external_id=x.id and other.event_id=ho.event_id))
 and not exists(select from shared_calendar_v1.manager_matches other cross join lateral jsonb_array_elements(other.links) a
 where other.owner_id=ip.user_id and other.event_id=ho.event_id and not other.omitted and a->>'id'=ip.contact_id::text))
$$;
revoke all on function public.calendar_history_participant_visible_v1(public.interaction_participants) from public,anon,service_role,supabase_auth_admin,cc_calendar_runtime;
grant execute on function public.calendar_history_participant_visible_v1(public.interaction_participants) to authenticated;
create function shared_calendar_v1.guard_dismiss() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (tg_op='DELETE' or not public.opportunity_interaction_active_v1(to_jsonb(new)) or new.metadata->'prevent_reimport'='true')
 and exists(select from public.r2b_rollout_gate r join shared_calendar_v1.gate g using(singleton)
 where r.singleton and r.mode='test_only' and r.test_user_id=old.user_id and g.manager_enabled)
 and shared_calendar_v1.is_synced(old.user_id,old.id) then raise exception 'CAL_OMIT_FROM_MANAGER';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger protect_synced_dismiss before update or delete on public.interactions for each row execute function shared_calendar_v1.guard_dismiss();

alter function shared_calendar_v1.manual_request(uuid,text,jsonb) rename to manager_request_05;
revoke execute on function shared_calendar_v1.manager_request_05(uuid,text,jsonb) from cc_calendar_runtime;
create function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=p_owner; s uuid:=(p->>'source')::uuid; src shared_calendar_v1.source; act text:=p->>'action'; r jsonb; prev jsonb;
 count_changes integer; k bytea; i uuid; f record; legacy bigint; fp bytea; keys uuid[]; row_match shared_calendar_v1.manager_matches;
begin
 if session_user<>'cc_calendar_runtime' or u is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_DENIED';end if;
 if p_op not in ('source_list','source_edit','source_hint','removal_scope','profile_lines','claim_due','claim_active','read_error','apply','connect') then
   return shared_calendar_v1.manager_request_05(u,p_op,p);end if;
 perform set_config('request.jwt.claim.sub',u::text,true);perform shared_calendar_v1.lifecycle_actor(u);
 case p_op
 when 'source_list' then
   return jsonb_build_object('calendars',coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'name',z.inherited_name,'provider',z.provider,
     'paused',z.paused,'disconnected',z.disconnected_at is not null,'generation',z.generation,'revision',z.revision,'lastSuccess',z.last_success,
     'failed',z.last_failed is not null,'changes',z.last_changes,'changedEvents',z.changed_events,'count',(select count(*) from shared_calendar_v1.observation o
     where o.owner_id=u and o.source_id=z.id and o.present and not o.recurring and not o.cancelled)) order by z.inherited_name,z.id)
     from shared_calendar_v1.source z where z.owner_id=u and z.kind='feed' and z.removed_at is null),'[]'),
    'files',coalesce((select jsonb_agg(jsonb_build_object('id',fi.id,'name',fi.name,'date',fi.imported_at,'count',(select count(*) from shared_calendar_v1.file_member m
      where m.owner_id=u and m.file_id=fi.id)) order by fi.imported_at desc) from shared_calendar_v1.file_import fi where fi.owner_id=u),'[]'),
    'unattributed',exists(select from shared_calendar_v1.history_input h where h.owner_id=u and h.source_service='ics_import' and not exists(
      select from shared_calendar_v1.file_member m where m.owner_id=u and m.external_id=h.external_id)));
 when 'profile_lines' then
   i:=(p->>'interaction')::uuid;
   perform shared_calendar_v1.prepare_history(u);perform shared_calendar_v1.ensure_fallback(u);
   return jsonb_build_object('synced',shared_calendar_v1.is_synced(u,i),'lines',coalesce((select jsonb_agg(jsonb_build_object('event',l.event_id,'guest',l.guest_key,
      'label',coalesce(l.guest_name,nullif(l.guest_key,''),'Sin invitado identificado'),'revision',l.revision,'evidence',l.link_version,'contacts',jsonb_array_length(l.links)) order by l.import_order)
    from shared_calendar_v1.manager_matches l where l.owner_id=u and not l.omitted and not l.series
    and exists(select from jsonb_array_elements(l.links) a where a->>'id'=p->>'contact') and exists(select from shared_calendar_v1.projection pr
     where pr.owner_id=u and pr.event_id=l.event_id and pr.interaction_id=i)),'[]'));
 when 'source_hint','connect' then
   fp:=decode(p->>'fingerprint','hex');if octet_length(fp) is distinct from 32 then raise exception 'CAL_INVALID';end if;
   select * into src from shared_calendar_v1.source where owner_id=u and retired_fingerprint=fp for update;
   if p_op='source_hint' then return jsonb_build_object('source',src.id);end if;
   if src.id is null then return shared_calendar_v1.manager_request_05(u,p_op,p);end if;
   if s is distinct from src.id or src.provider is distinct from p->>'provider' then raise exception 'CAL_STALE';end if;
   insert into shared_calendar_v1.secret values(u,s,(p->>'version')::integer,decode(p->>'ciphertext','base64'),fp);
   update shared_calendar_v1.source set generation=generation+1,paused=false,disconnected_at=null,removed_at=null,retired_fingerprint=null,last_failed=null
     where owner_id=u and id=s;
   return jsonb_build_object('id',s);
 when 'claim_due','claim_active' then
   select * into strict src from shared_calendar_v1.source where owner_id=u and id=s and kind='feed' for update;
   if src.paused or src.disconnected_at is not null or src.lease_until>clock_timestamp() or (p_op='claim_due' and src.last_success>clock_timestamp()-interval '1 hour')
   then return '{"skipped":true}';end if;
   return shared_calendar_v1.manager_request_05(u,'claim',p);
 when 'read_error' then
   update shared_calendar_v1.source set active_run=null,lease_until=null,last_failed=clock_timestamp() where owner_id=u and id=s and active_run=(p->>'run')::uuid and generation=(p->>'generation')::bigint;
   return '{}';
 when 'apply' then
   select * into strict src from shared_calendar_v1.source where owner_id=u and id=s for update;
   if src.generation is distinct from (p->>'generation')::bigint or src.paused or src.disconnected_at is not null then raise exception 'CAL_STALE';end if;
   prev:=shared_calendar_v1.source_content(u,s);
   r:=shared_calendar_v1.manager_request_05(u,p_op,p);
   if src.revision<(r->>'revision')::bigint then
    select count(*),coalesce(array_agg(kv.key::uuid),array[]::uuid[]) into count_changes,keys from jsonb_each(shared_calendar_v1.source_content(u,s)) kv where kv.value is distinct from prev->kv.key;
    update shared_calendar_v1.source set last_changes=count_changes,changed_events=keys,last_failed=null where owner_id=u and id=s;
   else count_changes:=src.last_changes;keys:=src.changed_events;end if;
   return r||jsonb_build_object('changes',count_changes,'changedEvents',keys);
 when 'removal_scope' then
   if not (exists(select from shared_calendar_v1.file_import where owner_id=u and id=s) or exists(select from shared_calendar_v1.source where owner_id=u and id=s and kind='feed' and removed_at is null)) then raise exception 'CAL_STALE';end if;
   return shared_calendar_v1.removal_scope(u,s,exists(select from shared_calendar_v1.file_import where owner_id=u and id=s));
 when 'source_edit' then
   if act in ('remove','remove_file') and p->>'token' is distinct from (shared_calendar_v1.removal_scope(u,s,act='remove_file')->>'token') then raise exception 'CAL_STALE_SCOPE';end if;
   if act='remove_file' then
     perform 1 from shared_calendar_v1.file_import where owner_id=u and id=s for update;
     if not found then raise exception 'CAL_STALE';end if;
     select array_agg(external_id) into keys from shared_calendar_v1.file_member where owner_id=u and file_id=s;
     delete from shared_calendar_v1.file_import where owner_id=u and id=s;
     for f in select external_id from shared_calendar_v1.file_origin x where owner_id=u and external_id=any(keys) and not exists(
       select from shared_calendar_v1.file_member m where m.owner_id=u and m.external_id=x.external_id) loop
       perform shared_calendar_v1.remove_origin(u,f.external_id);
     end loop;
     return '{}';
   end if;
   select * into strict src from shared_calendar_v1.source where owner_id=u and id=s and kind='feed' and removed_at is null for update;
   if src.generation is distinct from (p->>'generation')::bigint or src.revision is distinct from (p->>'revision')::bigint then raise exception 'CAL_STALE';end if;
   if src.disconnected_at is not null and act<>'remove' then raise exception 'CAL_DISCONNECTED';end if;
   if act='replace' then
     if p->>'provider' is distinct from src.provider then raise exception 'CAL_PROVIDER';end if;
     fp:=decode(p->>'fingerprint','hex');
     if exists(select from shared_calendar_v1.source where owner_id=u and id<>s and retired_fingerprint=fp) then raise exception 'CAL_IDENTITY_CONFLICT';end if;
     update shared_calendar_v1.secret set ciphertext=decode(p->>'ciphertext','base64'),key_version=(p->>'version')::int,fingerprint=fp where owner_id=u and source_id=s;
     if not found then raise exception 'CAL_STALE';end if;
   elsif act in ('unlink','remove') then
     delete from shared_calendar_v1.secret where owner_id=u and source_id=s returning fingerprint into k;
     if act='remove' then perform shared_calendar_v1.remove_origin(u,s);end if;
   elsif act not in ('pause','resume') or act is null then raise exception 'CAL_INVALID';end if;
   update shared_calendar_v1.source set generation=generation+1,active_run=null,lease_until=null,
     paused=case when act='replace' then paused else act<>'resume' end,retired_fingerprint=coalesce(k,retired_fingerprint),
     disconnected_at=case when act in ('unlink','remove') then clock_timestamp() else disconnected_at end,
     removed_at=case when act='remove' then clock_timestamp() end,
     last_success=case when act not in ('remove','replace') then last_success end,
     changed_events=case when act not in ('remove','replace') then changed_events end,last_changes=case when act not in ('remove','replace') then last_changes end,last_failed=null where owner_id=u and id=s;
   return '{}';
 end case;
end $$;
revoke all on function shared_calendar_v1.removal_scope(uuid,uuid,boolean),shared_calendar_v1.lifecycle_actor(uuid),shared_calendar_v1.file_signature(uuid,uuid),shared_calendar_v1.remove_origin(uuid,uuid),
 shared_calendar_v1.source_content(uuid,uuid),shared_calendar_v1.guard_dismiss(),shared_calendar_v1.is_synced(uuid,uuid),
 shared_calendar_v1.manual_request(uuid,text,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;
grant execute on function shared_calendar_v1.manual_request(uuid,text,jsonb) to cc_calendar_runtime;
-- 202612040001

set local lock_timeout = '3s';
set local statement_timeout = '30s';
-- Prevent a new admission between checking legacy state and building the index.
lock table shared_calendar_v1.source in share mode;
do $gate$
declare affected bigint;
begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
   where singleton and not v2_retired and not manual_engine and not manager_enabled and r.mode='open' and r.test_user_id is null)
   or to_regprocedure('shared_calendar_v1.removal_scope(uuid,uuid,boolean)') is null
   or to_regclass('shared_calendar_v1.one_connected_feed_per_owner') is not null then
   raise exception 'STOP: expected DEV lifecycle 005 before slot installation';
 end if;
 select count(*) into affected from (select owner_id from shared_calendar_v1.source
   where kind = 'feed' and disconnected_at is null and removed_at is null group by owner_id having count(*) > 1) conflicts;
 if affected > 0 then raise exception 'STOP: % user(s) with multiple connected calendars; no automatic changes', affected; end if;
end $gate$;
create unique index one_connected_feed_per_owner on shared_calendar_v1.source (owner_id)
where kind = 'feed' and disconnected_at is null and removed_at is null;
-- Installed only on a clean target, while every shared-calendar writer is OFF.
create table shared_calendar_v1.rollout_owner(
 owner_id uuid primary key references public.profiles(id) on delete cascade,
 enrolled_at timestamptz not null default transaction_timestamp());
alter table shared_calendar_v1.rollout_owner enable row level security;
revoke all on shared_calendar_v1.rollout_owner from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

create function shared_calendar_v1.enrolled(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from shared_calendar_v1.rollout_owner a,public.r2b_rollout_gate r
 where a.owner_id=u and r.singleton and r.mode='open')
$$;
revoke all on function shared_calendar_v1.enrolled(uuid) from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

-- Preserve historical function hashes during composition. Rebind only these audited predicates
-- after the last corrective and before the single installation COMMIT.
do $cohort$
declare t record; src text; hits integer;
begin
 for t in select * from (values
 ('shared_calendar_v1.require_engine()', 'if auth.uid() is null or', 'if not shared_calendar_v1.enrolled(auth.uid()) or auth.uid() is null or',1),
 ('shared_calendar_v1.manager_request_05(uuid,text,jsonb)', 'singleton and mode=''test_only'' and test_user_id=p_owner','singleton and shared_calendar_v1.enrolled(p_owner)',2),
 ('shared_calendar_v1.lifecycle_actor(uuid)','r.mode=''test_only'' and r.test_user_id=u','shared_calendar_v1.enrolled(u)',1),
 ('shared_calendar_v1.queue_match()','r.mode=''test_only'' and r.test_user_id=u','shared_calendar_v1.enrolled(u)',1),
 ('shared_calendar_v1.guard_dismiss()','r.mode=''test_only'' and r.test_user_id=old.user_id','shared_calendar_v1.enrolled(old.user_id)',1),
 ('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)','r.mode=''test_only'' and r.test_user_id=v_user','shared_calendar_v1.enrolled(v_user)',1)
 ) v(sig,old,new,n) loop
  src:=pg_get_functiondef(t.sig::regprocedure);
  hits:=(length(src)-length(replace(src,t.old,'')))/length(t.old);
  if hits<>t.n then raise exception 'STOP: cohort boundary drift: %',t.sig;end if;
  execute replace(src,t.old,t.new);
 end loop;
end $cohort$;

alter function shared_calendar_v1.manual_request(uuid,text,jsonb) rename to lifecycle_request;
revoke execute on function shared_calendar_v1.lifecycle_request(uuid,text,jsonb) from cc_calendar_runtime;
create function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare admitted boolean;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_DENIED'; end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 select coalesce(shared_calendar_v1.enrolled(p_owner) and g.manual_engine and g.manager_enabled and g.v2_retired
   and public.current_user_has_app_access() and public.current_user_has_capability('interactions.sync_calendar'),false)
   into strict admitted from shared_calendar_v1.gate g where g.singleton for share;
 if p_op='audience_status' and p='{}'::jsonb then return jsonb_build_object('available',admitted); end if;
 if not admitted then raise exception 'CAL_DENIED'; end if;
 return shared_calendar_v1.lifecycle_request(p_owner,p_op,p);
end $$;
revoke all on function shared_calendar_v1.manual_request(uuid,text,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;
grant execute on function shared_calendar_v1.manual_request(uuid,text,jsonb) to cc_calendar_runtime;
do $off$
declare n oid:='shared_calendar_v1'::regnamespace; rt oid:='cc_calendar_runtime'::regrole; a text;
begin
 if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired and not manager_enabled and not manual_engine)
 or exists(select from shared_calendar_v1.rollout_owner) or exists(select from shared_calendar_v1.source)
 or not exists(select from pg_roles where oid=rt and not (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolinherit))
 or exists(select from pg_auth_members where member=rt or (roleid=rt and member<>'postgres'::regrole))
 or not has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
 or not has_function_privilege('service_role','public.finalize_google_connected_account_verified(uuid,text,text[])','EXECUTE')
 or to_regclass('shared_calendar_v1.one_connected_feed_per_owner') is null
 or exists(select from pg_class where relnamespace=n and relkind='r' and not relrowsecurity)
 or exists(select from pg_proc where pronamespace=n and prosrc like '%test_only%')
 or not has_function_privilege(rt,'shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 or exists(select from pg_proc where pronamespace=n and oid<>'shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and has_function_privilege(rt,oid,'EXECUTE'))
 or exists(select from pg_class where relnamespace=n and relkind in ('r','v') and has_any_column_privilege(rt,oid,'SELECT,INSERT,UPDATE,REFERENCES'))
 then raise exception 'STOP: dark install or ownership/ACL drift';end if;
 foreach a in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
  if has_schema_privilege(a,n,'USAGE') then raise exception 'STOP: private schema exposed';end if;
 end loop;
end $off$;
commit;
select 'PASS: installed OFF; V2 live; NOLOGIN';
