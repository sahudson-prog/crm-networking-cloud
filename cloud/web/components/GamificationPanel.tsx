"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import Link from "next/link";
import {createPortal} from "react-dom";
import * as Popover from "@radix-ui/react-popover";
import {Swiper,SwiperSlide} from "swiper/react";
import {A11y,Autoplay} from "swiper/modules";
import {CircleHelp,CircleCheck,Check,BriefcaseBusiness,UserCheck,Users,MessageCircle,ChartColumnIncreasing} from "lucide-react";
import type {FirstCoffeeHistory} from "../lib/trackingModel";
import {InteractionEditorDialog} from "./InteractionEditorDialog";
import {CoffeeQuestionIcon, CoffeeAppointmentPicker} from "./ContactCoffeeDate";
import {Icon} from "./ui/Icon";
import {HelpTooltip} from "./ui/HelpTooltip";
import {Panel} from "./ui/Panel";
import {Button} from "./ui/Button";
import {useHomeCarousel} from "./useHomeCarousel";
import {industryReviewHomeHref, openIndustryReviewFromHome} from "../lib/industryReviewNavigation";
import {selectedGoalId,type Goal,type GamificationModel} from "../lib/gamificationModel";

function WeeklyGoals({goals,carousel,selected,setSelected,projectedWithoutAppointment,coffeeHistory,zone}:{goals:Goal[];carousel:ReturnType<typeof useHomeCarousel>;selected:Goal["id"];setSelected:(id:Goal["id"])=>void;projectedWithoutAppointment:CoffeeListContact[];coffeeHistory:FirstCoffeeHistory|null;zone:string}) {
  const id=useId();
  const active=selectedGoalId(selected,goals),identity=goals.map(g=>g.id).join("|");
  useEffect(()=>{setSelected(active as Goal["id"]);},[active]);
  return <section className="panel gam-goals" aria-labelledby={id}
    onPointerEnter={e=>{if(e.pointerType==="mouse")carousel.hover(true);}} onPointerLeave={()=>carousel.hover(false)}
    onFocusCapture={()=>carousel.focus(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))carousel.focus(false);}}
    onKeyDown={e=>{if(e.currentTarget.contains(e.target as Node)&&(e.key==="ArrowLeft"||e.key==="ArrowRight")){e.preventDefault();carousel.select((goals.findIndex(g=>g.id===active)+(e.key==="ArrowLeft"?-1:1)+goals.length)%goals.length);}}}>
    <div className="panel-header"><h2 id={id} className="panel-title"><Icon name="target"/>Metas de la semana</h2></div>
    <div role="region" aria-roledescription="carrusel" aria-label="Metas semanales">
      <Swiper key={identity} modules={[A11y,Autoplay]} slidesPerView={1} loop speed={carousel.reduced?0:280} initialSlide={goals.findIndex(g=>g.id===active)}
        simulateTouch grabCursor threshold={8} preventClicks preventClicksPropagation
        autoplay={{enabled:false,delay:7000,disableOnInteraction:true}}
        onSwiper={carousel.bind} onSlideChange={s=>setSelected(goals[s.realIndex]?.id??goals[0].id)}
        onSliderFirstMove={carousel.manual} onTransitionEnd={carousel.sync}
        a11y={{enabled:true,wrapperLiveRegion:false,slideLabelMessage:"Meta {{index}} de {{slidesLength}}"}}>
        {goals.map(goal=><SwiperSlide key={goal.id}><div className="gam-goal" aria-hidden={goal.id!==active} inert={goal.id!==active}>
          <div className="gam-goal-heading"><h3><Icon name={goal.id==="realized"?"coffee":goal.id==="projected"?"calendar":"tag"}/>{goal.id==="realized"?<HelpTooltip text="Solo cuentan cafés con una cita válida ya pasada.">{goal.title}</HelpTooltip>:goal.title}</h3>
            {goal.completed?<span className="gam-complete"><CircleCheck aria-hidden="true"/>¡Meta cumplida!</span>:null}
          </div>
          <p>{goal.id==="projected"?"Para la próxima semana":goal.id==="realized"?"Esta semana":"de tus contactos ya contactados"}</p>
          <div className="gam-progress-row"><div className="gam-progress" role="progressbar" aria-label={goal.title} aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={goal.metric.value===null?undefined:Math.min(goal.target,goal.metric.value)} aria-valuetext={goalDisplayText(goal)}><span style={{width:`${goal.progress}%`}}/></div>{goal.id==="projected"?<div className="gam-projected-followup"><div className="gam-projected-pill swiper-no-swiping"><CoffeeWithoutAppointmentPill contacts={projectedWithoutAppointment} zone={zone} history={coffeeHistory} context="projected" onOpen={carousel.manual}/></div><strong>{goalDisplayText(goal)}</strong></div>:<strong>{goalDisplayText(goal)}</strong>}</div>
        </div></SwiperSlide>)}
      </Swiper>
    </div>
    <div className="gam-dots">{goals.map((g,i)=><button key={g.id} type="button" aria-label={`Ver meta: ${g.title}`} aria-current={g.id===active?"true":undefined} onClick={()=>carousel.select(i)}><span/></button>)}</div>
  </section>;
}

