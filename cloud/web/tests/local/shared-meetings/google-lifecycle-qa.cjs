const assert=require('node:assert/strict');
exports.entry=imp=>`import React,{useSyncExternalStore} from 'react';import {createRoot} from 'react-dom/client';
import {ContactProfile} from ${imp('components/ContactProfile.tsx')};
import {CalendarEntryRead} from ${imp('components/CalendarEntryRead.tsx')};
import {MeetingManagerEntry,MeetingManagerHost} from ${imp('components/MeetingManager.tsx')};
import {getNetworkingDataRevision,subscribeNetworkingDataRevision} from ${imp('lib/networkingDataRevision.ts')};
import {person} from ${imp('tests/local/shared-meetings/fixtures.ts')};
const contact=person("person","Contacto QA","qa@example.invalid","Empresa QA"),key="qa@example.invalid";
window.fixture={choices:[],saves:[]};window.testPeople=[contact];window.calls=[];
const interaction={id:"history",subject:"Encuentro de prueba",interaction_type:"calendar",occurred_at:"2026-12-01T12:00:00Z",user_notes_raw:"Nota independiente"};
const row={event_id:"event",import_order:1,guest_key:key,guest_name:"Invitado QA",revision:8,evidence:"a".repeat(32),omitted:false,series:false,
 contact_id:contact.id,links:[{id:contact.id,backed:true}],sources:[{id:"source",name:"Agenda QA",provider:"Google"}],title:interaction.subject,starts_at:interaction.occurred_at,ends_at:null};
const feed={id:"source",provider:"Google",name:"Agenda QA",generation:3,revision:4,count:1,disconnected:false,paused:sessionStorage.paused==="yes",failed:false,lastSuccess:null};
window.managerRequest=async b=>{
 window.calls.push(b);
 switch(b.operation){
 case "lifecycle_status":return {available:true};
 case "manager_status":return {available:true,matching:true,pending:0};
 case "source_list":return {calendars:[{...feed}],files:[],unattributed:false};
 case "sync_source":if(feed.paused||b.source!==feed.id||b.mode!=="entry")throw Error("unexpected read");return {changes:0,changedEvents:[]};
 case "source_edit":
  if(b.source!==feed.id||b.generation!==feed.generation||b.revision!==feed.revision||b.action!==(feed.paused?"resume":"pause"))throw Error("unexpected edit");
  feed.generation++;feed.paused=!feed.paused;sessionStorage.paused=feed.paused?"yes":"no";return {};
 case "profile_lines":
  if(b.interaction!==interaction.id||b.contact!==contact.id)throw Error("wrong identity");
  return {synced:true,lines:row.omitted?[]:[{event:row.event_id,guest:key,label:"Invitado QA",contacts:1,evidence:row.evidence,revision:row.revision}]};
 case "manager_list":return {matching:true,rows:[structuredClone(row)]};
 case "manager_edit":
  if(b.event!==row.event_id||b.guest!==key||b.intent!=="toggle"||b.contact!==null||b.evidence!==row.evidence||b.revision!==row.revision)return {stale:true};
  if(location.search==="?bad-receipt"&&window.calls.filter(x=>x.operation==="manager_edit").length===1)return {revision:row.revision};
  row.omitted=!row.omitted;row.revision++;
  if(location.search==="?lost"&&row.omitted)throw Error("response lost");
  return {revision:row.revision};
 default:throw Error("Unexpected operation");
 }};
function App(){
 useSyncExternalStore(subscribeNetworkingDataRevision,getNetworkingDataRevision);
 return <>{location.search==='?entry'&&<CalendarEntryRead/>}<MeetingManagerEntry/><MeetingManagerHost/>
 <ContactProfile profile={{contact,interactions:row.omitted?[]:[interaction],referrals:[],todos:[],externalInteractionSources:[],interactionParticipants:[]}} onReload={()=>{}}/></>;
}
createRoot(document.getElementById("root")).render(<App/>);`;
exports.lost=async({page,url})=>{
 await page.goto(url+'/?lost');
 const edit=page.getByRole('button',{name:'Editar minuta',exact:true}),omit=page.getByRole('button',{name:'Omitir cita',exact:true});
 await edit.click();await omit.click();await omit.click();
 await page.waitForFunction(()=>window.calls.filter(b=>b.operation==='profile_lines').length===2,null,{timeout:3500});
 await omit.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'Eliminar',exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>window.calls.filter(b=>b.operation==='manager_edit').length),1);
 await page.getByRole('button',{name:'Cerrar editor de interaccion'}).click();
 await edit.waitFor({state:'hidden'});await page.getByRole('button',{name:/^Gestionar citas/}).click();
 await page.getByRole('button',{name:/Omitidas\s*1/}).waitFor();
 await page.goto(url+'/?bad-receipt');await edit.click();await omit.click();await omit.click();
 await page.getByText(/No pudimos confirmar la omisión/).waitFor();
 await page.waitForFunction(()=>window.calls.filter(b=>b.operation==='profile_lines').length===2);
 assert.equal(await page.evaluate(()=>window.calls.filter(b=>b.operation==='manager_edit').length),1);
 // Only an explicit new confirmation after reconciliation may toggle again.
 await omit.click();await page.getByText(/Podrás recuperarla/).waitFor();await omit.click();
 await edit.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.calls.filter(b=>b.operation==='manager_edit').length),2);
};
exports.check=async({page,url})=>{
 const button=(name,base=page)=>base.getByRole('button',{name,exact:typeof name==='string'});
 const calls=op=>page.evaluate(op=>window.calls.filter(b=>b.operation===op),op);
 const profile=page.locator('.contact-interactions-panel');
 await page.goto(url);await button('Editar minuta',profile).click();
 await button('Omitir cita').click();await page.getByText(/Podrás recuperarla desde Gestionar citas/).waitFor();
 assert.equal((await calls('manager_edit')).length,0);
 await button('Omitir cita').click();await button('Editar minuta',profile).waitFor({state:'hidden'});
 await button(/^Gestionar citas/).click();await button(/Omitidas\s*1/).click();
 await page.getByRole('switch',{name:'Restaurar asociación'}).click();
 await button(/Vinculadas\s*1/).waitFor();await button('Cerrar gestor').click();
 await button('Editar minuta',profile).click();assert.equal(await page.locator('.interaction-editor-dialog textarea').inputValue(),'Nota independiente');
 await button('Cerrar editor de interaccion').click();
 assert.deepEqual((await calls('manager_edit')).map(b=>[b.intent,b.event,b.guest,b.revision]),[
 ['toggle','event','qa@example.invalid',8],['toggle','event','qa@example.invalid',9]]);
 const sources=()=>button('Calendarios y archivos').click();
 const edit=async label=>{await button('Opciones de Agenda QA').click();await page.getByRole('menuitem',{name:label}).click();await button(label).click();};
 await sources();await edit('Pausar sincronización');await page.getByText('En pausa',{exact:true}).waitFor();
 await page.goto(url+'/?entry');await page.waitForFunction(()=>window.calls.some(b=>b.operation==='source_list'));
 assert.equal((await calls('sync_source')).length,0);
 await sources();await edit('Reanudar sincronización');await button('Opciones de Agenda QA').waitFor();assert.equal(await page.getByText('En pausa',{exact:true}).count(),0);
 await page.reload();await page.waitForFunction(()=>window.calls.some(b=>b.operation==='sync_source'));
 assert.deepEqual(await calls('sync_source'),[{operation:'sync_source',source:'source',mode:'entry'}]);
};
