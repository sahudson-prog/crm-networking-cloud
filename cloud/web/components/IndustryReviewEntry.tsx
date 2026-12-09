"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "./ui/Button";
import { prepareIndustryAudio, readIndustrySound } from "../lib/industryReviewAudio";
import { createLiveIndustryReviewStore, industryReviewEnabled } from "../lib/industryReviewLive";

const Game = dynamic(() => import("./IndustryReviewGame").then(m => m.IndustryReviewGame), {ssr:false});
const marker = "asignarIndustrias";

function GameSession({origin, exit, objectives}: {origin:"Contactos"|"Planificar";exit:()=>void;objectives:()=>void}) {
  const [store,setStore]=useState<ReturnType<typeof createLiveIndustryReviewStore>|null>(null);
  useEffect(()=>{
    const session=createLiveIndustryReviewStore();
    setStore(session);
    return ()=>session.close();
  },[]);
  return store ? <Game origin={origin} store={store} exit={exit} openObjectives={objectives}/> : null;
}

export function IndustryReviewEntry({origin, children, canLaunch=true}: {
  origin:"Contactos"|"Planificar"; children:ReactNode; canLaunch?:boolean;
}) {
  const router=useRouter();
  const search=useSearchParams();
  const openedHere=useRef(false);
  const launchButton=useRef<HTMLButtonElement>(null);
  const wasPlaying=useRef(false);
  const playing=industryReviewEnabled && canLaunch && search.get(marker)==="1";
  useEffect(()=>{
    if(wasPlaying.current && !playing) launchButton.current?.focus();
    wasPlaying.current=playing;
  },[playing]);
  function launch(){
    if (readIndustrySound()) prepareIndustryAudio();
    const url=new URL(window.location.href);
    url.searchParams.set(marker,"1");
    openedHere.current=true;
    window.history.pushState(null,"",url);
  }
  function exit(){
    if(openedHere.current){
      openedHere.current=false;window.history.back();return;
    }
    const url=new URL(window.location.href);
    url.searchParams.delete(marker);
    window.history.replaceState(null,"",url);
  }
  if (!industryReviewEnabled) return <>{children}</>;
  return <>
    <div inert={playing || undefined} aria-hidden={playing || undefined}>
      {canLaunch && <div className="industry-review-launch"><Button ref={launchButton} onClick={launch}>Asignar industrias</Button></div>}
      {children}
    </div>
    {playing && <GameSession origin={origin} exit={exit} objectives={()=>router.push("/objetivos")}/>}
  </>;
}
