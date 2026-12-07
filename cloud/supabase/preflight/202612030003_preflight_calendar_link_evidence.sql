begin read only;
do $$ begin
 if current_user <> 'postgres' or not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and manual_engine and v2_retired)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
 and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='bee1951d0c33960ec2c351952c4f6fd2')
 then raise exception 'STOP: expected DEV matching contract 202612030002';end if;
end $$;
select 'PASS' preflight;
commit;
