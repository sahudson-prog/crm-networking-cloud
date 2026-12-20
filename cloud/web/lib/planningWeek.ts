import { localDateTimeValue } from "./networkingCycleTime.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

export const weekDayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export function shiftWeekDay(day: string, amount: number) {
  const utc = new Date(day + "T12:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + amount);
  return utc.toISOString().slice(0, 10);
}

export function planningWeek(snapshot: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources">, zone: string, page = 0, mobile?: { showWeekend: boolean }) {
  const now = new Date(snapshot.as_of);
  const today = localDateTimeValue(now, zone).slice(0, 10);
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
  const floor = shiftWeekDay(today, -1);
  const appointments = new Map<string, Array<{ id: string; at: number; dayOnly: boolean; contactIds: string[] }>>();
  const rendered = new Set<string>();
  for (const item of snapshot.interactions) {
    if (!item.occurred_at || rendered.has(item.id) || coffeeEligibility(item, sources.get(item.id) ?? []) !== "valid") continue;
    const at = Date.parse(item.occurred_at);
    if (!Number.isFinite(at)) continue;
    const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(item.occurred_at);
    const key = dayOnly ? item.occurred_at : localDateTimeValue(new Date(at), zone).slice(0, 10);
    if (key < floor) continue;
    rendered.add(item.id);
    const row = { id: item.id, at, dayOnly, contactIds: [...(contacts.get(item.id) ?? [])] };
    const existing = appointments.get(key);
    if (existing) existing.push(row);
    else appointments.set(key, [row]);
  }
  const first = Math.max(0, Math.trunc(page));
  const weekdayFor = (day: string) => new Date(day + "T12:00:00Z").getUTCDay();
  const weekend = (day: string) => [0, 6].includes(weekdayFor(day));
  let keys: string[];
  if (!mobile) keys = weekDayNames.map((_, i) => shiftWeekDay(floor, i + first * 7));
  else {
    keys = [];
    let shown = 0, offset = 0;
    while (keys.length < 3) {
      const key = shiftWeekDay(floor, offset++);
      if (!mobile.showWeekend && weekend(key) && !(key === today && appointments.has(today))) continue;
      if (shown++ >= first * 3) keys.push(key);
    }
  }
  const days = keys.map(key => ({ label: weekDayNames[(weekdayFor(key) + 6) % 7], key, current: key === today,
    past: key < today, weekend: weekend(key), events: appointments.get(key) ?? [] }));
  for (const day of days) day.events.sort((a, b) => Number(b.dayOnly) - Number(a.dayOnly) || a.at - b.at || a.id.localeCompare(b.id));
  return { days, today, count: days.reduce((total, day) => total + day.events.length, 0) };
}