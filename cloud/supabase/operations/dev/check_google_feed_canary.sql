-- Read-only DEV canary. For the designated tester only; never return names, emails, UIDs or links.
-- Compare the aggregates after each UI synchronization. No row if the source is ambiguous.
with candidates as (
  select s.*, count(*) over () as sources
  from shared_calendar_v1.source s join public.r2b_rollout_gate r on r.test_user_id=s.owner_id
  where r.singleton and r.mode='test_only' and s.kind='feed' and s.provider='Google'
), source as (select * from candidates where sources=1),
observed as (
  select o.* from shared_calendar_v1.observation o join source s on (s.owner_id,s.id)=(o.owner_id,o.source_id)
  where o.present and not o.cancelled
), singles as (select * from observed where not recurring),
people as (
  select e.event_id,e.guest_key from shared_calendar_v1.guest_evidence e
  join singles o using(owner_id,source_id,event_id) where e.guest_key<>''
)
select s.revision, nullif(btrim(s.inherited_name),'') is not null as has_inherited_name,
  (select count(*) from singles) as individual_events,
  (select count(*) from people) as identified_event_guests,
  (select count(*) from observed where recurring) as omitted_series,
  not exists(select from observed o join shared_calendar_v1.line_state l using(owner_id,event_id)
    where o.recurring and (l.state<>'omitted' or not l.mandatory_omission or l.contact_id is not null)) as series_exclusion_intact,
  (select count(*)=count(distinct uid) and count(*)=count(distinct event_id) from singles) as unique_events,
  (select count(*)=count(distinct (event_id,guest_key)) from people) as unique_guests,
  (select count(distinct revision) from shared_calendar_v1.receipt r
    where (r.owner_id,r.source_id,r.generation)=(s.owner_id,s.id,s.generation)) as confirmed_reads
from source s;