export function goalDisplayText(goal:Goal) {
  if(goal.metric.value!==null)return goal.text;
  if(goal.metric.reason==="read_failed")return "No pudimos actualizar esta meta";
  if(goal.metric.reason==="Sin contactos para evaluar")return goal.metric.reason;
  return goal.id==="projected"?"Revisa las fechas de tus próximas citas":"No pudimos actualizar esta meta";
}
function StreakIcon({temporal:t}:{temporal:GamificationModel["temporal"]}) {
  const [open,setOpen]=useState(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const trigger=useRef<HTMLButtonElement>(null),content=useRef<HTMLDivElement>(null);
  const level=t.initial?"empty":t.level;
  const levelLabel=level==="fire"?"Nivel 1":level==="rocket"?"Nivel 2":level==="radiation"?"Nivel nuclear!":level==="unknown"?"Error de lectura":"Sin cafés";
  const message=t.average===null?"No pudimos actualizar tus cafés. Reintenta la lectura.":`${new Intl.NumberFormat("es-CL",{minimumFractionDigits:1,maximumFractionDigits:1}).format(t.average)} cafés por semana · ${t.averageDays<28?`últimos ${new Intl.NumberFormat("es-CL",{maximumFractionDigits:1}).format(t.averageDays)} días disponibles`:"últimos 28 días"}`;
  function cancelClose(){if(timer.current)clearTimeout(timer.current);}
  function show(){cancelClose();setOpen(true);}
  function leave(){cancelClose();timer.current=setTimeout(()=>{if(!trigger.current?.matches(":focus-visible")&&!content.current?.contains(document.activeElement))setOpen(false);},140);}
  useEffect(()=>()=>cancelClose(),[]);
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild><button ref={trigger} type="button" className={`gam-level-trigger level-${level}`} aria-label="Consultar promedio semanal de cafés"
      onClick={e=>{e.preventDefault();show();}} onPointerEnter={e=>{if(e.pointerType==="mouse")show();}} onPointerLeave={leave} onFocus={e=>{if(e.currentTarget.matches(":focus-visible"))show();}}
      onBlur={e=>{if(!content.current?.contains(e.relatedTarget))setOpen(false);}}>
      {level==="unknown"?<CircleHelp className="gam-level" aria-hidden="true"/>:<img className="gam-level" src={`/gamification/${level}.svg`} width={64} height={64} alt=""/>}
      <span className="gam-level-label">{levelLabel}</span>
    </button></Popover.Trigger>
    <Popover.Portal><Popover.Content ref={content} className="gam-average-popover" side="top" align="center" sideOffset={8} collisionPadding={12} avoidCollisions
      aria-label="Promedio de cafés" onOpenAutoFocus={e=>e.preventDefault()} onCloseAutoFocus={e=>e.preventDefault()}
      onPointerEnter={cancelClose} onPointerLeave={leave} onFocusCapture={cancelClose} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==trigger.current)setOpen(false);}}>
      {message}<br/><small>La racha y el promedio cuentan solo cafés con una cita válida ya pasada.</small><Popover.Arrow className="gam-popover-arrow"/>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
