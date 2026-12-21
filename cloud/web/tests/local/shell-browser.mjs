// Real ApplicationFrame/Shell/menus/search/filters/BF06/BF12; synthetic adapters only.
import assert from 'node:assert/strict';
import {runEditorialSlideshow} from './editorial-slideshow.mjs';
import {inspectCoachMoka,runShellVisualCorrection} from './shell-visual-correction.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {parseEditorialCsv,currentEditorialSlides,editorialDocument} from '../../lib/editorial.ts';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const req=createRequire(path.join(root,'package.json'));
const webpackAdapter=req('next/dist/compiled/webpack/webpack');webpackAdapter.init?.();const {webpack}=webpackAdapter;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coffeecito-shell-v2-'));
const imp=f=>JSON.stringify(path.join(root,f).replaceAll('\\','/'));
const write=(p,s)=>fs.writeFileSync(path.join(dir,p),s);
let browser;
const syntheticFixture={status:'ready',slides:currentEditorialSlides(parseEditorialCsv(fs.readFileSync(path.join(root,'tests/fixtures/editorial.csv'),'utf8')).slides)};
const scrollFixture={status:'ready',slides:[syntheticFixture.slides[0],{id:'long-scroll',srcdoc:editorialDocument('<h2>Lectura extensa de prueba</h2>'+Array.from({length:60},(_,i)=>'<p>Párrafo '+(i+1)+': contenido sintético para comprobar scroll dentro del iframe.</p>').join(''))}]};
const editorialOnly=process.argv.includes('--editorial-slideshow-only');
const mokaOnly=process.argv.includes('--coach-moka-only');
const fixture=editorialOnly&&process.argv.includes('--real-editorial')?await fetch('http://localhost:3002/api/editorial',{credentials:'omit'}).then(r=>{assert.equal(r.status,200);return r.json();}):syntheticFixture;
if(editorialOnly)assert.ok(fixture.status==='ready'&&fixture.slides.length>=2);
try {
write('loader.cjs',`const ts=require(${JSON.stringify(req.resolve('typescript'))});module.exports=s=>ts.transpileModule(s,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;`);
write('nav.tsx',`import React,{useSyncExternalStore} from 'react';const subscribe=f=>{window.addEventListener('popstate',f);return()=>window.removeEventListener('popstate',f);};export const usePathname=()=>useSyncExternalStore(subscribe,()=>location.pathname,()=>'/');export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search,()=>''));export const navigate=url=>{history.pushState(null,'',url);window.dispatchEvent(new PopStateEvent('popstate'));};export const useRouter=()=>({push:navigate});export default function Link({href,children,...p}){return <a href={href} {...p} onClick={e=>{e.preventDefault();navigate(href);}}>{children}</a>;}`);
write('providers.tsx',`import React,{useEffect,useState} from 'react';import {RefreshCw} from 'lucide-react';export const AuthGate=({children})=>React.cloneElement(children,{onSignOut:()=>{window.signouts++;}});export const SystemAccessProvider=({children})=>children;export const InteractionSyncPreferencesProvider=({children})=>children;export const OnboardingProvider=({children})=>children;export const useOnboarding=()=>({loading:false,routeReady:true,loadFailed:false,replay:()=>{window.tutorial++;}});export const useSystemAccess=()=>({admin:window.admin});export const canRenderSystemSurface=(s)=>s.admin;export const expectedNetworkingCycleId=async()=>null;
export function ActivitySyncButton(){useEffect(()=>{window.syncMounts++;return()=>{window.syncUnmounts++;}},[]);const [open,setOpen]=useState(false);return <span className="activity-sync-control global-activity-sync-control"><button className="button secondary square global-activity-sync" aria-label="Sincronización" onClick={()=>setOpen(!open)}><RefreshCw aria-hidden="true"/></button>{open?<section className="activity-sync-popover" style={{minHeight:260}} role="dialog" aria-label="Estado de sincronización"><button onClick={()=>window.syncCalls++}>Actualizar sintético</button></section>:null}</span>;}
export const InvitationButton=({openRequest})=>openRequest?<span role="status">Invitación existente solicitada</span>:null;
export const CoachFace=()=> <div className="coach-bot-head"><div className="coach-bot-eye"/><div className="coach-bot-eye"/><div className="coach-bot-mouth"/></div>;
export const CoachModule=({contactId,total,todos})=><section aria-label="Coach expandido existente">{contactId?'Contacto '+contactId:'Todas las sugerencias'}<p>{todos.length} visibles / {total} total</p></section>;`);
write('coach-read.ts',`export * from ${imp('lib/coachConfig.ts')};export const readTodoConfigs=async()=>[];export const readCoachActionLog=async()=>[];export const saveTodoConfigModes=async()=>{throw Error('Writes forbidden');};`);
write('transport.ts',`export const supabase=null;export const supabaseConfigError='Synthetic transport forbidden';`);
write('data.ts',`export {OBJECTIVE_PRIORITIES} from ${imp('lib/cycleObjectiveActions.ts')};export const objectiveTypeLabel=x=>x;export const objectivePriorityLabel=x=>x; export const readAllActiveContacts=async()=>{window.contactReads++;return window.contacts;};export const readObjectives=async()=>window.priorities;export const readWorkspaceTodos=async()=>{if(window.holdTodos)await new Promise(resolve=>window.resolveTodos=resolve);if(window.failTodos)throw Error('synthetic');return window.todos;};export const readAllInteractions=async()=>[];export const readTrackingSnapshot=async()=>{window.trackingReads++;return structuredClone(window.snapshot);};export const readDashboardDetails=async()=>({contacts:window.contacts,interactions:[],participants:[],sources:[],referrals:[]});export const buildHeadhunterCompanies=()=>[];`);
write('entry.tsx',`
import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import {Shell} from ${imp('components/Shell.tsx')};
import {CompaniesTable} from ${imp('components/CompaniesTable.tsx')};
import {ApplicationFrame} from ${imp('components/ApplicationFrame.tsx')};
import {ReadOnlyDashboard} from ${imp('components/ReadOnlyDashboard.tsx')};
import {OnboardingIntroSlides} from ${imp('components/OnboardingIntroSlides.tsx')};
import {EditorialFeed} from ${imp('components/EditorialFeed.tsx')};
import {useWorkspace} from ${imp('components/WorkspaceState.tsx')};
import {usePathname,useSearchParams,navigate} from './nav';
import {trackingFixture,coffee} from ${imp('tests/trackingFixtures.ts')};
import {CoachModule} from ${imp('components/CoachPreview.tsx')};
window.admin=true;window.syncMounts=0;window.syncUnmounts=0;window.syncCalls=0;window.signouts=0;window.tutorial=0;window.contactReads=0;window.trackingReads=0;
window.snapshot=trackingFixture();coffee(window.snapshot,'a','2026-10-28T12:00:00Z');coffee(window.snapshot,'b','2026-10-31T12:00:00Z','b');
window.priorities=window.snapshot.priorities.map(p=>({...p,is_active:true}));window.todos=['a','b'].map((id,i)=>({id:'t'+i,object_id:id,object_type:'contact',todo_type:'NETWORKING_STATUS_CHANGE',created_at:'2026-11-11T12:00:00Z',summary:'Persona '+id,current_state:{networking_status:'Pendiente'},suggested_state:{networking_status:'Contactado'},evidence:{},actions_json:[],status:'active'}));
window.contacts=window.snapshot.contacts.map(c=>({...c,display_name:c.id==='a'?'Persona Alfa':'Persona '+c.id,company:'Empresa sintética',role:'',is_active:true,contact_emails:[],contact_phones:[],headhunters_domains:[],contact_objective_assignments:[]}));
function Main(){const [companies,setCompanies]=useState(new Set());const path=usePathname(),id=useSearchParams().get('contactId'),workspace=useWorkspace();window.workspace=workspace;useEffect(()=>{if(!workspace)return;workspace.setProfile(id?{profile:{contact:{id},todos:window.todos.filter(t=>t.object_id===id),interactions:[]},onReload:()=>{}}:null);return()=>workspace.setProfile(null);},[id,workspace?.setProfile]);return path==='/'||path==='/dashboard'?<ReadOnlyDashboard view="home"/>:path==='/planificar'?<ReadOnlyDashboard view="planning"/>:path==='/contactos'&&!id&&window.visualCorrection?<CompaniesTable contacts={window.companyContacts} selected={companies} onSelectionChange={setCompanies}/>:<section className="panel"><h1>{id?'Ficha sintética':path}</h1><button>Acción existente</button></section>;}
function App(){if(new URLSearchParams(location.search).has('coach-variants'))return <><CoachModule todos={[]} total={0} variant="contact"/><CoachModule mode="onboarding"><p>Coach del tutorial</p></CoachModule></>;if(new URLSearchParams(location.search).has('intro'))return <OnboardingIntroSlides onStart={()=>{}}/>;const [count,setCount]=useState(null);const [admin,setAdmin]=useState(true);window.navigate=navigate;window.setCount=setCount;window.setAdmin=v=>{window.admin=v;setAdmin(v);};if(new URLSearchParams(location.search).has('legacy'))return <Shell><p>Referencia sintética del header anterior</p></Shell>;return <><ApplicationFrame key={admin?'admin':'user'}><Main/></ApplicationFrame>{count!==null?<div id="feed-fixture" style={{paddingBottom:100}}><EditorialFeed fixture={{status:count===-1?'error':'ready',slides:window.feed.slides.slice(0,Math.max(count,0))}}/></div>:null}</>;}
window.feed=${JSON.stringify(fixture)};window.syntheticFeed=${JSON.stringify(syntheticFixture)};window.scrollFeed=${JSON.stringify(scrollFixture)};createRoot(document.getElementById('root')).render(<App/>);
`);
await new Promise((resolve,reject)=>{const compiler=webpack({mode:'development',target:'web',devtool:false,context:root,entry:path.join(dir,'entry.tsx'),output:{path:dir,filename:'bundle.js'},resolve:{extensions:['.tsx','.ts','.js','.json'],modules:[path.join(root,'node_modules')]},module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:[path.join(dir,'loader.cjs')]}]},plugins:[new webpack.DefinePlugin({"process.env":JSON.stringify({NODE_ENV:"development"})}),new webpack.NormalModuleReplacementPlugin(/(next\/link|next\/navigation)$/,path.join(dir,'nav.tsx')),new webpack.NormalModuleReplacementPlugin(/(AuthGate|OnboardingProvider|SystemAccess|systemAccess|InteractionSyncPreferencesProvider|ActivitySyncButton|InvitationButton|networkingCycles)$/,path.join(dir,'providers.tsx')),new webpack.NormalModuleReplacementPlugin(/(cloudData|cycleObjectiveActions|workspaceRead|trackingRead|dashboardDetails)$/,path.join(dir,'data.ts')),new webpack.NormalModuleReplacementPlugin(/(coachConfig|coachLog)$/,path.join(dir,'coach-read.ts')),new webpack.NormalModuleReplacementPlugin(/supabaseClient(\.ts)?$/,path.join(dir,'transport.ts'))]});compiler.run((e,s)=>compiler.close(()=>e||s.hasErrors()?reject(e||Error(s.toString({all:false,errors:true}))):resolve()));});
const {chromium}=requirePlaywright();browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900}});const page=await context.newPage();const errors=[],external=[];let manualLink=false;let explicitLinks=0;page.on('pageerror',e=>{errors.push(e.message);console.error('BROWSER:',e.message);});page.setDefaultTimeout(6000);
await context.route('**/*',async route=>{const u=new URL(route.request().url());if(manualLink&&u.href==='https://example.org/news'){explicitLinks++;return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Destino sintético</title><p>Enlace explícito simulado</p>'});}if(u.origin!=='http://127.0.0.1:43582'){external.push(u.origin);return route.abort();}if(u.pathname==='/api/editorial')return route.fulfill({json:fixture});if(u.pathname==='/wordmark.woff2'&&mokaOnly)return route.fulfill({status:204,body:''});if(u.pathname==='/wordmark.woff2')return route.fulfill({contentType:'font/woff2',body:fs.readFileSync(path.join(root,'.next/dev/static/media/7ff6869a1704182a-s.p.woff2'))});if(u.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(dir,'bundle.js'),'utf8')});if(u.pathname==='/styles.css')return route.fulfill({contentType:'text/css',body:['node_modules/swiper/swiper.css','node_modules/swiper/modules/pagination.css','styles/tokens.css','styles/components.css','styles/invitations.css','styles/tracking.css','styles/shell.css','styles/coach-moka.css'].map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n')+fs.readFileSync(path.join(root,'app/globals.css'),'utf8').replace(/^@import.*$/gm,'')+(mokaOnly?"":`@font-face{font-family:LatoFixture;src:url(/wordmark.woff2);font-weight:900}:root{--font-coffeecito-wordmark:LatoFixture}`)});if(u.pathname.startsWith('/brand/'))return route.fulfill({contentType:u.pathname.endsWith('.webp')?'image/webp':'image/svg+xml',body:fs.readFileSync(path.join(root,'public',u.pathname))});return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script src="/bundle.js"></script>'});});
await page.goto('http://127.0.0.1:43582/');if(!mokaOnly){await page.getByRole('heading',{name:'Información y novedades',exact:true}).waitFor();await page.waitForFunction(()=>window.contactReads===1);}
if(mokaOnly){
 await page.emulateMedia({reducedMotion:'no-preference'});
 const trigger=page.getByRole('button',{name:/Coach: [1-9]\d* grupos pendientes/});
 const panel=page.getByRole('dialog',{name:'Coach',exact:true});
 await trigger.waitFor();
 const badge=trigger.locator('.shell-coach-count');
 const badgeText=await badge.innerText();
 assert.match(badgeText,/^[1-9]\d*$/);
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:850});
   const mini=trigger.locator('.coach-moka-art');
   assert.equal(await mini.count(),1);
   assert.equal(await mini.getAttribute('aria-hidden'),'true');
   assert.match(await mini.evaluate(el=>getComputedStyle(el,"::after").backgroundImage),/coach-moka-head\.webp/);
   assert.equal(await mini.evaluate(svg=>svg.getAnimations({subtree:true}).length),0);
   await inspectCoachMoka(page,width);
   const miniature=await mini.boundingBox();
   assert(miniature.width>=30 && miniature.height>=20,JSON.stringify(miniature));
   assert.equal(await badge.innerText(),badgeText);
   await trigger.screenshot({path:path.join(dir,'moka-mini-'+width+'.png'),animations:'disabled'});
   await trigger.press('Enter');
   const large=panel.locator('.coach-moka-art');
   await large.waitFor();
   assert.equal(await page.getByRole('region',{name:'Coach IA'}).count(),1);
   assert.equal(await panel.getByRole('button',{name:'Configurar automatizaciones'}).count(),1);
   assert.equal(await large.evaluate(el=>getComputedStyle(el).animationName),'coach-moka-breathe, coach-moka-blink');
   const blink=await large.evaluate(el=>{
     const anim=el.getAnimations().find(animation=>animation.animationName==='coach-moka-blink');anim.pause();
     return [0,3700,3900,4180,12090,12300,12600].map(time=>{
       anim.currentTime=time;
       return parseFloat(getComputedStyle(el).backgroundPositionX);
     });
   });
   assert.deepEqual(blink,[0,0,40,0,0,40,0]);
   const lean=await large.evaluate(el=>{
     const anim=el.getAnimations().find(animation=>animation.animationName==='coach-moka-breathe');anim.pause();
     return [0,1984,4464,8184,10292].map(time=>{
       anim.currentTime=time;
       return parseFloat(getComputedStyle(el).rotate);
     });
   });
   assert.deepEqual(lean,[0,2.2,0,-1.5,0]);
   const group=panel.locator('.coach-group-title').first();
   await group.hover();
   const mouth=large.locator('.coach-moka-speech path');
   await mouth.waitFor();
   const mouthFrames=await mouth.evaluate(el=>{
     const anim=el.getAnimations()[0];anim.pause();
     if(anim.effect.getComputedTiming().iterations!==1) throw new Error('Speech must not loop');
     return [0,80,158.4,567.6,1320].map(time=>{
       anim.currentTime=time;
       return Number(getComputedStyle(el).opacity);
     });
   });
   assert.equal(mouthFrames[0],0);
   assert(mouthFrames[1]>0 && mouthFrames[1]<1);
   assert(mouthFrames[2]>.98 && mouthFrames[3]>.98);
   assert.equal(mouthFrames[4],0);
   const beforeExpand=await mouth.elementHandle();
   await group.press('Enter');
   await page.waitForFunction(el=>!el.isConnected,beforeExpand);
   assert.equal(await group.getAttribute('aria-expanded'),'true');
   assert.equal(await mouth.evaluate(el=>getComputedStyle(el).animationName),'coach-moka-speak');
   assert(await panel.evaluate(el=>el.getBoundingClientRect().left>=-1&&el.getBoundingClientRect().right<=innerWidth+1));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await panel.screenshot({path:path.join(dir,'moka-popup-'+width+'.png'),animations:'disabled'});
   await page.keyboard.press('Escape');
   await panel.waitFor({state:'hidden'});
   assert(await trigger.evaluate(el=>el===document.activeElement));
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 await trigger.press('Enter');
 const frozen=panel.locator('.coach-moka-art');
 await frozen.waitFor();
 await panel.locator('.coach-group-title').first().press('Enter');
 assert.equal(await frozen.locator('.coach-moka-speech').evaluate(el=>getComputedStyle(el).display),'none');
 assert.equal(await frozen.evaluate(svg=>getComputedStyle(svg).animationName),'none');
 assert.equal(await frozen.evaluate(svg=>svg.getAnimations({subtree:true}).length),0);
 assert.equal(await frozen.evaluate(el=>parseFloat(getComputedStyle(el).backgroundPositionX)),0);
 await panel.screenshot({path:path.join(dir,'moka-reduced-320.png'),animations:'disabled'});
 await page.keyboard.press('Escape');
 await page.goto('http://127.0.0.1:43582/?coach-variants');
 await page.locator('.coach-bot-head').first().waitFor();
 assert.equal(await page.locator('.coach-bot-head').count(),2);
 assert.equal(await page.locator('.coach-moka-art').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS Coach Moka real: 1440/390/320, contador, argumentos de alcance, teclado, sin red ni animación reducida. Evidence: '+dir);

}else if(editorialOnly){
 await runEditorialSlideshow({page,context,dir,real:process.argv.includes('--real-editorial')});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('BF-12 isolated harness completed; see checks/limitations in editorial-results.json. Evidence: '+dir);
}else if(process.argv.includes('--visual-correction-only')){
 await runShellVisualCorrection({page,context,dir});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS focused visual correction; no external requests or browser errors. Evidence: '+dir);
}else{
for(const width of [1440,1024,768,390,375,320]){
 await page.setViewportSize({width,height:width<768?844:1024});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'shell horizontal overflow '+width);
 assert.equal(await page.getByRole('navigation').count(),1);assert.equal(await page.evaluate(()=>!!(document.querySelector('nav').compareDocumentPosition(document.querySelector('#workspace-main'))&Node.DOCUMENT_POSITION_FOLLOWING)),width>760);
 const positions=await page.locator('.editorial-home-grid > section').evaluateAll(nodes=>nodes.map(n=>({x:n.getBoundingClientRect().x,y:n.getBoundingClientRect().y})));
 if(width>760){assert.ok(positions[1].x>positions[0].x);assert.ok(positions[2].y>positions[0].y);}else{assert.ok(positions[1].y>positions[0].y);assert.ok(positions[2].y>positions[1].y);}
 await page.getByRole('button',{name:'Más',exact:true}).click();await page.getByRole('menuitem',{name:'Contactos',exact:true}).waitFor();
 const box=await page.getByRole('menu').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);await page.keyboard.press('Escape');assert.equal(await page.getByRole('menu').count(),0);
 await page.screenshot({path:path.join(dir,`home-${width}.png`),fullPage:true});
 const blocks=await page.locator('.editorial-home-grid > section').evaluateAll(nodes=>nodes.slice(0,2).map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})));
 fs.writeFileSync(path.join(dir,`layout-${width}.json`),JSON.stringify({width,blocks,iframe:await page.locator('.editorial-home-grid iframe').first().boundingBox()},null,2));
 const homeFeed=page.locator('.editorial-home-grid .editorial-block');await homeFeed.getByRole('button',{name:'Novedad siguiente'}).click();await homeFeed.getByRole('button',{name:'Ver más',exact:true}).click();const longHome=page.locator('.editorial-dialog iframe').contentFrame();assert.ok(await longHome.locator('html').evaluate(e=>e.scrollWidth<=innerWidth));assert.ok(await longHome.locator('p').evaluate(e=>{window.scrollTo(0,document.documentElement.scrollHeight);return e.getBoundingClientRect().bottom<=innerHeight-48&&e.getBoundingClientRect().bottom>0;}),'long home slide remains readable '+width);await page.getByRole('button',{name:'Cerrar novedad'}).click();await homeFeed.getByRole('button',{name:'Novedad anterior'}).click();
 if(width>=1024){for(const b of blocks)assert.ok(Math.abs(b.width/b.height-4/3)<.01,JSON.stringify(b));assert.equal(blocks[0].height,blocks[1].height);}
 await page.getByRole('button',{name:'Filtros',exact:true}).click();await page.locator('.shell-filter-popover').waitFor();
 const widths=await page.evaluate(()=>{const a=document.querySelector('.shell-toolbar').getBoundingClientRect(),b=document.querySelector('.shell-filter-popover').getBoundingClientRect();return {ax:a.x,bx:b.x,aw:a.width,bw:b.width};});assert.ok(Math.abs(widths.ax-widths.bx)<1&&Math.abs(widths.aw-widths.bw)<1,JSON.stringify({width,...widths}));
 await page.screenshot({path:path.join(dir,`filters-${width}.png`),fullPage:false});await page.keyboard.press('Escape');
}
await page.evaluate(()=>{window.originalHeader=document.querySelector('.shell-header-v2');});
await page.getByRole('button',{name:'Más',exact:true}).click();await page.getByRole('menuitem',{name:'Contactos',exact:true}).click();
await page.getByRole('button',{name:'Filtros',exact:true}).click();await page.getByRole('textbox',{name:'Texto en contactos'}).fill('Alfa');await page.keyboard.press('Escape');
await page.getByRole('link',{name:'Planificar',exact:true}).click();await page.getByRole('button',{name:'Filtros',exact:true}).click();assert.equal(await page.getByLabel('Foco',{exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Pendiente',exact:true}).isDisabled(),true);await page.getByRole('textbox',{name:'Texto en empresas headhunter'}).fill('Otra');await page.keyboard.press('Escape');
await page.getByRole('button',{name:'Más',exact:true}).click();await page.getByRole('menuitem',{name:'Contactos',exact:true}).click();await page.getByRole('button',{name:'Filtros',exact:true}).click();assert.equal(await page.getByRole('textbox',{name:'Texto en contactos'}).inputValue(),'Alfa');await page.keyboard.press('Escape');
await page.getByRole('combobox',{name:'Buscar contactos y abrir ficha'}).fill('Alfa');await page.getByRole('option').first().click();await page.getByRole('heading',{name:'Ficha sintética'}).waitFor();assert.ok(page.url().includes('contactId=a'));
await page.getByRole('button',{name:/Coach: 1 grupos pendientes/}).click();await page.getByRole('region',{name:'Coach IA'}).waitFor();assert.equal(await page.getByRole('checkbox',{name:/Seleccionar sugerencia/}).count(),1);await page.getByRole('button',{name:'Configurar automatizaciones',exact:true}).click();await page.getByRole('dialog',{name:'Configurar automatizaciones'}).waitFor();await page.screenshot({path:path.join(dir,'coach-config-320.png'),fullPage:false});await page.getByRole('button',{name:'Historial',exact:true}).click();await page.getByRole('dialog',{name:'Historial de sugerencias'}).waitFor();await page.getByRole('button',{name:'Cerrar historial'}).click();await page.getByRole('button',{name:'Cerrar Coach'}).click();
await page.screenshot({path:path.join(dir,'coach-closed-320.png'),fullPage:true});
await page.getByRole('link',{name:'Producir',exact:true}).click();assert.ok(page.url().includes('/registrar-avances'));await page.getByRole('button',{name:'Más',exact:true}).click();await page.getByRole('menuitem',{name:'Objetivos',exact:true}).click();assert.ok(page.url().includes('/objetivos'));
await page.getByRole('button',{name:'Cuenta',exact:true}).click();await page.getByRole('menuitem',{name:'Sistema',exact:true}).waitFor();await page.getByRole('menuitem',{name:'Configuración',exact:true}).click();
await page.getByRole('button',{name:'Sincronización',exact:true}).click();await page.getByRole('dialog',{name:'Estado de sincronización'}).waitFor();assert.equal(await page.evaluate(()=>window.syncCalls),0);
await page.evaluate(()=>window.navigate('/'));
assert.deepEqual(await page.evaluate(()=>({same:window.originalHeader===document.querySelector('.shell-header-v2'),mounts:window.syncMounts,unmounts:window.syncUnmounts,calls:window.syncCalls})),{same:true,mounts:1,unmounts:0,calls:0});
const pyramid=await page.locator('.tracking-pyramid').innerText();await page.getByLabel('Headhunter del gráfico').selectOption('only');assert.equal(await page.locator('.tracking-pyramid').innerText(),pyramid);
await page.evaluate(()=>window.setAdmin(false));await page.getByRole('button',{name:'Cuenta',exact:true}).click();assert.equal(await page.getByRole('menuitem',{name:'Sistema',exact:true}).count(),0);await page.keyboard.press('Escape');
for(const n of [0,1,2,-1]){await page.evaluate(n=>window.setCount(n),n);const feed=page.locator('#feed-fixture');if(n>0){await feed.locator('iframe').first().waitFor();assert.equal(await feed.getByRole('button',{name:'Novedad siguiente'}).count(),n>1?1:0);}else await feed.getByRole('status').waitFor();}
await page.evaluate(()=>window.setCount(null));if(!process.argv.includes('--shell-only'))await runEditorialSlideshow({page,context,dir,real:false});
// Each scenario owns its media state; the editorial suite ends in reduced motion.
await page.emulateMedia({reducedMotion:'no-preference'});

await page.evaluate(()=>{window.setCount(null);window.navigate('/planificar');});await page.setViewportSize({width:1440,height:900});
const filter=page.getByRole('button',{name:'Filtros',exact:true});await filter.click();await page.getByRole('textbox',{name:'Texto en empresas headhunter'}).fill('Otra');await page.getByRole('button',{name:'Cerrar filtros'}).click();await page.getByRole('button',{name:'Más',exact:true}).click();await page.getByRole('menuitem',{name:'Contactos',exact:true}).click();await filter.click();
const reset=page.getByRole('button',{name:'Restablecer filtros'}),close=page.getByRole('button',{name:'Cerrar filtros'});
assert.deepEqual(await reset.boundingBox().then(b=>[b.width,b.height]),await close.boundingBox().then(b=>[b.width,b.height]));
await page.getByLabel('Foco',{exact:true}).selectOption('all');await page.getByLabel('Headhunter',{exact:true}).selectOption('true');await page.getByRole('button',{name:'Contactado',exact:true}).click();await page.getByRole('button',{name:'Tecnología',exact:true}).click();
assert.equal(await filter.getAttribute('data-filters-active'),'true');assert.equal(await filter.evaluate(e=>getComputedStyle(e).animationName),'shell-filter-active-glow');assert.equal(await filter.evaluate(e=>getComputedStyle(e).animationDuration),'4s');
await page.screenshot({path:path.join(dir,'filters-active-1440.png')});await reset.click();assert.equal(await page.getByLabel('Foco',{exact:true}).inputValue(),'true');assert.equal(await page.getByLabel('Headhunter',{exact:true}).inputValue(),'all');assert.equal(await page.getByRole('button',{name:'Tecnología',exact:true}).getAttribute('aria-pressed'),'false');assert.equal(await reset.isDisabled(),true);assert.equal(await filter.getAttribute('data-filters-active'),null);assert.equal(await close.isVisible(),true);
await page.getByRole('textbox',{name:'Texto en contactos'}).fill('solo-contactos');await close.click();
await page.getByRole('link',{name:'Planificar',exact:true}).click();await filter.click();assert.equal(await page.getByRole('textbox',{name:'Texto en empresas headhunter'}).inputValue(),'Otra');await reset.click();assert.equal(await page.getByLabel('Foco',{exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('Foco',{exact:true}).inputValue(),'true');assert.equal(await filter.getAttribute('data-filters-active'),null);await close.click();
await page.getByRole('link',{name:'Inicio',exact:true}).click();assert.equal(await filter.getAttribute('data-filters-active'),null);
await page.evaluate(()=>window.navigate('/contactos'));assert.equal(await filter.getAttribute('data-filters-active'),'true');await filter.click();assert.equal(await page.getByRole('textbox',{name:'Texto en contactos'}).inputValue(),'solo-contactos');await reset.click();await close.click();
await page.getByRole('link',{name:'Producir',exact:true}).click();assert.equal(await filter.getAttribute('data-filters-active'),null);await filter.click();await page.getByLabel('Headhunter',{exact:true}).selectOption('false');await close.click();await page.evaluate(()=>window.navigate('/contactos'));assert.equal(await filter.getAttribute('data-filters-active'),null);await page.getByRole('link',{name:'Producir',exact:true}).click();assert.equal(await filter.getAttribute('data-filters-active'),'true');await filter.click();await reset.click();await close.click();
// No bogus zero during loading/error; static Moka preserves trigger and badge geometry.
await page.evaluate(()=>{window.savedTodos=window.todos;window.todos=[];window.workspace.refresh();});await page.getByRole('button',{name:'Coach: 0 grupos pendientes'}).waitFor();
assert.equal(await page.locator('.shell-coach-count').count(),0);assert.equal(await page.locator('.shell-coach-face .coach-moka-art').evaluate(e=>getComputedStyle(e).animationName),'none');assert.equal(await page.locator('.shell-coach-face .coach-moka-art').count(),1);
await page.screenshot({path:path.join(dir,'coach-zero-1440.png')});
await page.evaluate(()=>{window.holdTodos=true;window.workspace.refresh();});await page.getByRole('button',{name:'Coach: cargando'}).waitFor();assert.equal(await page.locator('.shell-coach-count').count(),0);assert.equal(await page.locator('.shell-coach-face[data-speaking]').count(),0);
await page.waitForFunction(()=>!!window.resolveTodos);await page.evaluate(()=>{window.failTodos=true;window.holdTodos=false;window.resolveTodos();});await page.getByRole('button',{name:'Coach: total no disponible'}).waitFor();assert.equal(await page.locator('.shell-coach-count').count(),0);
await page.evaluate(()=>{window.failTodos=false;window.todos=window.savedTodos;window.workspace.refresh();});await page.getByRole('button',{name:'Coach: 1 grupos pendientes'}).waitFor();assert.equal(await page.locator('.shell-coach-count').innerText(),'1');await inspectCoachMoka(page,1440);
await filter.click();await page.getByLabel('Headhunter',{exact:true}).selectOption('true');await close.click();await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await filter.evaluate(e=>getComputedStyle(e).animationName),'none');assert.notEqual(await filter.evaluate(e=>getComputedStyle(e).boxShadow),'none');assert.equal(await page.locator('.shell-coach-face .coach-moka-art').evaluate(e=>getComputedStyle(e).animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});await filter.click();await reset.click();await close.click();
// Compare against the unchanged Tutorial header in a separate synthetic page.
const legacy=await context.newPage();await legacy.goto('http://127.0.0.1:43582/onboarding?legacy=1');await legacy.locator('.topbar').waitFor();
const dimensions=async(p,old=false)=>p.evaluate(old=>{const h=document.querySelector(old?'.topbar':'.shell-header-v2');const img=h.querySelector('.shell-brand-lockup img'),word=h.querySelector('.brand-beta-wordmark');return {logo:img.getBoundingClientRect().width,wordmark:getComputedStyle(word).fontSize,control:h.querySelector('.global-activity-sync').getBoundingClientRect().height};},old);
const comparison={legacy:await dimensions(legacy,true),candidate:await dimensions(page)};assert.deepEqual(comparison.candidate,comparison.legacy);fs.writeFileSync(path.join(dir,'measurements.json'),JSON.stringify(comparison,null,2));await legacy.screenshot({path:path.join(dir,'header-legacy-1440.png')});await legacy.close();
const appearance=async l=>l.evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,border:s.borderColor,borderWidth:s.borderWidth,background:s.backgroundColor,transform:s.transform,shadow:s.boxShadow};});
async function halo(l){await page.mouse.move(1400,890);await l.evaluate(e=>e.blur());await page.waitForTimeout(180);const before=await appearance(l);await l.hover();await page.waitForTimeout(180);const after=await appearance(l);assert.deepEqual({...after,shadow:''},{...before,shadow:''});assert.match(after.shadow,/89, 112, 134/);return after.shadow;}
let expected;
for(const l of [page.getByRole('link',{name:'Inicio',exact:true}),page.getByRole('link',{name:'Producir',exact:true}),page.getByRole('link',{name:'Planificar',exact:true}),page.getByRole('button',{name:'Más',exact:true}),page.getByRole('button',{name:'Sincronización',exact:true}),page.getByRole('button',{name:/Coach: 1 grupos pendientes/}),page.getByRole('button',{name:'Cuenta',exact:true})]){const shadow=await halo(l);expected??=shadow;assert.equal(shadow,expected);}
for(const name of ['Más','Cuenta']){await page.getByRole('button',{name,exact:true}).click();const items=page.getByRole('menuitem');if(name==='Más'){for(const [i,icon] of ['target','users','book-open'].entries())assert.equal(await items.nth(i).locator('.lucide-'+icon).count(),1);}for(let i=0;i<await items.count();i++)assert.equal(await halo(items.nth(i)),expected);await page.keyboard.press('Escape');}
await page.keyboard.press('Tab');await filter.focus();assert.notEqual(await filter.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
console.log('PASS correction: header reference dimensions, exact icons, uniform neutral hover, zero/loading/error and static Coach Moka, reduced motion, anchored filter width, contextual reset/glow, 4:3 desktop.');
assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
console.log('PASS shell: persistent header/provider, five routes, menus/Escape, independent filter states, global search/profile, Coach context/total, admin gate, no automatic Sync; responsive 1440/768/390/375/320.');
console.log('PASS editorial: 0/1/N/error, manual controls and keyboard, isolated opaque iframe, no external requests. Evidence: '+dir);
}
}finally{if(browser)await browser.close();}
function requirePlaywright(){return req(process.env.OPPORTUNITY_PLAYWRIGHT_MODULE||'C:/Users/Sergio/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');}
