"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import { weeklyProjectedCoffeeTarget } from "../lib/gamificationModel";
import { planningWeekFutureCoffeeCount } from "../lib/planningFutureCoffee";
import type { DashboardDetails } from "../lib/dashboardDetails";
import type { ContactRow, InteractionRow } from "../lib/readModel";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { Button } from "./ui/Button";
import { planningAppointmentOrigin, planningWeek, planningWeekAgendaTimeline, shiftWeekDay } from "../lib/planningWeek.ts";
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
const shortMonth = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", month: "short" });
function dateAtNoon(day: string) { return new Date(day + "T12:00:00Z"); }
function dayRange(from: string, to: string) {
  const a = dateAtNoon(from), b = dateAtNoon(to);
  const firstMonth = from.slice(0, 7) === to.slice(0, 7) ? "" : " " + shortMonth.format(a).replace(/\.$/, "");
  return { from: a.getUTCDate() + firstMonth, to: b.getUTCDate() + " " + shortMonth.format(b).replace(/\.$/, "") };
}

export function PlanningWeekPanel({ snapshot, details, failed, onSaved }: {
  snapshot: TrackingSnapshot | null; details: DashboardDetails | null; failed: boolean; onSaved?: () => void;
}) {
  const [requestedDay, setRequestedDay] = useState<string | null>(null);
  const [showWeekend, setShowWeekend] = useState(false);
  const [weekPage, setWeekPage] = useState(0);
  const [todayJump, setTodayJump] = useState(0);
  const [editor, setEditor] = useState<{ contact: ContactRow; item: InteractionRow } | null>(null);
  const movingToEditor = useRef(false);
  const editOpener = useRef<HTMLButtonElement | null>(null);
  const eventButtons = useRef(new Map<string, HTMLButtonElement>());
  const strip = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; start: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [[leftFade, rightFade], setFades] = useState<[boolean, boolean]>([false, false]);
  const zone = snapshot?.cycle?.timezone_name || "America/Santiago";
  const week = useMemo(() => snapshot ? planningWeek(snapshot, zone, weekPage, showWeekend) : null,
    [snapshot, zone, weekPage, showWeekend]);
  const timeline = useMemo(() => week ? planningWeekAgendaTimeline(week.days, zone) : null, [week, zone]);
  const firstDay = week?.days[0]?.key;
  const projected = useMemo(() => !failed && snapshot && firstDay
    ? planningWeekFutureCoffeeCount(snapshot, firstDay) : null, [snapshot, failed, firstDay]);
  const visible = week?.days ?? [];
  const range = firstDay ? dayRange(firstDay, visible[visible.length - 1].key) : null;
  useEffect(() => {
    const rail = strip.current;
    if (!rail) return;
    const update = () => {
      const left = rail.scrollLeft > 1;
      const right = rail.scrollWidth - rail.clientWidth - rail.scrollLeft > 1;
      setFades(current => current[0] === left && current[1] === right ? current : [left, right]);
    };
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    if (rail.firstElementChild) observer.observe(rail.firstElementChild);
    rail.addEventListener("scroll", update, { passive: true });
    update();
    return () => { observer.disconnect(); rail.removeEventListener("scroll", update); };
  }, [firstDay, showWeekend]);
  useLayoutEffect(() => {
    const rail = strip.current;
    if (!todayJump || !rail) return;
    const day = rail.querySelector<HTMLElement>(".planning-week-day[data-today]");
    if (!day) { rail.scrollLeft = 0; return; }
    rail.scrollLeft += day.getBoundingClientRect().left - rail.getBoundingClientRect().left;
  }, [todayJump]);
  const available = visible.filter(day => !day.past);
  const selected = available.find(day => day.key === requestedDay)?.key ?? available[0]?.key;
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const contacts = new Map(details?.contacts.map(c => [c.id, c]) ?? []);
  const items = new Map(details?.interactions.map(c => [c.id, c]) ?? []);
  function navigate(offset: number) {
    setWeekPage(current => current + offset);
    setRequestedDay(null);
    if (strip.current) strip.current.scrollLeft = 0;
  }
  function jumpToToday() {
    if (!week) return;
    const weekday = dateAtNoon(week.today).getUTCDay();
    if (weekday === 0 || weekday === 6) setShowWeekend(true);
    setWeekPage(0);
    setRequestedDay(week.today);
    setTodayJump(value => value + 1);
  }
  function toggleWeekend() {
    if (showWeekend && week?.days.some(day => day.key === selected && day.weekend)) setRequestedDay(null);
    setShowWeekend(!showWeekend);
    if (strip.current) strip.current.scrollLeft = 0;
  }
  function moveStripByDay(direction: -1 | 1) {
    const rail = strip.current;
    const day = rail?.querySelector(".planning-week-day");
    if (!rail || !day) return;
    rail.scrollLeft += direction * day.getBoundingClientRect().width;
  }
  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    const rail = event.currentTarget;
    if (event.pointerType !== "mouse" || event.button !== 0 || rail.scrollWidth <= rail.clientWidth) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: rail.scrollLeft, dragging: false };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId || !(event.buttons & 1)) return;
    const delta = event.clientX - active.x;
    const vertical = Math.abs(event.clientY - active.y);
    if (!active.dragging) {
      if (vertical >= 6 && vertical >= Math.abs(delta)) { gesture.current = null; return; }
      if (Math.abs(delta) < 6) return;
      active.dragging = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "true";
    }
    event.preventDefault();
    event.currentTarget.scrollLeft = active.start - delta;
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    delete event.currentTarget.dataset.dragging;
  }
  return <Panel className="planning-week-panel" title="Mi semana" icon={<CalendarDays aria-hidden="true"/>}
    titleAccessory={snapshot && <span className="planning-week-projected" title="Cafés identificables de lunes a domingo de la semana visible, aunque haya pasado su hora">
        {projected !== null ? projected + " de " + weeklyProjectedCoffeeTarget + " cafés proyectados" : "Cafés proyectados: no disponible"}
        <span className="sr-only"> en la semana visible, de lunes a domingo</span>
      </span>}
    headerAction={<>
      {range ? <div className="planning-week-range">
        <button className="planning-week-today" type="button" onClick={jumpToToday}>Hoy</button>
        <button type="button" aria-label="Semana anterior" onClick={() => navigate(-1)}><ChevronLeft size={17} aria-hidden="true"/></button>
        <span className="planning-week-range-text" aria-live="polite"><span>{range.from}–</span><wbr/><span>{range.to}</span></span>
        <button type="button" aria-label="Semana siguiente" onClick={() => navigate(1)}><ChevronRight size={17} aria-hidden="true"/></button>
      </div> : null}
      <div className="planning-week-controls">
        {firstDay ? <label className="planning-weekend">
            <input type="checkbox" role="switch" checked={showWeekend} onChange={toggleWeekend} />
            <span className="planning-weekend-track" aria-hidden="true" />
            Fin de semana
        </label> : null}
        <a className="planning-week-create" href={agendaDraft(selected)} target="_blank" rel="noreferrer"
          aria-label={selected ? "Citar café en Google Calendar para " + fullDay.format(dateAtNoon(selected)) : "Citar café en Google Calendar"}>
          Citar café <ExternalLink size={12} aria-hidden="true"/>
        </a>
      </div>
    </>}>
    {failed ? <p role="status" className="planning-week-notice">No pudimos actualizar tus citas.</p> : null}
    {week && visible.length > 0 ? <>
      {!failed && visible.every(day => !day.events.length) ? <p className="planning-week-notice">No tienes citas en estos días.</p> : null}
      <div className="planning-week-viewport" data-more-left={leftFade || undefined} data-more-right={rightFade || undefined}>
        <div ref={strip} className="planning-week-scroll" role="region" aria-label="Días de la agenda" tabIndex={0}
          onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
          onLostPointerCapture={endDrag} onPointerLeave={event => { if (!gesture.current?.dragging) endDrag(event); }}
          onDragStart={event => event.preventDefault()}
          onClickCapture={event => {
            if (!suppressClick.current || event.detail === 0) return;
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDown={event => {
            if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey ||
              !["ArrowLeft", "ArrowRight"].includes(event.key) || event.currentTarget.scrollWidth <= event.currentTarget.clientWidth) return;
            event.preventDefault();
            moveStripByDay(event.key === "ArrowLeft" ? -1 : 1);
          }}>
          <ol className="planning-week-days" data-timeline={week.count > 0 || undefined} style={{"--planning-day-count": visible.length,
            "--agenda-mobile-extent": (timeline?.mobile.extent ?? 0) + "px", "--agenda-desktop-extent": (timeline?.desktop.extent ?? 0) + "px"} as CSSProperties}>
            {visible.map(day => {
              const pressed = selected === day.key;
              const date = <time dateTime={day.key} aria-current={day.current ? "date" : undefined}>
                <span>{day.label}{day.current ? " · Hoy" : ""}</span><strong>{Number(day.key.slice(8))}</strong>
              </time>;
              return <li key={day.key} className="planning-week-day" data-today={day.current || undefined} data-selected={pressed || undefined}>
                {day.past ? <div className="planning-week-date planning-week-past">{date}</div>
                  : <button type="button" className="planning-week-date" aria-pressed={pressed}
                    aria-label={"Elegir " + fullDay.format(dateAtNoon(day.key))} onClick={() => setRequestedDay(day.key)}>{date}</button>}
                <ul aria-label={"Citas del " + fullDay.format(dateAtNoon(day.key))} className="planning-week-events"
                  data-many={day.events.length > 3 || undefined} tabIndex={day.events.length > 3 ? 0 : undefined}>
                  {day.events.map(event => {
                    const item = items.get(event.id);
                    const origin = failed ? "unknown" : planningAppointmentOrigin(item?.provider, event.hasExternalSource);
                    const contact = event.contactIds.length === 1 ? contacts.get(event.contactIds[0]) : undefined;
                    const subject = item?.subject?.trim();
                    const title = contact?.display_name || subject || "Cita";
                    const clock = event.dayOnly ? "Sin hora" : time.format(event.at);
                    const description = clock + " · " + title + (contact && subject && subject !== title ? " · " + subject : "");
                    const content = <><span className="planning-week-event-hour">{clock}</span><strong>{title}</strong></>;
                    return <li className="planning-week-event" key={event.id} style={{
                      "--agenda-mobile-offset": (timeline?.mobile.offsets.get(event.id) ?? 0) + "px",
                      "--agenda-desktop-offset": (timeline?.desktop.offsets.get(event.id) ?? 0) + "px"
                    } as CSSProperties}>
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
                            {origin === "external" ? <p>Edita esta cita en tu calendario de origen</p>
                              : origin === "unknown" ? <p>No pudimos confirmar el origen de esta cita.</p> : null}
                            <div className="planning-week-event-actions">
                              {origin === "local" && item && contact ? <Popover.Close asChild><Button aria-label="Editar cita en Coffeecito"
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
