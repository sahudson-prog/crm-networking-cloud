import {manualRequest} from "./sharedCalendarClient";
export type MeetingLine={import_order:number;event_id:string;guest_key:string;guest_name:string|null;contact_id:string|null;
 links?:{id:string;backed:boolean}[];revision:number;evidence:string;omitted:boolean;series:boolean;title:string;starts_at:string|null;ends_at:string|null;
 sources:{id:string;name:string;provider:string}[]};
export const statusOf=(l:MeetingLine)=>l.omitted?"Omitidas":(l.links?l.links.length:l.contact_id)?"Vinculadas":"Pendientes";
export async function loadMeetingLines(){
 const rows:MeetingLine[]=[];let after=0;
 for(;;){
   const page=await manualRequest({operation:"manager_list",after});
   if(page.disabled)throw Error("disabled");
   if(page.matching!==true || !Array.isArray(page.rows) || page.rows.length>200)throw Error("page");
   for(const row of page.rows as MeetingLine[]){
     if(!Array.isArray(row.links)||!row.links.every(x=>typeof x?.id==="string" && typeof x.backed==="boolean"))throw Error("links");
     if(!Number.isSafeInteger(row.import_order)||row.import_order<=after)throw Error("page");
     rows.push(row);after=row.import_order;
   }
   if(page.rows.length<200)return rows;
 }
}
export type LinkIntent="link"|"unlink"|"toggle"|"undo";
export type EmailOption={email:string;kind:"guest"|"description";shared:boolean};
const version=(l:MeetingLine)=>({event:l.event_id,guest:l.guest_key,evidence:l.evidence,revision:l.revision});
export function meetingEmailOptions(l:MeetingLine,contact:string){
 return manualRequest({operation:"manager_options",...version(l),contact});
}
export function saveMeetingLine(l:MeetingLine,contact:string|null,intent:LinkIntent,email?:string){
 return manualRequest({operation:"manager_edit",...version(l),contact,intent,add_email:email});
}
