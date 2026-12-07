// DEV operator process, never imported by the web application. No feed or Google API calls.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fork, execFileSync } from 'node:child_process';
import http from 'node:http';
import { parseEnv } from 'node:util';
import { calendarPoolConfig, devOrigin, devProject, uuid } from '../../../web/lib/server/sharedCalendarExecutor.ts';
import { calendarKeys } from '../../../web/lib/server/sharedCalendarStore.ts';

const here=fileURLToPath(new URL('.',import.meta.url));
const web=path.resolve(here,'../../../web'), entry=fileURLToPath(import.meta.url);
const requireWeb=createRequire(path.join(web,'package.json'));
const {Client}=requireWeb('pg');
const sql=name=>readFile(path.join(here,'202612010002_'+name+'.sql'),'utf8');
const stateSQL='select v2_retired,manual_engine,(select rolcanlogin from pg_catalog.pg_roles where rolname=\'cc_calendar_runtime\') as login from shared_calendar_v1.gate where singleton';
function need(ok){if(!ok) throw Error('contract');}
async function state(c,retired,enabled){
  const {rows}=await c.query(stateSQL);
  need(rows.length===1 && rows[0].v2_retired===retired && rows[0].manual_engine===enabled && rows[0].login===true);
}
async function config(){
  // Source already used for Calendar DEV; read only this registered worktree and never export its file.
  const trees=execFileSync('git',['worktree','list','--porcelain'],{cwd:web,encoding:'utf8'}).trim().split(/\r?\n\r?\n/);
  const tree=trees.find(t=>t.split(/\r?\n/).includes('branch refs/heads/codex/calendar-independent'));
  need(tree);
  const source=tree.split(/\r?\n/)[0].slice('worktree '.length);
  const vars=parseEnv(await readFile(path.join(source,'cloud/web/.env.local'),'utf8'));
  need(vars.NEXT_PUBLIC_SUPABASE_URL===devOrigin && (vars.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || vars.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    && vars.GOOGLE_OAUTH_CLIENT_ID && vars.SUPABASE_SERVICE_ROLE_KEY);
  return vars;
}
async function actor(c){
  const {rows}=await c.query("select test_user_id as id from public.r2b_rollout_gate where singleton and mode='test_only'");
  need(rows.length===1 && uuid.test(rows[0].id));
  await c.query('begin read only');
  try {
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,true)",[rows[0].id]);
    need((await c.query("select public.current_user_has_app_access() and public.current_user_has_capability('interactions.sync_calendar') as allowed")).rows[0]?.allowed===true);
  } finally { await c.query('rollback'); }
  return rows[0].id;
}

export async function preparePreview(e){
  const build=path.join(web,'.next');
  if(existsSync(build)) need(await realpath(build)===path.join(await realpath(web),'.next') && !existsSync(path.join(build,'dev/lock')));
  const child=fork(entry,['--serve'],{cwd:web,env:e,execArgv:['--experimental-strip-types'],stdio:['ignore','ignore','ignore','ipc'],detached:true,windowsHide:true});
  try{
    const port=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('startup timeout')),90000);
      child.once('message',m=>{clearTimeout(timer);if(Number.isInteger(m?.port)&&m.port>0)resolve(m.port);else reject(Error('startup'));});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('startup'));});
      child.once('error',err=>{clearTimeout(timer);reject(err);});
    });
    const url='http://127.0.0.1:'+port;
    const ready=async()=>{
      // No token: this returns before Supabase Auth, binding the executor, or reading any source.
      const res=await fetch(url+'/api/shared-calendar/manual',{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000)});
      need(res.status===401 && (await res.json()).error==='session_required');
    };
    await ready();
    return {url,ready,commit:async()=>{
      await new Promise((yes,no)=>{
        const t=setTimeout(()=>no(Error('handoff')),5000);
        child.once('message',m=>{clearTimeout(t);if(m==='kept')yes();else no(Error('handoff'));});
        child.send('keep',err=>{if(err){clearTimeout(t);no(err);}});
      });
      child.disconnect();child.unref();
    },stop:()=>child.kill()};
  }catch(err){child.kill();throw err;}
}

async function serve(){
  let keep=false;
  process.on('message',m=>{if(m==='keep'){keep=true;process.send('kept');}});
  process.on('disconnect',()=>{if(!keep)process.exit(1);});
  let handle;
  const server=http.createServer((req,res)=>handle?handle(req,res):(res.writeHead(503),res.end()));
  await new Promise((yes,no)=>server.once('error',no).listen(0,'127.0.0.1',yes));
  const port=server.address().port;
  const app=requireWeb('next')({dev:true,webpack:true,dir:web,hostname:'127.0.0.1',port});
  await app.prepare();handle=app.getRequestHandler();
  process.send({port});
}

