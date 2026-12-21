import { localDateTimeValue } from "./networkingCycleTime.ts";
import { coffeeEligibility, type TrackingSnapshot } from "./trackingModel.ts";

export const weekDayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export function shiftWeekDay(day: string, amount: number) {
  const utc = new Date(day + "T12:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + amount);
  return utc.toISOString().slice(0, 10);
}

/** Builds a draft only; opening it does not save a calendar event or invite anyone. */
export function planningCoffeeDraft({ day, contactName }: { day?: string; contactName?: string } = {}) {
  const params = new URLSearchParams({ action: "TEMPLATE" });
  if (day) params.set("dates", day.replaceAll("-", "") + "/" + shiftWeekDay(day, 1).replaceAll("-", ""));
  const name = contactName?.trim().replace(/\s+/g, " ");
  if (name) params.set("text", "Café con " + name);
  return "https://calendar.google.com/calendar/render?" + params;
}

// Only positively identified local events can use the local editing flow.
export function planningAppointmentOrigin(provider: string | null | undefined, hasExternalSource: boolean) {
  if (provider === "app" && !hasExternalSource) return "local";
  if (provider === "shared_calendar" || provider === "google" || provider === "icalendar") return "external";
  return "unknown";
}

/** One civil Monday for the calendar rail and its shared weekly target. */
export function planningWeekAnchor(asOf: string, zone: string, page = 0) {
  const today = localDateTimeValue(new Date(asOf), zone).slice(0, 10);
  const weekday = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7;
  return { today, monday: shiftWeekDay(today, -weekday + Math.trunc(page) * 7) };
}

export function planningWeek(snapshot: Pick<TrackingSnapshot, "as_of" | "interactions" | "participants" | "sources">, zone: string, page = 0, showWeekend = true) {
  const { today, monday } = planningWeekAnchor(snapshot.as_of, zone, page);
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
/** Shared local-time axis. A block's size is for legibility, not appointment duration. */
export function planningWeekAgendaTimeline(days: ReturnType<typeof planningWeek>["days"], zone: string) {
  const block = 44, step = block + 4;
  let earliest = 8 * 60, latest = 19 * 60, untimedLanes = 0;
  const minutes = (at: number) => {
    const [hour, minute, second] = localDateTimeValue(new Date(at), zone).slice(11).split(":").map(Number);
    return hour * 60 + minute + (second || 0) / 60;
  };
  for (const day of days) {
    untimedLanes = Math.max(untimedLanes, day.events.filter(event => event.dayOnly).length);
    for (const event of day.events) {
      if (event.dayOnly) continue;
      const start = minutes(event.at);
      earliest = Math.min(earliest, Math.floor(start / 60) * 60);
      latest = Math.max(latest, Math.ceil(start / 60) * 60);
    }
  }
  const untimed = untimedLanes * step;
  const positions = (band: number) => {
    const offsets = new Map<string, number>();
    let extent = untimed, sparseExtent = 0;
    for (const day of days) {
      let nextTime = untimed, lane = 0;
      for (const event of day.events) {
        const start = event.dayOnly ? lane++ * step : Math.max(nextTime, untimed + band * (minutes(event.at) - earliest) / (latest - earliest));
        if (!event.dayOnly) nextTime = start + step;
        offsets.set(event.id, start);
        extent = Math.max(extent, start + block);
        if (day.events.length <= 2) sparseExtent = Math.max(sparseExtent, start + block);
      }
    }
    return { offsets, extent, sparseExtent };
  };
  return { mobile: positions(64), desktop: positions(72) };
}
