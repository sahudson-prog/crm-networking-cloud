-- Additive only: no backfill, default, role changes, triggers or new policies.
-- Existing contacts SELECT/UPDATE grants and the owner + effective-access RLS
-- govern the new timestamp. Only the Keep action should set it in the app.
begin;
alter table public.contacts
  add column industries_reviewed_at timestamptz;
commit;
