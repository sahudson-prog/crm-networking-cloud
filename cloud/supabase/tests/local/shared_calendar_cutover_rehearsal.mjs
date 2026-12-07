// Rehearse only the cutover, using the real legacy bodies and dormant bridge in a disposable cluster.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8').replaceAll('\r\n','\n');
const op=n=>read('operations/dev/202612010002_'+n+'.sql');
const mig=n=>read('migrations/'+n+'.sql');
function part(s,first,end){
  const i=s.indexOf(first),j=s.indexOf(end,i+first.length);
  assert.ok(i>=0 && j>i);return s.slice(i,j+end.length);
}
const probe=op('probe_retired_v2');
const helpers=[...probe.matchAll(/'(public\.(?!calendar_manual_sync_v2\()[a-z0-9_]+\([^']*\))'::regprocedure/g)].map(m=>m[1]);
assert.equal(helpers.length,6);
const fixture=[
  "set check_function_bodies=off; create role anon; create role authenticated; create role service_role; create role supabase_auth_admin; create role cc_calendar_runtime login noinherit;",
  "alter default privileges revoke execute on functions from public; create schema shared_calendar_v1; create table shared_calendar_v1.gate(singleton boolean, v2_retired boolean, manual_engine boolean); insert into shared_calendar_v1.gate values(true,false,false); create table public.calendar_sync_state_v2(active_run uuid,lease_until timestamptz);",
  ...helpers.map(s=>"create function "+s+" returns void language plpgsql as $$begin null; end$$;"),
  part(mig('202611060004_calendar_admin_only'),'create function public.calendar_manual_sync_v2','end $$;'),
  part(mig('202611060001_calendar_independent'),'create or replace function public.finalize_google_connected_account_verified(','\n$$;'),
  'grant execute on function public.calendar_manual_sync_v2(uuid,uuid,text,jsonb) to authenticated; grant execute on function public.finalize_google_connected_account_verified(uuid,text,text[]) to service_role;',
  part(mig('202612010002_shared_calendar_manual_runtime'),'do $bridge$','end $bridge$;')
].join('\n');
const sql=[fixture,op('check_calendar_bridge'),op('retire_calendar_v2'),probe,op('enable_manual'),
  "do $$begin if not exists(select from shared_calendar_v1.gate where v2_retired and manual_engine) then raise exception 'final gates'; end if; end$$;"].join('\n');
const script='set -eu; export PATH="$(pg_config --bindir):$PATH" PGHOST=/tmp PGDATABASE=postgres; initdb --no-sync --locale=C -U postgres -D /tmp/cluster >/dev/null; pg_ctl -D /tmp/cluster -o "-k /tmp -c listen_addresses=" -l /tmp/testlog -w start >/dev/null; exec psql -X -qAtw -v ON_ERROR_STOP=1';
const result=spawnSync('docker',['--host','npipe:////./pipe/dockerDesktopLinuxEngine','run','--pull=never','--rm','-i','--network','none','--user','postgres','--tmpfs','/tmp:rw,mode=1777','--entrypoint','/bin/bash','public.ecr.aws/supabase/postgres:17.11.0.004','-c',script],{input:sql,encoding:'utf8',timeout:60000});
if(result.status!==0)throw Error(result.stderr||result.error?.message||'local rehearsal failed');
console.log('PASS: synthetic PostgreSQL, exact bridge, V2 cutoff, old client denied, manual gate enabled.');
