# MOSS Public Pricing & Models MCP (`moss-pricing-mcp`)

[![License: Banthropic 1.0](https://img.shields.io/badge/license-Banthropic%201.0-blue.svg)](LICENSE)

Lightweight, **zero-credential, zero-dependency** read-only MCP (Model Context Protocol) server over `stdio`. Queries [MOSS](https://www.moss.online) anonymous public endpoints to discover live models, inspect exact token rates, estimate and rank request costs, and check public plans and service status — **no API key required**.

- **Website & API Key**: <https://www.moss.online>
- **Docs**: <https://www.moss.online/docs>
- **Public Endpoints**: `/v1/models` · `/v1/pricing` · `/v1/plans` · `/status`
- **Privacy & Terms**: <https://www.moss.online/privacy> · <https://www.moss.online/terms>

> **中文说明**：请见 [README.md](README.md)。

## Security & Design

- **No API key required**: Anonymous read-only HTTPS `GET` requests only. No inference calls, no secrets, no local file writes.
- **Zero runtime dependencies**: Pure Node.js ESM (`>=18.18.0`) implementing MCP stdio JSON-RPC 2.0 directly.
- **Caching & resilience**: In-memory TTL cache (`status` 30s, `models`/`pricing` 60s, `plans` 300s), 10s abort timeout, and stale-on-error fallback flagged with `stale: true`.
- **Sanitized output**: Whitelists public fields only when returning service status and plan details.

## Tools (all marked `readOnlyHint: true`)

| Tool | Description |
| --- | --- |
| `list_models` | List live online MOSS models filtered by `vendor`, `query`, `capability` (`text`, `image`, `video`, `audio`, `file`, `tools`, `cache`), `healthy_only`, and `min_legs`. |
| `get_model_pricing` | Fetch exact per-1M-token rates (regular input, cached input, output) in CNY and estimated USD, context window, capabilities, long-context tiers, and promo notes. |
| `estimate_cost` | Estimate request cost without double-counting cached tokens (`uncached = input_tokens - cached_input_tokens`), honoring cache support and `whole_request` long-context tiers, and rank models cheapest-first. |
| `get_plans_and_status` | Return sanitized public service health, available plans, contract rules, new-user email free credit info, and official links. |

## Client Configuration (`stdio`)

After publishing to npm, run via `npx` with no API key or env vars:

```json
{
  "mcpServers": {
    "moss-pricing": {
      "command": "npx",
      "args": ["-y", "moss-pricing-mcp"]
    }
  }
}
```

From a local checkout:

```json
{
  "mcpServers": {
    "moss-pricing": {
      "command": "node",
      "args": ["/path/to/moss-pricing-mcp/bin/moss-pricing-mcp.mjs"]
    }
  }
}
```

## Verification

```bash
npm test
npm run test:live
```

## License

[Banthropic 1.0](LICENSE)
