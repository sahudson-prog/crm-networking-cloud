-- CAL-SHARED-03. Dark installation. No public RPC, legacy write-path or interaction changes.
begin;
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
commit;
select 'PASS: foundation installed OFF';
