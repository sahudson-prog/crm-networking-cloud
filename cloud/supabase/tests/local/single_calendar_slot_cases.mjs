import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

export async function testSlot({sql,file,call,u,s,name}){
 const pkg='202612040001_single_calendar_slot.sql';
 const pre=file('preflight/'+pkg),mig=file('migrations/'+pkg),verify=file('verifiers/'+pkg);
 const seed=randomUUID(),table='shared_calendar_v1.source';
 const insert=(kind,provider,id)=>`insert into ${table}(owner_id,id,kind,provider) values('${u}','${id}','${kind}','${provider}')`;
 sql(insert('feed','Apple',seed));
 for(const q of [pre,mig])assert.throws(()=>sql(q),/1 user\(s\) with multiple connected calendars/);
 assert.equal(sql(`select count(*) from ${table} where owner_id='${u}' and kind='feed'`),'2');
 // Stand in for an explicitly chosen unlink in the disposable legacy fixture.
 sql(`update ${table} set disconnected_at=now() where id='${seed}'`);
 assert.match(sql(pre),/PASS/);sql(mig);assert.match(sql(verify),/PASS/);
 const link=(provider,n,id=randomUUID())=>({source:id,provider,version:1,fingerprint:n.repeat(64),ciphertext:Buffer.alloc(48).toString('base64')});
 const connected=()=>call('source_list',{}).calendars.filter(r=>!r.disconnected);
 const edit=(id,action,more={})=>{const r=call('source_list',{}).calendars.find(r=>r.id===id);
   return call('source_edit',{source:id,action,generation:r.generation,revision:r.revision,...more});};
 const google=link('Google','a',s),outlook=link('Outlook','b'),apple=link('Apple','c');
 sql(`insert into shared_calendar_v1.secret values('${u}','${s}',1,decode('${google.ciphertext}','base64'),decode('${google.fingerprint}','hex'))`);
 const full=payload=>assert.throws(()=>call('connect',payload),/one_connected_feed_per_owner/);
 edit(s,'pause');full(outlook);assert.equal(call('connect',{...google,source:randomUUID()}).id,s);assert.equal(connected()[0].paused,true);
 edit(s,'resume');edit(s,'replace',{...link('Google','d',s)});full(apple);
 sql(insert('ics','ICS',randomUUID()));sql(insert('ics','ICS',randomUUID()));sql(insert('legacy_v2','Google',randomUUID()));
 edit(s,'unlink');assert.equal(connected().length,0);assert.equal(call('source_list',{}).calendars.find(r=>r.id===s).count,1);
 // Two independent runtime sessions. Hold the winner uncommitted until PostgreSQL reports the waiter.
 const rpc=p=>`select shared_calendar_v1.manual_request('${u}','connect','${JSON.stringify(p)}'::jsonb)->>'id';`;
 async function race(first,second,same){
  const children=[];
  function session(){const proc=spawn('docker',['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','cc_calendar_runtime','-d','postgres']);
   const r={proc,out:'',err:'',done:once(proc,'close')};children.push(r);
   proc.stdout.on('data',d=>r.out+=d);proc.stderr.on('data',d=>r.err+=d);return r;}
  const delay=()=>new Promise(r=>setTimeout(r,40));
  async function until(check){for(let i=0;i<100;i++){if(check())return;await delay();}throw Error('Concurrent sessions did not reach expected barrier');}
  try{const a=session();a.proc.stdin.write('begin;\n'+rpc(first)+'\n\\echo held\n');
   await until(()=>a.out.includes('held'));const b=session();
   b.proc.stdin.end("set application_name='slot-fixture-waiter';\n"+rpc(second)+'\n');
   await until(()=>sql("select exists(select from pg_stat_activity where application_name='slot-fixture-waiter' and wait_event_type='Lock')")==='t');
   a.proc.stdin.end('commit;\n');assert.equal((await a.done)[0],0);
   assert.equal((await b.done)[0],same?0:3);if(same)assert.equal(b.out.trim(),first.source);else assert.match(b.err,/one_connected_feed_per_owner/);
  }finally{for(const r of children){if(!r.proc.stdin.writableEnded)r.proc.stdin.end('rollback;\n');}await Promise.allSettled(children.map(r=>r.done));}
 }
 await race(outlook,apple,false);assert.equal(connected()[0].id,outlook.source);
 full({...link('Google','d',s)});assert.equal(sql(`select count(*) from shared_calendar_v1.secret where owner_id='${u}'`),'1');
 const remove=id=>edit(id,'remove',{token:call('removal_scope',{source:id}).token});
 remove(outlook.source);await race(apple,{...apple,source:randomUUID()},true);
 assert.equal(connected().length,1);remove(apple.source);
 const retired=link('Google','d',s);assert.equal(call('source_hint',retired).source,s);assert.equal(call('connect',retired).id,s);
 assert.equal(connected()[0].count,1);assert.equal(connected().length,1);
 console.log('PASS: conflicts STOP without mutation; paused slot; duplicate; two overlapping runtime sessions (same/different links); replace/unlink/remove/reconnect; retained events and ICS/legacy independence.');
}
