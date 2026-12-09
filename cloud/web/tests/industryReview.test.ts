import assert from "node:assert/strict";
import test from "node:test";
import { applyIndustryChange, requiresIndustryWrite, summarizeIndustrySession } from "../lib/industryReviewSession.ts";
import { disposition, reviewQueue, summarizeInteractions, type ReviewContact, type ReviewObjective } from "../lib/industryReview.ts";

const contact = (id: string, networking_status = "Pendiente", display_name = id, active = true, focus = true): ReviewContact =>
  ({ id, display_name, company: "", role: "", networking_status, networking_focus: focus, is_active: active, industries_reviewed_at: null });
const objective = (id: string, objective_type: ReviewObjective["objective_type"] = "INDUSTRY", is_active = true, cycle_id = "cycle"): ReviewObjective =>
  ({ id, objective_name: id, objective_type, is_active, cycle_id });
const link = (contact_id: string, objective_id: string) => ({ contact_id, objective_id });
const order = (overrides: Partial<Parameters<typeof reviewQueue>[0]>) => reviewQueue({
  cycle: "cycle", contacts: [], objectives: [objective("agro"), objective("banca")],
  assignments: [], activity: new Map(), ...overrides
});

test("una industria o una fecha de revisión dejan al contacto fuera", () => {
  const result = order({
    contacts: [contact("asignado"), contact("histórico"), {...contact("mantener"), industries_reviewed_at: "2026-12-08T00:00:00Z"}, contact("nuevo")],
    objectives: [objective("agro"), objective("hist", "INDUSTRY", false, "old")],
    assignments: [link("asignado", "agro"),link("histórico","hist")]
  });
  assert.deepEqual(result.contacts.map(c => c.id), ["nuevo"]);
  assert.deepEqual(result.contacts[0].answers, {agro: null});
});

test("No no escribe; Mantener marca la fecha; Sí resuelve sin fecha", () => {
  const [first] = order({contacts:[contact("a")]}).contacts;
  const no = { kind:"answer", industryId:"agro", value:"no" } as const;
  const yes = {...no,value:"yes"} as const;
  const now = () => "2026-12-09T02:00:00Z";
  assert.equal(requiresIndustryWrite(first,no),false);
  const partial = applyIndustryChange(first,no,now);
  assert.equal(disposition(partial),"pending");
  assert.equal(partial.industries_reviewed_at,null);
  assert.throws(() => applyIndustryChange(partial,{kind:"keep"},now),/incomplete/);
  assert.equal(requiresIndustryWrite(first,yes),true);
  const assigned=applyIndustryChange(first,yes,now);
  assert.equal(disposition(assigned),"resolved");
  assert.equal(assigned.industries_reviewed_at,null);
  assert.equal(requiresIndustryWrite(assigned,no),true);
  const allNo=applyIndustryChange(partial,{...no,industryId:"banca"},now);
  assert.equal(disposition(allNo),"focus");
  const reviewed=applyIndustryChange(allNo,{kind:"keep"},now);
  assert.equal(reviewed.industries_reviewed_at,now());
  assert.equal(disposition(reviewed),"resolved");
  assert.equal(order({contacts:[reviewed]}).contacts.length,0);
  assert.deepEqual(summarizeIndustrySession([{token:"one",before:allNo,after:reviewed}]),{resolved:1,assigned:0,removed:0});
});

test("sin prioridades va antes de estado; Empresa cuenta para ordenar, no como carta", () => {
  const result = order({
    contacts: [contact("agradecido", "Agradecimiento enviado"), contact("pendiente"), contact("inactivo", "Agendado"), contact("viejo", "Contactado"), contact("fuera", "Pendiente", "Fuera", true, false), contact("desactivado", "Pendiente", "Desactivado", false)],
    objectives: [objective("agro"), objective("empresa", "COMPANY"), objective("inactiva", "COMPANY", false), objective("anterior", "COMPANY", true, "old")],
    assignments: [link("agradecido", "empresa"), link("inactivo", "inactiva"), link("viejo", "anterior")]
  });
  assert.deepEqual(result.industries.map(o => o.id), ["agro"]);
  assert.deepEqual(result.contacts.map(c => c.id), ["inactivo", "viejo", "pendiente", "agradecido"]);
});

test("cuenta llamadas y cafés una vez; excluye futuras, inválidas y descartadas; empata por nombre e ID", () => {
  const row = (id: string, occurred_at: string, interaction_type: "call" | "calendar", metadata: { dismissed: true } | null = null) =>
    ({ id, occurred_at, interaction_type, metadata });
  const rows = [row("llamada", "2026-12-01", "call"), row("cafe", "2026-12-02", "calendar"),
    row("futura", "2027-01-01", "calendar"), row("sinfecha", "invalida", "call"), row("descartada", "2026-12-03", "calendar", { dismissed: true })];
  const activity = summarizeInteractions(rows, [
    ...["llamada", "llamada", "cafe", "futura", "sinfecha", "descartada"].map(interaction_id => ({ interaction_id, contact_id: "mas" })),
    ...["b", "a", "c"].map(contact_id => ({ interaction_id: "cafe", contact_id }))
  ], Date.parse("2026-12-09"));
  assert.equal(activity.get("mas")?.count, 2);
  const result = order({ contacts: [contact("mas", "Pendiente", "Zeta"), contact("c", "Pendiente", "Bea"),
    contact("b", "Pendiente", "Ana"), contact("a", "Pendiente", "Ana")], activity });
  assert.deepEqual(result.contacts.map(c => c.id), ["mas", "a", "b", "c"]);
});

test("sin industrias activas no hay cartas ni contacto elegible para quitar del foco", () => {
  const result = order({ contacts: [contact("foco")], objectives: [objective("empresa", "COMPANY")] });
  assert.deepEqual(result, { industries: [], contacts: [] });
});
