import assert from "node:assert/strict";
import { test } from "node:test";
import { planningOmissionRuntime } from "../lib/planningOmissionRuntime.ts";

const devOrigin = "https://wwlbxrdnrojqkhdxkzdx.supabase.co";
const prodOrigin = "https://ppowxoglqspwvsgyxlft.supabase.co";
const appOrigin = "https://coffeecito.cl";
const prod = { buildMode: "production", vercelEnvironment: "production", supabaseOrigin: prodOrigin, appOrigin, prodOptIn: "1" };

test("the canonical production deployment requires its own explicit flag", () => {
  assert.equal(planningOmissionRuntime(prod), "prod");
  for (const prodOptIn of [undefined, "", "0", "true", " 1 ", "01"]) {
    assert.equal(planningOmissionRuntime({ ...prod, prodOptIn }), "local");
  }
  assert.equal(planningOmissionRuntime({ ...prod, prodOptIn: undefined, devOptIn: "1" }), "local");
  assert.equal(planningOmissionRuntime({ ...prod, devOptIn: "1" }), "local");
});

test("production-like builds fail closed on Preview, local, test or unknown metadata", () => {
  for (const vercelEnvironment of [undefined, "", "preview", "development", "staging", "Production"]) {
    assert.equal(planningOmissionRuntime({ ...prod, vercelEnvironment }), "local");
  }
  for (const buildMode of [undefined, "development", "test", "preview"]) {
    assert.equal(planningOmissionRuntime({ ...prod, buildMode }), "local");
  }
});

test("both the canonical browser origin and the exact production Supabase origin are checked", () => {
  for (const origin of [undefined, "http://coffeecito.cl", "https://www.coffeecito.cl", "http://localhost:3002",
    "https://coffeecito-prod.vercel.app", "https://coffeecito.cl.attacker.example", appOrigin + "/"]) {
    assert.equal(planningOmissionRuntime({ ...prod, appOrigin: origin }), "local");
  }
  for (const supabaseOrigin of [undefined, devOrigin, prodOrigin + "/", prodOrigin + "/rest/v1", prodOrigin + ".other.example",
    "http://ppowxoglqspwvsgyxlft.supabase.co", "https://ppowxoglqspwvsgyxlft.supabase.co@other.example",
    "https://ppowxoglqspwvsgyxlft.supabase.co:443", "https://some-other-project.supabase.co"]) {
    assert.equal(planningOmissionRuntime({ ...prod, supabaseOrigin }), "local");
  }
});

test("the existing DEV opt-in still requires development and its own project; no cross-environment fallback", () => {
  const dev = { buildMode: "development", supabaseOrigin: devOrigin, appOrigin: "http://localhost:3002", devOptIn: "1" };
  assert.equal(planningOmissionRuntime(dev), "dev");
  assert.equal(planningOmissionRuntime({ ...dev, devOptIn: "0" }), "local");
  assert.equal(planningOmissionRuntime({ ...dev, buildMode: "production" }), "local");
  assert.equal(planningOmissionRuntime({ ...dev, supabaseOrigin: prodOrigin }), "local");
  assert.equal(planningOmissionRuntime({ ...dev, prodOptIn: "1" }), "local");
  assert.equal(planningOmissionRuntime({ ...dev, devOptIn: undefined, prodOptIn: "1" }), "local");
});
