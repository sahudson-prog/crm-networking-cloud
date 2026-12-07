import {person} from "./fixtures";
import type {MeetingLine} from "../../../lib/meetingManager";
export function installFixture(){
 const w=window as unknown as {fixture:object;testPeople:ReturnType<typeof person>[];managerRequest:(b:any)=>Promise<unknown>};
 w.fixture={saves:[],choices:[]};w.testPeople=[person("a","Ana Prueba","ana@example.invalid","Consultora","")];
 const rows:MeetingLine[]=[1,2,3].map((i)=>({import_order:i,event_id:"fixture-"+i,guest_key:i===1?"ana@example.invalid":"",
 guest_name:i===1?"ana@example.invalid":null,contact_id:null,links:[],revision:0,evidence:"x",omitted:i===2,series:i===2,title:i===1?"Cita de prueba":i===2?"Serie":"Otra cita",
 ends_at:"2020-01-02T12:00:00Z",starts_at:i===3?"2020-01-02T10:00:00Z":"2020-01-02T11:00:00Z",sources:[{id:"g",name:"Trabajo",provider:"Google"}]}));
 const multi=location.search.includes("multi");
 w.testPeople.push(person("b","Bea Prueba","ana@example.invalid","Segunda"));
 if(multi){w.testPeople[0].display_name="Juan Pérez de la Fuente González";rows[0].links=[{id:"a",backed:true},{id:"b",backed:true}];}
 let before:MeetingLine|undefined;
 w.managerRequest=async b=>{
  if(b.operation==="manager_status")return {available:true,matching:true,pending:rows.filter(r=>!r.links?.length&&!r.omitted).length};
  if(b.operation==="manager_list"){
    if((window as Window & {failNextList?:boolean}).failNextList){(window as Window & {failNextList?:boolean}).failNextList=false;throw Error("fixture");}
    return {matching:true,rows:structuredClone(rows)};
  }
  if(b.operation==="manager_options")return {options:b.contact==="created"?[]:[{email:"ana@example.invalid",kind:"guest",shared:true},...(location.search.includes("choices")?[{email:"otra@example.invalid",kind:"description",shared:false}]:[])]};
  if(b.contact==="created" && !w.testPeople.some(c=>c.id==="created"))w.testPeople.push(person("created","Nueva Prueba","ana@example.invalid","", ""));
  await new Promise(resolve=>setTimeout(resolve,250)); if((window as Window & {failSave?:boolean}).failSave){(window as Window & {failSave?:boolean}).failSave=false;throw Error("failed");}
  const l=rows.find(r=>r.event_id===b.event)!;if(b.revision!==l.revision)return {stale:true};
  const next={contact_id:l.contact_id,omitted:l.omitted,links:l.links};
  if(b.intent==="toggle")next.omitted=!l.omitted;
  else if(b.intent==="undo"&&before)next.omitted=before.omitted;
  else {next.contact_id=b.contact;next.links=b.intent==="unlink"?[]:[{id:b.contact,backed:!!b.add_email}];}
  before={...l};Object.assign(l,next);return {revision:++l.revision};
 };
}
