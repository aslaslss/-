import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  PUBLIC_FREE_GEMINI_MODELS,
  PUBLIC_FREE_LIVE_COMMENT_FORBIDDEN_MESSAGE,
  PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE,
  PUBLIC_FREE_PAUSED_MESSAGE,
  SlidingWindowRateLimiter,
  getFallbackPublicFreeModel,
  getPacificDateKey,
  isPublicFreeGeminiModel,
  registerPublicGeminiRoutes,
  resolvePublicGeminiKey,
  resolvePublicGeminiRuntimeConfig,
  type PublicGeminiHubBridge,
  type PublicGeminiRuntimeConfig,
  type PublicGeminiStatusPayload,
} from './serverPublicGemini.ts';
import { createHubEngine } from './serverHub.ts';

async function startTestGateway(options: {
  config: PublicGeminiRuntimeConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  hubBridge?: PublicGeminiHubBridge;
  adminPassword?: string;
}): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  registerPublicGeminiRoutes(app, {
    getConfig: () => options.config,
    fetchImpl: options.fetchImpl,
    now: options.now,
    hubBridge: options.hubBridge,
    adminPassword: options.adminPassword,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function createSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

test('resolvePublicGeminiKey ignores placeholder keys and prefers PUBLIC_GEMINI_API_KEY', () => {
  assert.equal(resolvePublicGeminiKey({}), '');
  assert.equal(resolvePublicGeminiKey({ GEMINI_API_KEY: 'MY_GEMINI_API_KEY' }), '');
  assert.equal(
    resolvePublicGeminiKey({ PUBLIC_GEMINI_API_KEY: 'YOUR_GEMINI_API_KEY' }),
    ''
  );
  assert.equal(
    resolvePublicGeminiKey({
      PUBLIC_GEMINI_API_KEY: 'public-secret-key',
      GEMINI_API_KEY: 'fallback-key',
    }),
    'public-secret-key'
  );
  assert.equal(
    resolvePublicGeminiKey({ GEMINI_API_KEY: 'fallback-key' }),
    'fallback-key'
  );
});

test('allowlist helpers restrict strictly to gemini-3.5-flash-lite and gemini-3.1-flash-lite', () => {
  assert.deepEqual(PUBLIC_FREE_GEMINI_MODELS, [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ]);
  assert.equal(isPublicFreeGeminiModel('gemini-3.5-flash-lite'), true);
  assert.equal(isPublicFreeGeminiModel('gemini-3.1-flash-lite'), true);
  assert.equal(isPublicFreeGeminiModel('gemini-4-hydrogen'), false);
  assert.equal(isPublicFreeGeminiModel('gemini-4-helium'), false);
  assert.equal(isPublicFreeGeminiModel('gemini-2.5-pro'), false);
  assert.equal(
    getFallbackPublicFreeModel('gemini-3.5-flash-lite'),
    'gemini-3.1-flash-lite'
  );
  assert.equal(
    getFallbackPublicFreeModel('gemini-3.1-flash-lite'),
    'gemini-3.5-flash-lite'
  );
});

test('SlidingWindowRateLimiter enforces per-key RPM and recovers after window expires', () => {
  let current = 10_000;
  const limiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    now: () => current,
  });

  assert.equal(limiter.checkAndConsume('ip1|c1', 2).allowed, true);
  assert.equal(limiter.checkAndConsume('ip1|c1', 2).allowed, true);
  const blocked = limiter.checkAndConsume('ip1|c1', 2);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Different client ID gets its own quota
  assert.equal(limiter.checkAndConsume('ip1|c2', 2).allowed, true);

  // Advance past window
  current += 60_001;
  assert.equal(limiter.checkAndConsume('ip1|c1', 2).allowed, true);
});

