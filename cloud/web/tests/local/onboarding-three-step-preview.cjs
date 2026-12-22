// Loopback-only, synthetic adapters; the rendered UI and onboarding provider are real.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const root = path.resolve(__dirname, '../..');
const {webpack} = require('next/dist/compiled/webpack/webpack');
const {createPreviewStore} = require('./onboarding-preview-storage.cjs');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'coffeecito-onboarding-three-'));
const write = (name, content) => fs.writeFileSync(path.join(output, name), content);
const imp = file => JSON.stringify(path.join(root, file).replaceAll('\\','/'));
write('loader.cjs', `const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=function(src){return ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;};`);
write('db.ts', `const store=(${createPreviewStore.toString()})(localStorage,location.search);const scenario=new URLSearchParams(location.search).get('case');
if(['busqueda-nueva','busqueda-activa','prioridades'].includes(scenario) && !store.read('profile',null)){
  store.write('profile',{fullName:'Sol Demo',networkingStartDate:'',professionalSituationCode:'unemployed'});
}
if(['busqueda-activa','prioridades'].includes(scenario) && !store.read('cycles',null)){
  store.write('cycles',[{id:'synthetic-cycle',status:'active',cycle_name:'Proceso de ejemplo',started_at:'2025-01-15T12:00:00Z',timezone_name:'America/Santiago'}]);
  if(scenario==='busqueda-activa')store.write('priorities',[{id:'demo',objective_type:'INDUSTRY',objective_name:'Tecnología',priority_level:'MEDIUM',is_active:true}]);
}
if(scenario==='editar' && !store.read('cycles',null)){
  const date=new Date(Date.now()-7*86400000);
  store.write('cycles',[{id:'demo-edit',status:'active',cycle_name:'Búsqueda laboral de ejemplo',started_at:date.toISOString(),started_on:date.toLocaleDateString('sv-SE'),timezone_name:Intl.DateTimeFormat().resolvedOptions().timeZone}]);
  store.write('priorities',[{id:'i',objective_type:'INDUSTRY',objective_name:'Tecnología',priority_level:'MEDIUM',is_active:true}]);
}
if(scenario==='objetivos-demo' && !store.read('cycles',null)){
  store.write('cycles',[{id:'demo',status:'active',cycle_name:'Búsqueda laboral de ejemplo',started_at:'2026-12-01T12:00:00Z',timezone_name:'America/Santiago'}]);
  store.write('priorities',[
    ['i','Industria','INDUSTRY','Tecnología'],['c','Empresa','COMPANY','Café Nube'],['r','Cargo','ROLE','Gerente comercial']
  ].map(([id,_label,objective_type,objective_name])=>({id,objective_type,objective_name,objective_description:'',priority_level:'MEDIUM',is_active:true})));
}
export const read=store.read;export const write=store.write;export const contacts=()=>read('contacts',[]);export const priorities=()=>read('priorities',[]);export const calls=[];`);
write('navigation.tsx', `import React,{createContext,useContext,useState} from 'react';const C=createContext(null);export function Router({children}){const surface=new URLSearchParams(location.search).get('surface');const [path,setPath]=useState(surface==='objectives'?'/objetivos':surface==='account'?'/cuenta':surface==='perfil'?'/onboarding/punto-de-partida':'/onboarding/objetivos');return <C.Provider value={{path,push:setPath,replace:setPath,refresh(){},prefetch(){}}}>{children}</C.Provider>;}export const useRouter=()=>useContext(C);export const usePathname=()=>useContext(C).path;export const useSearchParams=()=>new URLSearchParams();`);
write('gates.tsx', `import React from 'react';import {OnboardingProvider} from ${imp('components/OnboardingProvider.tsx')};export const AuthGate=({children})=>children;export const Shell=({children})=><OnboardingProvider>{children}</OnboardingProvider>;export const useShellActions=()=>({});`);
write('workspace.tsx', `import {contacts,priorities} from './db';import {DEFAULT_CONTACT_FILTERS} from ${imp('lib/contactFilters.ts')};export const useWorkspace=()=>({contacts:contacts(),objectives:priorities(),todos:[],loading:false,error:'',refresh(){},ensureFresh(){},profile:null,setProfile(){},filters:{contacts:{filters:DEFAULT_CONTACT_FILTERS,query:''},states:{filters:DEFAULT_CONTACT_FILTERS,query:''}},setFilters(){}});`);
write('shell-stubs.tsx', `import React from 'react';import {RotateCw} from 'lucide-react';export const useSystemAccess=()=>({status:'ready',grantedCapabilities:[]});export const canRenderSystemSurface=()=>false;export const ActivitySyncButton=()=> <button className="button secondary square" aria-label="Actualizar deshabilitado en fixture" disabled><RotateCw size={18}/></button>;export const InvitationButton=()=>null;`);
write('link.tsx', `import React from 'react';import {useRouter} from './navigation';export default function Link({href,children,...props}){const router=useRouter();return <a {...props} href={href} onClick={e=>{e.preventDefault();router.push(href)}}>{children}</a>;}`);
write('onboardingStore.ts', `import {read,write} from './db';export async function loadProductOnboardingState(){return {exists:true,state:read('progress',{version:1,status:'in_progress',introSeen:true,lastStep:new URLSearchParams(location.search).get('surface')==='perfil'?'starting_point':'objectives'})};}export async function saveProductOnboardingState(state){return write('progress',state);}export async function deleteProductOnboardingState(){throw Error('Reset unavailable in fixture');}`);
write('startingPointActions.ts', `import {read,write} from './db';export async function readCurrentUserStartingPoint(){return read('profile',{fullName:'',networkingStartDate:'',professionalSituationCode:''});}export async function saveCurrentUserStartingPoint(v){return write('profile',v);}`);
write('cloudData.ts', `import {contacts} from './db';export async function readContactListRows(){return contacts();}export async function readAllActiveContacts(){return contacts();}export async function readAllInteractions(){return [];}`);
write('cycleObjectiveActions.ts', `import {priorities,read,write} from './db';export const OBJECTIVE_TYPES=[{value:'INDUSTRY',label:'Industrias'},{value:'ROLE',label:'Cargos'},{value:'COMPANY',label:'Empresas'}];export const OBJECTIVE_PRIORITIES=[{value:'MEDIUM',label:'Media'}];export const objectiveTypeLabel=t=>OBJECTIVE_TYPES.find(x=>x.value===t)?.label;export async function readObjectives(){return priorities();}export async function saveObjective(v){const rows=priorities();const id=v.objectiveId||crypto.randomUUID();const row={id,objective_name:v.objectiveName,objective_type:v.objectiveType,priority_level:v.priorityLevel,objective_description:v.objectiveDescription,is_active:v.isActive};write('priorities',[...rows.filter(r=>r.id!==id),row]);return {objectiveId:id};}export async function readContactIdsForObjective(id){return read('priorityLinks',{})[id]||[];}export async function readObjectiveAssignmentsForContacts(){return new Map();}export async function setContactObjectiveAssignments(){}export async function addObjectiveAssignmentsToContacts(){}export const normalizeObjectiveName=v=>v.toLowerCase();`);
write('networkingCycles.ts', `import {read,write} from './db';export {localDateTimeValue} from ${imp('lib/networkingCycleTime.ts')};export async function readNetworkingCycles(){return read('cycles',[]);}export const readCyclesForOnboarding=readNetworkingCycles;export const networkingContextFromCycles=()=>({token:'fixture',cycleId:'synthetic-cycle'});export async function expectedNetworkingContext(){return networkingContextFromCycles();}export async function expectedNetworkingCycleId(){return 'synthetic-cycle';}export async function startNetworkingCycle(v){
 const rows=read('cycles',[]);
 const previous=rows.find(row=>row.start_request_id===v.requestId);
 if(previous)return previous.id;
 if(rows.some(row=>row.status==='active'))throw Error('Synthetic active cycle');
 if(new URLSearchParams(location.search).has('fail-start'))throw Error('Synthetic start failure');
 const c={id:'synthetic-cycle',start_request_id:v.requestId,status:'active',cycle_name:v.name||'Búsqueda laboral',started_at:v.localStart?new Date(v.localStart).toISOString():new Date().toISOString(),timezone_name:Intl.DateTimeFormat().resolvedOptions().timeZone};write('cycles',[c,...rows]);
 if(new URLSearchParams(location.search).has('lost-response'))throw Error('Synthetic lost response');
 return c.id;}export async function closeNetworkingCycle(){throw Error('Close excluded from fixture');}export function adoptConfirmedOwnClose(){}export function reconciledClosedNetworkingContext(){}export async function networkingWriteContext(){return 'fixture';}`);
