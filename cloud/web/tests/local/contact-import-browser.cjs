// Isolated actual UI; transport and persistence are synthetic. Never loads env or sessions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const root=path.resolve(__dirname,'../..'),out=fs.mkdtempSync(path.join(os.tmpdir(),'coffeecito-contact-import-'));
const {webpack}=require(path.join(root,'node_modules/next/dist/compiled/webpack/webpack'));
const imp=p=>JSON.stringify(path.join(root,p).replaceAll('\\','/'));
const write=(p,s)=>fs.writeFileSync(path.join(out,p),s);
const serveCalendar=process.argv.includes('--serve-calendar');
const pickerDemo=process.argv.includes('--picker-demo');
const demoPort=pickerDemo?Number(process.env.CONTACT_DEMO_PORT||0):0;
const pickerTest=process.argv.includes('--picker');
function simulatePicker(mode){
  window.calls=[];
  window.activations=[];
  const observer=new MutationObserver(()=>{
   const dialog=document.querySelector('dialog.contact-import-dialog[open]');
   if(dialog){
    window.firstMethods=[...dialog.querySelectorAll(':scope > [role=tablist] button')].map(b=>b.textContent);
    observer.disconnect();
   }
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
  Object.defineProperty(navigator,'userAgentData',{value:undefined});
  Object.defineProperty(navigator,'userAgent',{value:mode==='desktop'?'Chrome/130':mode==='ios'?'iPhone CriOS/130':
   'Android 15 Chrome/130 Mobile'+(mode==='samsung'?' SamsungBrowser/26':'')});
  if(mode==='missing')return;
  Object.defineProperty(navigator,'contacts',{value:{
   getProperties:async()=>{
    if(mode==='timeout'||mode==='delayed')await new Promise(resolve=>{window.resolvePicker=resolve});
    if(mode==='error')throw Error('synthetic');
    return mode==='partial'?['name','email']:['email','name','address','icon','tel'];
   },
   select:async(fields,options)=>{
    window.calls.push([fields,options]);
    window.activations.push(navigator.userActivation.isActive);
    if(window.intent==='abort')throw new DOMException('','AbortError');
    if(window.intent==='empty')return [];
    if(window.intent==='unnamed')return [{tel:['123']}];
    const first={name:[' ',' Persona QA ','Alias'],email:[' One@QA.invalid ','two@qa.invalid','one@qa.invalid'],
      tel:['+56 9 1234 5678','+56 9 8765 4321'],icon:['forbidden'],address:['forbidden']};
    if(window.intent==='single')return [first];
    if(window.intent==='many')return Array.from({length:40},(_,i)=>({name:['Persona '+i],email:['persona'+i+'@qa.invalid']}));
    return [first,{name:['Segunda QA'],email:['second@qa.invalid']},
     {name:['Tercera QA'],tel:['+56 9 1111 2222'],email:['third@qa.invalid']}];
   }
  }});
}
const calendarLayout=process.argv.includes('--calendar-layout');
const meetingHost=process.argv.includes('--meeting-account-bundle');
const releasePreview=process.argv.includes('--release-preview');
const releaseSmoke=process.argv.includes('--release-smoke');
const cycle=pickerDemo || pickerTest || releaseSmoke || releasePreview || process.argv.includes('--import-cycle');
const calendarMode=cycle || meetingHost || serveCalendar || calendarLayout || process.argv.includes('--calendar');
let server,browser;
async function main(){
write('loader.cjs',`const ts=require(${JSON.stringify(path.join(root,'node_modules/typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;`);
write('transport.ts',`export const supabase={rpc:async (name,args)=>{if(name==='apply_ics_file_v3' && window.icsApply)return window.icsApply(args);if(name!=='current_user_history_window_v1')throw Error('Unexpected RPC');return {data:{cycle_id:'fixture',context:'fixture',timezone:'America/Santiago',effective_start:'2026-08-01T04:00:00Z',revision:1,max_months:6}}},auth:{getSession:async()=>({data:{session:{user:{id:'synthetic-owner',email:'fixture@example.invalid',identities:window.sessionAllowed?[{provider:'google',identity_data:{email:'fixture@example.invalid'}}]:[]}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:()=>({select:()=>({eq(){return this},then(resolve){resolve({count:0,data:[]})}})})};`);
write('read.ts',`export const readAllActiveContacts=async()=>{window.reads++;await window.delayRead?.();return window.csvExisting||[]};export const readHeadhunterCompanyMaster=async()=>[];export const readObjectives=async()=>[];export const objectiveTypeLabel=x=>x;export const objectivePriorityLabel=x=>x;export const OBJECTIVE_PRIORITIES=[1,2,3,4,5];export const addObjectiveAssignmentsToContacts=async()=>{throw Error('Forbidden')};`);
write('actions.ts',`export const NETWORKING_STATUSES=['Pendiente','Contactado','Agendado','Cita concretada','Agradecimiento enviado'];export const saveContactFromEditor=async input=>{window.saves.push(input);await window.writeContact?.(input);return {contactId:'synthetic'}};export const deactivateContacts=exportForbidden,updateContactFlags=exportForbidden,updateContactNetworkingStatus=exportForbidden;function exportForbidden(){throw Error('Forbidden')}`);
write('google.ts',`export const readGoogleOAuthOperationEligibility=async op=>{if(window.failGate)throw Error('synthetic gate');return op==='contacts'&&window.eligible};export const requireGoogleConnectedSyncAuthorization=async()=>{if(!window.eligible)throw Error('Denied')};export const googleConnectionHasCapability=(c,k)=>c.permissionActive&&c.account?.capabilities?.[k];export const readCurrentGoogleConnectionState=async()=>({connected:window.granted,accessToken:window.granted?'synthetic-noncredential':'',permissionActive:window.granted,account:{id:'synthetic',capabilities:{contacts_read:window.granted}}});export const beginGoogleDataAuthorization=async(intent,redirect)=>{window.authorizations.push({intent,redirect})};export const readPendingGoogleDataAction=()=>window.resume?'import_contacts':null;export const clearPendingGoogleDataAction=()=>{window.resume=false};export const googleDataAuthorizationOperation=()=> 'contacts';export const googleDataAuthorizationCapability=()=> 'contacts';export const readGoogleDataConnectionReturn=()=>({status:window.resume?'completed':'none'});export const clearRememberedGoogleRequestedScopes=()=>{};export const invalidateActiveGoogleDataAuthorization=()=>{};export const createSyncRunId=()=> 'synthetic';export const writeSyncRunLogStep=async()=>{};export const loadActivitySyncLimitValues=async()=>({contactPages:1});export const prepareGoogleContactSyncPreview=async()=>{window.googlePreviews++;return {preview:[],warnings:[],googleRead:{mode:'full',pagesRead:1,totalItems:0}}};`);
write('providers.tsx',`import React from 'react';export const useWorkspace=()=>null;export const useShellActions=()=>({});export const useOnboarding=()=>({});const prefs={loading:false,gmailEnabled:false,calendarEnabled:false,setServiceEnabled:()=>{throw Error('Forbidden')}};export const useInteractionSyncPreferences=()=>prefs;export const useHistoryImportAvailability=()=>({status:'ready',retry:()=>{}});export const HistoryImportAvailabilityFeedback=()=>null;export const StartingPointFields=()=>null;export const ContactDuplicateReviewPanel=()=>null;export const GoogleInteractionsSyncPanel=()=> <span>Gmail fixture</span>;export const ContactEditorDialog=({open,onClose})=>open?<section role="dialog" aria-label="Editor existente"><button onClick={onClose}>Cerrar editor</button></section>:null;export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>};`);
write('calendar-entry.tsx',`import React from 'react';
import { CalendarImportButton as Entry } from ${imp('components/CalendarImportDialog.tsx')};
${meetingHost ? `import { ManagerLink } from ${imp('tests/local/shared-meetings/PreviewEntries.tsx')};` : ''}
const record={id:'demo',name:'Networking',provider:'Google',paused:false,lastSuccess:'30 de noviembre, 10:15'};
export function CalendarImportButton(props){
 const q=new URLSearchParams(location.search), state=q.get('sample');
 const provider=['Google','Outlook','Apple'].includes(q.get('platform'))?q.get('platform'):'Google';
 const sample=state==='error'||state==='connecting'?{state,provider}:state==='duplicate'?{state,calendar:record}:state==='connected'?{state,counts:{imported:4,registered:0,review:2}}:undefined;
 return <><Entry {...props} calendars={state==='manage'||${meetingHost}?[record,{id:'demo2',provider:'Apple',paused:true,lastSuccess:'29 de noviembre, 15:40'}]:[]} sample={sample}/>${meetingHost?'<ManagerLink/>':''}</>;
}`);
write('ics-read.ts',`import {buildIcsImportReviewSnapshot} from ${imp('lib/icsImportReview.ts')};export const buildIcsImportReviewFromPersistedData=input=>buildIcsImportReviewSnapshot({...input,existingIcsSources:[],calendarInteractions:[],focusContactIdsByEmail:new Map([['guest@example.invalid','fixture']])});`);
write('manual.ts',`export const manualRequest=async body=>{window.ops=(window.ops||[]).concat(body.operation);switch(body.operation){case 'manager_status':return {available:true,matching:true,pending:(window.meetings||[]).length};case 'manager_list':return {rows:window.meetings||[],matching:true};case 'availability':case 'lifecycle_status':return {available:true};case 'source_list':return {calendars:window.feeds||[],files:[],unattributed:false};case 'connect':return {id:'fixture-feed'};case 'read':return window.feedRead();case 'sync_source':return window.syncRead();default:throw Error('Unexpected test operation')}};`);
write('entry.tsx',`import React from 'react';import {createRoot} from 'react-dom/client';${meetingHost ? `import { SyncPreview } from ${imp('tests/local/shared-meetings/PreviewEntries.tsx')};` : ''}import {AccountPage} from ${imp('components/AccountPage.tsx')};import {ContactTable} from ${imp('components/ContactTable.tsx')};${cycle ? `import {MeetingManagerHost} from ${imp('components/MeetingManager.tsx')};import {ActivitySyncButton} from ${imp('components/ActivitySyncButton.tsx')};import {CalendarSyncSection} from ${imp('components/CalendarSyncSection.tsx')};`:''}const query=new URLSearchParams(location.search);window.eligible=query.has('google');window.granted=!query.has('no-grant');window.sessionAllowed=!query.has('otp');window.failGate=query.has('gate-error');window.resume=query.has('resume');window.reads=0;window.saves=[];window.authorizations=[];window.googlePreviews=0;const entry=query.get('entry');
${pickerDemo || pickerTest ? `(${simulatePicker.toString()})(query.get('mode')||'ok');
window.intent=query.get('intent');
if(entry==='sync-button'){window.feeds=[{id:'qa',paused:false,disconnected:false}];window.syncRead=async()=>({changes:1,changedEvents:['qa']});}
if(query.has('duplicate'))window.csvExisting=[{is_active:true,contact_emails:[{email:'two@qa.invalid'}],contact_phones:[]}];` : ''}
${releasePreview||releaseSmoke?`window.feedRead=async()=>{
  await new Promise(r=>setTimeout(r,1500));
  window.meetings=[{import_order:1,event_id:'qa-1',guest_key:'invitado@qa.example',guest_name:'Invitado QA',contact_id:null,links:[],revision:1,evidence:'fixture',omitted:false,series:false,title:'Revisión iCloud QA',starts_at:'2026-12-04T12:00:00Z',sources:[{id:'fixture-feed',name:'Agenda QA',provider:'Apple'}]}];
  return {status:'read',revision:1,name:'Agenda QA',individualEvents:1,identifiedGuests:1,changes:1,excludedSeries:0};
};`:''}${meetingHost?"window.sessionAllowed=false;":""}createRoot(document.getElementById('root')).render(<main className="structural-view" style={{padding:14}}>${meetingHost?'<SyncPreview/>':''}${cycle?'<MeetingManagerHost/>':''}{${cycle?"entry==='sync-button'?<ActivitySyncButton/>:entry==='sync'?<CalendarSyncSection onOpen={()=>{}}/>:":""}(entry==='contacts'||entry==='tutorial-list')?<ContactTable tutorial={entry==='tutorial-list'?'list':undefined} contacts={[]} onReload={()=>{window.reloadCount=(window.reloadCount||0)+1}} view="contacts"/>:<AccountPage view={entry==='tutorial'?'google-onboarding':'full'}/>}</main>);`);
await new Promise((resolve,reject)=>{const compiler=webpack({mode:'development',devtool:false,context:root,entry:path.join(out,'entry.tsx'),output:{path:out,filename:'bundle.js'},resolve:{extensions:['.tsx','.ts','.js'],modules:[path.join(root,'node_modules')]},module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:[path.join(out,'loader.cjs')]}]},plugins:[
 ...(cycle?[new webpack.NormalModuleReplacementPlugin(/sharedCalendarClient$/,path.join(out,'manual.ts'))]:[]),
 ...(calendarMode?[new webpack.NormalModuleReplacementPlugin(/^\.\/CalendarImportDialog$/,path.join(out,'calendar-entry.tsx')),new webpack.NormalModuleReplacementPlugin(/icsImportData$/,path.join(out,'ics-read.ts'))]:[]),
 new webpack.DefinePlugin({"process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED":JSON.stringify(cycle?"1":"0"),"process.env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE":JSON.stringify(cycle?"1":"0"),"process.env.NEXT_PUBLIC_ICS_IMPORT_ENABLED":JSON.stringify(String(calendarMode)), "process.env.NEXT_PUBLIC_SUPABASE_URL":calendarMode?'(location.search.includes("not-dev") ? "" : "https://wwlbxrdnrojqkhdxkzdx.supabase.co")':'""'}),
 new webpack.NormalModuleReplacementPlugin(/supabaseClient(\.ts)?$/,path.join(out,'transport.ts')),
 new webpack.NormalModuleReplacementPlugin(/(cloudData|headhununterCompanyActions|headhunterCompanyActions|cycleObjectiveActions)$/,path.join(out,'read.ts')),
 new webpack.NormalModuleReplacementPlugin(/contactActions$/,path.join(out,'actions.ts')),
 new webpack.NormalModuleReplacementPlugin(/(googleSyncAuthorization|connectedAccounts|googleDataAuthorizationIntent|googleAuthSession|googleContactSyncFlow|syncRunLog|usageLimitSettings)$/,path.join(out,'google.ts')),
 new webpack.NormalModuleReplacementPlugin(/(WorkspaceState|Shell|OnboardingProvider|InteractionSyncPreferencesProvider|StartingPointFields|ContactDuplicateReviewPanel|GoogleInteractionsSyncPanel|ContactEditorDialog|next\/link)$/,path.join(out,'providers.tsx'))
]});compiler.run((error,stats)=>compiler.close(()=>error||stats.hasErrors()?reject(error||Error(stats.toString({all:false,errors:true}))):resolve()));});
if(meetingHost || (pickerDemo && process.argv.includes('--bundle-only'))){console.log(path.join(out,'bundle.js'));return;}
server=http.createServer((req,res)=>{const name=req.url.split('?')[0];let file=name==='/bundle.js'?path.join(out,'bundle.js'):name==='/app/globals.css'?path.join(root,name):/^\/styles\/[a-z0-9-]+\.css$/.test(name)?path.join(root,name):null;if(file&&fs.existsSync(file)){res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'text/javascript');res.end(fs.readFileSync(file));return}res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'");res.end('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app/globals.css"><div id="root"></div><script src="/bundle.js"></script></html>')});
await new Promise(resolve=>server.listen(demoPort,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}`;
if(pickerDemo){console.log('Demo local ficticia: '+url+'/?entry=contacts');return;}
if(releasePreview){
 console.log('QA aislado: '+url+'/?entry=account');
 process.stdin.resume();process.stdin.once('data',()=>{server.close();process.stdin.pause()});return;
}
if(serveCalendar){console.log('Preview sintético: '+url+'/?entry=account');return;}
const {chromium}=require(process.env.VCARD_PLAYWRIGHT_MODULE||require('node:path').join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));browser=await chromium.launch({channel:process.env.CONTACT_BROWSER||'chrome',headless:true});const context=await browser.newContext();const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[],external=[];page.on('pageerror',e=>{errors.push(e.message);console.error('BROWSER',e.message)});await context.route('**/*',r=>{if(new URL(r.request().url()).origin!==url){external.push(r.request().url());return r.abort()}return r.continue()});
const modal=()=>page.locator('dialog.contact-import-dialog');const trigger=()=>page.getByRole('button',{name:'Importar contactos',exact:true});
const geometry=()=>modal().evaluate(dialog=>{const box=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10)};return {modal:box(dialog),cta:box(dialog.querySelector('.contact-import-file-actions button'))}});
const fixture={name:'contactos-sinteticos.vcf',mimeType:'text/vcard',buffer:Buffer.from('BEGIN:VCARD\nVERSION:3.0\nFN:Persona Sintética\nEND:VCARD')};
const upload=async files=>{const [chooser]=await Promise.all([page.waitForEvent('filechooser'),modal().getByRole('button',{name:'Subir archivo',exact:true}).click()]);await chooser.setFiles(files)};
if(process.argv.includes('--picker')){
 const phone=()=>modal().getByRole('tab',{name:'Desde el celular',exact:true});
 const choose=()=>modal().getByRole('button',{name:'Abrir contactos',exact:true});
 const methods=['Desde archivo','Desde el celular'];
 const open=async(entry,mode)=>{
  await page.goto(url+'/?entry='+entry+'&mode='+mode);
  await (entry.startsWith('tutorial-list')?page.getByRole('button',{name:'Importar',exact:true}):trigger()).click();
  if(mode==='delayed'){
   await page.waitForFunction(()=>!!window.resolvePicker);
   assert.equal(await modal().count(),0);
   await page.evaluate(()=>window.resolvePicker());
  }
  await modal().getByRole('button',{name:'Subir archivo'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.firstMethods),['ok','delayed'].includes(mode)?methods:methods.slice(0,1));
  assert.equal(await page.getByText(/Desde Google|Importar contactos de Google|Conectar Google/).count(),0);
 };
 const activate=async()=>{
  const before=await geometry();
  await phone().click();
  assert.equal(await phone().getAttribute('aria-selected'),'true');
  await phone().evaluate(b=>Promise.all(b.getAnimations().map(a=>a.finished)));
  assert.ok(await phone().evaluate(b=>b.classList.contains('primary')&&getComputedStyle(b).backgroundColor===getComputedStyle(document.querySelector('.contact-import-file-actions button')).backgroundColor));
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  assert.equal(await modal().getByText('Elige uno o más contactos de tu agenda. Podrás revisarlos antes de importarlos a Coffeecito.',{exact:true}).count(),1);
  await choose().waitFor();
  const after=await geometry();
  assert.deepEqual(after.modal,before.modal);
  assert.equal(after.cta[1],before.cta[1]);
  assert.ok(after.cta[1]+after.cta[3]<=page.viewportSize().height);
 };
 for(const mode of ['missing','partial','ios','desktop','samsung','timeout','error']){
  await open('contacts',mode);
  await upload(fixture);
  await modal().getByRole('dialog',{name:'Importar contactos desde archivo'}).waitFor();
  assert.equal(await choose().count(),0);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  if(mode==='missing'){
   await modal().getByRole('button',{name:'Importar selección'}).click();
   await page.waitForFunction(()=>window.saves.length===1);
   assert.equal(await page.evaluate(()=>window.saves[0].source),'vcard_import');
  }
 }
 for(const [width,height] of [[320,330],[390,640],[1280,800]]){
  await page.setViewportSize({width,height});
  for(const role of ['system_admin','beta_tester','user']){
   const entry='account&resume&role='+role+(role==='user'?'':'&google');
   await open(entry,'delayed');
   assert.equal(await page.locator('.account-section').getByText(/^(Google|Correos|Gmail)$/).count(),0);
   const stable=await geometry();
   await modal().locator('summary').click();
   for(const provider of ['Google','iCloud','iPhone','Samsung']){
    await modal().getByRole('tab',{name:provider,exact:true}).click();
    assert.deepEqual(await geometry(),stable);
   }
   await modal().locator('summary').click();
   assert.deepEqual(await geometry(),stable);
   await activate();
   assert.ok(await modal().evaluate(d=>d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight+1));
   assert.deepEqual(await page.evaluate(()=>[window.authorizations.length,window.googlePreviews]),[0,0]);
   if(role==='system_admin')await page.screenshot({path:path.join(out,'methods-'+width+'.png')});
   await open(entry,'samsung');
   assert.equal(await phone().count(),0);
  }
 }
 await page.goto(url+'/?entry=sync-button&resume&google');

 await page.getByRole('button',{name:'Sincronización',exact:true}).click();
 await page.getByRole('button',{name:'Actualizar citas'}).click();
 await page.getByText(/Citas incorporadas o actualizadas: 1/).waitFor();
 assert.equal(await page.getByText(/Gmail|Correos|Google/).count(),0);
 assert.equal(await page.evaluate(()=>window.ops.filter(op=>op==='sync_source').length),1);
 console.log('PASS: delayed first frame, unavailable, roles, stable height, shared-only Sync');
 const geometryCheck=async(review,width,height)=>{
  await page.mouse.move(0,0);
  await review.locator('footer button.primary').evaluate(b=>Promise.all(b.getAnimations().map(a=>a.finished)));
  const bounds=await review.evaluate(dialog=>{
   const cta=dialog.querySelector('footer button.primary').getBoundingClientRect();
   const panes=[...dialog.querySelectorAll('.sync-preview-body,.sync-preview-scroll')];
   return {top:cta.top,bottom:cta.bottom,left:cta.left,right:cta.right,height:dialog.getBoundingClientRect().height,
    viewport:window.visualViewport?.height??innerHeight,scroll:dialog.scrollTop+panes.reduce((a,b)=>a+b.scrollTop,0),
    innerOverflow:panes.some(el=>el.scrollHeight>el.clientHeight && getComputedStyle(el).overflowY==='auto'),
    overflow:dialog.scrollHeight>dialog.clientHeight+1 || [dialog,...panes].some(el=>el.scrollWidth>el.clientWidth+1)};
  });
  console.log('Shared review',width,height,bounds);
  assert.equal(bounds.scroll,0);assert.equal(bounds.overflow,false);
  assert.ok(bounds.top>=0 && bounds.bottom<=bounds.viewport-12 && bounds.left>=0 && bounds.right<=width);
  return bounds;
 };
 for(const [entry,width,height,intent] of [['contacts',320,520,'multi'],['account',390,640,'single'],
  ['tutorial-list',390,300,'multi'],['contacts',320,240,'many'],['contacts',1280,800,'multi'],['contacts',320,680,'single']]){
  await page.setViewportSize({width,height});
  await open(entry,'ok');
  await activate();
  assert.ok(await modal().evaluate(d=>d.scrollWidth<=d.clientWidth));
  for(const cancel of ['abort','empty','unnamed']){
   await page.evaluate(i=>{window.intent=i},cancel);
   await choose().click();
   assert.equal(await modal().getByRole('alert').count(),cancel==='unnamed'?1:0);
   assert.deepEqual(await page.evaluate(()=>[window.reads,window.saves.length]),[0,0]);
  }
  await page.evaluate(i=>{
   window.intent=i;
   window.writeContact=()=>new Promise(resolve=>setTimeout(resolve,50));
  },intent);
  const review=modal().getByRole('dialog',{name:'Importar contactos',exact:true});
  for(const name of ['Cancelar','Cerrar preview de sincronizacion']){
   await choose().click();
   await review.getByRole('button',{name,exact:true}).click();
   await review.waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>window.saves.length),0);
  }
  const originScroll=await page.evaluate(()=>window.scrollY);
  await choose().click();
  await review.getByRole('checkbox').first().waitFor();
  assert.equal(await review.getByRole('checkbox').count(),intent==='many'?40:intent==='single'?1:3);
  assert.equal(await review.locator('[role=tablist],.sync-preview-toolbar,.sync-preview-selection-summary').count(),3);
  const bounds=await geometryCheck(review,width,height);
  assert.equal(await page.evaluate(()=>window.scrollY),originScroll);
  await page.screenshot({path:path.join(out,'review-'+width+'-'+height+'.png')});
  assert.equal(await page.evaluate(()=>window.saves.length),0);
  assert.deepEqual(await page.evaluate(()=>window.calls),Array(6).fill([['name','email','tel'],{multiple:true}]));
  assert.ok(await page.evaluate(()=>window.activations.every(Boolean)));
  if(intent==='many'){
   assert.ok(bounds.innerOverflow);
   await review.getByRole('checkbox').last().uncheck();
   assert.equal(await review.locator('footer button.primary').evaluate(b=>b.getBoundingClientRect().bottom),bounds.bottom);
   await review.getByRole('button',{name:'Cancelar'}).click();
   assert.equal(await page.evaluate(()=>window.saves.length),0);
   continue;
  }
  assert.match(await review.innerText(),/two@qa.invalid/);
  assert.match(await review.innerText(),/8765 4321/);
  if(intent==='single'){
   assert.ok(bounds.height<height-60 && !bounds.innerOverflow);
   await review.getByRole('checkbox').uncheck();
   assert.ok(await review.locator('footer button.primary').isDisabled());
   await review.getByRole('checkbox').check();
  }else await review.getByRole('checkbox',{name:'Segunda QA'}).uncheck();
  await review.getByRole('button',{name:'Importar selección'}).evaluate(b=>{b.click();b.click()});
  await review.waitFor({state:'hidden'});
  const saved=await page.evaluate(()=>window.saves);
  assert.equal(saved.length,intent==='single'?1:2);
  assert.deepEqual(saved[0],{displayName:'Persona QA',company:'',role:'',emails:['one@qa.invalid','two@qa.invalid'],
   phones:['+56 9 1234 5678','+56 9 8765 4321'],source:'contact_picker',headhunterDomains:[],isHeadhunter:false,networkingFocus:true,networkingStatus:'Pendiente'});
  if(intent!=='single')assert.deepEqual(saved[1],{...saved[0],displayName:'Tercera QA',emails:['third@qa.invalid'],phones:['+56 9 1111 2222']});
 }
 await page.setViewportSize({width:320,height:480});
 await open('contacts&google','ok');
 await activate();
 await page.evaluate(()=>{window.csvExisting=[{is_active:true,contact_emails:[{email:'two@qa.invalid'}],contact_phones:[]}]});
 await choose().click();
 await modal().getByRole('tab',{name:/Posibles duplicados.*1/}).click();
 await modal().getByText(/Coinciden por correo o teléfono/).waitFor();
 await modal().getByRole('checkbox',{name:'Persona QA'}).uncheck();
 await modal().getByRole('button',{name:'Importar selección'}).click();
 await page.waitForFunction(()=>window.saves.length===2);
 assert.deepEqual(await page.evaluate(()=>window.saves.map(x=>x.displayName)),['Segunda QA','Tercera QA']);
 for(const [file,source] of [[fixture,'vcard_import'],[{name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from('Nombre,Correo\nPrueba CSV,prueba@qa.invalid')},'csv_import']]){
  await open('contacts','ok');
  await upload(file);
  const review=modal().getByRole('dialog',{name:'Importar contactos desde archivo'});
  await review.getByRole('checkbox').waitFor();
  await geometryCheck(review,320,480);
  await review.getByRole('button',{name:'Importar selección'}).click();
  await review.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.saves.map(x=>x.source)),[source]);
 }
 for(const [width,height,source] of [[320,300,'picker'],[390,340,'vcard'],[320,360,'csv']]){
  await page.setViewportSize({width,height});
  await open('contacts&google','ok');
  if(source==='picker')await activate();
  const opener=source==='picker'?choose():modal().getByRole('button',{name:'Subir archivo'});
  const review=modal().locator('.sync-preview-dialog');
  for(const exit of ['Cancelar','Escape']){
   if(source==='picker')await opener.click();
   else await upload(source==='vcard'?fixture:{name:'focus.csv',mimeType:'text/csv',buffer:Buffer.from('Nombre,Correo\nPrueba CSV,prueba@qa.invalid')});
   await review.getByRole('checkbox').first().waitFor();
   await geometryCheck(review,width,height);
   assert.ok(await review.evaluate(d=>d.contains(document.activeElement)));
   if(exit==='Escape')await page.keyboard.press('Escape');
   else await review.getByRole('button',{name:'Cancelar'}).click();
   await review.waitFor({state:'hidden'});
   assert.ok(await modal().isVisible());
   assert.ok(await opener.evaluate(b=>b===document.activeElement),source+' focus after '+exit);
   assert.equal(await page.evaluate(()=>window.saves.length),0);
  }
  await page.keyboard.press('Escape');
  await modal().waitFor({state:'hidden'});
  assert.ok(await trigger().evaluate(b=>b===document.activeElement));
  assert.equal(await page.evaluate(()=>window.saves.length),0);
  console.log('PASS: Cancel/Escape and focus, '+source+' '+width+'x'+height);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS picker: shared preview, roles, files, cancellation, duplicates, selection, confirmation and three entries. '+out);
 await browser.close();browser=null;server.close();return;
}
if(releaseSmoke){
 for(const width of [1280,320]){
  await page.setViewportSize({width,height:width===320?568:800});await page.goto(url);
  await page.getByRole('button',{name:'Importar y sincronizar citas'}).click();
  await modal().getByRole('tab',{name:'Calendario compartido'}).click();await modal().getByRole('tab',{name:'Apple'}).click();
  await modal().getByText(/Las citas vinculadas aparecen en el historial del contacto/).waitFor();
  await modal().locator('input[type=password]').fill('webcal://caldav.icloud.com/published/2/fixture');
  await modal().getByRole('button',{name:'Conectar calendario'}).click();
  const bar=modal().getByRole('progressbar',{name:/Obteniendo/});await bar.waitFor();const box=await bar.boundingBox();
  assert.ok(box && box.width>0 && box.height>0 && box.x>=0 && box.x+box.width<=width+1);
  await page.screenshot({path:path.join(out,'lectura-'+width+'.png')});
  await modal().getByText(/incorporadas o actualizadas: 1.*Invitados identificados: 1/).waitFor();
  await modal().getByRole('button',{name:'Gestionar citas'}).click();
  await page.getByText('1 asociación · Pendientes',{exact:true}).waitFor();
  await page.getByText('Revisión iCloud QA',{exact:true}).waitFor();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: iCloud UI, visible progress, receipt and populated destination; desktop/mobile. '+out);
 await browser.close();browser=null;server.close();return;
}
if(cycle){
 await require('./import-cycle-fixture.cjs')({page,url,modal,upload,fixture,out});
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS: import cycles, desktop/mobile, no external requests. Evidence: '+out);
 await browser.close();browser=null;server.close();return;
}
if(process.argv.includes('--contact-help-layout')){
 const measure=()=>modal().evaluate(d=>{
  const b=d.querySelector('.contact-import-instructions'),f=d.querySelector('.contact-import-file-actions .button').getBoundingClientRect();
  return {height:d.getBoundingClientRect().height,overflow:b.scrollHeight-b.clientHeight,
   footer:f.bottom<=innerHeight && f.top>=b.getBoundingClientRect().bottom-1,wide:d.scrollWidth>d.clientWidth};
 });
 let checks=0,scrollCases=0;
 for(const entry of ['account','contacts','tutorial'])for(const [width,height] of [[1280,800],[390,760],[320,568],[375,400]]){
  await page.setViewportSize({width,height});await page.goto(url+'/?entry='+entry+'&google');
  await trigger().click();await modal().getByRole('tab',{name:'Desde archivo'}).waitFor();
  await modal().getByText('Formatos compatibles: vCard (.vcf) y CSV (.csv).',{exact:true}).waitFor();
  assert.equal(await modal().locator('[download]').count(),0);
  const summary=modal().locator('summary'),closed=await measure();
  assert.equal(closed.overflow,0);await summary.click();
  for(const provider of ['Google','iCloud','iPhone','Samsung']){
   await modal().getByRole('tab',{name:provider,exact:true}).click();
   const actual=await measure();
   assert.ok(actual.footer && !actual.wide && actual.height===closed.height);
   const panel=modal().locator('details [role=tabpanel]');
   assert.equal(await panel.locator('li').count(),4);
   const last=panel.locator('li, p, a').last();
   if(actual.overflow>1){scrollCases++;await last.scrollIntoViewIfNeeded();}
   assert.ok(await last.evaluate(el=>{const r=el.getBoundingClientRect(),b=el.closest('.contact-import-instructions').getBoundingClientRect();return r.bottom<=b.bottom+1 && r.top>=b.top-1;}));
   if(entry==='account')await page.screenshot({path:path.join(out,'help-'+width+'-'+provider+'.png')});
   checks++;
  }
  await summary.click();assert.deepEqual(await measure(),closed);
 }
 assert.ok(scrollCases>0 && scrollCases<checks);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS help layout: '+checks+' provider/entry/viewport cases; '+scrollCases+' required scrolling. Evidence: '+out);
 await browser.close();browser=null;server.close();return;
}
if(process.argv.includes('--contact-csv')){
 for(const width of [1280,390,320])for(const entry of ['account','contacts','tutorial']){
  await page.setViewportSize({width,height:width===320?568:800});
  await page.goto(url+'/?entry='+entry);await trigger().click();await modal().waitFor();
  await modal().getByText('Formatos compatibles: vCard (.vcf) y CSV (.csv).',{exact:false}).first().waitFor();
  const box=await modal().boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);
  assert.equal(await modal().evaluate(d=>d.scrollWidth>d.clientWidth),false);
  await page.screenshot({path:path.join(out,entry+'-csv-'+width+'.png')});
  await page.evaluate(()=>{window.csvExisting=[{is_active:true,contact_emails:[{email:'duplicate@qa.example'}],contact_phones:[]}];});
  await upload({name:'QA.csv',mimeType:'text/csv',buffer:Buffer.from('Nombre;Correo\r\nPrueba nueva;nueva@qa.example\r\nPrueba duplicada;duplicate@qa.example')});
  const review=modal().getByRole('dialog',{name:'Importar contactos desde archivo'});
  await review.getByText('Prueba nueva',{exact:true}).first().waitFor();await review.getByRole('tab',{name:/Posibles duplicados/}).click();
  await review.getByText('Prueba duplicada',{exact:true}).first().waitFor();
  await review.getByRole('checkbox').first().uncheck();assert.equal(await page.evaluate(()=>window.saves.length),0);
  await review.getByRole('button',{name:'Importar selección'}).click();await review.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.saves.map(s=>[s.displayName,s.source])),[['Prueba nueva','csv_import']]);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS CSV: three entries x three viewports, duplicate review, selection and confirmation. Evidence: '+out);
 await browser.close();browser=null;server.close();return;
}
if(calendarLayout){
 async function measure(dialog) {
 return dialog.evaluate(d=>{
 const body=d.querySelector('.calendar-import-instructions'),intro=body.firstElementChild,footer=d.querySelector('footer'),box=d.getBoundingClientRect(),b=body.getBoundingClientRect(),i=intro.getBoundingClientRect(),f=footer.getBoundingClientRect();
 return {width:box.width,height:box.height,bodyHeight:body.clientHeight,overflow:body.scrollHeight-body.clientHeight,scroll:body.scrollTop,introOffset:i.top-b.top,footerVisible:f.bottom<=innerHeight && f.top>=b.bottom-1,top:box.top,bottom:box.bottom,viewport:innerHeight,bodyTop:b.top}
 });
}
 for(const [width,height] of [[1280,900],[1280,720],[390,760],[320,568]]){
   await page.setViewportSize({width,height});await page.goto(url+'/?entry=account');
   await page.getByRole('button',{name:'Importar y sincronizar citas',exact:true}).click();
   const dialog=modal();
   for(const mode of ['Desde archivo','Calendario compartido']){
     await dialog.getByRole('tab',{name:mode,exact:true}).click();
     await dialog.getByText(/hasta 6 meses/).waitFor();
     const summary=dialog.locator('summary');
     // Isolate opening the disclosure from any user scroll needed to reach it.
     await summary.evaluate(el=>el.scrollIntoView({block:'nearest'}));
     const before=await measure(dialog);
     await summary.focus();await page.keyboard.press('Enter');
     await dialog.locator('details[open]').waitFor();
     const after=await measure(dialog);
     assert.equal(after.width,Math.min(720,width-24));
     assert.ok(after.height>=before.height && after.height<=height-23 && after.footerVisible);
     assert.ok(Math.abs(after.scroll-before.scroll)<=1,JSON.stringify({width,mode,before,after}));
     if(before.scroll===0) assert.ok(after.introOffset>=-1);
     if(after.overflow>1) assert.ok(after.height>=height-25,'premature scrolling');
     if(mode==='Desde archivo') assert.ok(after.height>before.height,'did not grow to fit help');
     console.log(width,height,mode,Math.round(before.height)+' -> '+Math.round(after.height),'scroll '+before.scroll+' -> '+after.scroll);
     await page.screenshot({path:path.join(out,'layout-'+width+'-'+height+'-'+(mode==='Desde archivo'?'archivo':'compartido')+'.png')});
     await page.keyboard.press('Enter');await dialog.locator('details:not([open])').waitFor();
     assert.ok(Math.abs((await measure(dialog)).height-before.height)<=1);
   }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: periodo y geometría en ambas modalidades. Capturas: '+out);
 await browser.close();browser=null;server.close();return;
}
if (calendarMode) {
 const openCalendar=()=>page.getByRole('button',{name:'Importar y sincronizar citas',exact:true}).click();
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:width===1280?900:760});
  await page.goto(url+'/?entry=account');await openCalendar();
  const dialog=modal();
  assert.equal(await dialog.getByRole('tab',{name:'Desde archivo'}).getAttribute('aria-selected'),'true');
  await dialog.getByText(/hasta 6 meses/).waitFor();
  const compact=await dialog.boundingBox();
  await dialog.locator('summary').focus();await page.keyboard.press('Enter');
  assert.ok((await dialog.boundingBox()).height>=compact.height);
  assert.equal(await dialog.getByRole('tab',{name:'Google'}).getAttribute('aria-selected'),'true');
  for (const name of ['Outlook','Apple','Google']) {
   await dialog.getByRole('tab',{name,exact:true}).click();
   assert.ok(await dialog.getByRole('link',{name:'Abrir calendario de '+name}).isVisible());
  }
  const bounds=await dialog.boundingBox();
  assert.ok(bounds.width<=width && Math.abs(bounds.width-Math.min(720,width-24))<1);
  await page.screenshot({path:path.join(out,'archivo-'+width+'.png')});
  await dialog.getByRole('tab',{name:'Calendario compartido'}).click();
  await dialog.getByText(/hasta 6 meses/).waitFor();
  assert.equal(await dialog.getByLabel('Nombre del calendario').count(),0);
  const link=dialog.locator('input[type=password]');
  await link.fill('https://calendar.google.com/calendar/ical/demo/public/basic.ics');
  await dialog.getByText(/Esta es la dirección pública/).waitFor();
  await link.fill('webcal://p01-caldav.icloud.com/published/2/demo');
  assert.equal(await dialog.getByRole('tab',{name:'Apple'}).getAttribute('aria-selected'),'true');
  await dialog.getByText(/Formato reconocido/).waitFor();
  await dialog.getByText(/Para conectar tu calendario debes activar/).waitFor();
  assert.ok(await dialog.getByRole('button',{name:'Conectar calendario'}).isDisabled());
  await dialog.locator('summary').click();
  for(const name of ['Google','Apple','Outlook']) {
   await dialog.getByRole('tab',{name,exact:true}).click();
   await dialog.getByRole('link',{name:'Abrir calendario de '+name}).waitFor();
  }
  assert.equal(await dialog.evaluate(d=>d.scrollWidth>d.clientWidth),false);
  await page.screenshot({path:path.join(out,'compartido-'+width+'.png')});
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(await page.getByRole('button',{name:/calendarios? conectados?/}).count(),0);
  await page.goto(url+'/?entry=account&sample=manage');
  await page.getByRole('button',{name:'2 calendarios conectados'}).click();
  const manager=page.getByRole('dialog',{name:'Calendarios conectados'});
  await manager.waitFor();assert.equal(await manager.locator('input').count(),0);
  await manager.locator('summary').first().click();
  await manager.getByRole('button',{name:'Cambiar enlace'}).click();
  assert.equal(await modal().locator('input[type=password]').inputValue(),'');
  await modal().getByRole('button',{name:'Volver'}).click();
  await manager.locator('summary').first().click();await manager.getByRole('button',{name:'Desvincular calendario'}).click();
  await modal().getByRole('radio',{name:/Eliminar solo/}).check();
  await modal().getByText(/No se eliminarían contactos/).waitFor();
  assert.ok(await modal().getByRole('button',{name:'Desvincular calendario',exact:true}).isDisabled());
  await page.keyboard.press('Escape');
 }
 for(const [sample,expected] of [['duplicate','Este calendario ya está conectado'],['connected','¡Tu calendario está conectado!'],['error','No pudimos leer ese enlace'],['connecting','Conectando...']]){
  await page.goto(url+'/?entry=account&sample='+sample);await openCalendar();await modal().getByText(expected,{exact:false}).first().waitFor();
 }
 await page.goto(url+'/?entry=account');await openCalendar();
 const drop=modal().getByRole('button',{name:/Arrastra tu archivo/});
 await drop.dispatchEvent('drop',{dataTransfer:await page.evaluateHandle(()=>{const dt=new DataTransfer();dt.items.add(new File(['bad'],'test.txt'));return dt})});
 await modal().getByRole('alert').waitFor();
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),drop.press('Enter')]);
 const validFile={name:'network.ics',mimeType:'text/calendar',buffer:Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:synthetic\r\nDTSTART:20261125T120000Z\r\nDTEND:20261125T130000Z\r\nSUMMARY:Networking\r\nATTENDEE:mailto:guest@example.invalid\r\nEND:VEVENT\r\nEND:VCALENDAR')};
 await picker.setFiles(validFile);
 await modal().getByText(/Encontramos 1 cita\. Revisa/).waitFor();
 await page.keyboard.press('Escape');
 await drop.dispatchEvent('drop',{dataTransfer:await page.evaluateHandle(text=>{const dt=new DataTransfer();dt.items.add(new File([text],'network.ics',{type:'text/calendar'}));return dt},validFile.buffer.toString())});
 await modal().getByText(/Contactos en Foco identificados: 1/).waitFor();
 assert.equal(await page.evaluate(()=>window.saves.length),0);
 await page.goto(url+'/?entry=account&not-dev');await openCalendar();
 assert.equal(await modal().getByRole('tab',{name:'Calendario compartido'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Administrar calendarios'}).count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: calendario desktop, 390 y 320 px; política de 6 meses, ayudas, maqueta DEV y aislamiento. Capturas: '+out);
 await browser.close();browser=null;server.close();return;
}
for(const width of [1440,768,390,375,320]){
 await page.setViewportSize({width,height:width===320?568:width<768?812:900});
 for(const entry of ['contacts','account','tutorial'])for(const googleEnabled of [false,true]){
  await page.goto(`${url}/?entry=${entry}${googleEnabled?'&google':''}`);await trigger().click();await modal().waitFor();
  assert.equal(await modal().getByRole('tab',{name:'Desde Google'}).count(),0);
  const cta=modal().getByRole('button',{name:'Subir archivo',exact:true});assert.ok(await cta.isEnabled());assert.equal(await modal().locator('input[type=file]').count(),1);assert.equal(await modal().locator('.contact-import-file-row').count(),0);assert.equal(await modal().getByRole('button',{name:'Elegir archivo'}).count(),0);assert.equal(await modal().locator('details').getAttribute('open'),null);
  const stable=await geometry();assert.equal(stable.modal[2],Math.min(720,width-24));assert.ok(stable.modal[3]<=page.viewportSize().height-24);
  await upload([]);await modal().locator('input[type=file]').dispatchEvent('cancel');assert.equal(await modal().getByRole('alert').count(),0);assert.equal(await page.evaluate(()=>window.reads),0);assert.equal(await page.evaluate(()=>window.saves.length),0);assert.deepEqual(await geometry(),stable);
  await modal().locator('summary').click();for(const provider of ['Google','iCloud','iPhone','Samsung']){await modal().getByRole('tab',{name:provider,exact:true}).click();assert.equal(await modal().locator('li').count(),4);assert.ok((await geometry()).modal[3]===stable.modal[3])}
  await page.screenshot({path:path.join(out,`${entry}-${width}-${googleEnabled?'two':'one'}-upload.png`)});await modal().locator('summary').click();
  await upload(fixture);const preview=modal().getByRole('dialog',{name:'Importar contactos desde archivo'});await preview.waitFor();await preview.getByText('Persona Sintética',{exact:true}).first().waitFor();assert.equal(await page.evaluate(()=>window.saves.length),0);
  await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});assert.ok(await cta.isEnabled());assert.deepEqual(await geometry(),stable);await page.keyboard.press('Escape');await modal().waitFor({state:'hidden'});assert.ok(await trigger().evaluate(e=>e===document.activeElement));
 }
}
await page.goto(`${url}/?entry=contacts`);await trigger().click();
for(const invalid of [{name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')},{...fixture,buffer:Buffer.from('invalid')},{...fixture,buffer:Buffer.alloc(2*1024*1024+1)}]){
 await upload(invalid);await modal().getByRole('alert').waitFor();assert.equal(await modal().getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>window.saves.length),0);assert.ok(await modal().getByRole('button',{name:'Subir archivo'}).isEnabled());
 const message=await modal().getByRole('alert').innerText();await upload([]);await modal().locator('input[type=file]').dispatchEvent('cancel');assert.equal(await modal().getByRole('alert').innerText(),message);
}
await upload(fixture);await modal().getByRole('button',{name:'Importar selección'}).click();await page.waitForFunction(()=>window.saves.length===1);await modal().getByRole('status').waitFor();assert.equal(await page.evaluate(()=>window.saves.length),1);
assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS: 30 entry/viewport/method flows; native file chooser from Subir archivo, cancellation/no state change, automatic preview, explicit confirmation, invalid extension/content/size, stable layout and help. No real transport. Evidence: '+out);await browser.close();browser=null;server.close();
}
main().catch(async e=>{console.error(e);console.error('Evidence: '+out);await browser?.close();server?.close();process.exitCode=1});