test('GET /api/public-gemini/status reports availability, proxy flag, and daily quota without ever leaking key', async () => {
  const unconfigured = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      GEMINI_API_KEY: 'MY_GEMINI_API_KEY',
    }),
  });
  try {
    const res = await fetch(`${unconfigured.baseUrl}/api/public-gemini/status`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as PublicGeminiStatusPayload;
    assert.equal(body.available, false);
    assert.equal(body.enabled, true);
    assert.equal(body.sameOriginProxy, true);
    assert.match(body.dateKey, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(body.models, [
      { id: 'gemini-3.5-flash-lite', used: 0, limit: 500, remaining: 500 },
      { id: 'gemini-3.1-flash-lite', used: 0, limit: 500, remaining: 500 },
    ]);
    assert.equal(body.totalUsed, 0);
    assert.equal(body.totalLimit, 1000);
  } finally {
    await unconfigured.close();
  }

  const configured = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-test-server-secret',
      PUBLIC_GEMINI_DAILY_LIMIT_35FL: '400',
      PUBLIC_GEMINI_DAILY_LIMIT_31FL: '600',
    }),
  });
  try {
    const res = await fetch(`${configured.baseUrl}/api/public-gemini/status`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(text.includes('AIza-test-server-secret'), false);
    const body = JSON.parse(text) as PublicGeminiStatusPayload;
    assert.equal(body.available, true);
    assert.equal(body.enabled, true);
    assert.equal(body.sameOriginProxy, true);
    assert.deepEqual(body.models, [
      { id: 'gemini-3.5-flash-lite', used: 0, limit: 400, remaining: 400 },
      { id: 'gemini-3.1-flash-lite', used: 0, limit: 600, remaining: 600 },
    ]);
    assert.equal(body.totalUsed, 0);
    assert.equal(body.totalLimit, 1000);
  } finally {
    await configured.close();
  }
});

test('non-allowlisted models and unauthorized paths are blocked with 403 and zero upstream calls', async () => {
  let upstreamCalls = 0;
  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-server-only-key',
    }),
    fetchImpl: (async () => {
      upstreamCalls += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });

  try {
    const forbiddenUrls = [
      '/api/public-gemini/v1beta/models/gemini-4-hydrogen:generateContent',
      '/api/public-gemini/v1beta/models/gemini-4-helium:streamGenerateContent?alt=sse',
      '/api/public-gemini/v1beta/models/gemini-2.5-pro:generateContent',
      '/api/public-gemini/v1beta/models/imagen-3.0-generate-002:generateContent',
      '/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:embedContent',
      '/api/public-gemini/v1beta/models',
    ];

    for (const path of forbiddenUrls) {
      const res = await fetch(`${gateway.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [] }),
      });
      assert.equal(res.status, 403, `Expected 403 for ${path}`);
      const json = (await res.json()) as { error?: { message?: string } };
      assert.equal(json.error?.message, PUBLIC_FREE_MODEL_FORBIDDEN_MESSAGE);
    }

    assert.equal(upstreamCalls, 0);
  } finally {
    await gateway.close();
  }
});

test('429 and 503 trigger automatic dual-model failover (3.5 FL <-> 3.1 FL) with X-Public-Gemini-Model header', async () => {
  const upstreamLog: Array<{ url: string; apiKey: string | null }> = [];
  let mode: 'fail-35-429' | 'fail-31-503' = 'fail-35-429';

  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-server-secret-xyz',
      PUBLIC_GEMINI_MODEL_35FL: 'gemini-3.5-flash-lite-preview',
      PUBLIC_GEMINI_MODEL_31FL: 'gemini-3.1-flash-lite-preview',
    }),
    fetchImpl: (async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      upstreamLog.push({ url, apiKey: headers.get('x-goog-api-key') });

      if (mode === 'fail-35-429' && url.includes('gemini-3.5-flash-lite-preview')) {
        return new Response(
          JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (mode === 'fail-31-503' && url.includes('gemini-3.1-flash-lite-preview')) {
        return new Response(
          JSON.stringify({ error: { message: 'UNAVAILABLE' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'fallback-ok' }] },
              finishReason: 'STOP',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
  });

  try {
    // Direction 1: 3.5 FL gets 429 -> falls back to 3.1 FL
    mode = 'fail-35-429';
    const res1 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': 'client-failover-1',
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
        }),
      }
    );
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('x-public-gemini-model'), 'gemini-3.1-flash-lite');
    const body1 = (await res1.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    assert.equal(body1.candidates?.[0]?.content?.parts?.[0]?.text, 'fallback-ok');
    assert.equal(upstreamLog.length, 2);
    assert.match(upstreamLog[0].url, /gemini-3\.5-flash-lite-preview:generateContent$/);
    assert.match(upstreamLog[1].url, /gemini-3\.1-flash-lite-preview:generateContent$/);
    assert.equal(upstreamLog[0].apiKey, 'AIza-server-secret-xyz');
    assert.equal(upstreamLog[1].apiKey, 'AIza-server-secret-xyz');

    // Direction 2: 3.1 FL gets 503 -> falls back to 3.5 FL
    upstreamLog.length = 0;
    mode = 'fail-31-503';
    const res2 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.1-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': 'client-failover-2',
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
        }),
      }
    );
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('x-public-gemini-model'), 'gemini-3.5-flash-lite');
    assert.equal(upstreamLog.length, 2);
    assert.match(upstreamLog[0].url, /gemini-3\.1-flash-lite-preview:generateContent$/);
    assert.match(upstreamLog[1].url, /gemini-3\.5-flash-lite-preview:generateContent$/);
  } finally {
    await gateway.close();
  }
});

test('SSE streamGenerateContent passes through chunks and rate limiter blocks excess requests with 429', async () => {
  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-stream-test-key',
      PUBLIC_GEMINI_RPM_LIMIT: '2',
    }),
    fetchImpl: (async (input) => {
      const url = String(input);
      assert.match(url, /\?alt=sse$/);
      return new Response(
        createSseStream([
          `data: ${JSON.stringify({
            candidates: [{ content: { parts: [{ text: '你好' }] } }],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '医学' }] },
                finishReason: 'STOP',
              },
            ],
          })}\n\n`,
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      );
    }) as typeof fetch,
  });

  try {
    const reqInit: RequestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': 'client-rate-test',
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      }),
    };

    const res1 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`,
      reqInit
    );
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('x-public-gemini-model'), 'gemini-3.5-flash-lite');
    const sseText = await res1.text();
    assert.match(sseText, /你好/);
    assert.match(sseText, /医学/);

    const res2 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`,
      reqInit
    );
    assert.equal(res2.status, 200);
    await res2.text();

    // 3rd request within window hits RPM limit 2 -> 429
    const res3 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`,
      reqInit
    );
    assert.equal(res3.status, 429);
    const errJson = (await res3.json()) as { error?: { message?: string } };
    assert.match(errJson.error?.message ?? '', /免Key公共池/);
  } finally {
    await gateway.close();
  }
});