const statHelp:Partial<Record<string,string>>={coffees:"Contactos con café concretado o agradecimiento enviado",processes:"Oportunidades en etapas en proceso u oferta recibida"};
const routeIcons=[BriefcaseBusiness,UserCheck,Users,MessageCircle,BriefcaseBusiness];
const statIcons=[null,Users,null,BriefcaseBusiness];
type CoffeeListContact=NonNullable<GamificationModel["coffeesWithoutAppointment"]>[number];
function coffeeListInitials(name:string) {
  return name.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]??"").join("").toLocaleUpperCase("es")||"?";
}

function CoffeeWithoutAppointmentPill({contacts,zone,history,context="completed",onOpen}:{contacts:GamificationModel["coffeesWithoutAppointment"];zone:string;history:FirstCoffeeHistory|null;context?:"completed"|"projected";onOpen?:()=>void}) {
  const [showAll,setShowAll]=useState(false),[open,setOpen]=useState(false);
  const [selected,setSelected]=useState<CoffeeListContact|null>(null);
  const [creating,setCreating]=useState<boolean>(false);
  const heading=useRef<HTMLElement>(null),list=useRef<HTMLUListElement>(null),scrollTop=useRef(0);
  const sorted=(contacts??[]).slice().sort((a,b)=>a.name.localeCompare(b.name,"es"));
  const label=`${new Intl.NumberFormat("es-CL").format(sorted.length)} ${sorted.length===1?"café sin cita":"cafés sin cita"}`;
  const hasSelection=Boolean(selected);
  useEffect(()=>{
    if(!open||creating)return;
    if(!hasSelection&&list.current)list.current.scrollTop=scrollTop.current;
    heading.current?.focus({preventScroll:true});
  },[open,hasSelection,creating]);
  if(!sorted.length&&!open)return null;
  function close(next:boolean){
    if(next)onOpen?.();setOpen(next);
    if(!next){setShowAll(false);setSelected(null);scrollTop.current=0;}
  }
  function back(){setSelected(null);}
  return <><Popover.Root open={open&&!creating} onOpenChange={close}>
    <Popover.Trigger asChild><button type="button" className="gam-priority-pill gam-no-appointment-pill"><CoffeeQuestionIcon size={14}/><span className="gam-priority-label">{label}</span><span className="gam-priority-arrow" aria-hidden="true">›</span></button></Popover.Trigger>
    <Popover.Portal><Popover.Content aria-label={selected?`Elegir cita para ${selected.name}`:label} className="coffee-date-options gam-coffee-list"
      sideOffset={6} collisionPadding={12}
      onOpenAutoFocus={e=>{e.preventDefault();heading.current?.focus({preventScroll:true});}}
      onCloseAutoFocus={e=>{if(creating)e.preventDefault();}}
      onEscapeKeyDown={e=>{if(selected){e.preventDefault();back();}}}>
      <strong ref={heading} tabIndex={-1}>{selected?"Elegir cita":label}</strong>
      {selected?<>
        <div className="gam-coffee-picker-header">
          <button type="button" className="gam-coffee-menu-action" onClick={back}>‹ Volver a contactos</button>
          <div className="gam-coffee-person"><span className="gam-coffee-avatar" aria-hidden="true">{coffeeListInitials(selected.name)}</span><span>{selected.name}</span></div>
        </div>
        <CoffeeAppointmentPicker key={selected.id} contact={{id:selected.id,display_name:selected.name}} status={selected.status} history={history}
          zone={zone} onSaved={back} onCreate={()=>setCreating(true)} onOpenManager={()=>close(false)}/>
      </>:<>
        {sorted.length?<><p>{context==="projected"?"Contactos agendados que todavía no tienen una cita vinculada.":"El café está registrado, pero no tiene una cita que lo respalde. Por eso no entra en la racha, el promedio ni el gráfico."}</p>
          <ul className="gam-coffee-contacts" ref={list} onScroll={e=>{scrollTop.current=e.currentTarget.scrollTop;}}>
            {(showAll?sorted:sorted.slice(0,3)).map(item=><li key={item.id}>
              <div className="gam-coffee-person"><span className="gam-coffee-avatar" aria-hidden="true">{coffeeListInitials(item.name)}</span>
                <div className="gam-coffee-contact"><Link prefetch={false} href={`/contactos?contactId=${encodeURIComponent(item.id)}`}>{item.name}</Link><small>{item.status}</small></div>
              </div>
              <button type="button" className="gam-coffee-menu-action" aria-label={`Elegir cita para ${item.name}`} onClick={()=>setSelected(item)}>Elegir cita <span aria-hidden="true">›</span></button>
            </li>)}
          </ul>
          {!showAll&&sorted.length>3?<button className="gam-coffee-menu-action gam-coffee-show-all" type="button" onClick={()=>setShowAll(true)}>Ver los {sorted.length}</button>:null}
        </>:<p>Ya no quedan cafés sin cita.</p>}
      </>}
    </Popover.Content></Popover.Portal>
  </Popover.Root>{creating&&selected?createPortal(<InteractionEditorDialog contact={{id:selected.id,display_name:selected.name}} coffeePreset open
    onClose={()=>{setCreating(false);back();}}/>,document.body):null}</>;
}


