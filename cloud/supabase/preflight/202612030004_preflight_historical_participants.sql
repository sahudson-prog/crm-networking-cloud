-- Also the single post-failure diagnostic. No data rows, identities or function bodies returned.
begin read only;
set local search_path=pg_catalog;
do $$ declare
 anchor text:=replace($anchor$select h.*,coalesce(pp.persons,'[]') people,
    md5(jsonb_build_array(h.occurred_at,h.subject,h.ics,h.provider_key,h.recurring,pp.persons)::text) signature
    from shared_calendar_v1.history_input h left join participants pp using(interaction_id) where h.owner_id=u$anchor$,E'\r\n',E'\n');
 body text; attrs boolean; n integer; view_sig text; rpc_ok boolean;
 helper boolean:=to_regclass('shared_calendar_v1.historical_participant_emails') is not null;
begin
 select replace(prosrc,E'\r\n',E'\n'),not prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""']
 into body,attrs from pg_proc where oid=to_regprocedure('shared_calendar_v1.prepare_history(uuid)');
 n:=(length(body)-length(replace(body,anchor,'')))/length(anchor);
 view_sig:=md5(replace(pg_get_viewdef(to_regclass('shared_calendar_v1.structured_guests'),false),E'\r\n',E'\n'));
 select prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""'] and md5(replace(prosrc,E'\r\n',E'\n'))='b9344e215108e1e0d05704083e1bef5e'
 into rpc_ok from pg_proc where oid=to_regprocedure('shared_calendar_v1.manual_request(uuid,text,jsonb)');
 if current_user<>'postgres' or not exists(select from shared_calendar_v1.gate where singleton and manager_enabled and manual_engine and v2_retired)
 or not exists(select from public.r2b_rollout_gate where singleton and mode='test_only' and test_user_id is not null)
 then raise exception 'STOP: expected DEV tester gates';end if;
 if helper or md5(body) is distinct from 'b130e87047577bbeb3a6e758312ad8c4' or attrs is not true or n is distinct from 1
 or view_sig is distinct from '6296c84a26ae00b9b2e9914cdbaeab34' or rpc_ok is not true then
  raise exception 'STOP: not an intact 003 baseline; do not retry' using detail=jsonb_build_object(
   'helper_004_exists',helper,'prepare_history_body_hash',md5(body),'prepare_history_security_ok',attrs,
   'normalized_anchor_occurrences',n,'structured_guests_hash',view_sig,'rpc_003_ok',rpc_ok)::text;
 end if;
 perform p.participant_id,p.source_id,p.fingerprint from public.calendar_participant_provenance_v1 p limit 0;
end $$;
select jsonb_build_object('preflight','PASS','installation_state','003_intact','helper_004_exists',false,
 'structured_guests_003',true,'normalized_anchor_occurrences',1,'rpc_003_ok',true,
 'installed_function_contains_crlf',strpos(prosrc,chr(13)||chr(10))>0) as diagnostic
from pg_proc where oid='shared_calendar_v1.prepare_history(uuid)'::regprocedure;
commit;
