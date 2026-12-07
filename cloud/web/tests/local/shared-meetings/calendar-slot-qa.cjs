const assert=require("node:assert/strict");
exports.entry=imp=>`import React from 'react';import {createRoot} from 'react-dom/client';
import {CalendarImportButton} from ${imp('components/CalendarImportDialog.tsx')};
import {CalendarSourcesEntry} from ${imp('components/CalendarSources.tsx')};
const scenario=location.search.slice(1);let raced=false;window.calls=[];
window.managerRequest=async ({operation})=>{
 window.calls.push(operation);
 if(operation==="availability")return {available:true};
 if(operation==="connect" && scenario==="race"){raced=true;throw Error("occupied");}
 if(operation!=="source_list" || scenario==="error")throw Error("fixture");
 const free=(scenario==="race"&&!raced)||scenario==="free";
 return {calendars:[{id:"qa",name:"Agenda QA",provider:scenario==="paused"?"Outlook":scenario==="Apple"?"Apple":"Google",paused:scenario==="paused",disconnected:free,count:1}],files:[{id:"ics",name:"QA.ics",count:2}],unattributed:false};
};
createRoot(document.getElementById('root')).render(<CalendarImportButton fileEnabled={false} secondary={onConnect=><CalendarSourcesEntry onConnect={onConnect}/>}/>);`;
exports.check=async(page,url)=>{
 const button=name=>page.getByRole("button",{name,exact:true});
 async function open(s){
   await page.goto(url+"/?"+s);await button("Importar y sincronizar citas").click();
   await page.getByRole("tab",{name:"Calendario compartido"}).click();
 }
 for(const [s,status] of [["Google","Google Calendar · Conectado"],["paused","Outlook · En pausa"],["Apple","Apple · Conectado"]]){
   await open(s);await page.getByText(status,{exact:true}).waitFor();await page.getByText("Agenda QA",{exact:true}).waitFor();
   await page.getByText("Ya tienes un calendario conectado. Si quieres utilizar otro, primero debes quitar el actual.",{exact:true}).waitFor();
   assert.equal(await page.locator('input[type=password]').count(),0);
   await button("Administrar calendario").click();await page.getByRole("heading",{name:"Calendarios y archivos"}).waitFor();
   await page.getByText("Agenda QA",{exact:true}).waitFor();assert.equal(await button("Conectar calendario").count(),0);
 }
 await open("error");await button("Reintentar").waitFor();assert.equal(await button("Conectar calendario").count(),0);
 await page.goto(url+"/?free");await button("Calendarios y archivos").click();await button("Conectar calendario").click();
 await page.locator("input[type=password]").waitFor();assert.equal(await button("Conectar calendario").isDisabled(),true);
 await open("race");await page.locator("input[type=password]").fill("https://calendar.google.com/calendar/ical/qa/private-synthetic/basic.ics");
 await button("Conectar calendario").click();await button("Administrar calendario").waitFor();
 assert.deepEqual(await page.evaluate(()=>window.calls.filter(x=>x==="connect"||x==="read")),["connect"]);
};
