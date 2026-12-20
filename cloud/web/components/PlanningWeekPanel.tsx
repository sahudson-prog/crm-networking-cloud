"use client";

import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import type { DashboardDetails } from "../lib/dashboardDetails";
import type { ContactRow, InteractionRow } from "../lib/readModel";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { Button } from "./ui/Button";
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
const rangeDate = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "numeric", month: "short" });
function dateAtNoon(day: string) { return new Date(day + "T12:00:00Z"); }

const agendaIsMobile = () => window.matchMedia("(max-width: 760px)").matches;
function subscribeAgendaWidth(notify: () => void) {
  const media = window.matchMedia("(max-width: 760px)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function PlanningWeekPanel({ snapshot, details, failed, onSaved }: {
  snapshot: TrackingSnapshot | null; details: DashboardDetails | null; failed: boolean; onSaved?: () => void;
}) {
  const [requestedDay, setRequestedDay] = useState<string | null>(null);
  const [showWeekend, setShowWeekend] = useState(false);
  const [weekPage, setWeekPage] = useState(0);
  const [threeDayPage, setThreeDayPage] = useState(0);
  const [editor, setEditor] = useState<{ contact: ContactRow; item: InteractionRow } | null>(null);
  const movingToEditor = useRef(false);
  const editOpener = useRef<HTMLButtonElement | null>(null);
  const eventButtons = useRef(new Map<string, HTMLButtonElement>());
  const mobile = useSyncExternalStore(subscribeAgendaWidth, agendaIsMobile, () => false);
  const page = mobile ? threeDayPage : weekPage;
  const strip = useRef<HTMLDivElement>(null);
  const zone = snapshot?.cycle?.timezone_name || "America/Santiago";
  const week = useMemo(() => snapshot ? planningWeek(snapshot, zone, page, mobile ? { showWeekend } : undefined) : null,
    [snapshot, zone, page, mobile, showWeekend]);
  const visible = week?.days.filter(day => mobile || showWeekend || !day.weekend || (day.current && day.events.length > 0)) ?? [];
  const available = visible.filter(day => !day.past);
  const selected = available.find(day => day.key === requestedDay)?.key ?? available[0]?.key;
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const contacts = new Map(details?.contacts.map(c => [c.id, c]) ?? []);
  const items = new Map(details?.interactions.map(c => [c.id, c]) ?? []);
  function navigate(next: number) {
    if (mobile) setThreeDayPage(next); else setWeekPage(next);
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
          <button type="button" aria-label={mobile ? "Tres días anteriores" : "Semana anterior"} disabled={page === 0} onClick={() => navigate(Math.max(0, page - 1))}><ChevronLeft size={17} aria-hidden="true"/></button>
          <span aria-live="polite">{rangeDate.format(dateAtNoon(visible[0].key))} – {rangeDate.format(dateAtNoon(visible[visible.length - 1].key))}</span>
          <button type="button" aria-label={mobile ? "Tres días siguientes" : "Semana siguiente"} onClick={() => navigate(page + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
        </div>
        <label className="planning-weekend">
          <input type="checkbox" role="switch" checked={showWeekend} onChange={toggleWeekend} />
          <span className="planning-weekend-track" aria-hidden="true" />
          Fin de semana
        </label>
      </div> : null}
      <div className="planning-week-tools">
        <a className="planning-week-create" href={agendaDraft(selected)} target="_blank" rel="noreferrer"
          aria-label={selected ? "Agendar café en Google Calendar para " + fullDay.format(dateAtNoon(selected)) : "Agendar café en Google Calendar"}>
          Agendar café <ExternalLink size={14} aria-hidden="true"/>
        </a>
      </div>
    </div>}>
    {failed ? <p role="status" className="planning-week-notice">No pudimos actualizar tus citas.</p> : null}
    {week && visible.length > 0 ? <>
      {!failed && visible.every(day => !day.events.length) ? <p className="planning-week-notice">No tienes citas en estos días.</p> : null}
      <div ref={strip} className="planning-week-scroll" role="region" aria-label="Días de la agenda" data-three-days={mobile || undefined} tabIndex={0}>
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
                  const contact = event.contactIds.length === 1 ? contacts.get(event.contactIds[0]) : undefined;
                  const subject = item?.subject?.trim();
                  const title = contact?.display_name || subject || "Cita";
                  const clock = event.dayOnly ? "Sin hora" : time.format(event.at);
                  const description = clock + " · " + title + (contact && subject && subject !== title ? " · " + subject : "");
                  const content = <><span className="planning-week-event-hour">{clock}</span><strong>{title}</strong></>;
                  return <li className="planning-week-event" key={event.id}>
                    <Popover.Root>
                      <Popover.Trigger asChild>
                        <button type="button" className="planning-week-event-trigger" aria-label={"Ver cita: " + description}
                          ref={button => { if (button) eventButtons.current.set(event.id, button); else eventButtons.current.delete(event.id); }}>
                          {content}
                        </button>
                      </Popover.Trigger>
                      <Popover.Portal>
                        <Popover.Content className="planning-week-event-details" aria-label="Detalle de la cita"
                          sideOffset={7} collisionPadding={12} align="start" onCloseAutoFocus={focus => {
                            if (movingToEditor.current) { focus.preventDefault(); movingToEditor.current = false; }
                          }}>
                          {contact ? <Link className="planning-week-event-contact" href={"/contactos?contactId=" + encodeURIComponent(contact.id)}>{title}</Link>
                            : <strong>{title}</strong>}
                          {contact && subject && subject !== title ? <p>{subject}</p> : null}
                          <div className="planning-week-event-actions">
                            {!failed && item && contact ? <Popover.Close asChild><Button aria-label="Editar cita en Coffeecito"
                              onClick={() => {
                                movingToEditor.current = true;
                                editOpener.current = eventButtons.current.get(event.id) ?? null;
                                setEditor({ contact, item });
                              }}>Editar</Button></Popover.Close> : null}
                            <Popover.Close asChild><Button>Cerrar</Button></Popover.Close>
                          </div>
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
    {editor && <InteractionEditorDialog contact={editor.contact} interaction={editor.item} open focusOnOpen
      onClose={() => {
        setEditor(null);
        const button = editOpener.current;
        editOpener.current = null;
        requestAnimationFrame(() => { if (button?.isConnected) button.focus(); });
      }} onSaved={onSaved} />}
  </Panel>;
}
