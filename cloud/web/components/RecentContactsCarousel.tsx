"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { getNetworkingDataRevision, getServerNetworkingDataRevision, subscribeNetworkingDataRevision } from "../lib/networkingDataRevision";
import { interactionLabel, statusClass } from "../lib/format";
import { recentDayKey, RECENT_TIME_ZONE, recentCardsOnBoard, type RecentCard } from "../lib/recentContacts";
import { coffeeDateStates, isCoffeeWithoutAppointment } from "../lib/trackingModel";
import { readRecentContactCards, readRecentContactHistory } from "../lib/recentContactRead";
import type { InteractionRow } from "../lib/readModel";
import { CoffeeWithoutAppointmentMark, useCoffeeHistory } from "./ContactCoffeeDate";
import { ContactHistoryPanel } from "./ContactHistoryPanel";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { groupSourcesByInteraction, latestVisibleInteractionAt } from "./InteractionTimelineList";
import { Button } from "./ui/Button";
import { ViewSkeleton } from "./ui/ViewSkeleton";

const dateLabel = new Intl.DateTimeFormat("es-CL", { timeZone: RECENT_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });

export function RecentContactsCarousel({ boardContacts }: { boardContacts: ReadonlyMap<string, string> }) {
  const id = useId();
  const rail = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; start: number; moving: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [moreOnRight, setMoreOnRight] = useState(false);
  const revision = useSyncExternalStore(subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision);
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<RecentCard[] | null>(null);
  const cards = useMemo(() => recent ? recentCardsOnBoard(recent, boardContacts) : null, [recent, boardContacts]);
  const coffeeHistory=useCoffeeHistory(Boolean(cards?.some(card=>coffeeDateStates.has(card.networking_status||""))));
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    let active = true;
    setError(false);
    readRecentContactCards().then(rows => { if (active) setRecent(rows); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision, retry]);
  const selectedVisible = selected && cards?.some(row => row.id === selected) ? selected : "";
  useEffect(() => {
    if (selected && selected !== selectedVisible) setSelected("");
  }, [selected, selectedVisible]);
  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const update = () => setMoreOnRight(element.scrollWidth - element.clientWidth - element.scrollLeft > 2);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    update();
    element.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      element.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [cards]);

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const target = event.currentTarget;
    if (target.scrollWidth <= target.clientWidth) return;
    drag.current = { id: event.pointerId, x: event.clientX, start: target.scrollLeft, moving: false };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId || !(event.buttons & 1)) return;
    const delta = event.clientX - gesture.x;
    if (!gesture.moving && Math.abs(delta) < 6) return;
    const target = event.currentTarget;
    if (!gesture.moving) {
      gesture.moving = true;
      suppressClick.current = true;
      target.setPointerCapture(event.pointerId);
      target.dataset.dragging = "true";
    }
    target.scrollLeft = gesture.start - delta;
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
  }
  const today = recentDayKey(new Date());
  return <section className="panel recent-contacts" aria-labelledby={id}>
    <div className="panel-header">
      <div><h2 id={id} className="panel-title">Contactos recientes</h2><p className="meta">Hasta 2 días hábiles hacia adelante y 28 días hacia atrás</p></div>
    </div>
    {error && <p role="alert">No pudimos cargar los contactos recientes. <Button onClick={() => setRetry(value => value + 1)}>Reintentar</Button></p>}
    {!cards && !error && <ViewSkeleton kind="inline" label="Contactos recientes" />}
    {cards?.length === 0 && !error && <p className="meta">No hay interacciones en esta ventana.</p>}
    {!!cards?.length && <div className="recent-contacts-viewport" data-more={moreOnRight}>
      <div ref={rail} className="recent-contacts-rail" onPointerDown={beginDrag} onPointerMove={moveDrag}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onPointerLeave={event => { if (!drag.current?.moving) endDrag(event); }}
        onDragStart={event => event.preventDefault()}
        onClickCapture={event => {
          if (suppressClick.current && event.detail > 0) { suppressClick.current = false; event.stopPropagation(); }
        }}>
      {cards.map(card => {
        const date = new Date(card.at), status = card.networking_status || "Pendiente";
        const name = card.display_name || "Sin nombre";
        return <button type="button" key={card.id} className={`recent-contact-tile ${statusClass(status)}`}
          aria-pressed={selected === card.id} onClick={() => setSelected(previous => previous === card.id ? "" : card.id)}>
          <span className="recent-contact-avatar" aria-hidden="true">{contactInitials(card.display_name)}</span>
          <span className="recent-contact-title"><strong>{name}</strong></span>
          <span className="meta">{recentDayKey(date) === today ? "Hoy" : dateLabel.format(date)} · {interactionLabel(card.kind, card.direction)}</span>
          <span className="recent-contact-state"><span className={`status ${statusClass(status)}`}>{status}</span>{isCoffeeWithoutAppointment(coffeeHistory,card.id,status)?<CoffeeWithoutAppointmentMark size={15}/>:null}</span>
        </button>;
      })}
      </div>
    </div>}
    {selectedVisible && <RecentContactHistory key={selectedVisible} id={selectedVisible} />}
  </section>;
}

function contactInitials(name: string) {
  return (name ?? "").trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0] ?? "").join("").toLocaleUpperCase("es") || "?";
}

function RecentContactHistory({ id }: { id: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readRecentContactHistory>> | null>(null);
  const [error, setError] = useState(false), [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<InteractionRow | null>(null);
  const revision = useSyncExternalStore(subscribeNetworkingDataRevision, getNetworkingDataRevision, getServerNetworkingDataRevision);
  useEffect(() => {
    let active = true;
    setError(false);
    readRecentContactHistory(id).then(value => { if (active) setData(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [id, revision, retry]);
  if (error) return <p role="alert">No pudimos cargar la Historia. <Button onClick={() => setRetry(value => value + 1)}>Reintentar</Button></p>;
  if (!data) return <ViewSkeleton label="Historia" />;
  return <div className="recent-contact-history">
    <ContactHistoryPanel {...data} expanded={expanded} setExpanded={setExpanded} onEdit={setEditing}
      titleSuffix={<>{" "}<Link className="recent-contact-name-link" prefetch={false}
        href={`/contactos?contactId=${encodeURIComponent(id)}`}>{data.contact.display_name || "Sin nombre"}</Link></>} />
    <InteractionEditorDialog contact={data.contact} interaction={editing} open={Boolean(editing)}
      lastInteractionAt={editing ? latestVisibleInteractionAt(data.interactions, groupSourcesByInteraction(data.sources)) : null}
      onClose={() => setEditing(null)} onSaved={() => setRetry(value => value + 1)} />
  </div>;
}
