-- DEV only. Locate the marked UI slot without using contact details or returning identifiers.
-- This reads existing views, not manager_list/prepare_history (which may perform writes).
begin read only;
set local statement_timeout='20s';
with tester as (
  select test_user_id owner_id from public.r2b_rollout_gate
  where singleton and mode='test_only' and test_user_id is not null
), target as (
  select m.owner_id,m.event_id,m.guest_key,(m.links#>>'{0,id}')::uuid contact_id,
         (m.links#>>'{0,backed}')::boolean protected
  from shared_calendar_v1.manager_matches m join tester using(owner_id)
  where not m.omitted and not m.series and jsonb_array_length(m.links)>0
    and date_trunc('minute',m.starts_at at time zone 'America/Santiago')=timestamp '2026-11-30 21:00'
    and exists(select from shared_calendar_v1.history_origin ho
      join shared_calendar_v1.source s on (s.owner_id,s.id)=(ho.owner_id,ho.source_id)
      where (ho.owner_id,ho.event_id)=(m.owner_id,m.event_id) and s.kind='legacy_v2')
), evidence as (
  select t.protected,
    exists(select from public.contact_emails ce where (ce.user_id,ce.contact_id)=(t.owner_id,t.contact_id)
      and lower(trim(ce.normalized_email))=t.guest_key) exact_normalized,
    exists(select from public.contact_emails ce where (ce.user_id,ce.contact_id)=(t.owner_id,t.contact_id)
      and lower(trim(ce.email))=t.guest_key) exact_display,
    exists(select from shared_calendar_v1.structured_guests sg where
      (sg.owner_id,sg.event_id,sg.guest_key)=(t.owner_id,t.event_id,t.guest_key)) accepted_evidence,
    coalesce(p.roles,'{}'::text[]) roles
  from target t left join lateral (
    select array_agg(distinct case upper(trim(ip.role))
        when 'TO' then 'TO' when 'FROM' then 'FROM' when 'MATCH' then 'MATCH' else 'OTHER' end) roles
    from shared_calendar_v1.history_origin ho join shared_calendar_v1.source s
      on (s.owner_id,s.id)=(ho.owner_id,ho.source_id)
    join shared_calendar_v1.observation o on (o.owner_id,o.source_id,o.event_id)=(ho.owner_id,ho.source_id,ho.event_id)
    join public.interaction_participants ip on (ip.user_id,ip.interaction_id)=(ho.owner_id,ho.interaction_id)
    where (ho.owner_id,ho.event_id)=(t.owner_id,t.event_id) and s.kind='legacy_v2'
      and o.present and not o.cancelled and lower(trim(ip.email_identity))=t.guest_key
  ) p on true
)
select case when not exists(select from tester) then 'STOP: wrong gate'
            when count(*)<>1 then 'STOP: slot not unique or no longer visible'
            else 'OK' end as scope,count(*) as lines,
       case when count(*)=1 then (jsonb_agg(to_jsonb(e))->0) end as diagnostic
from evidence e;
commit;
