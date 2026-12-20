import type { AiProviderConfig } from '../types/quiz';

export const GEMINI_MANUAL_API_KEY_STORAGE_KEY = 'gemini_manual_api_key_v1';
export const GEMINI_PROXY_BASE = '/api/gemini';
export const GEMINI_DIRECT_BASE = 'https://generativelanguage.googleapis.com';
export const GEMINI_DEFAULT_TIMEOUT_MS = 60_000;
export const MISSING_GEMINI_KEY_ERROR =
  '请先在模型设置中填写 Google Gemini API Key';

export interface GeminiInlinePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

export interface GeminiTextPart {
  text: string;
}

export type GeminiPart = GeminiTextPart | GeminiInlinePart;

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GeminiGenerationConfig {
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
}

export interface GeminiEndpointCandidate {
  url: string;
  viaProxy: boolean;
}

export interface GeminiPreferredModelMatches {
  hydrogen?: string;
  helium?: string;
  pro25?: string;
  flashLite?: string;
}

export function normalizeGeminiModelId(raw: string): string {
  const cleaned = (raw ?? '').trim().replace(/^models\//i, '');
  return cleaned;
}

export function resolveEffectiveGeminiModel(
  config: Pick<AiProviderConfig, 'builtinModel' | 'geminiCustomModel'>
): string {
  const custom = normalizeGeminiModelId(config.geminiCustomModel ?? '');
  if (custom) return custom;
  return normalizeGeminiModelId(config.builtinModel || 'gemini-4-hydrogen');
}

export function isGeminiKeyMissingError(message: string): boolean {
  return (
    typeof message === 'string' &&
    (message.includes('填写 Google Gemini API Key') ||
      message.includes('未填写 Google Gemini API Key'))
  );
}

/**
 * Returns ordered endpoint candidates:
 * - When `preferProxy` is true: tries same-origin `/api/gemini/...` first, then falls back to direct Google endpoint.
 * - When `preferProxy` is false: connects directly to `https://generativelanguage.googleapis.com/...`.
 */
export function buildGeminiEndpointCandidates(
  apiPath: string,
  preferProxy: boolean
): GeminiEndpointCandidate[] {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (preferProxy) {
    return [
      { url: `${GEMINI_PROXY_BASE}${cleanPath}`, viaProxy: true },
      { url: `${GEMINI_DIRECT_BASE}${cleanPath}`, viaProxy: false },
    ];
  }
  return [{ url: `${GEMINI_DIRECT_BASE}${cleanPath}`, viaProxy: false }];
}

/**
 * Detects whether a same-origin proxy response indicates the proxy route does not exist
 * (e.g. Vite local dev / AI Studio preview serving 404 or SPA HTML fallback) rather than
 * a genuine upstream Google API JSON error.
 */
export function isProxyFallbackResponse(
  status: number,
  contentType: string
): boolean {
  const lowerCt = (contentType ?? '').toLowerCase();
  if (lowerCt.includes('text/html')) return true;
  if (status === 404 || status === 405) {
    // Only treat 404 as "missing proxy route" when body isn't a genuine Google JSON error
    return !lowerCt.includes('application/json');
  }
  return false;
}

export function filterGenerateContentModels(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const rawModels = (payload as { models?: unknown }).models;
  if (!Array.isArray(rawModels)) return [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawModels) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as {
      name?: unknown;
      supportedGenerationMethods?: unknown;
    };
    const name = typeof rec.name === 'string' ? normalizeGeminiModelId(rec.name) : '';
    if (!name) continue;
    const methods = Array.isArray(rec.supportedGenerationMethods)
      ? rec.supportedGenerationMethods
      : [];
    const supportsGenerate = methods.some(
      (m) => typeof m === 'string' && m === 'generateContent'
    );
    if (!supportsGenerate) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }

  return result.sort((a, b) => a.localeCompare(b));
}

export function pickPreferredGeminiModelIds(
  availableModels: string[]
): GeminiPreferredModelMatches {
  const findBest = (patterns: RegExp[]): string | undefined => {
    for (const pattern of patterns) {
      const exact = availableModels.find((m) => pattern.test(m));
      if (exact) return exact;
    }
    return undefined;
  };

  return {
    hydrogen: findBest([
      /^gemini-4-hydrogen$/i,
      /gemini-4.*hydrogen/i,
      /hydrogen/i,
    ]),
    helium: findBest([
      /^gemini-4-helium$/i,
      /gemini-4.*helium/i,
      /helium/i,
    ]),
    pro25: findBest([/^gemini-2\.5-pro$/i, /^gemini-2\.5-pro-/i]),
    flashLite: findBest([
      /^gemini-3\.1-flash-lite$/i,
      /gemini-3\.1.*flash-lite/i,
      /flash-lite/i,
    ]),
  };
}

