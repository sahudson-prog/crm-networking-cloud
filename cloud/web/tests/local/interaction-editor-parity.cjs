module.exports = async ({browser,url})=>{
 const assert=require('node:assert/strict');
 for(const [width,touch] of [[1280,false],[1024,false],[390,true],[320,true]]){
  const page=await browser.newPage({locale:'es-CL',timezoneId:'America/Santiago',viewport:{width,height:900},hasTouch:touch,isMobile:touch});
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.clock.install({time:new Date('2026-11-20T15:37:28.123Z')});
  await page.goto(url+'/?visual=1&history=edit');
  const dialog=page.locator('.interaction-form-dialog');
  const fields={heading:'h2',context:'.modal-head p',close:'.modal-head > button',type:'#interaction-type-label',types:'.interaction-type-pills button',direction:'#interaction-direction-label',directions:'.interaction-direction-pills button',when:'#interaction-when-label',date:touch?'.interaction-when-mobile':'.interaction-when-desktop', now:'.interaction-create-when > button', title:'.field input:not([type=checkbox])',notes:'textarea',cancel:'footer .button:not(.danger):not(.primary)',submit:'footer .button.primary'};
  const css=async()=>dialog.evaluate((root,fields)=>Object.fromEntries(Object.entries(fields).map(([key,selector])=>[key,[...root.querySelectorAll(selector)].map(el=>{
   const s=getComputedStyle(el), r=el.getBoundingClientRect(), shell=root.getBoundingClientRect();
   return {label:el.getAttribute('placeholder')||el.getAttribute('aria-label')||el.textContent.trim().replace(/\s+/g,' '),style:['fontFamily','fontSize','fontWeight','color','backgroundColor','borderRadius','borderTopWidth','paddingLeft','paddingRight','lineHeight'].map(k=>s[k]),pos:[r.left-shell.left,r.top-shell.top,r.width,r.height].map(Math.round),icons:el.querySelectorAll('svg').length};
  })])),fields);
  const when=dialog.locator(touch?'.interaction-when-mobile > span':'.interaction-when-desktop');
  await page.getByRole('button',{name:'Registrar interacci\u00f3n',exact:true}).click();
  await when.waitFor({state:'visible'});
  await dialog.getByRole('button',{name:'Cita',exact:true}).click();
  if(touch) await dialog.locator('input[type=datetime-local]').fill('2026-11-20T12:36');
  else {
   await when.click();
   let cal=page.locator('.interaction-calendar');
   await cal.getByRole('button',{name:/^20 noviembre/}).click();
   await cal.getByRole('button',{name:'Cerrar',exact:true}).click();
  }
  await page.clock.fastForward(500);
  await dialog.screenshot({animations:'disabled'});
  const create=await css();
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.getByRole('button',{name:'Editar minuta',exact:true}).click();
  await when.waitFor({state:'visible'});
  await page.clock.fastForward(500);
  await dialog.screenshot({animations:'disabled'});
  const edit=await css();
  const delta={};
  for(const k of Object.keys(fields)){
   const a=create[k], b=k==='directions'?edit[k].slice(0,2):edit[k];
   assert.equal(a.length,b.length,k+' count at '+width);
   for(let i=0;i<a.length;i++){
    assert.deepEqual(a[i].style,b[i].style,k+' style at '+width);
    assert.equal(a[i].icons,b[i].icons,k+' icons at '+width);
    if(!['heading','submit','date'].includes(k))assert.equal(a[i].label,b[i].label,k+' text at '+width);
    if(a[i].pos.some((n,j)=>Math.abs(n-b[i].pos[j])>1)) (delta[k]??=[]).push([a[i].pos,b[i].pos]);
   }
  }
  if(touch)assert.equal(await dialog.locator('input[type=datetime-local]').isVisible(),true);
  assert.deepEqual(errs,[]);
  assert.deepEqual(edit.directions.slice(2).map(d=>d.label),['Interno / nota']);
  for(const [key,positions] of Object.entries(delta)){
   assert.ok(touch && ['cancel','submit'].includes(key),`${width}px: unexpected shift of ${key}`);
   for(const [create,edit] of positions){assert.deepEqual([create[0],create[2],create[3]],[edit[0],edit[2],edit[3]]);}
  }
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.close();
 }
};
