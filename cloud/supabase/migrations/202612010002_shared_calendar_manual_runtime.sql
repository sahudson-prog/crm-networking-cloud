-- CAL-SHARED-03: dormant runtime boundary. Install as postgres, separately authorized.
begin;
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
commit;
select 'PASS: manual boundary installed OFF, V2 live';
