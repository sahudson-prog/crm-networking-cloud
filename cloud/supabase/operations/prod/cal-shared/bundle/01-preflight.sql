-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin read only;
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
-- Aggregate distinct owners, not accounts. V2 evidence is not an access grant.
set local statement_timeout='30s';
with eligible as materialized (
  select u.id from auth.users u where u.email_confirmed_at is not null and
    public.user_has_capability_for_user(u.id,'interactions.sync_calendar')
    and exists(select from public.app_access_status_for_user(u.id) a where a.allowed)
), legacy as (
  select user_id from public.calendar_sync_state_v2
  union select user_id from public.connected_accounts
    where provider='google' and status='active' and revoked_at is null
      and scopes && array['https://www.googleapis.com/auth/calendar.readonly',
                          'https://www.googleapis.com/auth/calendar.events.owned.readonly']
), admitted as (select null::uuid as owner_id where false)
select count(e.id) as eligible, count(v.user_id) as v2_observed,
 count(*) filter(where e.id is not null and v.user_id is not null) as eligible_v2,
 count(*) filter(where e.id is null and v.user_id is not null) as v2_not_eligible,
 count(*) filter(where e.id is not null and a.owner_id is null) as eligible_remaining,
 count(*) filter(where e.id is not null and v.user_id is not null and a.owner_id is null) as eligible_v2_remaining
from eligible e full join legacy v on v.user_id=e.id left join admitted a on a.owner_id=e.id;
rollback;
select 'PASS: clean PROD baseline';
