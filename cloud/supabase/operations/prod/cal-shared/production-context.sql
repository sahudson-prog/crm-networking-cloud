-- The runner must also pin the connection to project ppowxoglqspwvsgyxlft with verify-full.
do $prod$
begin
 if current_user <> 'postgres' or session_user <> 'postgres' or
    not exists(select from public.r2b_rollout_gate where singleton and mode='open' and test_user_id is null)
    or exists(select from pg_attribute where attrelid='public.r2b_rollout_gate'::regclass and attname='additional_test_user_ids' and not attisdropped)
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.set_r2b_rollout_gate(text,uuid)'))
       is distinct from '867ff4ec5f934c919d7787342e74a70f'
    or to_regprocedure('public.bootstrap_public_registration_v1()') is null
 then raise exception 'STOP: expected integrated PROD baseline; never change R2-B to satisfy this check';end if;
end $prod$;
