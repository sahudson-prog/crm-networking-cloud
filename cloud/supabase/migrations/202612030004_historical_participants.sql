-- DEV historical sources only. Existing manager/authorization, decisions and projection writer stay in place.
begin;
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
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and manual_engine and v2_retired)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 then raise exception 'STOP: expected DEV tester gates';end if;
 if helper or md5(body) is distinct from 'b130e87047577bbeb3a6e758312ad8c4' or attrs is not true or n is distinct from 1
 or view_sig is distinct from '6296c84a26ae00b9b2e9914cdbaeab34' or rpc_ok is not true then
  raise exception 'STOP: not an intact 003 baseline; do not retry' using detail=jsonb_build_object(
   'helper_004_exists',helper,'prepare_history_body_hash',md5(body),'prepare_history_security_ok',attrs,
   'normalized_anchor_occurrences',n,'structured_guests_hash',view_sig,'rpc_003_ok',rpc_ok)::text;
 end if;
 perform p.participant_id,p.source_id,p.fingerprint from public.calendar_participant_provenance_v1 p limit 0;
end $$;
do $$ declare u uuid;begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only' for share;
 perform pg_advisory_xact_lock(hashtextextended('shared-manager:'||u::text,0));perform set_config('request.jwt.claim.sub',u::text,true);
 perform shared_calendar_v1.require_engine();
end $$;
create temporary table prior_historical_links on commit drop as
 select m.event_id,m.guest_key,m.links,m.omitted from shared_calendar_v1.manager_matches m
 where m.owner_id=auth.uid() and exists(select from shared_calendar_v1.history_origin h where (h.owner_id,h.event_id)=(m.owner_id,m.event_id));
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
do $$ declare u uuid:=auth.uid();e uuid;begin
 perform shared_calendar_v1.prepare_history(u);
 perform shared_calendar_v1.ensure_fallback(u);
 -- Never silently turn a decision about an unidentified person into a decision about a newly discovered organizer.
 if exists(select from pg_temp.prior_historical_links p join shared_calendar_v1.decision d on
  (d.owner_id,d.event_id,d.guest_key)=(u,p.event_id,'') where p.guest_key='' and (d.omitted or d.contact_id is not null)
  and not exists(select from pg_temp.prior_historical_links prev where prev.event_id=p.event_id and prev.guest_key<>'')
  and exists(select from shared_calendar_v1.manager_matches cur where cur.owner_id=u and cur.event_id=p.event_id and cur.guest_key<>''))
 then raise exception 'STOP: historical decision requires review; no changes committed';end if;
 for e in with current_lines as (
   select m.event_id,m.guest_key,m.links,m.omitted from shared_calendar_v1.manager_matches m where m.owner_id=u
   and exists(select from shared_calendar_v1.history_origin h where (h.owner_id,h.event_id)=(u,m.event_id))
 ) select distinct coalesce(p.event_id,c.event_id) from pg_temp.prior_historical_links p full join current_lines c using(event_id,guest_key)
 where (p.links,p.omitted) is distinct from (c.links,c.omitted) order by 1
 loop perform shared_calendar_v1.refresh_projection(u,e);end loop;
end $$;
select 'PASS' installation;
commit;