test('daily quota counts actual succeeded model (including failover) and resets on Pacific midnight rollover', async () => {
  // 2026-01-15T07:59:50Z is 2026-01-14 23:59:50 PST (America/Los_Angeles)
  let clockMs = Date.parse('2026-01-15T07:59:50Z');
  assert.equal(getPacificDateKey(clockMs), '2026-01-14');

  let fail35 = true;
  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-quota-test-key',
      PUBLIC_GEMINI_DAILY_LIMIT_35FL: '10',
      PUBLIC_GEMINI_DAILY_LIMIT_31FL: '20',
    }),
    now: () => clockMs,
    fetchImpl: (async (input) => {
      const url = String(input);
      if (fail35 && url.includes('gemini-3.5-flash-lite')) {
        return new Response(
          JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
  });

  try {
    // 1. Request 3.5 FL -> 429 -> fails over to 3.1 FL -> only 3.1 FL used increments
    const r1 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-client-id': 'q1' },
        body: JSON.stringify({ contents: [] }),
      }
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-public-gemini-model'), 'gemini-3.1-flash-lite');

    // 2. Next request succeeds directly on 3.5 FL
    fail35 = false;
    const r2 = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-client-id': 'q2' },
        body: JSON.stringify({ contents: [] }),
      }
    );
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-public-gemini-model'), 'gemini-3.5-flash-lite');

    const statusBefore = (await (
      await fetch(`${gateway.baseUrl}/api/public-gemini/status`)
    ).json()) as PublicGeminiStatusPayload;
    assert.equal(statusBefore.dateKey, '2026-01-14');
    assert.deepEqual(statusBefore.models, [
      { id: 'gemini-3.5-flash-lite', used: 1, limit: 10, remaining: 9 },
      { id: 'gemini-3.1-flash-lite', used: 1, limit: 20, remaining: 19 },
    ]);
    assert.equal(statusBefore.totalUsed, 2);
    assert.equal(statusBefore.totalLimit, 30);

    // 3. Advance clock 20s past PST midnight -> 2026-01-15 00:00:10 PST -> counts auto-reset to 0
    clockMs = Date.parse('2026-01-15T08:00:10Z');
    assert.equal(getPacificDateKey(clockMs), '2026-01-15');

    const statusAfter = (await (
      await fetch(`${gateway.baseUrl}/api/public-gemini/status`)
    ).json()) as PublicGeminiStatusPayload;
    assert.equal(statusAfter.dateKey, '2026-01-15');
    assert.deepEqual(statusAfter.models, [
      { id: 'gemini-3.5-flash-lite', used: 0, limit: 10, remaining: 10 },
      { id: 'gemini-3.1-flash-lite', used: 0, limit: 20, remaining: 20 },
    ]);
    assert.equal(statusAfter.totalUsed, 0);
  } finally {
    await gateway.close();
  }
});

