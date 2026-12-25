import type { AiProviderConfig } from '../types/quiz';
import {
  MISSING_GEMINI_KEY_ERROR,
  callGeminiGenerateContent,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
  streamGeminiGenerateContent,
} from './geminiClient';
import {
  buildAppearanceDnaPrompts,
  buildPromptRewritePrompts,
} from './aiPrompts';

export type PromptAiScene =
  | 'appearance_normal'
  | 'appearance_chibi'
  | 'appearance_to_chibi'
  | 'avatar_subject'
  | 'avatar_style'
  | 'sprite_subject'
  | 'sprite_style_lock'
  | 'sprite_negative'
  | 'persona_system';

export interface PromptAiCharacterContext {
  name?: string;
  title?: string;
  systemPrompt?: string;
  spritePrompt?: string;
  appearanceNormal?: string;
  appearanceChibi?: string;
  variant?: 'normal' | 'chibi';
  presetLabel?: string;
}

export interface PromptQuickChip {
  label: string;
  instruction: string;
}

export const PROMPT_SCENE_QUICK_CHIPS: Record<
  PromptAiScene,
  readonly PromptQuickChip[]
> = {
  appearance_normal: [
    {
      label: '+ 润色外貌与穿搭',
      instruction:
        '在保持人物核心辨识度下，丰富发丝质感、瞳孔细节、标志头饰与服装领口纹理的纯英文描述（不含动作与背景）。',
    },
    {
      label: '+ 换成白大褂学医穿搭',
      instruction:
        '保留角色原有发色、发型、瞳色与标志头饰不变，将服装调整为干练精致的医学白大褂搭配内搭衬衫/毛衣与学院风细节（不含动作与背景）。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将当前外貌与身材描述中的中文精准翻译并润色为地道英文生图外貌基因词，剔除多余动作或背景词。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '提炼高密度英文核心外貌关键词（发色、瞳色、发型、标志配饰、主服装与体态），移除重复词。',
    },
  ],
  appearance_chibi: [
    {
      label: '+ 强化 Q 萌圆润比例',
      instruction:
        '保留角色标志发色、发型、瞳色与配色服饰，强化 chibi 2-head-tall 大眼圆脸与超萌简化配饰描写（不含动作与背景）。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将 Q 版外貌描述中的中文精准翻译润色为地道英文 Q 版二头身外貌基因词。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '精简 Q 版外貌词，保留二头身比例、大眼圆颊、标志头饰与简化穿搭重点。',
    },
  ],
  appearance_to_chibi: [
    {
      label: '+ 正常版转写 Q 版',
      instruction:
        '根据正常版外貌基因词，保留发色、瞳色、头饰与核心服装风格，精确转写为 Q 版二头身圆润大眼与可爱简化服装版本。',
    },
  ],
  avatar_subject: [
    {
      label: '+ 微调表情神态',
      instruction:
        '外貌基因已单独管理。请聚焦优化头像的眼神方向、生动微笑/wink/冷峻微表情与局部光线氛围（不含白底抠图或全身词）。',
    },
    {
      label: '+ 医学氛围感/温柔笑',
      instruction:
        '保留角色既有特征，调整为温柔鼓励、眸光闪亮的柔和学术氛围感头像神态与构图短语。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将当前头像神态、镜头与氛围描述中的中文精准翻译并润色为地道流畅的英文提示词。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '去除与外貌基因重复的冗余词汇，精简为聚焦表情、视线与局部氛围的干净英文短语。',
    },
  ],
  avatar_style: [
    {
      label: '+ 润色细节',
      instruction:
        '润色当前 1:1 头像画风与构图词，提升光影质感、眼部高光与背景氛围协调度，保持方图特写构图。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将当前画风与镜头构图词中的中文描述精准翻译并精修为专业的英文图像风格标签。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '清理冗余冲突词，保留清晰的 1:1 头像构图词与核心画风标签。',
    },
  ],
  sprite_subject: [
    {
      label: '+ 更换动作与学具',
      instruction:
        '外貌与服饰已由外貌基因层自动拼接。请输出自然生动的全身站姿动作、手持医疗/学习道具（如听诊器、病历夹、平板或教材）与表情神态的英文短语（不含背景词）。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将当前立绘姿势、手持物与神态中的中文精准翻译并润色为简洁精准的英文动作提示词。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '去除多余外貌描写与冗余修饰，只保留清晰可还原的站姿动作、手持道具与神态表情词。',
    },
  ],
  sprite_style_lock: [
    {
      label: '+ 润色细节',
      instruction:
        '在不改变全身站姿与纯白 #FFFFFF 无影去背约束的前提下，优化画风、线稿清透度与上色质感描述。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将画风词翻译并精修为地道英文，必须保留 full body standing 与 solid pure white background (#FFFFFF) 去背要求。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '精简画风冗余词，务必严格保留纯白去背（#FFFFFF）与无阴影站姿约束词。',
    },
  ],
  sprite_negative: [
    {
      label: '+ 增强防崩手与去背景',
      instruction:
        '补充常见崩手、多指、复杂背景、地面阴影与水印相关的精炼英文负面提示词，去重排序。',
    },
    {
      label: '+ 中译英精修',
      instruction:
        '将负面要求中的中文描述转换为标准逗号分隔的英文负面提示词标签。',
    },
    {
      label: '+ 精简去冗余',
      instruction:
        '合并重复的负面标签，保留最有效的高权重负面控制词。',
    },
  ],
  persona_system: [
    {
      label: '+ 丰满人设与口癖',
      instruction:
        '结合角色名与头衔，用中文把人物性格反差、专属口头禅、医学辅导风格和说话节奏写得更立体鲜活，避免空洞套话。',
    },
    {
      label: '+ 强化毒舌/傲娇/温柔质感',
      instruction:
        '强化角色的说话语气张力与医学备考陪伴感，让称呼方式和解题纠错反应更有画面感。',
    },
    {
      label: '+ 精简提炼核心设定',
      instruction:
        '保留角色核心性格、口癖与教学原则，精简冗余长句为紧凑有力的 System Prompt。',
    },
  ],
};

