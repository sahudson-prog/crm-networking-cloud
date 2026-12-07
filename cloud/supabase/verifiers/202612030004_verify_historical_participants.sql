-- DEV only. No owner data is returned; no manager RPC or writer is called.
begin read only;
do $$ declare u uuid;r text;begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null;
 if not exists(select from pg_proc where oid=to_regprocedure('shared_calendar_v1.prepare_history(uuid)')
 and not prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""']
 and md5(replace(prosrc,E'\r\n',E'\n'))='20aca941505b2b10e8188c925550f454') then raise exception 'STOP: unexpected installed history body';end if;
 if not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine and manager_enabled)
 or not exists(select from pg_class where oid='shared_calendar_v1.historical_participant_emails'::regclass and relowner='postgres'::regrole
 and reloptions @> array['security_invoker=true'])
 then raise exception 'STOP: historical evidence contract';end if;
 foreach r in array array['anon','authenticated','service_role','supabase_auth_admin','cc_calendar_runtime'] loop
 if has_any_column_privilege(r,'shared_calendar_v1.historical_participant_emails','select,insert,update,references') then raise exception 'STOP: private evidence';end if;
 end loop;
 if exists(select from shared_calendar_v1.manager_matches m cross join lateral jsonb_array_elements(m.links) l
 where m.owner_id=u and (l->>'backed')::boolean is distinct from (not m.series
 and exists(select from shared_calendar_v1.structured_guests g where (g.owner_id,g.event_id,g.guest_key)=(u,m.event_id,m.guest_key))
 and exists(select from public.contact_emails ce where ce.user_id=u and ce.contact_id=(l->>'id')::uuid and lower(trim(ce.normalized_email))=m.guest_key)))
 or exists(select from shared_calendar_v1.structured_guests g join shared_calendar_v1.manager_matches m using(owner_id,event_id,guest_key)
 join public.contact_emails ce on ce.user_id=u and lower(trim(ce.normalized_email))=m.guest_key
 join public.contacts c on (c.user_id,c.id)=(u,ce.contact_id)
 where m.owner_id=u and not m.series and c.is_active and not exists(select from shared_calendar_v1.own_contacts oc where (oc.owner_id,oc.contact_id)=(u,c.id))
 and not m.links @> jsonb_build_array(jsonb_build_object('id',c.id,'backed',true)))
 then raise exception 'STOP: inconsistent email protection';end if;
end $$;
-- Report the previously diagnosed DEV slot separately from the installation check.
-- No titles, emails, identifiers or names are returned; an ambiguous slot proves nothing.
with marked as (
 select m.links#>>'{0,backed}' backed
 from shared_calendar_v1.manager_matches m join public.r2b_rollout_gate gate on gate.test_user_id=m.owner_id
 where gate.singleton and gate.mode='test_only' and not m.omitted and not m.series and jsonb_array_length(m.links)>0
 and date_trunc('minute',m.starts_at at time zone 'America/Santiago')=timestamp '2026-11-30 21:00'
 and exists(select from shared_calendar_v1.history_origin ho join shared_calendar_v1.source s on (s.owner_id,s.id)=(ho.owner_id,ho.source_id)
   where (ho.owner_id,ho.event_id)=(m.owner_id,m.event_id) and s.kind='legacy_v2')
 and exists(select from shared_calendar_v1.history_origin ho join shared_calendar_v1.history_input h
   on (h.owner_id,h.external_id)=(ho.owner_id,ho.external_id)
   join public.interaction_participants ip on (ip.user_id,ip.interaction_id)=(h.owner_id,h.interaction_id)
   where (ho.owner_id,ho.event_id)=(m.owner_id,m.event_id) and h.source_service='calendar'
   and upper(trim(ip.role))='FROM' and lower(trim(ip.email_identity))=m.guest_key)
 and exists(select from public.contact_emails ce where ce.user_id=m.owner_id and ce.contact_id=(m.links#>>'{0,id}')::uuid
   and lower(trim(ce.normalized_email))=m.guest_key)
)
select 'PASS' verification,case when count(*)<>1 then 'NOT CONFIRMED: no unique line'
 when bool_and(backed='true') then 'PASS' else 'STOP: line remains editable' end reported_case from marked;
commit;
