import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_DIRECT_BASE,
  GEMINI_PROXY_BASE,
  PUBLIC_GEMINI_PROXY_BASE,
  buildGeminiEndpointCandidates,
  callGeminiGenerateContent,
  fetchPublicGeminiStatus,
  filterGenerateContentModels,
  formatGeminiClientError,
  isGeminiProviderMode,
  isProxyFallbackResponse,
  isThinkingConfigUnsupportedError,
  normalizeGeminiModelId,
  pickPreferredGeminiModelIds,
  resolveEffectiveGeminiModel,
  resolveGeminiExecutionConfig,
  streamGeminiGenerateContent,
  testSiteFreeGeminiConnection,
} from './geminiClient.ts';
import { callAiSingleResponse } from './chatHelpers.ts';

test('buildGeminiEndpointCandidates puts same-origin proxy first with direct fallback when enabled', () => {
  const withProxy = buildGeminiEndpointCandidates(
    '/v1beta/models?pageSize=200',
    true
  );
  assert.deepEqual(withProxy, [
    { url: `${GEMINI_PROXY_BASE}/v1beta/models?pageSize=200`, viaProxy: true },
    { url: `${GEMINI_DIRECT_BASE}/v1beta/models?pageSize=200`, viaProxy: false },
  ]);

  const directOnly = buildGeminiEndpointCandidates(
    'v1beta/models/gemini-2.5-pro:generateContent',
    false
  );
  assert.deepEqual(directOnly, [
    {
      url: `${GEMINI_DIRECT_BASE}/v1beta/models/gemini-2.5-pro:generateContent`,
      viaProxy: false,
    },
  ]);
});

test('isProxyFallbackResponse distinguishes missing proxy routes from real Google JSON errors', () => {
  assert.equal(isProxyFallbackResponse(404, 'text/plain; charset=utf-8'), true);
  assert.equal(isProxyFallbackResponse(405, ''), true);
  assert.equal(isProxyFallbackResponse(200, 'text/html; charset=utf-8'), true);
  assert.equal(isProxyFallbackResponse(404, 'text/html'), true);

  assert.equal(isProxyFallbackResponse(404, 'application/json'), false);
  assert.equal(
    isProxyFallbackResponse(403, 'application/json; charset=UTF-8'),
    false
  );
  assert.equal(isProxyFallbackResponse(429, 'application/json'), false);
  assert.equal(isProxyFallbackResponse(503, 'application/json'), false);
});

