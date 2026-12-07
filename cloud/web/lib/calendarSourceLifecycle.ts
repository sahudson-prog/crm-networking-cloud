import { sharedCalendarBuild } from "./sharedCalendarEnvironment";
import {manualRequest} from "./sharedCalendarClient";
import {notifyNetworkingDataChanged} from "./networkingDataRevision";
export const lifecycleEnabled=process.env.NEXT_PUBLIC_SHARED_CALENDAR_LIFECYCLE==="1" &&
 process.env.NEXT_PUBLIC_CALENDAR_V2_RETIRED==="1" && sharedCalendarBuild();
export async function lifecycleAvailable(owner?:string){
 return lifecycleEnabled && (await manualRequest({operation:"lifecycle_status"},owner)).available===true;
}
export type Feed={id:string;name:string|null;provider:string;count:number;paused:boolean;disconnected:boolean;
 generation:number;revision:number;lastSuccess:string|null;changes:number|null;changedEvents?:string[]|null;failed:boolean};
export type ImportedFile={id:string;name:string;date:string;count:number};
export type Inventory={calendars:Feed[];files:ImportedFile[];unattributed:boolean};
// source_list excludes removed feeds and returns historical files separately.
export function connectedCalendars(inventory:Inventory){
 if(inventory.calendars.some(c=>typeof c.disconnected!=="boolean"))throw Error("invalid_inventory");
 return inventory.calendars.filter(c=>!c.disconnected);
}
export const listSources=async(owner?:string):Promise<Inventory>=>{
 const data=await manualRequest({operation:"source_list"},owner);
 if(!Array.isArray(data?.calendars)||!Array.isArray(data?.files)||typeof data.unattributed!=="boolean")throw Error("invalid_inventory");
 connectedCalendars(data);
 return data;
};
export const localTime=(s:string)=>new Date(s).toLocaleString("es-CL",{dateStyle:"short",timeStyle:"short"});
export function sourceDate(value:string, now=new Date()){
 const date=new Date(value);
 const day=(d:Date)=>d.toDateString(),yesterday=new Date(now);
 yesterday.setDate(now.getDate()-1);
 const label=day(date)===day(now)?"hoy":day(date)===day(yesterday)?"ayer":date.toLocaleDateString("es-CL",{day:"numeric",month:"short",year:"numeric"});
 return label+", "+date.toLocaleTimeString("es-CL",{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
}
export async function syncSources(owner:string,mode:"entry"|"manual"){
 const sources=await listSources(owner);
 const result=await readActiveSources(sources.calendars,(source)=>manualRequest({operation:"sync_source",source,mode},owner));
 if(result.done)notifyNetworkingDataChanged();
 window.dispatchEvent(new Event("calendar-sources-changed"));
 return result;
}
export async function readActiveSources(calendars:Feed[],read:(source:string)=>Promise<{skipped?:boolean;changes?:number;changedEvents?:string[]}>){
 const changed=new Set<string>();let failed=0,skipped=0,done=0;
 for(const feed of calendars.filter(c=>!c.paused&&!c.disconnected)){
  try{
   const r=await read(feed.id);
   if(r.skipped===true){skipped++;continue;}
   if(!Array.isArray(r.changedEvents)||r.changes!==r.changedEvents.length || !r.changedEvents.every(id=>typeof id==="string"))throw Error("read");
   for(const id of r.changedEvents)changed.add(id);done++;
  }catch{failed++;}
 }
 return {changes:changed.size,failed,skipped,done};
}
