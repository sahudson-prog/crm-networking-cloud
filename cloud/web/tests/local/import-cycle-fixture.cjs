const assert = require('node:assert/strict');
const path = require('node:path');

module.exports = async function run({page,url,modal,upload,fixture,out}) {
 const goto = entry => page.goto(url+'/?entry='+entry);
 const button = label => modal().getByRole('button',{name:label,exact:true});
 const result = async title => {
   await modal().getByRole('heading',{name:title,exact:true}).waitFor();
   assert.equal(await modal().locator('input[type=file],input[type=password]').count(),0);
   assert.ok(await modal().evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().bottom<=innerHeight+1));
   assert.ok(await modal().evaluate(d=>d.getBoundingClientRect().bottom-d.querySelector('footer').getBoundingClientRect().bottom<48));
 };
 const calendar = async () => {await goto('account');await page.getByRole('button',{name:'Importar y sincronizar citas'}).click();};
 const manage = async () => {await button('Gestionar citas').click();await page.getByRole('dialog',{name:'Gestionar citas',exact:true}).waitFor();};
 for (const width of [1280,390,320]) {
  await page.setViewportSize({width,height:width===320?568:800});
  for (const entry of ['account','contacts','tutorial-list']) {
   await goto(entry);
   await page.getByRole('button',{name:entry==='tutorial-list'?'Importar':'Importar contactos',exact:true}).click();
   await page.evaluate(()=>{window.delayRead=()=>new Promise(r=>window.finishRead=r);
     window.writeContact=async()=>{if(window.saves.length===1 || window.testHold){await new Promise(r=>window.finishWrite=r);}
       if(window.rejectSecond && window.saves.length===2)throw Error('fixture');};});
   const partial=entry==='contacts';
   if(partial)await page.evaluate(()=>window.rejectSecond=true);
   await upload(partial?{name:'dos.csv',mimeType:'text/csv',buffer:Buffer.from('Nombre;Correo\nUno;uno@qa.example\nDos;dos@qa.example')}:fixture);
   await modal().getByRole('progressbar',{name:/duplicados/}).waitFor();
   assert.ok(await button('Cerrar importación').isDisabled());await page.evaluate(()=>window.finishRead());
   await button('Importar selección').click();
   const progress=modal().getByRole('progressbar',{name:'Importando contactos'});
   await progress.waitFor();assert.equal(await progress.getAttribute('aria-valuenow'),'0');
   if(partial)await page.evaluate(()=>window.testHold=true);
   await page.evaluate(()=>window.finishWrite());
   if(partial){await page.waitForFunction(()=>document.querySelector('[aria-label="Importando contactos"]')?.getAttribute('aria-valuenow')==='50');await page.evaluate(()=>window.finishWrite());}
   await result(partial?'Importación parcial':'Importación completada');
   await modal().getByText(/Contactos importados: 1/).waitFor();
   if(partial)await modal().getByText(/Sin confirmación: 1/).waitFor();
   if(entry==='account'){await modal().getByRole('link',{name:'Ver contactos'}).click();assert.equal(new URL(page.url()).pathname,'/contactos');}
   else {await button('Listo').click();assert.equal(await modal().count(),0);assert.equal(await page.evaluate(()=>window.reloadCount),1);assert.ok(page.url().includes('entry='+entry));}
  }
  const ics={name:'cita.ics',mimeType:'text/calendar',buffer:Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:test-only\r\nDTSTART:20261125T120000Z\r\nDTEND:20261125T130000Z\r\nSUMMARY:Fixture\r\nATTENDEE:mailto:guest@example.invalid\r\nEND:VEVENT\r\nEND:VCALENDAR')};
  for(const outcome of ['created','unchanged','lost']){
   await calendar();await page.evaluate(outcome=>{window.icsApply=async args=>{
    window.writes=(window.writes||0)+1;await new Promise(r=>window.finishWrite=r);
    if(outcome==='lost')throw Error('lost');
    return {data:{createdCount:+(outcome==='created'),updatedCount:0,unchangedCount:+(outcome==='unchanged'),participantsInserted:0,participantsLinked:0,items:args.p_items.map(i=>({changeId:i.changeId,interactionId:'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa',outcome,participantsInserted:0,participantsLinked:0}))}};};},outcome);
   await modal().locator('input[type=file]').setInputFiles(ics);
   await modal().getByRole('checkbox').first().check();
   await button('Importar selección').click();await modal().getByRole('progressbar',{name:/Importando citas/}).waitFor();
   await page.waitForFunction(()=>!!window.finishWrite);await page.evaluate(()=>window.finishWrite());
   await result(outcome==='lost'?'Importación no confirmada':outcome==='unchanged'?'Sin cambios':'Importación completada');
   assert.equal(await page.evaluate(()=>window.writes),1);await manage();
  }
  for (const [provider,link,changes] of [['Google','https://calendar.google.com/calendar/ical/fixture/private-test/basic.ics',2],['Outlook','https://outlook.live.com/owa/calendar/fixture/test.ics',0],['Apple','webcal://caldav.icloud.com/published/2/fixture',null]]) {
   await calendar();await modal().getByRole('tab',{name:'Calendario compartido',exact:true}).click();
   await modal().getByRole('tab',{name:provider,exact:true}).click();
   await page.evaluate(n=>{window.feedRead=async()=>{await new Promise(r=>window.finishRead=r);if(n===null)throw Error('lost');return {status:'read',name:'Fixture',revision:1,individualEvents:5,identifiedGuests:4,excludedSeries:1,changes:n}}},changes);
   await modal().locator('input[type=password]').fill(link);await button('Conectar calendario').click();
   await modal().getByRole('progressbar',{name:/Obteniendo/}).waitFor();await page.evaluate(()=>window.finishRead());
   await result(changes===null?'Sincronización no confirmada':changes===0?'Calendario conectado sin cambios':'Calendario conectado');
   if(changes!==null)await modal().getByText(new RegExp('incorporadas o actualizadas: '+changes)).waitFor();
   assert.equal(await page.evaluate(()=>window.ops.filter(x=>x==='connect').length),1);
   if(provider==='Google')await page.screenshot({path:path.join(out,'recibo-'+width+'.png')});
   await manage();
  }
  await goto('sync');await page.evaluate(()=>{window.feeds=[{id:'fixture',disconnected:false,paused:false}];window.syncRead=async()=>({changes:0,changedEvents:[]});window.dispatchEvent(new Event('calendar-sources-changed'));});
  await page.getByRole('button',{name:'Actualizar citas',exact:true}).click();await page.getByText(/Sin cambios\. Citas incorporadas o actualizadas: 0/).waitFor();
  console.log('PASS cycles at '+width+'px');
 }
};