test('formatGeminiClientError produces actionable Chinese messages for common failure modes', () => {
  const proxyGeo = formatGeminiClientError(
    400,
    JSON.stringify({
      error: { status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' },
    }),
    true
  );
  assert.match(proxyGeo, /Cloudflare/);
  assert.match(proxyGeo, /GEMINI_UPSTREAM_BASE/);

  const directGeo = formatGeminiClientError(
    400,
    'User location is not supported for the API use.',
    false
  );
  assert.match(directGeo, /直连/);
  assert.match(directGeo, /Cloudflare Pages/);

  assert.match(formatGeminiClientError(401, 'API_KEY_INVALID'), /401\/403/);
  assert.match(formatGeminiClientError(403, 'PERMISSION_DENIED'), /401\/403/);
  assert.match(formatGeminiClientError(429, 'RESOURCE_EXHAUSTED'), /429/);
  assert.match(formatGeminiClientError(503, 'Service unavailable'), /503/);
  assert.match(formatGeminiClientError(404, 'models/foo not found'), /拉取可用模型/);
  assert.match(formatGeminiClientError(504, 'DEADLINE_EXCEEDED'), /超时/);
  assert.match(formatGeminiClientError(400, 'Unable to decode image mime type'), /图片/);
  assert.match(formatGeminiClientError(400, 'PROHIBITED_CONTENT blocked'), /安全过滤/);
});

test('filterGenerateContentModels strips models/ prefix and filters unsupported methods', () => {
  const payload = {
    models: [
      {
        name: 'models/gemini-2.5-pro',
        supportedGenerationMethods: ['generateContent', 'countTokens'],
      },
      {
        name: 'models/text-embedding-004',
        supportedGenerationMethods: ['embedContent'],
      },
      {
        name: 'models/gemini-4-helium-exp-05',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-4-hydrogen-preview',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-3.1-flash-lite',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-2.5-pro',
        supportedGenerationMethods: ['generateContent'],
      },
    ],
  };

  const models = filterGenerateContentModels(payload);
  assert.deepEqual(models, [
    'gemini-2.5-pro',
    'gemini-3.1-flash-lite',
    'gemini-4-helium-exp-05',
    'gemini-4-hydrogen-preview',
  ]);

  const preferred = pickPreferredGeminiModelIds(models);
  assert.deepEqual(preferred, {
    hydrogen: 'gemini-4-hydrogen-preview',
    helium: 'gemini-4-helium-exp-05',
    pro25: 'gemini-2.5-pro',
    flashLite: 'gemini-3.1-flash-lite',
  });
});

test('resolveEffectiveGeminiModel prefers normalized custom override over preset', () => {
  assert.equal(normalizeGeminiModelId(' models/gemini-2.5-pro '), 'gemini-2.5-pro');
  assert.equal(
    resolveEffectiveGeminiModel({
      builtinModel: 'gemini-4-hydrogen',
      geminiCustomModel: 'models/gemini-2.5-flash',
    }),
    'gemini-2.5-flash'
  );
  assert.equal(
    resolveEffectiveGeminiModel({
      builtinModel: 'gemini-4-helium',
      geminiCustomModel: '   ',
    }),
    'gemini-4-helium'
  );
});

test('isThinkingConfigUnsupportedError matches 400 thinkingConfig errors only', () => {
  assert.equal(
    isThinkingConfigUnsupportedError(
      400,
      '{"error":{"message":"Unknown name \\"thinkingLevel\\" in generationConfig.thinkingConfig"}}'
    ),
    true
  );
  assert.equal(
    isThinkingConfigUnsupportedError(400, 'thinkingBudget is not supported by this model'),
    true
  );
  assert.equal(isThinkingConfigUnsupportedError(500, 'thinkingConfig internal error'), false);
  assert.equal(isThinkingConfigUnsupportedError(400, 'API key not valid'), false);
});

function createSseStream(chunks: string[], delayMs = 0): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

test('streamGeminiGenerateContent captures MAX_TOKENS truncation vs STOP completion and emits deltas', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // Case 1: MAX_TOKENS truncation across multi-chunk SSE
    globalThis.fetch = (async () =>
      new Response(
        createSseStream([
          `data: ${JSON.stringify({
            candidates: [{ content: { parts: [{ text: '[{"stem":"Q1"}' }] } }],
          })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: ',{"stem":"Q2"' }] },
                finishReason: 'MAX_TOKENS',
              },
            ],
          })}\n\n`,
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )) as typeof fetch;

    const deltas1: string[] = [];
    const truncatedRes = await streamGeminiGenerateContent({
      apiKey: 'test-key',
      model: 'gemini-4-hydrogen',
      preferProxy: false,
      contents: [{ role: 'user', parts: [{ text: 'extract' }] }],
      onDelta: (d) => deltas1.push(d),
    });

    assert.equal(truncatedRes.fullText, '[{"stem":"Q1"},{"stem":"Q2"');
    assert.deepEqual(deltas1, ['[{"stem":"Q1"}', ',{"stem":"Q2"']);
    assert.equal(truncatedRes.truncated, true);
    assert.equal(truncatedRes.finishReason, 'MAX_TOKENS');

    // Case 2: Normal STOP completion
    globalThis.fetch = (async () =>
      new Response(
        createSseStream([
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '[{"stem":"Q1"}]' }] },
                finishReason: 'STOP',
              },
            ],
          })}\n\n`,
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )) as typeof fetch;

    const normalRes = await streamGeminiGenerateContent({
      apiKey: 'test-key',
      model: 'gemini-4-hydrogen',
      preferProxy: false,
      contents: [{ role: 'user', parts: [{ text: 'extract' }] }],
      onDelta: () => {},
    });

    assert.equal(normalRes.fullText, '[{"stem":"Q1"}]');
    assert.equal(normalRes.truncated, false);
    assert.equal(normalRes.finishReason, 'STOP');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('streamGeminiGenerateContent and callGeminiGenerateContent auto-fallback when thinkingConfig returns 400', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const streamBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      streamBodies.push(body);
      if (streamBodies.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              message: 'Invalid JSON payload received. Unknown name "thinkingConfig" at generation_config',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        createSseStream([
          `data: ${JSON.stringify({
            candidates: [
              { content: { parts: [{ text: '[{"stem":"OK"}]' }] }, finishReason: 'STOP' },
            ],
          })}\n\n`,
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      );
    }) as typeof fetch;

    const streamResult = await streamGeminiGenerateContent({
      apiKey: 'test-key',
      model: 'gemini-2.5-pro',
      preferProxy: false,
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      generationConfig: {
        maxOutputTokens: 65536,
        thinkingConfig: { thinkingLevel: 'LOW' },
      },
      onDelta: () => {},
    });

    assert.equal(streamResult.fullText, '[{"stem":"OK"}]');
    assert.equal(streamResult.truncated, false);
    assert.equal(streamBodies.length, 2);
    assert.ok((streamBodies[0].generationConfig as Record<string, unknown>).thinkingConfig);
    assert.equal(
      (streamBodies[1].generationConfig as Record<string, unknown>).thinkingConfig,
      undefined
    );

    // Non-streaming callGeminiGenerateContent also strips thinkingConfig on 400 and retries once
    const callBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      callBodies.push(body);
      if (callBodies.length === 1) {
        return new Response(
          JSON.stringify({
            error: { message: 'Unknown field thinkingLevel in thinkingConfig' },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const callResult = await callGeminiGenerateContent({
      apiKey: 'test-key',
      model: 'gemini-2.5-pro',
      preferProxy: false,
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      generationConfig: {
        maxOutputTokens: 32768,
        thinkingConfig: { thinkingLevel: 'LOW' },
      },
    });

    assert.equal(callResult.text, '{"ok":true}');
    assert.equal(callBodies.length, 2);
    assert.ok((callBodies[0].generationConfig as Record<string, unknown>).thinkingConfig);
    assert.equal(
      (callBodies[1].generationConfig as Record<string, unknown>).thinkingConfig,
      undefined
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('streamGeminiGenerateContent refreshes idle timeout on incoming chunks and aborts stalled streams', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 4 chunks spaced 35ms apart = 140ms total > idleTimeoutMs(90ms), must succeed because each chunk touches timer
    globalThis.fetch = (async () =>
      new Response(
        createSseStream(
          [
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'A' }] } }] })}\n\n`,
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'B' }] } }] })}\n\n`,
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'C' }] } }] })}\n\n`,
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'D' }] }, finishReason: 'STOP' }] })}\n\n`,
          ],
          35
        ),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )) as typeof fetch;

    const activeRes = await streamGeminiGenerateContent({
      apiKey: 'test-key',
      model: 'gemini-4-hydrogen',
      preferProxy: false,
      contents: [{ role: 'user', parts: [{ text: 'slow stream' }] }],
      idleTimeoutMs: 90,
      maxTotalTimeoutMs: 1000,
      onDelta: () => {},
    });
    assert.equal(activeRes.fullText, 'ABCD');
    assert.equal(activeRes.truncated, false);

    // Stalled stream that never sends data should abort with idle timeout error
    globalThis.fetch = (async (_url, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        streamGeminiGenerateContent({
          apiKey: 'test-key',
          model: 'gemini-4-hydrogen',
          preferProxy: false,
          contents: [{ role: 'user', parts: [{ text: 'hang' }] }],
          idleTimeoutMs: 50,
          maxTotalTimeoutMs: 500,
          onDelta: () => {},
        }),
      /空闲超时/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isGeminiProviderMode and resolveGeminiExecutionConfig distinguish site_free vs builtin', () => {
  assert.equal(isGeminiProviderMode('site_free'), true);
  assert.equal(isGeminiProviderMode('builtin'), true);
  assert.equal(isGeminiProviderMode('custom'), false);

  const siteFreeExec = resolveGeminiExecutionConfig({
    provider: 'site_free',
    siteFreeModel: 'gemini-3.1-flash-lite',
    builtinModel: 'gemini-4-hydrogen',
    geminiApiKey: 'AIza-should-not-be-sent',
    geminiCustomModel: 'gemini-2.5-pro',
    geminiUseProxy: false,
    customBaseUrl: '',
    customApiKey: '',
    customModel: '',
    sessionOnlyKey: false,
  });
  assert.deepEqual(siteFreeExec, {
    useSiteFree: true,
    apiKey: '',
    model: 'gemini-3.1-flash-lite',
    preferProxy: true,
  });

  const builtinExec = resolveGeminiExecutionConfig({
    provider: 'builtin',
    siteFreeModel: 'gemini-3.5-flash-lite',
    builtinModel: 'gemini-4-helium',
    geminiApiKey: ' AIza-personal-key ',
    geminiCustomModel: '',
    geminiUseProxy: false,
    customBaseUrl: '',
    customApiKey: '',
    customModel: '',
    sessionOnlyKey: false,
  });
  assert.deepEqual(builtinExec, {
    useSiteFree: false,
    apiKey: 'AIza-personal-key',
    model: 'gemini-4-helium',
    preferProxy: false,
  });
});

test('callGeminiGenerateContent and streamGeminiGenerateContent route useSiteFree through /api/public-gemini without x-goog-api-key', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const captured: Array<{ url: string; headers: Headers }> = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      captured.push({ url, headers: new Headers(init?.headers) });
      if (url.includes(':streamGenerateContent')) {
        return new Response(
          createSseStream([
            `data: ${JSON.stringify({
              candidates: [
                { content: { parts: [{ text: '免费流式回复' }] }, finishReason: 'STOP' },
              ],
            })}\n\n`,
          ]),
          {
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream',
              'X-Public-Gemini-Model': 'gemini-3.1-flash-lite',
            },
          }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: '免费单次回复' }] }, finishReason: 'STOP' },
          ],
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Public-Gemini-Model': 'gemini-3.5-flash-lite',
          },
        }
      );
    }) as typeof fetch;

    const single = await callGeminiGenerateContent({
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
      useSiteFree: true,
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    });
    assert.equal(single.text, '免费单次回复');
    assert.equal(single.viaProxy, true);
    assert.equal(single.usedModel, 'gemini-3.5-flash-lite');

    const deltas: string[] = [];
    const streamed = await streamGeminiGenerateContent({
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
      useSiteFree: true,
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      onDelta: (d) => deltas.push(d),
    });
    assert.equal(streamed.fullText, '免费流式回复');
    assert.deepEqual(deltas, ['免费流式回复']);
    assert.equal(streamed.usedModel, 'gemini-3.1-flash-lite');

    assert.equal(captured.length, 2);
    assert.equal(
      captured[0].url,
      `${PUBLIC_GEMINI_PROXY_BASE}/v1beta/models/gemini-3.5-flash-lite:generateContent`
    );
    assert.equal(
      captured[1].url,
      `${PUBLIC_GEMINI_PROXY_BASE}/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`
    );
    for (const req of captured) {
      assert.equal(req.headers.get('x-goog-api-key'), null);
      assert.ok((req.headers.get('x-client-id') ?? '').length > 0);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testSiteFreeGeminiConnection and fetchPublicGeminiStatus handle active, paused, and unconfigured states cleanly', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input) => {
      assert.equal(String(input), `${PUBLIC_GEMINI_PROXY_BASE}/status`);
      return new Response(
        JSON.stringify({
          available: true,
          enabled: true,
          sameOriginProxy: true,
          dateKey: '2026-04-12',
          models: [
            { id: 'gemini-3.5-flash-lite', used: 12, limit: 500, remaining: 488 },
            { id: 'gemini-3.1-flash-lite', used: 5, limit: 500, remaining: 495 },
          ],
          totalUsed: 17,
          totalLimit: 1000,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const status = await fetchPublicGeminiStatus();
    assert.equal(status.available, true);
    assert.equal(status.enabled, true);
    assert.equal(status.sameOriginProxy, true);
    assert.equal(status.totalUsed, 17);
    assert.equal(status.totalLimit, 1000);
    assert.equal(status.models[0].remaining, 488);

    const ok = await testSiteFreeGeminiConnection();
    assert.equal(ok.available, true);
    assert.equal(ok.enabled, true);
    assert.deepEqual(ok.models, [
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]);
    assert.match(ok.message, /免Key公共池/);

    // Paused by admin
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          available: true,
          enabled: false,
          sameOriginProxy: true,
          dateKey: '2026-04-12',
          models: [
            { id: 'gemini-3.5-flash-lite', used: 0, limit: 500, remaining: 500 },
            { id: 'gemini-3.1-flash-lite', used: 0, limit: 500, remaining: 500 },
          ],
          totalUsed: 0,
          totalLimit: 1000,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const paused = await testSiteFreeGeminiConnection();
    assert.equal(paused.ok, false);
    assert.equal(paused.enabled, false);
    assert.match(paused.message, /暂停/);

    // Unconfigured server key
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          available: false,
          enabled: true,
          sameOriginProxy: true,
          dateKey: '2026-04-12',
          models: [
            { id: 'gemini-3.5-flash-lite', used: 0, limit: 500, remaining: 500 },
            { id: 'gemini-3.1-flash-lite', used: 0, limit: 500, remaining: 500 },
          ],
          totalUsed: 0,
          totalLimit: 1000,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const unavailable = await testSiteFreeGeminiConnection();
    assert.equal(unavailable.available, false);
    assert.match(unavailable.message, /Gemini Key/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('purpose forwards x-ai-purpose header and callAiSingleResponse blocks live_comment on site_free', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  let capturedPurpose: string | null = null;
  try {
    globalThis.fetch = (async (_input, init) => {
      fetchCalls += 1;
      const headers = new Headers(init?.headers);
      capturedPurpose = headers.get('x-ai-purpose');
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // 1. callAiSingleResponse refuses live_comment on site_free with 0 network calls
    await assert.rejects(
      () =>
        callAiSingleResponse({
          aiConfig: {
            provider: 'site_free',
            siteFreeModel: 'gemini-3.5-flash-lite',
            builtinModel: 'gemini-4-hydrogen',
            geminiApiKey: '',
            geminiCustomModel: '',
            geminiUseProxy: true,
            customBaseUrl: '',
            customApiKey: '',
            customModel: '',
            sessionOnlyKey: false,
          },
          theme: 'academic',
          bankName: '内科学',
          actionMode: 'live_comment',
          messages: [{ role: 'user', text: '评价一下' }],
          companionContext: {
            characterId: 'guisheng',
            name: '归生',
            title: '伴学学长',
            systemPrompt: '温柔严谨',
            intimacyLevel: 1,
            intimacyTitle: '初见',
            nickname: '同学',
            streak: 0,
            isFever: false,
            isLateNightCare: false,
            tripleWrongCount: 0,
          },
        }),
      /实时点评仅在使用「Gemini Key」或「自定义渠道」时可用/
    );
    assert.equal(fetchCalls, 0);

    // 2. Normal request with purpose forwards x-ai-purpose header
    await callGeminiGenerateContent({
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
      useSiteFree: true,
      purpose: 'chat',
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    });
    assert.equal(fetchCalls, 1);
    assert.equal(capturedPurpose, 'chat');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


