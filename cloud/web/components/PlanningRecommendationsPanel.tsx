"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import type { DashboardDetails } from "../lib/dashboardDetails";
import { cleanContactCompany, cleanContactRole, joinCompact } from "../lib/format";
import { hasReferralChannel, planningContactChannels, planningRecommendationCopy, planningRecommendations, planningUrgencyDetail, type PlanningRecommendation, type PlanningReferral } from "../lib/planningRecommendations";
import { readAllActiveContacts } from "../lib/cloudData";
import { getSharedReadOwner, subscribeSharedReadOwner } from "../lib/indicatorReads";
import { readPlanningReferral } from "../lib/planningReferralRead";
import type { TrackingSnapshot } from "../lib/trackingModel";
import { CoachMokaAvatar } from "./CoachMokaAvatar";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { ReferralEditorDialog } from "./ReferralEditorDialog";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { ViewSkeleton } from "./ui/ViewSkeleton";

type Props = {
  snapshot: TrackingSnapshot | null; details: DashboardDetails | null;
  referrals: PlanningReferral[] | null; busy: boolean; failed: boolean; onRetry: () => void;
};
type ReferralCard = Extract<PlanningRecommendation, { kind: "referral" }>;
type ThankCard = Extract<PlanningRecommendation, { kind: "thank" }>;
const thanksMessage = "Hola, gracias por el café y por tu tiempo.";
const thanksSubject = "Agradecimiento por el café";

const omissionPrefix = "coffeecito.planificar.omit.v1:";
const noOwner = () => null;
const noOmissions: ReadonlySet<string> = new Set();
function readOmissions(owner: string): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(omissionPrefix + owner) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, expiration]) => /^(thank|referral|radar):/.test(id) &&
      typeof expiration === "number" && Number.isFinite(expiration) && expiration > Date.now()));
  } catch { return {}; }
}

function RecommendationAge({ prefix, attention, detail }: {
  prefix: string; attention: PlanningRecommendation["urgency"]["attention"]; detail: string | null;
}) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const closeTimer = useRef<number | undefined>(undefined);
  const clearCloseTimer = () => window.clearTimeout(closeTimer.current);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  return <strong className="planning-recommendation-age" data-attention={attention}>
    {detail ? <Popover.Root open={open} onOpenChange={next => { clearCloseTimer(); setOpen(next); }}>
      <Popover.Trigger asChild>
        <button type="button" className="planning-recommendation-age-trigger"
          aria-label={prefix + ": ver urgencia del agradecimiento"} aria-describedby={open ? descriptionId : undefined}
          onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setOpen(true); }}
          onPointerEnter={event => { if (event.pointerType === "mouse") { clearCloseTimer(); setOpen(true); } }}
          onPointerLeave={event => {
            if (event.pointerType === "mouse" && !event.currentTarget.matches(":focus-visible")) {
              clearCloseTimer();
              closeTimer.current = window.setTimeout(() => setOpen(false), 180);
            }
          }}>{prefix}</button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="planning-recommendation-urgency-popup" aria-label="Urgencia del agradecimiento"
          align="start" sideOffset={5} collisionPadding={12} onPointerEnter={clearCloseTimer}
          onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}
          onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}>
          <span id={descriptionId}>{detail}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root> : prefix}
  </strong>;
}

