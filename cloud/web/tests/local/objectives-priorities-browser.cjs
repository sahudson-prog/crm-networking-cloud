const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require(process.env.OPPORTUNITY_PLAYWRIGHT_MODULE || 'playwright');
const entry = path.join(__dirname, 'onboarding-three-step-preview.cjs');
const server = spawn(process.execPath, [entry], { env: {...process.env, PREVIEW_PORT:'0'}, stdio:['ignore','pipe','pipe'] });
let browser, page;
(async () => {
  const origin = await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error('Synthetic preview did not start')), 45000);
    let logs = '';
    server.stdout.on('data', chunk => {
      const found = String(chunk).match(/SYNTHETIC_PREVIEW (http:\/\/127\.0\.0\.1:\d+)/);
      if (found) { clearTimeout(timer); resolve(found[1]); }
    });
    server.stderr.on('data', chunk => logs += String(chunk));
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Synthetic preview exited '+code+' '+logs)); });
  });
  browser = await chromium.launch({channel:'msedge',headless:true});
  const context = await browser.newContext({viewport:{width:1280,height:900}});
  const external = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(new URL(route.request().url()).origin);
    return route.abort();
  });
  await context.addInitScript(() => {
    const params = new URLSearchParams(location.search);
    const key = 'onboarding-preview-v2:normal:' + params.get('case') + ':';
    if (localStorage.getItem(key+'cycles')) return;
    const active = [{id:'demo',status:'active',cycle_name:'Búsqueda de prueba',started_at:'2026-12-01T12:00:00Z',timezone_name:'America/Santiago'}];
    localStorage.setItem(key+'cycles', JSON.stringify(params.get('case')==='empty' ? [] : active));
    localStorage.setItem(key+'priorities', JSON.stringify([
      {id:'p1',objective_name:'Empresa Demo',objective_type:'COMPANY',priority_level:'HIGH',is_active:true,objective_description:''},
      {id:'p2',objective_name:'Función histórica',objective_type:'FUNCTION',priority_level:'HIGH',is_active:true,objective_description:''}
    ]));
  });
  page=await context.newPage(); const errors=[];
  page.on('pageerror', e => {errors.push(e.message); console.error(e.message);});
  page.setDefaultTimeout(9000);
  await page.goto(origin+'/?surface=objectives&case=empty');
  await page.getByRole('heading',{name:/Mis objetivos/}).waitFor();
  assert.equal(await page.locator('.networking-plan').count(),3);
  assert.equal(await page.locator('.networking-plan-notice').filter({hasText:'Avísame'}).count(),2);
  await page.goto(origin+'/?surface=objectives&case=active');
  await page.locator('.networking-active-banner').waitFor();
  assert.equal(await page.locator('.networking-plan').count(),1);
  assert.equal(await page.getByRole('button',{name:'Finalizar proceso',exact:true}).count(),1);
  assert.equal(await page.getByText('Función histórica',{exact:true}).count(),0);
  assert.equal(await page.getByText('Tecnología',{exact:true}).count(),0);
  const chip=page.getByRole('button',{name:'Empresa Demo',exact:true});
  await chip.focus(); await page.keyboard.press('Enter');
  await page.getByRole('menuitem',{name:'Editar',exact:true}).waitFor();
  for (const name of ['Vincular contactos','Crear oportunidad','Archivar'])
    assert.equal(await page.getByRole('menuitem',{name,exact:true}).count(),1);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(),0);
  assert.ok(await chip.evaluate(el=>document.activeElement===el));
  await page.setViewportSize({width:320,height:760});
  await chip.click(); await page.getByRole('menu').waitFor();
  assert.ok(await page.getByRole('menu').evaluate(el=>el.getBoundingClientRect().left>=0 && el.getBoundingClientRect().right<=innerWidth));
  await page.getByRole('menuitem',{name:'Editar',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Editar Prioridad',exact:true});
  await editor.waitFor();
  assert.deepEqual(await editor.locator('select option').allTextContents(), ['Industrias','Empresas','Cargos']);
  assert.equal(await editor.getByText('Alta',{exact:true}).count(),0);
  await editor.getByRole('button',{name:'Cancelar',exact:true}).click();
  await chip.click();
  await page.getByRole('menuitem',{name:'Archivar',exact:true}).click();
  const confirm = page.getByRole('dialog',{name:'¿Archivar “Empresa Demo”?',exact:true});
  await confirm.waitFor();
  assert.ok(await confirm.getByText('Dejará de aparecer entre tus prioridades activas. Sus vínculos se conservan.',{exact:true}).isVisible());
  await confirm.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.ok(await chip.isVisible());
  await chip.click();
  await page.getByRole('menuitem',{name:'Archivar',exact:true}).click();
  await confirm.getByRole('button',{name:'Archivar',exact:true}).click();
  await page.getByText('Prioridad archivada.',{exact:true}).waitFor();
  assert.equal(await chip.isVisible(),false);
  assert.equal(await page.getByText(/Archivadas/).count(),0);

  await page.goto(origin+'/?surface=objectives&case=archive-error&fail-archive');
  await chip.click();
  await page.getByRole('menuitem',{name:'Archivar',exact:true}).click();
  await confirm.getByRole('button',{name:'Archivar',exact:true}).click();
  await confirm.getByText('No pudimos archivar la prioridad. Intenta de nuevo.',{exact:true}).waitFor();
  assert.equal(await page.getByText('SYNTHETIC_DB_ARCHIVE_FAILURE',{exact:false}).count(),0);
  await confirm.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.ok(await chip.isVisible());

  await page.goto(origin+'/?case=tutorial');
  await page.getByRole('button',{name:'Tecnología',exact:true}).waitFor();
  assert.equal(await page.locator('.networking-plan').count(),3);
  assert.equal(await page.getByText('Escribir otra…',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Tecnología',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('button[aria-pressed="true"]')?.parentElement?.textContent?.includes('Tecnología'));
  await page.goto(origin+'/?surface=account&case=account');
  await page.getByRole('heading',{name:/Mis objetivos/}).waitFor();
  assert.equal(await page.locator('.networking-plan').count(),3);
  assert.equal(await page.locator('.networking-plan-notice').filter({hasText:'Avísame'}).count(),2);
  assert.deepEqual(errors,[]); assert.deepEqual(external,[]);
  console.log('PASS objectives cards and active banner; compact priority menu and mobile; tutorial and account; no remote requests');
})().catch(async error=>{console.error(error);if(page)console.error((await page.locator("body").innerText()).slice(0,1000));process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.kill();});
