-- Local draft. Apply only after separately approved and verified in DEV.
-- Preserve table privileges and RLS: no definer privileges and no direct grants.
begin;

create function public.write_industry_review_v1(
  p_cycle uuid, p_context text, p_contact uuid, p_action text,
  p_industry uuid, p_link uuid, p_expected_version timestamptz
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_contact public.contacts%rowtype;
  v_context text;
  v_link uuid;
begin
  if v_user is null or public.current_user_has_app_access() is not true
    or p_cycle is null or p_context is null or p_contact is null
    or p_action is null or p_action not in ('assign','unassign','keep','unkeep','remove','restore')
    or p_expected_version is null
    or ((p_action in ('assign','unassign')) <> (p_industry is not null and p_link is not null))
    or (p_action not in ('assign','unassign') and (p_industry is not null or p_link is not null)) then
    raise exception 'industry_review_request_invalid' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('networking-cycle'), pg_catalog.hashtext(v_user::text));
  if public.current_user_has_app_access() is not true then
    raise exception 'industry_review_access_changed' using errcode = '42501';
  end if;
  select 'active:' || c.id::text || ':' || coalesce(c.start_request_id, c.id)::text
    into v_context from public.networking_cycles c
    where c.user_id = v_user and c.id = p_cycle and c.status = 'active';
  if v_context is distinct from p_context then
    raise exception 'industry_review_cycle_changed' using errcode = '40001';
  end if;
  perform pg_catalog.set_config('app.networking_context', v_context, true);
  select * into v_contact from public.contacts
    where id = p_contact and user_id = v_user and is_active
    for update;
  if not found or v_contact.updated_at is distinct from p_expected_version
    or v_contact.networking_focus is distinct from (p_action <> 'restore') then
    raise exception 'industry_review_contact_changed' using errcode = '40001';
  end if;

  if p_action in ('assign','unassign') then
    if v_contact.industries_reviewed_at is not null or not exists (
      select 1 from public.objectives o where o.id = p_industry and o.user_id = v_user
        and o.cycle_id = p_cycle and o.is_active and o.objective_type = 'INDUSTRY'
    ) then raise exception 'industry_review_industry_changed' using errcode = '40001'; end if;
    if p_action = 'assign' then
      -- Retrying a request with a lost response uses the same fresh link ID.
      select a.id into v_link from public.contact_objective_assignments a
        where a.user_id = v_user and a.contact_id = p_contact and a.objective_id = p_industry;
      if v_link is distinct from p_link then
        if v_link is not null or exists (
          select 1 from public.contact_objective_assignments a join public.objectives o on o.id = a.objective_id
          where a.user_id = v_user and a.contact_id = p_contact and o.objective_type = 'INDUSTRY'
        ) then raise exception 'industry_review_already_assigned' using errcode = '40001'; end if;
        insert into public.contact_objective_assignments(id,user_id,contact_id,objective_id,assigned_by_actor)
          values (p_link,v_user,p_contact,p_industry,'user') returning id into v_link;
      end if;
    else
      delete from public.contact_objective_assignments a
        where a.user_id = v_user and a.id = p_link and a.contact_id = p_contact and a.objective_id = p_industry
        returning a.id into v_link;
      if v_link is null then
        raise exception 'industry_review_link_changed' using errcode = '40001';
      end if;
    end if;
  else
    if p_action in ('keep','remove') and (v_contact.industries_reviewed_at is not null or exists (
      select 1 from public.contact_objective_assignments a join public.objectives o on o.id = a.objective_id
      where a.user_id = v_user and a.contact_id = p_contact and o.objective_type = 'INDUSTRY'
    )) then raise exception 'industry_review_already_resolved' using errcode = '40001'; end if;
    if p_action = 'unkeep' and v_contact.industries_reviewed_at is null then
      raise exception 'industry_review_date_changed' using errcode = '40001';
    end if;
    if p_action in ('keep','unkeep') then
      update public.contacts set industries_reviewed_at = case when p_action = 'keep' then pg_catalog.clock_timestamp() else null end
        where id = p_contact and user_id = v_user returning * into strict v_contact;
    else
      update public.contacts set networking_focus = (p_action = 'restore')
        where id = p_contact and user_id = v_user returning * into strict v_contact;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('id',v_contact.id,'updated_at',v_contact.updated_at,
    'industries_reviewed_at',v_contact.industries_reviewed_at,'networking_focus',v_contact.networking_focus,'link_id',v_link);
end;
$$;

revoke all on function public.write_industry_review_v1(uuid,text,uuid,text,uuid,uuid,timestamptz)
  from public, anon, authenticated, service_role, supabase_auth_admin;
grant execute on function public.write_industry_review_v1(uuid,text,uuid,text,uuid,uuid,timestamptz) to authenticated;
commit;
