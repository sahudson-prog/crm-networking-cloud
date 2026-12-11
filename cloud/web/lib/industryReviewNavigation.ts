import type { MouseEvent } from "react";
import { prepareIndustryAudio, readIndustrySound } from "./industryReviewAudio";

export const industryReviewMarker = "asignarIndustrias";
export const industryReviewHomeHref = "/?" + industryReviewMarker + "=1";
const homeLaunchState = "industryReviewFromHome";

export function openIndustryReviewFromHome(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  // Keep native link behavior outside the actual Home route (e.g. a standalone fixture).
  const url = new URL(window.location.href);
  if (url.pathname !== "/") return;
  event.preventDefault();
  if (url.searchParams.get(industryReviewMarker) === "1") return;
  if (readIndustrySound()) prepareIndustryAudio();
  url.searchParams.set(industryReviewMarker, "1");
  window.history.pushState({ [homeLaunchState]: true }, "", url);
}

export function wasIndustryReviewOpenedFromHome() {
  return window.history.state?.[homeLaunchState] === true;
}
