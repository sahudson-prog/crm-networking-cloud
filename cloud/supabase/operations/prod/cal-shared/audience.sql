-- Installed only on a clean target, while every shared-calendar writer is OFF.
create table shared_calendar_v1.rollout_owner(
 owner_id uuid primary key references public.profiles(id) on delete cascade,
 enrolled_at timestamptz not null default transaction_timestamp());
alter table shared_calendar_v1.rollout_owner enable row level security;
revoke all on shared_calendar_v1.rollout_owner from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

create function shared_calendar_v1.enrolled(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from shared_calendar_v1.rollout_owner a,public.r2b_rollout_gate r
 where a.owner_id=u and r.singleton and r.mode='open')
$$;
revoke all on function shared_calendar_v1.enrolled(uuid) from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

-- Preserve historical function hashes during composition. Rebind only these audited predicates
-- after the last corrective and before the single installation COMMIT.
do $cohort$
declare t record; src text; hits integer;
begin
 for t in select * from (values
 ('shared_calendar_v1.require_engine()', 'if auth.uid() is null or', 'if not shared_calendar_v1.enrolled(auth.uid()) or auth.uid() is null or',1),
 ('shared_calendar_v1.manager_request_05(uuid,text,jsonb)', 'singleton and mode=''test_only'' and test_user_id=p_owner','singleton and shared_calendar_v1.enrolled(p_owner)',2),
 ('shared_calendar_v1.lifecycle_actor(uuid)','r.mode=''test_only'' and r.test_user_id=u','shared_calendar_v1.enrolled(u)',1),
 ('shared_calendar_v1.queue_match()','r.mode=''test_only'' and r.test_user_id=u','shared_calendar_v1.enrolled(u)',1),
 ('shared_calendar_v1.guard_dismiss()','r.mode=''test_only'' and r.test_user_id=old.user_id','shared_calendar_v1.enrolled(old.user_id)',1),
 ('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)','r.mode=''test_only'' and r.test_user_id=v_user','shared_calendar_v1.enrolled(v_user)',1)
 ) v(sig,old,new,n) loop
  src:=pg_get_functiondef(t.sig::regprocedure);
  hits:=(length(src)-length(replace(src,t.old,'')))/length(t.old);
  if hits<>t.n then raise exception 'STOP: cohort boundary drift: %',t.sig;end if;
  execute replace(src,t.old,t.new);
 end loop;
end $cohort$;

alter function shared_calendar_v1.manual_request(uuid,text,jsonb) rename to lifecycle_request;
revoke execute on function shared_calendar_v1.lifecycle_request(uuid,text,jsonb) from cc_calendar_runtime;
create function shared_calendar_v1.manual_request(p_owner uuid,p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare admitted boolean;
begin
 if session_user<>'cc_calendar_runtime' or p_owner is null or jsonb_typeof(p) is distinct from 'object' then raise exception 'CAL_DENIED'; end if;
 perform set_config('request.jwt.claim.sub',p_owner::text,true);
 select coalesce(shared_calendar_v1.enrolled(p_owner) and g.manual_engine and g.manager_enabled and g.v2_retired
   and public.current_user_has_app_access() and public.current_user_has_capability('interactions.sync_calendar'),false)
   into strict admitted from shared_calendar_v1.gate g where g.singleton for share;
 if p_op='audience_status' and p='{}'::jsonb then return jsonb_build_object('available',admitted); end if;
 if not admitted then raise exception 'CAL_DENIED'; end if;
 return shared_calendar_v1.lifecycle_request(p_owner,p_op,p);
end $$;
revoke all on function shared_calendar_v1.manual_request(uuid,text,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;
grant execute on function shared_calendar_v1.manual_request(uuid,text,jsonb) to cc_calendar_runtime;
