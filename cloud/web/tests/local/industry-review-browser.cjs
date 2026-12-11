// Runs the React component against in-memory fixtures; no app server or data provider.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const os = require('node:os'), cp = require('node:child_process'), http = require('node:http');
const root = path.resolve(__dirname, '../..');
const deps = path.resolve(process.env.COFFEECITO_TEST_NODE_MODULES || path.join(root, 'node_modules'));
const sounds = path.join(root, 'public/audio/asignar-industrias');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'coffeecito-industry-review-'));
const webpackModule = require(path.join(deps, 'next/dist/compiled/webpack/webpack')); webpackModule.init?.(); const {webpack} = webpackModule;
const captures = process.env.COFFEECITO_TEST_CAPTURES;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let web, edge, ws;
(async () => {
  const loader = path.join(scratch, 'loader.cjs');
  fs.writeFileSync(loader, 'const ts=require('+JSON.stringify(path.join(deps,'typescript'))+');module.exports=s=>ts.transpileModule(s,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;');
  // Exercise the real StructuralViews, launcher and overlay. Only navigation,
  // unrelated workspaces and the network store are substituted.
  const substitutes={
    'next/navigation':"import {useSyncExternalStore} from 'react'; const get=()=>location.href; function subscribe(fn){addEventListener('fixture-route',fn);addEventListener('popstate',fn);return ()=>{removeEventListener('fixture-route',fn);removeEventListener('popstate',fn);};} for(const key of ['pushState','replaceState']){const old=history[key].bind(history);history[key]=(...args)=>{old(...args);dispatchEvent(new Event('fixture-route'));};} const useURL=()=>new URL(useSyncExternalStore(subscribe,get,get)); export const useSearchParams=()=>useURL().searchParams; export const usePathname=()=>useURL().pathname; export const useRouter=()=>({push:(path)=>history.pushState(null,'',path)});",
    'next/dynamic':"import React,{lazy,Suspense} from 'react'; export default function dynamic(load,options){const C=lazy(async()=>{if(new URLSearchParams(location.search).has('header-transition'))await new Promise(r=>setTimeout(r,500));return {default:await load()};});const Loading=options?.loading;return props=><Suspense fallback={Loading?<Loading/>:null}><C {...props}/></Suspense>;}",
    './ReadOnlyContacts':"export const ReadOnlyContacts=()=> <h1>Contactos reales: fixture</h1>;",
    './ReadOnlyDashboard':"import {Panel} from " + JSON.stringify(path.join(root,'components/ui/Panel.tsx')) + "; import {industryReviewHomeHref,openIndustryReviewFromHome} from " + JSON.stringify(path.join(root,"lib/industryReviewNavigation.ts")) + "; export const ReadOnlyDashboard=({view,planningAction})=> view==='home'?<a className='gam-priority-pill' href={industryReviewHomeHref} onClick={openIndustryReviewFromHome}>8 por priorizar</a>:view==='planning'?<Panel title='Progreso de tus prioridades - ¿dónde debo enfocarme?' headerAction={planningAction}><p>Planificar real: fixture</p></Panel>:<h1>Panel ficticio</h1>;",
    './OpportunityWorkspace':"export const OpportunityWorkspace=()=>null;",
    './RecentContactsCarousel':"export const RecentContactsCarousel=()=>null;",
    '../lib/boardMoves':"export const boardMoves=window.fixtureBoardMoves;",
    '../lib/industryReviewLive':"export const createLiveIndustryReviewStore=()=>window.createIndustryFixtureStore();",
  };
  for(const [key,source] of Object.entries(substitutes)){
    const file=path.join(scratch,'sub-'+key.replace(/[^a-zA-Z]/g,'')+'.tsx');
    fs.writeFileSync(file,source);
    substitutes[key]=file;
  }
  await new Promise((resolve,reject)=>{
    const c=webpack({mode:'development',devtool:false,context:root,entry:path.join(__dirname,'industry-review-fixture.tsx'),
      output:{path:scratch,filename:'bundle.js',chunkFilename:'industry-chunk-[id].js',publicPath:'/'},resolve:{alias:Object.fromEntries(Object.entries(substitutes).map(([key,file])=>[key+'$',file])),extensions:['.ts','.tsx','.js'],modules:[deps]},
      module:{rules:[{test:/\.tsx?$/,use:loader}]},plugins:[new webpack.NormalModuleReplacementPlugin(/.*/,resource=>{if(substitutes[resource.request])resource.request=substitutes[resource.request];}),new webpack.NormalModuleReplacementPlugin(/supabaseClient|cloudData|cycleObjectiveActions/,()=>{throw Error('A real data provider cannot enter this fixture');})]});
    c.run((err,stats)=>c.close(()=>err||stats.hasErrors()?reject(err||Error(stats.toString({all:false,errors:true}))):resolve()));
  });
  const styles=[path.join(root,'styles/tokens.css'),path.join(deps,'swiper/swiper.css'),path.join(deps,'swiper/modules/effect-cards.css'),path.join(root,'styles/industry-review.css')].map(f=>fs.readFileSync(f,'utf8')).join('\n');
  const html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><style>body{margin:0;font-family:Inter,system-ui,sans-serif}main{max-width:460px;margin:40px auto;padding:12px}main button{font:inherit}.panel-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.panel-title{margin:0;font-size:16px}.button.industry-review-panel-button{display:inline-flex;align-items:center;gap:6px}.button.industry-review-panel-button svg{height:16px}</style><div id="root"></div><script src="/bundle.js"></script></html>';
  web=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://127.0.0.1');
    if(u.pathname==='/bundle.js'||/^[/]industry-chunk-[A-Za-z0-9_-]+[.]js$/.test(u.pathname)) {const script=path.join(scratch,path.basename(u.pathname));if(!fs.existsSync(script)){res.statusCode=404;return res.end();}res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(script));}
    if(u.pathname==='/styles.css'){res.setHeader('Content-Type','text/css; charset=utf-8');return res.end(styles);}
    if(['/Si-taza.wav','/No-tuc.wav','/audio/asignar-industrias/Si-taza.wav','/audio/asignar-industrias/No-tuc.wav'].includes(u.pathname)){
      const f=sounds&&path.join(sounds,path.basename(u.pathname)); if(!f||!fs.existsSync(f)){res.statusCode=404;return res.end();}
      res.setHeader('Content-Type','audio/wav');return res.end(fs.readFileSync(f));
    }
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);
  });
  await listen(web);
  const url='http://127.0.0.1:'+web.address().port;
  if(process.argv.includes('--serve')){console.log('Prueba ficticia: '+url+'/contactos');return;}
  const probe=http.createServer();await listen(probe);const port=probe.address().port;await new Promise(r=>probe.close(r));
  edge=cp.spawn(process.env.COFFEECITO_TEST_EDGE||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',[
    '--headless=new','--remote-debugging-port='+port,'--remote-debugging-address=127.0.0.1','--user-data-dir='+path.join(scratch,'profile'),
    '--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','about:blank'
  ],{windowsHide:true,stdio:'ignore'});
  let tabs;
  for(let i=0;i<60;i++){try{tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();if(tabs.length)break;}catch{}await pause(80);}
  assert(tabs?.length,'Edge debug endpoint unavailable');ws=new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
  let id=0;const pending=new Map(), errors=[], foreign=[];
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const f=pending.get(m.id);if(f){pending.delete(m.id);m.error?f.no(Error(JSON.stringify(m.error))):f.ok(m.result);}}
    else if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    else if(m.method==='Network.requestWillBeSent'&&/^https?:/i.test(m.params.request.url)&&!m.params.request.url.startsWith(url+'/')) foreign.push(m.params.request.url);});
  const c=(method,params={})=>new Promise((ok,no)=>{pending.set(++id,{ok,no});ws.send(JSON.stringify({id,method,params}));});
  const x=async expression=>{const r=await c('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async predicate=>{for(let i=0;i<100;i++){if(await x(predicate))return;await pause(35);}throw Error('Timed out: '+predicate+' '+await x('document.body.innerText')+' '+errors.join(' | '));};
  const capture=async name=>{if(captures){const a=await c('Page.captureScreenshot',{format:'png',fromSurface:true});fs.writeFileSync(path.join(captures,name),Buffer.from(a.data,'base64'));}};
  const click=async label=>x('Array.from(document.querySelectorAll("button")).find(b=>!b.disabled&&(b.getAttribute("aria-label")=== '+JSON.stringify(label)+'||b.innerText.trim()==='+JSON.stringify(label)+')).click()');
  const tracker='[...document.querySelectorAll(".industry-review-tracker button")]';
  const has=label=>{
    const industry=/^Industria (\d+) de (\d+)$/.exec(label);
    if(industry) return tracker+'.length==='+industry[2]+' && '+tracker+'['+(Number(industry[1])-1)+']?.getAttribute("aria-current")==="step"';
    const contact=/^Contacto (\d+) de (\d+)$/.exec(label);
    if(contact) return 'document.querySelector(".industry-review-progress progress")?.value==='+contact[1]+' && document.querySelector(".industry-review-progress progress")?.max==='+contact[2];
    return 'document.body?.innerText.includes('+JSON.stringify(label)+')';
  };
  const writes=()=>x('window.reviewProof.writes');
  const touch=(type,px,py)=>c('Input.dispatchTouchEvent',{type,touchPoints:px===undefined?[]:[{x:px,y:py,id:1}]});
  async function swipe(delta,cancel=false,quick=false){
    const [px,py]=await x('(()=>{const r=document.querySelector(".swiper-slide-active").getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()');
    const steps=quick?3:8;
    await touch('touchStart',px,py);for(let i=1;i<=steps;i++){await touch('touchMove',Math.round(px+delta*i/steps),py+2);if(!quick)await pause(15);}
    await touch(cancel?'touchCancel':'touchEnd');
  }
  await c('Page.enable');await c('Network.enable');await c('Runtime.enable');
  await c('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});

  await c('Page.addScriptToEvaluateOnNewDocument',{source:'window.audioProof={started:0,blocked:false,durations:[]};const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){window.audioProof.started++;window.audioProof.durations.push(this.buffer?.duration ?? 0);return start.apply(this,args);};const realResume=AudioContext.prototype.resume;AudioContext.prototype.resume=function(){return window.audioProof.blocked?Promise.reject(new DOMException("Fixture blocked","NotAllowedError")):realResume.call(this);};'});
  const trusted=async label=>{
    const [px,py]=await x('(()=>{const b=[...document.querySelectorAll("button")].find(b=>!b.disabled&&(b.getAttribute("aria-label")=== '+JSON.stringify(label)+'||b.innerText.trim()==='+JSON.stringify(label)+'));const r=b.getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()');
    await touch('touchStart',px,py);await touch('touchEnd');
  };
  const headerRect='(()=>{const r=document.querySelector(".industry-review-header h1").getBoundingClientRect();return [r.x,r.y]})()';
  for(const [width,height] of [[320,844],[390,844],[390,568],[1440,844]]){
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
    await c('Page.navigate',{url:url+'/planificar?asignarIndustrias=1&header-transition'});
    await wait('document.querySelector(".industry-review[aria-busy=true] h1")!==null');
    const loadingTitle=await x(headerRect);
    await wait(has('Industria 1 de 2'));
    assert.deepEqual(await x(headerRect),loadingTitle,'Title moved between loading and ready at '+width+'×'+height+'px');
  }
  await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  console.log('PASS título fijo al cargar, móvil y escritorio.');
  await c("Page.navigate",{url:url+"/?from=home-fixture"});
  await wait(has("8 por priorizar"));
  await x('window.flashPaths=[]; const observer = new MutationObserver(()=>window.flashPaths.push(location.pathname)); observer.observe(document.getElementById("root"),{subtree:true,childList:true}); const link = document.querySelector(".gam-priority-pill"); link.focus(); link.click();');
  await wait(has("Industria 1 de 2"));
  assert.equal(await x("location.pathname+location.search"),"/?from=home-fixture&asignarIndustrias=1");
  assert.equal(await x("window.flashPaths.length>0 && window.flashPaths.every(p=>p==='/')"),true);
  await x("history.back()");
  await wait('document.querySelector(".industry-review")===null');
  assert.equal(await x("location.pathname+location.search"),"/?from=home-fixture");
  await wait('document.activeElement.matches(".gam-priority-pill")');
  await x('document.querySelector(".gam-priority-pill").click()');
  await wait(has("Industria 1 de 2"));
  await x('document.querySelector(".industry-review-exit").click()');
  await wait('document.querySelector(".industry-review")===null');
  assert.equal(await x("location.pathname+location.search"),"/?from=home-fixture");
  console.log("PASS Inicio: juego sin pasar por Planificar; atras, Salir y foco devuelven a Inicio.");
  const soundOn=()=>x('document.querySelector("[aria-label=Sonido]").getAttribute("aria-pressed")');
  await c('Page.navigate',{url:url+'/contactos?audio-check'});await wait(has('Prueba local'));
  await trusted('Asignar industrias');await wait(has('Industria 1 de 2'));
  assert.equal(await x('document.querySelector(".industry-review-header").innerText.replace(/^[×\s]+/,"").trim()'),'Asignar industrias');
  assert.equal(await soundOn(),'true');
  assert.equal(await x('document.activeElement.id'),'industry-review-title');
  assert.equal(await x('getComputedStyle(document.activeElement).outlineStyle'),'none');
  assert.equal(await x('window.audioProof.started'),0,'Audio only on confirmed answers');
  assert.equal(await x('document.querySelector(".industry-review-counts").innerText.trim()==="1 de 3"'),true);
  assert.equal(await x('getComputedStyle(document.querySelector(".industry-review-yes")).color'),'rgb(36, 92, 55)');
  assert.equal(await x('getComputedStyle(document.querySelector(".industry-review-no")).color'),'rgb(137, 47, 60)');
  assert(await x('parseFloat(getComputedStyle(document.querySelector(".industry-review-person small")).fontSize)>=13'));
  await capture('01 - sonido On y botones.png');
  await trusted('No');await wait('window.audioProof.started===1');await wait(has('Industria 2 de 2'));
  await trusted('Sonido');assert.equal(await soundOn(),'false');
  await c('Page.reload',{ignoreCache:true});await wait(has('Industria 1 de 2'));
  assert.equal(await soundOn(),'false','Off persists after reload');
  await capture('02 - sonido Off persistente.png');
  await trusted('No');await wait(has('Industria 2 de 2'));
  assert.equal(await x('window.audioProof.started'),0,'Off produces no clip');
  await trusted('Sonido');assert.equal(await soundOn(),'true');
  await c('Page.navigate',{url:url+'/planificar?asignarIndustrias=1&audio-direct'});await wait(has('Industria 1 de 2'));
  assert.equal(await x('document.querySelector(".industry-review-header").innerText.replace(/^[×\s]+/,"").trim()'),'Asignar industrias');
  assert.equal(await soundOn(),'true','On persists to a direct link');
  await trusted('No');await wait('window.audioProof.started===1');
  await c('Page.navigate',{url:url+'/planificar?asignarIndustrias=1&audio-blocked'});await wait(has('Industria 1 de 2'));
  await x('window.audioProof.blocked=true');
  await trusted('No');await wait(has('Industria 2 de 2'));
  console.log('PASS audio: default On, trusted launcher and direct link, persistent Off/On, no clip while Off, blocked audio never blocks an answer.');

  // Regression isolated from the two-card suite: one gesture = one answer.
  await c('Page.navigate',{url:url+'/contactos?four-cards'});
  await wait(has('Prueba local'));await click('Asignar industrias');
  const outcome=()=>x('({person:document.querySelector(".industry-review-person strong")?.textContent,card:[...document.querySelectorAll(".industry-review-tracker button")].findIndex(b=>b.getAttribute("aria-current")==="step")+1,answers:window.reviewProof.answers,writes:window.reviewProof.writes})');
  const onCard=async (number,answers,writes,person='Ana de Prueba')=>{
    await wait('window.reviewProof.answers==='+answers+' && document.querySelector(".industry-review-actions button:not(:disabled)")!==null');
    assert.deepEqual(await outcome(),{person,card:number,answers,writes},'four-card session progression');
  };
  await wait(has('Industria 1 de 4'));await onCard(1,0,0);
  await swipe(150,false,true);await onCard(2,1,1);
  await capture('01 - primer Sí, industria 2.png');
  await click('Salir');await wait(has('Te faltan 3 industrias de este contacto.'));
  assert.equal(await x('document.activeElement.textContent'),'Seguir revisando');
  assert.equal(await x('getComputedStyle(document.querySelector(".industry-review-exit-dialog")).borderRadius'),'20px');
  await capture('02 - aviso al salir.png');
  await click('Seguir revisando');await onCard(2,1,1);
  await click('No');await onCard(3,2,1);
  assert.deepEqual(await x(tracker+'.slice(0,3).map(dot=>{const style=getComputedStyle(dot);return [style.backgroundColor,style.borderWidth,dot.offsetWidth]})'),[
    ['rgb(154, 176, 154)','0px',12],['rgb(199, 155, 157)','0px',12],['rgba(0, 0, 0, 0)','1px',12],
  ],'Tracker distinguishes the current card without darkening the answers');
  await x('window.reviewProof.failNext=true');
  await click('Sí');await wait(has('No se pudo confirmar'));await onCard(3,2,1);
  await swipe(150,false,true);await onCard(4,3,2);
  await capture('03 - mismo contacto, industria 4.png');
  await click('No');await onCard(1,4,2,'Beto de Prueba');
  await wait(has('Contacto revisado'));
  await capture('Paso 2 - cierre B.png');
  await click('Contacto anterior');await onCard(1,4,2);
  assert.equal(await x('document.querySelector(".swiper-slide-active .industry-review-stamp").innerText'),'✓ SÍ');
  for(let j=1;j<=4;j++){await click(j===1||j===3?'Sí':'No');await onCard(j===4?1:j+1,4+j,2,j===4?'Beto de Prueba':'Ana de Prueba');}
  await click('Salir');await wait('document.querySelector(".industry-review")===null');
  await click('Asignar industrias');await onCard(1,8,2,'Beto de Prueba');
  await capture('Asignar industrias - cuatro tarjetas paso 1.png');
  for(const [width,height] of [[900,760],[390,844],[320,568]]) {
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
    await c('Page.navigate',{url:url+'/planificar?four-cards'});
    await wait('!!document.querySelector(".panel-header .industry-review-panel-button")');
    assert.equal(await x("document.querySelectorAll('.industry-review-panel-button').length"),1);
    assert.equal(await x("document.querySelectorAll('.industry-review-panel-button .industry-priority-icon path').length"),3);
    assert.equal(await x("!document.querySelector('.industry-review-launch')"),true);
    assert.equal(await x("(()=>{const b=document.querySelector('.industry-review-panel-button').getBoundingClientRect(), h=document.querySelector('.panel-header').getBoundingClientRect(), t=document.querySelector('.panel-title').getBoundingClientRect();return b.left>=t.right-1 && b.right<=h.right+1})()"),true);
  }
  await c('Page.navigate',{url:url+'/planificar?four-cards'});
  await wait(has('Prueba local'));await click('Asignar industrias');await wait(has('Industria 1 de 4'));
  await click('Sí');await onCard(2,1,1);
  await click('Salir');await wait(has('Te faltan 3 industrias de este contacto.'));
  await click('Salir igual');await wait('document.querySelector(".industry-review")===null');
  await click('Asignar industrias');await onCard(1,1,1,'Beto de Prueba');
  console.log('PASS four cards: quick swipe, buttons, failed save, revisit, exit guard, existing Yes exclusion.');

  await c('Page.navigate',{url:url+'/contactos?asignarIndustrias=1'});
  await wait('!!document.querySelector(".industry-review") && window.reviewProof.reads>0');
  await c('Page.navigate',{url:url+'/contactos?contactId=ficticio&asignarIndustrias=1'});
  await wait(has('Contactos reales: fixture'));
  assert.equal(await x('!!document.querySelector(".industry-review-launch") || !!document.querySelector(".industry-review")'),false);
  await c('Page.navigate',{url:url+'/planificar?asignarIndustrias=1&source=fixture'});
  await wait(has('Ana de Prueba'));
  await click('Salir');await wait('document.querySelector(".industry-review")===null');
  assert.equal(await x('location.pathname+location.search'),'/planificar?source=fixture');
  await c('Page.navigate',{url:url+'/contactos?stress'});await wait(has('Prueba local'));
  await click('Asignar industrias');await wait(has('Contacto 1 de 20'));assert.equal(await writes(),0);await capture('Asignar industrias - React.png');
  await swipe(110,true);await pause(350);assert.equal(await writes(),0,'A cancelled drag is not an answer');
  await swipe(-150);await wait(has('Industria 2 de 2'));assert.equal(await writes(),0,'No is local only');
  await click('Siguiente contacto');await wait(has('Beto de Prueba'));
  await click('Contacto anterior');await wait(has('✓ SÍ')+' || '+has('Volviste a un contacto anterior'));
  assert.equal(await x('document.querySelector(".industry-review-stamp").innerText'),'✕ NO');
  await click('Deshacer');await wait(has('Industria 1 de 2'));
  assert.equal(await writes(),0);
  await click('No');await wait(has('Industria 2 de 2'));
  assert.equal(await x('window.scrollY'),0);
  assert(await x('document.documentElement.scrollWidth === innerWidth && document.querySelector(".swiper-slide-active").getBoundingClientRect().right <= innerWidth'));
  await click('Salir');await wait('document.querySelector(".industry-review")===null');assert.equal(await x('location.pathname+location.search'),'/contactos?stress');assert.equal(await x('document.activeElement.innerText.trim()'),'Asignar industrias');
  await click('Planificar');await click('Asignar industrias');await wait(has('Ana de Prueba'));await wait(has('Industria 1 de 2'));
  assert.equal(await soundOn(),'true');
  await swipe(150);await wait(has('Industria 2 de 2'));assert.equal(await writes(),1);
  await click('No');await wait(has('Beto de Prueba'));
  assert.equal(await x('window.reviewProof.rows()[0].answers.bank'),'yes');
  assert.equal(await x('window.reviewProof.rows()[0].industries_reviewed_at'),null);
  await click('Contacto anterior');await wait(has('✓ SÍ'));
  await click('Deshacer');await wait(has('Industria 2 de 2'));
  await click('Deshacer');await wait(has('Industria 1 de 2'));assert.equal(await x('window.reviewProof.rows()[0].answers.bank'),null);
  // A failed Yes is not an assignment; a confirmed retry advances immediately.
  await x('window.reviewProof.failNext=true;window.reviewProof.delay=140');
  await click('Sí');await wait(has('No se pudo confirmar'));assert.equal(await writes(),1);
  await click('Sí');await wait(has('Industria 2 de 2'));assert.equal(await writes(),2);
  await click('No');await wait(has('Beto de Prueba'));
  await click('No');await wait(has('Industria 2 de 2'));
  await click('No');await wait(has('¿Quitemos este contacto del foco?'));assert.equal(await writes(),2);
  await capture('Asignar industrias - Foco.png');
  await click('Quitar del foco');await wait(has('Carla de Prueba'));
  assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").networking_focus'),false);
  await click('Deshacer');await wait(has('¿Quitemos este contacto del foco?'));
  assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").networking_focus'),true);
  const beforeKeep=await writes();
  await click('Mantener');await wait(has('Carla de Prueba'));
  assert.equal(await writes(),beforeKeep);
  assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").industries_reviewed_at'),null);
  assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").networking_focus'),true);
  const reads=await x('window.reviewProof.reads');const started=await writes();
  for(let i=0;i<10;i++){await click('Sí');await x('document.querySelector("[aria-label=Sí]")?.click()');await wait('window.reviewProof.writes==='+String(started+i+1));await wait('!document.querySelector("[aria-label=Sí]")?.disabled');await click('No');await wait(has('Industria 1 de 2'));}
  assert.equal(await writes(),started+10);assert.equal(await x('window.reviewProof.reads'),reads,'No full re-read per answer');
  await x('history.back()');await wait('document.querySelector(".industry-review")===null');assert.equal(await x('location.pathname'),'/planificar');
  await c('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true});await click('Asignar industrias');await wait(has('Asignar industrias'));
  await wait('document.querySelector(".industry-review-deck") !== null');
  assert(await x('document.querySelector(".industry-review-actions").getBoundingClientRect().bottom<=innerHeight'));
  const at = (route)=>c('Page.navigate',{url:url+route});
  const geometry = () => x(`JSON.stringify([".industry-review-contact",".industry-review-deck",".industry-review-actions"].map(sel=>{
    const r=document.querySelector(sel).getBoundingClientRect(); return [r.y,r.height];
  }))`);
  for(const [width,height] of [[320,568],[390,844]]){
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await at('/contactos?stress&four-cards&layout&asignarIndustrias=1');
    await wait(has('Industria 1 de 4'));await wait(has('Contacto 1 de 20'));
    const stable=await geometry();
    await capture('Paso 2 - '+width+' reposo.png');
    const [px,py]=await x('(()=>{const r=document.querySelector(".industry-review-deck").getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()');
    const opacity=(side)=>'Number(getComputedStyle(document.querySelector(".industry-review-edge[data-side='+side+']")).opacity)';
    const edgeWidth=(side)=>x('document.querySelector(".industry-review-edge[data-side='+side+']").getBoundingClientRect().width');
    for(const [side,dir] of [['right',1],['left',-1]]){
      const threshold=Math.min(width*.35,140);
      const fixed=await edgeWidth(side);
      assert(Math.abs(fixed-((width/2-threshold)*1.2))<1,'The physical inner edge is the threshold');
      await touch('touchStart',px,py);
      await touch('touchMove',px+dir*22,py);
      await touch('touchMove',px+dir*Math.round((width/2-fixed)/2),py);
      await wait(opacity(side)+' > .15');await pause(160);
      assert(Math.abs(await x(opacity(side))-.2)<.03);
      if(width===390)await capture('Paso 2 - '+side+' medio.png');
      await touch('touchEnd');await wait(opacity(side)+'===0');
      assert.equal(await x('window.reviewProof.answers'),0,'Subthreshold swipe is discarded');
      await touch('touchStart',px,py);
      await touch('touchMove',px+dir*25,py);
      await touch('touchMove',px+dir*Math.ceil(width/2-fixed+6),py);
      await wait(opacity(side)+' >= .39');
      assert.equal(await edgeWidth(side),fixed);
      assert.equal(await x('document.querySelector(".swiper-slide[aria-hidden=false] .industry-review-stamp")?.innerText'),side==='right'?'✓ SÍ':'✕ NO');
      assert(await x('(()=>{const r=document.querySelector(".swiper-slide[aria-hidden=false] .industry-review-stamp").getBoundingClientRect();const d=document.querySelector(".industry-review-deck").getBoundingClientRect();return r.left>12 && r.right<innerWidth-12 && r.top>=d.top;})()'),'The stamp is fully visible at the edge');
      if(width===390)await capture('Paso 2 - '+side+' cruce.png');
      await touch('touchCancel');await wait(opacity(side)+'===0');
    }
    await click('No');await wait(has('Industria 2 de 4'));assert.equal(await geometry(),stable);
    await click('Siguiente contacto');await wait(has('Beto de Prueba'));assert.equal(await geometry(),stable);
    await click('Contacto anterior');await wait(has('Volviste a un contacto anterior'));assert.equal(await geometry(),stable);
    assert(await x('document.querySelector(".industry-review").scrollHeight===innerHeight'));
    assert(await x('document.querySelector(".industry-review-actions").getBoundingClientRect().bottom<=innerHeight'));
  }
  // Use the visible edge and the actual card center, not a copied app threshold.
  for (const [width,height] of [[320,568],[390,844]]) {
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    for (const [side,dir] of [['right',1],['left',-1]]) {
      await at('/planificar?four-cards&asignarIndustrias=1');await wait(has('Industria 1 de 4'));
      for (const [inside,pixels] of [[false,-4],[true,4]]) {
        await wait('Math.abs(new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".swiper-slide-active article")).transform).e)<0.05');
        const {cx,cy,edge}=await x(`(()=>{const r=document.querySelector(".swiper-slide-active article").getBoundingClientRect();
          const e=document.querySelector(".industry-review-edge[data-side=${side}]").getBoundingClientRect();
          return {cx:r.x+r.width/2,cy:Math.round(r.y+r.height/2),edge:${dir}>0?e.left:e.right};})()`);
        const originX=Math.round(cx), target=Math.round(originX+edge-cx+dir*pixels);
        await touch('touchStart',originX,cy);
        for(let i=1;i<=6;i++){await touch('touchMove',Math.round(originX+(target-originX)*i/6),cy);await pause(19);}
        await wait("document.querySelector('.industry-review-deck').style.getPropertyValue('--card-offset')==="+JSON.stringify((target-originX)+"px"));
        const measure=await x(`(()=>{const a=document.querySelector(".swiper-slide-active article").getBoundingClientRect();
          const e=document.querySelector(".industry-review-edge[data-side=${side}]");
          return [a.x+a.width/2,Number(getComputedStyle(e).opacity)];})()`);
        assert(Math.abs((measure[0]-edge)*dir-pixels)<1.5,JSON.stringify({width,side,inside,pixels,cx,cy,edge,originX,target,measure}));
        assert(inside?measure[1]===.4:measure[1]<.4);
        await capture('Gesto '+width+' '+side+' '+(inside?'dentro':'fuera')+'.png');
        await pause(130); // slow release isolates distance from the flick rule
        await touch('touchEnd');
        await wait(inside?has('Industria 2 de 4'):has('Industria 1 de 4'));
        assert.equal(await x('window.reviewProof.answers'),Number(inside));
        assert.equal(await x('[...document.querySelectorAll(".industry-review-edge")].every(e=>+getComputedStyle(e).opacity===0)'),true);
      }
    }
  }
  await at('/planificar?stress&four-cards&asignarIndustrias=1');await wait(has('Industria 1 de 4'));
  await x(`(()=>{window.cardFrames=[];let selected=document.querySelector(".swiper-slide-active article");
    new MutationObserver(()=>{const card=document.querySelector(".swiper-slide-active article");
      if(card&&card!==selected){selected=card;window.cardFrames.push({title:card.querySelector("h2")?.textContent.trim(),
      rotation:new DOMMatrixReadOnly(getComputedStyle(card).transform).b,shift:new DOMMatrixReadOnly(getComputedStyle(card).transform).e,
      opacity:[...document.querySelectorAll(".industry-review-edge")].map(e=>+getComputedStyle(e).opacity),
      dragging:!!document.querySelector(".industry-review-deck[data-dragging]")});}
    }).observe(document.querySelector(".industry-review"),{subtree:true,childList:true,attributes:true});})()`);
  const proof=()=>x('window.cardFrames');
  await swipe(78,false,true);await wait('window.reviewProof.answers===1'); // fast, below edge but above flick floor
  await wait(has('Industria 2 de 4'));
  for(let i=1;i<10;i++){
    if(i%4===0)await swipe(150,false,true);
    else if(i%4===2)await swipe(-150,false,true);
    else if(i%4===3)await click('Sí');
    else await click('No');
    await wait('window.reviewProof.answers==='+ (i+1));
    await wait(has('Industria '+((i+1)%4+1)+' de 4'));
  }
  let frames=await proof();
  assert.equal(frames.length,10);
  for (const frame of frames) {
    assert(frame.title);assert.equal(frame.shift,0);assert.equal(frame.rotation,0);
    assert.deepEqual(frame.opacity,[0,0]);assert.equal(frame.dragging,false);
  }
  await capture('Gesto 10 cartas - siguiente neutra.png');
  await click('Deshacer');await wait('window.cardFrames.length===11');
  assert.deepEqual((await proof()).at(-1).opacity,[0,0]);
  assert.equal((await proof()).at(-1).shift,0);
  await swipe(-23,false,true);
  assert.equal(await x('window.reviewProof.answers'),10,'A short flick is never a decision');
  console.log('PASS actual ±4px, 20% wider, flick and ten first frames from Planificar in touch emulation.');
  await c('Emulation.setTouchEmulationEnabled',{enabled:false});
  await c('Emulation.setDeviceMetricsOverride',{width:900,height:760,deviceScaleFactor:1,mobile:false});
  await at('/contactos?stress&four-cards&asignarIndustrias=1');await wait(has('Industria 1 de 4'));
  const key=(key,opts={})=>c('Input.dispatchKeyEvent',{type:'keyDown',key,...opts});
  await key('ArrowRight',{autoRepeat:true});assert.equal(await x('window.reviewProof.answers'),0);
  await key('ArrowRight');await wait(has('Industria 2 de 4'));
  await key('Escape');await wait(has('Te faltan 3 industrias'));
  await click('Seguir revisando');
  await key('z',{modifiers:2});await wait(has('Industria 1 de 4'));
  await key('ArrowLeft');await wait(has('Industria 2 de 4'));
  await key('ArrowRight',{modifiers:8});await wait(has('Contacto 2 de 20'));
  await key('ArrowLeft',{modifiers:8});await wait(has('Contacto 1 de 20'));
  for(let i=2;i<=20;i++){await key('ArrowRight',{modifiers:8});await wait(has('Contacto '+i+' de 20'));}
  await key('ArrowRight',{modifiers:8});
  await wait(has('Ronda lista'));
  assert.deepEqual(await x('[...document.querySelectorAll(".industry-review-state dd")].map(el=>+el.textContent)'),[0,0,20]);
  assert.equal(await x(has('Retomando saltados')),false);
  assert.equal(await x('document.querySelector(".industry-review-global-pending strong").textContent'),'600');
  const readsBeforeNext = await x('window.reviewProof.reads');
  await click('Otra ronda');await wait(has('Contacto 1 de 20'));await wait(has('Persona ficticia 018'));
  assert.equal(await x('window.reviewProof.reads'),readsBeforeNext,'Starting the next round does not reread');
  await key('Escape');await wait('document.querySelector(".industry-review")===null');

  // Mixed outcome: bare skip, No-only skip and Mantener all remain pending.
  await at('/contactos?stress&four-cards&asignarIndustrias=1');await wait(has('Contacto 1 de 20'));
  await click('Sonido');
  await click('No');await wait(has('Industria 2 de 4'));
  await click('Siguiente contacto');await wait(has('Contacto 2 de 20'));
  for(let i=2;i<=20;i++){
    if(i===4){await click('Siguiente contacto');await wait(has('Contacto 5 de 20'));continue;}
    await click(i===2||i===5?'No':'Sí');await wait(has('Industria 2 de 4'));
    if(i===3){await click('Siguiente contacto');await wait(has('Contacto 4 de 20'));continue;}
    await click('No');await wait(has('Industria 3 de 4'));
    await click('No');await wait(has('Industria 4 de 4'));
    await click('No');
    if(i===2){await wait(has('¿Quitemos este contacto del foco?'));await click('Quitar del foco');}
    if(i===5){await wait(has('¿Quitemos este contacto del foco?'));const count=await writes();await click('Mantener');assert.equal(await writes(),count);}
    await wait(i===20?has('Ronda lista'):has('Contacto '+(i+1)+' de 20'));
  }
  await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.equal(await x('document.querySelector(".industry-review-global-pending strong").textContent'),'583');
  assert.deepEqual(await x('[...document.querySelectorAll(".industry-review-state dd")].map(el=>+el.textContent)'),[16,1,3]);
  assert.equal(await x(has('Otra ronda')),true);
  await wait('!document.querySelector(".industry-review-completion-card")');
  await capture('Ajuste 4 - otra ronda.png');
  await click('Otra ronda');await wait(has('Contacto 1 de 20'));await wait(has('Persona ficticia 018'));
  // With one unseen contact left, the next round starts there, then fills from skips.
  await at('/planificar?stress&tight-round&four-cards&asignarIndustrias=1');await wait(has('Contacto 1 de 20'));
  for(let i=1;i<=4;i++){await wait(has('Industria '+i+' de 4'));await click('No');}
  await wait(has('¿Quitemos este contacto del foco?'));await click('Mantener');await wait(has('Contacto 2 de 20'));
  for(let i=3;i<=20;i++){await click('Siguiente contacto');await wait(has('Contacto '+i+' de 20'));}
  await click('Siguiente contacto');await wait(has('Ronda lista'));
  await click('Otra ronda');await wait(has('Contacto 1 de 20'));await wait(has('Persona ficticia 018'));
  await click('Siguiente contacto');await wait(has('Contacto 2 de 20'));await wait(has('Ana de Prueba'));await wait(has('Industria 1 de 4'));await wait(has('Volviste a un contacto anterior'));
  await capture('Ronda de 20 - saltado solo para completar.png');
  await click('Salir');await wait('document.querySelector(".industry-review")===null');
  await click('Asignar industrias');await wait(has('Contacto 1 de 20'));await wait(has('Ana de Prueba'));await wait(has('Industria 1 de 4'));
  await c('Emulation.setDeviceMetricsOverride',{width:900,height:760,deviceScaleFactor:1,mobile:false});
  await at('/contactos?four-cards&asignarIndustrias=1');await wait(has('Industria 1 de 4'));
  await x('window.reviewProof.delay=200');await key('ArrowRight');await key('Escape');
  await wait(has('Te faltan 3 industrias'));
  await click('Seguir revisando');await wait(has('Industria 2 de 4'));
  console.log('PASS step 2: fixed layout at both sizes, two-sided threshold, closure, keyboard and deferred Escape, frozen rounds and skips.');
  // Three-contact mobile demo: finish a changed revisit, navigate from the
  // penultimate by arrow to the last, and close the round with no global backlog.
  const mobileCases = [[320,568],[390,844]].flatMap(([width,height]) =>
    [false,true].flatMap(reduced => [false,true].map(on => ({width,height,reduced,on}))));
  for (const {width,height,reduced,on} of mobileCases) {
    const label = width+' '+(reduced?'fade':'blur')+' '+(on?'On':'Off');
    await c('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]});
    await at('/planificar?asignarIndustrias=1');await wait(has('Ana de Prueba'));
    if ((await soundOn()==='true')!==on)await trusted('Sonido');
    await trusted('Sí');await wait(has('Industria 2 de 2'));
    if(on)await wait('window.audioProof.started===1');
    await trusted('No');await wait(has('Beto de Prueba'));await wait(has('Contacto revisado'));
    const toast=await x(`(()=>{const e=document.querySelector(".industry-review-completion-card"),bg=document.querySelector(".industry-review-completion-backdrop"),
      r=e.parentElement.getBoundingClientRect(), css=getComputedStyle(e);return {
       text:e.textContent.trim(),animation:css.animationName,pointer:css.pointerEvents,
       bgPointer:getComputedStyle(bg).pointerEvents,blur:getComputedStyle(bg).backdropFilter,
       durations:css.animationDuration,delay:css.animationDelay,
       x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    assert.equal(toast.text,'✓ Contacto revisado');
    assert.equal(toast.animation.includes('industry-review-complete-scale'),!reduced);
    assert.equal(toast.blur,reduced?'none':'blur(3px)');
    assert.equal(toast.pointer,'none');assert.equal(toast.bgPointer,'none');
    assert.equal(toast.x,width/2);assert.equal(toast.y,height/2);
    assert(toast.durations.split(', ').every(value=>value==='0.2s'));
    assert.equal(toast.delay.split(', ')[1],'1.5s');
    assert(await x('document.querySelector("#industry-review-title").getBoundingClientRect().bottom<document.querySelector(".industry-review-progress").getBoundingClientRect().top'),'Header does not overlap progress');
    const chimes=()=>x('window.audioProof.durations.filter(sec=>sec>=.60&&sec<=.90).length');
    if(on)await wait('window.audioProof.durations.filter(sec=>sec>=.60&&sec<=.90).length===1');
    else assert.equal(await x('window.audioProof.started'),0,'Muting also mutes the close sound');
    await wait('Number(getComputedStyle(document.querySelector(".industry-review-completion-card")).opacity)>.98');
    assert(await x('document.querySelector(".industry-review-completion-card").getBoundingClientRect().top >= document.querySelector(".industry-review-tracker").getBoundingClientRect().bottom'));
    await capture('Ajuste 5 - '+label+'.png');
    const [px,py]=await x('(()=>{const r=document.querySelector(".swiper-slide-active article").getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()');
    await touch('touchStart',px,py);
    await touch('touchMove',px+38,py);
    await wait('!!document.querySelector(".industry-review-deck[data-dragging]")');
    assert(await x('Number(getComputedStyle(document.querySelector(".industry-review-completion-card")).opacity)>.9'));
    if(!reduced&&on)await capture('Ajuste 5 - '+width+' arrastre con aviso.png');
    await touch('touchMove',px+145,py);
    await touch('touchEnd');
    await wait(has('Industria 2 de 2'));
    assert(await x('!!document.querySelector(".industry-review-completion-card")'),'The next card can be acted on before the popup leaves');
    assert.equal(await x('document.querySelector(".industry-review-person strong").textContent'),'Beto de Prueba');
    if (!((width===320 && reduced && !on) || (width===390 && !reduced && on))) {
      await wait('!document.querySelector(".industry-review-completion-card")');
      continue;
    }
    await click('No');await wait(has('Carla de Prueba'));
    if(on)assert.equal(await chimes(),2);
    await click('Contacto anterior');await wait(has('Beto de Prueba'));await wait(has('Industria 1 de 2'));
    await swipe(-145,false,true);await wait(has('Industria 2 de 2'));
    await capture('Ajuste 4 - revisita '+width+'.png');
    await swipe(145,false,true);await wait(has('Carla de Prueba'));await wait(has('Industria 1 de 2'));
    assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").answers.bank'),'no');
    assert.equal(await x('window.reviewProof.rows().find(r=>r.id==="b").answers.tech'),'yes');
    await click('Contacto anterior');await wait(has('Beto de Prueba'));
    await click('Siguiente contacto');await wait(has('Carla de Prueba'));await wait(has('Industria 1 de 2'));
    await swipe(-145,false,true);await wait(has('Industria 2 de 2'));
    await click('No');await wait(has('¿Quitemos este contacto del foco?'));
    await click('Quitar del foco');await wait(has('Sin pendientes'));
    assert.equal(await x(has('Otra ronda')),false);
    assert.deepEqual(await x('[...document.querySelectorAll(".industry-review-state dd")].map(el=>+el.textContent)'),[2,1,0]);
    assert.equal(await x('document.querySelector(".industry-review-global-pending strong").textContent'),'0');
    await wait('!document.querySelector(".industry-review-completion-card")');
    await capture('Ajuste 4 - sin pendientes '+width+'.png');
    await c('Emulation.setTouchEmulationEnabled',{enabled:false});
  }
  await c('Emulation.setTouchEmulationEnabled',{enabled:false});
  await c('Emulation.setEmulatedMedia',{features:[]});
  await c('Emulation.setDeviceMetricsOverride',{width:900,height:760,deviceScaleFactor:1,mobile:false});
  await at('/planificar?asignarIndustrias=1');await wait(has('Ana de Prueba'));
  await key('ArrowRight');await wait(has('Industria 2 de 2'));
  await key('ArrowLeft');await wait(has('Beto de Prueba'));
  await key('ArrowLeft',{modifiers:8});await wait(has('Ana de Prueba'));
  await key('ArrowLeft');await wait(has('Industria 2 de 2'));
  await key('ArrowRight');await wait(has('Beto de Prueba'));await wait(has('Industria 1 de 2'));
  console.log('PASS ajuste 5: both sizes x reduced motion on/off x sound on/off, popup phases and real touch on next card; revisit and both round outcomes preserved.');
  const textMetrics = (selector) => x('(el=>({height:el.clientHeight,scroll:el.scrollHeight,size:parseFloat(getComputedStyle(el).fontSize),text:el.textContent}))(document.querySelector('+JSON.stringify(selector)+'))');
  for(const [width,height] of [[390,844],[1440,900]]) {
    await c('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
    await c('Emulation.setTouchEmulationEnabled',{enabled:width<500});
    await at('/planificar?compact-layout&four-cards&asignarIndustrias=1');
    await wait(has('Industria 1 de 4'));
    const facts=await x(`(()=>{
      const el=s=>document.querySelector(s), rect=s=>el(s).getBoundingClientRect(), card=rect(".swiper-slide-active article");
      const no=rect(".industry-review-no"), yes=rect(".industry-review-yes"), undo=rect(".industry-review-undo");
      const dot=el(".industry-review-tracker [aria-current=step]");
      return {width:card.width,height:card.height,center:card.x+card.width/2,
        arrows:[...document.querySelectorAll(".industry-review-arrow")].every(b=>b.offsetWidth===44&&b.offsetHeight===44&&getComputedStyle(b).borderWidth==="0px"),
        count:el(".industry-review-counts").textContent.trim(),dot:getComputedStyle(dot).borderWidth,dotOpacity:getComputedStyle(dot).opacity,dotFill:getComputedStyle(dot).backgroundColor, otherDot:getComputedStyle(el(".industry-review-tracker button:not([aria-current])")).borderWidth,
        controls:no.width===56&&yes.width===56&&no.y===yes.y&&undo.y>=yes.bottom,
        scroll:el(".industry-review").scrollHeight,visibleIndustryIndex:/Industria \d de \d/.test(el(".industry-review").innerText)};
    })()`);
    assert.equal(facts.center,width/2);
    assert(facts.height>=200&&facts.height<=250&&facts.width<=520);
    assert(facts.arrows&&facts.controls);
    assert.equal(facts.dot,'1px');assert.equal(facts.dotOpacity,'1');assert.equal(facts.dotFill,'rgba(0, 0, 0, 0)');assert.equal(facts.otherDot,'0px');
    assert.equal(facts.count,'1 de 20');
    assert.equal(facts.scroll,height);
    assert.equal(facts.visibleIndustryIndex,false);
    for(const sel of ['.industry-review-person strong','.industry-review-person small:last-child','.swiper-slide-active h2']) {
      const m=await textMetrics(sel);assert(m.height>=m.scroll-4,'No text unexpectedly clipped: '+sel+' '+JSON.stringify(m));
    }
    const size=await textMetrics('.swiper-slide-active h2');assert(size.size>=26&&size.size<=28);
    if(process.env.COFFEECITO_LAYOUT_CAPTURES) {
      const shot=await c('Page.captureScreenshot',{format:'png',fromSurface:true});
      fs.writeFileSync(path.join(process.env.COFFEECITO_LAYOUT_CAPTURES,'asignar-industrias-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await click('No');await wait(has('Industria 2 de 4'));
    const extra=await textMetrics('.swiper-slide-active h2');
    assert(extra.height>=extra.scroll-4,'Long industry text fits within three lines at '+width+' '+JSON.stringify(extra));
  }
  console.log('PASS compact layout: 390/1440, unclipped name/company and long industry, centered stack, 44px navigation, 56px decisions and separate undo.');
  assert.deepEqual(foreign,[]);assert.deepEqual(errors,[]);console.log('PASS React/Edge: actual Contactos/Planificar entries, direct-link without a flag/back, focus restoration, touch, cancel, no scroll, session-only No and Mantener, Yes exclusion, failure/retry, focus undo, 600 contacts, 10 actions without broad reload, Back and compact controls.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(!process.argv.includes('--serve')||process.exitCode){ws?.close();edge?.kill();web?.close();}});
