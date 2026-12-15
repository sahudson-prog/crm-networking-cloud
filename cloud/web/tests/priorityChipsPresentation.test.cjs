const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const source = (relative) => readFileSync(join(__dirname, "..", relative), "utf8");

test("Objetivos shows three saved priority groups without levels", () => {
  const objectives = source("components/ObjectivesPage.tsx");
  assert.match(objectives, /const OBJECTIVE_PAGE_TYPES: ObjectiveType\[\] = \["INDUSTRY", "COMPANY", "ROLE"\];/);
  assert.match(objectives, /const active = rows.filter\(\(objective\) => objective.is_active\)/);
  assert.match(objectives, /Estas prioridades guiarán tu proceso actual\. Podrás etiquetar contactos y oportunidades y darles seguimiento\./);
  assert.match(objectives, /objective_name.localeCompare/);
  assert.doesNotMatch(objectives, /PriorityStars|objectivePriorityLabel|ONBOARDING_PRIORITY_GROUPS/);
  assert.match(objectives, /priorityLevel: objective.priority_level/);
});

test("archive uses a Coffeecito dialog and all priority errors use controlled copies", () => {
  const objectives = source("components/ObjectivesPage.tsx");
  const onboarding = source("components/OnboardingPriorities.tsx");
  assert.match(objectives, /<dialog ref=\{archiveDialog\}/);
  assert.doesNotMatch(objectives, /window\.confirm|error\.message/);
  assert.match(objectives, /priorityError\("archive", error\)/);
  assert.match(onboarding, /setError\(priorityError/);
  assert.doesNotMatch(onboarding, /cause\.message/);
});

test("priority menus use shared accessible navigation and onboarding keeps direct selection", () => {
  const objectives = source("components/ObjectivesPage.tsx");
  assert.match(objectives, /<Menu.Portal>/);
  for (const label of ["Editar", "Vincular contactos", "Crear oportunidad", "Archivar"]) {
    assert.match(objectives, new RegExp(label + "</Menu.Item>"));
  }
  const onboarding = source("components/OnboardingPriorities.tsx");
  assert.match(onboarding, /ONBOARDING_PRIORITY_GROUPS.map/);
  assert.match(onboarding, /aria-pressed=\{selected\}/);
  for (const content of [objectives, onboarding]) {
    assert.match(content, /icon="plus"[^\r\n]*|className="onboarding-priority-add"/);
    assert.match(content, /aria-label=\{`Agregar prioridad en/);
    assert.doesNotMatch(content, /Escribir otra/);
  }
});
