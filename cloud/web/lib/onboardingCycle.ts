import { suggestedName } from "./networkingCycleModel.ts";
import { cycleStartFromDate, localDateTimeValue } from "./networkingCycleTime.ts";
import type { NetworkingCycle, startNetworkingCycle } from "./networkingCycles.ts";

type Cycle = Pick<NetworkingCycle, "status" | "closed_at" | "start_request_id" | "started_at">;
type Start = Parameters<typeof startNetworkingCycle>[0];

export function createOnboardingCycleFlow(
  read: (requestId?: string) => Promise<Cycle[]>,
  policy: (zone: string) => Promise<{ earliest_start: string }>,
  start: (input: Start) => Promise<string>
) {
  let attempt: Start | undefined;
  return async function ensureCycle() {
    const cycles = await read(attempt?.requestId);
    const active = cycles.find(cycle => cycle.status === "active");
    if (active) {
      if (!active.started_at) throw new Error("El proceso activo no tiene fecha. Salta el tour y completa la fecha en Objetivos.");
      return;
    }
    if (attempt && cycles.some(cycle => cycle.start_request_id === attempt?.requestId)) {
      throw new Error("El proceso iniciado ya se cerró. Actualiza la página para revisar tu búsqueda.");
    }
    if (!attempt) {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const { earliest_start } = await policy(zone);
      const lower = cycles.reduce((limit, cycle) =>
        cycle.closed_at && Date.parse(cycle.closed_at) > Date.parse(limit) ? cycle.closed_at : limit, earliest_start);
      const now = new Date();
      const day = localDateTimeValue(now, zone).slice(0, 10);
      const { localStart, repeatedTimeChoice } = cycleStartFromDate(day, zone, lower, now.getTime());
      attempt = { requestId: crypto.randomUUID(), name: suggestedName(now), localStart,
        repeatedTimeChoice, resetStatus: false, clearFocus: false };
    }
    // Keep the exact payload for a retry, including the local instant and request ID.
    await start(attempt);
    const confirmed = await read(attempt.requestId);
    if (!confirmed.some(cycle => cycle.status === "active" && cycle.started_at && cycle.start_request_id === attempt?.requestId)) {
      throw new Error("No pudimos confirmar el inicio de la búsqueda. Vuelve a intentarlo.");
    }
  };
}
