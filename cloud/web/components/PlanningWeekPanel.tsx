"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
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

export function PlanningWeekPanel({ snapshot, details, failed }: { snapshot: TrackingSnapshot | null; details: DashboardDetails | null; failed: boolean }) {
  const zone = snapshot?.cycle?.timezone_name || "America/Santiago";
  const week = snapshot ? planningWeek(snapshot, zone) : null;
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const names = new Map(details?.contacts.map(c => [c.id, c.display_name]) ?? []);
  const items = new Map(details?.interactions.map(c => [c.id, c]) ?? []);
  return <Panel className="planning-week-panel" title="Mi semana" icon={<CalendarDays aria-hidden="true"/>}
    headerAction={<div className="planning-week-tools">
      {week && !failed && <span className="planning-week-count">{week.count} {week.count === 1 ? "cita" : "citas"}</span>}
      <a className="planning-week-create" href={agendaDraft()} target="_blank" rel="noreferrer"><span aria-hidden="true">＋</span> Agendar<span className="planning-week-desktop-label"> café</span></a>
    </div>}>
    {failed ? <p role="status" className="planning-week-notice">No pudimos actualizar tus citas.</p> : null}
    {week ? <div className="planning-week-scroll" role="region" aria-label="Citas de ayer a los próximos cinco días" tabIndex={0}>
      <ol className="planning-week-days">
        {week.days.map(day => <li key={day.key} className="planning-week-day" data-today={day.current || undefined}>
          <time dateTime={day.key} aria-current={day.current ? "date" : undefined}>
            <span>{day.label}{day.current ? " · Hoy" : ""}</span><strong>{Number(day.key.slice(8))}</strong>
          </time>
          <ul aria-label={'Citas del ' + day.key} className="planning-week-events">
            {day.events.map(event => {
              const item = items.get(event.id);
              const contact = event.contactIds.length === 1 ? names.get(event.contactIds[0]) : undefined;
              const title = contact || item?.subject?.trim() || "Cita";
              const subtitle = item?.subject?.trim();
              const content = <><strong>{title}</strong><span>{event.dayOnly ? "Sin hora" : time.format(event.at)}{contact && subtitle && subtitle !== title ? " · " + subtitle : ""}</span></>;
              return <li className="planning-week-event" key={event.id}>{contact ? <Link href={"/contactos?contactId=" + encodeURIComponent(event.contactIds[0])}>{content}</Link> : content}</li>;
            })}
          </ul>
          <a className="planning-week-day-create" href={agendaDraft(day.key)} target="_blank" rel="noreferrer" aria-label={"Abrir borrador de cita en Google Calendar para " + day.key}><span aria-hidden="true">＋</span>{day.current ? " Agendar café" : ""}</a>
        </li>)}
      </ol>
    </div> : !failed ? <ViewSkeleton label="Mi semana"/> : null}
  </Panel>;
}