import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MossPublicClient, sanitizePlansPayload, sanitizeStatusPayload } from '../src/client.mjs';
import { handleMessage } from '../src/server.mjs';
import { TOOL_DEFINITIONS, callTool } from '../src/tools.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '../bin/moss-pricing-mcp.mjs');

const FIXTURE_MODELS = {
  object: 'list',
  data: [
    { id: 'deepseek-v4.1-flash', object: 'model', owned_by: 'deepseek', healthy: true, legs: 4 },
    { id: 'minimax-m3.1-flash', object: 'model', owned_by: 'minimax', healthy: true, legs: 4 },
    { id: 'minimax-m4', object: 'model', owned_by: 'minimax', healthy: true, legs: 1 },
    { id: 'grok-4.7', object: 'model', owned_by: 'xai', healthy: true, legs: 2 },
    { id: 'hy4', object: 'model', owned_by: 'tencent', healthy: false, legs: 0 },
  ],
};

const FIXTURE_PRICING = {
  object: 'list',
  currency: 'CNY',
  unit: 'per_1m_tokens',
  asof: '2026-12-10',
  fx_usd_cny: 6.7081,
  data: [
    {
      model: 'deepseek-v4.1-flash',
      vendor: 'deepseek',
      currency: 'CNY',
      unit: 'per_1m_tokens',
      final_in: 1.0,
      final_out: 4.0,
      final_cached_in: 0.02,
      healthy: true,
      alias_of: [],
      caps: { ctx: 1000000, mod: ['text', 'image'], tools: true, cache: true },
    },
    {
      model: 'minimax-m3.1-flash',
      vendor: 'minimax',
      currency: 'CNY',
      unit: 'per_1m_tokens',
      final_in: 0.55,
      final_out: 2.2,
      final_cached_in: 0.055,
      healthy: true,
      alias_of: [],
      caps: { ctx: 1000000, mod: ['text', 'image', 'video'], tools: true, cache: true },
    },
    {
      model: 'minimax-m4',
      vendor: 'minimax',
      currency: 'CNY',
      unit: 'per_1m_tokens',
      final_in: 2.75,
      final_out: 11.0,
      final_cached_in: 0.165,
      healthy: true,
      alias_of: [],
      caps: { ctx: 1000000, mod: ['text', 'image', 'video'], tools: true, cache: false },
    },
    {
      model: 'grok-4.7',
      vendor: 'xai',
      currency: 'CNY',
      unit: 'per_1m_tokens',
      final_in: 30.0,
      final_out: 100.0,
      final_cached_in: 8.0,
      long_context: { threshold: 200000, scope: 'whole_request', final_in: 60.0, final_cached_in: 16.0, final_out: 200.0 },
      healthy: true,
      alias_of: [],
      caps: { ctx: 500000, mod: ['text', 'image', 'file'], tools: true, cache: true },
    },
    {
      model: 'hy4',
      vendor: 'tencent',
      currency: 'CNY',
      unit: 'per_1m_tokens',
      final_in: 7.8,
      final_out: 23.4,
      final_cached_in: 0.39,
      healthy: false,
      alias_of: [],
      caps: { ctx: 1000000, mod: ['text', 'image'], tools: true, cache: false },
      promo: { until: '2027-01-31', next_final_in: 15.6, next_final_out: 46.8, next_final_cached_in: 0.78, note: 'Promo through 2027-01-31' },
    },
  ],
};

const FIXTURE_PLANS = {
  object: 'list',
  currency: 'CNY',
  contract: { balance_currency: 'USD', balance_expires: false, auto_renew: false },
  grants: { welcome_usd: 0.3, checkin_usd: 0.05 },
  invite_promo: { enabled: true, active: true, reward_usd: 5.0, qualifying_plans: ['trial10'] },
  data: [
    { code: 'penny', name: 'MOSS · 初见', price_cny: 9.9, usd: 5.5, days: 3, concurrency: 6, tokens: 3437500, key_validity_days: 3, once_only: true, channels: ['dodo'] },
  ],
};

const FIXTURE_STATUS = {
  ok: true,
  brand: 'MOSS',
  degraded_upstreams: 1,
  degraded_checks: 0,
  maintenance: false,
  maintenance_since: null,
  upstreams: [
    { name: 'internal-secret-pool-1', degraded: false },
    { name: 'internal-secret-pool-2', degraded: true },
  ],
  models: ['deepseek-v4.1-flash', 'hidden-eco-variant'],
};

