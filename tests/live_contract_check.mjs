/**
 * Read-only live public contract test over real stdio MCP child process.
 * Zero API keys, zero inference calls, zero writes.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '../bin/moss-pricing-mcp.mjs');

const child = spawn(process.execPath, [BIN_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
const responses = new Map();
const waiters = new Map();
const rl = readline.createInterface({ input: child.stdout });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (waiters.has(msg.id)) {
    const fn = waiters.get(msg.id);
    waiters.delete(msg.id);
    fn(msg);
  } else {
    responses.set(msg.id, msg);
  }
});

let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 20000);
    waiters.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'live-check', version: '1.0' } });
  assert.equal(init.result.serverInfo.name, 'moss-pricing-mcp');

  const r1 = await rpc('tools/call', { name: 'list_models', arguments: { healthy_only: true } });
  assert.ok(!r1.result.isError, r1.result.content?.[0]?.text);
  const modelsData = JSON.parse(r1.result.content[0].text);
  assert.ok(modelsData.count >= 40, `expected >=40 models, got ${modelsData.count}`);
  console.log(`LIVE list_models: PASS (count=${modelsData.count}, asof=${modelsData.pricing_asof}, fx=${modelsData.fx_usd_cny})`);

  const r2 = await rpc('tools/call', { name: 'get_model_pricing', arguments: { models: ['deepseek-v4.1-flash', 'minimax-m3.1-flash', 'minimax-m4'] } });
  assert.ok(!r2.result.isError);
  const priceData = JSON.parse(r2.result.content[0].text);
  assert.equal(priceData.found_count, 3);
  assert.deepEqual(priceData.not_found, []);
  console.log(`LIVE get_model_pricing: PASS (found=${priceData.found_count})`);

  const r3 = await rpc('tools/call', { name: 'estimate_cost', arguments: { input_tokens: 100000, cached_input_tokens: 60000, output_tokens: 20000, limit: 5 } });
  assert.ok(!r3.result.isError);
  const estData = JSON.parse(r3.result.content[0].text);
  assert.equal(estData.returned_count, 5);
  assert.ok(estData.ranked[0].total_cny <= estData.ranked[4].total_cny);
  console.log(`LIVE estimate_cost: PASS (cheapest=${estData.ranked[0].id} ${estData.ranked[0].total_cny} CNY / $${estData.ranked[0].total_usd_est})`);

  const r4 = await rpc('tools/call', { name: 'get_plans_and_status', arguments: {} });
  assert.ok(!r4.result.isError);
  const psText = r4.result.content[0].text;
  const psData = JSON.parse(psText);
  assert.equal(typeof psData.service_status.ok, 'boolean');
  assert.ok(Array.isArray(psData.plans) && psData.plans.length >= 1);
  // Ensure sanitized status never leaks internal pool names or hidden variants
  for (const leak of ['aggregator', 'official C-', 'deepseek-v4.1-flash-eco', 'dodo']) {
    assert.ok(!psText.includes(leak), `leaked internal label ${leak} in get_plans_and_status`);
  }
  console.log(`LIVE get_plans_and_status: PASS (ok=${psData.service_status.ok}, channels=${psData.service_status.upstream_channels_healthy}/${psData.service_status.upstream_channels_total}, plans=${psData.plans.length}, welcome_usd=${psData.free_grants.welcome_usd})`);
} finally {
  child.stdin.end();
  child.kill();
}
console.log('LIVE CONTRACT CHECK: ALL PASS');
