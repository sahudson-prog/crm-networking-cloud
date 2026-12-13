import {supabase} from "./supabaseClient";
import {ScopedReadCache} from "./scopedReadCache";
import {readFirstCoffeeHistory} from "./firstCoffeeRead";
import {readTrackingSnapshot} from "./trackingRead";
import {readGamificationExtra} from "./gamificationRead";
import {readIndustryPendingCount} from "./industryPendingRead";
import {subscribeNetworkingDataRevision} from "./networkingDataRevision";
import {subscribeGlobalActivitySync,getGlobalActivitySyncSnapshot} from "./activitySyncExecution";
import type {TrackingSnapshot} from "./trackingModel";
import type {GamificationExtra} from "./gamificationModel";

const cache=new ScopedReadCache();
let authPending:Promise<string>|null=null, authGeneration=0, currentOwner:string|null=null;
const ownerListeners=new Set<()=>void>();
export const getSharedReadOwner=()=>currentOwner;
export function subscribeSharedReadOwner(listener:()=>void){
  ownerListeners.add(listener);
  return ()=>{ownerListeners.delete(listener);};
}
function setReadOwner(next:string|null){
  const changed=next!==currentOwner;
  currentOwner=next;cache.scope(next);
  if(changed)ownerListeners.forEach(listener=>listener());
}
export function invalidateIndicatorReads(){cache.invalidate();}
export const peekTrackingSnapshot=()=>cache.peek<TrackingSnapshot>("tracking");
export const peekGamificationExtra=()=>cache.peek<GamificationExtra>("gamification");
subscribeNetworkingDataRevision(invalidateIndicatorReads);
let syncedAt=getGlobalActivitySyncSnapshot().lastSuccess?.calendar;
subscribeGlobalActivitySync(()=>{const next=getGlobalActivitySyncSnapshot().lastSuccess?.calendar;if(next!==syncedAt){syncedAt=next;cache.invalidate();}});
supabase?.auth.onAuthStateChange((_event,session)=>{
  const next=session?.user.id??null;
  if(next!==currentOwner){authGeneration++;authPending=null;setReadOwner(next);}
});
async function owner(){
  if(!supabase)throw Error("tracking_not_configured");
  if(authPending)return authPending;
  const generation=authGeneration;
  const pending=supabase.auth.getUser().then(({data,error})=>{
    if(generation!==authGeneration&&currentOwner!==data.user?.id)throw Error("read_superseded");
    if(error||!data.user){setReadOwner(null);throw Error("read_access_denied");}
    setReadOwner(data.user.id);return data.user.id;
  }).finally(()=>{if(authPending===pending)authPending=null;});
  authPending=pending;return pending;
}
function history(user:string){return cache.read("interaction-evidence",()=>readFirstCoffeeHistory(supabase!,true,user));}
/** Lists and details share the same identity, expiry and invalidation generation. */
export async function readSharedView<T>(key:string,load:()=>Promise<T>):Promise<T>{
  const user=await owner();
  if(user!==currentOwner)throw Error("read_superseded");
  return cache.read(`view:${key}`,load);
}
export function peekSharedView<T>(key:string){return cache.peek<T>(`view:${key}`);}
export async function readSharedCoffeeHistory(){
  const user=await owner();
  if(user!==currentOwner)throw Error("read_superseded");
  return history(user);
}
export async function readSharedTrackingSnapshot(){
  const user=await owner();
  if(user!==currentOwner)throw Error("read_superseded");
  return cache.read("tracking",()=>readTrackingSnapshot(supabase,history(user)),result=>!result.coffeeHistoryError);
}
export async function readSharedIndustryPending(cycle:string,expectedOwner:string){
  const user=await owner();
  if(user!==expectedOwner||user!==currentOwner)throw Error("read_superseded");
  return cache.read(`industry-pending:${cycle}`,()=>readIndustryPendingCount(supabase!,user,cycle));
}
export async function readSharedGamificationExtra(){
  const user=await owner();
  if(user!==currentOwner)throw Error("read_superseded");
  return cache.read("gamification",()=>readGamificationExtra(history(user),user),result=>Object.values(result).every(value=>value!==null));
}