export async function sequence(x,stage){
  stage('preflight');await x.pre();
  stage('runtime');await x.runtime();
  stage('retirada: si se pierde respuesta, reconciliar antes de repetir');await x.retire();
  stage('rechazo legacy: no activar');await x.negative();
  stage('activacion: si se pierde respuesta, reconciliar antes de repetir');await x.enable();
  stage('verificacion final: ante fallo, cerrar entrada y reconciliar');await x.final();
}

async function cutover(){
  let step='preparacion local',c,preview,adminConfig,attempted=false;
  try{
    const raw=[];for await(const part of process.stdin)raw.push(part);
    const {admin,ca,endpoint,vault}=JSON.parse(Buffer.concat(raw).toString());
    const vars=await config();
    const env={...process.env,...vars,NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_CALENDAR_V2_RETIRED:'1',SHARED_CALENDAR_DEV_MANUAL:'1',
      SHARED_CALENDAR_DB_HOST:endpoint,SHARED_CALENDAR_DB_PORT:'5432',SHARED_CALENDAR_DB_CA_PEM:ca,
      SHARED_CALENDAR_DB_PASSWORD:vault.password,SHARED_CALENDAR_KEYRING:JSON.stringify(vault.ring),
      SHARED_CALENDAR_HMAC_KEY:vault.hmac,SHARED_CALENDAR_HMAC_SHA256:vault.pin};
    calendarKeys(env.SHARED_CALENDAR_KEYRING,vault.hmac,vault.pin);
    const base=calendarPoolConfig(env);
    adminConfig={...base,user:'postgres.'+devProject,password:admin,application_name:'coffeecito_calendar_dev_cutover'};
    c=new Client(adminConfig);
    c.on('error',()=>{});await c.connect();
    let tester;
    await sequence({
      pre:async()=>{
        need((await c.query("select session_user=current_user and current_user='postgres' and current_database()='postgres' as ok")).rows[0].ok);
        await state(c,false,false);await c.query(await sql('check_calendar_bridge'));tester=await actor(c);
      },
      runtime:async()=>{preview=await preparePreview({...env,SHARED_CALENDAR_DEV_TESTER:tester});},
      retire:async()=>{const stmt=await sql('retire_calendar_v2');attempted=true;await c.query(stmt);await state(c,true,false);},
      negative:async()=>{
        await c.query(await sql('probe_retired_v2'));
        await preview.ready();
      },
      enable:async()=>{await c.query(await sql('enable_manual'));},
      final:async()=>{await state(c,true,true);await preview.ready();await preview.commit();}
    },s=>{step=s;});
    console.log('PASS: DEV true/true/true; V2 denegado; ruta manual protegida; sin lecturas. Runtime: '+preview.url);
  }catch(err){
    preview?.stop();
    // Map only known diagnostics. Never log pg/Next errors or request arguments.
    const reason=new Map([
      ['STOP: active or unobservable client transaction; retry in a quiet window','transaccion activa o no observable'],
      ['STOP: live or ambiguous V2 lease','lease V2 activa o ambigua'],
      ['STOP: bridge or original Google contract drift','puente Google distinto del aprobado'],
      ['STOP: inherited legacy access','permiso legacy heredado'],
      ['STOP: legacy writer not owner-only','ACL de escritor legacy inesperada'],
      ['STOP: legacy boundary drift','frontera OAuth/Calendar inesperada'],
      ['55P03','timeout de lock'],['28P01','autenticacion administrativa rechazada']
    ]);
    console.error('STOP: '+step+' ('+(reason.get(err?.message)??reason.get(err?.code)??'control no acreditado')+'). No repetir ni reabrir V2 automaticamente.');
    if(attempted){
      // End the original session first, including an aborted transaction. Never replay a COMMIT.
      await c.end().catch(()=>{});c=undefined;
      const check=new Client(adminConfig);check.on('error',()=>{});
      try{
        await check.connect();
        const {rows}=await check.query(stateSQL);
        need(rows.length===1 && ['v2_retired','manual_engine','login'].every(k=>typeof rows[0][k]==='boolean'));
        console.error('Estado observado (retirada/motor/LOGIN): '+[rows[0].v2_retired,rows[0].manual_engine,rows[0].login].join('/'));
      }catch{console.error('Estado remoto desconocido: falta lectura de reconciliacion.');}
      finally{await check.end().catch(()=>{});}
    }
    process.exitCode=1;
  }finally{if(c)await c.end().catch(()=>{});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]==='--serve' && process.send) serve().catch(()=>process.exit(1));
  else if(process.argv[2]==='--execute') await cutover();
  else process.exitCode=1;
}
