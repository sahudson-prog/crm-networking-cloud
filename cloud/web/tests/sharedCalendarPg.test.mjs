import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import net from "node:net";
import tls from "node:tls";
import {once} from "node:events";
import {Pool} from "pg";
import {calendarPoolConfig,devOrigin,devProject,portForOwner} from "../lib/server/sharedCalendarExecutor.ts";

const owner="abcde010-1234-4321-b000-000000000001", other=owner.replace(/1$/,"2");
const direct="db."+devProject+".supabase.co", pooler="aws-0-us-east-1.pooler.supabase.com";
const dbError={message:"calendar_database_failed"};
function mockPool({permitted=true,fail="",rows=[{result:{revision:8}}]}={}) {
 const calls=[],releases=[];let connects=0;
 const pool={async connect(){
   connects++;
   if(fail==="connect")throw Error("synthetic-private-detail");
   return {async query(text,params){
     calls.push({text,params});
     if(text===fail||fail==="manual"&&params)throw Error("synthetic-private-detail");
     if(text.includes("session_user"))return {rows:[{permitted}]};
     return params?{rows}:{rows:[]};
   },release(destroy){releases.push(destroy);}};
 }};
 return {pool,calls,releases,get connects(){return connects;}};
}
test("one checkout per operation, local timeouts, fixed unnamed query, no sticky owner",async()=>{
 const m=mockPool(), payload={source:"fixture",note:"quotes ' and newline\n"};
 for(const u of [owner,other]) assert.deepEqual(await portForOwner(m.pool,u)("apply",payload),{revision:8});
 assert.equal(m.connects,2);assert.deepEqual(m.releases,[false,false]);
 assert.deepEqual(m.calls.filter(x=>x.params).map(x=>x.params),[owner,other].map(u=>[u,"apply",JSON.stringify(payload)]));
 assert.equal(m.calls[0].text,"BEGIN");assert.match(m.calls[1].text,/statement_timeout.+true/);
 assert.equal(m.calls[2].text,"select shared_calendar_v1.manual_request($1::uuid,$2::text,$3::jsonb) as result");
 assert.equal(m.calls[3].text,"COMMIT");
});
test("no blind retry or raw errors, including lost acknowledgement after apply",async()=>{
 for(const fail of ["connect","BEGIN","manual","COMMIT"]){
   const m=mockPool({fail});
   await assert.rejects(portForOwner(m.pool,owner)("apply",{run:"same-ticket"}),dbError);
   assert.equal(m.connects,1);assert.deepEqual(m.releases,fail==="connect"?[]:[true]);
   assert.equal(m.calls.filter(x=>x.params).length,["manual","COMMIT"].includes(fail)?1:0);
 }
 const m=mockPool({permitted:false});await assert.rejects(portForOwner(m.pool,owner)("claim",{}),dbError);
 assert.equal(m.calls.some(x=>x.params),false);assert.deepEqual(m.releases,[true]);
 const invalid=mockPool();await assert.rejects(portForOwner(invalid.pool,owner)("sql",{}),/calendar_operation_invalid/);
 assert.equal(invalid.connects,0);
});

test("calendar slot conflict is specific to connect and its unique index",async()=>{
 const constraint={code:"23505",schema:"shared_calendar_v1",table:"source",constraint:"one_connected_feed_per_owner"};
 for(const [operation,detail,expected] of [["connect",constraint,"calendar_slot_occupied"],["source_edit",constraint,"calendar_database_failed"],
   ["connect",{...constraint,constraint:"other_key"},"calendar_database_failed"],["connect",{...constraint,code:"40001"},"calendar_database_failed"]]){
   const releases=[];
   const pool={async connect(){return {async query(text,params){if(params)throw detail;return {rows:[{permitted:true}]};},release(destroy){releases.push(destroy);}};}};
   await assert.rejects(portForOwner(pool,owner)(operation,{}),{message:expected});assert.deepEqual(releases,[true]);
 }
});

