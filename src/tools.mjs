import { PUBLIC_LINKS, sanitizePlansPayload, sanitizeStatusPayload } from './client.mjs';

const VALID_CAPABILITIES = ['text', 'image', 'video', 'audio', 'file', 'tools', 'cache'];

export const TOOL_DEFINITIONS = [
  {
    name: 'list_models',
    title: 'List MOSS Models',
    description:
      'List live online MOSS models from public anonymous endpoints with optional filters by vendor, keyword, capability, health status, and minimum healthy route count.',
    inputSchema: {
      type: 'object',
      properties: {
        vendor: {
          type: 'string',
          description: 'Filter by model vendor name (case-insensitive), e.g. deepseek, anthropic, openai, google, minimax.',
        },
        query: {
          type: 'string',
          description: 'Substring filter matched against model ID or vendor.',
        },
        capability: {
          type: 'string',
          enum: VALID_CAPABILITIES,
          description: 'Filter by modality or feature capability (text, image, video, audio, file, tools, cache).',
        },
        healthy_only: {
          type: 'boolean',
          description: 'If true, return only models currently marked healthy.',
        },
        min_legs: {
          type: 'integer',
          minimum: 1,
          description: 'Minimum number of healthy serving legs.',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'get_model_pricing',
    title: 'Get Model Pricing',
    description:
      'Fetch exact per-1M-token rates (regular input, cached input, output) in CNY and estimated USD, plus context window, capabilities, long-context tiers, and active promotions for one or more MOSS models.',
    inputSchema: {
      type: 'object',
      properties: {
        models: {
          type: 'array',
          items: { type: 'string', minLength: 1 },
          minItems: 1,
          maxItems: 50,
          description: 'List of exact MOSS model IDs (case-insensitive).',
        },
      },
      required: ['models'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'estimate_cost',
    title: 'Estimate & Compare Request Cost',
    description:
      'Calculate exact request cost without double-counting cached input tokens (uncached = total_input - cached_input), respecting cache support and whole-request long-context pricing tiers, and rank models from cheapest to most expensive.',
    inputSchema: {
      type: 'object',
      properties: {
        input_tokens: {
          type: 'integer',
          minimum: 0,
          description: 'Total input token count, INCLUDING any cached_input_tokens.',
        },
        cached_input_tokens: {
          type: 'integer',
          minimum: 0,
          description: 'Cached prompt token subset of input_tokens (defaults to 0; must be <= input_tokens).',
        },
        output_tokens: {
          type: 'integer',
          minimum: 0,
          description: 'Generated output token count.',
        },
        models: {
          type: 'array',
          items: { type: 'string', minLength: 1 },
          maxItems: 50,
          description: 'Optional list of model IDs to compare. When omitted, compares all healthy online models.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of ranked models to return when comparing all models (default 10).',
        },
        currency: {
          type: 'string',
          enum: ['CNY', 'USD', 'BOTH'],
          description: 'Display currency preference (default BOTH).',
        },
      },
      required: ['input_tokens', 'output_tokens'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'get_plans_and_status',
    title: 'Get MOSS Plans & Service Status',
    description:
      'Return current public MOSS service health status, plans, balance contract rules, and new-user email free trial credit details (no API key needed).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
];

function round6(num) {
  return Math.round(num * 1_000_000) / 1_000_000;
}

function round8(num) {
  return Math.round(num * 100_000_000) / 100_000_000;
}

function toUsd(cny, fx) {
  return fx && fx > 0 ? round6(cny / fx) : null;
}

function mergeCatalog(modelsDoc, pricingDoc) {
  const modelsArr = Array.isArray(modelsDoc?.data) ? modelsDoc.data : [];
  const pricingArr = Array.isArray(pricingDoc?.data) ? pricingDoc.data : [];
  const fx = typeof pricingDoc?.fx_usd_cny === 'number' && pricingDoc.fx_usd_cny > 0 ? pricingDoc.fx_usd_cny : null;

  const modelMeta = new Map();
  for (const m of modelsArr) {
    if (m && typeof m.id === 'string') {
      modelMeta.set(m.id.toLowerCase(), m);
    }
  }

  const priceMeta = new Map();
  for (const p of pricingArr) {
    if (p && typeof p.model === 'string') {
      priceMeta.set(p.model.toLowerCase(), p);
    }
  }

  const seen = new Set();
  const merged = [];
  for (const m of modelsArr) {
    if (!m || typeof m.id !== 'string') continue;
    const key = m.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const p = priceMeta.get(key) || null;
    merged.push({
      id: m.id,
      vendor: p?.vendor || m.owned_by || 'unknown',
      healthy: Boolean(m.healthy),
      legs: typeof m.legs === 'number' ? m.legs : null,
      ctx: p?.caps?.ctx ?? null,
      modalities: Array.isArray(p?.caps?.mod) ? p.caps.mod : [],
      tools: Boolean(p?.caps?.tools),
      cache: Boolean(p?.caps?.cache),
      final_in: p?.final_in ?? null,
      final_cached_in: p?.final_cached_in ?? null,
      final_out: p?.final_out ?? null,
      long_context: p?.long_context ?? null,
      promo: p?.promo ?? null,
      alias_of: Array.isArray(p?.alias_of) ? p.alias_of : [],
    });
  }

  return {
    fx_usd_cny: fx,
    currency: pricingDoc?.currency || 'CNY',
    unit: pricingDoc?.unit || 'per_1m_tokens',
    pricing_asof: pricingDoc?.asof || null,
    items: merged,
    byKey: new Map(merged.map((x) => [x.id.toLowerCase(), x])),
    modelsCount: modelsArr.length,
    modelMeta,
  };
}

function formatModelPricing(item, fx) {
  const hasRates = typeof item.final_in === 'number' && typeof item.final_out === 'number';
  const out = {
    id: item.id,
    vendor: item.vendor,
    healthy: item.healthy,
    legs: item.legs,
    ctx: item.ctx,
    modalities: item.modalities,
    tools: item.tools,
    cache_supported: item.cache,
    price_cny_per_1m: hasRates
      ? {
          input: item.final_in,
          cached_input: item.cache ? item.final_cached_in : null,
          output: item.final_out,
        }
      : null,
    price_usd_est_per_1m:
      hasRates && fx
        ? {
            input: toUsd(item.final_in, fx),
            cached_input: item.cache && typeof item.final_cached_in === 'number' ? toUsd(item.final_cached_in, fx) : null,
            output: toUsd(item.final_out, fx),
          }
        : null,
    long_context_tier: item.long_context
      ? {
          threshold_tokens: item.long_context.threshold,
          scope: item.long_context.scope,
          price_cny_per_1m: {
            input: item.long_context.final_in,
            cached_input: item.cache ? item.long_context.final_cached_in : null,
            output: item.long_context.final_out,
          },
        }
      : null,
    promo: item.promo
      ? {
          until: item.promo.until,
          regular_cny_per_1m: {
            input: item.promo.next_final_in,
            cached_input: item.cache ? item.promo.next_final_cached_in : null,
            output: item.promo.next_final_out,
          },
          note: item.promo.note,
        }
      : null,
  };
  return out;
}

function assertNonNegInt(value, fieldName) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid parameter "${fieldName}": must be a non-negative integer.`);
  }
  return value;
}

function textResult(payload, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

export async function callTool(client, name, args = {}) {
  const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};

  if (name === 'list_models') {
    const [modelsRes, pricingRes] = await Promise.all([client.getModels(), client.getPricing()]);
    const catalog = mergeCatalog(modelsRes.data, pricingRes.data);

    let list = catalog.items;
    if (safeArgs.vendor !== undefined) {
      if (typeof safeArgs.vendor !== 'string') throw new Error('Invalid parameter "vendor": must be a string.');
      const v = safeArgs.vendor.trim().toLowerCase();
      if (v) list = list.filter((m) => m.vendor.toLowerCase() === v);
    }
    if (safeArgs.query !== undefined) {
      if (typeof safeArgs.query !== 'string') throw new Error('Invalid parameter "query": must be a string.');
      const q = safeArgs.query.trim().toLowerCase();
      if (q) list = list.filter((m) => m.id.toLowerCase().includes(q) || m.vendor.toLowerCase().includes(q));
    }
    if (safeArgs.capability !== undefined) {
      if (!VALID_CAPABILITIES.includes(safeArgs.capability)) {
        throw new Error(`Invalid parameter "capability": must be one of ${VALID_CAPABILITIES.join(', ')}.`);
      }
      const cap = safeArgs.capability;
      if (cap === 'tools') list = list.filter((m) => m.tools);
      else if (cap === 'cache') list = list.filter((m) => m.cache);
      else list = list.filter((m) => m.modalities.includes(cap));
    }
    if (safeArgs.healthy_only === true) {
      list = list.filter((m) => m.healthy);
    }
    if (safeArgs.min_legs !== undefined) {
      if (typeof safeArgs.min_legs !== 'number' || !Number.isInteger(safeArgs.min_legs) || safeArgs.min_legs < 1) {
        throw new Error('Invalid parameter "min_legs": must be an integer >= 1.');
      }
      list = list.filter((m) => typeof m.legs === 'number' && m.legs >= safeArgs.min_legs);
    }

    list = [...list].sort((a, b) => a.vendor.localeCompare(b.vendor) || a.id.localeCompare(b.id));
    const warnings = [modelsRes.warning, pricingRes.warning].filter(Boolean);

    return textResult({
      currency: catalog.currency,
      unit: catalog.unit,
      fx_usd_cny: catalog.fx_usd_cny,
      pricing_asof: catalog.pricing_asof,
      count: list.length,
      models: list.map((m) => formatModelPricing(m, catalog.fx_usd_cny)),
      stale: Boolean(modelsRes.stale || pricingRes.stale),
      ...(warnings.length ? { warnings } : {}),
    });
  }

  if (name === 'get_model_pricing') {
    if (!Array.isArray(safeArgs.models) || safeArgs.models.length === 0 || safeArgs.models.length > 50) {
      throw new Error('Invalid parameter "models": must be a non-empty array of 1-50 model IDs.');
    }
    const [modelsRes, pricingRes] = await Promise.all([client.getModels(), client.getPricing()]);
    const catalog = mergeCatalog(modelsRes.data, pricingRes.data);

    const found = [];
    const notFound = [];
    const seen = new Set();
    for (const rawId of safeArgs.models) {
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error('Invalid parameter "models": every entry must be a non-empty string.');
      }
      const key = rawId.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const item = catalog.byKey.get(key);
      if (item) found.push(formatModelPricing(item, catalog.fx_usd_cny));
      else notFound.push(rawId.trim());
    }
    const warnings = [modelsRes.warning, pricingRes.warning].filter(Boolean);
    return textResult({
      currency: catalog.currency,
      unit: catalog.unit,
      fx_usd_cny: catalog.fx_usd_cny,
      pricing_asof: catalog.pricing_asof,
      found_count: found.length,
      models: found,
      not_found: notFound,
      stale: Boolean(modelsRes.stale || pricingRes.stale),
      ...(warnings.length ? { warnings } : {}),
    });
  }

  if (name === 'estimate_cost') {
    const totalInput = assertNonNegInt(safeArgs.input_tokens, 'input_tokens');
    const cachedInput =
      safeArgs.cached_input_tokens === undefined
        ? 0
        : assertNonNegInt(safeArgs.cached_input_tokens, 'cached_input_tokens');
    const outputTokens = assertNonNegInt(safeArgs.output_tokens, 'output_tokens');
    if (cachedInput > totalInput) {
      throw new Error('Invalid parameter "cached_input_tokens": cannot exceed input_tokens.');
    }
    const currency = safeArgs.currency || 'BOTH';
    if (!['CNY', 'USD', 'BOTH'].includes(currency)) {
      throw new Error('Invalid parameter "currency": must be CNY, USD, or BOTH.');
    }
    const limit = safeArgs.limit === undefined ? 10 : safeArgs.limit;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new Error('Invalid parameter "limit": must be an integer between 1 and 50.');
    }

    const [modelsRes, pricingRes] = await Promise.all([client.getModels(), client.getPricing()]);
    const catalog = mergeCatalog(modelsRes.data, pricingRes.data);

    let targets = [];
    const notFound = [];
    if (safeArgs.models !== undefined) {
      if (!Array.isArray(safeArgs.models) || safeArgs.models.length === 0 || safeArgs.models.length > 50) {
        throw new Error('Invalid parameter "models": must be a non-empty array of 1-50 model IDs.');
      }
      const seen = new Set();
      for (const rawId of safeArgs.models) {
        if (typeof rawId !== 'string' || !rawId.trim()) {
          throw new Error('Invalid parameter "models": every entry must be a non-empty string.');
        }
        const key = rawId.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const item = catalog.byKey.get(key);
        if (item) targets.push(item);
        else notFound.push(rawId.trim());
      }
    } else {
      targets = catalog.items.filter((m) => m.healthy && typeof m.final_in === 'number' && typeof m.final_out === 'number');
    }

    const uncachedInput = totalInput - cachedInput;
    const estimates = [];
    for (const item of targets) {
      if (typeof item.final_in !== 'number' || typeof item.final_out !== 'number') {
        notFound.push(item.id);
        continue;
      }
      const lc = item.long_context;
      const longContextApplied = Boolean(
        lc && lc.scope === 'whole_request' && typeof lc.threshold === 'number' && totalInput > lc.threshold
      );
      const rateIn = longContextApplied ? lc.final_in : item.final_in;
      const rateOut = longContextApplied ? lc.final_out : item.final_out;
      const rateCached = longContextApplied ? lc.final_cached_in : item.final_cached_in;

      const cacheApplied = Boolean(item.cache && cachedInput > 0 && typeof rateCached === 'number');
      const billNormalTokens = cacheApplied ? uncachedInput : totalInput;
      const billCachedTokens = cacheApplied ? cachedInput : 0;

      const normalInputCny = (billNormalTokens * rateIn) / 1_000_000;
      const cachedInputCny = cacheApplied ? (billCachedTokens * rateCached) / 1_000_000 : 0;
      const outputCny = (outputTokens * rateOut) / 1_000_000;
      const totalCny = normalInputCny + cachedInputCny + outputCny;
      const totalUsd = catalog.fx_usd_cny ? totalCny / catalog.fx_usd_cny : null;

      const entry = {
        id: item.id,
        vendor: item.vendor,
        healthy: item.healthy,
        legs: item.legs,
        ctx: item.ctx,
        exceeds_context_window: typeof item.ctx === 'number' ? totalInput + outputTokens > item.ctx : false,
        cache_supported: item.cache,
        cache_applied: cacheApplied,
        long_context_applied: longContextApplied,
        promo_active: Boolean(item.promo),
        billed_tokens: {
          uncached_input: billNormalTokens,
          cached_input: billCachedTokens,
          output: outputTokens,
        },
        rates_cny_per_1m: {
          input: rateIn,
          cached_input: item.cache ? rateCached : null,
          output: rateOut,
        },
        total_cny_raw: totalCny,
      };
      if (currency === 'CNY' || currency === 'BOTH') {
        entry.breakdown_cny = {
          uncached_input: round8(normalInputCny),
          cached_input: round8(cachedInputCny),
          output: round8(outputCny),
        };
        entry.total_cny = round8(totalCny);
      }
      if (currency === 'USD' || currency === 'BOTH') {
        entry.total_usd_est = totalUsd !== null ? round8(totalUsd) : null;
      }
      if (!item.cache && cachedInput > 0) {
        entry.note = 'Model does not offer cached-input discount; all input tokens billed at regular input rate.';
      }
      estimates.push(entry);
    }

    estimates.sort((a, b) => a.total_cny_raw - b.total_cny_raw || a.id.localeCompare(b.id));
    const sliced = safeArgs.models ? estimates : estimates.slice(0, limit);
    const ranked = sliced.map((e, idx) => {
      const { total_cny_raw, ...rest } = e;
      return { rank: idx + 1, ...rest };
    });

    const warnings = [modelsRes.warning, pricingRes.warning].filter(Boolean);
    return textResult({
      formula: 'uncached_input = input_tokens - cached_input_tokens; no double counting',
      query: {
        input_tokens: totalInput,
        cached_input_tokens: cachedInput,
        uncached_input_tokens: uncachedInput,
        output_tokens: outputTokens,
        currency,
      },
      fx_usd_cny: catalog.fx_usd_cny,
      pricing_asof: catalog.pricing_asof,
      compared_total: estimates.length,
      returned_count: ranked.length,
      ranked,
      not_found: notFound,
      stale: Boolean(modelsRes.stale || pricingRes.stale),
      ...(warnings.length ? { warnings } : {}),
    });
  }

  if (name === 'get_plans_and_status') {
    const [plansSettled, statusSettled] = await Promise.allSettled([client.getPlans(), client.getStatus()]);
    const warnings = [];

    let plansInfo = null;
    if (plansSettled.status === 'fulfilled') {
      plansInfo = sanitizePlansPayload(plansSettled.value.data);
      if (plansSettled.value.warning) warnings.push(plansSettled.value.warning);
    } else {
      warnings.push(String(plansSettled.reason?.message || plansSettled.reason));
    }

    let statusInfo = null;
    if (statusSettled.status === 'fulfilled') {
      statusInfo = sanitizeStatusPayload(statusSettled.value.data);
      if (statusSettled.value.warning) warnings.push(statusSettled.value.warning);
    } else {
      warnings.push(String(statusSettled.reason?.message || statusSettled.reason));
    }

    if (!plansInfo && !statusInfo) {
      throw new Error(`Unable to fetch public MOSS plans or status: ${warnings.join('; ')}`);
    }

    return textResult({
      service_status: statusInfo,
      ...(plansInfo || {}),
      links: PUBLIC_LINKS,
      ...(warnings.length ? { warnings } : {}),
    });
  }

  throw new Error(`Unknown tool: ${name}`);
}
