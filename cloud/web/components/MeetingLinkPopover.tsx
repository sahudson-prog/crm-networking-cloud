"use client";
import {useId,useLayoutEffect,useRef,type ReactNode} from "react";
import {Button} from "./ui/Button";

// A native dialog keeps focus inside the open popover, even inside the manager dialog.
export function MeetingLinkPopover({anchor,title,close,children}:{anchor:HTMLElement;title:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null),titleId=useId();
 useLayoutEffect(()=>{const node=ref.current;if(!node)return;
  node.showModal();
  const place=()=>{const a=anchor.getBoundingClientRect(),gap=6,pad=10;
   const mobile=window.innerWidth<=480,w=node.offsetWidth,h=node.offsetHeight;
   node.style.left=(mobile?(innerWidth-w)/2:Math.max(pad,Math.min(innerWidth-w-pad,a.left)))+"px";
   node.style.top=(mobile?Math.max(pad,innerHeight-h-pad):Math.max(pad,Math.min(innerHeight-h-pad,a.bottom+gap+h<=innerHeight-pad?a.bottom+gap:a.top-h-gap)))+"px";
  };
  place();const observer=new ResizeObserver(place);observer.observe(node);window.addEventListener("resize",place);
  return ()=>{observer.disconnect();window.removeEventListener("resize",place);node.close();if(anchor.isConnected)anchor.focus({preventScroll:true});};
 },[anchor]);
 return <dialog ref={ref} className="mm-pop" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();e.stopPropagation();close();}}
 onClick={e=>{if(e.target!==ref.current)return;const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();}}>
 <header><strong id={titleId}>{title}</strong><Button square tone="ghost" icon="close" aria-label="Cerrar" onClick={close}/></header>
 {children}</dialog>;
}
export function MeetingIdentity({name,company,children,href}:{name:string;company?:string|null;href?:string;children?:ReactNode}){
 const initials=name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("");
 return <><span className="mm-avatar" aria-hidden="true">{initials}</span><div className="mm-person"><div className="mm-person-name">
 {href?<a className="mm-name" href={href} title={name}>{name}</a>:<span className="mm-name">{name}</span>}{children}</div>{company&&<small>{company}</small>}</div></>;
}