/**
 * Cleans streaming or final LLM output for direct insertion into prompt textareas:
 * removes <think> blocks, markdown code fences, conversational prefixes, and wrapping quotes.
 */
export function sanitizeAiPromptOutput(raw: string): string {
  let text = (raw || '').trim();
  if (!text) return '';

  // Remove complete <think>...</think> blocks and any trailing incomplete <think>... while streaming
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/<think>[\s\S]*$/gi, '');
  text = text.trim();

  // Strip markdown fenced code blocks if present
  const fenceMatch = text.match(/^```(?:[a-zA-Z0-9_-]+)?\s*\n?([\s\S]*?)\n?```$/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  } else {
    text = text.replace(/^```(?:[a-zA-Z0-9_-]+)?\s*/g, '').replace(/```$/g, '').trim();
  }

  // Strip common conversational intro lines in CN/EN
  text = text.replace(
    /^(?:好的[，,。！!]?|没问题[，,。！!]?|当然[，,。！!]?)?\s*(?:以下是|这是|为你)?(?:优化|修改|改写|润色|精修|生成)?后的?(?:英文|中文)?(?:角色|头像|立绘|人设|负面)?(?:提示词|Prompt|prompt|描述)[：:]\s*/i,
    ''
  );
  text = text.replace(
    /^(?:Here(?:'s| is) the (?:refined|updated|rewritten|optimized) prompt\s*:)\s*/i,
    ''
  );
  text = text.trim();

  // Unwrap matching outer quotation marks
  if (
    (text.startsWith('"') && text.endsWith('"') && text.length >= 2) ||
    (text.startsWith("'") && text.endsWith("'") && text.length >= 2) ||
    (text.startsWith('“') && text.endsWith('”') && text.length >= 2)
  ) {
    text = text.slice(1, -1).trim();
  }

  return text;
}

export function formatActiveAiModelLabel(aiConfig: AiProviderConfig): string {
  if (aiConfig.provider === 'site_free') {
    return aiConfig.siteFreeModel === 'gemini-3.1-flash-lite'
      ? '免Key公共池 · Gemini 3.1 Flash Lite'
      : '免Key公共池 · Gemini 3.5 Flash Lite';
  }
  if (aiConfig.provider === 'custom') {
    const m = aiConfig.customModel.trim();
    return m ? `自定义 · ${m}` : '自定义渠道（未填模型）';
  }
  const override = (aiConfig.geminiCustomModel ?? '').trim().replace(/^models\//i, '');
  if (override) return `Gemini · ${override}`;
  switch (aiConfig.builtinModel) {
    case 'gemini-4-helium':
      return 'Gemini · Gemini 4 Helium';
    case 'gemini-2.5-pro':
      return 'Gemini · Gemini 2.5 Pro';
    case 'gemini-3.1-flash-lite':
      return 'Gemini · Gemini 3.1 Flash Lite';
    default:
      return 'Gemini · Gemini 4 Hydrogen';
  }
}

export function isAiConfigReadyForPromptHelper(
  aiConfig: AiProviderConfig
): { ok: boolean; reason?: string } {
  if (aiConfig.provider === 'site_free') {
    return { ok: true };
  }
  if (aiConfig.provider === 'custom') {
    if (
      !aiConfig.customBaseUrl.trim() ||
      !aiConfig.customApiKey.trim() ||
      !aiConfig.customModel.trim()
    ) {
      return {
        ok: false,
        reason: '自定义 AI 渠道尚未填写完整（Base URL / Key / 模型名），请先到「切换 AI 渠道」完成配置。',
      };
    }
    return { ok: true };
  }
  if (!(aiConfig.geminiApiKey ?? '').trim()) {
    return {
      ok: false,
      reason: MISSING_GEMINI_KEY_ERROR,
    };
  }
  return { ok: true };
}

export async function streamPromptRewrite(params: {
  aiConfig: AiProviderConfig;
  scene: PromptAiScene;
  currentPrompt: string;
  instruction: string;
  characterContext?: PromptAiCharacterContext;
  onPartialText?: (sanitizedText: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    aiConfig,
    scene,
    currentPrompt,
    instruction,
    characterContext,
    onPartialText,
    signal,
  } = params;

  const readyCheck = isAiConfigReadyForPromptHelper(aiConfig);
  if (!readyCheck.ok) {
    throw new Error(readyCheck.reason || 'AI 渠道尚未配置完整。');
  }

  const trimmedInstr = instruction.trim();
  if (!trimmedInstr) {
    throw new Error('请先输入你想让 AI 如何修改提示词，或点击快捷指令按钮。');
  }

  const internalAbort = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    internalAbort.abort();
  }, 60000);

  const forwardAbort = () => internalAbort.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timeoutId);
      const abortErr = new Error('已取消改写');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    if (isGeminiProviderMode(aiConfig.provider)) {
      const execCfg = resolveGeminiExecutionConfig(aiConfig);
      const { systemInstruction, userPrompt } = buildPromptRewritePrompts({
        scene,
        currentPrompt,
        instruction: trimmedInstr,
        characterContext,
      });
      let rawAccumulated = '';
      await streamGeminiGenerateContent({
        apiKey: execCfg.apiKey,
        model: execCfg.model,
        preferProxy: execCfg.preferProxy,
        useSiteFree: execCfg.useSiteFree,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 1600 },
        signal: internalAbort.signal,
        onDelta: (delta) => {
          rawAccumulated += delta;
          const cleaned = sanitizeAiPromptOutput(rawAccumulated);
          if (cleaned) {
            onPartialText?.(cleaned);
          }
        },
      });
      const finalClean = sanitizeAiPromptOutput(rawAccumulated);
      if (!finalClean) {
        throw new Error('AI 未返回有效的改写提示词内容，请调整指令后重试。');
      }
      return finalClean;
    }

    const body = {
      provider: 'custom',
      customConfig: {
        baseUrl: aiConfig.customBaseUrl.trim(),
        apiKey: aiConfig.customApiKey.trim(),
        model: aiConfig.customModel.trim(),
      },
      scene,
      currentPrompt,
      instruction: trimmedInstr,
      characterContext,
    };

    const res = await fetch('/api/rewrite-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: internalAbort.signal,
      body: JSON.stringify(body),
    });

    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok) {
      let errMsg = `AI 改词失败（HTTP ${res.status}）`;
      if (contentType.includes('application/json')) {
        try {
          const json = (await res.json()) as { error?: string };
          if (json.error) errMsg = json.error;
        } catch {
          // ignore
        }
      }
      throw new Error(errMsg);
    }

    if (!res.body) {
      throw new Error('服务器未返回有效响应流，请重试。');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let rawAccumulated = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const rawEvent of events) {
        const dataLine = rawEvent
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!dataLine) continue;
        const jsonStr = dataLine.slice(5).trim();
        if (!jsonStr) continue;
        let parsed: { delta?: string; error?: string; done?: boolean } | null = null;
        try {
          parsed = JSON.parse(jsonStr) as {
            delta?: string;
            error?: string;
            done?: boolean;
          };
        } catch {
          continue;
        }
        if (parsed?.error) {
          throw new Error(parsed.error);
        }
        if (typeof parsed?.delta === 'string' && parsed.delta.length > 0) {
          rawAccumulated += parsed.delta;
          const cleaned = sanitizeAiPromptOutput(rawAccumulated);
          if (cleaned) {
            onPartialText?.(cleaned);
          }
        }
      }
    }

    const finalClean = sanitizeAiPromptOutput(rawAccumulated);
    if (!finalClean) {
      throw new Error('AI 未返回有效的改写提示词内容，请调整指令后重试。');
    }
    return finalClean;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (timedOut) {
        throw new Error('AI 改写提示词超时（60秒），请稍后重试或切换更快的模型。');
      }
      throw err;
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function generateDualAppearancePrompts(params: {
  aiConfig: AiProviderConfig;
  name: string;
  title: string;
  systemPrompt: string;
  signal?: AbortSignal;
}): Promise<{ normal: string; chibi: string }> {
  const { aiConfig, name, title, systemPrompt, signal } = params;
  const readyCheck = isAiConfigReadyForPromptHelper(aiConfig);
  if (!readyCheck.ok) {
    throw new Error(readyCheck.reason || 'AI 渠道尚未配置完整。');
  }

  const internalAbort = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    internalAbort.abort();
  }, 60000);

  const forwardAbort = () => internalAbort.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timeoutId);
      const abortErr = new Error('已取消生成外貌基因');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    if (isGeminiProviderMode(aiConfig.provider)) {
      const execCfg = resolveGeminiExecutionConfig(aiConfig);
      const { systemInstruction, userPrompt } = buildAppearanceDnaPrompts({
        name,
        title,
        systemPrompt,
      });
      const { text } = await callGeminiGenerateContent({
        apiKey: execCfg.apiKey,
        model: execCfg.model,
        preferProxy: execCfg.preferProxy,
        useSiteFree: execCfg.useSiteFree,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.55,
          maxOutputTokens: 1200,
          responseMimeType: 'application/json',
        },
        signal: internalAbort.signal,
      });
      let cleaned = text
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<think>[\s\S]*$/gi, '')
        .trim();
      const fenceMatch = cleaned.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
      if (fenceMatch) cleaned = fenceMatch[1].trim();
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        cleaned = cleaned.slice(firstBrace, lastBrace + 1);
      }
      let parsed: { normal?: unknown; chibi?: unknown } = {};
      try {
        parsed = JSON.parse(cleaned) as { normal?: unknown; chibi?: unknown };
      } catch {
        throw new Error('AI 未返回合法的 JSON 外貌基因结果，请重试。');
      }
      const normal = sanitizeAiPromptOutput(
        typeof parsed.normal === 'string' ? parsed.normal : ''
      );
      const chibi = sanitizeAiPromptOutput(
        typeof parsed.chibi === 'string' ? parsed.chibi : ''
      );
      if (!normal || !chibi) {
        throw new Error('AI 未返回完整有效的双版外貌基因，请重试。');
      }
      return { normal, chibi };
    }

    const body = {
      provider: 'custom',
      customConfig: {
        baseUrl: aiConfig.customBaseUrl.trim(),
        apiKey: aiConfig.customApiKey.trim(),
        model: aiConfig.customModel.trim(),
      },
      name,
      title,
      systemPrompt,
    };

    const res = await fetch('/api/generate-appearance-dna', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: internalAbort.signal,
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as {
      normal?: string;
      chibi?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || `AI 生成双版外貌基因失败（HTTP ${res.status}）`);
    }
    const normal = sanitizeAiPromptOutput(data.normal || '');
    const chibi = sanitizeAiPromptOutput(data.chibi || '');
    if (!normal || !chibi) {
      throw new Error('AI 未返回完整有效的双版外貌基因，请重试。');
    }
    return { normal, chibi };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (timedOut) {
        throw new Error('AI 生成双版外貌基因超时（60秒），请稍后重试。');
      }
      throw err;
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', forwardAbort);
  }
}
