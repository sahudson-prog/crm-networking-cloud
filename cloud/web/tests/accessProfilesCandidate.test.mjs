import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

function load(file, deps, extra = '') {
  const module = { exports: {} };
  const js = ts.transpileModule(source(file) + extra, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  }}).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, require: (name) => deps[name] ?? {}, Error, Date });
  return module.exports;
}

test('the visible profile gives Admin priority without multiplying roles', () => {
  const { profileLabel } = load('components/AccessAdminPanel.tsx', {}, '\nexport { profileLabel };');
  const profile = (...roles) => ({ roles: roles.map(([roleCode, isActive = true]) => ({ roleCode, isActive })) });
  assert.equal(profileLabel(undefined), 'Sin registrar');
  assert.equal(profileLabel(profile(['support_admin'])), 'Sin perfil asignado');
  assert.equal(profileLabel(profile(['user'], ['beta_tester', false])), 'Usuario');
  assert.equal(profileLabel(profile(['user'], ['beta_tester'])), 'Tester');
  assert.equal(profileLabel(profile(['beta_tester'], ['system_admin'])), 'Admin');
});

test('saving a plan updates only that column and only on an existing access profile', async () => {
  const calls = [];
  const q = {
    update(v) { calls.push(['update', v]); return this; },
    eq(k, v) { calls.push(['eq', k, v]); return this; },
    select(v) { calls.push(['select', v]); return this; },
    async single() { return { data: { user_id: 'fixture' }, error: null }; }
  };
  const h = load('lib/accessAdminActions.ts', {
    './supabaseClient': { supabase: { from(name) { calls.push(['table', name]); return q; } } },
    './accessControl': { requireCurrentUserCapability: async (cap) => calls.push(['require', cap]) }
  });
  await h.saveUserPlan('fixture', 'free');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['require', 'admin.manage_access'], ['table', 'user_access_profiles'],
    ['update', { plan_code: 'free' }], ['eq', 'user_id', 'fixture'], ['select', 'user_id']
  ]);
});

test('tester changes use only the dedicated RPC and never send a privileged role', async () => {
  const calls = [];
  const h = load('lib/accessAdminActions.ts', {
    './supabaseClient': { supabase: { async rpc(...args) { calls.push(args); return { error: null }; } } },
    './accessControl': { requireCurrentUserCapability: async () => {} }
  });
  await h.setUserTester('fixture', true);
  await h.setUserTester('fixture', false);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['admin_set_user_tester_v1', { p_user_id: 'fixture', p_enabled: true }],
    ['admin_set_user_tester_v1', { p_user_id: 'fixture', p_enabled: false }]
  ]);
});
