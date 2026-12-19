import { localDateTimeValue } from "./networkingCycleTime.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

export const weekDayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export function shiftWeekDay(day: string, amount: number) {
  const utc = new Date(day + "T12:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + amount);
  return utc.toISOString().slice(0, 10);
}

export function planningWeek(snapshot: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources">, zone: string, page = 0) {
  const now = new Date(snapshot.as_of);
  const today = localDateTimeValue(now, zone).slice(0, 10);
  // Seven civil days: one behind today's local date and five ahead.
  const days = weekDayNames.map((_, i) => {
    const key = shiftWeekDay(today, i - 1 + Math.max(0, Math.trunc(page)) * 7);
    const weekday = new Date(key + "T12:00:00Z").getUTCDay();
    return { label: weekDayNames[(weekday + 6) % 7], key, current: key === today, past: key < today, weekend: weekday === 0 || weekday === 6, events: [] as Array<{ id: string; at: number; dayOnly: boolean; contactIds: string[] }> };
  });
  const bins = new Map(days.map(day => [day.key, day]));
  const sources = new Map<string, TrackingSnapshot["sources"]>();
  const contacts = new Map<string, Set<string>>();
  for (const source of snapshot.sources) {
    if (!sources.has(source.interaction_id)) sources.set(source.interaction_id, []);
    sources.get(source.interaction_id)!.push(source);
  }
  for (const p of snapshot.participants) {
    if (!contacts.has(p.interaction_id)) contacts.set(p.interaction_id, new Set());
    contacts.get(p.interaction_id)!.add(p.contact_id);
  }
  const rendered = new Set<string>();
  for (const item of snapshot.interactions) {
    if (!item.occurred_at || rendered.has(item.id) || coffeeEligibility(item, sources.get(item.id) ?? []) !== "valid") continue;
    const at = Date.parse(item.occurred_at);
    if (!Number.isFinite(at)) continue;
    const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(item.occurred_at);
    const key = dayOnly ? item.occurred_at : localDateTimeValue(new Date(at), zone).slice(0, 10);
    const day = bins.get(key);
    if (!day) continue;
    rendered.add(item.id);
    day.events.push({ id: item.id, at, dayOnly, contactIds: [...(contacts.get(item.id) ?? [])] });
  }
  for (const day of days) day.events.sort((a, b) => Number(b.dayOnly) - Number(a.dayOnly) || a.at - b.at || a.id.localeCompare(b.id));
  return { days, today, count: rendered.size };
}