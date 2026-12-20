import { devOrigin } from "./sharedCalendarEnvironment.ts";
import { evidenceInstant } from "./gamificationModel.ts";
import { localDateTimeValue } from "./networkingCycleTime.ts";
import type { ProductObjectiveType } from "./readModel.ts";
import { coffeeEligibility, excludedFromTracking, instantMicros, type FirstCoffeeHistory, type ReadyTracking,
  type TrackingSnapshot } from "./trackingModel.ts";

// Suggested edit value only. Never convert an existing null/zero into measured coverage.
export const defaultCoffeeGoal: Record<ProductObjectiveType, number> = { INDUSTRY: 20, COMPANY: 5, ROLE: 10 };

export type FreshnessBands = { cooling: number; cold: number };
const devFreshnessBands: FreshnessBands = { cooling: 60, cold: 120 };

// The trial thresholds have not been approved for production.
export function planningDevelopmentBands(runtime?: string, backendUrl?: string): FreshnessBands | undefined {
  return runtime === "development" && backendUrl === devOrigin ? devFreshnessBands : undefined;
}
export function freshnessLabel(days: number | null, bands?: FreshnessBands) {
  if (days === null || !bands) return null;
  return days >= bands.cold ? "Frío" : days >= bands.cooling ? "Enfriando" : "Al día";
}

export function isCoffeeGoal(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 999;
}

export function hasCoffeeGoals(priorities: TrackingSnapshot["priorities"]) {
  return priorities.every(p => (p.coffee_goal === null || p.coffee_goal === 0 || isCoffeeGoal(p.coffee_goal))
    && typeof p.coffee_goal_editable === "boolean" && Number.isFinite(Date.parse(p.coffee_goal_version ?? "")));
}

// readSharedTrackingSnapshot already supplies all interaction types and participant links.
// Do not substitute its partial cycle calendar/call projection when the history read fails.
function lastActivity(history: FirstCoffeeHistory, asOf: string, zone: string, eligible: Set<string>) {
  const last = new Map<string, number>();
  if (!eligible.size) return last;
  const links = new Map<string, string[]>();
  for (const p of history.participants) {
    if (!eligible.has(p.contact_id)) continue;
    if (!links.has(p.interaction_id)) links.set(p.interaction_id, []);
    links.get(p.interaction_id)!.push(p.contact_id);
  }
  const sources = new Map<string, TrackingSnapshot["sources"]>();
  for (const source of history.sources) {
    if (!links.has(source.interaction_id)) continue;
    if (!sources.has(source.interaction_id)) sources.set(source.interaction_id, []);
    sources.get(source.interaction_id)!.push(source);
  }
  const cutoff = instantMicros(asOf)!;
  const candidates: { ms: number; value: string; contacts: string[] }[] = [];
  for (const row of history.interactions) {
    const contacts = links.get(row.id);
    if (!contacts || !row.occurred_at) continue;
    const linked = sources.get(row.id) ?? [];
    if (row.interaction_type === "calendar" ? coffeeEligibility(row, linked) !== "valid" : excludedFromTracking(row, linked)) continue;
    const timed = row.occurred_at.includes("T");
    const ms = timed ? Date.parse(row.occurred_at) : evidenceInstant(row.occurred_at, zone);
    if (!Number.isFinite(ms)) continue;
    const at = timed ? instantMicros(row.occurred_at) : BigInt(ms) * 1000n;
    if (at !== null && at <= cutoff) candidates.push({ ms, value: row.occurred_at, contacts });
  }
  // Strict civil-time validation is only needed until each participant has one valid date.
  for (const item of candidates.sort((a,b) => b.ms - a.ms)) {
    if (item.contacts.every(id => last.has(id)) || !Number.isFinite(evidenceInstant(item.value, zone))) continue;
    for (const id of item.contacts) if (!last.has(id)) last.set(id, item.ms);
    if (last.size === eligible.size) break;
  }
  return last;
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a,b) => a-b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid-1] + values[mid]) / 2;
}

export function planningPriorities(model: ReadyTracking, snapshot: TrackingSnapshot) {
  const eligible = new Set<string>();
  for (const p of model.priorities) {
    for (const members of p.coffeeGroups.values()) for (const id of members) eligible.add(id);
  }
  const last = snapshot.coffeeHistory && !snapshot.coffeeHistoryError
    ? lastActivity(snapshot.coffeeHistory, snapshot.as_of, model.zone, eligible) : new Map<string, number>();
  // Subtract local date ordinals, not elapsed 24h periods across DST changes.
  const ordinal = (ms: number) => Date.parse(localDateTimeValue(new Date(ms), model.zone).slice(0, 10)) / 86_400_000;
  const today = ordinal(model.now);
  return model.priorities.map(p => {
    const ages: number[] = [];
    for (const members of p.coffeeGroups.values()) {
      let latest = -Infinity;
      for (const id of members) latest = Math.max(latest, last.get(id) ?? -Infinity);
      if (Number.isFinite(latest)) ages.push(today - ordinal(latest));
    }
    const goal = isCoffeeGoal(p.coffee_goal) ? p.coffee_goal : null;
    return { ...p, goal, coverage: goal ? p.coffeeCount / goal : 0, medianDays: median(ages) };
  }).sort((a, b) => a.coverage - b.coverage || (b.medianDays ?? -1) - (a.medianDays ?? -1));
}
