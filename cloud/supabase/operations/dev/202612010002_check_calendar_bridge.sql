-- Validate just the two bridge bodies used by this cut. Fail before changing the gate.
do $bridge$
declare rec record; guard text; body text;
begin
 for rec in select * from (values
  ('public.calendar_manual_sync_v2(uuid,uuid,text,jsonb)','a803c67d432b24eb74d8c242d26631e4',true),
  ('public.finalize_google_connected_account_verified(uuid,text,text[])','4705a448d879fcfa35155d9deb3fc654',false)
 ) x(signature,baseline,is_writer) loop
  guard:=case when rec.is_writer then
       '  if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired for share) then raise exception ''CALENDAR_V2_RETIRED'' using errcode=''42501''; end if;'
     else
       '  if not exists(select from shared_calendar_v1.gate where singleton and not v2_retired for share) then
            p_effective_scopes:=array_remove(array_remove(p_effective_scopes,''https://www.googleapis.com/auth/calendar.readonly''),''https://www.googleapis.com/auth/calendar.events.owned.readonly'');
          end if;' end || E'\n';
  select replace(prosrc,E'\r\n',E'\n') into strict body from pg_catalog.pg_proc
    where oid=to_regprocedure(rec.signature) and proowner='postgres'::regrole and prosecdef and proconfig=array['search_path=""']
      and proretset<>rec.is_writer and not exists(select from pg_catalog.pg_proc other
        where other.pronamespace=pg_proc.pronamespace and other.proname=pg_proc.proname and other.oid<>pg_proc.oid);
  guard:=replace(guard,E'\r\n',E'\n');
  if strpos(body,E'\nbegin\n'||guard)=0 or md5(overlay(body placing '' from strpos(body,guard) for length(guard)))<>rec.baseline
  then raise exception 'STOP: bridge or original Google contract drift'; end if;
 end loop;
end $bridge$;
