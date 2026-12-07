-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.
begin read only;
set local search_path=pg_catalog;
set local lock_timeout='4s';
-- The runner must also pin the connection to project ppowxoglqspwvsgyxlft with verify-full.
do $prod$
begin
 if current_user <> 'postgres' or session_user <> 'postgres' or
    not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
    or exists(select from pg_attribute where attrelid='public.r2b_rollout_gate'::regclass and attname='additional_test_user_ids' and not attisdropped)
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.set_r2b_rollout_gate(text,uuid)'))
       is distinct from '867ff4ec5f934c919d7787342e74a70f'
    or to_regprocedure('public.bootstrap_public_registration_v1()') is null
 then raise exception 'STOP: expected integrated PROD baseline; never change R2-B to satisfy this check';end if;
end $prod$;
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
), admitted as (select owner_id from shared_calendar_v1.rollout_owner)
select count(e.id) as eligible, count(v.user_id) as v2_observed,
 count(*) filter(where e.id is not null and v.user_id is not null) as eligible_v2,
 count(*) filter(where e.id is null and v.user_id is not null) as v2_not_eligible,
 count(*) filter(where e.id is not null and a.owner_id is null) as eligible_remaining,
 count(*) filter(where e.id is not null and v.user_id is not null and a.owner_id is null) as eligible_v2_remaining
from eligible e full join legacy v on v.user_id=e.id left join admitted a on a.owner_id=e.id;
rollback;
select 'PASS: observed eligible coverage';
