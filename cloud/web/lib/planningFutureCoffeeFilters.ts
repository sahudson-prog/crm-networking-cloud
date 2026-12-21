import { isProductObjectiveType, type ProductObjectiveType } from "./readModel.ts";
import type { TrackingSnapshot } from "./trackingModel.ts";
import type { planningFutureCoffeeEvidence } from "./planningFutureCoffee.ts";

export const futureCoffeeTypes = [
  { id: "ALL", label: "Todas" },
  { id: "INDUSTRY", label: "Industrias" },
  { id: "COMPANY", label: "Empresas" },
  { id: "ROLE", label: "Cargos" }
] as const;
export type FutureCoffeeType = (typeof futureCoffeeTypes)[number]["id"];

/** Assignment membership comes from active people/objectives in the cycle RPC, not free text or Foco. */
export function planningFutureCoffeeFilters(snapshot: TrackingSnapshot, evidence: ReturnType<typeof planningFutureCoffeeEvidence>) {
  const types = new Map<ProductObjectiveType, { contacts: Set<string>; events: Set<string> }>();
  const objectives = new Map<string, { id: string; name: string; type: ProductObjectiveType; contacts: Set<string>; events: Set<string> }>();
  const objectivesByContact = new Map<string, Set<string>>();
  const active = new Set(snapshot.contacts.map(contact => contact.id));
  for (const item of futureCoffeeTypes) if (item.id !== "ALL") types.set(item.id, { contacts: new Set(), events: new Set() });
  for (const objective of snapshot.priorities) {
    if (!isProductObjectiveType(objective.objective_type) || !objective.objective_name.trim()) continue;
    objectives.set(objective.id, { id: objective.id, name: objective.objective_name.trim(), type: objective.objective_type,
      contacts: new Set(), events: new Set() });
  }
  for (const row of snapshot.assignments) {
    const objective = objectives.get(row.objective_id);
    if (!objective || !active.has(row.contact_id)) continue;
    objective.contacts.add(row.contact_id);
    types.get(objective.type)!.contacts.add(row.contact_id);
    const ids = objectivesByContact.get(row.contact_id) ?? new Set<string>();
    ids.add(objective.id);
    objectivesByContact.set(row.contact_id, ids);
  }
  for (const event of evidence?.scheduled ?? []) {
    for (const person of event.contactIds) for (const id of objectivesByContact.get(person) ?? []) {
      const objective = objectives.get(id)!;
      objective.events.add(event.id);
      types.get(objective.type)!.events.add(event.id);
    }
  }
  return {
    types: futureCoffeeTypes.map(item => ({ ...item,
      contactIds: item.id === "ALL" ? null : types.get(item.id)!.contacts as ReadonlySet<string>,
      count: !evidence ? null : item.id === "ALL" ? evidence.scheduled.length : types.get(item.id)!.events.size })),
    objectives: [...objectives.values()].map(item => ({ id: item.id, name: item.name, type: item.type,
      contactIds: item.contacts as ReadonlySet<string>, count: evidence ? item.events.size : null }))
      .sort((a, b) => a.name.localeCompare(b.name, "es-CL") || a.id.localeCompare(b.id))
  };
}
