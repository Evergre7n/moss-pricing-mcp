import readline from 'node:readline';

import { MossPublicClient } from './client.mjs';
import { TOOL_DEFINITIONS, callTool } from './tools.mjs';

export const SERVER_INFO = Object.freeze({
  name: 'moss-pricing-mcp',
  title: 'MOSS Public Pricing & Models MCP',
  version: '1.0.0',
});

const SUPPORTED_PROTOCOLS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
const DEFAULT_PROTOCOL = '2025-06-18';

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export async function handleMessage(msg, client) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return jsonRpcError(null, -32600, 'Invalid Request');
  }
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const id = hasId ? msg.id : null;
  const method = msg.method;

  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') {
    return hasId ? jsonRpcError(id, -32600, 'Invalid Request') : null;
  }

  // Notifications carry no id and expect no response.
  if (!hasId) {
    return null;
  }

  if (method === 'initialize') {
    const reqVer = msg.params?.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOLS.has(reqVer) ? reqVer : DEFAULT_PROTOCOL;
    return jsonRpcResult(id, {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: SERVER_INFO,
      instructions:
        'Read-only public MCP server for MOSS (https://www.moss.online). Queries anonymous live model list, per-1M-token pricing, exact cost estimates without double-counting cached tokens, and public plans/service status. No API key required.',
    });
  }

  if (method === 'ping') {
    return jsonRpcResult(id, {});
  }

  if (method === 'tools/list') {
    return jsonRpcResult(id, { tools: TOOL_DEFINITIONS });
  }

  if (method === 'tools/call') {
    const toolName = msg.params?.name;
    const toolArgs = msg.params?.arguments;
    if (typeof toolName !== 'string' || !toolName) {
      return jsonRpcError(id, -32602, 'Invalid params: tool "name" is required.');
    }
    try {
      const result = await callTool(client, toolName, toolArgs);
      return jsonRpcResult(id, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonRpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
        isError: true,
      });
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

export function startStdioServer(opts = {}) {
  const client = opts.client || new MossPublicClient(opts.clientOptions);
  const input = opts.input || process.stdin;
  const output = opts.output || process.stdout;

  const rl = readline.createInterface({
    input,
    crlfDelay: Infinity,
    terminal: false,
  });

  // Serialize handling lightly or allow concurrent responses keyed by JSON-RPC id
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(`${JSON.stringify(jsonRpcError(null, -32700, 'Parse error'))}\n`);
      return;
    }
    const response = await handleMessage(parsed, client);
    if (response !== null) {
      output.write(`${JSON.stringify(response)}\n`);
    }
  });

  return rl;
}
