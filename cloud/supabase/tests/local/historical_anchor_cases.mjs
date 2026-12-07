export function testAnchor({sql,file,docker,name,equal,denied}){
 const mig=file('migrations/202612030004_historical_participants.sql'),pre=file('preflight/202612030004_preflight_historical_participants.sql'),
  ver=file('verifiers/202612030004_verify_historical_participants.sql');
 // -c preserves the actual pasted bytes; line-oriented psql input may hide this regression.
 const raw=s=>docker(['exec',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','postgres','-d','postgres','-c',s]);
 const lf=s=>s.replaceAll('\r\n','\n'),crlf=s=>lf(s).replaceAll('\n','\r\n'),mixed=s=>lf(s).split('\n').map((l,i)=>l+(i%2?'\r':'')).join('\n').trimEnd();
 const fn="'shared_calendar_v1.prepare_history(uuid)'::regprocedure";
 const def=lf(Buffer.from(sql("select encode(convert_to(pg_get_functiondef("+fn+"),'UTF8'),'base64')"),'base64').toString('utf8'));
 const guard=s=>lf(s).match(/do \$\$ declare\n anchor text:=[\s\S]+?end \$\$;/)[0];
 equal(guard(pre),guard(mig));
 const a=lf(mig).split('old_part text:=replace($anchor$')[1].split('$anchor$')[0];
 const originalCmp=`do $$ declare src text:=pg_get_functiondef(${fn});a text:=$anchor$${a}$anchor$;begin
 if strpos(replace(src,E'\\r\\n',E'\\n'),a)=0 then raise exception 'STOP: history snapshot anchor';end if;end $$;`;
 const inspect=()=>JSON.parse(raw(pre));
 denied(()=>raw(crlf(originalCmp)),/STOP: history snapshot anchor/);equal(inspect().installation_state,'003_intact');
 const inside=lf(ver).replace('begin read only;','').replace(/commit;\s*$/,'');
 for(const [stored,paste] of [[lf,lf],[lf,crlf],[crlf,lf],[crlf,crlf],[mixed,mixed]]){
  raw(stored(def));const diag=JSON.parse(raw(paste(pre)));equal(diag.normalized_anchor_occurrences,1);
  equal(diag.installed_function_contains_crlf,stored!==lf);
  const rehearsal=lf(mig).replace(/commit;\s*$/,()=>inside+'\nrollback;');
  equal(raw(paste(rehearsal)).split(/\r?\n/).slice(-2),['PASS','PASS|NOT CONFIRMED: no unique line']);
  equal(inspect().installation_state,'003_intact');
 }
 // Neither lone CR, harmless-looking body drift, nor a changed replacement may pass.
 for(const changed of [def.replace('declare r record','declare /* drift */ r record'),def.replace(' people,\n',' people,\r')]){
  raw(changed);denied(()=>raw(pre),/not an intact 003 baseline/);denied(()=>raw(mig),/not an intact 003 baseline/);
 }
 raw(def);
 denied(()=>raw(mig.replace("order by ep.email) extra","order by ep.email desc) extra")),/unexpected patched history body/);
 equal(inspect().installation_state,'003_intact');
 raw(crlf(mig));equal(raw(ver),'PASS|NOT CONFIRMED: no unique line');denied(()=>raw(pre),/not an intact 003 baseline/);
 console.log('PASS: original CRLF failure; five stored/submitted EOL combinations; shared pre-DDL guard; drift, changed patch and reinstall rejected; rollback and target signatures confirmed.');
}
