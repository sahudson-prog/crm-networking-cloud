begin read only;
do $$ declare r text;fn text;begin
 if not exists(select from shared_calendar_v1.gate where singleton and manual_engine and manager_enabled and v2_retired)
 or exists(select from shared_calendar_v1.match_work)
 or not exists(select from pg_trigger where tgname='flush_matches' and tgdeferrable and tginitdeferred and tgenabled='O')
 then raise exception 'STOP: matching gate/queue';end if;
 foreach r in array array['anon','authenticated','service_role','cc_calendar_runtime','supabase_auth_admin'] loop
 if has_function_privilege(r,'public.contact_email_delta_v1(uuid,text[],text[])','execute')<>(r='authenticated') or
 exists(select from pg_proc where oid='public.contact_email_delta_v1(uuid,text[],text[])'::regprocedure and prosecdef)
 then raise exception 'STOP: editor RLS contract';end if;
 if has_any_column_privilege(r,'shared_calendar_v1.structured_guests','select,insert,update,references') or has_any_column_privilege(r,'shared_calendar_v1.manager_matches','select,insert,update,references') or has_any_column_privilege(r,'shared_calendar_v1.match_work','select,insert,update,references')
 or has_function_privilege(r,'shared_calendar_v1.manual_request(uuid,text,jsonb)','execute')<>(r='cc_calendar_runtime') then raise exception 'STOP: private contract';end if;
 foreach fn in array array['queue_match()','flush_matches()','calendar_addresses(uuid,uuid)'] loop
 if has_function_privilege(r,'shared_calendar_v1.'||fn,'execute') then raise exception 'STOP: helper privilege';end if;end loop;
 end loop;
 if exists(select from shared_calendar_v1.manager_matches m cross join lateral jsonb_array_elements(m.links) l
 left join public.contacts c on (c.user_id,c.id)=(m.owner_id,(l->>'id')::uuid) where c.is_active is not true
 or ((l->>'backed')::boolean and (m.series or not exists(select from public.contact_emails ce where ce.user_id=m.owner_id and ce.contact_id=c.id and ce.normalized_email=m.guest_key))))
 then raise exception 'STOP: inconsistent association';end if;
end $$;
select 'PASS' result;
commit;
