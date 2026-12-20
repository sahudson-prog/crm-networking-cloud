import { localDateTimeValue } from "./networkingCycleTime.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

export const weekDayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export function shiftWeekDay(day: string, amount: number) {
  const utc = new Date(day + "T12:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + amount);
  return utc.toISOString().slice(0, 10);
}

// Only positively identified local events can use the local editing flow.
export function planningAppointmentOrigin(provider: string | null | undefined, hasExternalSource: boolean) {
  if (provider === "app" && !hasExternalSource) return "local";
  if (provider === "shared_calendar" || provider === "google" || provider === "icalendar") return "external";
  return "unknown";
}

export function planningWeek(snapshot: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources">, zone: string, page = 0, showWeekend = true) {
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
  const weekday = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7;
  const monday = shiftWeekDay(today, -weekday + Math.trunc(page) * 7);
  const keys = weekDayNames.slice(0, showWeekend ? 7 : 5).map((_, i) => shiftWeekDay(monday, i));
  const visibleDates = new Set(keys);
  const appointments = new Map<string, Array<{ id: string; at: number; dayOnly: boolean; contactIds: string[]; hasExternalSource: boolean }>>();
  const rendered = new Set<string>();
  for (const item of snapshot.interactions) {
    const origins = sources.get(item.id) ?? [];
    if (!item.occurred_at || rendered.has(item.id) || coffeeEligibility(item, origins) !== "valid") continue;
    const at = Date.parse(item.occurred_at);
    if (!Number.isFinite(at)) continue;
    const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(item.occurred_at);
    const key = dayOnly ? item.occurred_at : localDateTimeValue(new Date(at), zone).slice(0, 10);
    if (!visibleDates.has(key)) continue;
    rendered.add(item.id);
    const row = { id: item.id, at, dayOnly, contactIds: [...(contacts.get(item.id) ?? [])],
      hasExternalSource: origins.some(source => source.is_active && source.provider !== "app") };
    const existing = appointments.get(key);
    if (existing) existing.push(row);
    else appointments.set(key, [row]);
  }
  const days = keys.map((key, index) => ({ label: weekDayNames[index], key, current: key === today,
    past: key < today, weekend: index >= 5, events: appointments.get(key) ?? [] }));
  for (const day of days) day.events.sort((a, b) => Number(b.dayOnly) - Number(a.dayOnly) || a.at - b.at || a.id.localeCompare(b.id));
  return { days, today, count: days.reduce((total, day) => total + day.events.length, 0) };
}