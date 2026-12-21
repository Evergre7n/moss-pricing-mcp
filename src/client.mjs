/**
 * Pure public read-only client for MOSS anonymous endpoints.
 * Zero API keys, zero inference calls, zero disk writes.
 */

export const PUBLIC_BASE_URL = 'https://www.moss.online';

export const PUBLIC_LINKS = Object.freeze({
  official: 'https://www.moss.online',
  docs: 'https://www.moss.online/docs',
  models: 'https://www.moss.online/v1/models',
  pricing: 'https://www.moss.online/v1/pricing',
  plans: 'https://www.moss.online/v1/plans',
  status: 'https://www.moss.online/status',
  privacy: 'https://www.moss.online/privacy',
  terms: 'https://www.moss.online/terms',
  refund: 'https://www.moss.online/refund',
});

const TTL_MS = Object.freeze({
  models: 60_000,
  pricing: 60_000,
  plans: 300_000,
  status: 30_000,
});

const DEFAULT_TIMEOUT_MS = 10_000;

export function sanitizeStatusPayload(raw) {
  const upstreams = Array.isArray(raw?.upstreams) ? raw.upstreams : [];
  const healthyCount = upstreams.filter((u) => u && u.degraded === false).length;
  return {
    ok: Boolean(raw?.ok),
    brand: 'MOSS',
    maintenance: Boolean(raw?.maintenance),
    maintenance_since: raw?.maintenance_since ?? null,
    degraded_upstreams:
      typeof raw?.degraded_upstreams === 'number' ? raw.degraded_upstreams : upstreams.length - healthyCount,
    upstream_channels_total: upstreams.length,
    upstream_channels_healthy: healthyCount,
    degraded_checks: typeof raw?.degraded_checks === 'number' ? raw.degraded_checks : 0,
  };
}

export function sanitizePlansPayload(raw) {
  const items = Array.isArray(raw?.data) ? raw.data : [];
  return {
    currency: raw?.currency || 'CNY',
    plans: items.map((p) => ({
      code: p.code,
      name: p.name,
      price_cny: p.price_cny,
      balance_usd: p.usd,
      days: p.days,
      concurrency: p.concurrency,
      estimated_tokens: p.tokens,
      key_validity_days: p.key_validity_days,
      once_only: Boolean(p.once_only),
    })),
    contract: raw?.contract
      ? {
          balance_currency: raw.contract.balance_currency,
          balance_expires: raw.contract.balance_expires,
          validity_scope: raw.contract.validity_scope,
          expiry_behavior: raw.contract.expiry_behavior,
          renewal_balance: raw.contract.renewal_balance,
          renewal_expiry: raw.contract.renewal_expiry,
          auto_renew: raw.contract.auto_renew,
        }
      : null,
    free_grants: {
      welcome_usd: raw?.grants?.welcome_usd ?? null,
      daily_checkin_usd: raw?.grants?.checkin_usd ?? null,
      how_to_claim: 'Verify your email at https://www.moss.online to claim free trial credit.',
    },
    invite_promo: raw?.invite_promo
      ? {
          enabled: Boolean(raw.invite_promo.enabled),
          active: Boolean(raw.invite_promo.active),
          reward_usd: raw.invite_promo.reward_usd,
          qualifying_plans: Array.isArray(raw.invite_promo.qualifying_plans)
            ? raw.invite_promo.qualifying_plans
            : [],
          start_at: raw.invite_promo.start_at ?? null,
          end_at: raw.invite_promo.end_at ?? null,
        }
      : null,
  };
}

export class MossPublicClient {
  /**
   * @param {{ baseUrl?: string, timeoutMs?: number, fetchImpl?: typeof fetch, now?: () => number }} [opts]
   */
  constructor(opts = {}) {
    this.baseUrl = (opts.baseUrl || PUBLIC_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    this.fetchImpl = opts.fetchImpl || globalThis.fetch;
    this.now = opts.now || (() => Date.now());
    this.cache = new Map();
  }

  async _fetchJson(key, path) {
    const now = this.now();
    const cached = this.cache.get(key);
    if (cached && now - cached.at < TTL_MS[key]) {
      return { data: cached.data, cached: true, stale: false, fetched_at: cached.iso };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const url = `${this.baseUrl}${path}`;
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'moss-pricing-mcp/1.0.0',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${path}`);
      }
      const data = await res.json();
      const iso = new Date(now).toISOString();
      this.cache.set(key, { data, at: now, iso });
      return { data, cached: false, stale: false, fetched_at: iso };
    } catch (err) {
      if (cached) {
        return {
          data: cached.data,
          cached: true,
          stale: true,
          fetched_at: cached.iso,
          warning: `Live refresh failed (${err instanceof Error ? err.message : 'network error'}); serving cached data.`,
        };
      }
      const reason = err?.name === 'AbortError' ? `request timed out after ${this.timeoutMs}ms` : (err?.message || 'network error');
      throw new Error(`Failed to fetch public MOSS endpoint ${path}: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }

  getModels() {
    return this._fetchJson('models', '/v1/models');
  }

  getPricing() {
    return this._fetchJson('pricing', '/v1/pricing');
  }

  getPlans() {
    return this._fetchJson('plans', '/v1/plans');
  }

  getStatus() {
    return this._fetchJson('status', '/status');
  }
}
