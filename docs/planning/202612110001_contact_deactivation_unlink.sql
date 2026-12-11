-- DEV candidate. Apply only after the environment's explicit SQL approval.
-- No backfill: existing inactive contacts and historical relationships are untouched.
begin;

-- Reject a new linked-person association to an inactive contact, including a
-- stale referral editor racing this removal. Leave the referrer and already
-- persisted historical links alone. NOWAIT avoids a referral/contact deadlock.
create function public.check_new_referral_linked_contact_active_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_active boolean;
begin
  if new.linked_contact_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.linked_contact_id is not distinct from old.linked_contact_id
     and new.user_id is not distinct from old.user_id then return new; end if;
  select c.is_active into v_active
    from public.contacts c
    where c.id = new.linked_contact_id and c.user_id = new.user_id
    for key share nowait;
  if v_active is distinct from true then
    raise exception 'referral_linked_contact_unavailable' using errcode = '23514';
  end if;
  return new;
end;
$$;

alter function public.check_new_referral_linked_contact_active_v1() owner to postgres;
revoke all on function public.check_new_referral_linked_contact_active_v1()
  from public, anon, authenticated, service_role, supabase_auth_admin;
create trigger check_new_referral_linked_contact_active_v1
  before insert or update of linked_contact_id, user_id on public.referrals
  for each row execute function public.check_new_referral_linked_contact_active_v1();

-- Use this only for the owner's confirmed removal from a contact or the list.
-- Import/sync retirements, merge, and the usual lifecycle of other objects are unchanged.
create function public.deactivate_contacts_unlink_v1(p_contact_ids uuid[], p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz;
  v_requested uuid[];
  v_retired uuid[];
  v_invocation uuid;
  v_matched integer;
  v_todos integer;
  v_referrals integer;
  v_opportunities uuid[];
  v_removed_minutas integer;
begin
  if v_user is null or not public.current_user_has_app_access() then
    raise exception 'app_access_denied' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('contact_profile', 'contacts_bulk')
    or coalesce(pg_catalog.cardinality(p_contact_ids), 0) = 0
    or pg_catalog.array_position(p_contact_ids, null::uuid) is not null then
    raise exception 'invalid_contact_deactivation' using errcode = '22023';
  end if;
  select pg_catalog.array_agg(distinct x.id order by x.id) into v_requested
    from pg_catalog.unnest(p_contact_ids) as x(id);
  -- Same per-owner lock used by save_opportunity and cycle/merge operations.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('networking-cycle'), pg_catalog.hashtext(v_user::text));
  if not public.current_user_has_app_access() then
    raise exception 'app_access_denied' using errcode = '42501';
  end if;
  perform c.id from public.contacts c
    where c.user_id = v_user and c.id = any(v_requested) order by c.id for update;
  get diagnostics v_matched = row_count;
  if v_matched <> pg_catalog.cardinality(v_requested) then
    raise exception 'contact_deactivation_selection_unavailable' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.array_agg(c.id order by c.id), '{}'::uuid[]) into v_retired
    from public.contacts c where c.user_id = v_user and c.is_active and c.id = any(v_requested);
  if pg_catalog.cardinality(v_retired) = 0 then
    return pg_catalog.jsonb_build_object('contactIds', v_retired, 'count', 0, 'closedTodoCount', 0);
  end if;

  v_now := pg_catalog.clock_timestamp();
  insert into public.action_invocations
    (user_id, action_name, actor_type, status, object_type, object_id, input_json, requires_confirmation, confirmed_at)
  values
    (v_user, 'contact.deactivate', 'user', 'confirmed', 'contact',
      case when pg_catalog.cardinality(v_retired) = 1 then v_retired[1] end,
      pg_catalog.jsonb_build_object('contact_ids', v_retired, 'source', p_source), true, v_now)
  returning id into v_invocation;

  update public.contacts c set is_active = false where c.user_id = v_user and c.id = any(v_retired);
  select coalesce(pg_catalog.array_agg(distinct l.opportunity_id order by l.opportunity_id), '{}'::uuid[]) into v_opportunities
    from public.opportunity_contacts l where l.user_id = v_user and l.contact_id = any(v_retired);
  -- Mark affected opportunities stale before editing links. Other fields do not change.
  perform o.id from public.opportunities o
    where o.user_id = v_user and o.id = any(v_opportunities) order by o.id for update;
  update public.opportunities o
    set updated_at = greatest(v_now, o.updated_at + interval '1 microsecond')
    where o.user_id = v_user and o.id = any(v_opportunities);

  -- Only sever the association to the opportunity, never the interaction or minuta.
  delete from public.opportunity_interactions i
    where i.user_id = v_user and i.opportunity_id = any(v_opportunities)
      and not exists (
        select 1 from public.opportunity_contacts remaining
          join public.interaction_participants participant
            on participant.user_id = remaining.user_id and participant.contact_id = remaining.contact_id
        where remaining.user_id = v_user and remaining.opportunity_id = i.opportunity_id
          and not (remaining.contact_id = any(v_retired)) and participant.interaction_id = i.interaction_id
      );
  get diagnostics v_removed_minutas = row_count;
  delete from public.opportunity_contacts l
    where l.user_id = v_user and l.contact_id = any(v_retired);

  -- An introduction by the removed person is not a linked-person association.
  update public.referrals r set linked_contact_id = null
    where r.user_id = v_user and r.linked_contact_id = any(v_retired);
  get diagnostics v_referrals = row_count;
  update public.todos t
    set status = 'auto_resolved', resolved_at = v_now, reason = 'El contacto fue retirado de la red activa.'
    where t.user_id = v_user and t.object_type = 'contact' and t.status = 'active' and t.object_id = any(v_retired);
  get diagnostics v_todos = row_count;

  insert into public.audit_log (user_id, actor, action, object_type, object_id, before_json, after_json)
    select v_user, 'user', 'contact.deactivate', 'contact', c.id,
      pg_catalog.jsonb_build_object('display_name', c.display_name, 'is_active', true),
      pg_catalog.jsonb_build_object('display_name', c.display_name, 'is_active', false)
    from public.contacts c where c.user_id = v_user and c.id = any(v_retired);
  update public.action_invocations
    set status = 'executed', executed_at = v_now,
      output_json = pg_catalog.jsonb_build_object('contact_ids', v_retired, 'count', pg_catalog.cardinality(v_retired),
        'closed_todo_count', v_todos, 'opportunity_ids', v_opportunities,
        'unlinked_opportunity_interaction_count', v_removed_minutas, 'unlinked_referral_count', v_referrals)
    where id = v_invocation and user_id = v_user;

  return pg_catalog.jsonb_build_object('contactIds', v_retired, 'count', pg_catalog.cardinality(v_retired), 'closedTodoCount', v_todos);
end;
$$;

alter function public.deactivate_contacts_unlink_v1(uuid[], text) owner to postgres;
revoke all on function public.deactivate_contacts_unlink_v1(uuid[], text)
  from public, anon, authenticated, service_role, supabase_auth_admin;
grant execute on function public.deactivate_contacts_unlink_v1(uuid[], text) to authenticated;
commit;
