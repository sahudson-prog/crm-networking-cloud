-- CAL-SHARED-05: DEV tester only. Atomic installation and reconciliation of previously stored evidence.
begin;
set local lock_timeout='4s';
set local search_path=pg_catalog;
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine and manager_enabled)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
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
do $$ declare u uuid;e uuid;begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only';
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));perform set_config('request.jwt.claim.sub',u::text,true);
 perform shared_calendar_v1.require_engine();perform shared_calendar_v1.prepare_history(u);perform shared_calendar_v1.ensure_fallback(u);
 for e in select distinct event_id from shared_calendar_v1.manager_matches where owner_id=u and not omitted and not series and links<>'[]' loop
 perform shared_calendar_v1.refresh_projection(u,e);end loop;
end $$;
commit;
