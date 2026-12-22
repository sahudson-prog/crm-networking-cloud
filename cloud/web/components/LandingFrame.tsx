import type { ReactNode } from "react";
import { BRAND_ACCESSIBLE_NAME, BrandBetaWordmark } from "./ui/BrandBetaWordmark";
import { PublicSiteLinks } from "./PublicSiteLinks";

type LandingFrameProps = {
  access?: boolean;
  headerAction: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  features?: ReactNode;
};

export function LandingFrame({ access, headerAction, actions, children, features }: LandingFrameProps) {
  return <main className={access ? "public-landing landing-access" : "public-landing"}>
    <div className="auth-landing-background" aria-hidden="true" />
    <header className="public-landing-header landing-inner">
      <div className="public-landing-brand" role="img" aria-label={BRAND_ACCESSIBLE_NAME}>
        <img src="/brand/coffeecito-isotipo.svg" alt="" width={48} height={48} />
        <BrandBetaWordmark />
      </div>
      {headerAction}
    </header>
    <section className="landing-hero landing-inner" aria-labelledby="landing-title">
      <div className="landing-proposal">
        <h1 id="landing-title">Conseguir pega se hace <span>tomando cafés.</span> Nosotros los ordenamos.</h1>
        <p className="landing-description">Organizar tu red no debería quitarte tiempo para conectar. Coffeecito ordena tus contactos, recuerda cada conversación y orienta tus próximos pasos.</p>
        {actions}
      </div>
      {children}
    </section>
    {features}
    <footer className="landing-inner landing-footer"><PublicSiteLinks /></footer>
  </main>;
}
