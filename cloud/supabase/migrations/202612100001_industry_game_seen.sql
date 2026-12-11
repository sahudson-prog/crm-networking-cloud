-- Additive. Do not write to contacts or backfill historical decisions.
begin;
set local lock_timeout = '5s';

create table public.industry_game_seen (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  first_seen_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, contact_id)
);

-- The PK serves account reads; this index only covers the FK cascade on contact deletion.
create index industry_game_seen_contact_id_idx on public.industry_game_seen (contact_id);
alter table public.industry_game_seen enable row level security;
revoke all on table public.industry_game_seen from public, anon, authenticated;
grant select on table public.industry_game_seen to authenticated;
grant insert (user_id, contact_id) on table public.industry_game_seen to authenticated;

create policy industry_seen_read_own on public.industry_game_seen
  for select to authenticated using (
    user_id = (select auth.uid()) and (select public.current_user_has_app_access()) is true
    and exists (select 1 from public.contacts c
      where c.id = industry_game_seen.contact_id and c.user_id = industry_game_seen.user_id)
  );

create policy industry_seen_add_own on public.industry_game_seen
  for insert to authenticated with check (
    user_id = (select auth.uid()) and (select public.current_user_has_app_access()) is true
    and exists (select 1 from public.contacts c
      where c.id = industry_game_seen.contact_id and c.user_id = industry_game_seen.user_id
        and c.is_active is true and c.networking_focus is true)
  );

commit;
