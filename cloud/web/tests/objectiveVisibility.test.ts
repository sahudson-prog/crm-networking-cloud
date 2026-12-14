import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildObjectiveMetrics } from "../lib/objectiveMetrics.ts";
import { isProductObjectiveType, type ObjectiveRow } from "../lib/readModel.ts";

const row = (id: string, name: string, type: ObjectiveRow["objective_type"], level: ObjectiveRow["priority_level"]): ObjectiveRow => ({
  id, objective_name: name, objective_name_normalized: name.toLowerCase(), objective_type: type,
  priority_level: level, objective_description: "", is_active: true, created_at: "", updated_at: ""
});

test("only industry, company and role produce priority metrics; historic levels never order them", () => {
  const objectives = [row("z", "Zeta", "INDUSTRY", "HIGH"), row("f", "Antes", "FUNCTION", "HIGH"),
    row("b", "Beta", "ROLE", "MEDIUM"), row("a", "Álamo", "COMPANY", "LOW")];
  const actual = buildObjectiveMetrics({ objectives, contacts: [], interactions: [], participants: [] });
  assert.deepEqual(actual.map(row => row.objectiveId), ["a", "b", "z"]);
  assert.equal(objectives[1].objective_type, "FUNCTION");
  assert.equal(isProductObjectiveType("FUNCTION"), false);
  assert.equal(isProductObjectiveType(undefined), false);
});

test("contact UI uses the preserving RPC without a fallback and opportunity editor keeps hidden link IDs", () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  const calls = read("../lib/cycleObjectiveActions.ts");
  assert.match(calls, /rpc\("replace_visible_contact_objectives_r2b"/);
  assert.doesNotMatch(calls, /rpc\("replace_contact_objectives_r2b"/);
  const migration = read("../../supabase/migrations/202612140003_replace_visible_contact_objectives.sql");
  assert.match(migration, /delete from public\.contact_objective_assignments[\s\S]*?and o\.objective_type in \('INDUSTRY','COMPANY','ROLE'\)/);
  const opportunity = read("../components/OpportunityEditor.tsx");
  assert.match(opportunity, /objectiveIds: row\?\.objective_ids/);
  assert.match(opportunity, /hiddenObjectiveIds=\{request\?\.opportunity\?\.hidden_objective_ids\}/);
  const selector = read("../components/ObjectiveSelector.tsx");
  assert.match(selector, /!hiddenObjectiveIds\.includes\(id\)/);
});