export function extractGeminiErrorDetail(rawText: string): string {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: unknown; status?: unknown } | string;
      message?: unknown;
    };
    if (parsed.error && typeof parsed.error === 'object') {
      const msg =
        typeof parsed.error.message === 'string' ? parsed.error.message.trim() : '';
      const statusStr =
        typeof parsed.error.status === 'string' ? parsed.error.status.trim() : '';
      return [statusStr, msg].filter(Boolean).join(': ');
    }
    if (typeof parsed.error === 'string') return parsed.error.trim();
    if (typeof parsed.message === 'string') return parsed.message.trim();
  } catch {
    // Non-JSON body
  }
  return trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

export function formatGeminiClientError(
  status: number,
  detailOrRaw: string,
  viaProxy = false
): string {
  const detail = extractGeminiErrorDetail(detailOrRaw);
  const lower = `${detailOrRaw} ${detail}`.toLowerCase();

  if (
    lower.includes('user location is not supported') ||
    lower.includes('location is not supported')
  ) {
    return viaProxy
      ? '当前 Cloudflare 边缘节点位于暂不支持的地区（如偶发分配香港节点）。请刷新页面重试，或在 Cloudflare 后台配置环境变量 GEMINI_UPSTREAM_BASE 切换备用美国上游。'
      : '当前网络所在地区暂不支持直连 Google Gemini API（User location is not supported）。部署到 Cloudflare Pages 后将默认走同源代理，或请检查网络环境后重试。';
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return 'Google Gemini API Key 无效或权限不足（401/403），请打开模型设置检查密钥是否完整且以 AIza 开头。';
  }

  if (status === 429 || lower.includes('resource_exhausted')) {
    return '当前 API 请求频率或配额已达上限（429），请稍后再试，或切换至「Gemini 3.1 Flash Lite」降低配额消耗。';
  }

  if (
    status === 503 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'Google Gemini 服务当前繁忙（503），请稍后重试，或先切换至「Gemini 3.1 Flash Lite」。';
  }

  if (status === 404 || lower.includes('not_found')) {
    return `所选 Gemini 模型暂不可用或不存在（404）${
      detail ? `：${detail.slice(0, 120)}` : ''
    }。可在模型设置点击「拉取可用模型」或手动指定最新模型 ID。`;
  }

  if (
    status === 504 ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return '请求 Google Gemini 超时（60秒），建议缩短内容或切换至「Gemini 3.1 Flash Lite」重试。';
  }

  if (
    status === 400 &&
    (lower.includes('image') ||
      lower.includes('mime') ||
      lower.includes('decode') ||
      lower.includes('pixel'))
  ) {
    return '图片无法被 Gemini 正常识别（格式不兼容或内容损坏），请重新截屏为 JPG/PNG 后重试。';
  }

  if (
    lower.includes('safety') ||
    lower.includes('recitation') ||
    lower.includes('prohibited_content') ||
    lower.includes('blocked')
  ) {
    return '内容触发安全过滤拦截，未能返回结果，请调整提示或裁剪无关区域后重试。';
  }

  if (status >= 500) {
    return `Google Gemini 服务或代理暂时异常（HTTP ${status}）${
      detail ? `：${detail.slice(0, 140)}` : ''
    }`;
  }

  return detail
    ? `请求失败（HTTP ${status}）：${detail.slice(0, 160)}`
    : `请求 Google Gemini 失败（HTTP ${status}），请稍后重试。`;
}

function createAbortWithTimeout(
  timeoutMs: number,
  externalSignal?: AbortSignal
): {
  signal: AbortSignal;
  isTimedOut: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      globalThis.clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', forwardAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
    },
  };
}

export async function fetchGeminiWithSmartRouting(params: {
  apiPath: string;
  apiKey: string;
  preferProxy: boolean;
  method: 'GET' | 'POST';
  body?: unknown;
  signal: AbortSignal;
}): Promise<{ response: Response; viaProxy: boolean }> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(MISSING_GEMINI_KEY_ERROR);
  }

  const candidates = buildGeminiEndpointCandidates(
    params.apiPath,
    params.preferProxy
  );

  let lastNetworkError: unknown = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const hasFallback = i < candidates.length - 1;
    try {
      const headers: Record<string, string> = {
        'x-goog-api-key': apiKey,
      };
      if (params.method === 'POST') {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(candidate.url, {
        method: params.method,
        headers,
        signal: params.signal,
        body: params.method === 'POST' ? JSON.stringify(params.body ?? {}) : undefined,
      });

      const contentType = response.headers.get('content-type') ?? '';
      if (
        candidate.viaProxy &&
        hasFallback &&
        isProxyFallbackResponse(response.status, contentType)
      ) {
        // Proxy endpoint unavailable in local/preview environment — silently fall back to direct Google API
        continue;
      }

      return { response, viaProxy: candidate.viaProxy };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw err;
      }
      lastNetworkError = err;
      if (!hasFallback) {
        throw err;
      }
    }
  }

  throw lastNetworkError instanceof Error
    ? lastNetworkError
    : new Error('无法连接 Google Gemini 接口，请检查网络或代理设置。');
}

