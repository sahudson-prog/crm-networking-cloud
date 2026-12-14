-- Retire the legacy Function category from the app without dropping associations.
-- Additive RPC: the app must not fall back to replace_contact_objectives_r2b.
begin;

create function public.replace_visible_contact_objectives_r2b(
  p_expected_cycle_id uuid, p_expected_context text, p_contact_id uuid, p_objective_ids uuid[], p_actor text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_ids uuid[] := coalesce(p_objective_ids, array[]::uuid[]);
begin
  if v_user is null or not public.current_user_has_app_access() then
    raise exception 'app_access_denied' using errcode = '42501';
  end if;
  perform public.assert_networking_context_r2b(v_user, p_expected_cycle_id, p_expected_context);
  if p_expected_cycle_id is null then
    raise exception 'networking_cycle_required' using errcode = '42501';
  end if;
  -- Do not widen ownership. The row lock also serializes concurrent saves through this RPC.
  perform 1 from public.contacts where id = p_contact_id and user_id = v_user for update;
  if not found then
    raise exception 'contact_not_owned' using errcode = '42501';
  end if;
  if exists (select 1 from pg_catalog.unnest(v_ids) selected(id)
    where not exists (select 1 from public.objectives o where o.id = selected.id
      and o.user_id = v_user and o.cycle_id = p_expected_cycle_id
      and o.objective_type in ('INDUSTRY','COMPANY','ROLE')
      and (o.is_active or exists (
        select 1 from public.contact_objective_assignments a
        where a.contact_id = p_contact_id and a.objective_id = o.id and a.user_id = v_user
      )))) then
    raise exception 'objective_not_in_active_cycle' using errcode = '42501';
  end if;
  delete from public.contact_objective_assignments a using public.objectives o
    where a.user_id = v_user and a.contact_id = p_contact_id
      and o.id = a.objective_id and o.user_id = v_user and o.cycle_id = p_expected_cycle_id
      and o.objective_type in ('INDUSTRY','COMPANY','ROLE')
      and not (a.objective_id = any(v_ids));
  insert into public.contact_objective_assignments(user_id,contact_id,objective_id,assigned_by_actor)
  select v_user,p_contact_id,selected.id,case when p_actor in ('user','coach','system','import') then p_actor else 'user' end
  from (select distinct id from pg_catalog.unnest(v_ids) u(id)) selected
  on conflict (contact_id,objective_id) do nothing;
end;
$$;

alter function public.replace_visible_contact_objectives_r2b(uuid,text,uuid,uuid[],text) owner to postgres;
revoke all on function public.replace_visible_contact_objectives_r2b(uuid,text,uuid,uuid[],text)
  from public, anon, authenticated, service_role, supabase_auth_admin;
grant execute on function public.replace_visible_contact_objectives_r2b(uuid,text,uuid,uuid[],text) to authenticated;
commit;
