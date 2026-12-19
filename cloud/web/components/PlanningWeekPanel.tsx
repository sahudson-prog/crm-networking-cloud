"use client";

import { useRef, useState, type CSSProperties } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import type { DashboardDetails } from "../lib/dashboardDetails";
import { planningWeek, shiftWeekDay } from "../lib/planningWeek.ts";
import type { TrackingSnapshot } from "../lib/trackingModel";
import { Panel } from "./ui/Panel";
import { ViewSkeleton } from "./ui/ViewSkeleton";

function agendaDraft(day?: string) {
  const params = new URLSearchParams({ action: "TEMPLATE" });
  if (day) params.set("dates", day.replaceAll("-", "") + "/" + shiftWeekDay(day, 1).replaceAll("-", ""));
  return "https://calendar.google.com/calendar/render?" + params;
}

const fullDay = new Intl.DateTimeFormat("es-CL", {
  timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric"
});
const shortDay = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const rangeDate = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "numeric", month: "short" });
function dateAtNoon(day: string) { return new Date(day + "T12:00:00Z"); }

export function PlanningWeekPanel({ snapshot, details, failed }: { snapshot: TrackingSnapshot | null; details: DashboardDetails | null; failed: boolean }) {
  const [requestedDay, setRequestedDay] = useState<string | null>(null);
  const [showWeekend, setShowWeekend] = useState(false);
  const [page, setPage] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const zone = snapshot?.cycle?.timezone_name || "America/Santiago";
  const week = snapshot ? planningWeek(snapshot, zone, page) : null;
  const visible = week?.days.filter(day => showWeekend || !day.weekend || (day.current && day.events.length > 0)) ?? [];
  const available = visible.filter(day => !day.past);
  const selected = available.find(day => day.key === requestedDay)?.key ?? available[0]?.key;
  const hidden = showWeekend ? 0 : week?.days.reduce((total, day) => total + (day.weekend && !(day.current && day.events.length > 0) ? day.events.length : 0), 0) ?? 0;
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const names = new Map(details?.contacts.map(c => [c.id, c.display_name]) ?? []);
  const items = new Map(details?.interactions.map(c => [c.id, c]) ?? []);
  function navigate(next: number) {
    setPage(next);
    setRequestedDay(null);
    if (strip.current) strip.current.scrollLeft = 0;
  }
  function toggleWeekend() {
    if (showWeekend && week?.days.some(day => day.key === selected && day.weekend && !(day.current && day.events.length > 0))) setRequestedDay(null);
    setShowWeekend(!showWeekend);
    if (strip.current) strip.current.scrollLeft = 0;
  }
  return <Panel className="planning-week-panel" title="Mi semana" icon={<CalendarDays aria-hidden="true"/>}
    headerAction={<div className="planning-week-header-actions">
      {week && visible.length > 0 ? <div className="planning-week-nav">
        <div className="planning-week-range">
          <button type="button" aria-label="Semana anterior" disabled={page === 0} onClick={() => navigate(Math.max(0, page - 1))}><ChevronLeft size={17} aria-hidden="true"/></button>
          <span aria-live="polite">{rangeDate.format(dateAtNoon(visible[0].key))} – {rangeDate.format(dateAtNoon(visible[visible.length - 1].key))}</span>
          <button type="button" aria-label="Semana siguiente" onClick={() => navigate(page + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
        </div>
        <button type="button" className="planning-weekend" aria-pressed={showWeekend} onClick={toggleWeekend}>Mostrar fin de semana</button>
      </div> : null}
      <div className="planning-week-tools">
        <a className="planning-week-create" href={agendaDraft(selected)} target="_blank" rel="noreferrer"
          aria-label={selected ? "Agendar café en Google Calendar para " + fullDay.format(dateAtNoon(selected)) : "Agendar café en Google Calendar"}>
          Agendar café <ExternalLink size={14} aria-hidden="true"/>
        </a>
        <span className="planning-week-draft-label" aria-live="polite">
          {selected ? (selected === week?.today ? "Hoy · " : "") + shortDay.format(dateAtNoon(selected)) + " · " : ""}Google Calendar
        </span>
      </div>
    </div>}>
    {failed ? <p role="status" className="planning-week-notice">No pudimos actualizar tus citas.</p> : null}
    {week && visible.length > 0 ? <>
      {!failed && hidden > 0 ? <p className="planning-week-notice" role="status">
        {hidden === 1 ? "1 cita de fin de semana oculta." : hidden + " citas de fin de semana ocultas."}
      </p> : null}
      {!failed && week.count === 0 ? <p className="planning-week-notice">No tienes citas en estos días.</p> : null}
      <div ref={strip} className="planning-week-scroll" role="region" aria-label="Días de la agenda" tabIndex={0}>
        <ol className="planning-week-days" style={{"--planning-day-count": visible.length} as CSSProperties}>
          {visible.map(day => {
            const pressed = selected === day.key;
            const date = <time dateTime={day.key} aria-current={day.current ? "date" : undefined}>
              <span>{day.label}{day.past ? " · Ayer" : day.current ? " · Hoy" : ""}</span><strong>{Number(day.key.slice(8))}</strong>
            </time>;
            return <li key={day.key} className="planning-week-day" data-today={day.current || undefined} data-selected={pressed || undefined}>
              {day.past ? <div className="planning-week-date planning-week-past">{date}</div>
                : <button type="button" className="planning-week-date" aria-pressed={pressed}
                  aria-label={"Elegir " + fullDay.format(dateAtNoon(day.key))} onClick={() => setRequestedDay(day.key)}>{date}</button>}
              <ul aria-label={"Citas del " + fullDay.format(dateAtNoon(day.key))} className="planning-week-events"
                data-many={day.events.length > 3 || undefined} tabIndex={day.events.length > 3 ? 0 : undefined}>
                {day.events.map(event => {
                  const item = items.get(event.id);
                  const contact = event.contactIds.length === 1 ? names.get(event.contactIds[0]) : undefined;
                  const subject = item?.subject?.trim();
                  const title = contact || subject || "Cita";
                  const clock = event.dayOnly ? "Sin hora" : time.format(event.at);
                  const description = clock + " · " + title + (contact && subject && subject !== title ? " · " + subject : "");
                  const content = <><span className="planning-week-event-hour">{clock}</span><strong>{title}</strong></>;
                  return <li className="planning-week-event" key={event.id}>
                    <Popover.Root>
                      <Popover.Trigger asChild>
                        <button type="button" className="planning-week-event-trigger" aria-label={"Ver cita: " + description}>
                          {content}
                        </button>
                      </Popover.Trigger>
                      <Popover.Portal>
                        <Popover.Content className="planning-week-event-details" aria-label="Detalle de la cita"
                          sideOffset={7} collisionPadding={12} align="start">
                          <strong>{title}</strong>
                          <span>{fullDay.format(dateAtNoon(day.key))} · {clock}</span>
                          {contact && subject && subject !== title ? <p>{subject}</p> : null}
                          {contact ? <Link href={"/contactos?contactId=" + encodeURIComponent(event.contactIds[0])}>Ver ficha</Link> : null}
                          <Popover.Close className="planning-week-event-close" aria-label="Cerrar detalle de la cita">Cerrar</Popover.Close>
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover.Root>
                  </li>;
                })}
              </ul>
            </li>;
          })}
        </ol>
      </div>
    </> : !failed ? <ViewSkeleton label="Mi semana"/> : null}
  </Panel>;
}