export async function fetchGeminiAvailableModels(params: {
  apiKey: string;
  preferProxy?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  models: string[];
  preferred: GeminiPreferredModelMatches;
  viaProxy: boolean;
}> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(MISSING_GEMINI_KEY_ERROR);
  }

  const timeoutHandle = createAbortWithTimeout(
    params.timeoutMs ?? GEMINI_DEFAULT_TIMEOUT_MS,
    params.signal
  );

  try {
    const { response, viaProxy } = await fetchGeminiWithSmartRouting({
      apiPath: '/v1beta/models?pageSize=200',
      apiKey,
      preferProxy: params.preferProxy !== false,
      method: 'GET',
      signal: timeoutHandle.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(formatGeminiClientError(response.status, rawText, viaProxy));
    }

    let parsed: unknown = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('接口返回的模型列表不是合法 JSON，请稍后重试。');
    }

    const models = filterGenerateContentModels(parsed);
    return {
      models,
      preferred: pickPreferredGeminiModelIds(models),
      viaProxy,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (timeoutHandle.isTimedOut() && !params.signal?.aborted) {
        throw new Error('拉取可用模型超时（60秒），请检查网络或稍后重试。');
      }
      throw err;
    }
    if (err instanceof Error && (err.message.includes('Google Gemini') || err.message.includes('Cloudflare'))) {
      throw err;
    }
    throw new Error(
      '连接 Google Gemini 失败，请确认网络畅通或已部署 Cloudflare 同源代理后重试。'
    );
  } finally {
    timeoutHandle.cleanup();
  }
}

export async function testGeminiConnection(params: {
  apiKey: string;
  model: string;
  preferProxy?: boolean;
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  message: string;
  viaProxy: boolean;
  models: string[];
  preferred: GeminiPreferredModelMatches;
}> {
  const result = await fetchGeminiAvailableModels({
    apiKey: params.apiKey,
    preferProxy: params.preferProxy,
    signal: params.signal,
    timeoutMs: 25_000,
  });

  const targetModel = normalizeGeminiModelId(params.model);
  const routeLabel = result.viaProxy ? '本站同源代理' : 'Google 官方直连';
  const hasTarget = !targetModel || result.models.includes(targetModel);

  if (result.models.length === 0) {
    return {
      ok: true,
      viaProxy: result.viaProxy,
      models: result.models,
      preferred: result.preferred,
      message: `连接成功（${routeLabel}），但未返回可用模型列表。`,
    };
  }

  return {
    ok: true,
    viaProxy: result.viaProxy,
    models: result.models,
    preferred: result.preferred,
    message: hasTarget
      ? `连接成功（${routeLabel}）· 已发现 ${result.models.length} 个可用模型，当前模型「${targetModel}」可用。`
      : `连接成功（${routeLabel}）· 已发现 ${result.models.length} 个可用模型，但当前「${targetModel}」不在列表中，建议点击「拉取可用模型」重新选择。`,
  };
}

function buildGenerateContentBody(params: {
  contents: GeminiContent[];
  systemInstruction?: string;
  generationConfig?: GeminiGenerationConfig;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: params.contents,
  };
  if (params.systemInstruction && params.systemInstruction.trim()) {
    body.systemInstruction = {
      parts: [{ text: params.systemInstruction.trim() }],
    };
  }
  if (params.generationConfig) {
    body.generationConfig = params.generationConfig;
  }
  return body;
}

function extractTextFromGeminiCandidatePayload(payload: unknown): {
  text: string;
  finishReason?: string;
  blockReason?: string;
} {
  if (!payload || typeof payload !== 'object') {
    return { text: '' };
  }
  const rec = payload as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
      finishReason?: unknown;
    }>;
    promptFeedback?: { blockReason?: unknown };
  };
  const blockReason =
    typeof rec.promptFeedback?.blockReason === 'string'
      ? rec.promptFeedback.blockReason
      : undefined;
  const candidate = rec.candidates?.[0];
  const parts = candidate?.content?.parts;
  let text = '';
  if (Array.isArray(parts)) {
    for (const part of parts) {
      if (part?.thought) continue;
      if (typeof part?.text === 'string') {
        text += part.text;
      }
    }
  }
  const finishReason =
    typeof candidate?.finishReason === 'string'
      ? candidate.finishReason
      : undefined;
  return { text, finishReason, blockReason };
}

