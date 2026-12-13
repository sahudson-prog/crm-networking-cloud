begin;

-- Keep the existing ownership, permissions and lifecycle filters. Change only
-- eligibility for selecting/preserving a scheduled coffee; no data backfill.
do $patch$
declare
  item record;
  body text;
  ddl text;
  old_states text;
  old_time constant text := 'i.occurred_at < statement_timestamp()';
  next_time text;
  next_states text;
begin
  for item in
    select * from (values
      ('public.select_contact_coffee_date_v1(uuid,uuid,boolean)'::regprocedure,
       'c46c9b0108c58f4489c40d81edd3aae4', true),
      ('public.merge_contacts_deep(uuid,uuid[],jsonb,text)'::regprocedure,
       '0cce7706213144cfff3038eabe28bf18', false)
    ) as expected(fn, hash, chooser)
  loop
    old_states := case when item.chooser
      then 'c.networking_status in (''Cita concretada'', ''Agradecimiento enviado'')'
      else 'c.networking_status in (''Cita concretada'',''Agradecimiento enviado'')'
    end;
    select pg_catalog.replace(prosrc, pg_catalog.chr(13), '')
      into body from pg_catalog.pg_proc
      where oid=item.fn and prosecdef and pg_catalog.pg_get_userbyid(proowner)='postgres';
    if pg_catalog.md5(body) is distinct from item.hash
       or (pg_catalog.length(body)-pg_catalog.length(pg_catalog.replace(body,old_states,'')))<>pg_catalog.length(old_states)
       or (pg_catalog.length(body)-pg_catalog.length(pg_catalog.replace(body,old_time,'')))<>pg_catalog.length(old_time) then
      raise exception 'coffee_nullable_contract_changed: %', item.fn;
    end if;
    if item.chooser then
      next_states := 'c.networking_status in (''Agendado'', ''Cita concretada'', ''Agradecimiento enviado'')';
      next_time := $rule$i.occurred_at is not null and (
        i.occurred_at < statement_timestamp() or
        (not p_only_unselected and exists (
          select 1 from public.contacts c
          where c.user_id=owner_id and c.id=p_contact_id and c.networking_status='Agendado'
        ))
      )$rule$;
    else
      next_states := $rule$coalesce(p_result->>'networkingStatus','Pendiente') in ('Agendado','Cita concretada','Agradecimiento enviado')$rule$;
      next_time := $rule$i.occurred_at is not null and (
        i.occurred_at < statement_timestamp() or coalesce(p_result->>'networkingStatus','Pendiente')='Agendado'
      )$rule$;
    end if;
    ddl := pg_catalog.pg_get_functiondef(item.fn);
    execute pg_catalog.replace(pg_catalog.replace(ddl,old_states,next_states),old_time,next_time);
  end loop;
end;
$patch$;

commit;
