-- CAL-SHARED-06. No provider read, backfill or activation during installation.
begin;
set local lock_timeout='4s';
set local search_path=pg_catalog;
do $gate$
begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate g join public.r2b_rollout_gate r using(singleton)
 where singleton and g.manual_engine and g.manager_enabled and g.v2_retired and r.mode='test_only' and r.test_user_id is not null)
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
commit;
