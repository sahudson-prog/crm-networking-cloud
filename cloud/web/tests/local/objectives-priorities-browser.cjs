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
    if (params.get('case')==='legacy') { active[0].started_at=null; active[0].cycle_name=null; }
    localStorage.setItem(key+'cycles', JSON.stringify(params.get('case')==='empty' ? [] : active));
    localStorage.setItem(key+'priorities', JSON.stringify([
      {id:'p1',objective_name:'Empresa Demo',objective_type:'COMPANY',priority_level:'HIGH',is_active:true,objective_description:''},
      ...[
        ['i1','Banca y Finanzas','INDUSTRY'],['i2','Startups','INDUSTRY'],['i3','Tecnología','INDUSTRY'],['i4','Consultoría','INDUSTRY'],
        ['c1','Café Nube','COMPANY'],['r1','Gerente comercial','ROLE'],['r2','Diseño UX','ROLE']
      ].map(([id,objective_name,objective_type])=>({id,objective_name,objective_type,is_active:true,priority_level:'MEDIUM',objective_description:''})),
      {id:'p2',objective_name:'Función histórica',objective_type:'FUNCTION',priority_level:'HIGH',is_active:true,objective_description:''}
    ]));
  });
  page=await context.newPage(); const errors=[];
  page.on('pageerror', e => {errors.push(e.message); console.error(e.message);});
  page.setDefaultTimeout(9000);
  for (const [scenario, result] of [['active','banner'],['empty','cards'],['failed','error']]) {
    await page.goto(origin+'/?surface=objectives&case='+scenario+'&hold-cycle'+(scenario==='failed'?'&fail-cycle':''));
    const panel=page.locator('.networking-cycle-panel');
    await panel.getByRole('heading',{name:/Mis objetivos/}).waitFor();
    assert.equal(await panel.locator('.networking-plan').count(),0,'no cards before the cycle read settles: '+scenario);
    assert.equal(await panel.locator('.networking-active-banner').count(),0);
    await panel.getByRole('status',{name:'Objetivo actual',exact:true}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('fixture:release-cycle')));
    if(result==='banner') await panel.locator('.networking-active-banner').waitFor();
    else if(result==='cards') await panel.locator('.networking-plan').last().waitFor();
    else await panel.getByRole('button',{name:'Reintentar',exact:true}).waitFor();
    assert.equal(await panel.locator('.networking-plan').count(),result==='cards'?3:0);
  }
  await page.goto(origin+'/?surface=objectives&case=empty');
  await page.locator('.networking-plan').last().waitFor();
  assert.equal(await page.locator('.networking-plan').count(),3);
  assert.equal(await page.locator('.networking-plan-notice').filter({hasText:'Avísame'}).count(),2);
  await page.goto(origin+'/?surface=objectives&case=active');
  await page.locator('.networking-active-banner').waitFor();
  const banner=page.locator('.networking-active-banner');
  assert.equal(await page.locator('.networking-plan').count(),0);
  assert.equal(await banner.getByRole('heading').textContent(),'Búsqueda de prueba');
  assert.equal(await banner.getByText('Activo',{exact:true}).count(),1);
  assert.match(await banner.locator('.networking-active-meta').textContent(),/^Día [1-9][0-9]* · desde el 1 dic/);
  assert.equal(await banner.locator('time').getAttribute('datetime'),'2026-12-01');
  assert.equal(await page.locator('#my-cycle-title').evaluate(el=>getComputedStyle(el).fontSize),'18px');
  for(const width of [1024,390,320]){
    await page.setViewportSize({width,height:900});
    const layout=await banner.evaluate(el=>{
      const css=getComputedStyle(el), box=el.getBoundingClientRect();
      const meta=el.querySelector('.networking-active-meta').getBoundingClientRect();
      const actions=el.querySelector('.networking-active-actions').getBoundingClientRect();
      const title=el.querySelector('.networking-active-title');
      return {border:css.borderLeftWidth,color:css.borderLeftColor,bg:css.backgroundColor,
        font:getComputedStyle(title).fontSize,weight:getComputedStyle(title).fontWeight,
        inBounds:actions.right<=box.right,metaLeft:meta.right<=actions.left,
        actionsBelow:actions.top>=title.getBoundingClientRect().bottom,
        sameRow:meta.top<actions.bottom && meta.bottom>actions.top};
    });
    assert.deepEqual([layout.border,layout.color,layout.bg,layout.font,layout.weight],['3px','rgb(199, 119, 76)','rgba(0, 0, 0, 0)','24px','600']);
    assert.ok(layout.inBounds && layout.metaLeft && (width===1024 ? !layout.actionsBelow : layout.actionsBelow && layout.sameRow),JSON.stringify({width,layout}));
  }
  const processMenu=banner.getByRole('button',{name:'Acciones del proceso'});
  await processMenu.focus();
  await page.keyboard.press('Enter');
  const finishItem=page.getByRole('menuitem',{name:'Finalizar proceso'});
  await finishItem.waitFor();
  await page.getByRole('menuitem',{name:'Editar',exact:true}).click();
  const editDialog=page.getByRole('dialog',{name:'Editar proceso'});
  await editDialog.waitFor();
  assert.equal(await editDialog.getByLabel('Nombre del proceso').inputValue(),'Búsqueda de prueba');
  const dateField=editDialog.getByLabel('Fecha de inicio');
  assert.equal(await dateField.isEditable(),false);
  assert.match(await dateField.inputValue(),/2026/);
  assert.equal(await editDialog.locator('input[type=date]').count(),0);
  assert.equal(await editDialog.getByRole('checkbox').count(),0);
  await editDialog.getByRole('button',{name:'Cancelar'}).click();
  await processMenu.click();
  await finishItem.waitFor();
  await page.keyboard.press('Escape');
  await finishItem.waitFor({state:'hidden'});
  await processMenu.click();
  await finishItem.click();
  const finishDialog=page.getByRole('dialog',{name:'Finalizar proceso'});
  await finishDialog.waitFor();
  assert.ok(await finishDialog.getByLabel('Fin: fecha y hora').isVisible());
  assert.ok(await finishDialog.getByLabel('Resultado').isVisible());
  const finishButton=finishDialog.getByRole('button',{name:'Finalizar proceso',exact:true});
  assert.ok(await finishButton.isDisabled());
  const buttonPalette=el=>{const css=getComputedStyle(el);return [css.backgroundColor,css.color,css.borderLeftColor];};
  const finishPalette=await finishButton.evaluate(buttonPalette);
  assert.deepEqual(finishPalette,['rgb(139, 90, 60)','rgb(255, 253, 251)','rgb(139, 90, 60)']);
  await finishDialog.getByRole('button',{name:'Cancelar'}).click();
  await finishDialog.waitFor({state:'hidden'});
  assert.ok(await banner.isVisible());
  assert.equal(await page.getByText('Función histórica',{exact:true}).count(),0);
  assert.equal(await page.getByText('Retail',{exact:true}).count(),0);
  const chip=page.getByRole('button',{name:'Empresa Demo',exact:true});
  await chip.evaluate(el=>el.setAttribute('data-layout-probe',''));
  // Design B: desktop and mobile use the same hierarchy and exact product tokens.
  const chipRow = page.locator('.priority-chip-groups .onboarding-priority-options');
  const readChip = el => {
    const s = getComputedStyle(el);
    return {bg:s.backgroundColor, color:s.color, border:s.borderLeftColor, width:s.borderLeftWidth,
      height:el.getBoundingClientRect().height, outline:s.outlineStyle, ring:s.outlineWidth};
  };
  const coffee='rgb(139, 90, 60)', white='rgb(255, 255, 255)';
  for (const [width, height] of [[1024,43],[390,34]]) {
    await page.setViewportSize({width,height:900});
    await page.mouse.move(0,0);
    const layout = await chipRow.evaluateAll(rows => rows.map(row => {
      const group = row.closest('.onboarding-priority-group');
      const bounds = group.getBoundingClientRect();
      const label = group.querySelector('h3').getBoundingClientRect();
      const options = row.getBoundingClientRect();
      const children = [...row.children].map(el => el.getBoundingClientRect());
      return {fullWidth:Math.abs(bounds.width-options.width)<1, labelAbove:label.bottom<=options.top,
        lines:new Set(children.map(rect=>Math.round(rect.top))).size,
        plusWithLast:children.at(-2)?.top===children.at(-1)?.top};
    }));
    assert.equal(layout.length,3);
    for(const rect of layout) {
      assert.ok(rect.fullWidth && rect.labelAbove && rect.lines<=2 && rect.plusWithLast,
        JSON.stringify({width, rect}));
    }
    for (const row of await chipRow.all()) {
      assert.equal(await row.locator('button').last().evaluate(el=>getComputedStyle(el).borderLeftStyle),'dashed');
    }
    const rest = await chip.evaluate(readChip);
    assert.deepEqual([rest.bg,rest.color,rest.border,rest.width,rest.height],['rgba(0, 0, 0, 0)',coffee,coffee,'1px',height]);
  }
  await page.setViewportSize({width:1024,height:900});
  await chip.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-layout-probe]')).backgroundColor === 'rgb(139, 90, 60)');
  assert.equal((await chip.evaluate(readChip)).color,white);
  await page.mouse.move(0,0);
  // Reach a saved chip using the keyboard, not just programmatically.
  await page.locator('.priority-chip-groups button').first().focus();
  await page.keyboard.press('Tab');
  const keyboardChip = page.locator('.priority-chip-groups .priority-context-chip:focus-visible');
  await keyboardChip.waitFor();
  assert.equal((await keyboardChip.evaluate(readChip)).outline,'solid');
  assert.notEqual((await keyboardChip.evaluate(readChip)).ring,'0px');
  assert.equal((await keyboardChip.evaluate(readChip)).color,white);
  await page.waitForFunction(() => getComputedStyle(document.activeElement).backgroundColor === 'rgb(139, 90, 60)');
  await page.evaluate(() => document.activeElement.blur());
  await chip.focus(); await page.keyboard.press('Enter');
  await page.getByRole('menuitem',{name:'Editar',exact:true}).waitFor();
  for (const name of ['Vincular contactos','Crear oportunidad','Archivar'])
    assert.equal(await page.getByRole('menuitem',{name,exact:true}).count(),1);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu').count(),0);
  await page.waitForFunction(() => document.activeElement===document.querySelector('[data-layout-probe]'));
  await page.setViewportSize({width:320,height:760});
  await chip.click(); await page.getByRole('menu').waitFor();
  assert.ok(await page.getByRole('menu').evaluate(el=>el.getBoundingClientRect().left>=0 && el.getBoundingClientRect().right<=innerWidth));
  await page.getByRole('menuitem',{name:'Editar',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Editar Prioridad',exact:true});
  await editor.waitFor();
  assert.deepEqual(await editor.locator('select option').allTextContents(), ['Industrias','Empresas','Cargos']);
  assert.equal(await editor.getByText('Alta',{exact:true}).count(),0);
  await editor.getByRole('textbox',{name:'Descripción',exact:true}).fill('Edición ficticia');
  await editor.getByRole('button',{name:'Guardar cambios',exact:true}).click();
  await page.getByText('Prioridad guardada.',{exact:true}).waitFor();
  assert.equal(await page.locator('#priorities-title .operation-status').getAttribute('data-phase'),'idle','a successful edit has only the plain confirmation');
  assert.equal(await page.locator('#priorities-title .operation-status-trigger').count(),0);
  await chip.click();
  await page.getByRole('menuitem',{name:'Archivar',exact:true}).click();
  const confirm = page.getByRole('dialog',{name:'¿Archivar “Empresa Demo”?',exact:true});
  await confirm.waitFor();
  assert.deepEqual(await confirm.getByRole('button',{name:'Archivar',exact:true}).evaluate(buttonPalette),finishPalette);
  assert.ok(await confirm.getByText('Dejará de aparecer entre tus prioridades activas. Sus vínculos se conservan.',{exact:true}).isVisible());
  await confirm.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.ok(await chip.isVisible());
  await chip.click();
  await page.getByRole('menuitem',{name:'Archivar',exact:true}).click();
  await confirm.getByRole('button',{name:'Archivar',exact:true}).click();
  await page.getByText('Prioridad archivada.',{exact:true}).waitFor();
  assert.equal(await page.locator('#priorities-title .operation-status').getAttribute('data-phase'),'idle','a successful archive has only the plain confirmation');
  assert.equal(await page.locator('#priorities-title .operation-status-trigger').count(),0);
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

  await page.goto(origin+'/?surface=objectives&case=legacy');
  await banner.getByRole('heading',{name:'Búsqueda laboral',exact:true}).waitFor();
  assert.ok(await banner.getByText('Activo',{exact:true}).isVisible());
  assert.equal(await banner.locator('.networking-active-meta').textContent(),'Inicio: Desconocido');
  assert.equal(await banner.locator('time').count(),0);
  assert.equal(await processMenu.count(),0);
  await banner.getByRole('button',{name:'Comenzar proceso',exact:true}).click();
  const configure=page.getByRole('dialog',{name:'Completar proceso'});
  await configure.getByLabel('Fecha de inicio').waitFor();
  await configure.getByRole('button',{name:'Cancelar'}).click();
  await configure.waitFor({state:'hidden'});
  assert.equal(await banner.locator('.networking-active-meta').textContent(),'Inicio: Desconocido');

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
