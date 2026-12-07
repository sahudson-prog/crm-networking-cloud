begin read only;
do $$
declare u uuid; r text; rel text; f text;
begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only';
 if u is null or not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and v2_retired and manual_engine)
 then raise exception 'STOP: unexpected DEV gates'; end if;
 if exists(select from shared_calendar_v1.manager_lines l join shared_calendar_v1.owner_mail m on (m.owner_id,m.email)=(l.owner_id,l.guest_key) where l.owner_id=u)
 or exists(select from shared_calendar_v1.manager_lines l join shared_calendar_v1.own_contacts c using(owner_id,contact_id) where l.owner_id=u)
 or exists(select from shared_calendar_v1.manager_lines where owner_id=u and series and not omitted)
 or exists(select from shared_calendar_v1.manager_lines where owner_id=u group by event_id,guest_key having count(*)<>1)
 or exists(select from shared_calendar_v1.observation o where o.owner_id=u and o.present and not o.cancelled and not exists(
 select from shared_calendar_v1.manager_lines l where (l.owner_id,l.event_id)=(u,o.event_id)))
 then raise exception 'STOP: inconsistent manager visibility'; end if;
 foreach r in array array['anon','authenticated','service_role','supabase_auth_admin','cc_calendar_runtime'] loop
   foreach rel in array array['history_origin','owner_mail','own_contacts','history_input','manager_lines'] loop
    if has_any_column_privilege(r,'shared_calendar_v1.'||rel,'select,insert,update,references') or has_table_privilege(r,'shared_calendar_v1.'||rel,'delete,truncate,trigger')
    then raise exception 'STOP: private relation exposed'; end if;
   end loop;
   foreach f in array array['prepare_history(uuid)','ensure_fallback(uuid)','refresh_projection(uuid,uuid)'] loop
    if has_function_privilege(r,'shared_calendar_v1.'||f,'EXECUTE') then raise exception 'STOP: helper exposed'; end if;
   end loop;
   if has_function_privilege(r,'shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')<>(r='cc_calendar_runtime')
   then raise exception 'STOP: unexpected entry access'; end if;
 end loop;
end $$;
select 'PASS' result,count(*) filter(where not omitted and contact_id is null) pending,
 count(*) filter(where not omitted and contact_id is not null) linked,count(*) filter(where omitted) omitted
 from shared_calendar_v1.manager_lines where owner_id=(select test_user_id from public.r2b_rollout_gate where singleton);
commit;
