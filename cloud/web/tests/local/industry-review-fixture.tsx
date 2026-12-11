import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { createRoot } from "react-dom/client";
import { ContactsView, HomeView, PlanningView } from "../../components/StructuralViews";
import { disposition, reviewQueue, type CardContact, type ReviewContact, type ReviewObjective } from "../../lib/industryReview";
import { applyIndustryChange, requiresIndustryWrite, type IndustryReceipt, type IndustryStore } from "../../lib/industryReviewSession";

const cycle = "fixture-cycle";
const industries: ReviewObjective[] = [
  { id: "bank", cycle_id: cycle, objective_name: "Banca", objective_type: "INDUSTRY", is_active: true },
  { id: "tech", cycle_id: cycle, objective_name: "Fintech", objective_type: "INDUSTRY", is_active: true }
];
if (new URLSearchParams(location.search).has("four-cards")) industries.push(
  { id: "health", cycle_id: cycle, objective_name: "Salud", objective_type: "INDUSTRY", is_active: true },
  { id: "media", cycle_id: cycle, objective_name: "Medios", objective_type: "INDUSTRY", is_active: true },
);
const makeContact = (id: string, display_name: string, networking_status: string): ReviewContact =>
  ({ id, display_name, networking_status, networking_focus: true, is_active: true, industries_reviewed_at: null, company: "Empresa ficticia", role: "Contacto de prueba" });
const layout = new URLSearchParams(location.search).has("layout");
const compactLayout = new URLSearchParams(location.search).has("compact-layout");
if (compactLayout) {
  industries[0].objective_name = "Consultoría alta dirección";
  industries[1].objective_name = "Servicios de artes, entretenimiento y asesoría internacional";
}
if (layout) industries[1].objective_name = "Servicios de artes, entretenimiento y asesoría internacional multidisciplinaria";
const data = reviewQueue({
  cycle, objectives: industries, assignments: [],
  contacts: [
    layout ? { ...makeContact("a", "Ana de Prueba con nombre excepcionalmente largo y apellidos compuestos", "Agradecimiento enviado"),
      company: "Compañía ficticia de denominación extraordinariamente extensa", role: "Nombre de cargo ficticio con varias palabras para truncar" }
      : compactLayout ? { ...makeContact("a", "María Josefina Valenzuela Contreras", "Agradecimiento enviado"),
        company: "Compañía de Asesoría Internacional del Pacífico", role: "Producto" }
      : makeContact("a", "Ana de Prueba", "Agradecimiento enviado"),
    layout ? { ...makeContact("b", "Beto de Prueba", "Contactado"), company: "", role: "" }
      : makeContact("b", "Beto de Prueba", "Contactado"),
    makeContact("c", "Carla de Prueba", "Pendiente"), ...(new URLSearchParams(location.search).has("stress") || compactLayout ?
      Array.from({ length: compactLayout ? 302 : new URLSearchParams(location.search).has("tight-round") ? 18 : 597 }, (_, i) => makeContact("extra-" + i, "Persona ficticia " + String(i + 1).padStart(3, "0"), "Pendiente")) : [])],
  activity: new Map([["a", { count: 1, latest: { id: "one", occurred_at: "2026-11-12T12:00:00Z", interaction_type: "call" } }]])
});
let rows = data.contacts;
let sequence = 0;
const revisions = new Map<string, string>();
const previousTokens = new Map<string, string>();
const proof = { answers: 0, writes: 0, reads: 0, undos: 0, delay: 0, failNext: false, rows: () => structuredClone(rows) };
Object.assign(window, { reviewProof: proof });
const advance = () => new Promise<void>(resolve => setTimeout(resolve, proof.delay));
const store: IndustryStore = {
  async read() {
    proof.reads++;
    rows = rows.map(row => ({...row, answers: Object.fromEntries(
      Object.entries(row.answers).map(([id, answer]) => [id, answer === "yes" ? answer : null])
    )}));
    revisions.clear();
    previousTokens.clear();
    const contacts = rows.filter(row => disposition(row) === "pending");
    return structuredClone({ contacts, industries });
  },
  async save(contactId, change) {
    const before = rows.find(r => r.id === contactId);
    if (!before) throw Error("Contacto no encontrado");
    const writes = requiresIndustryWrite(before, change);
    if (writes) {
      await advance();
      if (proof.failNext) { proof.failNext = false; throw Error("Fallo ficticio"); }
    }
    const after = applyIndustryChange(before,change);
    const token = String(++sequence);
    previousTokens.set(token, revisions.get(contactId) ?? "");
    revisions.set(contactId, token);
    rows = rows.map(r => r.id === contactId ? after : r);
    proof.answers++; if (writes) proof.writes++;
    return structuredClone({ before, after, token });
  },
  async undo(receipt: IndustryReceipt) {
    await advance();
    if (revisions.get(receipt.after.id) !== receipt.token) throw Error("El contacto cambió luego de la respuesta");
    revisions.set(receipt.after.id, previousTokens.get(receipt.token) ?? "");
    rows = rows.map(r => r.id === receipt.before.id ? receipt.before : r);
    proof.undos++;
    return structuredClone(receipt.before);
  }
};
Object.assign(window, { createIndustryFixtureStore: () => ({...store, close: () => {}}) });
const timingListeners = new Set<() => void>();
function App() {
  const path=usePathname();
  const router=useRouter();
  function go(next:string){router.push(next + location.search);}
  return <main>
    <p>Prueba local. Los contactos y el guardado son ficticios.</p>
    <nav>{(["Contactos", "Planificar"] as const).map(name => <button type="button" key={name}
      onClick={()=>go("/"+name.toLowerCase())}>{name}</button>)}</nav>
    {path==="/" && <HomeView/>}
    {path==="/contactos" && <ContactsView/>}
    {path==="/planificar" && <PlanningView/>}
    {path==="/objetivos" && <><h1>Objetivos</h1><button type="button" onClick={()=>history.back()}>Volver al juego</button></>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
