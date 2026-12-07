-- Read only. Reused in the installation transaction; the installation does not change either active gate.
do $baseline$
begin
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and v2_retired and manual_engine)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 or to_regprocedure('shared_calendar_v1.core_request(uuid,text,jsonb)') is not null
 or not exists(select from pg_proc where oid='shared_calendar_v1.manual_request(uuid,text,jsonb)'::regprocedure
   and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""']
   and md5(replace(prosrc,E'\r\n',E'\n'))='46ffcba8fce6d3393db6e4557960a2b5')
 or not has_function_privilege('cc_calendar_runtime','shared_calendar_v1.manual_request(uuid,text,jsonb)','EXECUTE')
 or not exists(select from pg_roles where rolname='cc_calendar_runtime' and rolcanlogin)
 then raise exception 'STOP: DEV manager baseline mismatch'; end if;
 perform i.id,i.user_id,i.subject,i.occurred_at,i.user_notes_raw,i.metadata from public.interactions i limit 0;
 perform p.id,p.interaction_id,p.contact_id,p.role,p.email_identity from public.interaction_participants p limit 0;
 perform d.revision,l.mandatory_omission from shared_calendar_v1.decision d,shared_calendar_v1.line_state l limit 0;
end $baseline$;
