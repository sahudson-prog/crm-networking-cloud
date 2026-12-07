export const calendarProviders = ["Google", "Outlook", "Apple"] as const;
export type CalendarProvider = typeof calendarProviders[number];

export function calendarLinkFormat(input: string): { provider?: CalendarProvider; status: "empty" | "recognized" | "public-google" | "invalid" } {
  const value = input.trim();
  if (!value) return { status: "empty" };
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port || url.hash || /\s/.test(value)) return { status: "invalid" };
    const { hostname, pathname, protocol } = url;
    if (protocol === "https:" && hostname === "calendar.google.com") {
      if (/^\/calendar\/ical\/[^/]+\/private-[^/]+\/basic\.ics$/.test(pathname)) return { provider: "Google", status: "recognized" };
      if (/^\/calendar\/ical\/[^/]+\/public\/basic\.ics$/.test(pathname)) return { provider: "Google", status: "public-google" };
    }
    if (protocol === "https:" && ["outlook.live.com", "outlook.office.com", "outlook.office365.com"].includes(hostname)
      && /^\/owa\/calendar\/.+\/[^/]+\.ics$/i.test(pathname)) return { provider: "Outlook", status: "recognized" };
    if (["https:", "webcal:"].includes(protocol) && /^(?:p\d+-)?caldav\.icloud\.com$/.test(hostname)
      && /^\/published\/\d+\/[^/]+\/?$/.test(pathname)) return { provider: "Apple", status: "recognized" };
  } catch { /* An incomplete paste is not a usable link. */ }
  return { status: "invalid" };
}
