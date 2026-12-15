// Production components with isolated readers/writers; never connects to Supabase.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { webpack } = require('next/dist/compiled/webpack/webpack');
const root = path.resolve(__dirname, '../..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'contact-redesign-'));
const write = (name, value) => fs.writeFileSync(path.join(out, name), value);
const imp = file => JSON.stringify(path.join(root, file).replaceAll('\\', '/'));
const meetings = process.argv.includes('--meetings') || process.argv.includes('--serve-meetings');
const lifecycleQA=process.argv.includes('--google-lifecycle-qa');
const slotQA=process.argv.includes('--calendar-slot-qa');
const sources=slotQA||lifecycleQA||process.argv.includes('--calendar-sources');
const realManager=sources||process.argv.includes('--manager-contract');
let browser, server;
async function main() {
  write('loader.cjs', `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=src=>ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;`);
  write('stubs.tsx', `
export const useRouter=()=>({replace(){}});export const useWorkspace=()=>({setProfile(){}});
export const CoachModule=()=>null;export const ContactDataSyncButton=()=>null;export const ReferralEditorDialog=()=>null;
export const ContactDeactivationButton=()=>null;export const ContactDeactivationConfirmDialog=()=>null;
export const readHeadhunterCompanyMaster=async()=>[];export const readAllActiveContacts=async()=>window.testPeople||[];
export const manualRequest=async body=>window.managerRequest(body);
export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'fixture-owner'}}}}),
onAuthStateChange(fn){window.authFixture=fn;queueMicrotask(()=>fn('INITIAL_SESSION',{user:{id:'fixture-owner'}}));return {data:{subscription:{unsubscribe(){}}}};}}};
export const readGoogleOAuthOperationEligibility=async()=>false;
export const normalizeHeadhunterCompanyName=x=>x.trim().toLowerCase();
export const contactToEditorInput=c=>({displayName:c.display_name,company:c.company,role:c.role,networkingFocus:c.networking_focus,isHeadhunter:c.is_headhunter,phones:(c.contact_phones||[]).map(row=>row.phone)});
export const normalizeEmail=x=>x.trim().toLowerCase();export const isValidEmail=x=>/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(x);
export {isValidPhone} from ${imp('lib/phoneValidation.ts')};
export async function saveContactFromEditor(input){window.fixture.saves.push(input);return {contactId:(window.meetingPreview?'created-'+window.fixture.saves.length:'created')};}
export const deactivateContacts=async()=>{};export const updateContactFlags=async()=>{};export const updateContactNetworkingStatus=async()=>{};
export const dismissReferrals=async()=>{};export const dismissInteraction=async()=>{};
export async function saveInteractionFromEditor(input){window.fixture.interactions.push(input);}
export const OBJECTIVE_TYPES=[{value:'INDUSTRY',label:'Industria'}];export const objectivePriorityLabel=x=>x;export const objectiveTypeLabel=x=>'Industria';
export const readObjectives=async()=>{if(window.fixture.failRead)throw Error('simulated read');return window.fixture.choices;};
export async function setContactObjectiveAssignments(input){if(window.fixture.failPriority)throw Error('simulated');window.fixture.assignments.push(input);}
export default function Link({children,href,...props}){return <a href={href} {...props}>{children}</a>}
`);
  if(slotQA) write('entry.tsx',require('./shared-meetings/calendar-slot-qa.cjs').entry(imp));
  else if(lifecycleQA) write('entry.tsx',require('./shared-meetings/google-lifecycle-qa.cjs').entry(imp));
  else if(sources) write('entry.tsx', `import React from 'react';import {createRoot} from 'react-dom/client';
import {CalendarSources} from ${imp('components/CalendarSources.tsx')};
import {CalendarSyncSection} from ${imp('components/CalendarSyncSection.tsx')};import {CalendarEntryRead} from ${imp('components/CalendarEntryRead.tsx')};
window.calls=[];
window.managerRequest=async b=>{window.calls.push(b);if(b.operation==='lifecycle_status')return {available:true};
if(b.operation==='manager_status')return {available:true,matching:true,pending:4};
if(b.operation==='removal_scope')return {exclusive:2,shared:1,token:'a'.repeat(32)};
if(b.operation==='source_edit')return {ok:true};
if(b.operation==='sync_source'){if(b.source==='fail')throw Error('Synthetic');return {changes:1,changedEvents:['event-one']};}
if(location.search==='?sync'&&b.operation==='source_list')return {calendars:['ok','fail','ok2','paused'].map(id=>({id,name:id,paused:id==='paused',disconnected:false})),files:[],unattributed:false};
if(b.operation!=='source_list')throw Error('No network or writes');return {calendars:[{id:'demo',name:'Networking',provider:'Google',count:13,generation:2,revision:4,failed:true,paused:false,disconnected:false,lastSuccess:'2026-12-03T13:00Z'}],files:location.search==='?empty'?[]:[{id:'file',name:'Reuniones.ics',date:'2026-12-01T13:00Z',count:3}],unattributed:true};};
createRoot(document.getElementById('root')).render(location.search==='?sync'?<><CalendarEntryRead/><CalendarSyncSection onOpen={()=>{}}/></>:<CalendarSources onClose={()=>{}} onConnect={()=>{window.connectOpened=true}}/>);`);
  else if(realManager) write('entry.tsx', `import React from 'react';import {createRoot} from 'react-dom/client';
import {MeetingManagerHost,MeetingManagerEntry} from ${imp('components/MeetingManager.tsx')};
import {installFixture} from ${imp('tests/local/shared-meetings/contract-fixture.ts')};
installFixture();createRoot(document.getElementById('root')).render(<><MeetingManagerEntry/><MeetingManagerHost/></>);`);
  else if(meetings) write('entry.tsx', `import React from 'react';import {createRoot} from 'react-dom/client';
import {MeetingManager} from ${imp('tests/local/shared-meetings/MeetingManager.tsx')};import {person} from ${imp('tests/local/shared-meetings/fixtures.ts')};
window.meetingPreview=true;window.fixture={saves:[],choices:[]};
createRoot(document.getElementById('manager')).render(<MeetingManager savedContact={id=>{const c=window.fixture.saves.at(-1);return person(id,c.displayName,c.emails[0]||'',c.company,c.role)}}/>);`);
  else write('entry.tsx', `import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import{ContactEditorDialog}from ${imp('components/ContactEditorDialog.tsx')};
import{ContactProfile}from ${imp('components/ContactProfile.tsx')};
window.fixture={saves:[],interactions:[],assignments:[],choices:[{id:'p1',objective_name:'Prioridad de prueba',objective_type:'INDUSTRY',is_active:true,priority_level:'MEDIUM'},{id:'p2',objective_name:'Una prioridad con un nombre extenso para comprobar el ajuste de los chips',objective_type:'INDUSTRY',is_active:true,priority_level:'MEDIUM'}]};
const contact={id:'synthetic',display_name:'Contacto de prueba',company:'Empresa de prueba',role:'Cargo de prueba',networking_status:'Pendiente',networking_focus:true,is_headhunter:false,contact_emails:[],contact_phones:[],contact_objective_assignments:[]};
const profile={contact,interactions:[{id:'i1',interaction_type:'message',occurred_at:'2026-11-24T12:00:00Z',subject:'Título extenso que debe verse completo sin recortar información importante',user_notes_raw:'Una nota larga para comprobar que la historia contraída permite leer dos líneas completas en móvil sin perder acceso al resto del contenido. '.repeat(4)}],interactionParticipants:[],externalInteractionSources:[],referrals:[],todos:[]};
const visual=new URLSearchParams(location.search).has('visual');
if(visual){
  window.fixture.choices=['Fintech','Retail','Gerencia de Operaciones','Consultoría'].map((name,i)=>({id:'v'+i,objective_name:name,objective_type:'INDUSTRY',is_active:true,priority_level:'MEDIUM'}));
  const media=new URLSearchParams(location.search).get('media');
  Object.assign(contact,{display_name:'Ana de Prueba',company:'Empresa ejemplo',role:'Directora de producto',is_headhunter:!new URLSearchParams(location.search).has('person'),contact_emails:media==='none'?[]:media==='multi'?[{email:'ana@contacto.example'},{email:'otra@contacto.example'},{email:'ANA@contacto.example'},{email:'no-es-correo'}]:[{email:'ana@contacto.example'}],contact_phones:media==='none'?[]:media==='multi'?[{phone:'+56 9 1234 5678'},{phone:'+56 9 8765 4321'},{phone:'+56912345678'},{phone:'12'}]:[{phone:'+56 9 1234 5678'}]});
  if(!new URLSearchParams(location.search).has('empty'))contact.contact_objective_assignments=window.fixture.choices.slice(0,3).map(objective=>({objective_id:objective.id,objective}));
  profile.interactions=[{id:'v1',interaction_type:'calendar',occurred_at:'2026-11-20T15:37:28.123Z',subject:'Café para conocer su experiencia',user_notes_raw:'Conversamos sobre su experiencia y los próximos pasos del equipo. Acordamos compartir algunas ideas y retomar la conversación la próxima semana.'},{id:'v2',interaction_type:'message',occurred_at:'2026-11-14T12:00:00Z',subject:'Mensaje inicial para coordinar un café',user_notes_raw:'Le escribí para presentarme y proponer una conversación.'}];
}
function App(){React.useEffect(()=>{if(new URLSearchParams(location.search).has('interaction'))document.querySelector('.contact-history-register')?.click();},[]);const[open,setOpen]=useState(false);return <main style={{maxWidth:1180,margin:'24px auto',padding:16}}><button id="create" onClick={()=>setOpen(true)}>Nuevo contacto</button><ContactProfile profile={profile} onReload={()=>{}}/><ContactEditorDialog initialValues={visual?{displayName:contact.display_name,company:contact.company,role:contact.role,emails:['ana@contacto.example']}:undefined} open={open} onClose={()=>setOpen(false)} onSaved={()=>{}}/></main>};
const historyCase=new URLSearchParams(location.search).get('history');
if(historyCase){profile.interactions=[{id:'history-test',interaction_type:'calendar',occurred_at:'2026-11-20T15:37:28.123Z',subject:'Café para conocer su experiencia',user_notes_raw:historyCase==='empty'?'':historyCase==='short'?'Sin descripción en el evento de calendario':'Conversamos sobre su experiencia y los próximos pasos del equipo. '.repeat(8)}];}
if(historyCase==='edit')profile.interactions[0].direction='internal';
if(historyCase==='no-title'){profile.interactions[0].subject='  ';profile.interactions[0].user_notes_raw='Primera línea de prueba\\nSegunda línea de prueba';}
createRoot(document.getElementById('root')).render(<App/>);`);
  await new Promise((resolve,reject)=>{
    write('supabase-off.ts', 'export const supabase = null;');
    const gatePlugin = new webpack.NormalModuleReplacementPlugin(/googleSyncAuthorization$/,path.join(out,'stubs.tsx'));
    const compiler=webpack({mode:'development',devtool:false,context:root,entry:path.join(out,'entry.tsx'),output:{path:out,filename:'bundle.js'},resolve:{extensions:['.tsx','.ts','.js'],modules:[path.join(root,'node_modules')]},module:{rules:[{test:/\.tsx?$/,use:path.join(out,'loader.cjs')}]},plugins:[...(!realManager?[new webpack.DefinePlugin({'process.env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE':JSON.stringify('0'),'process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED':JSON.stringify('1'),'process.env.NEXT_PUBLIC_SUPABASE_URL':JSON.stringify('')})]:[]),...(realManager?[new webpack.DefinePlugin({'process.env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE':JSON.stringify(sources?'1':'0'),'process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED':JSON.stringify('1'),'process.env.NEXT_PUBLIC_SUPABASE_URL':JSON.stringify('https://wwlbxrdnrojqkhdxkzdx.supabase.co')}),new webpack.NormalModuleReplacementPlugin(/sharedCalendarClient$/,path.join(out,'stubs.tsx'))]:[]),new webpack.NormalModuleReplacementPlugin(/(WorkspaceState|CoachPreview|ContactDataSyncButton|ReferralEditorDialog|ContactDeactivationButton|ContactDeactivationConfirmDialog|contactActions|cycleObjectiveActions|headhunterCompanyActions|headhunterCompanyMaster|cloudData|referralActions|interactionActions|next\/navigation|next\/link)$/,path.join(out,'stubs.tsx')),new webpack.NormalModuleReplacementPlugin(/supabaseClient(\.ts)?$/,sources?path.join(out,'stubs.tsx'):path.join(out,'supabase-off.ts'))]});
    gatePlugin.apply(compiler);
    compiler.run((error,stats)=>compiler.close(()=>error||stats.hasErrors()?reject(error||Error(stats.toString({all:false,errors:true}))):resolve()));
  });
  // Keep the account and editor harnesses isolated: their adapters have different purposes.
  const accountBundle = meetings && require('node:child_process').execFileSync(process.execPath,
    [path.join(__dirname,'contact-import-browser.cjs'),'--meeting-account-bundle'],{encoding:'utf8'}).trim();
  server=http.createServer((req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'");
    if(accountBundle && req.url==='/account.js'){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(accountBundle));}
    if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(path.join(out,'bundle.js')));}
    if(req.url==='/styles.css'){res.setHeader('Content-Type','text/css');return res.end(['styles/tokens.css','styles/components.css','styles/contact-redesign.css','app/globals.css',...((meetings||realManager)?['styles/shell.css','styles/meeting-manager.css','tests/local/shared-meetings/manager.css']:[])].map(f=>fs.readFileSync(path.join(root,f),'utf8').replace(/^@import.*$/gm,'')).join('\n'));}
    res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root"></div>'+(meetings?'<div id="manager"></div><script src="/account.js"></script>':'')+'<script src="/bundle.js"></script></html>');
  });
  const serveInteraction=process.argv.includes('--serve-interaction');
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(serveInteraction?3318:0,'127.0.0.1',resolve);});
  if(serveInteraction){console.log('Interacción local: http://127.0.0.1:3318/?visual=1&interaction=1');await new Promise(resolve=>server.once('close',resolve));return;}
  if(process.argv.includes('--serve-meetings')){console.log('Gestor local: http://127.0.0.1:'+server.address().port);await new Promise(resolve=>server.once('close',resolve));return;}
  const {chromium}=require(process.env.CONTACT_PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago'});const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const url='http://127.0.0.1:'+server.address().port;
  const shot=async name=>{
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
  };
  if(meetings){
    // The original visual preview remains independent of the functional transport.
    await require('./shared-meetings/check.cjs')({page,url,shot,errors});await browser.close();browser=null;server.close();console.log('PASS gestor de citas. Capturas: '+out);return;
  }
  if(slotQA){
    await require('./shared-meetings/calendar-slot-qa.cjs').check(page,url);
    assert.deepEqual(errors,[]);console.log('PASS: shared calendar slot UI (isolated fixtures).');return;
  }
  if(lifecycleQA){
    const qa=require('./shared-meetings/google-lifecycle-qa.cjs');
    await (process.argv.includes('--lost-result')?qa.lost:qa.check)({page,url});
    assert.deepEqual(errors,[]);console.log('PASS: Google lifecycle QA (isolated fixtures).');
    return;
  }
  if(sources){
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:800});await page.goto(url);
      const row=page.getByText('Networking',{exact:true});await row.waitFor({timeout:5000}).catch(e=>{throw Error(String(errors)+' '+e.message)});
      const geometry=()=>page.locator('dialog').boundingBox(), tabs=page.getByRole('tab');
      const base=await geometry(), hdr=await page.getByRole('heading').boundingBox();
      const styles=await tabs.evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return [s.font,s.padding,s.height,s.textAlign];}));
      assert.deepEqual(styles[0],styles[1]);
      await page.getByText('No se pudo actualizar',{exact:true}).waitFor();await page.getByText('Google Calendar · 13 citas').waitFor();
      await shot('calendarios-'+width);
      const trigger=page.getByLabel('Opciones de Networking');
      await trigger.press('Enter');await page.getByRole('menuitem',{name:'Quitar calendario'}).waitFor();
      assert.equal(await page.getByRole('menuitem').count(),3);assert.deepEqual(await geometry(),base);
      await shot('menu-'+width);await page.keyboard.press('Escape');assert.ok(await trigger.evaluate(el=>el===document.activeElement));
      for(const erase of [false,true]){
        await trigger.click();await page.getByRole('menuitem',{name:'Quitar calendario'}).click();
        const check=page.getByRole('checkbox');assert.equal(await check.isChecked(),false);
        if(erase){await check.check();await page.getByText(/2 citas sin otra fuente/).waitFor();}
        else await page.getByText(/Las citas que ya tienes/).waitFor();
        await shot((erase?'retirar':'conservar')+'-'+width);
        await page.getByRole('button',{name:erase?'Quitar calendario y sus citas':'Quitar calendario',exact:true}).click();
        await row.waitFor();
        const op=await page.evaluate(()=>window.calls.filter(b=>b.operation==='source_edit').at(-1));
        assert.deepEqual(op,{operation:'source_edit',source:'demo',action:erase?'remove':'unlink',revision:4,generation:2,...(erase?{token:'a'.repeat(32)}:{})});
      }
      await page.getByLabel('Opciones de Networking').click();await page.getByText('Cambiar enlace',{exact:true}).click();
      assert.equal(await page.getByLabel('Nuevo enlace del calendario').inputValue(),'');await page.getByRole('button',{name:'Cancelar'}).click();
      await page.getByRole('tab',{name:'Archivos'}).click();await page.getByText('Reuniones.ics').waitFor();assert.deepEqual(await page.getByRole('heading').boundingBox(),hdr);await shot('archivos-'+width);
      await page.getByLabel('Opciones de Reuniones.ics').click();await page.getByRole('menuitem',{name:'Eliminar importación'}).click();await page.getByText(/2 citas sin otra fuente/).waitFor();
      assert.ok(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().right<=innerWidth;}));
    }
    await page.goto(url+'/?empty');await page.getByRole('tab',{name:'Archivos'}).click();await page.getByText('No hay archivos importados',{exact:true}).waitFor();
    await shot('archivos-vacio');await page.getByRole('tab',{name:'Calendarios'}).click();assert.equal(await page.getByRole('button',{name:'Conectar calendario'}).count(),0);
    await page.goto(url+'/?sync');await page.getByText('Gestionar citas (4)').waitFor();await page.waitForFunction(()=>window.calls.filter(x=>x.mode==='entry').length===3);
    await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));history.pushState({},'',location.href);window.authFixture('SIGNED_IN',{user:{id:'fixture-owner'}});window.authFixture('TOKEN_REFRESHED',{user:{id:'fixture-owner'}});});
    await page.getByRole('button',{name:'Actualizar citas'}).click();await page.getByText(/Actualización parcial.*1 citas incorporadas/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls.filter(x=>x.mode==='manual').map(x=>x.source)),['ok','fail','ok2']);
    assert.equal(await page.evaluate(()=>window.calls.filter(x=>x.mode==='entry').length),3);
    await page.reload();await page.waitForFunction(()=>window.calls.filter(x=>x.mode==='entry').length===3);
    assert.deepEqual(errors,[]);await browser.close();browser=null;server.close();console.log('PASS: fuentes desktop/movil. Capturas: '+out);return;
  }
  if(realManager){
    await require('./shared-meetings/contract-check.cjs')({page,url,errors});
    await browser.close();browser=null;server.close();console.log('PASS: functional manager UI with isolated writers.');return;
  }
  if(process.env.CONTACT_HISTORY_ONLY==='1'){
    // Contact-profile checks intentionally stay separate from the meeting-manager smoke.
    for(const width of [1280,390,320])for(const kind of ['long','short','empty']){
      await page.setViewportSize({width,height:1000});await page.goto(url+'?visual=1&history='+kind);
      const methods=page.locator('.contact-method-grid');
      assert.equal(await methods.locator('.contact-method-actions, .contact-method-icon, a[href*="calendar.google.com"], a[href*="wa.me"]').count(),0);
      assert.equal(await methods.locator('a[href^="mailto:"]').count(),1);
      const actions=page.locator('.contact-secondary-actions');
      assert.equal(await actions.getByRole('link',{name:'Citar café',exact:true}).getAttribute('href'),'https://calendar.google.com/calendar/render?action=TEMPLATE&add=ana%40contacto.example');
      assert.equal(await actions.getByRole('link',{name:'Enviar email',exact:true}).count(),1);
      assert.equal(await actions.getByRole('link',{name:'Enviar WhatsApp',exact:true}).count(),1);
      const panel=page.locator('.contact-interactions-panel'), item=panel.locator('details').first(), summary=item.locator('summary');
      const geometry=()=>summary.evaluate(el=>{const base=el.getBoundingClientRect();return ['.contact-timeline-main strong','.contact-timeline-preview','.contact-timeline-expand-label'].map(selector=>{const n=el.querySelector(selector);if(!n)return null;const r=n.getBoundingClientRect();return [r.top-base.top,r.height,getComputedStyle(n).display];});});
      const before=await geometry();const color=await item.evaluate(el=>getComputedStyle(el).backgroundColor);
      if(kind==='long')await panel.screenshot({path:path.join(out,'history-'+width+'-closed.png')});
      await summary.focus();await page.keyboard.press('Enter');
      await item.locator('.contact-timeline-detail').waitFor({state:'visible'});
      assert.deepEqual(await geometry(),before,'stable title, preview and toggle '+width+' '+kind);
      assert.equal(await item.evaluate(el=>getComputedStyle(el).backgroundColor),color);
      assert.equal(await item.getByRole('button',{name:'Editar minuta'}).count(),1);
      if(kind!=='empty')await item.getByText('Ver menos',{exact:true}).waitFor({state:'visible',timeout:4000});
      if(kind==='short')assert.equal(await item.locator('.contact-timeline-preview').textContent(),'Sin descripción en el evento de calendario');
      if(kind==='empty')assert.equal(await item.locator('.contact-timeline-detail').innerText(),'Sin minuta editable.');
      if(kind==='long')await panel.screenshot({path:path.join(out,'history-'+width+'-open.png')});
      await summary.focus();await page.keyboard.press('Enter');
      await item.locator('.contact-timeline-detail').waitFor({state:'hidden'});
      assert.deepEqual(await geometry(),before);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      if(width===1280&&kind==='short')await shot('contact-actions-no-duplicate');
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'history',cases:9,screenshots:out}));return;
  }
  if(process.env.CONTACT_TYPO_ONLY==='1'){
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:1000});await page.goto(url+'?visual=1');
      await page.locator('#create').click();
      const dialog=page.locator('dialog');await dialog.waitFor();
      await dialog.getByText('Más detalles').click();
      const titles=dialog.locator('.contact-form-subsection-title');
      assert.deepEqual(await titles.allTextContents(),['Foco networking','Headhunter','Prioridades']);
      const styles=await titles.evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return [s.fontSize,s.fontWeight,s.color,s.letterSpacing]}));
      assert.ok(styles.every(style=>JSON.stringify(style)===JSON.stringify(styles[0])),'subsection hierarchy '+width);
      assert.ok(Number.parseInt(styles[0][1],10)>=700);
      const labels=dialog.locator('.contact-form-field-label');
      assert.equal(await labels.count(),6);
      assert.ok(await labels.evaluateAll(els=>els.every(el=>getComputedStyle(el).textTransform==='uppercase')));
      const gaps=await dialog.evaluate(el=>{
        const status=el.querySelector('.contact-editor-state-row > .field');
        const toggles=[...el.querySelectorAll('.contact-editor-toggle')];
        const priority=el.querySelector('.contact-editor-priorities');
        const blocks=[status,...toggles,priority];
        return blocks.slice(1).map((item,i)=>item.getBoundingClientRect().top-blocks[i].getBoundingClientRect().bottom);
      });
      assert.ok(gaps.every(gap=>Math.abs(gap-16)<1),'equal subsection gaps '+width+' '+gaps);
      await dialog.locator('.contact-editor-priorities').scrollIntoViewIfNeeded();
      await shot('contact-form-type-'+width);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'typography',viewports:[1280,390,320],screenshots:out}));return;
  }
  if(process.env.CONTACT_PHONE_ONLY==='1'){
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:900});await page.goto(url+'?visual=1');
      await page.getByRole('button',{name:'Editar contacto'}).click();
      let dialog=page.locator('dialog');await dialog.waitFor();
      await dialog.getByRole('button',{name:'Agregar teléfono adicional'}).click();
      const second=dialog.getByRole('textbox',{name:'Teléfono 2'});
      await second.fill('+56 9abc 1234 5678');
      assert.equal(await dialog.getByText('Ingresa un número de teléfono válido, incluyendo el código de país.').count(),0);
      await dialog.getByRole('button',{name:'Guardar cambios'}).click();
      assert.equal(await second.getAttribute('aria-invalid'),'true');
      assert.equal(await dialog.getByText('Ingresa un número de teléfono válido, incluyendo el código de país.').count(),1);
      assert.equal(await page.evaluate(()=>window.fixture.saves.length),0);
      await shot('phone-edit-invalid-'+width);
      await second.fill('+1 (415) 555-2671');
      assert.equal(await second.getAttribute('aria-invalid'),'false');
      await dialog.getByRole('button',{name:'Guardar cambios'}).click();await dialog.waitFor({state:'hidden'});
      assert.deepEqual(await page.evaluate(()=>window.fixture.saves.at(-1).phones),['+56 9 1234 5678','+1 (415) 555-2671']);
      await page.goto(url);await page.locator('#create').click();dialog=page.locator('dialog');await dialog.waitFor();
      await dialog.getByPlaceholder('Nombre del contacto').fill('Contacto sintético');
      const first=dialog.getByRole('textbox',{name:'Teléfono 1'});
      await first.fill('56912345678x12');await dialog.getByRole('button',{name:'Agregar teléfono adicional'}).click();
      await dialog.getByRole('textbox',{name:'Teléfono 2'}).fill('912345678');
      await dialog.getByRole('button',{name:'Crear contacto'}).click();
      assert.equal(await first.getAttribute('aria-invalid'),'true');
      assert.equal(await dialog.getByRole('textbox',{name:'Teléfono 2'}).getAttribute('aria-invalid'),'false');
      assert.equal(await page.evaluate(()=>window.fixture.saves.length),0);
      await shot('phone-create-invalid-'+width);
      await first.fill('');await dialog.getByRole('button',{name:'Crear contacto'}).click();await dialog.waitFor({state:'hidden'});
      assert.deepEqual(await page.evaluate(()=>window.fixture.saves.at(-1).phones),['912345678']);
      await page.goto(url+'?visual=1&media=multi');
      assert.equal(await page.locator('.contact-secondary-actions').getByRole('button',{name:'Elegir medio para Enviar WhatsApp'}).count(),1);
      await page.locator('.contact-secondary-actions').getByRole('button',{name:'Elegir medio para Enviar WhatsApp'}).click();
      assert.equal(await page.locator('.contact-medium-popover').getByRole('link').count(),2);
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'phone',viewports:[1280,390,320],screenshots:out}));return;
  }
  if(process.env.CONTACT_MEDIA_ONLY==='1'){
    const names=['Citar café','Enviar email','Enviar WhatsApp','Llamar'];
    for(const width of [1280,920,780,760,550,390,320]){
      await page.setViewportSize({width,height:900});
      for(const kind of ['none','one','multi']){
        await page.goto(url+'?visual=1&media='+kind);
        await page.getByRole('heading',{name:'Historia',exact:true}).waitFor();
        await page.evaluate(()=>{window.selectedHrefs=[];document.addEventListener('click',event=>{const a=event.target.closest('a[href]');if(a&&/^(mailto:|tel:|https:\/\/(calendar\.google\.com|wa\.me))/.test(a.href)){window.selectedHrefs.push(a.getAttribute('href'));event.preventDefault();}},true);});
        const group=page.locator('.contact-secondary-actions');
        assert.equal(await group.locator('.button').count(),4);
        const register=page.locator('.contact-history-heading .contact-history-register');
        assert.equal(await register.count(),1);
        assert.equal(await page.locator('.contact-identity-panel .contact-history-register').count(),0);
        const color=await register.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color,getComputedStyle(el).borderRadius]);
        assert.deepEqual(color,['rgb(139, 90, 60)','rgb(255, 253, 251)','999px']);
        const historyHeader=page.locator('.contact-history-heading');
        assert.equal(await historyHeader.getByRole('button').count(),1);
        const measureHeader=()=>historyHeader.evaluate(el=>{
          const r=selector=>el.querySelector(selector).getBoundingClientRect();
          const h=r('h2'),b=r('.contact-history-register'),p=el.getBoundingClientRect();
          return {sameRow:h.right<=b.left&&h.top<b.bottom&&b.top<h.bottom,rightAligned:Math.abs(b.right-p.right)<1,height:b.height,width:b.width};
        });
        const layout=await measureHeader();assert.ok(layout.sameRow&&layout.rightAligned&&layout.height===28&&layout.width<142,JSON.stringify({width,layout}));
        if(width===320&&kind==='none'){
          await historyHeader.evaluate(el=>{el.style.width='205px';});
          const narrow=await measureHeader();assert.ok(narrow.sameRow&&narrow.rightAligned,JSON.stringify(narrow));
          await historyHeader.evaluate(el=>{el.style.removeProperty('width');});
        }
        assert.equal(await page.locator('.contact-method-card a[href^="https://wa.me/"]').count(),0);
        const boxes=await group.locator('.button').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return [r.width,r.height,el.offsetTop]}));
        for(const box of boxes.slice(1))assert.ok(Math.abs(box[0]-boxes[0][0])<1,'equal widths');
        const measureWrap=()=>group.evaluate(el=>{
          const available=el.clientWidth, rootFont=parseFloat(getComputedStyle(document.documentElement).fontSize);
          const labels=[...el.querySelectorAll('.button > span')].map(span=>{
            const text=span.firstChild;const range=document.createRange();range.selectNodeContents(span);
            const lines=new Set([...range.getClientRects()].map(rect=>Math.round(rect.top))).size;
            const words=[...span.textContent.matchAll(/\S+/g)];
            const split=words.some(word=>{range.setStart(text,word.index);range.setEnd(text,word.index+word[0].length);return new Set([...range.getClientRects()].map(rect=>Math.round(rect.top))).size>1;});
            return {text:span.textContent,lines,split};
          });return {available,rootFont,labels};
        });
        const wrap=await measureWrap();
        assert.equal(new Set(boxes.map(box=>box[2])).size,wrap.available>=28.5*wrap.rootFont?1:2,JSON.stringify({width,kind,wrap}));
        assert.ok(wrap.labels.every(label=>label.lines<=2&&!label.split),JSON.stringify({width,kind,wrap}));
        if(width===1280&&kind==='none'){
          const shell=page.locator('.contact-action-layout');
          for(const [size,rows] of [['28.4rem',2],['28.5rem',1],['28.4rem',2]]){
            await shell.evaluate((el,size)=>{el.style.width=size;},size);
            assert.equal(await group.locator('.button').evaluateAll(els=>new Set(els.map(el=>el.offsetTop)).size),rows);
            const nearBreakpoint=await measureWrap();
            assert.ok(nearBreakpoint.labels.every(label=>label.lines<=2&&!label.split),JSON.stringify({size,nearBreakpoint}));
          }
          await shell.evaluate(el=>{el.style.removeProperty('width');});
        }
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        if(kind==='none'){
          for(const name of ['Sin email registrado','Sin teléfono registrado']){
            const buttons=await group.getByRole('button',{name,exact:true}).all();assert.equal(buttons.length,2);for(const button of buttons)assert.ok(await button.isDisabled());
          }
          await shot('media-disabled-'+width);
        }else if(kind==='one'){
          const expected=['https://calendar.google.com/calendar/render?action=TEMPLATE&add=ana%40contacto.example','mailto:ana%40contacto.example','https://wa.me/56912345678','tel:+56912345678'];
          for(let i=0;i<names.length;i++){
            const link=group.getByRole('link',{name:names[i],exact:true});assert.equal(await link.getAttribute('href'),expected[i]);
            await link.click();assert.equal(await page.evaluate(()=>window.selectedHrefs.at(-1)),expected[i]);
          }
          assert.equal(await page.locator('.contact-medium-popover').count(),0);
        }else{
          for(const name of names){
            const trigger=group.getByRole('button',{name:`Elegir medio para ${name}`});await trigger.click();
            const popover=page.locator('.contact-medium-popover');await popover.waitFor();
            assert.equal(await popover.getByRole('link').count(),2,'deduplicated options');
            for(const key of ['Tab','Shift+Tab'])for(let n=0;n<6;n++){
              await page.keyboard.press(key);
              assert.ok(await page.evaluate(()=>Boolean(document.activeElement.closest('.contact-medium-popover'))),'focus trapped');
            }
            if(name==='Citar café')await shot('media-popover-coffee-'+width);
            if(name==='Enviar email')await shot('media-popover-mail-'+width);
            if(name==='Enviar WhatsApp')await shot('media-popover-whatsapp-'+width);
            await page.keyboard.press('Escape');await popover.waitFor({state:'hidden'});
            assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Escape restores focus');
            await trigger.click();await page.locator('.contact-medium-popover').getByRole('link').nth(1).click();
            await popover.waitFor({state:'hidden'});
          }
          assert.deepEqual(await page.evaluate(()=>window.selectedHrefs.slice(-4)),['https://calendar.google.com/calendar/render?action=TEMPLATE&add=otra%40contacto.example','mailto:otra%40contacto.example','https://wa.me/56987654321','tel:+56987654321']);
          await group.getByRole('button',{name:'Elegir medio para Citar café'}).click();
          await page.mouse.click(5,5);
          await page.locator('.contact-medium-popover').waitFor({state:'hidden'});
        }
      }
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'media',viewports:[1280,920,780,760,550,390,320],screenshots:out}));return;
  }
  if(process.argv.includes('--interaction-parity')) {
    await require('./interaction-editor-parity.cjs')({browser,url});
    console.log('PASS paridad de los controles a 1280, 1024, 390 y 320 px.');
    return;
  }
  if(process.argv.includes('--interaction-create')) {
    const fixed=new Date('2026-12-02T22:45:00Z');
    const trigger=target=>target.getByRole('button',{name:'Registrar interacción',exact:true});
    const desktop=page;
    desktop.setDefaultTimeout(8000);
    desktop.on('pageerror',error=>console.error('interaction fixture:',error));
    desktop.on('console',line=>{ if(line.type()==='error') console.error(line.text()); });
    await desktop.setViewportSize({width:1024,height:900});
    await desktop.clock.install({time:fixed});
    await desktop.goto(url+'/?visual=1');
    await trigger(desktop).click();
    const dialog=desktop.locator('.interaction-form-dialog');
    await dialog.waitFor();
    assert.match(await dialog.locator('.modal-head p').textContent(),/Ana de Prueba · Directora de producto en Empresa ejemplo · última interacción hace 12 días/);
    assert.deepEqual(await dialog.locator('.interaction-type-pills button').allTextContents(),['Mensaje','Llamada','Nota manual','Correo','Cita']);
    const messagePill=dialog.getByRole('button',{name:'Mensaje'});
    const callPill=dialog.getByRole('button',{name:'Llamada'});
    const background=el=>getComputedStyle(el).backgroundColor;
    assert.equal(await messagePill.getAttribute('aria-pressed'),'true');
    assert.equal(await messagePill.evaluate(background),'rgb(220, 252, 231)');
    for (const pill of await dialog.locator('.interaction-type-pills button[aria-pressed="false"]').all())
      assert.equal(await pill.evaluate(background),'rgb(255, 255, 255)');
    await callPill.click();
    await desktop.clock.fastForward(200);
    assert.equal(await messagePill.evaluate(background),'rgb(255, 255, 255)');
    assert.equal(await callPill.evaluate(background),'rgb(254, 243, 199)');
    const borders=[];
    for(const pill of await dialog.locator('.interaction-type-pills button').all()) {
      await pill.click();
      const border=await pill.evaluate(el=>getComputedStyle(el).boxShadow);
      assert.ok(!border.includes('139, 90, 60'));
      borders.push(border);
    }
    assert.equal(new Set(borders).size,5);
    await messagePill.click();
    if (process.env.CAPTURE_INTERACTION) await shot('01-escritorio-formulario');
    assert.equal(await dialog.locator('.interaction-direction-pills svg').count(),0);
    const typography=el=>{const s=getComputedStyle(el);return [s.fontFamily,s.fontSize,s.fontWeight];};
    assert.deepEqual(await dialog.locator('.interaction-when-desktop').evaluate(typography),
      await dialog.getByPlaceholder('Café con Alex en Falabella').evaluate(typography));
    assert.equal(await dialog.getByRole('button',{name:'Ahora'}).getAttribute('aria-pressed'),'true');
    assert.equal(await dialog.locator('.interaction-when-desktop').innerText(),'2 dic 2026, 19:45');
    await desktop.clock.fastForward(61000);
    assert.equal(await dialog.locator('.interaction-when-desktop').innerText(),'2 dic 2026, 19:46');
    const inbound=dialog.getByRole('button',{name:'Entrante'});
    await inbound.click(); assert.equal(await inbound.getAttribute('aria-pressed'),'true');
    await inbound.click(); assert.equal(await inbound.getAttribute('aria-pressed'),'false');
    await dialog.locator('.interaction-when-desktop').click();
    let calendar=desktop.locator('.interaction-calendar');
    await calendar.getByRole('button',{name:'Mes anterior'}).click();
    await calendar.getByRole('button',{name:/^14 noviembre/}).click();
    await calendar.getByLabel('Hora',{exact:true}).selectOption('19');
    await calendar.getByLabel('Minutos',{exact:true}).selectOption('42');
    if (process.env.CAPTURE_INTERACTION) await shot('02-escritorio-calendario-hora-minutos');
    await calendar.getByRole('button',{name:'Cerrar',exact:true}).click();
    assert.equal(await dialog.locator('.interaction-when-desktop').innerText(),'14 nov 2026, 19:42');
    assert.equal(await dialog.getByRole('button',{name:'Ahora'}).getAttribute('aria-pressed'),'false');
    await dialog.getByRole('button',{name:'Cita',exact:true}).click();
    await dialog.getByPlaceholder('Café con Alex en Falabella').fill('Título sintético');
    await dialog.locator('textarea').fill('Apunte de prueba');
    await trigger(dialog).click();
    assert.deepEqual(await desktop.evaluate(()=>window.fixture.interactions.at(-1)),{
      interactionId:undefined,contactId:'synthetic',interactionType:'calendar',direction:'unknown',occurredAt:'2026-11-14T19:42',subject:'Título sintético',userNotesRaw:'Apunte de prueba',source:'contact_profile_create'
    });
    await trigger(desktop).click();
    await desktop.clock.fastForward(62000);
    const before=await desktop.evaluate(()=>Date.now());
    await trigger(dialog).click();
    const recorded=Date.parse(await desktop.evaluate(()=>window.fixture.interactions.at(-1).occurredAt));
    assert.ok(recorded>=before && recorded<=before+1000);
    await desktop.goto(url+'/?visual=1&history=edit');
    await desktop.getByRole('button',{name:'Editar minuta',exact:true}).click();
    const edit=desktop.getByRole('dialog',{name:'Editar interacci\u00f3n',exact:true});
    await edit.waitFor();
    assert.equal(await edit.locator('.interaction-when-desktop').innerText(),'20 nov 2026, 12:37');
    assert.equal(await edit.getByRole('button',{name:'Cita',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await edit.getByRole('button',{name:'Ahora',exact:true}).getAttribute('aria-pressed'),'false');
    await desktop.clock.fastForward(125000);
    assert.equal(await edit.locator('.interaction-when-desktop').innerText(),'20 nov 2026, 12:37');
    await edit.getByRole('button',{name:'Guardar cambios',exact:true}).click();
    assert.equal(await desktop.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),'2026-11-20T15:37:28.123Z');
    assert.equal(await desktop.evaluate(()=>window.fixture.interactions.at(-1).direction),'internal');
    await desktop.getByRole('button',{name:'Editar minuta',exact:true}).click();
    await edit.locator('.interaction-when-desktop').click();
    const editCalendar=desktop.locator('.interaction-calendar');
    await editCalendar.getByRole('button',{name:/^21 noviembre/}).click();
    await editCalendar.getByLabel('Hora',{exact:true}).selectOption('09');
    await editCalendar.getByLabel('Minutos',{exact:true}).selectOption('15');
    await editCalendar.getByRole('button',{name:'Cerrar',exact:true}).click();
    assert.equal(await edit.locator('.interaction-when-desktop').innerText(),'21 nov 2026, 09:15');
    await edit.getByRole('button',{name:'Guardar cambios',exact:true}).click();
    assert.equal(await desktop.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),'2026-11-21T09:15:28.123');
    await desktop.goto(url+'/?history=no-title');
    assert.equal(await desktop.locator('.contact-timeline-main strong').textContent(),'Primera línea de prueba');
    assert.equal(await desktop.locator('.contact-timeline-preview').textContent(),'Segunda línea de prueba');
    assert.deepEqual(errors,[]);
    for (const width of (process.env.CAPTURE_INTERACTION ? [390,412,320] : [390,320])){
      const mobile=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width,height:800},hasTouch:true,isMobile:true});
      await mobile.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
      await mobile.clock.install({time:fixed});
      const mobileErrors=[];mobile.on('pageerror',error=>mobileErrors.push(error.message));
      await mobile.goto(url+'/?visual=1');
      await trigger(mobile).click();
      mobile.setDefaultTimeout(8000);
      const form=mobile.locator('.interaction-form-dialog');
      const inline=await form.locator('.interaction-type-pills button').evaluateAll(buttons=>buttons.map(b=>Math.round(b.getBoundingClientRect().top)));
      assert.deepEqual(inline,[inline[0],inline[0],inline[0],inline[3],inline[3]]);
      assert.ok(inline[3]>inline[0]);
      const native=form.locator('input[type="datetime-local"]');
      assert.ok(await native.isVisible());
      assert.equal(await form.locator('.interaction-when-mobile > span').evaluate(el=>getComputedStyle(el).fontSize),'14px');
      assert.equal(await form.locator('.interaction-when-desktop').isVisible(),false);
      assert.ok(await form.locator('.interaction-create-when').evaluate(el=>{
        const field=el.children[0].getBoundingClientRect(),now=el.children[1].getBoundingClientRect();
        return now.top>=field.bottom && field.width>=el.clientWidth-1;
      }));
      if(process.env.CAPTURE_INTERACTION && width!==320) {
        if(width===412) await form.getByRole('button',{name:'Cita',exact:true}).click();
        await mobile.screenshot({path:path.join(out,width===390?'03-formulario-movil-390.png':'04-formulario-movil-412.png'),animations:'disabled'});
      }
      await native.fill('2026-11-14T19:42');
      assert.equal(await form.locator('.interaction-when-mobile > span').innerText(),'14 nov 2026, 19:42');
      assert.equal(await form.getByRole('button',{name:'Ahora'}).getAttribute('aria-pressed'),'false');
      await form.getByRole('button',{name:'Saliente'}).click();
      await trigger(form).click();
      const saved=await mobile.evaluate(()=>window.fixture.interactions.at(-1));
      assert.equal(saved.direction,'outbound');assert.equal(saved.occurredAt,'2026-11-14T19:42');
      assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.deepEqual(mobileErrors,[]);
      await mobile.goto(url+'/?visual=1&history=edit');
      await mobile.getByRole('button',{name:'Editar minuta',exact:true}).click();
      const edit=mobile.getByRole('dialog',{name:'Editar interacci\u00f3n',exact:true});
      const editNative=edit.locator('input[type="datetime-local"]');
      assert.ok(await editNative.isVisible());
      assert.equal(await edit.locator('.interaction-when-mobile > span').innerText(),'20 nov 2026, 12:37');
      assert.equal(await editNative.inputValue(),'2026-11-20T12:37');
      await editNative.fill('2026-11-21T09:15');
      assert.equal(await edit.locator('.interaction-when-mobile > span').innerText(),'21 nov 2026, 09:15');
      await edit.getByRole('button',{name:'Guardar cambios',exact:true}).click();
      assert.equal(await mobile.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),'2026-11-21T09:15:28.123');
      assert.deepEqual(mobileErrors,[]);
      await mobile.close();
    }
    if(process.env.CAPTURE_INTERACTION) console.log('CAPTURAS '+out);
    console.log('PASS alta y edición: calendario desktop, contrato nativo táctil, formato, Ahora, tipos y sentido sin red');
    return;
  }
  if(process.env.CONTACT_FOCAL_ONLY==='1'){
    const confined=async(selector)=>{
      for(const key of ['Tab','Shift+Tab'])for(let i=0;i<16;i++){
        await page.keyboard.press(key);
        assert.ok(await page.evaluate(s=>Boolean(document.activeElement.closest(s)),selector),key+' confined to '+selector);
      }
    };
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:900});await page.goto(url+'?visual=1');
      const trigger=page.getByRole('button',{name:'Editar prioridades',exact:true});await trigger.click();
      await page.getByRole('button',{name:'Fintech',exact:true}).waitFor();
      const close=await page.getByRole('button',{name:'Cerrar prioridades',exact:true}).boundingBox();
      const search=await page.getByPlaceholder('Buscar prioridad…').boundingBox();
      assert.ok(close.y+close.height<=search.y,'close is separate from search');
      await confined('.contact-priority-popover');
      await page.getByPlaceholder('Buscar prioridad…').fill('Fintech');
      assert.equal(await page.getByRole('button',{name:'Retail',exact:true}).count(),0);
      await page.getByPlaceholder('Buscar prioridad…').fill('');
      await shot('focal-popover-open-'+width);
      await page.evaluate(()=>{window.fixture.failPriority=true;});
      await page.getByRole('button',{name:'Fintech',exact:true}).click();
      assert.equal(await page.getByRole('alert').textContent(),'No pudimos guardar las prioridades. Inténtalo de nuevo');
      assert.equal(await page.getByRole('button',{name:'Fintech',exact:true}).getAttribute('aria-pressed'),'true');
      await confined('.contact-priority-popover');await shot('focal-popover-error-'+width);
      await page.keyboard.press('Escape');
      await page.locator('.contact-priority-popover').waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Escape restores trigger');
      await shot('focal-popover-closed-'+width);
      await trigger.click();await page.evaluate(()=>{window.fixture.failPriority=false;});
      await page.getByRole('button',{name:'Fintech',exact:true}).click();
      await page.getByRole('alert').waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>window.fixture.assignments.length),1,'recovery persists once');
      await page.getByRole('button',{name:'Cerrar prioridades',exact:true}).click();
      assert.ok(await page.locator('.contact-priority-trigger').evaluate(el=>el===document.activeElement),'close restores trigger');
      const history=page.locator('.contact-history-panel');
      assert.equal(await history.getByRole('button',{name:/^(Expandir|Contraer) todas$/}).count(),0);
      const item=history.locator('.contact-timeline-item').first();
      await item.locator('summary').press('Enter');await item.and(page.locator('[open]')).waitFor();
      assert.equal(await history.locator('.contact-timeline-item[open]').count(),1);
      await item.locator('summary').press('Enter');await item.and(page.locator('[open]')).waitFor({state:'hidden'});
      assert.equal(await history.locator('.contact-timeline-item[open]').count(),0);
      await page.getByRole('button',{name:'Editar minuta'}).first().click();
      assert.equal(await page.locator('.interaction-when-desktop').innerText(),'20 nov 2026, 12:37');
      await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),'2026-11-20T15:37:28.123Z');
      await page.getByRole('button',{name:'Registrar interacción',exact:true}).click();
      const saveInteraction=page.locator('.interaction-editor-dialog').getByRole('button',{name:'Registrar interacción',exact:true});
      await page.locator('.interaction-when-desktop').click();
      const calendar=page.locator('.interaction-calendar');
      if (!(await calendar.getByRole('button',{name:/^25 noviembre/}).count())) await calendar.getByRole('button',{name:'Mes anterior'}).click();
      const day=calendar.getByRole('button',{name:/^25 noviembre/});
      if (await day.count()) await day.click();
      else await calendar.locator('.interaction-calendar-days button').nth(24).click();
      await calendar.getByLabel('Hora',{exact:true}).selectOption('09');
      await calendar.getByLabel('Minutos',{exact:true}).selectOption('37');
      await calendar.getByRole('button',{name:'Cerrar',exact:true}).click();
      await shot('focal-interaction-date-'+width);
      await saveInteraction.click();
      assert.match(await page.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),/^\d{4}-\d{2}-25T09:37$/);
      await page.goto(url);await page.locator('#create').click();const dialog=page.locator('dialog');await dialog.waitFor();
      assert.equal(await dialog.locator('#contact-name-error').count(),0);
      await confined('dialog');assert.equal(await dialog.locator('#contact-name-error').count(),0);
      await shot('focal-create-initial-'+width);
      await dialog.getByRole('button',{name:'Crear contacto',exact:true}).click();
      await dialog.getByText('El nombre es obligatorio.').waitFor();
      await dialog.getByPlaceholder('Nombre del contacto').fill('Contacto sintético');
      assert.equal(await dialog.locator('#contact-name-error').count(),0);
      await page.keyboard.press('Escape');await dialog.getByRole('button',{name:'Descartar contacto',exact:true}).click();
      await dialog.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>document.activeElement.id),'create');
      assert.equal(await page.evaluate(()=>window.fixture.saves.length),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'focal',viewports:[1280,390,320],screenshots:out}));return;
  }
  if(process.env.CONTACT_ACTIONS_ONLY==='1'){
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:900});await page.goto(url+'?visual=1');
      await page.getByRole('heading',{name:'Historia',exact:true}).waitFor();
      const whatsapp=page.locator('.contact-secondary-actions').getByRole('link',{name:'Enviar WhatsApp'});
      assert.equal(await whatsapp.count(),1);
      assert.equal(await whatsapp.getAttribute('href'),'https://wa.me/56912345678');
      assert.equal(await page.locator('.contact-secondary-actions').getByRole('link',{name:'Enviar email'}).count(),1);
      assert.equal(await page.locator('.contact-secondary-actions').getByRole('link',{name:'Citar café'}).count(),1);
      assert.equal(await page.locator('.contact-method-card a[href^="https://wa.me/"]').count(),0);
      assert.equal(await page.getByRole('button',{name:'Cambiar a Persona'}).getAttribute('aria-pressed'),'true');
      assert.equal(await page.getByRole('button',{name:'En foco: activo'}).getAttribute('aria-pressed'),'true');
      const actionBoxes=await page.locator('.contact-secondary-actions > .button').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return [Math.round(r.width),el.offsetTop];}));
      assert.equal(actionBoxes.length,4);assert.equal(new Set(actionBoxes.map(box=>box[0])).size,1);const available=await page.locator('.contact-secondary-actions').evaluate(el=>el.clientWidth/parseFloat(getComputedStyle(document.documentElement).fontSize));assert.equal(new Set(actionBoxes.map(box=>box[1])).size,available>=28.5?1:2);
      assert.equal(await whatsapp.locator('svg').evaluate(el=>getComputedStyle(el).fill),'rgb(37, 211, 102)');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await shot('focal-actions-'+width);
      await page.getByRole('button',{name:'Cambiar a Persona'}).click();
      assert.equal(await page.getByRole('button',{name:'Cambiar a Headhunter'}).getAttribute('aria-pressed'),'false');
      await shot('focal-person-'+width);
      await page.getByRole('button',{name:'Cambiar a Headhunter'}).click();
      assert.equal(await page.getByRole('button',{name:'Cambiar a Persona'}).getAttribute('aria-pressed'),'true');
      await page.getByRole('button',{name:'Editar contacto'}).click();
      const dialog=page.locator('dialog');await dialog.waitFor();
      const focus=dialog.getByRole('checkbox',{name:/Foco networking/});
      const headhunter=dialog.getByRole('checkbox',{name:/Headhunter/});
      assert.equal(await focus.isChecked(),true);assert.equal(await headhunter.isChecked(),true);
      await dialog.locator('.contact-editor-toggle').filter({hasText:'Headhunter'}).click();assert.equal(await headhunter.isChecked(),false);
      await dialog.locator('.contact-editor-toggle').filter({hasText:'Headhunter'}).click();await shot('focal-headhunter-editor-'+width);
      await page.keyboard.press('Escape');
      if(await dialog.getByRole('button',{name:'Descartar contacto'}).count())await dialog.getByRole('button',{name:'Descartar contacto'}).click();
      await page.locator('#create').click();
      await dialog.locator('summary').click();
      const createFocus=dialog.getByRole('checkbox',{name:/Foco networking/});
      const createHeadhunter=dialog.getByRole('checkbox',{name:/Headhunter/});
      assert.equal(await createFocus.isChecked(),true);assert.equal(await createHeadhunter.isChecked(),false);
      await dialog.locator('.contact-editor-toggle').filter({hasText:'Headhunter'}).click();
      assert.equal(await createHeadhunter.isChecked(),true);
      await shot('focal-headhunter-create-'+width);
      await page.keyboard.press('Escape');
      await dialog.getByRole('button',{name:'Descartar contacto'}).click();
      await page.goto(url);
      assert.equal(await page.getByRole('link',{name:'Enviar WhatsApp'}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Cambiar a Headhunter'}).getAttribute('aria-pressed'),'false');
    }
    assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',mode:'actions',viewports:[1280,390,320],screenshots:out}));return;
  }
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:900});await page.goto(url+'?visual=1');
    await page.getByRole('heading',{name:'Historia',exact:true}).waitFor();
    assert.ok(await page.locator('.contact-status-select').evaluate(el=>{
      const style=getComputedStyle(el);const ctx=document.createElement('canvas').getContext('2d');
      ctx.font=style.font;
      return el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)>=ctx.measureText(el.selectedOptions[0].text).width;
    }),'status label fits '+width);
    await page.locator('.contact-profile-page').screenshot({path:path.join(out,'visual-profile-'+width+'.png')});
    await page.getByRole('button',{name:'Editar prioridades',exact:true}).click();
    await page.getByRole('button',{name:'Fintech',exact:true}).waitFor();
    await shot('visual-popover-'+width);await page.keyboard.press('Escape');
    await page.goto(url+'?visual=1&empty=1');
    await page.getByRole('button',{name:'Agregar prioridades',exact:true}).waitFor();
    await page.locator('.contact-profile-page').screenshot({path:path.join(out,'visual-profile-empty-'+width+'.png')});
    await page.locator('#create').click();const dialog=page.locator('dialog');await dialog.waitFor();
    await shot('visual-create-compact-'+width);
    await dialog.locator('summary').click();
    await shot('visual-create-expanded-'+width);
    const geometry=()=>dialog.evaluate(el=>{
      const scroll=el.querySelector('.contact-editor-scroll').getBoundingClientRect();
      const footer=el.querySelector('footer').getBoundingClientRect();
      return {noOverlap:scroll.bottom<=footer.top+1,footerVisible:footer.bottom<=innerHeight+1,noOverflow:el.scrollWidth<=el.clientWidth};
    });
    assert.deepEqual(await geometry(),{noOverlap:true,footerVisible:true,noOverflow:true},'footer geometry '+width);
    await dialog.locator('.contact-editor-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await shot('visual-create-bottom-'+width);
    const priorities=await dialog.locator('.contact-editor-priorities').boundingBox();
    const footer=await dialog.locator('footer').boundingBox();
    assert.ok(priorities.y+priorities.height<=footer.y+1,'last fields accessible '+width);
    if(width<760){
      await page.setViewportSize({width,height:500});
      await dialog.locator('.contact-editor-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
      assert.deepEqual(await geometry(),{noOverlap:true,footerVisible:true,noOverflow:true},'short viewport footer '+width);
      await page.screenshot({path:path.join(out,'visual-create-short-bottom-'+width+'.png')});
      await page.setViewportSize({width,height:900});
    }
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Registrar interacción',exact:true}).click();
    await page.locator('.interaction-when-desktop').click();
    await page.getByLabel('Hora',{exact:true}).selectOption('09');await page.getByLabel('Minutos',{exact:true}).selectOption('37');
    await page.locator('.interaction-calendar').getByRole('button',{name:'Cerrar',exact:true}).click();
    await shot('visual-interaction-'+width);
    await page.getByRole('button',{name:'Cerrar editor de interaccion'}).click();
    await page.getByRole('button',{name:'Editar minuta'}).first().click();
    const before='2026-11-20T15:37:28.123Z';
    await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.fixture.interactions.at(-1).occurredAt),before,'unchanged timestamp preserved');
  }
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:'+server.address().port);
    await page.getByRole('heading',{name:'Historia',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Agregar interaccion',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Actualizar datos del contacto',exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'profile overflow '+width);
    if(width<760)assert.ok(await page.locator('.contact-interactions-panel').evaluate(el=>el.getBoundingClientRect().top)<await page.locator('.contact-side-stack').evaluate(el=>el.getBoundingClientRect().top));
    await page.screenshot({path:path.join(out,'profile-'+width+'.png'),fullPage:true});
    await page.getByRole('button',{name:'Agregar prioridades',exact:true}).click();
    await page.getByRole('button',{name:'Prioridad de prueba',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.fixture.assignments.length),1);
    await page.getByPlaceholder('Buscar prioridad…').fill('no coincide');
    await page.getByText('No hay prioridades con ese nombre.').waitFor();
    await page.getByPlaceholder('Buscar prioridad…').fill('');
    await page.getByRole('button',{name:'Una prioridad con un nombre extenso para comprobar el ajuste de los chips',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'priority overflow');
    await page.evaluate(()=>{window.fixture.failPriority=true;});
    await page.getByRole('button',{name:'Prioridad de prueba',exact:true}).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('button',{name:'Prioridad de prueba',exact:true}).getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>{window.fixture.failPriority=false;});
    await page.screenshot({path:path.join(out,'priorities-'+width+'.png'),fullPage:true});
    await page.keyboard.press('Escape');
    await page.locator('#create').click();const dialog=page.locator('dialog');await dialog.waitFor();
    assert.equal(await dialog.getByText('El nombre es obligatorio.').count(),0);
    await dialog.getByPlaceholder('Sin empresa').focus();
    assert.equal(await dialog.getByText('El nombre es obligatorio.').count(),0,'name remains quiet before submit');
    await dialog.getByRole('button',{name:'Crear contacto',exact:true}).click();await dialog.getByText('El nombre es obligatorio.').waitFor();
    await dialog.getByPlaceholder('Nombre del contacto').fill('Contacto sintético');
    await dialog.getByPlaceholder('correo@empresa.cl',{exact:true}).first().fill('incorrecto');
    await dialog.getByPlaceholder('Nombre del contacto').focus();await dialog.getByText('Debe tener formato de correo, por ejemplo nombre@empresa.cl.').waitFor();
    await dialog.getByPlaceholder('correo@empresa.cl',{exact:true}).first().fill('');
    await dialog.getByRole('button',{name:'Agregar correo adicional',exact:true}).click();
    await dialog.getByRole('textbox',{name:'Correo 2',exact:true}).fill('adicional@contacto.example');
    await dialog.locator('summary').click();
    await page.screenshot({path:path.join(out,'create-'+width+'.png'),fullPage:true});
    assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false,'dialog overflow '+width);
    await page.keyboard.press('Escape');await dialog.getByRole('button',{name:'Seguir editando'}).click();
    assert.equal(await dialog.getByPlaceholder('Nombre del contacto').inputValue(),'Contacto sintético');
    for(let i=0;i<25;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('dialog'))),true);}
    await dialog.getByRole('button',{name:'Crear contacto',exact:true}).click();await dialog.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.fixture.saves.length),1);
    assert.deepEqual(await page.evaluate(()=>window.fixture.saves[0].emails),['adicional@contacto.example']);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'create');
    await page.evaluate(()=>{window.fixture.failRead=true;});
    await page.getByRole('button',{name:'Editar prioridades',exact:true}).click();
    await page.getByText('No pudimos cargar tus prioridades.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Prioridad de prueba',exact:true}).isDisabled(),true);
    await page.evaluate(()=>{window.fixture.failRead=false;});
    await page.getByRole('button',{name:'Reintentar',exact:true}).click();
    await page.getByRole('button',{name:'Prioridad de prueba',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Registrar interacción',exact:true}).click();
    assert.match(await page.locator('.interaction-when-desktop').innerText(),/^\d{1,2} \w+ \d{4}, \d{2}:\d{2}$/);
    await page.screenshot({path:path.join(out,'interaction-'+width+'.png'),fullPage:true});
    await page.getByRole('button',{name:'Cerrar editor de interaccion'}).click();
    await page.getByRole('button',{name:'Editar minuta'}).click();
    await page.getByRole('heading',{name:'Editar interacción',exact:true}).waitFor();
    assert.equal(await page.locator('.contact-timeline-item').getAttribute('open'),null);
    await page.getByRole('button',{name:'Cerrar editor de interaccion'}).click();
    await page.locator('.contact-timeline-item summary').click();
    assert.equal(await page.locator('.contact-timeline-item').getAttribute('open'),'');
    await page.locator('#create').click();
    await dialog.getByPlaceholder('Nombre del contacto').fill('Descartar prueba');
    await page.keyboard.press('Escape');
    await dialog.getByRole('button',{name:'Descartar contacto',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.fixture.saves.length),1);
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',viewports:[1280,390,320],screenshots:out}));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await browser?.close();server?.close();});