write('viewCycleRead.ts', `import {read} from './db';export function peekViewCycle(){return undefined;}export async function readViewCycle(){const p=new URLSearchParams(location.search);if(p.has('hold-cycle'))await new Promise(resolve=>window.addEventListener('fixture:release-cycle',resolve,{once:true}));if(p.has('fail-cycle'))throw Error('Synthetic cycle read error');return {cycles:read('cycles',[]),stale:false};}`);
write('networkingPlanNotice.ts', `import {read,write} from './db';export async function readMyNetworkingPlanNotices(){return new Set(read('notices',[]));}export async function requestNetworkingPlanNotice(code){write('notices',[...new Set([...read('notices',[]),code])]);}export async function withdrawNetworkingPlanNotice(code){write('notices',read('notices',[]).filter(v=>v!==code));}`);
write('historyPolicy.ts', `export async function readHistoryPolicy(){
 const now=new Date(),floor=new Date(now.getFullYear(),now.getMonth()-6,1);
 const lastDay=new Date(floor.getFullYear(),floor.getMonth()+1,0).getDate();
 floor.setDate(Math.min(now.getDate(),lastDay));
 return {max_months:6,revision:1,earliest_start:floor.toISOString(),as_of:now.toISOString()};
}`);
write('contactActions.ts', `import {contacts,write,calls} from './db';export const NETWORKING_STATUSES=['Pendiente','Contactado','Agendado','Cita concretada','Agradecimiento enviado'];export const normalizeEmail=v=>v.trim().toLowerCase();export const normalizePhone=v=>v.trim();export const isValidEmail=v=>!v||v.includes('@');export const isValidPhone=()=>true;export const contactToEditorInput=c=>({displayName:c.display_name,company:c.company,role:c.role,networkingStatus:c.networking_status,networkingFocus:true,isHeadhunter:false,emails:[],phones:[],headhunterDomains:[]});export async function updateContactNetworkingStatus(id,status){if(new URLSearchParams(location.search).has('fail-save'))throw Error('Synthetic save failure');const rows=contacts(),c=rows.find(c=>c.id===id),previousStatus=c.networking_status;c.networking_status=status;write('contacts',rows);calls.push({operation:'status',previousStatus,status});return {previousStatus,status};}export async function saveContactFromEditor(v){const id=v.contactId||crypto.randomUUID();write('contacts',[...contacts().filter(c=>c.id!==id),{id,display_name:v.displayName,company:v.company,role:v.role,networking_status:v.networkingStatus,networking_focus:true,is_active:true,is_headhunter:false,contact_emails:[],contact_phones:[],contact_objective_assignments:[]}]);return {contactId:id};}export async function updateContactFlags(){}export async function deactivateContacts(){throw Error('Delete unavailable in fixture');}`);
write('headhunterCompanyActions.ts', `export async function readHeadhunterCompanyMaster(){return [];}`);
write('coachRuleTriggers.ts', `export async function triggerCoachRuleReviewForContacts(){}`);
write('googleSyncAuthorization.ts', `export async function readGoogleOAuthOperationEligibility(){return false;}`);
write('supabaseClient.ts', `export const supabase=null;export const supabaseConfigError='Synthetic preview only';`);
write('entry.tsx', `import React from 'react';import {createRoot} from 'react-dom/client';import {Router,usePathname} from './navigation';import OnboardingLayout from ${imp('app/onboarding/layout.tsx')};import {OnboardingRoutePage} from ${imp('components/OnboardingRoutePage.tsx')};import {OnboardingProvider} from ${imp('components/OnboardingProvider.tsx')};import {ObjectivesPage} from ${imp('components/ObjectivesPage.tsx')};import {ShellChrome} from ${imp('components/ShellChrome.tsx')};import {NetworkingCyclePanel} from ${imp('components/NetworkingCyclePanel.tsx')};import {StartingPointFields} from ${imp('components/StartingPointFields.tsx')};import {onboardingRouteIdFromPathname} from ${imp('lib/onboarding.ts')};import {read,write} from './db';
async function editCycle(original, name) {
 const cycles=read('cycles',[]);
 if(new URLSearchParams(location.search).has('fail-edit')||!cycles.some(row=>row.id===original.id&&row.status==='active'&&row.started_at===original.started_at&&row.cycle_name===original.cycle_name))throw Error('networking_context_stale');
 write('cycles',cycles.map(row=>row.id===original.id?{...row,cycle_name:name}:row));
}
function App(){const path=usePathname();const surface=new URLSearchParams(location.search).get('surface');if(surface==='objectives'||surface==='account')return <OnboardingProvider><ShellChrome>{surface==='objectives'?<ObjectivesPage showOpportunities={false} onEditCycle={editCycle}/>:<section className="panel"><StartingPointFields mode="account"/><NetworkingCyclePanel title="Mis objetivos"/></section>}</ShellChrome></OnboardingProvider>;return path==='/'?<main><h1>Inicio sintético</h1><p>Tour terminado. No se enviaron datos.</p></main>:<OnboardingLayout><OnboardingRoutePage key={path} routeId={onboardingRouteIdFromPathname(path)||'intro'}/></OnboardingLayout>;}createRoot(document.getElementById('root')).render(<Router><App/></Router>);`);

