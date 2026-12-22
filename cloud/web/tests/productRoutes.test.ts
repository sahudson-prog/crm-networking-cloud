import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const rootRoute = source("../app/page.tsx");
const contactsRoute = source("../app/contactos/page.tsx");
const dashboardRoute = source("../app/dashboard/page.tsx");
const frame = source("../components/ApplicationFrame.tsx");
const views = source("../components/StructuralViews.tsx");
const navigation = source("../components/WorkspaceNavigation.tsx");

test("el marco protege Inicio, acceso y rutas privadas con AuthGate y Shell", () => {
  const routes = frame.match(/const privateRoute=\[(.*?)\]/)?.[1] ?? "";
  for (const route of ["/", "/ingresar", "/contactos", "/dashboard"]) assert.ok(routes.includes("'" + route + "'"));
  assert.match(frame, /privateRoute\?[\s\S]*<AuthGate publicLanding=\{path==='\/'\?<PublicLanding\/>:undefined\}><Shell>\{children\}<\/Shell><\/AuthGate>/);
  assert.match(source("../components/AuthGate.tsx"), /if \(!session\)[\s\S]*if \(publicLanding\) return publicLanding;[\s\S]*<LandingFrame access/);
});

test("Inicio conserva los enlaces directos a contactos", () => {
  assert.match(rootRoute, /<HomeView \/>/);
  assert.match(views, /get\("contactId"\)[\s\S]*contactId \? <ReadOnlyContacts view="contacts" \/>/);
});

test("Contactos conserva su ruta y navegación explícitas", () => {
  assert.match(contactsRoute, /<ContactsView \/>/);
  assert.match(views, /function ContactsView[\s\S]*<ReadOnlyContacts view="contacts" \/>/);
  assert.match(navigation, /href=\{href\('\/contactos'\)\}[\s\S]*Contactos/);
});

test("Dashboard sigue siendo alias de Inicio y la marca enlaza a Inicio", () => {
  assert.match(dashboardRoute, /<HomeView \/>/);
  assert.match(navigation, /route==='\/'&&path==='\/dashboard'/);
  assert.doesNotMatch(navigation, /href="\/dashboard"|>\s*Dashboard\s*</);
  assert.match(source("../components/ShellHeader.tsx"), /<Link href="\/"[^>]*className="shell-brand-lockup"/);
});

function source(path: string) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}