function PrioritiesPill({count}:{count:number|null}) {
  if (count === null) return null;
  if (count === 0) return <p className="gam-priority-pill is-complete"><Icon name="assignIndustries"/><span className="gam-priority-label">Todo priorizado</span><Icon name="check"/></p>;
  const formatted=new Intl.NumberFormat("es-CL").format(count);
  return <a className="gam-priority-pill" href={industryReviewHomeHref} onClick={openIndustryReviewFromHome}
    aria-label={formatted + (count===1?" contacto por priorizar. ":" contactos por priorizar. ")+"Abrir Asignar industrias"}>
    <Icon name="assignIndustries"/><span className="gam-priority-label">{formatted} por priorizar</span><span className="gam-priority-arrow" aria-hidden="true">›</span>
  </a>;
}
type Props={coffeeHistory?:FirstCoffeeHistory|null;projectedWithoutAppointment?:CoffeeListContact[];model:GamificationModel|null;industryPendingCount?:number|null;loading?:boolean;routeLoading?:boolean;goalsLoading?:boolean;error?:boolean;onRetry?:()=>void;children?:ReactNode};
export function GamificationPanel({coffeeHistory=null,projectedWithoutAppointment=[],model,industryPendingCount=null,loading=false,routeLoading=false,goalsLoading=false,error=false,onRetry,children}:Props) {
  const id=useId();
  const carousel=useHomeCarousel(Boolean(model)&&!loading);
  const [selected,setSelected]=useState<Goal["id"]>("realized");
  if(!model&&loading)return <>
    <div className="gam-route-block" aria-busy="true">
      <section className="panel gam-route gam-loading-route" aria-label="Cargando avances">
        <span className="sr-only" role="status">Cargando Inicio</span>
        <div className="gam-loading-heading gam-placeholder" aria-hidden="true"/>
        <div className="gam-loading-summary gam-placeholder" aria-hidden="true"/>
      </section>
    </div>
    <div className="gamification" aria-busy="true">
      <section className="panel gam-goals" aria-label="Metas de la semana">
        <div className="panel-header"><h2 className="panel-title"><Icon name="target"/>Metas de la semana</h2></div>
        <div className="gam-loading-goal gam-placeholder" aria-hidden="true"/>
      </section>
      <section className="gam-streak" aria-label="Racha de networking">
        <span className="gam-loading-icon gam-placeholder" aria-hidden="true"/>
        <div><h2>Racha de networking</h2><div className="gam-loading-line gam-placeholder" aria-hidden="true"/></div>
        <span className="gam-loading-value gam-placeholder" aria-hidden="true"/>
      </section>
    </div>{children}
  </>;
  if(!model)return <>
    <div className="gam-route-block"><Panel title="Tu networking"><p role="status">No pudimos verificar tus avances.</p><Button onClick={onRetry}>Reintentar</Button></Panel></div>{children}
  </>;
  const t=model.temporal,complete=model.route?.every(m=>m.done);
  const doneCount=model.route?.filter(m=>m.done).length??0;
  return <>
    {routeLoading?<div className="gam-route-block" aria-busy="true"><section className="panel gam-route gam-loading-route" aria-label="Cargando avances"><div className="gam-loading-heading gam-placeholder" aria-hidden="true"/><div className="gam-loading-summary gam-placeholder" aria-hidden="true"/></section></div>:<div className="gam-route-block"><Panel title={!model.route?"Tu networking":complete?"Tu networking en cifras":"Ruta de inicio"} icon={complete?<ChartColumnIncreasing aria-hidden="true"/>:<Icon name="target"/>} className={`gam-route${model.route&&!complete?" has-route-count":""}`}>
      {!model.route?<p className="empty-value">No pudimos verificar todos los hitos. <Button onClick={onRetry}>Reintentar</Button></p>:complete?<div className="gam-statistics">{model.metrics.filter(stat=>stat.id!=="interviews").map((stat,i)=>{const StatIcon=statIcons[i],help=statHelp[stat.id];return <div className={`gam-stat ${stat.id==="coffees"?"gam-stat-coffees":""}`} key={stat.id}><span className="gam-stat-icon">{StatIcon?<StatIcon aria-hidden="true"/>:<Icon name={i===0?"tag":"coffee"}/>}</span><div><strong>{stat.metric.value??"—"}</strong>{help?<HelpTooltip text={help} floating>{stat.title}</HelpTooltip>:<span>{stat.title}</span>}{stat.metric.value===null?<small>No disponible</small>:null}</div>{stat.id==="priorities"?<PrioritiesPill count={industryPendingCount}/>:stat.id==="coffees"?<CoffeeWithoutAppointmentPill contacts={model.coffeesWithoutAppointment} zone={model.zone} history={coffeeHistory}/>:null}</div>;})}</div>:<>
        <span className="gam-route-count">{doneCount} de 5 completados</span>
        <ol className="gam-tiles" aria-label="Ruta de inicio">{model.route.map((m,i)=>{const ItemIcon=routeIcons[i];const content=<>
          {m.done?<CircleCheck className="gam-tile-check" aria-hidden="true"/>:null}<ItemIcon className="gam-tile-icon" aria-hidden="true"/><strong>{m.title}</strong><span className="gam-tile-action">{m.done?<><Check aria-hidden="true"/>Listo</>:"Ir →"}</span>
        </>;return <li key={m.id}>{m.done?<div className="gam-tile is-done">{content}</div>:<Link href={m.href} className="gam-tile" aria-label={`${m.title}: Ir`}>{content}</Link>}</li>;})}</ol>
      </>}
    </Panel></div>}
    <div className="gamification" aria-label="Networking personal" aria-busy={loading}>
      {goalsLoading?<section className="panel gam-goals" aria-busy="true" aria-label="Metas de la semana"><div className="panel-header"><h2 className="panel-title"><Icon name="target"/>Metas de la semana</h2></div><div className="gam-loading-goal gam-placeholder" aria-hidden="true"/></section>:<WeeklyGoals goals={model.goals} carousel={carousel} selected={selected} setSelected={setSelected} projectedWithoutAppointment={projectedWithoutAppointment} coffeeHistory={coffeeHistory} zone={model.zone}/>}
      <section className="gam-streak" aria-labelledby={id}>
        <StreakIcon temporal={t}/><div><h2 id={id}>Racha de networking</h2><p>{t.streak.value===null?"No pudimos actualizar tus cafés":t.initial?"Concreta tu primer café para empezar tu racha":`${t.streak.value} ${t.streak.value===1?"semana seguida":"semanas seguidas"} con al menos 1 café`}</p></div>
        <strong className="gam-streak-value" aria-label="Semanas de racha">{t.streak.value??"—"}</strong>
      </section>
      {error?<p role="alert" className="gam-error">Algunos datos no están disponibles. <Button onClick={onRetry}>Reintentar</Button></p>:null}
    </div>
    {children}
  </>;
}
