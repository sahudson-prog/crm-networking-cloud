import { devOrigin, prodOrigin } from "./sharedCalendarEnvironment.ts";

const productionAppOrigin = "https://coffeecito.cl";
type PlanningOmissionMode = "dev" | "prod" | "local";

/** Deploy-time selection only. The authenticated client and owner RLS still authorize each request. */
export function planningOmissionRuntime(input: {
  buildMode?: string;
  vercelEnvironment?: string;
  supabaseOrigin?: string;
  appOrigin?: string;
  devOptIn?: string;
  prodOptIn?: string;
}): PlanningOmissionMode {
  const devEnabled = input.devOptIn === "1";
  const prodEnabled = input.prodOptIn === "1";
  if (devEnabled && prodEnabled) return "local";
  if (devEnabled && input.buildMode === "development" && input.supabaseOrigin === devOrigin) return "dev";
  if (prodEnabled && input.buildMode === "production" && input.vercelEnvironment === "production"
    && input.supabaseOrigin === prodOrigin && input.appOrigin === productionAppOrigin) return "prod";
  return "local";
}
