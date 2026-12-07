begin read only;
do $$ declare u uuid;begin
 select test_user_id into strict u from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null;
 if not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and manual_engine and v2_retired)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure and strpos(prosrc,'l.links#>>''{0,backed}''')>0)
 then raise exception 'STOP: incorrect manager contract';end if;
 if exists(select from shared_calendar_v1.manager_matches m join shared_calendar_v1.structured_guests sg using(owner_id,event_id,guest_key)
 join public.contact_emails ce on ce.user_id=m.owner_id and lower(trim(ce.normalized_email))=m.guest_key
 join public.contacts c on (c.user_id,c.id)=(ce.user_id,ce.contact_id)
 where m.owner_id=u and c.is_active and not m.series and not exists(select from shared_calendar_v1.own_contacts oc where (oc.owner_id,oc.contact_id)=(u,c.id))
 and not m.links @> jsonb_build_array(jsonb_build_object('id',c.id,'backed',true)))
 then raise exception 'STOP: eligible contact without email protection'; end if;
end $$;
select 'PASS' result;
commit;
