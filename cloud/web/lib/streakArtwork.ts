const start = {id:"initial",label:"Sin cafés",src:"/gamification/racha-arranque.webp"} as const;
const unknown = {id:"unknown",label:"Error de lectura",src:null} as const;
const levels = [
  {id:"arranque",label:"En arranque",src:"/gamification/racha-arranque.webp"},
  {id:"nivel-1",label:"Nivel 1",src:"/gamification/racha-nivel-1.webp"},
  {id:"nivel-2",label:"Nivel 2",src:"/gamification/racha-nivel-2.webp"},
  {id:"nivel-3",label:"Nivel 3",src:"/gamification/racha-nivel-3.webp"},
  {id:"nuclear",label:"Nivel nuclear",src:"/gamification/racha-nuclear.webp"},
] as const;

function levelIndex(average:number) {
  return average<1?0:average<2?1:average<3?2:average<5?3:4;
}

export function streakArtwork(initial:boolean,average:number|null) {
  if(initial)return start;
  if(average===null||!Number.isFinite(average)||average<0)return unknown;
  return levels[levelIndex(average)];
}

const oneDecimal = new Intl.NumberFormat("es-CL",{minimumFractionDigits:1,maximumFractionDigits:1});
const twoDecimals = new Intl.NumberFormat("es-CL",{minimumFractionDigits:1,maximumFractionDigits:2});

export function displayStreakAverage(average:number) {
  // Only add precision when the normal display would cross an artwork threshold.
  if(levelIndex(Math.round(average*10)/10)!==levelIndex(average))return twoDecimals.format(Math.floor(average*100)/100);
  return oneDecimal.format(average);
}