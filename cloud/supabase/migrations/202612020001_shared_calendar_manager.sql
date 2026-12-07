begin;
set local lock_timeout='4s';
set local search_path=pg_catalog;
-- Read only. Reused in the installation transaction; the installation does not change either active gate.
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 or to_regprocedure('shared_calendar_v1.core_request(uuid,text,jsonb)') is not null
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
   and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""']
   and md5(replace(prosrc,E'\r\n',E'\n'))='46ffcba8fce6d3393db6e4557960a2b5')
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 or not exists(select from pg_roles where rolname='cc_calendar_runtime' and rolcanlogin)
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
commit;
