-- Read only; no bodies, actor identifiers, secrets or calendar data in results.
begin read only;
set local search_path=pg_catalog;
do $check$
declare r oid:='cc_calendar_runtime'::regrole; ns oid:='shared_calendar_v1'::regnamespace; f oid;
 retired boolean; enabled boolean; reason text;
begin
 select v2_retired,manual_engine into strict retired,enabled from shared_calendar_v1.gate where singleton;
 if enabled and not retired then raise exception 'STOP: two live engines'; end if;
 if not exists(select from pg_roles where oid=r and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolbypassrls and not rolinherit)
   or exists(select from pg_auth_members where member=r or (roleid=r and member<>'postgres'::regrole))
   or has_schema_privilege(r,ns,'CREATE') or has_schema_privilege(r,'public','CREATE') or has_database_privilege(r,current_database(),'CREATE')
 then raise exception 'STOP: executor membership/DDL privileges'; end if;
 select c.relname into reason from pg_class c where relnamespace in (ns,'public'::regnamespace)
   and relkind in ('r','p','v','m','f') and (has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   or has_table_privilege(r,c.oid,'DELETE,TRUNCATE,TRIGGER')) limit 1;
 if found then raise exception 'STOP: runtime table privileges: %',reason; end if;
 f:='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure;
 if not has_schema_privilege(r,ns,'USAGE') or not has_function_privilege(r,f,'EXECUTE')
   or exists(select from pg_proc p where p.pronamespace=ns and p.oid<>f and has_function_privilege(r,p.oid,'EXECUTE'))
   or exists(select from unnest(array['anon','authenticated','service_role','supabase_auth_admin']) u
     where has_function_privilege(u,f,'EXECUTE') or has_schema_privilege(u,ns,'USAGE'))
 then raise exception 'STOP: private boundary'; end if;
 select p.proname into reason from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef
   and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype) and has_function_privilege(r,p.oid,'EXECUTE') limit 1;
 if found then raise exception 'STOP: public definer callable by runtime: %',reason; end if;
 if has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')=retired
   or not has_function_privilege('service_role','public.finalize_google_connected_account_verified(uuid,text,text[])','EXECUTE')
 then raise exception 'STOP: legacy boundary'; end if;
end $check$;
select v2_retired, manual_engine, (select rolcanlogin from pg_roles where rolname='cc_calendar_runtime') as runtime_login from shared_calendar_v1.gate where singleton;
commit;
