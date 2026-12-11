"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { EffectCards } from "swiper/modules";
import { Swiper, SwiperSlide } from "swiper/react";
import { disposition, type Answer, type CardContact } from "../lib/industryReview";
import { playIndustryAudio, playIndustryClosure, prepareIndustryAudio, readIndustrySound, writeIndustrySound } from "../lib/industryReviewAudio";
import { buildIndustryRound, firstUnanswered, mergeSavedContact,
  type IndustryChange, type IndustryReceipt, type IndustrySnapshot, type IndustryStore } from "../lib/industryReviewSession";

const dateLabel = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });
const ageLabel = new Intl.RelativeTimeFormat("es-CL", { numeric: "auto" });
const verbs = { yes: "✓ SÍ", no: "✕ NO" } as const;
const roundSize = 20;
const completionTiming = { visibleMs: 1300, fadeMs: 200 };
const drag = { edgeGrowth: 1.2, opacity: 0.4, flickVelocity: 0.65, flickWindow: 100 };
const resting = { offset: 0, intensity: 0, tracking: false };
type Drag = {
  id: number; owner: HTMLDivElement; startX: number; startY: number; center: number;
  left: number; right: number; horizontal: boolean; crossed: boolean;
  samples: { x: number; time: number }[];
};

function measureDrag(state: Drag, x: number) {
  const offset = x - state.startX;
  const distance = offset < 0 ? state.center - state.left : state.right - state.center;
  const crossed = offset < 0 ? state.center + offset <= state.left : state.center + offset >= state.right;
  return { offset, distance, crossed, intensity: Math.min(Math.abs(offset) / Math.max(1, distance), 1) };
}

function isPending(row: CardContact, industries: IndustrySnapshot["industries"]) {
  const phase = disposition(row);
  // A saved Yes excludes the contact on reopen, not from the current review.
  return phase === "pending" || phase === "focus" ||
    (phase === "resolved" && !row.industries_reviewed_at && firstUnanswered(row, industries) >= 0);
}
function isEligibleForAnotherRound(row: CardContact) {
  const phase = disposition(row);
  return phase === "pending" || phase === "focus";
}
function lastInteraction(row: CardContact) {
  const item = row.activity.latest;
  if (!item?.occurred_at) return "Sin interacciones";
  const kind = ({ call: "Llamada", calendar: "Reunión", email: "Correo", message: "Mensaje", manual: "Última interacción" })[item.interaction_type] ?? "Última interacción";
  const date = new Date(item.occurred_at);
  const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
  return kind + " · " + dateLabel.format(date) + " · " + ageLabel.format(-(days >= 7 ? Math.floor(days / 7) : days), days >= 7 ? "week" : "day");
}
function initialLetters(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join("");
}

