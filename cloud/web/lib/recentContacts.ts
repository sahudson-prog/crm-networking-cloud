export const RECENT_TIME_ZONE = "America/Santiago";
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: RECENT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"
});

export function recentDayKey(value: Date) {
  const parts = dayFormatter.formatToParts(value);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}

function shift(key: string, step: number) {
  const date = new Date(key + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + step);
  return date.toISOString().slice(0, 10);
}

function weekday(day: string) {
  const weekday = new Date(day + "T12:00:00Z").getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

export function recentWindow(now = new Date()) {
  const today = recentDayKey(now);
  function bound(dir: number) {
    let day = today;
    for (let count = 0; count < 2;) {
      day = shift(day, dir);
      if (weekday(day)) count++;
    }
    return day;
  }
  const first = bound(-1), last = bound(1);
  // Pad UTC query boundaries; exact Santiago civil dates are checked below.
  return { today, first, last, from: shift(first, -1) + "T00:00:00Z", to: shift(last, 2) + "T00:00:00Z" };
}

type RecentContact = { id: string; display_name: string; networking_status: string; is_active: boolean };
export type RecentInteraction = {
  id: string; occurred_at: string; interaction_type: string; direction: string | null;
  contact_participants: { contact: RecentContact | null }[];
};
export type RecentCard = RecentContact & { at: string; kind: string; direction: string | null };

export function buildRecentCards(events: RecentInteraction[], bounds: ReturnType<typeof recentWindow>): RecentCard[] {
  const rows = new Map<string, RecentCard>();
  const ordered = [...events].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at) || a.id.localeCompare(b.id));
  for (const event of ordered) {
    const date = new Date(event.occurred_at);
    if (!Number.isFinite(date.valueOf())) continue;
    const day = recentDayKey(date);
    if (day < bounds.first || day > bounds.last || (!weekday(day) && day !== bounds.today)) continue;
    for (const { contact } of event.contact_participants ?? []) {
      if (contact?.is_active && !rows.has(contact.id)) {
        rows.set(contact.id, { ...contact, at: event.occurred_at, kind: event.interaction_type, direction: event.direction });
      }
    }
  }
  return [...rows.values()].sort((a,b) => Date.parse(b.at) - Date.parse(a.at) ||
    (a.display_name ?? "").localeCompare(b.display_name ?? "", "es") || a.id.localeCompare(b.id));
}