test('x-ai-purpose: live_comment is blocked with 403 and zero upstream calls', async () => {
  let upstreamCalls = 0;
  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-live-comment-guard',
    }),
    fetchImpl: (async () => {
      upstreamCalls += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });

  try {
    const res = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ai-purpose': 'live_comment',
        },
        body: JSON.stringify({ contents: [] }),
      }
    );
    assert.equal(res.status, 403);
    const json = (await res.json()) as { error?: { message?: string } };
    assert.equal(json.error?.message, PUBLIC_FREE_LIVE_COMMENT_FORBIDDEN_MESSAGE);
    assert.equal(upstreamCalls, 0);
  } finally {
    await gateway.close();
  }
});

test('admin stats & toggle enforce x-admin-password auth, persist via hubBridge, and hot-pause returns 503', async () => {
  let upstreamCalls = 0;
  const hubEngine = createHubEngine({
    config: {
      adminPassword: 'super-secret-admin-pass',
      githubToken: '',
      githubRepo: '',
      githubBranch: 'main',
    },
  });

  const gateway = await startTestGateway({
    config: resolvePublicGeminiRuntimeConfig({
      PUBLIC_GEMINI_API_KEY: 'AIza-admin-toggle-key',
    }),
    hubBridge: {
      storageMode: hubEngine.storageMode,
      verifyAdminFromHeader: (pwd, ip) =>
        hubEngine.verifyAdminFromHeader(pwd, ip),
      getPublicPoolEnabled: () => hubEngine.getPublicPoolEnabled(),
      setPublicPoolEnabled: (enabled) => hubEngine.setPublicPoolEnabled(enabled),
    },
    fetchImpl: (async () => {
      upstreamCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: 'resumed-ok' }] }, finishReason: 'STOP' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
  });

  try {
    // Unauthorized stats/toggle -> 401
    const unauthStats = await fetch(
      `${gateway.baseUrl}/api/public-gemini/admin/stats`
    );
    assert.equal(unauthStats.status, 401);

    const wrongToggle = await fetch(
      `${gateway.baseUrl}/api/public-gemini/admin/toggle`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': 'wrong-password',
        },
        body: JSON.stringify({ enabled: false }),
      }
    );
    assert.equal(wrongToggle.status, 401);

    // Valid admin reads stats -> 200
    const authStats = await fetch(
      `${gateway.baseUrl}/api/public-gemini/admin/stats`,
      {
        headers: { 'x-admin-password': 'super-secret-admin-pass' },
      }
    );
    assert.equal(authStats.status, 200);
    const statsJson = (await authStats.json()) as PublicGeminiStatusPayload & {
      storageMode: string;
    };
    assert.equal(statsJson.enabled, true);
    assert.equal(statsJson.storageMode, 'memory');

    // Pause pool -> 200, hub state updates, public status reflects enabled: false
    const pauseRes = await fetch(
      `${gateway.baseUrl}/api/public-gemini/admin/toggle`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': 'super-secret-admin-pass',
        },
        body: JSON.stringify({ enabled: false }),
      }
    );
    assert.equal(pauseRes.status, 200);
    assert.equal(await hubEngine.getPublicPoolEnabled(), false);

    // Model request while paused -> 503 & 0 upstream calls
    const blockedReq = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [] }),
      }
    );
    assert.equal(blockedReq.status, 503);
    const blockedJson = (await blockedReq.json()) as {
      error?: { message?: string };
    };
    assert.equal(blockedJson.error?.message, PUBLIC_FREE_PAUSED_MESSAGE);
    assert.equal(upstreamCalls, 0);

    // Resume pool -> 200, model request succeeds
    const resumeRes = await fetch(
      `${gateway.baseUrl}/api/public-gemini/admin/toggle`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': 'super-secret-admin-pass',
        },
        body: JSON.stringify({ enabled: true }),
      }
    );
    assert.equal(resumeRes.status, 200);
    assert.equal(await hubEngine.getPublicPoolEnabled(), true);

    const okReq = await fetch(
      `${gateway.baseUrl}/api/public-gemini/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [] }),
      }
    );
    assert.equal(okReq.status, 200);
    assert.equal(upstreamCalls, 1);
  } finally {
    await gateway.close();
  }
});
