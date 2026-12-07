begin read only;
do $$
declare r text; f text;
begin
 if not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine)
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','execute')
 then raise exception 'STOP: runtime contract'; end if;
 foreach r in array array['anon','authenticated','service_role','cc_calendar_runtime','supabase_auth_admin'] loop
   foreach f in array array['shared_calendar_v1.core_request(uuid,text,jsonb)','shared_calendar_v1.refresh_projection(uuid,uuid)'] loop
     if has_function_privilege(r,f,'execute') then raise exception 'STOP: helper accessible'; end if;
   end loop;
   if r<>'cc_calendar_runtime' and has_function_privilege(r,'shared_calendar_v1.manual_request(uuid,text,jsonb)','execute')
     then raise exception 'STOP: entry ACL'; end if;
   foreach f in array array['shared_calendar_v1.projection','shared_calendar_v1.managed_participant','shared_calendar_v1.manager_lines'] loop
     if has_any_column_privilege(r,f,'select,insert,update,references') or has_table_privilege(r,f,'delete,truncate,trigger')
       then raise exception 'STOP: private data exposed'; end if;
   end loop;
 end loop;
end $$;
select manager_enabled,v2_retired,manual_engine from shared_calendar_v1.gate where singleton;
commit;
