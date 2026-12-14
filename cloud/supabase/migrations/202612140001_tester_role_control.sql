-- Candidate only. Do not apply before independent approval and a compatible web release.
begin;
create function public.admin_set_user_tester_v1(p_user_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := statement_timestamp();
  v_before boolean;
  v_changed integer;
begin
  if v_actor is null
     or not coalesce(public.current_user_has_capability('admin.manage_access'), false)
     or not exists (
       select 1 from public.user_role_assignments a join public.app_roles r using (role_code)
       where a.user_id = v_actor and a.role_code = 'system_admin' and a.is_active and r.is_active
         and a.starts_at <= v_now and (a.expires_at is null or a.expires_at > v_now)
     )
  then raise exception 'admin.manage_access requires an active system admin' using errcode = '42501'; end if;

  if p_user_id is null or p_enabled is null
  then raise exception 'invalid tester assignment' using errcode = '22023'; end if;
  -- Lock the target profile to serialize duplicate assignments and protect changes to status.
  perform 1 from public.user_access_profiles where user_id = p_user_id for update;
  if not found then raise exception 'access profile not found' using errcode = '22023'; end if;

  if exists (
    select 1 from public.user_role_assignments a
    where a.user_id = p_user_id and a.role_code = 'system_admin' and a.is_active
      and (a.expires_at is null or a.expires_at > v_now)
  ) then raise exception 'cannot change tester role for an administrator' using errcode = '42501'; end if;

  if p_enabled and (
     not exists (select 1 from public.app_access_status_for_user(p_user_id) where allowed)
     or not exists (select 1 from public.app_roles where role_code = 'beta_tester' and is_active)
     or not exists (
       select 1 from public.user_role_assignments a join public.app_roles r using (role_code)
       where a.user_id = p_user_id and a.role_code = 'user' and a.is_active and r.is_active
         and a.starts_at <= v_now and (a.expires_at is null or a.expires_at > v_now)
     )
  ) then raise exception 'tester requires an active base user' using errcode = '42501'; end if;

  select exists (
    select 1 from public.user_role_assignments a
    where a.user_id = p_user_id and a.role_code = 'beta_tester' and a.is_active
      and a.starts_at <= v_now and (a.expires_at is null or a.expires_at > v_now)
  ) into v_before;

  if p_enabled and v_before then return false; end if;

  update public.user_role_assignments set is_active = false, updated_at = v_now
  where user_id = p_user_id and role_code = 'beta_tester' and is_active;
  get diagnostics v_changed = row_count;

  if p_enabled then
    insert into public.user_role_assignments
      (user_id, role_code, granted_by_user_id, assignment_reason, starts_at)
    values (p_user_id, 'beta_tester', v_actor, 'Asignado desde Mantencion', v_now);
  elsif v_changed = 0 then
    return false;
  end if;

  insert into public.audit_log (user_id, actor, action, object_type, object_id, before_json, after_json)
  values (v_actor, 'admin', 'access.tester.set', 'profile', p_user_id,
          jsonb_build_object('enabled', v_before),
          jsonb_build_object('enabled', p_enabled));
  return true;
end;
$$;
alter function public.admin_set_user_tester_v1(uuid, boolean) owner to postgres;
revoke all on function public.admin_set_user_tester_v1(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_user_tester_v1(uuid, boolean) to authenticated;

-- The current UI used direct writes. Close that path; owner/server bootstrap functions are separate.
revoke insert, update, delete on table public.user_role_assignments from public, anon, authenticated;
commit;
