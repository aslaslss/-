/**
 * Cloudflare Pages Functions 同源透明转发层
 * 路径：/api/gemini/* -> https://generativelanguage.googleapis.com/*
 *
 * - 支持 GET / POST / OPTIONS（附带规范 CORS 响应头）
 * - 仅从请求头 `x-goog-api-key` 安全透传用户 API Key（严禁拼接至 URL 或打印日志，绝不持久化）
 * - 默认上游为 https://generativelanguage.googleapis.com，可通过 Cloudflare 环境变量
 *   GEMINI_UPSTREAM_BASE 覆盖以切换备用美国节点上游
 * - 原生 ReadableStream 无缓冲流式透传，完整兼容文本 SSE、多模态 inlineData 与 GET /v1beta/models
 */

interface CfPagesEnv {
  GEMINI_UPSTREAM_BASE?: string;
}

interface CfPagesContext {
  request: Request;
  env?: CfPagesEnv;
  params: {
    path?: string | string[];
  };
}

const DEFAULT_UPSTREAM_BASE = 'https://generativelanguage.googleapis.com';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-goog-api-key',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function normalizeUpstreamBase(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_UPSTREAM_BASE;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_UPSTREAM_BASE;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return DEFAULT_UPSTREAM_BASE;
  }
}

function resolveSubPath(paramPath?: string | string[]): string {
  if (!paramPath) return '';
  const segments = Array.isArray(paramPath) ? paramPath : [paramPath];
  return segments
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..')
    .join('/');
}

export async function onRequest(context: CfPagesContext): Promise<Response> {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  if (method !== 'GET' && method !== 'POST') {
    return jsonResponse(
      { error: { message: 'Method not allowed. Only GET, POST and OPTIONS are supported.' } },
      405
    );
  }

  const subPath = resolveSubPath(params.path);
  if (!subPath) {
    return jsonResponse(
      { error: { message: 'Missing upstream Gemini API path.' } },
      400
    );
  }

  // Strictly read key from header — never log or append to URL query string
  const apiKey = (request.headers.get('x-goog-api-key') ?? '').trim();
  if (!apiKey) {
    return jsonResponse(
      { error: { message: '缺少 x-goog-api-key 请求头，请先填写 Google Gemini API Key。' } },
      400
    );
  }

  const upstreamBase = normalizeUpstreamBase(env?.GEMINI_UPSTREAM_BASE);
  const incomingUrl = new URL(request.url);
  // Strip any accidental `key` query param so keys never leak into upstream URLs/logs
  const forwardParams = new URLSearchParams(incomingUrl.search);
  forwardParams.delete('key');
  const queryString = forwardParams.toString();
  const targetUrl = `${upstreamBase}/${subPath}${queryString ? `?${queryString}` : ''}`;

  const upstreamHeaders = new Headers();
  upstreamHeaders.set('x-goog-api-key', apiKey);
  const contentType = request.headers.get('Content-Type');
  if (contentType) {
    upstreamHeaders.set('Content-Type', contentType);
  }
  const accept = request.headers.get('Accept');
  if (accept) {
    upstreamHeaders.set('Accept', accept);
  }

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
  };

  if (method === 'POST') {
    init.body = request.body;
  }

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, init);
  } catch {
    return jsonResponse(
      {
        error: {
          message: 'Cloudflare 边缘代理连接 Google Gemini 上游失败，请稍后重试或在后台检查 GEMINI_UPSTREAM_BASE 配置。',
        },
      },
      502
    );
  }

  const responseHeaders = new Headers();
  const upContentType = upstream.headers.get('Content-Type');
  if (upContentType) {
    responseHeaders.set('Content-Type', upContentType);
  }
  const upCacheControl = upstream.headers.get('Cache-Control');
  responseHeaders.set('Cache-Control', upCacheControl || 'no-cache, no-transform');
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    responseHeaders.set(k, v);
  }

  // Zero-buffer native streaming passthrough
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
