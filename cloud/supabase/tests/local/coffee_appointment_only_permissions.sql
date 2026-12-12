-- Only for the approved DEV project or an isolated test database. No fixtures persist.
begin;

do $$
declare
  u uuid := pg_catalog.gen_random_uuid();
  v uuid := pg_catalog.gen_random_uuid();
  c uuid := pg_catalog.gen_random_uuid();
  d uuid := pg_catalog.gen_random_uuid();
  own_meeting uuid := pg_catalog.gen_random_uuid();
  other_meeting uuid := pg_catalog.gen_random_uuid();
  cancelled uuid := pg_catalog.gen_random_uuid();
  valid_link uuid := pg_catalog.gen_random_uuid();
  actor uuid;
  admitted_time timestamptz;
  scenario integer;
  j integer;
  ctx text;
  person_ids uuid[];
  meeting_ids uuid[];
  wanted uuid;
  actual uuid[];
  n integer;
begin
  foreach actor in array array[u,v] loop
    insert into public.app_access_allowlist(email_normalized)
      values ('coffee-qa-'||actor||'@example.invalid');
    insert into auth.users (id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values (actor,'authenticated','authenticated','coffee-qa-'||actor||'@example.invalid',now(),
        '{"provider":"google","providers":["google"]}','{}',now(),now());
    update public.user_access_profiles
      set account_status='active',beta_access_status='approved' where user_id=actor;
    -- DEV is test_only. Admit only this synthetic fixture in this rolled-back transaction.
    -- Keep the global rollout gate and existing accounts untouched.
    admitted_time := pg_catalog.clock_timestamp();
    insert into public.app_public_registration_admissions
      (user_id,email_fingerprint,captured_revision,captured_at,admitted_at)
      values (actor,public.invitation_email_fingerprint_v1('coffee-qa-'||actor||'@example.invalid'),
        0,admitted_time,admitted_time);
  end loop;

  insert into public.contacts (id,user_id,display_name,networking_status,networking_write_context)
    values (c,u,'QA Café propio','Cita concretada',public.current_networking_context_r2b(u)),
           (d,v,'QA Café ajeno','Cita concretada',public.current_networking_context_r2b(v));
  insert into public.interactions (id,user_id,interaction_type,occurred_at,subject,metadata)
    values (own_meeting,u,'calendar',now()-interval '2 days','QA cita propia','{}'),
           (other_meeting,v,'calendar',now()-interval '2 days','QA cita ajena','{}'),
           (cancelled,u,'calendar',now()-interval '2 days','QA cita cancelada','{"ics_import":{"status":"CANCELLED"}}');
  insert into public.interaction_participants (id,user_id,interaction_id,contact_id,role)
    values (valid_link,u,own_meeting,c,'attendee'),
           (pg_catalog.gen_random_uuid(),v,other_meeting,d,'attendee'),
           (pg_catalog.gen_random_uuid(),u,cancelled,c,'attendee');

  set constraints all immediate;
  perform pg_catalog.set_config('request.jwt.claim.sub',u::text,true);
  set local role authenticated;

  if auth.uid() is distinct from u or public.current_user_has_app_access() is not true then
    raise exception 'qa_actor_not_authenticated';
  end if;

  begin
    perform public.select_contact_coffee_date_v1(d,other_meeting);
    raise exception 'qa_accepted_foreign_contact';
  exception when raise_exception then
    if sqlerrm <> 'coffee_date_contact_ineligible' then raise; end if;
  end;

  begin
    perform public.select_contact_coffee_date_v1(c,other_meeting);
    raise exception 'qa_accepted_foreign_appointment';
  exception when raise_exception then
    if sqlerrm <> 'coffee_date_appointment_ineligible' then raise; end if;
  end;

  begin
    perform public.select_contact_coffee_date_v1(c,cancelled);
    raise exception 'qa_accepted_cancelled_appointment';
  exception when raise_exception then
    if sqlerrm <> 'coffee_date_appointment_ineligible' then raise; end if;
  end;

  begin
    update public.interaction_participants set is_coffee_date=true where id=valid_link;
    raise exception 'qa_accepted_direct_update';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.interaction_participants (user_id,interaction_id,contact_id,is_coffee_date)
      values (u,own_meeting,c,true);
    raise exception 'qa_accepted_direct_insert';
  exception when insufficient_privilege then null;
  end;

  perform public.select_contact_coffee_date_v1(c,own_meeting);
  if not exists (select 1 from public.interaction_participants where id=valid_link and is_coffee_date) then
    raise exception 'qa_own_coffee_date_not_saved';
  end if;

  reset role;
  if (select count(*) from public.interaction_participants
      where contact_id in (c,d) and is_coffee_date) <> 1 then
    raise exception 'qa_changed_unexpected_participants';
  end if;

  ctx := public.current_networking_context_r2b(u);
  -- 1: destination wins; 2: sole source transfers; 3: multiple sources fall back;
  -- 4: a cancelled destination choice does not beat the sole valid source.
  for scenario in 1..6 loop
    person_ids := array[pg_catalog.gen_random_uuid(),pg_catalog.gen_random_uuid(),pg_catalog.gen_random_uuid()];
    meeting_ids := array[pg_catalog.gen_random_uuid(),pg_catalog.gen_random_uuid(),pg_catalog.gen_random_uuid()];
    n := case when scenario=3 then 3 else 2 end;

    for j in 1..n loop
      insert into public.contacts (id,user_id,display_name,networking_status,networking_write_context)
        values(person_ids[j],u,'QA fusión '||scenario||'-'||j,
          case when scenario=6 then 'Agendado' else 'Cita concretada' end,ctx);
      if scenario=5 then continue; end if;
      insert into public.interactions (id,user_id,interaction_type,occurred_at,subject)
        values(meeting_ids[j],u,'calendar',
          now()+case when scenario=6 then interval '3 days' else interval '-3 days' end,
          'QA cita fusión '||scenario||'-'||j);
      insert into public.interaction_participants (user_id,interaction_id,contact_id,role)
        values(u,meeting_ids[j],person_ids[j],'attendee');
    end loop;

    set local role authenticated;
    for j in 1..n loop
      if scenario<>5 and (j>1 or scenario in (1,4)) then
        perform public.select_contact_coffee_date_v1(person_ids[j],meeting_ids[j]);
      end if;
    end loop;

    if scenario=4 then
      reset role;
      update public.interactions set metadata='{"ics_import":{"status":"CANCELLED"}}'::jsonb
        where id=meeting_ids[1] and user_id=u;
      set local role authenticated;
    end if;

    perform public.merge_contacts_deep_r2b(null,ctx,person_ids[1],person_ids[2:n],
      jsonb_build_object('name','QA resultado fusión','networkingStatus',
        case when scenario=6 then 'Agendado' else 'Cita concretada' end,'focus',false),
      'contact_merge');

    reset role;
    wanted := case when scenario=1 then meeting_ids[1] when scenario in (2,4,6) then meeting_ids[2] end;
    select coalesce(array_agg(interaction_id),array[]::uuid[]) into actual
      from public.interaction_participants
      where user_id=u and contact_id=person_ids[1] and is_coffee_date;
    if actual is distinct from (case when wanted is null then array[]::uuid[] else array[wanted] end) then
      raise exception 'qa_merge_wrong_selection: scenario %',scenario;
    end if;
    if (select count(distinct interaction_id) from public.interaction_participants
      where user_id=u and contact_id=person_ids[1] and interaction_id=any(meeting_ids[1:n])) <> (case when scenario=5 then 0 else n end) then
      raise exception 'qa_merge_lost_calendar_history: scenario %',scenario;
    end if;
  end loop;
end;
$$;
select 'PASS: own appointment saved; foreign contact, foreign/cancelled appointment and direct writes denied; six merges preserve calendar history, including undated and scheduled future appointments' as coffee_date_security;
rollback;
