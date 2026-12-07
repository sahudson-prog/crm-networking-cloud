// Offline mechanical composition. No connection, env file or secret is read.
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const here=new URL('./',import.meta.url),root=new URL('../../../',here),dest=new URL('bundle/',here);
const read=u=>readFileSync(u,'utf8').replaceAll('\r\n','\n').trimEnd();
const local=n=>read(new URL(n,here));
const sha=s=>createHash('sha256').update(s).digest('hex');
const hashes='90f30c0bc94225b48300759fac1b41d9391b67bead5aa99f1801618e6202e18f 0180b73a2fc477a586e8c650819a3ee63bcbf31515214809240fbddcdaa0d378 381adf274106c45b7c60f492b04224e275de8591300d6efeb49ff34a9939c3d7 4b4b1189e2c25454e6511b30cdac940f5d4c24fae5c770053a92ad03232309fb 490fd312889323627eff797eba6077ec7a1d3a9ba14d697d4839b5ab8936ec68 cca5a4e11dd959c04f7ac6c8e63b99a06a817ff0b357d193fce49760f2c73534 7f48a21c8d668f22a27e1065d2d11a06315ff71863ff275ad464e7c18934f69a ce4ec08d44f3907275dc83af6f9739550a3966f731659077f27f15a092c479d8 3896b86e5f9c2d3112b7db27e86ef6e430cc18cc391c7842f84afe230d84f6f4'.split(' ');
const ids='202612010001 202612010002 202612020001 202612030001 202612030002 202612030003 202612030004 202612030005 202612040001'.split(' ');
const dir=new URL('migrations/',root);
function only(s,re,replacement){assert.equal([...s.matchAll(new RegExp(re.source,'g'))].length,1,re.source);return s.replace(re,()=>replacement);}
const raw=ids.map((id,i)=>{const matches=readdirSync(dir).filter(n=>n.startsWith(id+'_'));assert.equal(matches.length,1);const s=read(new URL(matches[0],dir));assert.equal(sha(s+'\n'),hashes[i],id);return s});
const context=local('production-context.sql'),off=local('verify-off-body.sql');
const deps=raw[0].match(/do \$deps\$[\s\S]+?end \$baseline\$;/)[0];
const externals=raw[1].match(/ for r in select \* from \(values\n  \('public.calendar_manual_sync_v2[\s\S]+?end loop;\n end loop;/)[0];
const pre=context+'\n'+deps+`
do $external$
declare r record; f pg_proc%rowtype; own oid:='postgres'::regrole; norm text; who text; issues text[]:='{}';
begin
 if to_regrole('cc_calendar_runtime') is not null or to_regprocedure('public.apply_ics_file_v3(jsonb,jsonb,uuid,text)') is not null
 or to_regprocedure('public.contact_email_delta_v1(uuid,text[],text[])') is not null then raise exception 'STOP: existing release objects';end if;
 ${only(externals,/\) t\(sig,hash,result,client,definer,lang\) loop/, ") t(sig,hash,result,client,definer,lang) where sig like 'public.%' loop")}
 if cardinality(issues)>0 then raise exception 'STOP: %',issues;end if;
 if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=to_regprocedure('public.merge_contacts_deep_r2b(uuid,text,uuid,uuid[],jsonb,text)'))
 is distinct from 'a02502b91beec6b9222f2e225a3b2afe' then raise exception 'STOP: deep merge contract';end if;
 perform user_id,provider,identity_data from auth.identities limit 0;
 perform participant_id,source_id,fingerprint from public.calendar_participant_provenance_v1 limit 0;
end $external$;`;
const bodies=raw.map((s,i)=>{
 s=s.slice(s.indexOf('\nbegin;')>=0?s.indexOf('\nbegin;')+7:6,s.lastIndexOf('\ncommit;'));
 if(i>=2){
  // Only change the install gate, never internal actor checks or signature/ACL assertions.
  const k=s.indexOf(' then raise exception');assert.ok(k>0);
  let guard=s.slice(0,k);
  guard=only(guard,/mode='test_only' and (?:r\.)?test_user_id is not null/,"mode='open' and "+(i>=7?"r.":"")+"test_user_id is null");
  guard=only(guard,/(?:g\.)?(?:v2_retired and manual_engine(?: and manager_enabled)?|manager_enabled and manual_engine and v2_retired|manual_engine and g\.manager_enabled and g\.v2_retired)/,
   'not v2_retired and not manual_engine'+(i===2?'':' and not manager_enabled'));
  if(i===2)guard=only(guard,/and rolcanlogin/,'and not rolcanlogin');
  s=guard+s.slice(k);
 }
 if([3,4,5].includes(i))s=only(s,/do \$\$ declare u uuid;\s*e uuid;\s*begin\n select test_user_id[\s\S]+?end \$\$;\s*$/,'-- No previous shared decisions on clean install; reconcile per admission.');
 if(i===6){
  s=only(s,/do \$\$ declare u uuid;begin\n select test_user_id[\s\S]+?create view shared_calendar_v1.historical_participant_emails/,'create view shared_calendar_v1.historical_participant_emails');
  s=only(s,/do \$\$ declare u uuid:=auth.uid\(\);e uuid;begin[\s\S]+?end \$\$;/,'-- No prior shared links to migrate on a fresh target.');
 }
 return '-- '+ids[i]+'\n'+s;
});
const dev=n=>read(new URL('operations/dev/202612010002_'+n+'.sql',root));
const inside=(s,end='commit;')=>s.slice(s.indexOf('\nset local'),s.lastIndexOf('\n'+end));
const tx=(body,label,ro=false)=>'-- PROD ppowxoglqspwvsgyxlft only. Stop on any error.\nbegin'+(ro?' read only':'')+';\nset local search_path=pg_catalog;\nset local lock_timeout=\'4s\';\n'+body+"\n"+(ro?'rollback;':'commit;')+"\nselect 'PASS: "+label+"';\n";
const probe=inside(dev('probe_retired_v2'),'rollback;');
const population=local('population.sql');
const files={
 '01-preflight.sql':tx(pre+'\n'+population,'clean PROD baseline',true),
 '02-install-off.sql':tx([pre,...bodies,local('audience.sql'),off].join('\n'),'installed OFF; V2 live; NOLOGIN'),
 '03-verify-off.sql':tx(context+'\n'+off,'verified OFF; V2 live; NOLOGIN',true),
 '03b-provision.sql':tx(context+'\n'+off+"\nset local password_encryption='scram-sha-256';\n\\password cc_calendar_runtime\nalter role cc_calendar_runtime login;",'dedicated LOGIN only; gates unchanged'),
 '04-cutover.sql':tx(context+'\n'+inside(dev('retire_calendar_v2'))+'\n'+probe+'\nreset role;\n'+local('admit-body.sql')+'\n'+local('expand-body.sql'),'V2 denied; first cohort admitted'),
 '05-expand.sql':tx(context+'\n'+local('expand-body.sql'),'approved owner admitted'),
 '06-stop.sql':tx(("do $$begin if current_user<>'postgres' or session_user<>'postgres' then raise exception 'STOP: operator';end if;end $$;")+"\nupdate shared_calendar_v1.gate set manual_engine=false,manager_enabled=false where singleton and v2_retired;\ndo $$begin if not exists(select from shared_calendar_v1.gate where singleton and v2_retired and not manual_engine and not manager_enabled) then raise exception 'STOP: not retired';end if;end $$;",'engine stopped; V2 remains retired'),
 '07-status.sql':tx(local('status-body.sql'),'observed consistent release state',true),
 '07b-member.sql':tx(local('status-body.sql')+"\nselect exists(select from shared_calendar_v1.rollout_owner where owner_id=:'calendar_owner'::uuid) as enrolled;",'observed cohort membership',true),
 '08-coverage.sql':tx(context+'\n'+only(population,/select null::uuid as owner_id where false/,'select owner_id from shared_calendar_v1.rollout_owner'),'observed eligible coverage',true),
};
const manifest=Object.entries(files).map(([name,s])=>sha(s)+'  '+name).join('\n')+'\n';
files['SHA256SUMS']=manifest;
for(const [name,s] of Object.entries(files)){
 const target=new URL(name,dest);
 if(process.argv.includes('--check'))assert.equal(readFileSync(target,'utf8'),s,name);
 else{mkdirSync(fileURLToPath(dest),{recursive:true});writeFileSync(target,s);}
}
console.log('PASS: 9 pinned inputs, '+Object.keys(files).length+' output files');
