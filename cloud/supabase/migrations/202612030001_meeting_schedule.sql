begin;
set local lock_timeout='4s';
set local search_path=pg_catalog;
do $$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine and manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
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
do $$ declare u uuid; e uuid; begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only';
 perform shared_calendar_v1.prepare_history(u);
 perform shared_calendar_v1.ensure_fallback(u);
 for e in select distinct d.event_id from shared_calendar_v1.decision d join shared_calendar_v1.managed_participant mp using(owner_id,event_id) where d.owner_id=u and
 (exists(select from shared_calendar_v1.owner_mail m where (m.owner_id,m.email)=(u,d.guest_key)) or
 exists(select from shared_calendar_v1.own_contacts c where (c.owner_id,c.contact_id)=(u,d.contact_id))) loop
 perform shared_calendar_v1.refresh_projection(u,e);
 end loop;
end $$;
commit;
