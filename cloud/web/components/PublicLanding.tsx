"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ProductSlideshow, type ProductSlide } from "./ProductSlideshow";
import { LandingFrame } from "./LandingFrame";
import { usePublicRegistrationStatus } from "./PublicRegistrationStatus";

const slides: ProductSlide[] = [
  { id: "kanban", src: "/landing/kanban.svg", alt: "Tres columnas del tablero real de contactos: Pendiente, Contactado y Agendado, con contactos ficticios." },
  { id: "coach", src: "/landing/coach.svg", alt: "Coach de Coffeecito con recomendaciones ficticias para avanzar en tus conversaciones." },
  { id: "inicio", src: "/landing/inicio.svg", alt: "Tu networking en cifras, metas de la semana y racha de networking de Coffeecito, con datos ficticios." }
];

const features = [
  { icon: "kanban", title: "Tu red, en un kanban", body: 'De "pendiente" a "café concretado": arrastra contactos y nunca pierdas un seguimiento.' },
  { icon: "coach", title: "Coach que te lleva la gestión", body: "Ordena y automatiza tus avances." },
  { icon: "growth", title: "Networking con foco y basado en datos", body: "Para ir directo al grano." }
];

const invitationLabel = "Entrar con mi invitación";
const invitationNote = "¿Sin invitación? La mejor recomendación es la de alguien que ya la usa: pídésela.";

export function PublicLanding() {
  const registration = usePublicRegistrationStatus();
  const checking = registration.status === "checking";
  const open = registration.status === "ready" && registration.enabled;
  return <LandingFrame
    headerAction={<Link className="button primary landing-enter" href="/ingresar">Entrar</Link>}
    actions={
      <div className="landing-action-slot" aria-busy={checking}>
        {/* Measure the longest variant with the same font and wrapping, without a focusable fallback. */}
        <div className="landing-invitation landing-invitation-size" aria-hidden="true">
          <span className="button landing-cta" data-label={invitationLabel}><ArrowRight size={22} /></span>
          <p data-label={invitationNote} />
        </div>
        {!checking && <div className="landing-invitation">
          <Link href="/ingresar" className="button landing-cta">{open ? "Crear mi cuenta" : invitationLabel} <ArrowRight aria-hidden="true" size={22} /></Link>
          {!open && <p>{invitationNote}</p>}
        </div>}
      </div>
    }
    features={
      <section className="landing-features landing-inner" aria-label="Tu networking con Coffeecito">
        {features.map(feature => <article key={feature.icon}>
          <img src={`/landing/${feature.icon}-icon.svg`} alt="" width={60} height={60} />
          <h2>{feature.title}</h2><p>{feature.body}</p>
        </article>)}
      </section>
    }
  >
    <ProductSlideshow slides={slides} />
  </LandingFrame>;
}
