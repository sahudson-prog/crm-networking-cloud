-- Review candidate. Requires the consolidated CAL-SHARED contract including PR74 merge.
-- Rehearse against an isolated, PROD-shaped fixture; not a DEV bootstrap migration.
begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

do $baseline$
begin
  if to_regprocedure('shared_calendar_v1.enrolled(uuid)') is null
     or to_regprocedure('shared_calendar_v1.lifecycle_request(uuid,text,jsonb)') is null
     or not exists (
       select 1 from shared_calendar_v1.gate
       where singleton and v2_retired and manual_engine and manager_enabled
     )
     or not exists (select 1 from public.r2b_rollout_gate where singleton and mode='open')
     or has_function_privilege('authenticated','public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','EXECUTE')
  then raise exception 'STOP: expected CAL-SHARED PROD cutover'; end if;
  if md5((select replace(prosrc,chr(13),'') from pg_proc
           where oid=to_regprocedure('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)')))
     is distinct from '04441a9192e318cff60aa001439cc128'
  then raise exception 'STOP: contact merge differs from PR74 final baseline'; end if;
end $baseline$;

-- Do not repurpose enrolled(): its meaning stays historical membership.
create function shared_calendar_v1.owner_can_use_existing_calendar(u uuid)
returns boolean language sql stable set search_path='' as $$
 select u is not null
   and exists(select 1 from public.r2b_rollout_gate where singleton and mode='open')
   and exists(select 1 from public.app_access_status_for_user(u) where allowed)
$$;
revoke all on function shared_calendar_v1.owner_can_use_existing_calendar(uuid)
from public,anon,authenticated,service_role,supabase_auth_admin,cc_calendar_runtime;

do $patch$
declare s record; previous text; updated text; old_anchor text; new_anchor text;
begin
 for s in select * from (values
  ('shared_calendar_v1.manual_request(uuid,text,jsonb)','p_owner',' and public.current_user_has_capability(''interactions.sync_calendar'')',1),
  ('shared_calendar_v1.require_engine()','auth.uid()','not coalesce(public.current_user_has_capability(''interactions.sync_calendar''),false) or',1),
  ('shared_calendar_v1.manager_request_05(uuid,text,jsonb)','p_owner',null,2),
  ('shared_calendar_v1.lifecycle_actor(uuid)','u',null,1),
  ('shared_calendar_v1.queue_match()','u',' or not coalesce(public.current_user_has_capability(''interactions.sync_calendar''),false)',1),
  ('shared_calendar_v1.guard_dismiss()','old.user_id',null,1),
  ('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)','v_user','and public.current_user_has_capability(''interactions.sync_calendar'')',1)
 ) v(signature,actor,capability_anchor,hits)
 loop
   previous:=replace(pg_get_functiondef(to_regprocedure(s.signature)),chr(13),'');
   old_anchor:='shared_calendar_v1.enrolled('||s.actor||')';
   new_anchor:='shared_calendar_v1.owner_can_use_existing_calendar('||s.actor||')';
   if previous is null or length(previous)-length(replace(previous,old_anchor,''))<>length(old_anchor)*s.hits
   then raise exception 'STOP: calendar access baseline differs for %',s.signature; end if;
   updated:=replace(previous,old_anchor,new_anchor);
   if s.capability_anchor is not null then
     if length(updated)-length(replace(updated,s.capability_anchor,''))<>length(s.capability_anchor)
     then raise exception 'STOP: calendar capability baseline differs for %',s.signature; end if;
     updated:=replace(updated,s.capability_anchor,'');
   end if;
   execute updated;
 end loop;
end $patch$;

-- Existing pilot users retain current behavior. Preserve the original admission safeguard
-- for a newly eligible owner: never conflate two different historical interactions.
do $history$
declare source text; ddl text;
        anchor constant text := E'begin\n for r in';
        safe_anchor constant text := E'begin\n if not shared_calendar_v1.enrolled(u) and exists (\n   select 1 from shared_calendar_v1.history_input where owner_id=u and not recurring\n     and nullif(trim(ics#>>''{organizer,email}''),'''') is not null\n     and nullif(ics->>''uid'','''') is not null\n   group by lower(trim(ics#>>''{organizer,email}'')),ics->>''uid'' having count(distinct interaction_id)>1\n ) then raise exception ''CAL_HISTORY_AMBIGUOUS''; end if;\n for r in';
begin
 select replace(prosrc,chr(13),'') into source from pg_proc
 where oid=to_regprocedure('shared_calendar_v1.prepare_history(uuid)');
 if md5(source) is distinct from '20aca941505b2b10e8188c925550f454'
    or length(source)-length(replace(source,anchor,''))<>length(anchor)
 then raise exception 'STOP: shared calendar historical preparation baseline differs'; end if;
 ddl:=replace(pg_get_functiondef('shared_calendar_v1.prepare_history(uuid)'::regprocedure),chr(13),'');
 execute replace(ddl,anchor,safe_anchor);
end $history$;

commit;
