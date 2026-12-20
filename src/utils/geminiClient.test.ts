import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_DIRECT_BASE,
  GEMINI_PROXY_BASE,
  buildGeminiEndpointCandidates,
  filterGenerateContentModels,
  formatGeminiClientError,
  isProxyFallbackResponse,
  normalizeGeminiModelId,
  pickPreferredGeminiModelIds,
  resolveEffectiveGeminiModel,
} from './geminiClient.ts';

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
