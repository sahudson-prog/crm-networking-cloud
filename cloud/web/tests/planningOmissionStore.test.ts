import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PlanningOmissionError, planningOmissionKey, readPlanningOmissions, writePlanningOmission,
} from "../lib/planningOmissionStore.ts";

const id = (n: number) => "00000000-0000-0000-0000-" + n.toString().padStart(12, "0");
const scope = { owner: id(1), cycle: id(2) };
const other = { owner: id(3), cycle: id(2) };
const invite = "invite:" + scope.cycle + ":" + id(4);
const referral = "referral:" + id(5) + ":" + id(6);
const thank = "thank:" + id(5) + ":" + id(7) + ":" + id(8);
const radar = "radar:" + id(5) + ":1797850000000";
const denies = (code: PlanningOmissionError["code"]) => (error: unknown) =>
  error instanceof PlanningOmissionError && error.code === code;

type Row = { user_id: string; setting_key: string; setting_value: string; updated_at: string };
function fake() {
  let active = scope.owner, fail = false, onFinish: (() => void) | undefined, tick = 0;
  const rows = new Map<string, Row>();
  const calls: { table: string; mode: string; filters: string[]; args: unknown }[] = [];
  const rowKey = (r: Pick<Row, "user_id" | "setting_key">) => r.user_id + "/" + r.setting_key;
  const now = () => new Date(Date.UTC(2026, 11, 21, 0, 0, tick++)).toISOString();
  const client = {
    auth: { getUser: async () => ({ data: { user: active ? { id: active } : null } }) },
    from(table: string) {
      const filters: string[] = [];
      const predicates: ((r: Row) => boolean)[] = [];
      let mode = "select", batch = Infinity, input: Partial<Row> = {}, args: unknown;
      async function execute(single = false) {
        calls.push({ table, mode, filters, args });
        if (fail) return { data: null, error: { code: "42501" } };
        // Simulate owner-only RLS; save settings for two fictitious principals.
        let selected = [...rows.values()].filter(r => r.user_id === active && predicates.every(p => p(r)));
        if (mode === "insert") {
          const r = { ...input, updated_at: now() } as Row;
          selected = [];
          if (r.user_id === active && !rows.has(rowKey(r))) { rows.set(rowKey(r), r); selected = [r]; }
        } else if (mode === "update") {
          selected = selected.map(r => {
            const updated = { ...r, ...input, updated_at: now() };
            rows.set(rowKey(updated), updated);
            return updated;
          });
        }
        selected.sort((a, b) => a.setting_key.localeCompare(b.setting_key));
        onFinish?.();
        return { data: single ? selected[0] ?? null : selected.slice(0, batch), error: null };
      }
      const query = {
        select(_columns: string) { return query; },
        eq(key: keyof Row, value: string) { filters.push(key + "=" + value); predicates.push(r => r[key] === value); return query; },
        like(key: keyof Row, value: string) { filters.push(key + "~" + value); predicates.push(r => r[key].startsWith(value.slice(0, -1))); return query; },
        gt(key: keyof Row, value: string) { predicates.push(r => r[key] > value); return query; },
        order(_key: string) { return query; },
        limit(value: number) { batch = value; return query; },
        update(value: Partial<Row>) { mode = "update"; input = value; return query; },
        upsert(value: Partial<Row>, options: unknown) { mode = "insert"; input = value; args = options; return query; },
        maybeSingle() { return execute(true); },
        then(resolve: (value: unknown) => unknown) { return execute().then(resolve); },
      };
      return query;
    },
  };
  return { client: client as unknown as Parameters<typeof readPlanningOmissions>[0], rows, calls,
    switchOwner(owner: string) { active = owner; },
    rejectData() { fail = true; }, afterRead(callback: () => void) { onFinish = callback; },
  };
}

test("namespaces exact rule families and cycles; rejects unsupported and other-cycle episode keys", () => {
  assert.equal(planningOmissionKey(scope, invite), "planificar.omit.v1:" + scope.cycle + ":invite:" + id(4));
  for (const episode of [referral, thank, radar]) assert.ok(planningOmissionKey(scope, episode).endsWith(episode));
  assert.notEqual(planningOmissionKey(scope, thank), planningOmissionKey({ ...scope, cycle: id(11) }, thank));
  for (const bad of ["reconnect:" + id(5), "invite:" + id(11) + ":" + id(4), "referral:" + id(5) + ":%", "radar:" + id(5) + ":9000000000000000"])
    assert.throws(() => planningOmissionKey(scope, bad), denies("invalid_episode"));
});

test("reads and writes are scoped to the signed-in owner and cycle without any migration read-side writes", async () => {
  const f = fake();
  assert.deepEqual(await readPlanningOmissions(f.client, scope), []);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].mode, "select");
  assert.deepEqual(f.calls[0].filters, ["user_id=" + scope.owner, "setting_key~planificar.omit.v1:" + scope.cycle + ":%"]);
  await writePlanningOmission(f.client, scope, invite, "omitted", null);
  assert.deepEqual(f.calls.at(-1)?.args, { onConflict: "user_id,setting_key", ignoreDuplicates: true });
  assert.equal((await readPlanningOmissions(f.client, scope))[0]?.episode, invite);
  assert.deepEqual(await readPlanningOmissions(f.client, { ...scope, cycle: id(30) }), []);
  f.switchOwner(other.owner);
  assert.deepEqual(await readPlanningOmissions(f.client, other), []);
  const callCount = f.calls.length;
  await assert.rejects(readPlanningOmissions(f.client, scope), denies("scope_changed"));
  await assert.rejects(writePlanningOmission(f.client, scope, invite, "restored", null), denies("scope_changed"));
  assert.equal(f.calls.length, callCount);
});

test("restore remains a tombstone; duplicate and stale mutations do not override it", async () => {
  const f = fake();
  const omitted = await writePlanningOmission(f.client, scope, invite, "omitted", null);
  const restored = await writePlanningOmission(f.client, scope, invite, "restored", omitted);
  assert.notEqual(restored.updatedAt, omitted.updatedAt);
  assert.deepEqual(await writePlanningOmission(f.client, scope, invite, "restored", restored), restored);
  assert.equal(f.calls.at(-1)?.mode, "select");
  await assert.rejects(writePlanningOmission(f.client, scope, invite, "omitted", null), denies("conflict"));
  await assert.rejects(writePlanningOmission(f.client, scope, invite, "omitted", omitted), denies("conflict"));
  assert.deepEqual(await readPlanningOmissions(f.client, scope), [restored]);
  assert.equal(f.rows.size, 1);
});

test("does not treat denied requests or session revocation during load as an empty or confirmed result", async () => {
  const f = fake();
  f.rejectData();
  await assert.rejects(readPlanningOmissions(f.client, scope), denies("unavailable"));
  await assert.rejects(writePlanningOmission(f.client, scope, referral, "omitted", null), denies("unavailable"));
  assert.equal(f.rows.size, 0);
  const accountSwitch = fake();
  accountSwitch.afterRead(() => accountSwitch.switchOwner(""));
  await assert.rejects(readPlanningOmissions(accountSwitch.client, scope), denies("scope_changed"));
});

test("revalidation reads all pages without mixing another cycle or owner", async () => {
  const f = fake();
  for (let n = 100; n < 202; n++)
    await writePlanningOmission(f.client, scope, "invite:" + scope.cycle + ":" + id(n), "omitted", null);
  f.calls.length = 0;
  const rows = await readPlanningOmissions(f.client, scope);
  assert.equal(rows.length, 102);
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length);
  assert.equal(f.calls.length, 2);
});
