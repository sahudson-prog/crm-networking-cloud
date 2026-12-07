import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {prodOrigin,productionCalendarRuntime} from '../lib/sharedCalendarEnvironment.ts';
const code=ts.transpileModule(readFileSync(new URL('../app/api/shared-calendar/manual/route.ts',import.meta.url),'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const url='https://dev.invalid',user='c2e841bf-f539-446c-b844-662719dfa526';
function route(env,sub=user) {
 const calls=[],exports={};
 const require=name=>name.includes('supabase-js')?{createClient:()=>({auth:{getUser:async t=>({data:{user:t==='verified'?{id:sub}:null},error:null})}})}
 :name.endsWith('Executor')?{devOrigin:url,prodOrigin,productionCalendarRuntime,uuid:/^[0-9a-f-]{36}$/,bindManual:id=>{assert.equal(id,user);return async(op)=>{calls.push(op);return op==='audience_status'?{available:false}:{ok:true};};}}
 :{calendarKeys:()=>({}),registerFeed:async()=>{calls.push('connect');return {id:user};},runFeed:async()=>{calls.push('read');return {name:'Test',revision:2,individualEvents:1,identifiedGuests:1,excludedSeries:1};}};
 vm.runInNewContext(code,{exports,require,process:{env},Response,Buffer});
 return {calls,run:async(body,token)=>exports.POST(new Request(url,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}))};
}
test('only a pinned production deployment can ask the verified owner database cohort',async()=>{
 const env={VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:prodOrigin,NEXT_PUBLIC_SHARED_CALENDAR_PROD:'1',SHARED_CALENDAR_PROD_MANUAL:'1'};
 for(const delta of [{VERCEL_ENV:'preview'},{NEXT_PUBLIC_SUPABASE_URL:url},{SHARED_CALENDAR_DEV_TESTER:user},{SHARED_CALENDAR_PROD_MANUAL:undefined}]){
   assert.equal((await route({...env,...delta}).run({operation:'availability'},'verified')).status,404);
 }
 const r=route(env);
 assert.equal((await r.run({operation:'availability'})).status,401);
 assert.deepEqual(await (await r.run({operation:'availability'},'verified')).json(),{available:false});
 assert.deepEqual(r.calls,['audience_status']);
});
test('manual API fails closed, never accepts owner or snapshot, returns only ID or completion',async()=>{
 const config={SHARED_CALENDAR_DEV_MANUAL:'1',SHARED_CALENDAR_DEV_TESTER:user,NEXT_PUBLIC_SUPABASE_URL:url};
 const data={operation:'connect',link:'fixture'};
 assert.equal((await route({}).run(data)).status,404);
 assert.equal((await route({...config,NEXT_PUBLIC_SUPABASE_URL:'other'}).run(data)).status,404);
 assert.equal((await route(config).run(data)).status,401);
 assert.equal((await route(config).run(data,'invalid')).status,401);
 assert.equal((await route(config,'other').run(data,'verified')).status,403);
 const r=route(config);
 assert.deepEqual(await (await r.run({operation:'availability'},'verified')).json(),{available:true});
 for(const body of [{...data,owner:user},{operation:'apply',snapshot:{}},{...data,link:'a'.repeat(8200)}])assert.equal((await r.run(body,'verified')).status,400);
 assert.deepEqual(r.calls,[]);
 assert.deepEqual(await (await r.run(data,'verified')).json(),{id:user});
 assert.deepEqual(await (await r.run({operation:'read',source:user},'verified')).json(),{status:'read',name:'Test',revision:2,individualEvents:1,identifiedGuests:1,excludedSeries:1});
 assert.deepEqual(r.calls,['connect','read']);
});
test('matching: options and edit bind owner, intent, revision and an optional single address',async()=>{
 const r=route({SHARED_CALENDAR_DEV_MANUAL:'1',SHARED_CALENDAR_DEV_TESTER:user,NEXT_PUBLIC_SUPABASE_URL:url});
 const base={event:user,guest:'a@example.invalid',contact:user,revision:0,evidence:'a'.repeat(32)};
 for(const input of [{operation:'manager_options',...base,owner:user},{operation:'manager_edit',...base,intent:'override'},
 {operation:'manager_edit',...base,intent:'toggle',contact:null,add_email:'a@example.invalid'}])assert.equal((await r.run(input,'verified')).status,400);
 assert.equal((await r.run({operation:'manager_options',...base},'verified')).status,200);
 assert.equal((await r.run({operation:'manager_edit',...base,intent:'link',add_email:'a@example.invalid'},'verified')).status,200);
 assert.deepEqual(r.calls,['manager_options','manager_edit']);
});
test('manager API binds only the authorized tester, rejects snapshots, actor injection and malformed decisions',async()=>{
 const c={SHARED_CALENDAR_DEV_MANUAL:'1',SHARED_CALENDAR_DEV_TESTER:user,NEXT_PUBLIC_SUPABASE_URL:url};
 const r=route(c), list={operation:'manager_list',after:0};
 const save={operation:'manager_save',event:user,guest:'',contact:user,omitted:false,revision:0,evidence:'a'.repeat(32)};
 assert.equal((await route(c,'other').run(list,'verified')).status,403);
 for(const input of [{...list,owner:user},{...save,owner:user},{...save,revision:-1},{...save,choices:{a:'invalid'}}]){
   assert.equal((await r.run(input,'verified')).status,400);
 }
 assert.deepEqual(r.calls,[]);
 assert.equal((await r.run(list,'verified')).status,200);
 assert.equal((await r.run(save,'verified')).status,200);
 assert.deepEqual(r.calls,['manager_list','manager_save']);
});
