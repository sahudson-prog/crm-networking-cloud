// No environment, provider or database. Run with node --experimental-strip-types --test.
const { registerHooks } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("only identity login may initiate OAuth; data connectors stop before any I/O", async t => {
  const requests = [];
  const unexpected = () => { throw Error("unexpected I/O"); };
  t.mock.method(globalThis, "fetch", unexpected);
  const hooks = registerHooks({
    resolve(id, ctx, next) {
      if (/\/supabaseClient(\.ts)?$/.test(id)) return {
        url: "data:text/javascript,export const supabase=globalThis.fixtureClient", shortCircuit: true
      };
      if (id === "next/server") return {
        url: "data:text/javascript,export const NextResponse=Response,NextRequest=Request", shortCircuit: true
      };
      if (id === "@supabase/supabase-js") return {
        url: "data:text/javascript,export const createClient=globalThis.fixtureClient.rpc", shortCircuit: true
      };
      return next(id.startsWith(".") && !id.endsWith(".ts") ? id + ".ts" : id, ctx);
    }
  });
  globalThis.fixtureClient = {
    rpc: t.mock.fn(unexpected),
    auth: { getSession: t.mock.fn(unexpected), signInWithOAuth: async request => { requests.push(request); return {}; } }
  };
  const storage = new Map();
  globalThis.window = {
    location: {origin:"https://fixture.invalid", href:"https://fixture.invalid/"},
    sessionStorage: {getItem:k=>storage.get(k)??null, setItem:(k,v)=>storage.set(k,v), removeItem:k=>storage.delete(k)}
  };
  t.after(() => { hooks.deregister(); delete globalThis.window; delete globalThis.fixtureClient; });
  const auth = await import("../lib/googleAuthSession.ts");
  const policy = await import("../lib/googleProductPolicy.ts");
  const access = await import("../lib/googleSyncAuthorization.ts");
  const route = await import("../app/api/google/connected-account/finalize/route.ts");
  const calendar = await import("../lib/calendarManualSyncData.ts");
  const connection = await import("../lib/connectedAccounts.ts");
  for (const op of ["contacts","calendar","email","unknown"]) {
    assert.equal(policy.googleProductOperationEnabled(op), false);
    assert.equal(await access.readGoogleOAuthOperationEligibility(op), false);
    await assert.rejects(access.requireGoogleConnectedSyncAuthorization("synthetic", op));
    await assert.rejects(auth.reconnectGoogle(op), /no está disponible/);
  }
  assert.throws(() => policy.googleDataFetch("https://fixture.invalid"), /no está disponible/);
  assert.equal(await auth.finalizeRememberedGoogleDataConnection("fake","fake",{},unexpected), null);
  assert.equal((await auth.readGoogleOAuthSession()).accessToken, "");
  assert.equal((await connection.readCurrentGoogleConnectionState()).account, null);
  await assert.rejects(calendar.updateCalendarV2({}));
  const contacts = await import("../lib/contactSyncApply.ts");
  await assert.rejects(contacts.applyContactSyncPreview({ changes: [], provider:"google" }), /no está disponible/);
  const response = await route.POST(new Proxy({}, {get:unexpected}));
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,"google_operation_disabled");
  assert.equal(requests.length,0);
  await auth.signInWithGoogleForAuth("https://fixture.invalid/cuenta");
  assert.deepEqual(requests,[{provider:"google",options:{
    redirectTo:"https://fixture.invalid/auth/callback", scopes:"openid email profile"
  }}]);
  assert.equal(globalThis.fetch.mock.callCount(),0);
  assert.equal(fixtureClient.rpc.mock.callCount(),0);
  assert.equal(fixtureClient.auth.getSession.mock.callCount(),0);
});
