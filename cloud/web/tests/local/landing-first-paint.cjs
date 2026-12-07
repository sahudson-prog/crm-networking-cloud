// Uses the running Next DEV frontend; all off-origin requests are fulfilled locally or blocked.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.VCARD_PLAYWRIGHT_MODULE||'playwright');
const origin='http://127.0.0.1:60254', output=fs.mkdtempSync(path.join(os.tmpdir(),'coffeecito-first-paint-'));
const labels={on:'Crear mi cuenta',off:'Entrar con mi invitación',error:'Entrar con mi invitación'};
function privateLockups(){
 const ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const render=(component,props)=>renderToStaticMarkup(React.createElement(component,props));
 const pass=({children})=>children;
 const bindings={AuthGate:{AuthGate:pass},OnboardingProvider:{OnboardingProvider:pass,useOnboarding:()=>({routeReady:true})},
 OnboardingIntroSlides:{OnboardingIntroSlides:()=>null},Button:{Button:()=>null},LegalAcceptanceCheckbox:{LegalAcceptanceCheckbox:()=>null}};
 function load(name){
   const src=fs.readFileSync(path.join(__dirname,'../../components',name+'.tsx'),'utf8');
   const js=ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText,m={exports:{}};
   new Function('require','module','exports',js)(id=>id.startsWith('react')?require(id):id==='next/link'?({default:({children,...p})=>React.createElement('a',p,children)}):bindings[id.split('/').pop()]||{},m,m.exports);
   return m.exports;
 }
 bindings.BrandBetaWordmark=load('ui/BrandBetaWordmark');
 return {navigation:render(load('ShellHeader').ShellHeader,{actions:React.createElement('button',{},'Cuenta')}),
 onboarding:render(load('OnboardingRoutePage').OnboardingRoutePage,{routeId:'intro'}),
 legal:render(load('LegalAcceptanceGate').LegalAcceptanceGate,{checked:false,accepting:false})};
}
async function main(){
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const fragments=privateLockups();let reads=0,checks=0,marks=0;
  for(const width of [1280,390,320])for(const scenario of ['on','off','error']){
   const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce',serviceWorkers:'block'});
   const page=await context.newPage();let gate=Promise.resolve();
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin)return route.continue();
    if(u.hostname==='wwlbxrdnrojqkhdxkzdx.supabase.co'&&u.pathname==='/rest/v1/rpc/public_registration_status_v1'){
      reads++;await gate;return route.fulfill({status:scenario==='error'?503:200,contentType:'application/json',
       headers:{'access-control-allow-origin':origin},body:JSON.stringify(scenario==='error'?{}:{enabled:scenario==='on'})});
    }
    return route.abort();
   });
   await context.addInitScript(()=>{
     window.ctaLabels=[];
     new MutationObserver(()=>{const a=document.querySelector('.landing-action-slot a');if(a&&!window.ctaLabels.includes(a.textContent.trim()))window.ctaLabels.push(a.textContent.trim());}).observe(document,{childList:true,subtree:true,characterData:true});
   });
   const slot=page.locator('.landing-action-slot');
   const geometry=()=>page.evaluate(()=>['.landing-action-slot','.landing-features'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.y,r.height];}));
   for(const reload of [false,true]){
    let release;gate=new Promise(r=>release=r);const previous=reads;
    try{
     const res=reload?await page.reload({waitUntil:'domcontentloaded'}):await page.goto(origin,{waitUntil:'domcontentloaded'});
     const ssr=await res.text();
     assert.ok(await page.evaluate(html=>!new DOMParser().parseFromString(html,'text/html').querySelector('.landing-invitation a'),ssr));
     await page.locator('.landing-action-slot[aria-busy=true]').waitFor({timeout:30000});await page.evaluate(()=>document.fonts.ready);
     const before=await geometry();assert.equal(await slot.getByRole('link').count(),0);
     assert.equal(await page.getByRole('link',{name:'Entrar',exact:true}).getAttribute('href'),'/ingresar');
     release();const cta=slot.getByRole('link',{name:labels[scenario],exact:true});await cta.waitFor();
     assert.ok(reads>previous);assert.equal(await cta.getAttribute('href'),'/ingresar');
     assert.deepEqual(await page.evaluate(()=>window.ctaLabels),[labels[scenario]]);
     assert.equal(await slot.getByText(/¿Sin invitación/).isVisible(),scenario!=='on');assert.deepEqual(await geometry(),before);
     checks++;
    }finally{release();}
   }
   async function brand(name){
    const mark=page.locator('.brand-beta-wordmark').first();await mark.waitFor();await page.evaluate(()=>document.fonts.ready);
    const info=await mark.evaluate(el=>{const r=el.getBoundingClientRect(),word=el.firstElementChild,badge=el.lastElementChild;
     const range=new Range();range.selectNodeContents(word);const t=range.getBoundingClientRect(),b=badge.getBoundingClientRect();
     return {gap:b.top-t.bottom,bottom:b.bottom-r.bottom,left:r.left,right:r.right,viewport:innerWidth};});
    assert.ok(info.gap>=0 && info.bottom<=1 && info.left>=0 && info.right<=width,JSON.stringify({name,width,info}));
    if(width!==390)await mark.locator('..').screenshot({path:path.join(output,name+'-'+width+'.png')});
    marks++;
   }
   if(scenario!=='off'){await context.close();continue;}
   await brand('landing');
   for(const [name,route] of [['login','/ingresar'],['contacto','/contacto']]){await page.goto(origin+route);await brand(name);}
   const skin=await page.evaluate(()=>({head:[...document.querySelectorAll('head style,head link[rel=stylesheet]')].map(n=>n.outerHTML).join(''),bodyClass:document.body.className}));
   for(const [name,fragment] of Object.entries(fragments)){
    const fixture=origin+'/__local_brand_fixture/'+name;
    await page.route(fixture,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+skin.head+'<body class="'+skin.bodyClass+'">'+fragment+'</body>'}));
    await page.goto(fixture);await brand(name);
   }
   await context.close();
  }
  console.log('PASS: '+checks+' cold/reload CTA cases, '+marks+' logo layouts. '+output);
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
