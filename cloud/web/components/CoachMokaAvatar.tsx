import { useId } from "react";

/** Decorative art. The Coach trigger provides the accessible button name. */
export function CoachMokaAvatar() {
  const id = "coach-moka-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const fill = (name: string) => "url(#" + id + "-" + name + ")";
  return (
    <svg className="coach-moka-svg" viewBox="0 0 104 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "-body"} x1="22%" y1="10%" x2="85%" y2="95%">
          <stop offset="0" stopColor="#fff5df" />
          <stop offset=".36" stopColor="#dbd7c8" />
          <stop offset=".72" stopColor="#a3a6a0" />
          <stop offset="1" stopColor="#6e7775" />
        </linearGradient>
        <linearGradient id={id + "-center"} x1="6%" y1="12%" x2="86%" y2="87%">
          <stop offset="0" stopColor="#f5f0de" />
          <stop offset=".48" stopColor="#e8e3d4" />
          <stop offset=".76" stopColor="#bec3bd" />
          <stop offset="1" stopColor="#a4ada7" />
        </linearGradient>
        <linearGradient id={id + "-left"} x1="12%" y1="0" x2="80%" y2="100%">
          <stop offset="0" stopColor="#c8c6b7" />
          <stop offset=".34" stopColor="#f5efda" />
          <stop offset=".63" stopColor="#b3b9b4" />
          <stop offset="1" stopColor="#8a9490" />
        </linearGradient>
        <linearGradient id={id + "-lid"} x1="18%" y1="0" x2="90%" y2="100%">
          <stop offset="0" stopColor="#fff9eb" />
          <stop offset=".49" stopColor="#dddaca" />
          <stop offset="1" stopColor="#959b93" />
        </linearGradient>
        <linearGradient id={id + "-espresso"} x1="0" y1="0" x2="95%" y2="100%">
          <stop offset="0" stopColor="#594235" />
          <stop offset=".42" stopColor="#30231e" />
          <stop offset="1" stopColor="#1f1917" />
        </linearGradient>
        <radialGradient id={id + "-shadow"}>
          <stop offset="0" stopColor="#392e23" stopOpacity=".27" />
          <stop offset="1" stopColor="#392e23" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="52" cy="111" rx="43" ry="7" fill={fill("shadow")} />
      <path d="M77 45C87 35 97 38 98 49c1 11 .5 24-4 33-3 5-7 7-12 5l-2-7c3 1 5 0 7-4 3-7 4-17 3-25 0-4-4-5-9-1Z" fill={fill("espresso")} stroke="#29201b" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M83 43c7-4 11-2 12 4 1 7 1 16-1 23" fill="none" stroke="#826659" strokeOpacity=".7" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M27 81h46l6 14 3 10-10 5H32l-12-6 3-10Z" fill={fill("body")} stroke="#656d69" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M36 81h28l6 19-5 8H39l-5-8Z" fill={fill("center")} />
      <path d="M21 103l13-4h36l11 5-11 6H32Z" fill="#68736f" opacity=".54" />
      <path d="M34 99h36M40 109h26" stroke="#f8edda" strokeOpacity=".65" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M12 36l16 3 9-4h38l6 8-3 30-7 10H29l-9-10-3-25-7-8-1-4Z" fill={fill("body")} stroke="#5e6863" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 37l22 7 4 30-7 8-8-9-3-25Z" fill={fill("left")} />
      <path d="M32 44h33l4 31-8 7H38l-3-8Z" fill={fill("center")} />
      <path d="M65 43l15-2-3 31-7 10-10 1 8-9Z" fill="#8d9992" opacity=".8" />
      <path d="M32 45l3 29 3 8M65 45l3 29-7 8" fill="none" stroke="#fff7e7" strokeOpacity=".68" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M26 36l11-8 12-3 15 2 13 6 6 7-9 4H30l-15-7Z" fill={fill("lid")} stroke="#69716a" strokeWidth="1.45" strokeLinejoin="round" />
      <path d="M26 35l17-7 9-1 11 2 11 5-10 4H38Z" fill="#fcf5e3" opacity=".9" />
      <path d="M33 43h41l8-3M12 37l18 5M30 83h41" fill="none" stroke="#fcf0d9" strokeOpacity=".65" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M44 26l3-6c-2-2-1-4 2-5 3-.9 7-.8 9 .4 2 1 2 3 .1 4.7l3 6c-4 3-13 3-17-.1Z" fill={fill("espresso")} stroke="#30241e" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M48 17c3-1 6-1 9 0" stroke="#8e7261" strokeWidth="1.5" strokeLinecap="round" />
      <g fill="#30241f">
        <circle cx="43" cy="58" r="3.3" />
        <circle cx="58" cy="58" r="3.3" />
        <path d="M45 66c2.4 3.2 8.1 3.2 10.5 0" stroke="#30241f" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      </g>
      <path d="M24 64l1 7m48-17-.8 10" stroke="#ffffff" strokeOpacity=".39" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}