test("real pg TLS negotiation: trusted hostname only, no plaintext fallback",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"cc-calendar-pg-"));
 const sockets=new Set();let server;
 try{
   const cfg=join(dir,"fixture.cnf");writeFileSync(cfg,"[req]\ndistinguished_name=dn\n[dn]\n");
   for(const n of ["server","other"]) execFileSync("openssl",["req","-config",cfg,"-x509","-newkey","rsa:2048","-nodes","-days","1",
     "-subj","/CN=fixture","-addext","subjectAltName=DNS:"+direct,"-keyout",join(dir,n+".key"),"-out",join(dir,n+".pem")],{stdio:"ignore",timeout:15000});
   const ca=readFileSync(join(dir,"server.pem"),"utf8"),wrong=readFileSync(join(dir,"other.pem"),"utf8");
   const env={NEXT_PUBLIC_SUPABASE_URL:devOrigin,SHARED_CALENDAR_DB_HOST:direct,SHARED_CALENDAR_DB_CA_PEM:ca,SHARED_CALENDAR_DB_PASSWORD:"fixture-password"};
   const config=calendarPoolConfig(env);
   const pc=calendarPoolConfig({...env,SHARED_CALENDAR_DB_HOST:pooler,SHARED_CALENDAR_DB_PORT:"6543"});
   assert.equal(config.user,"cc_calendar_runtime");assert.equal(pc.user,"cc_calendar_runtime."+devProject);
   assert.equal(pc.ssl.rejectUnauthorized,true);assert.equal(pc.ssl.servername,pooler);assert.equal(config.max,2);
   for(const extra of [{NEXT_PUBLIC_SUPABASE_URL:"https://another.supabase.co"},{SHARED_CALENDAR_DB_HOST:"localhost"},
     {SHARED_CALENDAR_DB_HOST:pooler+".invalid"},{SHARED_CALENDAR_DB_PORT:"6543"},{SHARED_CALENDAR_DB_PASSWORD:""},
     {SHARED_CALENDAR_DB_CA_PEM:"invalid"},{PGOPTIONS:"unsafe"},{NODE_TLS_REJECT_UNAUTHORIZED:"0"}])
       assert.throws(()=>calendarPoolConfig({...env,...extra}),/calendar_runtime_config/);

   // An isolated PostgreSQL TLS handshake peer; it implements no application SQL.
   let startups=0,refuse=false;
   const peer=tls.createServer({cert:ca,key:readFileSync(join(dir,"server.key"))},socket=>{
     socket.on("error",()=>{});socket.once("data",()=>{
       startups++;
       socket.write(Buffer.from("5200000008000000005a0000000549","hex")); // AuthenticationOk + ReadyForQuery
     });
   });
   server=net.createServer(socket=>{
     sockets.add(socket);socket.on("error",()=>{});socket.once("close",()=>sockets.delete(socket));
     socket.once("data",packet=>{
       assert.equal(packet.toString("hex"),"0000000804d2162f");
       if(refuse){socket.end("N");return;}
       socket.write("S");peer.emit("connection",socket);
     });
   });
   server.listen(0,"127.0.0.1");await once(server,"listening");
   const dial=async c=>{
     const pool=new Pool({...c,host:"127.0.0.1",port:server.address().port});
     try{(await pool.connect()).release(true);}finally{await pool.end();}
   };
   await dial(config);
   await assert.rejects(dial(calendarPoolConfig({...env,SHARED_CALENDAR_DB_CA_PEM:wrong})),/self.signed|unable to verify|issuer/i);
   await assert.rejects(dial(pc),{code:"ERR_TLS_CERT_ALTNAME_INVALID"});
   refuse=true;await assert.rejects(dial(config),/does not support SSL/);
   assert.equal(startups,1);
 }finally{
   for(const sock of sockets)sock.destroy();
   if(server?.listening)await new Promise(resolve=>server.close(resolve));
   rmSync(dir,{recursive:true,force:true});
 }
});
