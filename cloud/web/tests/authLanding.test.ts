import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGateSource = readFileSync(new URL("../components/AuthGate.tsx", import.meta.url), "utf8");
const layoutSource = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const stylesSource = readFileSync(new URL("../styles/components.css", import.meta.url), "utf8");
const tokensSource = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");

const frameSource = readFileSync(new URL("../components/LandingFrame.tsx", import.meta.url), "utf8");
const landingStyles = readFileSync(new URL("../styles/landing.css", import.meta.url), "utf8");

test("acceso usa la misma portada sin publicidad y conserva el espacio de ayuda legal", () => {
  assert.match(authGateSource, /<LandingFrame access headerAction=.*href="\/">/);
  assert.match(authGateSource, /Entra a Coffeecito/);
  assert.match(authGateSource, /aria-hidden=\{legalIntentChecked\}>Acepta los términos para continuar\./);
  assert.match(landingStyles, /\.access-hint\[aria-hidden=true\] \{ visibility: hidden;/);
  assert.match(frameSource, /Conseguir pega se hace <span>tomando cafés\.<\/span> Nosotros los ordenamos\./);
  assert.match(frameSource, /<BrandBetaWordmark \/>/);
  assert.match(frameSource, /<PublicSiteLinks \/>/);
  assert.doesNotMatch(authGateSource, /ProductSlideshow|landing-features|landing-cta/);
});

test("landing conserva una sola implementacion de los flujos Google y email", () => {
  assert.equal(authGateSource.match(/signInWithGoogleForAuth\(/g)?.length, 1);
  assert.equal(authGateSource.match(/signInWithOtp\(/g)?.length, 1);
  assert.match(authGateSource, /onClick=\{signInWithGoogle\}/);
  assert.match(authGateSource, /<details className="auth-email-fallback">/);
  assert.match(authGateSource, /<summary>Continuar con email<\/summary>/);
  assert.match(authGateSource, /\{legalIntentChecked \? \([\s\S]*<details className="auth-email-fallback">/);
  assert.match(authGateSource, /<button aria-disabled="true" className="auth-email-fallback-disabled" disabled type="button">/);
  assert.match(authGateSource, /<form onSubmit=\{signIn\}/);
  assert.match(authGateSource, /<TurnstileWidget/);
});

test("landing deja una capa de fondo reemplazable y no usa panel anidado", () => {
  assert.match(frameSource, /public-landing landing-access/);
  assert.match(frameSource, /<div className="auth-landing-background" aria-hidden="true" \/>/);
  assert.equal(/panel auth-entry-panel/.test(authGateSource), false);
  assert.match(stylesSource, /\.auth-landing-background\s*\{[\s\S]*url\("\/brand\/coffeecito-landing-bg\.webp"\)/);
  assert.match(stylesSource, /\.auth-landing-background\s*\{[\s\S]*background:[\s\S]*linear-gradient/);
});

test("wordmark carga solo Lato 900 y respeta la proporcion horizontal aprobada", () => {
  assert.match(layoutSource, /import \{ Lato \} from "next\/font\/google"/);
  assert.match(layoutSource, /variable: "--font-coffeecito-wordmark"/);
  assert.match(layoutSource, /weight: "900"/);
  assert.match(landingStyles, /\.public-landing-brand > img .*width: 48px/);
  assert.match(landingStyles, /\.public-landing-brand .*font-weight: 900/);
});

test("acceso mantiene una composición compacta y CTAs equivalentes", () => {
  assert.match(landingStyles, /\.landing-access \.auth-entry-panel \{[\s\S]*width: min\(100%, 460px\)/);
  assert.match(landingStyles, /max-height: 740px/);
  assert.match(stylesSource, /\.auth-google-button\s*\{[\s\S]*height: 52px[\s\S]*border-radius: 10px[\s\S]*font-size: 15px[\s\S]*font-weight: 600/);
  assert.match(stylesSource, /\.auth-email-fallback summary,[\s\S]*\.auth-email-fallback-disabled\s*\{[\s\S]*min-height: 52px[\s\S]*border-radius: 10px[\s\S]*font-size: 15px[\s\S]*font-weight: 600/);
  assert.match(stylesSource, /\.auth-entry-actions\s*\{[\s\S]*gap: 10px/);
  assert.match(stylesSource, /\.auth-google-button \.provider-icon\s*\{[\s\S]*filter: brightness\(0\) invert\(1\)/);
});

test("fallback email conserva details nativo con marcador oculto y foco visible", () => {
  assert.match(stylesSource, /\.auth-email-fallback summary,[\s\S]*\.auth-email-fallback-disabled\s*\{[\s\S]*list-style: none/);
  assert.match(stylesSource, /\.auth-email-fallback-disabled:disabled\s*\{[\s\S]*cursor: not-allowed/);
  assert.match(stylesSource, /\.auth-email-fallback summary::marker\s*\{[\s\S]*content: ""/);
  assert.match(stylesSource, /\.auth-email-fallback summary::-webkit-details-marker\s*\{[\s\S]*display: none/);
  assert.match(stylesSource, /\.auth-email-fallback summary:focus-visible\s*\{[\s\S]*outline: 2px solid var\(--brand-terracotta\)/);
  assert.doesNotMatch(stylesSource, /\.auth-email-fallback\s*\{\s*border-top:/);
  assert.match(stylesSource, /@media \(max-width: 640px\)[\s\S]*\.auth-brand-lockup img\s*\{[\s\S]*width: 71px/);
});

test("landing usa tokens de marca sin reemplazar tokens semanticos", () => {
  for (const token of [
    "--brand-espresso: #3b261b",
    "--brand-coffee: #8b5a3c",
    "--brand-terracotta: #c7774c",
    "--brand-apricot: #e3b18c",
    "--brand-cream: #faf4ec",
    "--brand-warm-white: #fffdfb"
  ]) {
    assert.equal(tokensSource.includes(token), true);
  }
  assert.match(tokensSource, /--crm-bg: #f6f7fb/);
  assert.match(tokensSource, /--crm-primary: #111827/);
});
