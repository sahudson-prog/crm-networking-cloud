import { reportReadFailure } from "./readDiagnostics.ts";

export const priorityText = {
  saved: "Prioridad guardada.",
  archived: "Prioridad archivada.",
  linked: "Vínculos actualizados."
} as const;

const retry = {
  load: "No pudimos cargar las prioridades. Intenta de nuevo.",
  save: "No pudimos guardar la prioridad. Intenta de nuevo.",
  archive: "No pudimos archivar la prioridad. Intenta de nuevo.",
  loadLinks: "No pudimos cargar los vínculos. Intenta de nuevo.",
  saveLinks: "No pudimos actualizar los vínculos. Intenta de nuevo."
} as const;

export function priorityError(action: keyof typeof retry, error: unknown): string {
  const detail = error && typeof error === "object" && "message" in error && typeof error.message === "string"
    ? error.message : "";
  reportReadFailure(`priorities.${action}`, error);
  if (detail.includes("networking_context_stale") || detail.includes("networking_cycle_required")
    || detail.includes("objective_not_in_active_cycle")) {
    return "Tu proceso cambió. Actualiza la página antes de continuar.";
  }
  if (action === "save" && detail.includes("uq_objectives_user_type_normalized_active")) {
    return "Ya existe un objetivo activo con ese nombre y tipo.";
  }
  return retry[action];
}