function makeMockClient(overrides = {}) {
  let calls = 0;
  let clock = 1_700_000_000_000;
  let failNext = false;
  const routes = {
    '/v1/models': FIXTURE_MODELS,
    '/v1/pricing': FIXTURE_PRICING,
    '/v1/plans': FIXTURE_PLANS,
    '/status': FIXTURE_STATUS,
    ...overrides,
  };
  const client = new MossPublicClient({
    baseUrl: 'https://mock.moss.test',
    now: () => clock,
    fetchImpl: async (url) => {
      calls += 1;
      if (failNext) throw new Error('simulated network blip');
      const pathName = new URL(url).pathname;
      if (!(pathName in routes)) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => routes[pathName] };
    },
  });
  return {
    client,
    getCalls: () => calls,
    advance: (ms) => { clock += ms; },
    setFail: (v) => { failNext = v; },
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

const parseText = (res) => JSON.parse(res.content[0].text);

await test('TOOL_DEFINITIONS exposes exactly 4 read-only annotated tools', async () => {
  assert.deepEqual(
    TOOL_DEFINITIONS.map((t) => t.name),
    ['list_models', 'get_model_pricing', 'estimate_cost', 'get_plans_and_status']
  );
  for (const t of TOOL_DEFINITIONS) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
  }
});

await test('list_models filters by vendor, query, capability, healthy_only, min_legs', async () => {
  const { client } = makeMockClient();
  const all = parseText(await callTool(client, 'list_models', {}));
  assert.equal(all.count, 5);

  const healthy = parseText(await callTool(client, 'list_models', { healthy_only: true, min_legs: 4 }));
  assert.deepEqual(healthy.models.map((m) => m.id), ['deepseek-v4.1-flash', 'minimax-m3.1-flash']);

  const video = parseText(await callTool(client, 'list_models', { capability: 'video' }));
  assert.deepEqual(video.models.map((m) => m.id), ['minimax-m3.1-flash', 'minimax-m4']);

  const cache = parseText(await callTool(client, 'list_models', { capability: 'cache', vendor: 'MINIMAX' }));
  assert.deepEqual(cache.models.map((m) => m.id), ['minimax-m3.1-flash']);

  const q = parseText(await callTool(client, 'list_models', { query: 'grok' }));
  assert.deepEqual(q.models.map((m) => m.id), ['grok-4.7']);
});

await test('get_model_pricing handles case-insensitive lookup, promo, long_context, and not_found', async () => {
  const { client } = makeMockClient();
  const res = parseText(await callTool(client, 'get_model_pricing', { models: ['DeepSeek-V4.1-Flash', 'grok-4.7', 'hy4', 'no-such'] }));
  assert.equal(res.found_count, 3);
  assert.deepEqual(res.not_found, ['no-such']);
  const ds = res.models.find((m) => m.id === 'deepseek-v4.1-flash');
  assert.equal(ds.price_cny_per_1m.cached_input, 0.02);
  assert.ok(ds.price_usd_est_per_1m.input > 0);
  const gr = res.models.find((m) => m.id === 'grok-4.7');
  assert.equal(gr.long_context_tier.threshold_tokens, 200000);
  const hy = res.models.find((m) => m.id === 'hy4');
  assert.equal(hy.cache_supported, false);
  assert.equal(hy.price_cny_per_1m.cached_input, null);
  assert.equal(hy.promo.until, '2027-01-31');
});

await test('estimate_cost avoids double-counting cached tokens and honors cache=false', async () => {
  const { client } = makeMockClient();
  // deepseek-v4.1-flash: in=1.0, cached=0.02, out=4.0 per 1M
  // input=1_000_000, cached=800_000, out=500_000 => uncached=200_000
  // expected = 0.2*1.0 + 0.8*0.02 + 0.5*4.0 = 0.2 + 0.016 + 2.0 = 2.216 CNY
  const res = parseText(
    await callTool(client, 'estimate_cost', {
      input_tokens: 1_000_000,
      cached_input_tokens: 800_000,
      output_tokens: 500_000,
      models: ['minimax-m4', 'deepseek-v4.1-flash'],
    })
  );
  assert.equal(res.ranked[0].id, 'deepseek-v4.1-flash');
  assert.equal(res.ranked[0].billed_tokens.uncached_input, 200_000);
  assert.equal(res.ranked[0].billed_tokens.cached_input, 800_000);
  assert.equal(res.ranked[0].cache_applied, true);
  assert.equal(res.ranked[0].total_cny, 2.216);

  // minimax-m4 has cache=false => all 1M charged at 2.75! expected = 2.75 + 0.5*11 = 8.25 CNY
  const m4 = res.ranked[1];
  assert.equal(m4.id, 'minimax-m4');
  assert.equal(m4.cache_applied, false);
  assert.equal(m4.billed_tokens.uncached_input, 1_000_000);
  assert.equal(m4.billed_tokens.cached_input, 0);
  assert.equal(m4.total_cny, 8.25);
  assert.ok(m4.note);
});

