-- CAL-SHARED-05 corrective: use the same historical attendee evidence as the importer.
begin;
set local lock_timeout='4s';
set local search_path=pg_catalog;
do $$ begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and manual_engine and v2_retired)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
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
do $$ declare u uuid;e uuid;begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only';
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));perform set_config('request.jwt.claim.sub',u::text,true);
 perform shared_calendar_v1.require_engine();perform shared_calendar_v1.prepare_history(u);
 for e in select distinct event_id from shared_calendar_v1.manager_matches where owner_id=u and not series
 loop perform shared_calendar_v1.refresh_projection(u,e);end loop;
end $$;
commit;
