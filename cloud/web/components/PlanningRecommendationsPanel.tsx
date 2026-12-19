"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import Link from "next/link";
import type { DashboardDetails } from "../lib/dashboardDetails";
import { cleanContactCompany, cleanContactRole, joinCompact } from "../lib/format";
import { matchingReferralContacts, planningRecommendations, type PlanningRecommendation, type PlanningReferral } from "../lib/planningRecommendations";
import { readAllActiveContacts } from "../lib/cloudData";
import { readPlanningReferral } from "../lib/planningReferralRead";
import type { TrackingSnapshot } from "../lib/trackingModel";
import { ReferralEditorDialog } from "./ReferralEditorDialog";
import { StatusBadge } from "./StatusBadge";
import { Button } from "./ui/Button";
import { Panel } from "./ui/Panel";
import { ViewSkeleton } from "./ui/ViewSkeleton";

type Props = {
  snapshot: TrackingSnapshot | null; details: DashboardDetails | null;
  referrals: PlanningReferral[] | null; busy: boolean; failed: boolean; onRetry: () => void;
};

export function PlanningRecommendationsPanel({ snapshot, details, referrals, busy, failed, onRetry }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ card: Extract<PlanningRecommendation, {kind: "referral"}>; contacts: DashboardDetails["contacts"] } | null>(null);
  const [pending, setPending] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);

  const cards = !busy && !failed && snapshot && details && referrals
    ? planningRecommendations(snapshot, details.contacts, referrals, details.interactions, now) : null;
  const zone = snapshot?.cycle?.timezone_name || "America/Santiago";
  const formatter = new Intl.DateTimeFormat("es-CL", { timeZone: zone, day: "numeric", month: "short" });

  async function editReferral(card: Extract<PlanningRecommendation, {kind: "referral"}>) {
    if (pending) return;
    setPending(true);
    setAnnouncement("");
    try {
      const [referral, contacts] = await Promise.all([readPlanningReferral(card.referral.id, card.contact.id),readAllActiveContacts(true)]);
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
      setEditor({ card: { ...card, contact: currentReferrer, referral, matchId: matches[0]?.id ?? null }, contacts });
    } catch {
      setAnnouncement("No pudimos abrir el referido. Intenta de nuevo.");
    } finally { setPending(false); }
  }

  function row(card: PlanningRecommendation) {
    const { contact } = card;
    const subtitle = joinCompact([cleanContactRole(contact.role), cleanContactCompany(contact.company)]);
    const initials = contact.display_name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toLocaleUpperCase("es-CL");
    const href = "/contactos?contactId=" + encodeURIComponent(contact.id);
    const subject = encodeURIComponent("Gracias por el café");
    const emailHref = card.kind === "thank" && card.email ? "mailto:" + encodeURIComponent(card.email) + "?subject=" + subject : null;
    const whatsappHref = card.kind === "thank" && card.whatsapp ? "https://wa.me/" + card.whatsapp : null;
    const chooseChannel = Boolean(emailHref && whatsappHref);
    return <li key={card.id} className="planning-recommendation">
      <span className="planning-recommendation-avatar" aria-hidden="true">{initials}</span>
      <div className="planning-recommendation-body">
        <div className="planning-recommendation-name"><Link href={href}>{contact.display_name}</Link><StatusBadge status={contact.networking_status}/></div>
        {subtitle && <span className="planning-recommendation-meta">{subtitle}</span>}
        <p>{card.kind === "thank"
          ? "Tuviste un café el " + formatter.format(new Date(card.when)) + ". Si todavía no agradeciste, escríbele."
          : card.count > 1
            ? "Registraste " + card.count + " referidos de este contacto con datos para contactarlos. Empieza por " + card.referral.referredName + "."
            : "Registraste a " + card.referral.referredName + " como referido de este contacto. Ya tienes cómo contactarle; falta vincular su ficha."}</p>
      </div>
      <div className="planning-recommendation-action">
        {card.kind === "thank" ? <>
          {chooseChannel
            ? <Button tone="secondary" aria-expanded={expanded === card.id} onClick={() => setExpanded(expanded === card.id ? null : card.id)}>Agradecer</Button>
            : <a className="button secondary planning-recommendation-link" href={emailHref ?? whatsappHref ?? href}
              target={whatsappHref ? "_blank" : undefined} rel={whatsappHref ? "noreferrer" : undefined}>Agradecer</a>}
          {!chooseChannel && <Link className="planning-recommendation-ficha" href={href}>Marcar en ficha</Link>}
          {expanded === card.id && <div className="planning-recommendation-options">
            {card.email && <a href={"mailto:" + encodeURIComponent(card.email) + "?subject=" + subject}>Redactar correo</a>}
            {card.whatsapp && <a href={"https://wa.me/" + card.whatsapp} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}
            <Link href={href}>Abrir ficha para marcar el agradecimiento</Link>
            <small>Abrir el canal no marca el agradecimiento.</small>
          </div>}
        </> : <Button tone="secondary" disabled={pending} onClick={() => void editReferral(card)}>{card.matchId ? "Vincular contacto" : "Incorporar referido"}</Button>}
      </div>
    </li>;
  }

  return <Panel title="A quién contactar" className="planning-recommendations-panel" icon={<Users aria-hidden="true" />}>
    {failed ? <div className="planning-recommendation-feedback" role="alert"><p>No pudimos cargar las sugerencias.</p><Button onClick={onRetry}>Reintentar</Button></div>
      : busy || !cards ? <ViewSkeleton kind="list" label="Sugerencias"/>
      : !cards.today.length && !cards.week.length ? <p className="planning-recommendation-feedback">
        {snapshot?.cycle ? "Por ahora no hay un próximo paso que podamos sugerirte." : "Inicia una búsqueda para ver a quién contactar."}</p>
      : <>{cards.today.length > 0 && <section aria-label="Hoy"><h3>Hoy</h3><ul>{cards.today.map(row)}</ul></section>}
        {cards.week.length > 0 && <section aria-label="Esta semana"><h3>Esta semana</h3><ul>{cards.week.map(row)}</ul></section>}</>}
    {announcement && <p className="planning-recommendation-feedback" role="status">{announcement}</p>}
    {editor && details && <ReferralEditorDialog open contacts={editor.contacts} referral={editor.card.referral} suggestedContactId={editor.card.matchId ?? undefined}
      referrerContact={editor.card.contact} onClose={() => setEditor(null)} onSaved={onRetry}/>}
  </Panel>;
}
