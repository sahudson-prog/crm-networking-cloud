begin read only;
do $verify$
begin
 if not exists(select from pg_index i join pg_class idx on idx.oid=i.indexrelid join pg_am am on am.oid=idx.relam
  where i.indexrelid=to_regclass('shared_calendar_v1.one_connected_feed_per_owner')
  and i.indrelid='shared_calendar_v1.source'::regclass and i.indisunique and i.indisvalid and i.indisready
  and i.indimmediate and i.indislive and am.amname='btree' and i.indnatts=1 and i.indnkeyatts=1
  and pg_get_indexdef(i.indexrelid,1,false)='owner_id'
  and pg_get_expr(i.indpred,i.indrelid)='((kind = ''feed''::text) AND (disconnected_at IS NULL) AND (removed_at IS NULL))')
 then raise exception 'STOP: unexpected calendar slot index'; end if;
end $verify$;
select 'PASS: one connected feed per owner, including paused' as verification;
rollback;
