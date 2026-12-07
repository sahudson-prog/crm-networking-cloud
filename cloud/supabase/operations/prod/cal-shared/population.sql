-- Aggregate distinct owners, not accounts. V2 evidence is not an access grant.
set local statement_timeout='30s';
with eligible as materialized (
  select u.id from auth.users u where u.email_confirmed_at is not null and
    public.user_has_capability_for_user(u.id,'interactions.sync_calendar')
    and exists(select from public.app_access_status_for_user(u.id) a where a.allowed)
), legacy as (
  select user_id from public.calendar_sync_state_v2
  union select user_id from public.connected_accounts
    where provider='google' and status='active' and revoked_at is null
      and scopes && array['https://www.googleapis.com/auth/calendar.readonly',
                          'https://www.googleapis.com/auth/calendar.events.owned.readonly']
), admitted as (select null::uuid as owner_id where false)
select count(e.id) as eligible, count(v.user_id) as v2_observed,
 count(*) filter(where e.id is not null and v.user_id is not null) as eligible_v2,
 count(*) filter(where e.id is null and v.user_id is not null) as v2_not_eligible,
 count(*) filter(where e.id is not null and a.owner_id is null) as eligible_remaining,
 count(*) filter(where e.id is not null and v.user_id is not null and a.owner_id is null) as eligible_v2_remaining
from eligible e full join legacy v on v.user_id=e.id left join admitted a on a.owner_id=e.id;
