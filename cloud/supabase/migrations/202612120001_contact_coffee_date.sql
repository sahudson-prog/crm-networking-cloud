begin;

alter table public.interaction_participants
  add column is_coffee_date boolean not null default false;

create unique index interaction_participants_one_coffee_date_idx
  on public.interaction_participants (user_id, contact_id)
  where is_coffee_date and contact_id is not null;

create function public.select_contact_coffee_date_v1(p_contact_id uuid, p_interaction_id uuid, p_only_unselected boolean default false)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  participant_id uuid;
begin
  if owner_id is null or not public.current_user_has_app_access() then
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
revoke execute on function public.select_contact_coffee_date_v1(uuid,uuid,boolean) from public, anon, service_role;
grant execute on function public.select_contact_coffee_date_v1(uuid,uuid,boolean) to authenticated;

commit;