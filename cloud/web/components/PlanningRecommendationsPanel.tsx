"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardDetails } from "../lib/dashboardDetails";
import { cleanContactCompany, cleanContactRole, joinCompact } from "../lib/format";
import { matchingReferralContacts, planningRecommendationCopy, planningRecommendations, referralMatchEvidence, type PlanningRecommendation, type PlanningReferral } from "../lib/planningRecommendations";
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
type ReferralIntent = "create" | "select" | "confirm";
const thanksMessage = "Hola, gracias por el café y por tu tiempo.";
const thanksSubject = "Agradecimiento por el café";

const omissionPrefix = "coffeecito.planificar.omit.v1:";
const noOwner = () => null;
const noOmissions: ReadonlySet<string> = new Set();
function readOmissions(owner: string): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(omissionPrefix + owner) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, expiration]) => /^(thank|referral):/.test(id) &&
      typeof expiration === "number" && Number.isFinite(expiration) && expiration > Date.now()));
  } catch { return {}; }
}

export function PlanningRecommendationsPanel({ snapshot, details, referrals, busy, failed, onRetry }: Props) {
  const owner = useSyncExternalStore(subscribeSharedReadOwner, getSharedReadOwner, noOwner);
  const [omissions, setOmissions] = useState<{ owner: string; entries: Record<string, number> } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editor, setEditor] = useState<{ card: ReferralCard; contacts: DashboardDetails["contacts"]; intent: ReferralIntent } | null>(null);
  const [thanks, setThanks] = useState<ThankCard | null>(null);
  const [openWrite, setOpenWrite] = useState<string | null>(null);
  const [openMatch, setOpenMatch] = useState<string | null>(null);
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
    const entries = { ...readOmissions(scoped.owner), ...scoped.entries, [card.id]: Date.now() + 90 * 86_400_000 };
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

  async function editReferral(card: ReferralCard, intent: ReferralIntent, button: HTMLButtonElement) {
    if (pending) return;
    opener.current = button;
    setPending(true);
    setAnnouncement("");
    try {
      const [referral, contacts] = await Promise.all([readPlanningReferral(card.referral.id, card.contact.id), readAllActiveContacts(true)]);
      if (!referral) {
        setAnnouncement("Este referido ya no está pendiente.");
        onRetry();
        return;
      }
      const matches = matchingReferralContacts(referral, contacts);
      const currentReferrer = contacts.find(contact => contact.id === card.contact.id);
      if (matches.length > 1 || matches[0]?.id === card.contact.id || !currentReferrer?.networking_focus
        || !["Cita concretada", "Agradecimiento enviado"].includes(currentReferrer.networking_status)) {
        setAnnouncement("Este referido necesita revisión en la ficha del contacto.");
        onRetry();
        return;
      }
      if ((intent === "create" && matches.length > 0) || (intent === "confirm" && (!card.matchId || matches[0]?.id !== card.matchId))) {
        setAnnouncement("Cambió la posible coincidencia. Revisa la sugerencia actualizada.");
        onRetry();
        return;
      }
      setEditor({ card: { ...card, contact: currentReferrer, referral, matchId: matches[0]?.id ?? null },
        contacts: contacts.filter(contact => contact.id !== currentReferrer.id), intent });
    } catch {
      setAnnouncement("No pudimos abrir el referido. Intenta de nuevo.");
    } finally { setPending(false); }
  }

  function reloadContactOptions() {
    const referralId = editor?.card.referral.id;
    if (!referralId) return;
    void readAllActiveContacts(true).then(contacts => setEditor(current => current?.card.referral.id === referralId
      ? { ...current, contacts: contacts.filter(contact => contact.id !== current.card.contact.id) } : current)).catch(() => {
        setAnnouncement("No pudimos actualizar las fichas. La ficha ya creada no se vuelve a crear.");
    });
  }

  function row(card: PlanningRecommendation) {
    const { contact } = card;
    const subtitle = joinCompact([cleanContactRole(contact.role), cleanContactCompany(contact.company)]);
    const initials = contact.display_name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toLocaleUpperCase("es-CL");
    const candidate = card.kind === "referral" && card.matchId ? details?.contacts.find(item => item.id === card.matchId) : undefined;
    const candidateContext = candidate ? joinCompact([cleanContactRole(candidate.role), cleanContactCompany(candidate.company)]) : "";
    const match = candidate && card.kind === "referral" ? referralMatchEvidence(card.referral, candidate) : null;
    const copy = planningRecommendationCopy(card, Boolean(match?.email || match?.phone));
    const matchId = "planning-referral-match-" + card.id;
    const writeId = "planning-write-" + card.id;
    const writeExpanded = openWrite === card.id;
    const email = card.kind === "thank" && card.email ? "mailto:" + encodeURIComponent(card.email)
      + "?subject=" + encodeURIComponent(thanksSubject) + "&body=" + encodeURIComponent(thanksMessage) : null;
    const whatsapp = card.kind === "thank" && card.whatsapp ? "https://wa.me/" + card.whatsapp + "?text=" + encodeURIComponent(thanksMessage) : null;
    const matchExpanded = openMatch === card.id;
    return <li key={card.id} className="planning-recommendation">
      <span className="planning-recommendation-avatar" aria-hidden="true">{initials}</span>
      <div className="planning-recommendation-body">
        <h4 className="planning-recommendation-name">{contact.display_name}</h4>
        {subtitle && <span className="planning-recommendation-meta">{subtitle}</span>}
        <p>{copy}</p>
        {candidate && match && <p className="planning-recommendation-match-evidence">
          Posible coincidencia: <strong>{candidate.display_name}</strong>{candidateContext ? " · " + candidateContext : ""}
          {match.email && <> · Correo: <strong>{match.email}</strong></>}
          {match.phone && <> · Teléfono: <strong>{match.phone}</strong></>}
        </p>}
      </div>
      <div className="planning-recommendation-action">
        {card.kind === "thank" ? <>
          {email && whatsapp ? <Button className="planning-recommendation-primary" tone="primary"
            aria-expanded={writeExpanded} aria-controls={writeId} onClick={() => setOpenWrite(writeExpanded ? null : card.id)}>Escribir</Button>
            : email ? <a className="button primary planning-recommendation-primary" href={email}>Escribir</a>
            : whatsapp ? <a className="button primary planning-recommendation-primary" target="_blank" rel="noreferrer" href={whatsapp}>Escribir</a> : null}
          <Button className="planning-recommendation-primary" disabled={pending} onClick={event => {
            opener.current = event.currentTarget;
            setThanks(card);
          }}>Ya lo hice</Button>
          {email && whatsapp && <div className="planning-recommendation-match" hidden={!writeExpanded} id={writeId}>
            <div className="planning-recommendation-match-actions">
              <a className="button secondary planning-recommendation-primary" href={email}>Correo</a>
              <a className="button secondary planning-recommendation-primary" target="_blank" rel="noreferrer" href={whatsapp}>WhatsApp</a>
            </div>
          </div>}
        </> : candidate ? <>
          <Button className="planning-recommendation-primary" tone={matchExpanded ? "secondary" : "primary"} aria-expanded={matchExpanded} aria-controls={matchId}
            onClick={() => setOpenMatch(matchExpanded ? null : card.id)}>¿Es la misma persona?</Button>
          <div className="planning-recommendation-match" id={matchId} hidden={!matchExpanded}>
            <div className="planning-recommendation-match-actions">
              <Button className="planning-recommendation-primary" tone="primary" disabled={pending} onClick={event => void editReferral(card, "confirm", event.currentTarget)}>Vincular ficha</Button>
              <Button className="planning-recommendation-primary" disabled={pending} onClick={event => void editReferral(card, "select", event.currentTarget)}>Elegir otra ficha</Button>
            </div>
          </div>
        </> : <>
          <Button className="planning-recommendation-primary" tone="primary" disabled={pending} onClick={event => void editReferral(card, "create", event.currentTarget)}>Crear contacto</Button>
          <Button className="planning-recommendation-primary" disabled={pending} onClick={event => void editReferral(card, "select", event.currentTarget)}>Vincular contacto</Button>
        </>}
        {scoped && <button className="planning-recommendation-omit" type="button" aria-label={"Omitir sugerencia para " + contact.display_name}
          onClick={event => omit(card, event.currentTarget)}>Omitir</button>}
      </div>
    </li>;
  }

  return <Panel title="A quién contactar" className="planning-recommendations-panel" icon={<span className="planning-recommendations-moka"><CoachMokaAvatar mini /></span>}>
    {failed ? <div className="planning-recommendation-feedback" role="alert"><p>No pudimos cargar las sugerencias.</p><Button onClick={onRetry}>Reintentar</Button></div>
      : busy || !cards ? <ViewSkeleton kind="list" label="Sugerencias"/>
      : !cards.today.length && !cards.week.length ? <p className="planning-recommendation-feedback">
        {snapshot?.cycle ? "Por ahora no hay un próximo paso que podamos sugerirte." : "Inicia una búsqueda para ver a quién contactar."}</p>
      : <>{cards.today.length > 0 && <section aria-label="Hoy"><h3>Hoy</h3><ul>{cards.today.map(row)}</ul></section>}
        {cards.week.length > 0 && <section aria-label="Esta semana"><h3>Esta semana</h3><ul>{cards.week.map(row)}</ul></section>}</>}
    {announcement && <p className="planning-recommendation-feedback" role="status" tabIndex={-1}>{announcement}</p>}
    {thanks && <InteractionEditorDialog contact={thanks.contact} thanksType={thanks.email ? "email" : "message"} open
      onClose={() => { setThanks(null); returnFocus(); }} onSaved={onRetry}/>}
    {editor && <ReferralEditorDialog open contacts={editor.contacts} referral={editor.card.referral}
      entryIntent={editor.intent === "confirm" ? undefined : editor.intent}
      suggestedContactId={editor.intent === "confirm" ? editor.card.matchId ?? undefined : undefined}
      referrerContact={editor.card.contact} onClose={() => { setEditor(null); returnFocus(); }}
      onContactSaved={reloadContactOptions} onSaved={onRetry}/>}
  </Panel>;
}
