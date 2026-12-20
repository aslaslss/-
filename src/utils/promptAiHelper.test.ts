import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatActiveAiModelLabel,
  isAiConfigReadyForPromptHelper,
  sanitizeAiPromptOutput,
} from './promptAiHelper.ts';
import type { AiProviderConfig } from '../types/quiz.ts';

test('sanitizeAiPromptOutput strips think tags, markdown code fences, intro chatter, and outer quotes', () => {
  const raw = `<think>先分析一下角色特征</think>
\`\`\`text
"A smug anime girl wearing a crisp white lab coat, silver hair"
\`\`\``;
  assert.equal(
    sanitizeAiPromptOutput(raw),
    'A smug anime girl wearing a crisp white lab coat, silver hair'
  );

  const streamingIncomplete = '<think>正在思考中，还没结束';
  assert.equal(sanitizeAiPromptOutput(streamingIncomplete), '');

  const withPrefix = '好的，以下是优化后的英文提示词：“anime scholar with glasses, soft rim light”';
  assert.equal(
    sanitizeAiPromptOutput(withPrefix),
    'anime scholar with glasses, soft rim light'
  );
});

test('formatActiveAiModelLabel and isAiConfigReadyForPromptHelper reflect builtin and custom channels cleanly', () => {
  const builtinCfg: AiProviderConfig = {
    provider: 'builtin',
    builtinModel: 'gemini-3.1-flash-lite',
    customBaseUrl: '',
    customApiKey: '',
    customModel: '',
    sessionOnlyKey: false,
  };
  assert.equal(formatActiveAiModelLabel(builtinCfg), 'Gemini · Gemini 3.1 Flash Lite');
  assert.equal(isAiConfigReadyForPromptHelper(builtinCfg).ok, false);

  const readyBuiltinCfg: AiProviderConfig = {
    ...builtinCfg,
    geminiApiKey: 'AIzaSyTestKeyForUnitTest',
  };
  assert.equal(isAiConfigReadyForPromptHelper(readyBuiltinCfg).ok, true);

  const overrideBuiltinCfg: AiProviderConfig = {
    ...readyBuiltinCfg,
    geminiCustomModel: 'models/gemini-2.5-pro',
  };
  assert.equal(formatActiveAiModelLabel(overrideBuiltinCfg), 'Gemini · gemini-2.5-pro');

  const incompleteCustom: AiProviderConfig = {
    provider: 'custom',
    builtinModel: 'gemini-4-hydrogen',
    customBaseUrl: 'https://api.example.com/v1',
    customApiKey: '',
    customModel: 'deepseek-chat',
    sessionOnlyKey: false,
  };
  assert.equal(formatActiveAiModelLabel(incompleteCustom), '自定义 · deepseek-chat');
  assert.equal(isAiConfigReadyForPromptHelper(incompleteCustom).ok, false);
});
