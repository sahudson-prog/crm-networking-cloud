import assert from "node:assert/strict";
import test from "node:test";

import {
  compatibleInteractionLifecycleRead,
  isMissingInteractionLifecycleColumn,
  legacyInteractionColumns
} from "../lib/interactionSchemaCompatibility.ts";

test("detecta solo columnas lifecycle ausentes en schema legacy", () => {
  assert.equal(isMissingInteractionLifecycleColumn({ code: "42703", message: "column interactions.is_deleted does not exist" }), true);
  assert.equal(isMissingInteractionLifecycleColumn({ code: "PGRST204", message: "prevent_reimport is missing" }), true);
  assert.equal(isMissingInteractionLifecycleColumn({ code: "42501", message: "permission denied" }), false);
  assert.equal(isMissingInteractionLifecycleColumn({ code: "42703", message: "column subject does not exist" }), false);
});

test("el fallback omite únicamente lifecycle opcional", () => {
  assert.deepEqual(
    legacyInteractionColumns(["id", "is_deleted", "subject", "prevent_reimport", "updated_at"]),
    ["id", "subject", "updated_at"]
  );
});

test("la primera página de detalles recupera metadata legacy y conserva provider, conteo y paginación", async () => {
  const projections: string[][] = [];
  const legacy = { code: "42703", message: "column interactions.is_deleted does not exist" };
  const seen: unknown[] = [];
  const read = compatibleInteractionLifecycleRead(["id", "provider", "is_deleted", "metadata"], async (cols, from: number) => {
    projections.push(cols);
    return cols.includes("is_deleted") ? { data: null, count: null, error: legacy }
      : { data: [{ id: String(from), provider: "app" }], count: 2, error: null };
  }, e => seen.push(e));
  assert.deepEqual((await read(0)).data,[{id:"0",provider:"app"}]);
  assert.deepEqual((await read(1)).data,[{id:"1",provider:"app"}]);
  assert.deepEqual(projections,[["id","provider","is_deleted","metadata"],["id","provider","metadata"],["id","provider","metadata"]]);
  assert.deepEqual(seen,[legacy]);
});

test("la compatibilidad no oculta permisos ni mezcla una página que ya leyó el contrato completo", async () => {
  const denied = { code: "42501", message: "permission denied for is_deleted" };
  const missing = { code: "PGRST204", message: "is_deleted is missing" };
  const absentOther = { code: "42703", message: "column interactions.provider does not exist" };
  const columns = ["id", "provider", "is_deleted"];
  for (const error of [denied, absentOther]) {
    let calls=0;
    const read = compatibleInteractionLifecycleRead(columns, async () => { calls++; return { error }; });
    assert.equal((await read()).error,error);
    assert.equal(calls,1);
  }
  let calls=0;
  const read = compatibleInteractionLifecycleRead(columns, async () => ({ error: ++calls===1 ? null : missing }));
  assert.equal((await read()).error,null);
  assert.equal((await read()).error,missing);
  assert.equal(calls,2);
});
