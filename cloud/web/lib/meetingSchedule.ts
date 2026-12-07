type Slot = {event_id:string; starts_at:string|null; ends_at:string|null; omitted:boolean; series:boolean};
export function guestDisplayName(name:string|null) {
 const value=name?.trim();
 return value && !value.includes("@") ? value : "";
}
export function meetingOrder(now:number, inverted:boolean){
 return (a:{starts_at:string|null;import_order:number},b:typeof a)=>{
  const x=Date.parse(a.starts_at??""), y=Date.parse(b.starts_at??"");
  if(!Number.isFinite(x)||!Number.isFinite(y))return Number(Number.isFinite(y))-Number(Number.isFinite(x))||a.import_order-b.import_order;
  const order=(x>=now)!==(y>=now)?(x>=now?-1:1):x>=now?x-y:y-x;
  return (inverted?-1:1)*(order||a.import_order-b.import_order);
 };
}
// Sweep active events, never guest rows. Equal starts are sufficient even without a reliable end.
export function overlappingEvents(rows:readonly Slot[]){
 const events=new Map<string,{id:string;start:number;end:number}>();
 for(const r of rows){
  if(r.omitted||r.series||events.has(r.event_id))continue;
  const start=Date.parse(r.starts_at??"");if(Number.isFinite(start))events.set(r.event_id,{id:r.event_id,start,end:Date.parse(r.ends_at??"")});
 }
 const result=new Set<string>();let furthest:ReturnType<typeof events.get>, previous:typeof furthest;
 for(const event of [...events.values()].sort((a,b)=>a.start-b.start)){
  if(previous?.start===event.start){result.add(previous.id);result.add(event.id);}
  if(event.end>event.start){
   if(furthest && event.start<furthest.end){result.add(furthest.id);result.add(event.id);}
   if(!furthest||event.end>furthest.end)furthest=event;
  }
  previous=event;
 }
 return result;
}