export function IndustryReviewGame({ store, exit, openObjectives }: {
  origin: "Inicio" | "Contactos" | "Planificar"; store: IndustryStore; exit: () => void; openObjectives: () => void;
}) {
  const [snapshot, setSnapshot] = useState<IndustrySnapshot | null>(null);
  const [cursor, setCursor] = useState({ contact: 0, industry: 0, revisit: false });
  const [roundIds, setRoundIds] = useState<string[]>([]);
  const seenIds = useRef(new Set<string>());
  const [closure, setClosure] = useState<number | null>(null);
  const closureSerial = useRef(0);
  const soundedClosure = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leftEdge = useRef<HTMLDivElement>(null);
  const rightEdge = useRef<HTMLDivElement>(null);
  const deferredExit = useRef(false);
  const [receipts, setReceipts] = useState<IndustryReceipt[]>([]);
  const [sound, setSound] = useState(readIndustrySound);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exitPending, setExitPending] = useState<number | null>(null);
  const exitDialog = useRef<HTMLDialogElement>(null);
  const [loadKey, reload] = useState(0);
  const [deckReset, resetDeck] = useState(0);
  const [gesture, setGesture] = useState(resting);
  const pointer = useRef<Drag | null>(null);
  const writing = useRef(false);
  const active = useRef(true);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    active.current = true;
    store.read().then(value => {
      if (!current) return;
      setSnapshot(value);
      seenIds.current = new Set(value.seenIds);
      const firstRound = buildIndustryRound(value.contacts, seenIds.current, roundSize);
      setRoundIds(firstRound.map(row => row.id));
      setCursor({ contact: 0, industry: firstRound[0] ? Math.max(0, firstUnanswered(firstRound[0], value.industries)) : 0, revisit: false });
    }).catch(() => { if (current) setError("No pudimos cargar la revisión."); });
    return () => { current = false; active.current = false; };
  }, [store, loadKey]);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    titleRef.current?.focus();
    return () => { document.body.style.overflow = previous; if (timer.current) clearTimeout(timer.current); };
  }, []);


  const industries = snapshot?.industries ?? [];
  const index = new Map(snapshot?.contacts.map(row => [row.id, row]));
  const contacts = roundIds.map(id => index.get(id)!);
  const pending = snapshot?.contacts.filter(isEligibleForAnotherRound) ?? [];
  const skipped = contacts.filter(isEligibleForAnotherRound).length;

  const contact = contacts[cursor.contact];
  const shownId = contact?.id;
  useEffect(() => {
    if (!shownId) return;
    function recordVisibleContact() {
      if (!shownId || document.visibilityState !== "visible" || seenIds.current.has(shownId)) return;
      seenIds.current.add(shownId);
      void store.markSeen?.(shownId).catch(() => { /* A failed marker does not block the round. */ });
    }
    recordVisibleContact();
    document.addEventListener("visibilitychange", recordVisibleContact);
    return () => document.removeEventListener("visibilitychange", recordVisibleContact);
  }, [shownId, store]);
  const industry = industries[cursor.industry];
  const phase = contact ? disposition(contact) : "summary";
  useEffect(() => {
    if (exitPending !== null) exitDialog.current?.showModal();
  }, [exitPending]);
  function requestExit(row = contact) {
    if (writing.current) { deferredExit.current = true; return; }
    const unfinished = row && industries.some(item => row.answers[item.id] === "yes")
      ? industries.filter(item => row.answers[item.id] === null).length : 0;
    if (unfinished) setExitPending(unfinished); else exit();
  }
  const showFocus = phase === "focus" && !cursor.revisit;

  const paintAnswer: Answer = contact && industry
    ? gesture.offset ? (gesture.offset > 0 ? "yes" : "no") : contact.answers[industry.id] : null;
  const edgeStyle = {
    "--edge-growth": drag.edgeGrowth,
    "--edge-left": gesture.offset < 0 ? gesture.intensity * drag.opacity : 0,
    "--edge-right": gesture.offset > 0 ? gesture.intensity * drag.opacity : 0,
  } as CSSProperties;
  const cardStyle = {
    "--card-offset": gesture.offset + "px",
    "--card-tilt": Math.max(-8, Math.min(8, gesture.offset / 14)) + "deg",
  } as CSSProperties;
  function advanceWithinRound(rows: CardContact[], revisit = false) {
    const next = rows.findIndex((row, i) => i > cursor.contact &&
      (revisit ? row.networking_focus : isPending(row, industries)));
    if (next >= 0) { pointAt(rows, next, revisit || disposition(rows[next]) === "focus"); return; }
    pointAt(rows, rows.length, false);
  }
  function clearClosure() {
    if (timer.current) clearTimeout(timer.current);
    setClosure(null);
  }
  function beginRound() {
    const nextRound = buildIndustryRound(pending, seenIds.current, roundSize);
    setRoundIds(nextRound.map(row => row.id));
    setReceipts([]);
    pointAt(nextRound, 0, Boolean(nextRound[0] && disposition(nextRound[0]) === "focus"));
  }
  function closeContact() {
    setClosure(++closureSerial.current);
  }
  useEffect(() => {
    if (closure === null || soundedClosure.current === closure) return;
    soundedClosure.current = closure;
    const { fadeMs, visibleMs } = completionTiming;
    timer.current = setTimeout(() => setClosure(null), visibleMs + 2 * fadeMs);
    if (sound) playIndustryClosure();
  }, [closure, sound]);

  function clearGesture() {
    const state = pointer.current;
    pointer.current = null;
    if (state?.owner.hasPointerCapture(state.id)) state.owner.releasePointerCapture(state.id);
    setGesture(resting);
  }
  function restoreDeck() {
    clearGesture();
    resetDeck(value => value + 1);
  }
  function startGesture(event: PointerEvent<HTMLDivElement>) {
    if (writing.current || pointer.current || !event.isPrimary || event.button !== 0) return;
    const card = event.currentTarget.querySelector(".swiper-slide-active");
    const left = leftEdge.current?.getBoundingClientRect().right;
    const right = rightEdge.current?.getBoundingClientRect().left;
    if (!card || left === undefined || right === undefined) return;
    const rect = card.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const { pointerId: id, clientX: startX, clientY: startY, currentTarget: owner } = event;
    pointer.current = { id, owner, startX, startY, center, left, right, horizontal: false, crossed: false,
      samples: [{ x: startX, time: event.timeStamp }] };
    owner.setPointerCapture(id);
    setGesture({ ...resting, tracking: true });
  }
  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const state = pointer.current;
    if (!state || event.pointerId !== state.id) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.horizontal) {
      if (Math.hypot(dx, dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx) * 0.7) { clearGesture(); return; }
      state.horizontal = true;
    }
    state.samples = state.samples.filter(sample => event.timeStamp - sample.time <= drag.flickWindow);
    state.samples.push({ x: event.clientX, time: event.timeStamp });
    const measured = measureDrag(state, event.clientX);
    setGesture({ offset: measured.offset, intensity: measured.intensity, tracking: true });
    if (measured.crossed && !state.crossed) {
      state.crossed = true;
      try { navigator.vibrate?.(18); } catch { /* optional feedback */ }
    }
  }
  function endGesture(event: PointerEvent<HTMLDivElement>) {
    const state = pointer.current;
    if (!state || event.pointerId !== state.id) return;
    const { offset, distance, crossed } = measureDrag(state, event.clientX);
    const sample = state.samples.find(point => event.timeStamp - point.time <= drag.flickWindow && event.timeStamp > point.time);
    const velocity = sample ? (event.clientX - sample.x) / (event.timeStamp - sample.time) : 0;
    const flick = Math.abs(offset) >= Math.max(44, distance * 0.6) && velocity * Math.sign(offset) >= drag.flickVelocity;
    clearGesture();
    if (state.horizontal && (crossed || flick)) mark(offset > 0 ? "yes" : "no");
  }
  function cancelGesture(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id === event.pointerId) clearGesture();
  }
  function pointAt(rows: readonly CardContact[], idx: number, revisit: boolean) {
    clearClosure();
    const row = rows[idx];
    setCursor({ contact: idx, industry: row && !revisit ? Math.max(0, firstUnanswered(row, industries)) : 0, revisit });
    restoreDeck();
  }
  function previousContact() {
    for (let i = cursor.contact - 1; i >= 0; i--) {
      if (contacts[i].networking_focus) { pointAt(contacts, i, true); return; }
    }
  }
  function feedback(answer: "yes" | "no") {
    if (!sound) return;
    playIndustryAudio(answer);
    try { navigator.vibrate?.(24); } catch { /* optional feedback */ }
  }
  async function save(change: IndustryChange) {
    if (!snapshot || !contact || writing.current) return;
    writing.current = true; setBusy(true); setError("");
    let confirmed: CardContact | undefined;
    try {
      const receipt = await store.save(contact.id, change);
      if (!active.current) return;
      confirmed = receipt.after;
      const rows = mergeSavedContact(snapshot.contacts, receipt.after);
      setReceipts(previous => [...previous, receipt]);
      setSnapshot({ ...snapshot, contacts: rows });
      const nextPhase = disposition(receipt.after);
      const nextUnanswered = firstUnanswered(receipt.after, industries);
      const lastCard = cursor.industry === industries.length - 1;
      // The first Yes affects eligibility on reopening, not this visible deck.
      const finishedHere = nextUnanswered < 0 && (!cursor.revisit || lastCard);
      if (change.kind === "keep") {
        advanceWithinRound(mergeSavedContact(contacts, receipt.after));
      } else if ((nextPhase === "resolved" || nextPhase === "removed") && (change.kind !== "answer" || finishedHere)) {
        advanceWithinRound(mergeSavedContact(contacts, receipt.after), cursor.revisit);
        closeContact();
      } else {
        if (change.kind === "answer") feedback(change.value);
        if (finishedHere && nextPhase === "focus") {
          setCursor(current => ({ ...current, revisit: false }));
          restoreDeck();
        } else if (cursor.revisit && lastCard) {
          // A tracker jump can leave earlier cards unanswered. Do not loop the deck;
          // the unresolved contact can return in a later round if it has no Yes.
          advanceWithinRound(mergeSavedContact(contacts, receipt.after), true);
        } else {
          const next = cursor.revisit ? cursor.industry + 1 : nextUnanswered;
          setCursor(current => ({ ...current, industry: Math.max(0, next) }));
          restoreDeck();
        }
      }
    } catch (failure) {
      if (active.current) { setError(failure instanceof Error && failure.message === "industry_review_reopen_required" ? "No pudimos confirmar el resultado. Sal y vuelve a abrir el juego antes de repetirlo." : "No se pudo confirmar el cambio. Vuelve a intentarlo."); restoreDeck(); }
    } finally {
      writing.current = false;
      if (active.current) {
        setBusy(false);
        if (deferredExit.current && confirmed) requestExit(confirmed);
      }
      deferredExit.current = false;
    }
  }

  async function undo() {
    const receipt = receipts.at(-1);
    if (!receipt || !snapshot || writing.current) return;
    clearGesture();
    writing.current = true; setBusy(true); setError("");
    let confirmed: CardContact | undefined;
    try {
      const saved = await store.undo(receipt);
      if (!active.current) return;
      confirmed = saved;
      const rows = mergeSavedContact(snapshot.contacts, saved);
      const roundRows = mergeSavedContact(contacts, saved);
      setReceipts(current => current.slice(0, -1));
      setSnapshot({ ...snapshot, contacts: rows });
      pointAt(roundRows, roundRows.findIndex(row => row.id === saved.id), false);
    } catch (failure) {
      if (active.current) setError(failure instanceof Error && failure.message === "industry_review_reopen_required" ? "El contacto o el ciclo cambió. Sal y vuelve a abrir el juego." : "No se pudo deshacer. Es posible que el contacto haya cambiado.");
    } finally {
      writing.current = false;
      if (active.current) {
        setBusy(false);
        if (deferredExit.current && confirmed) requestExit(confirmed);
      }
      deferredExit.current = false;
    }
  }

  function mark(answer: "yes" | "no") {
    if (!industry || showFocus || writing.current) return;
    if (sound) prepareIndustryAudio();
    clearGesture();
    void save({ kind: "answer", industryId: industry.id, value: answer });
  }

  const lastReceipt = receipts.at(-1);
  const undoIndustry = lastReceipt && industries.find(item => lastReceipt.before.answers[item.id] !== lastReceipt.after.answers[item.id]);
  const undoLabel = undoIndustry && lastReceipt ? "Deshacer: " + undoIndustry.objective_name + " → " +
    (lastReceipt.after.answers[undoIndustry.id] === "yes" ? "Sí" : "No") : "Deshacer";

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (event.defaultPrevented || event.repeat || exitPending !== null ||
        (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select")))) return;
      if (event.key === "Escape") { event.preventDefault(); requestExit(); return; }
      if (writing.current || event.altKey || !window.matchMedia("(any-pointer: fine)").matches) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z" && receipts.length) {
        event.preventDefault(); void undo(); return;
      }
      if (!contact || !industry || showFocus || event.ctrlKey || event.metaKey ||
        (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      const right = event.key === "ArrowRight";
      if (event.shiftKey) {
        if (right) advanceWithinRound(contacts, cursor.revisit);
        else previousContact();
      } else mark(right ? "yes" : "no");
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return <section className="industry-review" role="dialog" aria-modal="true" aria-labelledby="industry-review-title">
    <div className="industry-review-frame" data-playing={!!contact} style={edgeStyle}>
      <header className="industry-review-header">
        <button type="button" className="industry-review-icon industry-review-exit" aria-label="Salir" disabled={busy} onClick={() => requestExit()}>×</button>
        <h1 ref={titleRef} tabIndex={-1} id="industry-review-title">Asignar industrias</h1>
        <button type="button" className="industry-review-sound" aria-label="Sonido" aria-pressed={sound}
          onClick={() => {
            const enabled = !sound;
            writeIndustrySound(enabled);
            setSound(enabled);
            if (enabled) prepareIndustryAudio();
          }} title={sound ? "Sonido encendido" : "Sonido apagado"}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            {sound ? <><path d="M15 9a4 4 0 0 1 0 6" /><path d="M18 6a8 8 0 0 1 0 12" /></>
              : <path d="m16 10 5 5m0-5-5 5" />}
          </svg>
        </button>
      </header>
      {error && <p className="industry-review-error" role="alert">{error} {!snapshot && <button type="button" onClick={() => { setError(""); reload(value => value + 1); }}>Reintentar</button>}</p>}
      {!snapshot ? (!error && <p role="status">Cargando revisión…</p>) : !industries.length ?
        <div className="industry-review-state"><h2>No hay industrias activas</h2><button type="button" onClick={openObjectives}>Ir a Objetivos</button><button type="button" onClick={exit}>Volver</button></div> :
      !contact ? <div className="industry-review-state">
        <h2>{pending.length ? "Ronda lista" : "Sin pendientes"}</h2>
        {contacts.length > 0 && <dl>
          <div><dt>Contactos con prioridades</dt><dd>{contacts.filter(row => Object.values(row.answers).includes("yes")).length}</dd></div>
          <div><dt>Contactos quitados del foco</dt><dd>{contacts.filter(row => !row.networking_focus).length}</dd></div>
          <div><dt>Contactos pendientes de la sesión</dt><dd>{skipped}</dd></div>
        </dl>}
        <p className="industry-review-global-pending"><strong>{pending.length}</strong> pendientes en total</p>
        {pending.length > 0 && <button type="button" className="industry-review-primary" onClick={beginRound} disabled={busy}>Otra ronda</button>}
        <button type="button" onClick={() => void undo()} disabled={busy || !receipts.length}>Deshacer</button>
        <button type="button" onClick={exit} disabled={busy}>Volver</button>
      </div> : <>
        <div className="industry-review-progress"><div className="industry-review-counts">
          {cursor.contact + 1} de {contacts.length}</div>
          <progress aria-label="Progreso de contactos" max={contacts.length} value={cursor.contact + 1} /></div>
        <div className="industry-review-contact-row">
          <button className="industry-review-arrow" type="button" disabled={busy || !contacts.slice(0, cursor.contact).some(row => row.networking_focus)} aria-label="Contacto anterior"
            onClick={previousContact}>‹</button>
          <div className="industry-review-contact">
            <div className="industry-review-person"><span aria-hidden="true">{initialLetters(contact.display_name)}</span>
              <div><strong title={contact.display_name}>{contact.display_name}</strong>
                {contact.role && <small className="industry-review-role" title={contact.role}>{contact.role}</small>}
                {contact.company && <small title={contact.company}>{contact.company}</small>}</div></div>
            <div className="industry-review-interaction">{cursor.revisit ? "Volviste a un contacto anterior" : lastInteraction(contact)}</div>
          </div>
          <button className="industry-review-arrow" type="button" disabled={busy} aria-label="Siguiente contacto"
            onClick={() => advanceWithinRound(contacts, cursor.revisit)}>›</button>
        </div>
        {showFocus ? <div className="industry-review-state industry-review-focus">
          <p>Sin industrias asignadas</p><h2>¿Quitemos este contacto del foco?</h2><p>Podrás incluirlo después si quieres.</p>
          <button type="button" className="industry-review-primary" disabled={busy} onClick={() => void save({ kind: "remove" })}>Quitar del foco</button>
          <button type="button" disabled={busy} onClick={() => void save({ kind: "keep" })}>Mantener</button>
          <button type="button" disabled={busy} onClick={openObjectives}>Ir a Objetivos</button>
          <button type="button" disabled={busy || !receipts.length} onClick={() => void undo()}>Deshacer</button>
        </div> : <>
          <div className="industry-review-caption">
            <strong>¿Te puede ayudar con estas industrias?</strong>
            <div className="industry-review-tracker" aria-label="Respuestas por industria">
              {industries.map((item, idx) => <button type="button" key={item.id} data-answer={contact.answers[item.id] ?? "pending"}
                aria-label={item.objective_name + ": " + (contact.answers[item.id] === "yes" ? "Sí" : contact.answers[item.id] === "no" ? "No" : "Pendiente")}
                aria-current={idx === cursor.industry ? "step" : undefined} disabled={busy || !cursor.revisit}
                onClick={() => { setCursor(current => ({ ...current, industry: idx })); restoreDeck(); }} />)}
            </div>
          </div>
          <div key={contact.id + ":" + industry?.id + ":" + deckReset} className="industry-review-deck"
            data-dragging={gesture.tracking || undefined} style={cardStyle}
            onPointerDown={startGesture} onPointerMove={moveGesture} onPointerUp={endGesture}
            onPointerCancel={cancelGesture} onLostPointerCapture={cancelGesture}>
            <Swiper modules={[EffectCards]} effect="cards" initialSlide={1} allowTouchMove={false}
              watchOverflow={false} cardsEffect={{ perSlideOffset: 12, perSlideRotate: 4, slideShadows: false }}>
              {[0, 1, 2].map(slot => <SwiperSlide key={slot} aria-hidden={slot !== 1}>
                <article className="industry-review-card" data-stamp={slot === 1 ? paintAnswer ?? undefined : undefined} data-crossed={slot === 1 && gesture.intensity === 1 || undefined}>
                  {slot === 1 && paintAnswer && <b className="industry-review-stamp">{verbs[paintAnswer]}</b>}
                  <h2>{(slot === 1 ? industry : industries[Math.min(cursor.industry + 1, industries.length - 1)])?.objective_name}</h2>
                </article>
              </SwiperSlide>)}
            </Swiper>
          </div>
          <div ref={leftEdge} className="industry-review-edge" data-side="left" aria-hidden="true" />
          <div ref={rightEdge} className="industry-review-edge" data-side="right" aria-hidden="true" />
          <div className="industry-review-actions">
            <div><button type="button" className="industry-review-icon industry-review-no" disabled={busy} aria-label="No" onClick={() => mark("no")}><span aria-hidden="true">×</span></button><span aria-hidden="true">No</span></div>
            <div><button type="button" className="industry-review-icon industry-review-yes" disabled={busy} aria-label="Sí" onClick={() => mark("yes")}><span aria-hidden="true">✓</span></button><span aria-hidden="true">Sí</span></div>
          </div>
          <button type="button" className="industry-review-undo" disabled={busy || !receipts.length}
            aria-label="Deshacer" title={undoLabel} onClick={() => void undo()}><span aria-hidden="true">↶</span> Deshacer</button>
          <p className="industry-review-help">Derecha: sí · Izquierda: no</p>
        </>}
      </>}
      <div className="industry-review-completion" role="status" style={{
        "--completion-fade": completionTiming.fadeMs + "ms",
        "--completion-fade-out": (completionTiming.fadeMs + completionTiming.visibleMs) + "ms",
      } as CSSProperties}>
        {closure !== null && <div className="industry-review-completion-layout" key={closure}>
          <div className="industry-review-completion-backdrop" aria-hidden="true" />
          <div className="industry-review-completion-card">
            <span aria-hidden="true">✓</span> Contacto revisado
          </div>
        </div>}
      </div>
      {exitPending !== null && <dialog className="industry-review-exit-dialog" ref={exitDialog} aria-labelledby="industry-exit-title"
        onCancel={event => { event.preventDefault(); setExitPending(null); }}>
        <h2 id="industry-exit-title">¿Salir igual?</h2>
        <p>{exitPending === 1 ? "Te falta 1 industria de este contacto." : "Te faltan " + exitPending + " industrias de este contacto."} Los Sí ya guardados se conservan.</p>
        <div className="industry-review-exit-actions">
          <button type="button" autoFocus className="industry-review-primary" onClick={() => setExitPending(null)}>Seguir revisando</button>
          <button type="button" onClick={exit}>Salir igual</button>
        </div>
      </dialog>}
      <span className="industry-review-visually-hidden" role="status">{busy ? "Guardando respuesta" : ""}</span>
    </div>
  </section>;
}
