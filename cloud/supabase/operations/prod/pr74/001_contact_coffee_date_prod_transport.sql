begin;

alter table public.interaction_participants
  add column is_coffee_date boolean not null default false;

-- Preserve existing participant inserts, but never accept the coffee marker from the client.
revoke insert on table public.interaction_participants from authenticated;
grant insert (id, user_id, interaction_id, contact_id, email_identity, role, created_at)
  on public.interaction_participants to authenticated;

do $$
begin
  if pg_catalog.has_any_column_privilege('authenticated', 'public.interaction_participants', 'UPDATE')
     or pg_catalog.has_column_privilege('authenticated', 'public.interaction_participants', 'is_coffee_date', 'INSERT')
     or pg_catalog.has_column_privilege('anon', 'public.interaction_participants', 'is_coffee_date', 'INSERT,UPDATE') then
    raise exception 'coffee_date_direct_write_not_allowed';
  end if;
end;
$$;

create unique index interaction_participants_one_coffee_date_idx
  on public.interaction_participants (user_id, contact_id)
  where is_coffee_date and contact_id is not null;

create function public.select_contact_coffee_date_v1(p_contact_id uuid, p_interaction_id uuid, p_only_unselected boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_id uuid := auth.uid();
  participant_id uuid;
begin
  if owner_id is null or public.current_user_has_app_access() is not true then
    raise exception 'coffee_date_access_denied';
  end if;
  perform 1 from public.contacts c
    where c.id = p_contact_id and c.user_id = owner_id and c.is_active
      and c.networking_status in ('Cita concretada', 'Agradecimiento enviado')
    for update;
  if not found then raise exception 'coffee_date_contact_ineligible'; end if;

  select p.id into participant_id
    from public.interaction_participants p
    join public.interactions i on (i.user_id, i.id) = (p.user_id, p.interaction_id)
    where p.user_id = owner_id and p.contact_id = p_contact_id
      and p.interaction_id = p_interaction_id and i.interaction_type = 'calendar'
      and i.occurred_at < statement_timestamp() and not i.is_deleted
      and coalesce(i.metadata->'deleted','null'::jsonb) in ('null','false','0','""')
      and coalesce(i.metadata->'dismissed','null'::jsonb) in ('null','false','0','""')
      and upper(coalesce(i.metadata#>>'{ics_import,status}','')) <> 'CANCELLED'
      and upper(coalesce(i.metadata#>>'{ics_import,method}','')) <> 'CANCEL'
      and not exists (
        select 1 from public.external_interaction_sources s
          where (s.user_id,s.interaction_id) = (i.user_id,i.id) and s.sync_status = 'deleted_at_source'
      )
    order by p.is_coffee_date desc, p.id limit 1
    for update of p;
  if participant_id is null then raise exception 'coffee_date_appointment_ineligible'; end if;

  if p_only_unselected and exists (
    select 1 from public.interaction_participants p
      where p.user_id = owner_id and p.contact_id = p_contact_id and p.is_coffee_date and p.id <> participant_id
  ) then raise exception 'coffee_date_already_selected'; end if;

  update public.interaction_participants p set is_coffee_date = false
    where p.user_id = owner_id and p.contact_id = p_contact_id and p.is_coffee_date and p.id <> participant_id;
  update public.interaction_participants p set is_coffee_date = true
    where p.user_id = owner_id and p.contact_id = p_contact_id and p.id = participant_id and not p.is_coffee_date;
end;
$$;
revoke execute on function public.select_contact_coffee_date_v1(uuid,uuid,boolean) from public, anon, service_role, supabase_auth_admin;
grant execute on function public.select_contact_coffee_date_v1(uuid,uuid,boolean) to authenticated;

-- Extend the existing merger without changing its owner, grants, or other behavior.
-- Refuse to install on a different merger instead of silently replacing its behavior.
do $patch$
declare
  merge_oid regprocedure := pg_catalog.to_regprocedure('public.merge_contacts_deep(uuid,uuid[],jsonb,text)');
  merge_source text;
  merge_ddl text;
begin
  select pg_catalog.replace(prosrc, pg_catalog.chr(13), '')
    into merge_source
    from pg_catalog.pg_proc
    where oid=merge_oid and prosecdef and pg_catalog.pg_get_userbyid(proowner)='postgres';
  if pg_catalog.md5(merge_source) is distinct from 'cba5522ff8886e6acf534e95592d05a5' then
    raise exception 'coffee_date_contact_merge_contract_changed';
  end if;
  merge_ddl := pg_catalog.replace(pg_catalog.pg_get_functiondef(merge_oid), pg_catalog.chr(13), '');

  merge_ddl := pg_catalog.replace(merge_ddl,
    '  v_participants_deduped integer := 0;',
    '  v_participants_deduped integer := 0;
  v_coffee_interaction uuid;');

  merge_ddl := pg_catalog.replace(merge_ddl, pg_catalog.replace($old$
  update public.contacts
     set display_name = trim(p_result->>'name'),
$old$, pg_catalog.chr(13), ''), pg_catalog.replace($new$
  -- Lock destination and sources before reading or changing their choices.
  perform c.id from public.contacts c
    where c.user_id=v_user_id and c.id=any(v_all_ids)
    order by c.id for update;

  update public.contacts
     set display_name = trim(p_result->>'name'),
$new$, pg_catalog.chr(13), ''));

  merge_ddl := pg_catalog.replace(merge_ddl, pg_catalog.replace($old$
  update public.interaction_participants
     set contact_id = p_target_contact_id
$old$, pg_catalog.chr(13), ''), pg_catalog.replace($new$
  -- Prefer the destination's valid choice. With no such choice, transfer only a single valid source choice.
  if exists (
    select 1 from public.contacts c where c.user_id=v_user_id and c.id=p_target_contact_id and c.is_active
      and c.networking_status in ('Cita concretada','Agradecimiento enviado')
  ) then
    with valid_choices as (
      select p.contact_id,p.interaction_id
      from public.interaction_participants p
      join public.interactions i on (i.user_id,i.id)=(p.user_id,p.interaction_id)
      where p.user_id=v_user_id and p.contact_id=any(v_all_ids) and p.is_coffee_date
        and i.interaction_type = 'calendar'
      and i.occurred_at < statement_timestamp() and not i.is_deleted
      and coalesce(i.metadata->'deleted','null'::jsonb) in ('null','false','0','""')
      and coalesce(i.metadata->'dismissed','null'::jsonb) in ('null','false','0','""')
      and upper(coalesce(i.metadata#>>'{ics_import,status}','')) <> 'CANCELLED'
      and upper(coalesce(i.metadata#>>'{ics_import,method}','')) <> 'CANCEL'
      and not exists (
        select 1 from public.external_interaction_sources s
          where (s.user_id,s.interaction_id) = (i.user_id,i.id) and s.sync_status = 'deleted_at_source'
      )
    )
    select coalesce(
      (select interaction_id from valid_choices where contact_id=p_target_contact_id),
      (select (pg_catalog.array_agg(interaction_id))[1] from valid_choices
        where contact_id<>p_target_contact_id having count(*)=1)
    ) into v_coffee_interaction;
  end if;

  -- Clear before reassigning, then restore the winning interaction after normal deduplication.
  update public.interaction_participants p set is_coffee_date=false
    where p.user_id=v_user_id and p.contact_id=any(v_all_ids) and p.is_coffee_date;

  update public.interaction_participants
     set contact_id = p_target_contact_id
$new$, pg_catalog.chr(13), ''));

  merge_ddl := pg_catalog.replace(merge_ddl, pg_catalog.replace($old$
  get diagnostics v_participants_deduped = row_count;
$old$, pg_catalog.chr(13), ''), pg_catalog.replace($new$
  get diagnostics v_participants_deduped = row_count;

  if v_coffee_interaction is not null then
    update public.interaction_participants p set is_coffee_date=true
      where p.user_id=v_user_id and p.contact_id=p_target_contact_id
        and p.id=(select candidate.id from public.interaction_participants candidate
          where candidate.user_id=v_user_id and candidate.contact_id=p_target_contact_id
            and candidate.interaction_id=v_coffee_interaction
          order by candidate.id limit 1);
  end if;
$new$, pg_catalog.chr(13), ''));

  if pg_catalog.strpos(merge_ddl, 'v_coffee_interaction uuid;')=0
     or pg_catalog.strpos(merge_ddl, 'order by c.id for update;')=0
     or pg_catalog.strpos(merge_ddl, 'into v_coffee_interaction;')=0
     or pg_catalog.strpos(merge_ddl, 'candidate.interaction_id=v_coffee_interaction')=0 then
    raise exception 'coffee_date_contact_merge_patch_incomplete';
  end if;
  execute pg_catalog.replace(merge_ddl, pg_catalog.chr(13), '');
end;
$patch$;

commit;
