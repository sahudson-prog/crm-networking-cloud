import assert from "node:assert/strict";
import test from "node:test";
import { createOnboardingCycleFlow } from "../lib/onboardingCycle.ts";
import { localDateTimeValue } from "../lib/networkingCycleTime.ts";
import { suggestedName } from "../lib/networkingCycleModel.ts";

const policy = async () => ({ earliest_start: "2020-01-01T00:00:00Z" });
const active = { status: "active" as const, started_at: "2025-01-01T00:00:00Z", closed_at: null, start_request_id: null };

test("conserva el activo fechado y bloquea el antiguo sin fecha sin escribir", async () => {
  for (const started_at of [active.started_at, null]) {
    const ensure = createOnboardingCycleFlow(async () => [{ ...active, started_at }],
      async () => assert.fail("no corresponde política"), async () => assert.fail("no corresponde escritura"));
    if (started_at) await ensure();
    else await assert.rejects(ensure(), /no tiene fecha/);
  }
});

test("reutiliza la solicitud al reintentar y conserva el inicio confirmado tras perder respuesta", async () => {
  let request: string | null = null;
  const writes: unknown[] = [];
  const ensure = createOnboardingCycleFlow(async () => request ? [{ ...active, start_request_id: request }] : [],
    policy, async input => {
      writes.push(input);
      assert.equal(input.name, suggestedName());
      assert.equal(input.localStart.slice(0, 10), localDateTimeValue().slice(0, 10));
      assert.equal(input.clearFocus || input.resetStatus, false);
      if (writes.length === 2) request = input.requestId;
      throw Error("desconexión");
    });
  await assert.rejects(ensure(), /desconexión/);
  await assert.rejects(ensure(), /desconexión/);
  await ensure();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
});

test("si el último proceso cerró hoy, respeta el cierre y confirma antes de avanzar", async () => {
  const closed_at = new Date(Date.now() - 60000).toISOString();
  let request: string | null = null;
  const ensure = createOnboardingCycleFlow(async () => request ? [{ ...active, start_request_id: request }]
    : [{ ...active, status: "closed", closed_at }], policy, async input => {
      assert.ok(Date.parse(input.localStart) >= Date.parse(closed_at));
      request = input.requestId;
      return "id";
    });
  await ensure();
  assert.ok(request);
});

test("una lectura fallida o una creación sin confirmación impiden avanzar", async () => {
  const fail = createOnboardingCycleFlow(async () => { throw Error("fallo de lectura"); }, policy,
    async () => assert.fail("no corresponde escritura"));
  await assert.rejects(fail(), /fallo de lectura/);
  const missing = createOnboardingCycleFlow(async () => [], policy, async () => "id");
  await assert.rejects(missing(), /confirmar/);
});