export function PlanningRecommendationsPanel({ snapshot, details, referrals, busy, failed, onRetry }: Props) {
  const owner = useSyncExternalStore(subscribeSharedReadOwner, getSharedReadOwner, noOwner);
  const [omissions, setOmissions] = useState<{ owner: string; entries: Record<string, number> } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editor, setEditor] = useState<{ card: ReferralCard } | null>(null);
  const [thanks, setThanks] = useState<ThankCard | null>(null);
  const [openWrite, setOpenWrite] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);

  useEffect(() => {
    if (!owner) return;
    const sync = () => setOmissions({ owner, entries: readOmissions(owner) });
    const onStorage = (event: StorageEvent) => { if (event.key === omissionPrefix + owner || event.key === null) sync(); };
    sync();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [owner]);
  const scoped = owner && omissions?.owner === owner ? omissions : null;
  const omitted = scoped ? new Set(Object.keys(scoped.entries)) : noOmissions;
  function omit(card: PlanningRecommendation, button: HTMLButtonElement) {
    if (!scoped || getSharedReadOwner() !== scoped.owner) return;
    const entries = { ...readOmissions(scoped.owner), ...scoped.entries };
    if (card.kind === "radar") {
      // Keep only the last dismissed Radar anchor per person, without reviving
      // an unchanged recommendation at the existing 90-day generic expiry.
      const key = "radar:" + card.contact.id + ":";
      for (const id of Object.keys(entries)) if (id.startsWith(key)) delete entries[id];
    }
    entries[card.id] = card.kind === "radar" ? Number.MAX_SAFE_INTEGER : Date.now() + 90 * 86_400_000;
    try { localStorage.setItem(omissionPrefix + scoped.owner, JSON.stringify(entries)); }
    catch { /* In-memory only if this browser blocks localStorage. */ }
    setOmissions({ owner: scoped.owner, entries });
    setAnnouncement("Se omitió esta sugerencia en este navegador.");
    const panel = button.closest(".planning-recommendations-panel");
    requestAnimationFrame(() => {
      const next = [...(panel?.querySelectorAll<HTMLElement>(".planning-recommendation-primary:not([disabled])") ?? [])].find(el => el.getClientRects().length);
      (next ?? panel?.querySelector<HTMLElement>(".planning-recommendation-feedback[role=status]"))?.focus();
    });
  }

  const cards = !busy && !failed && snapshot && details && referrals
    ? planningRecommendations(snapshot, details.contacts, referrals, details.interactions, now, details.participants, omitted) : null;
  function returnFocus() {
    const button = opener.current;
    opener.current = null;
    requestAnimationFrame(() => { if (button?.isConnected) button.focus(); });
  }

  async function editReferral(card: ReferralCard, button: HTMLButtonElement) {
    if (pending) return;
    opener.current = button;
    setPending(true);
    setAnnouncement("");
    try {
      const [referral, contacts] = await Promise.all([readPlanningReferral(card.referral.id, card.contact.id), readAllActiveContacts(true)]);
      if (!referral?.updatedAt || hasReferralChannel(referral)) {
        setAnnouncement("Este referido ya no está pendiente.");
        onRetry();
        return;
      }
      const currentReferrer = contacts.find(contact => contact.id === card.contact.id);
      if (!currentReferrer?.is_active || !currentReferrer.networking_focus
        || !["Cita concretada", "Agradecimiento enviado"].includes(currentReferrer.networking_status)) {
        setAnnouncement("Este referido ya no está pendiente.");
        onRetry();
        return;
      }
      setEditor({ card: { ...card, contact: currentReferrer, referral } });
    } catch {
      setAnnouncement("No pudimos abrir el referido. Intenta de nuevo.");
    } finally { setPending(false); }
  }

  function row(card: PlanningRecommendation) {
    const { contact } = card;
    const subtitle = joinCompact([cleanContactRole(contact.role), cleanContactCompany(contact.company)]);
    const initials = contact.display_name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toLocaleUpperCase("es-CL");
    const copy = planningRecommendationCopy(card, now, snapshot?.cycle?.timezone_name);
    const writeId = "planning-write-" + card.id;
    const writeExpanded = openWrite === card.id;
    const channels = card.kind === "referral" ? planningContactChannels(contact) : card;
    const subject = card.kind === "thank" ? thanksSubject : card.kind === "radar" ? "Una novedad profesional" : "Datos de contacto del referido";
    const message = card.kind === "thank" ? thanksMessage
      : card.kind === "radar" ? "Hola, espero que estés bien. Quería contarte una novedad profesional:\n\n[Completa tu novedad aquí]"
      : "Hola, ¿me podrías compartir los datos de contacto de " + card.referral.referredName.trim().replace(/\s+/g, " ") + "? ¡Gracias!";
    const email = channels.email ? "mailto:" + encodeURIComponent(channels.email)
      + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(message) : null;
    const whatsapp = channels.whatsapp ? "https://wa.me/" + channels.whatsapp + "?text=" + encodeURIComponent(message) : null;
    return <li key={card.id} className="planning-recommendation">
      <span className="planning-recommendation-avatar" aria-hidden="true">{initials}</span>
      <div className="planning-recommendation-body">
        <h4 className="planning-recommendation-name">{contact.display_name}</h4>
        {subtitle && <span className="planning-recommendation-meta">{subtitle}</span>}
        <p>{copy.prefix && <><RecommendationAge prefix={copy.prefix} attention={card.urgency.attention} detail={planningUrgencyDetail(card, now)}/>{" "}</>}{copy.detail}</p>
      </div>
      <div className="planning-recommendation-action">
        {email && whatsapp ? <Button className="planning-recommendation-primary"
          aria-expanded={writeExpanded} aria-controls={writeId} onClick={() => setOpenWrite(writeExpanded ? null : card.id)}>Escribir</Button>
          : email ? <a className="button secondary planning-recommendation-primary" href={email}>Escribir</a>
          : whatsapp ? <a className="button secondary planning-recommendation-primary" target="_blank" rel="noreferrer" href={whatsapp}>Escribir</a> : null}
        {card.kind === "thank" ? <Button className="planning-recommendation-primary" disabled={pending} onClick={event => {
          opener.current = event.currentTarget;
          setThanks(card);
        }}>Registrar</Button> : card.kind === "referral" ? <Button className="planning-recommendation-primary" disabled={pending}
          onClick={event => void editReferral(card, event.currentTarget)}>Actualizar referido</Button> : null}
        {scoped && <button className="planning-recommendation-omit" type="button" aria-label={"Omitir sugerencia para " + contact.display_name}
          onClick={event => omit(card, event.currentTarget)}>Omitir</button>}
        {email && whatsapp && <div className="planning-recommendation-channels" hidden={!writeExpanded} id={writeId}>
          <a className="button secondary planning-recommendation-primary" href={email}>Correo</a>
          <a className="button secondary planning-recommendation-primary" target="_blank" rel="noreferrer" href={whatsapp}>WhatsApp</a>
        </div>}
      </div>
    </li>;
  }

  return <Panel title="Recomendaciones del Coach" className="planning-recommendations-panel" icon={<span className="planning-recommendations-moka"><CoachMokaAvatar mini /></span>}>
    <div className="planning-recommendations-scroll" role="region" aria-label="Lista de sugerencias"
      tabIndex={cards && (cards.today.length || cards.week.length) ? 0 : undefined}>
      <div className="planning-recommendations-content">
        {failed ? <div className="planning-recommendation-feedback" role="alert"><p>No pudimos cargar las sugerencias.</p><Button onClick={onRetry}>Reintentar</Button></div>
          : busy || !cards ? <ViewSkeleton kind="list" label="Sugerencias"/>
          : !cards.today.length && !cards.week.length ? <p className="planning-recommendation-feedback">
            {snapshot?.cycle ? "Por ahora no hay un próximo paso que podamos sugerirte." : "Inicia una búsqueda para ver a quién contactar."}</p>
          : <>{cards.today.length > 0 && <section aria-label="Hoy"><h3>Hoy</h3><ul>{cards.today.map(row)}</ul></section>}
            {cards.week.length > 0 && <section aria-label="Esta semana"><h3>Esta semana</h3><ul>{cards.week.map(row)}</ul></section>}</>}
        {announcement && <p className="planning-recommendation-feedback" role="status" tabIndex={-1}>{announcement}</p>}
      </div>
    </div>
    {thanks && <InteractionEditorDialog contact={thanks.contact} thanksType={thanks.email ? "email" : "message"} open
      onClose={() => { setThanks(null); returnFocus(); }} onSaved={onRetry}/>}
    {editor && <ReferralEditorDialog open contacts={[]} referral={editor.card.referral}
      detailsOnlyExpectedUpdatedAt={editor.card.referral.updatedAt}
      referrerContact={editor.card.contact} onClose={() => { setEditor(null); returnFocus(); }} onSaved={onRetry}/>}
  </Panel>;
}
