"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "./ui/Button";
import { prepareIndustryAudio, readIndustrySound } from "../lib/industryReviewAudio";
import { createLiveIndustryReviewStore } from "../lib/industryReviewLive";
import { industryReviewMarker as marker, wasIndustryReviewOpenedFromHome } from "../lib/industryReviewNavigation";

function LoadingGame() {
  return <div className="industry-review" aria-label="Asignar industrias" aria-busy="true">
    <div className="industry-review-frame"><header className="industry-review-header"><span aria-hidden="true"/><h1>Asignar industrias</h1></header>
      <p role="status">Cargando revisión.</p>
    </div>
  </div>;
}
const Game = dynamic(() => import("./IndustryReviewGame").then(m => m.IndustryReviewGame), {ssr:false, loading: LoadingGame});
type ReviewOrigin = "Inicio" | "Contactos" | "Planificar";

function GameSession({origin, exit, objectives}: {origin:ReviewOrigin;exit:()=>void;objectives:()=>void}) {
  const [store,setStore]=useState<ReturnType<typeof createLiveIndustryReviewStore>|null>(null);
  useEffect(()=>{
    const session=createLiveIndustryReviewStore();
    setStore(session);
    return ()=>session.close();
  },[]);
  return store ? <Game origin={origin} store={store} exit={exit} openObjectives={objectives}/> : <LoadingGame/>;
}

export function IndustryReviewEntry({origin, children, canLaunch=true, showLauncher=true}: {
  origin:ReviewOrigin; children:ReactNode | ((launcher:ReactNode)=>ReactNode); canLaunch?:boolean; showLauncher?:boolean;
}) {
  const router=useRouter();
  const search=useSearchParams();
  const openedHere=useRef(false);
  const launchButton=useRef<HTMLButtonElement>(null);
  const wasPlaying=useRef(false);
  const homeLauncher=useRef<HTMLAnchorElement | null>(null);
  const playing=canLaunch && search.get(marker)==="1";
  useEffect(()=>{
    if(playing && !wasPlaying.current && origin === "Inicio") homeLauncher.current = document.querySelector<HTMLAnchorElement>(".gam-priority-pill[href]");
    if(wasPlaying.current && !playing) (launchButton.current ?? homeLauncher.current)?.focus();
    wasPlaying.current=playing;
  },[playing, origin]);
  function launch(){
    if (readIndustrySound()) prepareIndustryAudio();
    const url=new URL(window.location.href);
    url.searchParams.set(marker,"1");
    openedHere.current=true;
    window.history.pushState(null,"",url);
  }
  function exit(){
    if(openedHere.current || (origin === "Inicio" && wasIndustryReviewOpenedFromHome())){
      openedHere.current=false;window.history.back();return;
    }
    const url=new URL(window.location.href);
    url.searchParams.delete(marker);
    window.history.replaceState(null,"",url);
  }
  const inlineLauncher = typeof children === "function";
  const launcher = canLaunch && showLauncher ? <Button ref={launchButton} onClick={launch}
    icon={inlineLauncher ? "assignIndustries" : undefined} className={inlineLauncher ? "industry-review-panel-button" : undefined}>Asignar industrias</Button> : null;
  return <>
    <div inert={playing || undefined} aria-hidden={playing || undefined}>
      {inlineLauncher ? children(launcher) : <>
        {launcher && <div className="industry-review-launch">{launcher}</div>}
        {children}
      </>}
    </div>
    {playing && <GameSession origin={origin} exit={exit} objectives={()=>router.push("/objetivos")}/>}
  </>;
}