await test('estimate_cost applies whole_request long_context tier and flags ctx overflow', async () => {
  const { client } = makeMockClient();
  // grok-4.7 threshold 200k; ctx 500k; input=300k, cached=100k, out=250k (total 550k > 500k!)
  // whole_request rates: in=60, cached=16, out=200
  // expected = 0.2*60 + 0.1*16 + 0.25*200 = 12 + 1.6 + 50 = 63.6 CNY
  const res = parseText(
    await callTool(client, 'estimate_cost', {
      input_tokens: 300_000,
      cached_input_tokens: 100_000,
      output_tokens: 250_000,
      models: ['grok-4.7'],
    })
  );
  const g = res.ranked[0];
  assert.equal(g.long_context_applied, true);
  assert.equal(g.exceeds_context_window, true);
  assert.equal(g.total_cny, 63.6);
});

await test('estimate_cost rejects cached_input_tokens > input_tokens', async () => {
  const { client } = makeMockClient();
  await assert.rejects(
    () => callTool(client, 'estimate_cost', { input_tokens: 100, cached_input_tokens: 200, output_tokens: 10 }),
    /cannot exceed input_tokens/
  );
});

await test('sanitizers strip internal upstream names, hidden model lists, and payment channel slug', async () => {
  const st = sanitizeStatusPayload(FIXTURE_STATUS);
  const stText = JSON.stringify(st);
  assert.ok(!stText.includes('internal-secret-pool'));
  assert.ok(!stText.includes('hidden-eco-variant'));
  assert.equal(st.upstream_channels_total, 2);
  assert.equal(st.upstream_channels_healthy, 1);

  const pl = sanitizePlansPayload(FIXTURE_PLANS);
  assert.ok(!JSON.stringify(pl).includes('dodo'));
  assert.equal(pl.free_grants.welcome_usd, 0.3);
});

await test('client TTL cache hits and stale-on-error fallback work cleanly', async () => {
  const mock = makeMockClient();
  await mock.client.getModels();
  assert.equal(mock.getCalls(), 1);
  // Within 60s TTL -> cached
  mock.advance(30_000);
  const c2 = await mock.client.getModels();
  assert.equal(mock.getCalls(), 1);
  assert.equal(c2.cached, true);
  assert.equal(c2.stale, false);
  // Past 60s TTL + network failure -> stale fallback
  mock.advance(60_000);
  mock.setFail(true);
  const c3 = await mock.client.getModels();
  assert.equal(mock.getCalls(), 2);
  assert.equal(c3.stale, true);
  assert.ok(c3.warning);
});

await test('JSON-RPC handleMessage protocol negotiation, notification silence, and errors', async () => {
  const { client } = makeMockClient();
  const initRes = await handleMessage(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    client
  );
  assert.equal(initRes.result.protocolVersion, '2025-11-25');
  assert.equal(initRes.result.serverInfo.name, 'moss-pricing-mcp');

  const notif = await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, client);
  assert.equal(notif, null);

  const listRes = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, client);
  assert.equal(listRes.result.tools.length, 4);

  const errRes = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'unknown/method' }, client);
  assert.equal(errRes.error.code, -32601);

  const badTool = await handleMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }, client);
  assert.equal(badTool.result.isError, true);
});

await test('spawned stdio CLI answers initialize, ping, and tools/list over real pipes', async () => {
  const child = spawn(process.execPath, [BIN_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (l) => lines.push(JSON.parse(l)));

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }) + '\n');
  child.stdin.end();

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => { child.kill(); reject(new Error('stdio timeout')); }, 8000);
    child.on('exit', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error(`exit ${code}`)); });
  });
  assert.equal(lines.length, 3);
  assert.equal(lines[0].id, 1);
  assert.equal(lines[1].id, 2);
  assert.deepEqual(lines[1].result, {});
  assert.equal(lines[2].result.tools.length, 4);
});

console.log(`ALL PASSED: ${passed}/${passed}`);