export async function callGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  preferProxy?: boolean;
  contents: GeminiContent[];
  systemInstruction?: string;
  generationConfig?: GeminiGenerationConfig;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  text: string;
  truncated: boolean;
  usedModel: string;
  viaProxy: boolean;
}> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(MISSING_GEMINI_KEY_ERROR);
  }
  const modelId = normalizeGeminiModelId(params.model) || 'gemini-4-hydrogen';
  const timeoutHandle = createAbortWithTimeout(
    params.timeoutMs ?? GEMINI_DEFAULT_TIMEOUT_MS,
    params.signal
  );

  try {
    const { response, viaProxy } = await fetchGeminiWithSmartRouting({
      apiPath: `/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
      apiKey,
      preferProxy: params.preferProxy !== false,
      method: 'POST',
      body: buildGenerateContentBody({
        contents: params.contents,
        systemInstruction: params.systemInstruction,
        generationConfig: params.generationConfig,
      }),
      signal: timeoutHandle.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(formatGeminiClientError(response.status, rawText, viaProxy));
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('Google Gemini 返回了非 JSON 响应，请稍后重试。');
    }

    const { text, finishReason, blockReason } =
      extractTextFromGeminiCandidatePayload(parsed);

    if (!text.trim() && blockReason) {
      throw new Error(
        `内容触发安全过滤拦截（${blockReason}），请调整输入后重试。`
      );
    }

    return {
      text,
      truncated: finishReason === 'MAX_TOKENS',
      usedModel: modelId,
      viaProxy,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (timeoutHandle.isTimedOut() && !params.signal?.aborted) {
        throw new Error('请求 Google Gemini 超时（60秒熔断），请稍后重试或切换「Gemini 3.1 Flash Lite」。');
      }
      throw err;
    }
    if (
      err instanceof Error &&
      (err.message.includes('Google Gemini') ||
        err.message.includes('Cloudflare') ||
        err.message.includes('API Key') ||
        err.message.includes('模型'))
    ) {
      throw err;
    }
    throw new Error('连接 Google Gemini 失败，请检查网络或代理设置后重试。');
  } finally {
    timeoutHandle.cleanup();
  }
}

export async function streamGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  preferProxy?: boolean;
  contents: GeminiContent[];
  systemInstruction?: string;
  generationConfig?: GeminiGenerationConfig;
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  fullText: string;
  usedModel: string;
  viaProxy: boolean;
}> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(MISSING_GEMINI_KEY_ERROR);
  }
  const modelId = normalizeGeminiModelId(params.model) || 'gemini-4-hydrogen';
  const timeoutHandle = createAbortWithTimeout(
    params.timeoutMs ?? GEMINI_DEFAULT_TIMEOUT_MS,
    params.signal
  );

  try {
    const { response, viaProxy } = await fetchGeminiWithSmartRouting({
      apiPath: `/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`,
      apiKey,
      preferProxy: params.preferProxy !== false,
      method: 'POST',
      body: buildGenerateContentBody({
        contents: params.contents,
        systemInstruction: params.systemInstruction,
        generationConfig: params.generationConfig,
      }),
      signal: timeoutHandle.signal,
    });

    if (!response.ok) {
      const rawErr = await response.text().catch(() => '');
      throw new Error(formatGeminiClientError(response.status, rawErr, viaProxy));
    }

    if (!response.body) {
      throw new Error('未收到 Google Gemini 流式响应，请稍后重试。');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';

    const processLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('data:')) return;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        return;
      }
      const errObj = (parsed as { error?: { message?: unknown; code?: unknown } })?.error;
      if (errObj) {
        const code = typeof errObj.code === 'number' ? errObj.code : response.status;
        throw new Error(
          formatGeminiClientError(code, JSON.stringify({ error: errObj }), viaProxy)
        );
      }
      const { text } = extractTextFromGeminiCandidatePayload(parsed);
      if (text) {
        fullText += text;
        params.onDelta(text);
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
    }

    return { fullText, usedModel: modelId, viaProxy };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (timeoutHandle.isTimedOut() && !params.signal?.aborted) {
        throw new Error('请求 Google Gemini 超时（60秒熔断），请稍后重试或切换「Gemini 3.1 Flash Lite」。');
      }
      throw err;
    }
    if (
      err instanceof Error &&
      (err.message.includes('Google Gemini') ||
        err.message.includes('Cloudflare') ||
        err.message.includes('API Key') ||
        err.message.includes('安全过滤') ||
        err.message.includes('模型'))
    ) {
      throw err;
    }
    throw new Error('连接 Google Gemini 失败，请检查网络或代理设置后重试。');
  } finally {
    timeoutHandle.cleanup();
  }
}
