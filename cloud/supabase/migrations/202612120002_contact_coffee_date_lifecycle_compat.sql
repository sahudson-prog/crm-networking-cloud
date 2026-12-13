begin;

-- Historic DEV does not have interactions.is_deleted. Newer schemas do.
-- Inspect the optional field without weakening the existing metadata/source
-- cancellation checks or changing ownership, grants or search_path.
do $patch$
declare
  fn regprocedure;
  expected_hash text;
  body text;
  ddl text;
  old_check constant text := 'not i.is_deleted';
  new_check constant text := 'pg_catalog.to_jsonb(i)->''is_deleted'' is distinct from ''true''::jsonb';
begin
  for fn, expected_hash in
    select * from (values
      ('public.select_contact_coffee_date_v1(uuid,uuid,boolean)'::regprocedure,
       '0b1140eb5614699d739e0e2bf41d1de9'),
      ('public.merge_contacts_deep(uuid,uuid[],jsonb,text)'::regprocedure,
       '20cde2fe4de5302e52e44b1f07cbca0a')
    ) as expected(function_id, body_hash)
  loop
    select pg_catalog.replace(prosrc,pg_catalog.chr(13),'')
      into body from pg_catalog.pg_proc
      where oid=fn and prosecdef and pg_catalog.pg_get_userbyid(proowner)='postgres';
    if pg_catalog.md5(body) is distinct from expected_hash
      or (pg_catalog.length(body)-pg_catalog.length(pg_catalog.replace(body,old_check,'')))<>pg_catalog.length(old_check) then
      raise exception 'coffee_date_legacy_compat_contract_changed: %',fn;
    end if;

    ddl := pg_catalog.pg_get_functiondef(fn);
    execute pg_catalog.replace(ddl,old_check,'('||new_check||')');
  end loop;
end;
$patch$;

commit;