async function main() {
 fs.appendFileSync(path.join(output,'cycleObjectiveActions.ts'), `OBJECTIVE_PRIORITIES.unshift({value:'HIGH',label:'Alta'});OBJECTIVE_PRIORITIES.push({value:'LOW',label:'Baja'});export const objectivePriorityLabel=value=>OBJECTIVE_PRIORITIES.find(v=>v.value===value)?.label;export async function deleteObjective(id){if(new URLSearchParams(location.search).has('fail-archive'))throw Error('SYNTHETIC_DB_ARCHIVE_FAILURE');write('priorities',priorities().map(row=>row.id===id?{...row,is_active:false}:row));}export async function setObjectiveContactAssignments(input){write('priorityLinks',{...read('priorityLinks',{}),[input.objectiveId]:input.contactIds});}`);
 const mocks=['onboardingStore','startingPointActions','cloudData','cycleObjectiveActions','networkingCycles','viewCycleRead','networkingPlanNotice','historyPolicy','contactActions','headhunterCompanyActions','coachRuleTriggers','googleSyncAuthorization','supabaseClient'];
 await new Promise((resolve,reject)=>{
  const compiler=webpack({mode:'development',devtool:false,context:root,entry:path.join(output,'entry.tsx'),output:{path:output,filename:'preview.js'},resolve:{extensions:['.tsx','.ts','.js','.json'],modules:[path.join(root,'node_modules')]},module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:path.join(output,'loader.cjs')}]},plugins:[
   new webpack.NormalModuleReplacementPlugin(/^(next\/navigation)$/,path.join(output,'navigation.tsx')),
   new webpack.NormalModuleReplacementPlugin(/^next\/link$/,path.join(output,'link.tsx')),
   new webpack.DefinePlugin({'process.env':JSON.stringify({NODE_ENV:'development'})}),
   new webpack.NormalModuleReplacementPlugin(/\/(AuthGate|Shell)$/,path.join(output,'gates.tsx')),
   new webpack.NormalModuleReplacementPlugin(/\/WorkspaceState$/,path.join(output,'workspace.tsx')),
   new webpack.NormalModuleReplacementPlugin(/\/(SystemAccess|systemAccess|ActivitySyncButton|InvitationButton)$/,path.join(output,'shell-stubs.tsx')),
   ...mocks.map(name=>new webpack.NormalModuleReplacementPlugin(new RegExp('\\/'+name+'(\\.ts)?$'),path.join(output,name+'.ts')))
  ]});compiler.run((error,stats)=>compiler.close(()=>error||stats.hasErrors()?reject(error||Error(stats.toString({all:false,errors:true}))):resolve()));
 });
 const server=http.createServer((request,response)=>{
  const pathname=new URL(request.url,'http://127.0.0.1').pathname;
  response.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; font-src 'self'");
  if(pathname==='/'){response.setHeader('Content-Type','text/html; charset=utf-8');response.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ONBOARDING-01 · fixture sintético</title><link rel="stylesheet" href="/app/globals.css"><link rel="stylesheet" href="/swiper.css"><div id="root"></div><script src="/preview.js"></script></html>');return;}
  const file=/^\/onboarding\/0[1-4]-[a-z]+\.svg$/.test(pathname)?path.join(root,'public',pathname):pathname==='/preview.js'?path.join(output,'preview.js'):pathname==='/swiper.css'?require.resolve('swiper/css/bundle'): /^\/(styles\/[^/]+\.css|app\/globals\.css)$/.test(pathname)?path.join(root,pathname.slice(1)): /^\/brand\/[a-zA-Z0-9-]+\.(svg|webp)$/.test(pathname)?path.join(root,'public',pathname):null;
  if(!file||!fs.existsSync(file)){response.writeHead(404);response.end();return;}
  response.setHeader('Content-Type',file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':file.endsWith('.svg')?'image/svg+xml':'image/webp');response.end(fs.readFileSync(file));
 });
 server.listen(Number(process.env.PREVIEW_PORT)||0,'127.0.0.1',()=>console.log('SYNTHETIC_PREVIEW http://127.0.0.1:'+server.address().port));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
