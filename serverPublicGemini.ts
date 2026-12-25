import type { Express, Request, Response } from 'express';
import { Readable } from 'node:stream';
import {
  HUB_ADMIN_FAIL_WINDOW_MS,
  HUB_ADMIN_MAX_FAILS,
  SlidingWindowLimiter,
  readHubConfigFromEnv,
  verifyAdminPasswordConstantTime,
  type HubStorageMode,
} from './serverHub.ts';

export type PublicFreeGeminiModel =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-flash-lite';

export const PUBLIC_FREE_GEMINI_MODELS: readonly PublicFreeGeminiModel[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;

export const PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE =
  '免Key公共池仅开放 Gemini 3.5 Flash Lite 与 Gemini 3.1 Flash Lite，高阶模型请切换至「Gemini Key」填入个人密钥使用。';

export const PUBLIC_FREE_UNCONFIGURED_MESSAGE =
  '免Key公共池暂未配置服务端密钥，请切换至「Gemini Key」填入个人密钥或使用「自定义渠道」。';

export const PUBLIC_FREE_PAUSED_MESSAGE =
  '站长已暂时暂停免Key公共池，请切换至「Gemini Key」填入个人密钥，或稍后再试。';

export const PUBLIC_FREE_LIVE_COMMENT_FORBIDDEN_MESSAGE =
  '为保障免Key公共池每日额度，实时点评仅在使用「Gemini Key」或「自定义渠道」时可用。';

const PLACEHOLDER_KEYS = new Set(['MY_GEMINI_API_KEY', 'YOUR_GEMINI_API_KEY']);
const DEFAULT_UPSTREAM_BASE = 'https://generativelanguage.googleapis.com';
const DEFAULT_RPM_LIMIT = 12;
const DEFAULT_DAILY_LIMIT = 500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_TRACKED_RATE_KEYS = 2000;
const PROXY_IDLE_TIMEOUT_MS = 120_000;
const PROXY_MAX_TOTAL_TIMEOUT_MS = 300_000;

export interface PublicGeminiModelQuotaInfo {
  id: PublicFreeGeminiModel;
  used: number;
  limit: number;
  remaining: number;
}

export interface PublicGeminiStatusPayload {
  available: boolean;
  enabled: boolean;
  sameOriginProxy: true;
  dateKey: string;
  models: PublicGeminiModelQuotaInfo[];
  totalUsed: number;
  totalLimit: number;
}

export interface PublicGeminiRuntimeConfig {
  apiKey: string;
  upstreamBase: string;
  rpmLimit: number;
  dailyLimits: Record<PublicFreeGeminiModel, number>;
  modelMap: Record<PublicFreeGeminiModel, string>;
}

export interface PublicGeminiHubBridge {
  storageMode: HubStorageMode;
  verifyAdminFromHeader: (
    passwordHeader: string,
    ip: string
  ) => { ok: true } | { ok: false; status: number; error: string };
  getPublicPoolEnabled: () => Promise<boolean>;
  setPublicPoolEnabled: (
    enabled: boolean
  ) => Promise<{ enabled: boolean; storageMode: HubStorageMode }>;
}

export interface PublicGeminiGatewayDeps {
  getConfig?: () => PublicGeminiRuntimeConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  hubBridge?: PublicGeminiHubBridge;
  adminPassword?: string;
}

export function isPublicFreeGeminiModel(
  model: string
): model is PublicFreeGeminiModel {
  return (
    model === 'gemini-3.5-flash-lite' || model === 'gemini-3.1-flash-lite'
  );
}

export function getFallbackPublicFreeModel(
  primary: PublicFreeGeminiModel
): PublicFreeGeminiModel {
  return primary === 'gemini-3.5-flash-lite'
    ? 'gemini-3.1-flash-lite'
    : 'gemini-3.5-flash-lite';
}

/**
 * Formats Pacific Time (America/Los_Angeles) YYYY-MM-DD date key to align
 * with Google AI Studio daily RPD reset cadence.
 */
export function getPacificDateKey(nowMs: number = Date.now()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // Fallback to UTC-8 approximation if ICU timezone data is unavailable
  }
  const shifted = new Date(nowMs - 8 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolvePublicGeminiKey(
  env: Record<string, string | undefined> = process.env
): string {
  const raw = (env.PUBLIC_GEMINI_API_KEY || env.GEMINI_API_KEY || '').trim();
  if (!raw || PLACEHOLDER_KEYS.has(raw)) {
    return '';
  }
  return raw;
}

export function resolveUpstreamBase(
  env: Record<string, string | undefined> = process.env
): string {
  const rawUpstream = (env.GEMINI_UPSTREAM_BASE ?? '').trim().replace(/\/+$/, '');
  if (!rawUpstream) return DEFAULT_UPSTREAM_BASE;
  try {
    const parsed = new URL(rawUpstream);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    // Fallback to official upstream on malformed URL
  }
  return DEFAULT_UPSTREAM_BASE;
}

function parsePositiveIntEnv(
  rawValue: string | undefined,
  fallback: number,
  maxCap: number
): number {
  const parsed = Number(rawValue);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return Math.min(maxCap, Math.floor(parsed));
  }
  return fallback;
}

export function resolvePublicGeminiRuntimeConfig(
  env: Record<string, string | undefined> = process.env
): PublicGeminiRuntimeConfig {
  const rpmLimit = parsePositiveIntEnv(
    env.PUBLIC_GEMINI_RPM_LIMIT,
    DEFAULT_RPM_LIMIT,
    300
  );
  const limit35 = parsePositiveIntEnv(
    env.PUBLIC_GEMINI_DAILY_LIMIT_35FL,
    DEFAULT_DAILY_LIMIT,
    100_000
  );
  const limit31 = parsePositiveIntEnv(
    env.PUBLIC_GEMINI_DAILY_LIMIT_31FL,
    DEFAULT_DAILY_LIMIT,
    100_000
  );

  const map35 = (env.PUBLIC_GEMINI_MODEL_35FL ?? '')
    .trim()
    .replace(/^models\//i, '');
  const map31 = (env.PUBLIC_GEMINI_MODEL_31FL ?? '')
    .trim()
    .replace(/^models\//i, '');

  return {
    apiKey: resolvePublicGeminiKey(env),
    upstreamBase: resolveUpstreamBase(env),
    rpmLimit,
    dailyLimits: {
      'gemini-3.5-flash-lite': limit35,
      'gemini-3.1-flash-lite': limit31,
    },
    modelMap: {
      'gemini-3.5-flash-lite': map35 || 'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite': map31 || 'gemini-3.1-flash-lite',
    },
  };
}

export class PublicGeminiDailyUsageTracker {
  private dateKey: string;
  private counts: Record<PublicFreeGeminiModel, number>;
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
    this.dateKey = getPacificDateKey(this.now());
    this.counts = {
      'gemini-3.5-flash-lite': 0,
      'gemini-3.1-flash-lite': 0,
    };
  }

  private ensureFreshDay(): void {
    const currentKey = getPacificDateKey(this.now());
    if (currentKey !== this.dateKey) {
      this.dateKey = currentKey;
      this.counts = {
        'gemini-3.5-flash-lite': 0,
        'gemini-3.1-flash-lite': 0,
      };
    }
  }

  increment(model: PublicFreeGeminiModel): void {
    this.ensureFreshDay();
    this.counts[model] = (this.counts[model] ?? 0) + 1;
  }

  getSnapshot(params: {
    available: boolean;
    enabled: boolean;
    dailyLimits: Record<PublicFreeGeminiModel, number>;
  }): PublicGeminiStatusPayload {
    this.ensureFreshDay();
    const models: PublicGeminiModelQuotaInfo[] = PUBLIC_FREE_GEMINI_MODELS.map(
      (id) => {
        const used = this.counts[id] ?? 0;
        const limit = params.dailyLimits[id] ?? DEFAULT_DAILY_LIMIT;
        return {
          id,
          used,
          limit,
          remaining: Math.max(0, limit - used),
        };
      }
    );
    const totalUsed = models.reduce((sum, m) => sum + m.used, 0);
    const totalLimit = models.reduce((sum, m) => sum + m.limit, 0);
    return {
      available: params.available,
      enabled: params.enabled,
      sameOriginProxy: true,
      dateKey: this.dateKey,
      models,
      totalUsed,
      totalLimit,
    };
  }
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options?: { windowMs?: number; now?: () => number }) {
    this.windowMs = options?.windowMs ?? RATE_LIMIT_WINDOW_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  checkAndConsume(
    key: string,
    limit: number
  ): { allowed: true; remaining: number } | { allowed: false; retryAfterSec: number } {
    const current = this.now();
    const cutoff = current - this.windowMs;

    if (this.buckets.size > MAX_TRACKED_RATE_KEYS) {
      for (const [bucketKey, timestamps] of this.buckets.entries()) {
        const recent = timestamps.filter((t) => t > cutoff);
        if (recent.length === 0) {
          this.buckets.delete(bucketKey);
        } else {
          this.buckets.set(bucketKey, recent);
        }
      }
    }

    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((t) => t > cutoff);

    if (recent.length >= limit) {
      const oldest = recent[0] ?? current;
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - current);
      this.buckets.set(key, recent);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    recent.push(current);
    this.buckets.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
    };
  }
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const ipFromForwarded =
    typeof rawForwarded === 'string' && rawForwarded.trim()
      ? rawForwarded.split(',')[0]?.trim()
      : '';
  return ipFromForwarded || req.ip || req.socket?.remoteAddress || 'unknown';
}

function extractRateLimitIdentity(req: Request): string {
  const ip = extractClientIp(req);
  const rawClientId = req.headers['x-client-id'];
  const clientIdStr = Array.isArray(rawClientId)
    ? rawClientId[0] ?? ''
    : typeof rawClientId === 'string'
    ? rawClientId
    : '';
  const safeClientId = clientIdStr.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return safeClientId ? `${ip}::${safeClientId}` : ip;
}

async function drainBodyQuietly(resp: globalThis.Response): Promise<void> {
  try {
    await resp.body?.cancel();
  } catch {
    // Ignore stream cancel errors
  }
}

export function registerPublicGeminiRoutes(
  app: Express,
  deps: PublicGeminiGatewayDeps = {}
): void {
  const getConfig = deps.getConfig ?? (() => resolvePublicGeminiRuntimeConfig());
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const nowFn = deps.now ?? (() => Date.now());
  const rateLimiter = new SlidingWindowRateLimiter({ now: nowFn });
  const usageTracker = new PublicGeminiDailyUsageTracker(nowFn);

  // Fallback in-memory toggle & admin verifier when hubBridge is not injected (e.g. unit tests)
  let memoryEnabled = true;
  const fallbackAdminFailLimiter = new SlidingWindowLimiter(
    HUB_ADMIN_MAX_FAILS,
    HUB_ADMIN_FAIL_WINDOW_MS
  );

  const verifyAdmin = (
    req: Request
  ): { ok: true } | { ok: false; status: number; error: string } => {
    const pwd = String(req.headers['x-admin-password'] ?? '');
    const ip = extractClientIp(req);
    if (deps.hubBridge) {
      return deps.hubBridge.verifyAdminFromHeader(pwd, ip);
    }
    const expectedPwd =
      deps.adminPassword !== undefined
        ? deps.adminPassword.trim()
        : readHubConfigFromEnv().adminPassword;
    if (!expectedPwd) {
      return {
        ok: false,
        status: 503,
        error:
          '服务端尚未配置站长密码（请在环境变量 / Secrets 中配置 HUB_ADMIN_PASSWORD 后重启生效）。',
      };
    }
    const nowMs = nowFn();
    if (fallbackAdminFailLimiter.isBlocked(ip, nowMs)) {
      return {
        ok: false,
        status: 429,
        error: '站长密码尝试失败次数过多，请 15 分钟后再试。',
      };
    }
    if (!verifyAdminPasswordConstantTime(pwd, expectedPwd)) {
      fallbackAdminFailLimiter.record(ip, nowMs);
      return {
        ok: false,
        status: 401,
        error: '站长密码不正确，请核对后重试。',
      };
    }
    fallbackAdminFailLimiter.clear(ip);
    return { ok: true };
  };

  const readPoolEnabled = async (): Promise<boolean> => {
    if (deps.hubBridge) {
      return deps.hubBridge.getPublicPoolEnabled();
    }
    return memoryEnabled;
  };

  const writePoolEnabled = async (
    nextEnabled: boolean
  ): Promise<{ enabled: boolean; storageMode: HubStorageMode }> => {
    if (deps.hubBridge) {
      return deps.hubBridge.setPublicPoolEnabled(nextEnabled);
    }
    memoryEnabled = nextEnabled;
    return { enabled: memoryEnabled, storageMode: 'memory' };
  };

  const buildStatusPayload = async (): Promise<PublicGeminiStatusPayload> => {
    const cfg = getConfig();
    const enabled = await readPoolEnabled();
    return usageTracker.getSnapshot({
      available: Boolean(cfg.apiKey),
      enabled,
      dailyLimits: cfg.dailyLimits,
    });
  };

  // 1. Public health, same-origin proxy indicator & daily quota status (never exposes secrets)
  app.get('/api/public-gemini/status', async (_req: Request, res: Response) => {
    const statusPayload = await buildStatusPayload();
    res.setHeader('Cache-Control', 'no-store');
    res.json(statusPayload);
  });

  // 2. Admin-only stats & hot toggle endpoints (constant-time HUB_ADMIN_PASSWORD check)
  app.get('/api/public-gemini/admin/stats', async (req: Request, res: Response) => {
    const auth = verifyAdmin(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const statusPayload = await buildStatusPayload();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...statusPayload,
      storageMode: deps.hubBridge?.storageMode ?? 'memory',
    });
  });

  app.post('/api/public-gemini/admin/toggle', async (req: Request, res: Response) => {
    const auth = verifyAdmin(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled 参数必须为布尔值。' });
      return;
    }
    try {
      const result = await writePoolEnabled(body.enabled);
      const statusPayload = await buildStatusPayload();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        ...statusPayload,
        enabled: result.enabled,
        storageMode: result.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : '切换免Key公共池状态失败，请稍后重试。',
      });
    }
  });

  // 3. Strictly allowlisted generateContent / streamGenerateContent proxy
  const MODEL_ACTION_REGEX =
    /^\/api\/public-gemini\/v1beta\/models\/([^/:]+):(generateContent|streamGenerateContent)$/;

  app.post(MODEL_ACTION_REGEX, async (req: Request, res: Response) => {
    // Hard server-side lock: reject live_comment requests on the public pool
    const rawPurpose = req.headers['x-ai-purpose'];
    const purposeStr = Array.isArray(rawPurpose)
      ? rawPurpose[0] ?? ''
      : typeof rawPurpose === 'string'
      ? rawPurpose
      : '';
    if (purposeStr.trim().toLowerCase() === 'live_comment') {
      res.status(403).json({
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message: PUBLIC_FREE_LIVE_COMMENT_FORBIDDEN_MESSAGE,
        },
      });
      return;
    }

    const rawModelParam = (req.params as Record<string, string>)[0] ?? '';
    const rawAction = (req.params as Record<string, string>)[1] ?? '';

    let decodedModel = '';
    try {
      decodedModel = decodeURIComponent(rawModelParam).trim();
    } catch {
      decodedModel = rawModelParam.trim();
    }

    if (!isPublicFreeGeminiModel(decodedModel)) {
      res.status(403).json({
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message: PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE,
        },
      });
      return;
    }

    if (rawAction !== 'generateContent' && rawAction !== 'streamGenerateContent') {
      res.status(403).json({
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message: PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE,
        },
      });
      return;
    }

    const enabled = await readPoolEnabled();
    if (!enabled) {
      res.status(503).json({
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          message: PUBLIC_FREE_PAUSED_MESSAGE,
        },
      });
      return;
    }

    const cfg = getConfig();
    if (!cfg.apiKey) {
      res.status(503).json({
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          message: PUBLIC_FREE_UNCONFIGURED_MESSAGE,
        },
      });
      return;
    }

    const identity = extractRateLimitIdentity(req);
    const rateCheck = rateLimiter.checkAndConsume(identity, cfg.rpmLimit);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          message: `免Key公共池当前请求较频繁，请在 ${rateCheck.retryAfterSec} 秒后重试（每分钟上限 ${cfg.rpmLimit} 次），或切至「Gemini Key」使用个人密钥。`,
        },
      });
      return;
    }

    const incomingUrl = new URL(req.originalUrl, 'http://localhost');
    const isSse =
      rawAction === 'streamGenerateContent' &&
      incomingUrl.searchParams.get('alt') === 'sse';
    const safeQuery = isSse ? '?alt=sse' : '';

    const serializedBody = JSON.stringify(req.body ?? {});

    const controller = new AbortController();
    let timedOut = false;
    let idleTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const resetIdleTimeout = () => {
      if (idleTimeoutId !== null) clearTimeout(idleTimeoutId);
      idleTimeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, PROXY_IDLE_TIMEOUT_MS);
    };
    resetIdleTimeout();
    const totalTimeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PROXY_MAX_TOTAL_TIMEOUT_MS);

    const onClientClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    const cleanup = () => {
      if (idleTimeoutId !== null) {
        clearTimeout(idleTimeoutId);
        idleTimeoutId = null;
      }
      clearTimeout(totalTimeoutId);
      res.off('close', onClientClose);
    };

    const fetchModelUpstream = async (publicModel: PublicFreeGeminiModel) => {
      const actualUpstreamModel = cfg.modelMap[publicModel] || publicModel;
      const targetUrl = `${cfg.upstreamBase}/v1beta/models/${encodeURIComponent(
        actualUpstreamModel
      )}:${rawAction}${safeQuery}`;
      const upstreamHeaders: Record<string, string> = {
        'x-goog-api-key': cfg.apiKey,
        'Content-Type': 'application/json',
      };
      if (isSse) {
        upstreamHeaders['Accept'] = 'text/event-stream';
      }
      return fetchImpl(targetUrl, {
        method: 'POST',
        headers: upstreamHeaders,
        body: serializedBody,
        signal: controller.signal,
      });
    };

    let selectedModel: PublicFreeGeminiModel = decodedModel;
    let upstream: globalThis.Response;

    try {
      upstream = await fetchModelUpstream(selectedModel);
      // Automatic dual-pool failover (3.5 FL <-> 3.1 FL) if upstream responds 429 or 503
      if (upstream.status === 429 || upstream.status === 503) {
        const fallbackModel = getFallbackPublicFreeModel(selectedModel);
        await drainBodyQuietly(upstream);
        resetIdleTimeout();
        selectedModel = fallbackModel;
        upstream = await fetchModelUpstream(fallbackModel);
      }
    } catch {
      cleanup();
      if (!res.writableEnded && !res.headersSent) {
        if (timedOut) {
          res.status(504).json({
            error: {
              code: 504,
              status: 'DEADLINE_EXCEEDED',
              message: '免Key公共池请求上游超时（最长 300 秒），请稍后重试。',
            },
          });
        } else {
          res.status(502).json({
            error: {
              code: 502,
              status: 'BAD_GATEWAY',
              message: '免Key公共池连接上游模型失败，请稍后重试。',
            },
          });
        }
      }
      return;
    }

    // Count daily usage against the actual model that succeeded (including failover target)
    if (upstream.ok) {
      usageTracker.increment(selectedModel);
    }

    resetIdleTimeout();
    res.status(upstream.status);
    res.setHeader('X-Public-Gemini-Model', selectedModel);
    const upContentType = upstream.headers.get('content-type');
    if (upContentType) {
      res.setHeader('Content-Type', upContentType);
    }
    const upCacheControl = upstream.headers.get('cache-control');
    res.setHeader('Cache-Control', upCacheControl || 'no-cache, no-transform');

    if (!upstream.body) {
      cleanup();
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(
      upstream.body as Parameters<typeof Readable.fromWeb>[0]
    );
    nodeStream.on('data', () => {
      resetIdleTimeout();
    });
    res.on('finish', cleanup);
    res.on('close', () => {
      cleanup();
      if (!nodeStream.destroyed) {
        nodeStream.destroy();
      }
    });
    nodeStream.on('end', cleanup);
    nodeStream.on('error', () => {
      cleanup();
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    nodeStream.pipe(res);
  });

  // 4. Reject any other /api/public-gemini/* path or non-allowlisted model/action cleanly with 403
  app.all(/^\/api\/public-gemini\/.+$/, (_req: Request, res: Response) => {
    res.status(403).json({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE,
      },
    });
  });
}
