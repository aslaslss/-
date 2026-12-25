import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_AI_CONFIG,
  GEMINI_MANUAL_API_KEY_KEY,
  loadAiProviderConfig,
  saveAiProviderConfig,
} from './storage.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function withMockWindow(fn: (local: Storage, session: Storage) => void) {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  (globalThis as { window?: unknown }).window = {
    localStorage: local,
    sessionStorage: session,
  };
  try {
    fn(local, session);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
}

test('new user defaults to site_free channel with gemini-3.5-flash-lite', () => {
  withMockWindow(() => {
    const cfg = loadAiProviderConfig();
    assert.equal(cfg.provider, 'site_free');
    assert.equal(cfg.siteFreeModel, 'gemini-3.5-flash-lite');
    assert.equal(DEFAULT_AI_CONFIG.provider, 'site_free');
    assert.equal(DEFAULT_AI_CONFIG.siteFreeModel, 'gemini-3.5-flash-lite');
  });
});

test('existing builtin and custom users stay untouched without being forced to site_free', () => {
  withMockWindow((local) => {
    // Existing builtin user with personal Gemini key
    local.setItem(
      'medstats_ai_config_v1',
      JSON.stringify({
        provider: 'builtin',
        builtinModel: 'gemini-4-helium',
        geminiCustomModel: 'gemini-2.5-pro',
        geminiUseProxy: true,
      })
    );
    local.setItem(GEMINI_MANUAL_API_KEY_KEY, 'AIza-existing-user-key');

    const builtinCfg = loadAiProviderConfig();
    assert.equal(builtinCfg.provider, 'builtin');
    assert.equal(builtinCfg.builtinModel, 'gemini-4-helium');
    assert.equal(builtinCfg.geminiCustomModel, 'gemini-2.5-pro');
    assert.equal(builtinCfg.geminiApiKey, 'AIza-existing-user-key');

    // Existing custom OpenAI-compatible user
    local.clear();
    local.setItem(
      'medstats_ai_config_v1',
      JSON.stringify({
        provider: 'custom',
        customBaseUrl: 'https://api.deepseek.com/v1',
        customApiKey: 'sk-existing-custom',
        customModel: 'deepseek-chat',
      })
    );

    const customCfg = loadAiProviderConfig();
    assert.equal(customCfg.provider, 'custom');
    assert.equal(customCfg.customBaseUrl, 'https://api.deepseek.com/v1');
    assert.equal(customCfg.customApiKey, 'sk-existing-custom');
    assert.equal(customCfg.customModel, 'deepseek-chat');
  });
});

test('saveAiProviderConfig and loadAiProviderConfig preserve selected siteFreeModel cleanly', () => {
  withMockWindow(() => {
    saveAiProviderConfig({
      ...DEFAULT_AI_CONFIG,
      provider: 'site_free',
      siteFreeModel: 'gemini-3.1-flash-lite',
    });

    const loaded = loadAiProviderConfig();
    assert.equal(loaded.provider, 'site_free');
    assert.equal(loaded.siteFreeModel, 'gemini-3.1-flash-lite');
  });
});
