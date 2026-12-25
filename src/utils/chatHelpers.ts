import type {
  ActivePracticeContext,
  AiProviderConfig,
  BuiltinGeminiModel,
  ChapterInfo,
  ChatActionMode,
  ChatModelTier,
  OrbDockedEdge,
  OrbPosition,
  Question,
  SiteFreeGeminiModel,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import type { CompanionPromptContext } from '../types/companion';
import {
  computeChapterStats,
  computeOverallStats,
  getQuestionTypeLabel,
} from './quizLogic';
import {
  BUILTIN_HANARI_ID,
  BUILTIN_LILU_ID,
  BUILTIN_MENTOR_ID,
  BUILTIN_MILKFROG_ID,
  BUILTIN_RINYA_ID,
} from './appearanceDnaHelpers';
import {
  MISSING_GEMINI_KEY_ERROR,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
  streamGeminiGenerateContent,
} from './geminiClient';
import { buildChatSystemInstruction } from './aiPrompts';

export interface QuickActionConfig {
  id: 'analyze' | 'hint' | 'mnemonic' | 'diagnose' | 'variant' | 'formula' | 'report';
  label: string;
  shortLabel: string;
  prompt: string;
  fallbackPromptWithoutQuestion?: string;
  defaultTier: ChatModelTier;
  requiresQuestion: boolean;
}

export const CHAT_QUICK_ACTIONS: QuickActionConfig[] = [
  {
    id: 'analyze',
    label: '拆解当前题目的考点与易错陷阱',
    shortLabel: '拆解考点',
    prompt: '请深度拆解当前这道题的核心考点、逐项排错思路以及最容易踩的陷阱。',
    defaultTier: 'standard',
    requiresQuestion: true,
  },
  {
    id: 'hint',
    label: '思路提示（不直接剧透最终答案）',
    shortLabel: '思路提示',
    prompt:
      '请先不要直接告诉我答案，给我无剧透的解题思路提示和关键词分析，帮我自己想出来。',
    defaultTier: 'fast',
    requiresQuestion: true,
  },
  {
    id: 'mnemonic',
    label: '魔性口诀与离谱记忆法',
    shortLabel: '魔性口诀',
    prompt:
      '请针对当前题目的核心考点，用离谱比喻、魔性顺口溜或生活小剧场帮我彻底记住它！',
    fallbackPromptWithoutQuestion:
      '请挑一个当前题库里最容易混的高频考点，用魔性顺口溜和离谱生活比喻帮我秒记！',
    defaultTier: 'standard',
    requiresQuestion: false,
  },
  {
    id: 'diagnose',
    label: '分析错题与薄弱章节并给复习提醒',
    shortLabel: '错题分析',
    prompt:
      '请结合我目前的刷题进度、各章节正确率和错题本记录，帮我诊断薄弱项并给出下一步复习提醒。',
    defaultTier: 'standard',
    requiresQuestion: false,
  },
  {
    id: 'variant',
    label: '围绕当前考点再出一道变式练习题',
    shortLabel: '变式练习',
    prompt:
      '请围绕当前题目的核心考点，再原创 1 道同考点的变式练习题考考我（先别给答案，等我回答后再批改）。',
    fallbackPromptWithoutQuestion:
      '请结合我的薄弱章节或高频考点，原创 1 道练习题考考我（先别给答案，等我回答后再批改）。',
    defaultTier: 'standard',
    requiresQuestion: false,
  },
  {
    id: 'formula',
    label: '分步推理、机制拆解或计算流程指导',
    shortLabel: '分步精讲',
    prompt:
      '请结合当前题目，分步梳理核心机制、判断条件或计算公式，列出关键步骤与标准答题要点。',
    fallbackPromptWithoutQuestion:
      '请帮我系统梳理当前题库高频考点的核心机制、鉴别要点或关键公式的适用条件与易错提醒。',
    defaultTier: 'standard',
    requiresQuestion: false,
  },
  {
    id: 'report',
    label: '生成当前题库的今日锐评战报卡片',
    shortLabel: '今日锐评战报',
    prompt:
      '请根据我当前的刷题进度、正确率、错题分布和连击状态，给我写一份专属的「今日锐评战报」并赐我一个搞笑称号！',
    defaultTier: 'standard',
    requiresQuestion: false,
  },
];

export interface CasualQuickActionConfig {
  id: 'slack' | 'comfort' | 'daily' | 'theater' | 'topic';
  shortLabel: string;
  label: string;
  prompt: string;
}

export const CASUAL_QUICK_ACTIONS: CasualQuickActionConfig[] = [
  {
    id: 'slack',
    shortLabel: '摸鱼吐槽',
    label: '摸鱼吐槽歇一口气',
    prompt: '脑子转不动啦，让我稍微摸鱼吐槽两句，你快顺着我的话一起唠唠！',
  },
  {
    id: 'comfort',
    shortLabel: '考前求安慰',
    label: '考前焦虑求顺毛安慰',
    prompt: '一想到考试和一堆知识点就有点焦虑，快来陪陪我、顺顺毛给我充个电～',
  },
  {
    id: 'daily',
    shortLabel: '聊聊日常',
    label: '不聊学习随便唠日常',
    prompt: '先不聊复习啦，今天心情和状态怎么样？跟我聊聊日常琐事或吃的喝的吧！',
  },
  {
    id: 'theater',
    shortLabel: '开启小剧场',
    label: '开启角色扮演小剧场',
    prompt: '*合上手里的东西看向你* 我们来开一段轻松的互动小剧场吧，由你先接上动作和对话！',
  },
  {
    id: 'topic',
    shortLabel: '换个话题',
    label: '换个新奇好玩的话题',
    prompt: '换个轻松好玩的新话题吧！你有什么想聊的奇思妙想或日常小故事吗？',
  },
];

export interface TavernScenePreset {
  id: 'default' | 'study_room' | 'late_desk' | 'cafe' | 'rooftop';
  label: string;
  description: string;
}

export const TAVERN_SCENE_PRESETS: TavernScenePreset[] = [
  {
    id: 'default',
    label: '自由默认',
    description: '自然日常陪伴，不限定特定场所，随当前对话氛围流动。',
  },
  {
    id: 'study_room',
    label: '自习室同桌',
    description: '安静暖光的自习室课桌旁，你们并肩坐在一起小声摸鱼传纸条或歇口气。',
  },
  {
    id: 'late_desk',
    label: '深夜书桌',
    description: '只亮着一盏暖黄台灯的深夜书桌前，窗外夜色沉静，手边放着热饮。',
  },
  {
    id: 'cafe',
    label: '课间咖啡馆',
    description: '空气里有现磨咖啡与甜点香气的街角咖啡馆，暂离紧张节奏放松片刻。',
  },
  {
    id: 'rooftop',
    label: '考前天台',
    description: '晚风轻拂的教学楼天台，远眺城市灯火与晚霞，适合吹风发呆和说真心话。',
  },
];

export function resolveTavernSceneText(
  sceneId: string,
  customSceneText?: string
): string {
  if (sceneId === 'custom' && customSceneText?.trim()) {
    return `自定义场景：${customSceneText.trim().slice(0, 120)}`;
  }
  const preset = TAVERN_SCENE_PRESETS.find((p) => p.id === sceneId);
  if (!preset || preset.id === 'default') {
    return customSceneText?.trim()
      ? `${preset?.label ?? '自由默认'}（补充氛围：${customSceneText.trim().slice(0, 120)}）`
      : '自由默认（自然松弛的日常陪伴氛围）';
  }
  return `${preset.label}——${preset.description}${
    customSceneText?.trim()
      ? `；补充细节：${customSceneText.trim().slice(0, 100)}`
      : ''
  }`;
}

export function getLocalTimePeriodContext(now = new Date()): {
  slotLabel: string;
  hourLabel: string;
  careHint: string;
} {
  const hour = now.getHours();
  const min = String(now.getMinutes()).padStart(2, '0');
  const hourLabel = `${String(hour).padStart(2, '0')}:${min}`;
  if (hour >= 0 && hour < 5) {
    return {
      slotLabel: '凌晨深夜',
      hourLabel,
      careHint: '现在已过零点处于深夜时段，语气可以更柔和贴心，自然流露关心对方别熬太晚、早点休息的惦记。',
    };
  }
  if (hour >= 5 && hour < 9) {
    return {
      slotLabel: '清晨早间',
      hourLabel,
      careHint: '现在是清晨时段，氛围清爽带着刚醒来的慵懒或元气感。',
    };
  }
  if (hour >= 9 && hour < 12) {
    return {
      slotLabel: '上午时段',
      hourLabel,
      careHint: '现在是上午时段，精力较充沛，互动节奏明快自然。',
    };
  }
  if (hour >= 12 && hour < 14) {
    return {
      slotLabel: '午间休息',
      hourLabel,
      careHint: '现在是午休饭点，可自然聊起午饭、犯困想午睡或短暂放松。',
  };
  }
  if (hour >= 14 && hour < 18) {
    return {
      slotLabel: '下午茶时段',
      hourLabel,
      careHint: '现在是午后时光，带着微醺阳光与适合喝杯奶茶/咖啡摸鱼喘口气的松弛感。',
    };
  }
  if (hour >= 18 && hour < 22) {
    return {
      slotLabel: '傍晚与晚间',
      hourLabel,
      careHint: '现在是傍晚/晚间时段，卸下一天疲惫后可以更轻松地闲聊散心。',
    };
  }
  return {
    slotLabel: '夜深时段',
    hourLabel,
    careHint: '现在已是夜晚较晚时分，互动更温柔松弛，适合深夜谈心。',
  };
}

export function parseFeynmanGrade(text: string): 'S' | 'A' | 'B' | 'C' | null {
  if (!text) return null;
  const strict = text.match(/\[\s*费曼评级\s*[:：]\s*([SABC])\s*\]/i);
  if (strict?.[1]) {
    return strict[1].toUpperCase() as 'S' | 'A' | 'B' | 'C';
  }
  const fallback = text.match(/费曼评级\s*[:：是为]\s*\*{0,2}\s*([SABC])\b/i);
  if (fallback?.[1]) {
    return fallback[1].toUpperCase() as 'S' | 'A' | 'B' | 'C';
  }
  return null;
}

export interface ParsedBattleReport {
  title: string;
  commentary: string;
  signoff: string;
}

export function parseBattleReportText(rawText: string): ParsedBattleReport {
  const cleaned = rawText.trim();
  const titleMatch = cleaned.match(
    /【\s*战报称号\s*】\s*([^\n【]+)/
  );
  const bodyMatch = cleaned.match(
    /【\s*锐评正文\s*】\s*([\s\S]*?)(?=【\s*明日签语\s*】|$)/
  );
  const signoffMatch = cleaned.match(/【\s*明日签语\s*】\s*([\s\S]+)/);

  const title = (titleMatch?.[1] ?? '今日刷题特种兵')
    .replace(/[*`「」"']/g, '')
    .trim()
    .slice(0, 22);
  const commentary = (
    bodyMatch?.[1] ??
    cleaned
      .replace(/【\s*战报称号\s*】[^\n]*/g, '')
      .replace(/【\s*明日签语\s*】[\s\S]*/g, '')
  )
    .replace(/\*\*/g, '')
    .trim();
  const signoff = (signoffMatch?.[1] ?? '明天继续冲，满绩稳稳拿下！')
    .replace(/[*`]/g, '')
    .trim()
    .slice(0, 60);

  return {
    title: title || '今日刷题特种兵',
    commentary: commentary || cleaned,
    signoff: signoff || '明天继续冲，满绩稳稳拿下！',
  };
}

export interface SiteFreeModelOption {
  id: SiteFreeGeminiModel;
  label: string;
  shortLabel: string;
  description: string;
}

export const SITE_FREE_GEMINI_MODELS: SiteFreeModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    shortLabel: '3.5 FL · 公益直连',
    description: '响应极速、每日额度充足，适合日常解题、口诀记忆、AI 导题与修题',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    shortLabel: '3.1 FL · 轻量极速',
    description: '独立免费额度池，延迟更低，与 3.5 Flash Lite 互补切换',
  },
];

export interface BuiltinModelOption {
  id: BuiltinGeminiModel;
  label: string;
  shortLabel: string;
  description: string;
}

export const BUILTIN_GEMINI_MODELS: BuiltinModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen · 标准',
    description: '推理与医学专业讲解更均衡，适合机制拆解、病例辨析与错题精讲',
  },
  {
    id: 'gemini-4-helium',
    label: 'Gemini 4 Helium',
    shortLabel: 'Helium · 深度',
    description: '更深度的长上下文理解与细腻表达，适合复杂知识串联与沉浸式角色扮演自由对话',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    shortLabel: '2.5 Pro · 旗舰',
    description: '谷歌旗舰稳健推理模型，适合高难度综合计算、精准医学机制辨析与复杂文档 AI 导题',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    shortLabel: 'Flash Lite · 极速',
    description: '响应更快、延迟更低，适合做题实时点评、快速思路提示与概念速查',
  },
];

export function formatGeminiModelDisplayName(
  config: Pick<AiProviderConfig, 'builtinModel' | 'geminiCustomModel'> &
    Partial<Pick<AiProviderConfig, 'provider' | 'siteFreeModel'>>
): string {
  if (config.provider === 'site_free') {
    const freeModelId =
      config.siteFreeModel === 'gemini-3.1-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-3.5-flash-lite';
    const found = SITE_FREE_GEMINI_MODELS.find((m) => m.id === freeModelId);
    return found ? found.label : 'Gemini 3.5 Flash Lite';
  }
  const override = (config.geminiCustomModel ?? '').trim().replace(/^models\//i, '');
  if (override) return override;
  const preset = BUILTIN_GEMINI_MODELS.find((m) => m.id === config.builtinModel);
  return preset ? preset.label : config.builtinModel || 'Gemini 4 Hydrogen';
}

export interface CustomChannelPreset {
  id: string;
  label: string;
  baseUrl: string;
  suggestedModel: string;
}

export const CUSTOM_CHANNEL_PRESETS: CustomChannelPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    suggestedModel: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    suggestedModel: 'deepseek-chat',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    suggestedModel: 'Qwen/Qwen2.5-72B-Instruct',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    suggestedModel: 'openai/gpt-4o-mini',
  },
];

export interface OrbClampDimensions {
  width: number;
  height: number;
}

export interface OrbBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const ORB_EDGE_MARGIN_PX = 4;
export const ORB_DOCK_ENTER_OVERSHOOT_PX = 38;
export const ORB_DOCK_EXIT_OVERSHOOT_PX = 30;
export const ORB_RUBBER_BAND_FACTOR = 0.28;
export const ORB_DOCK_PULL_OUT_THRESHOLD_PX = 28;

export function getOrbHorizontalBleedPx(orbWidth: number): number {
  return Math.round(Math.max(0, orbWidth) * 0.24);
}

export function clampDockedTabY(y: number, viewportHeight: number): number {
  const minY = 56;
  const maxY = Math.max(minY, viewportHeight - 110);
  return Math.round(Math.min(maxY, Math.max(minY, y)));
}

export function getOrbBounds(
  viewportWidth: number,
  viewportHeight: number,
  orbSize: number | OrbClampDimensions = 58,
  margin = 16,
  topSafeOffset = 8,
  horizontalBleedPx = 0,
  bottomSafeOffset = margin
): OrbBounds {
  const orbWidth = typeof orbSize === 'number' ? orbSize : orbSize.width;
  const orbHeight = typeof orbSize === 'number' ? orbSize : orbSize.height;
  const bleed = Math.max(0, horizontalBleedPx);
  const rawMinX = margin - bleed;
  const rawMaxX = viewportWidth - orbWidth - margin + bleed;
  const minX = Math.min(rawMinX, rawMaxX);
  const maxX = Math.max(rawMinX, rawMaxX);
  const minY = topSafeOffset;
  const maxY = Math.max(
    topSafeOffset,
    viewportHeight - orbHeight - bottomSafeOffset
  );
  return { minX, maxX, minY, maxY };
}

export function clampOrbPosition(
  pos: OrbPosition,
  viewportWidth: number,
  viewportHeight: number,
  orbSize: number | OrbClampDimensions = 58,
  margin = 16,
  topSafeOffset = 8,
  horizontalBleedPx = 0,
  bottomSafeOffset = margin
): OrbPosition {
  const { minX, maxX, minY, maxY } = getOrbBounds(
    viewportWidth,
    viewportHeight,
    orbSize,
    margin,
    topSafeOffset,
    horizontalBleedPx,
    bottomSafeOffset
  );
  const clamped: OrbPosition = {
    x: Math.round(Math.min(maxX, Math.max(minX, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, pos.y))),
  };
  if (pos.dockedEdge !== undefined) {
    clamped.dockedEdge = pos.dockedEdge;
  }
  return clamped;
}

export interface OrbEdgeDragResult {
  clampedX: number;
  clampedY: number;
  rubberOffsetX: number;
  overshootPx: number;
  overshootEdge: OrbDockedEdge | null;
  nextDockPreview: OrbDockedEdge | null;
}

export function evaluateOrbEdgeDrag(params: {
  rawX: number;
  rawY: number;
  viewportWidth: number;
  viewportHeight: number;
  orbWidth: number;
  orbHeight: number;
  prevDockPreview: OrbDockedEdge | null;
  margin?: number;
  topSafeOffset?: number;
  bottomSafeOffset?: number;
}): OrbEdgeDragResult {
  const margin = params.margin ?? ORB_EDGE_MARGIN_PX;
  const topSafeOffset = params.topSafeOffset ?? 8;
  const bottomSafeOffset = params.bottomSafeOffset ?? 8;
  const bleed = getOrbHorizontalBleedPx(params.orbWidth);
  const bounds = getOrbBounds(
    params.viewportWidth,
    params.viewportHeight,
    { width: params.orbWidth, height: params.orbHeight },
    margin,
    topSafeOffset,
    bleed,
    bottomSafeOffset
  );

  const clampedX = Math.round(
    Math.min(bounds.maxX, Math.max(bounds.minX, params.rawX))
  );
  const clampedY = Math.round(
    Math.min(bounds.maxY, Math.max(bounds.minY, params.rawY))
  );

  let overshootEdge: OrbDockedEdge | null = null;
  let overshootPx = 0;

  if (params.rawX < bounds.minX) {
    overshootEdge = 'left';
    overshootPx = bounds.minX - params.rawX;
  } else if (params.rawX > bounds.maxX) {
    overshootEdge = 'right';
    overshootPx = params.rawX - bounds.maxX;
  }

  const dampedMag =
    overshootPx > 0
      ? Math.min(44, Math.round(overshootPx * ORB_RUBBER_BAND_FACTOR))
      : 0;
  const rubberOffsetX =
    overshootEdge === 'left'
      ? -dampedMag
      : overshootEdge === 'right'
      ? dampedMag
      : 0;

  let nextDockPreview: OrbDockedEdge | null = null;
  if (overshootEdge) {
    if (overshootPx > ORB_DOCK_ENTER_OVERSHOOT_PX) {
      nextDockPreview = overshootEdge;
    } else if (
      params.prevDockPreview === overshootEdge &&
      overshootPx > ORB_DOCK_EXIT_OVERSHOOT_PX
    ) {
      nextDockPreview = overshootEdge;
    }
  }

  return {
    clampedX,
    clampedY,
    rubberOffsetX,
    overshootPx,
    overshootEdge,
    nextDockPreview,
  };
}

export function getDefaultOrbPosition(
  viewportWidth: number,
  viewportHeight: number,
  orbSize: number | OrbClampDimensions = 58,
  margin = 20,
  horizontalBleedPx = 0
): OrbPosition {
  const orbWidth = typeof orbSize === 'number' ? orbSize : orbSize.width;
  const orbHeight = typeof orbSize === 'number' ? orbSize : orbSize.height;
  return clampOrbPosition(
    {
      x: viewportWidth - orbWidth - margin + Math.round(horizontalBleedPx * 0.5),
      y: viewportHeight - orbHeight - margin - 12,
    },
    viewportWidth,
    viewportHeight,
    orbSize,
    Math.min(16, margin),
    8,
    horizontalBleedPx
  );
}

export function buildQuestionContextPayload(
  activeCtx: ActivePracticeContext | null,
  actionMode: ChatActionMode
) {
  if (!activeCtx) return null;
  const { question, submitted, selectedKeys, lastResult, source, wrongCount } =
    activeCtx;
  const hideAnswer = actionMode === 'hint';

  const subStemSuffix =
    question.type === 'matching' &&
    Array.isArray(question.subQuestions) &&
    question.subQuestions.length > 0
      ? `\n【配伍小题】\n${question.subQuestions
          .map((sq, idx) => `${idx + 1}. ${sq.stem}`)
          .join('\n')}`
      : '';

  return {
    order: question.order,
    chapterLabel: question.chapterLabel,
    typeLabel: getQuestionTypeLabel(question.type),
    stem: `${question.stem}${subStemSuffix}`,
    options: question.options,
    submitted,
    selectedKeys,
    lastResult,
    source: source ?? 'practice',
    wrongCount: wrongCount ?? 0,
    ...(hideAnswer
      ? {}
      : {
          answerSummary: question.answerSummary,
          explanation: question.explanation,
          keyPoint: question.keyPoint,
          pitfall: question.pitfall,
        }),
  };
}

export function buildStudySnapshot(
  chapters: ChapterInfo[],
  allQuestions: Question[],
  studyState: UserStudyState
) {
  const overall = computeOverallStats(allQuestions, studyState);
  const chapterStats = computeChapterStats(chapters, allQuestions, studyState);

  const weakChapters = chapterStats
    .filter((c) => c.practiced > 0 || c.wrongActive > 0)
    .sort((a, b) => a.accuracy - b.accuracy || b.wrongActive - a.wrongActive)
    .slice(0, 6)
    .map((c) => ({
      title: c.chapter.title,
      practiced: c.practiced,
      total: c.total,
      accuracy: c.accuracy,
      wrongActive: c.wrongActive,
    }));

  const wrongSamples = allQuestions
    .filter((q) => studyState.progressById[q.id]?.inWrongBook)
    .sort(
      (a, b) =>
        (studyState.progressById[b.id]?.wrongCount ?? 0) -
        (studyState.progressById[a.id]?.wrongCount ?? 0)
    )
    .slice(0, 12)
    .map((q) => ({
      order: q.order,
      chapterLabel: q.chapterLabel,
      typeLabel: getQuestionTypeLabel(q.type),
      keyPoint: q.keyPoint,
      wrongCount: studyState.progressById[q.id]?.wrongCount ?? 1,
    }));

  return {
    totalQuestions: overall.totalQuestions,
    practicedCount: overall.practicedCount,
    accuracy: overall.accuracy,
    wrongActiveCount: overall.wrongActiveCount,
    weakChapters,
    wrongSamples,
  };
}

/**
 * Local silent fallback commentary when live AI comment request fails or custom key is incomplete.
 */
export function buildLocalLiveCommentFallback(params: {
  characterId: string;
  isCorrect: boolean;
  streak: number;
  nickname: string;
  keyPoint: string;
}): string {
  const call = params.nickname ? `${params.nickname}，` : '';
  const kp = params.keyPoint ? `「${params.keyPoint.slice(0, 10)}」` : '这考点';

  if (params.isCorrect) {
    if (params.characterId === BUILTIN_RINYA_ID) {
      return params.streak >= 5
        ? `${call}${params.streak}连击很稳，${kp}拿下，继续保持冷静。`
        : `${call}判断利落，${kp}没被干扰项晃到，下一题。`;
    }
    if (params.characterId === BUILTIN_MENTOR_ID) {
      return params.streak >= 5
        ? `${call}连对${params.streak}题，${kp}扎实，别放松审题。`
        : `${call}答对了，牢记${kp}的适用前提条件。`;
    }
    if (params.characterId === BUILTIN_HANARI_ID) {
      return params.streak >= 5
        ? `${call}哇～${params.streak}连对！${kp}拿捏得超稳呀！`
        : `${call}答对啦！${kp}思路好清晰，继续加油～`;
    }
    if (params.characterId === BUILTIN_LILU_ID) {
      return params.streak >= 5
        ? `${call}哼哼，${params.streak}连击狂热！${kp}直接秒杀！`
        : `${call}漂亮，${kp}的坑没骗到你，快冲下一题！`;
    }
    if (params.characterId === BUILTIN_MILKFROG_ID) {
      return params.streak >= 5
        ? `${call}咕呱！${params.streak}连对直接封神，${kp}被你秒成渣啦！`
        : `${call}哇塞${kp}这都能秒？快给蛙蛙签个名！`;
    }
    return `${call}答对了！${kp}掌握到位，继续冲连击！`;
  }

  if (params.characterId === BUILTIN_RINYA_ID) {
    return `${call}${kp}失手了，十秒看清前提，下次别再错。`;
  }
  if (params.characterId === BUILTIN_MENTOR_ID) {
    return `${call}踩坑了，核对${kp}核心条件，错题已记账。`;
  }
  if (params.characterId === BUILTIN_HANARI_ID) {
    return `${call}没关系哦，提前揪出${kp}盲区超值的！`;
  }
  if (params.characterId === BUILTIN_LILU_ID) {
    return `${call}被出题人晃点啦！盯紧${kp}的易错陷阱！`;
  }
  if (params.characterId === BUILTIN_MILKFROG_ID) {
    return `${call}哈哈哈哈蛙蛙笑吐了！${kp}这坑都能跳进去啊！`;
  }
  return `${call}${kp}踩坑了，看眼解析稳住节奏继续！`;
}

/**
 * Reusable lightweight SSE chat fetcher for one-shot or mini-dialog AI tasks
 * (live comment, Lv.4 secret bond theater, Lv.5 oath blessing).
 */
export async function callAiSingleResponse(params: {
  aiConfig: AiProviderConfig;
  theme: UiTheme;
  bankName: string;
  actionMode: ChatActionMode;
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  companionContext: CompanionPromptContext;
  questionContext?: ReturnType<typeof buildQuestionContextPayload>;
  signal?: AbortSignal;
  preferLiteBuiltin?: boolean;
}): Promise<string> {
  const {
    aiConfig,
    theme,
    bankName,
    actionMode,
    messages,
    companionContext,
    questionContext,
    signal,
    preferLiteBuiltin,
  } = params;

  if (actionMode === 'live_comment' && aiConfig.provider === 'site_free') {
    throw new Error(
      '为保障免Key公共池每日额度，实时点评仅在使用「Gemini Key」或「自定义渠道」时可用。'
    );
  }

  if (isGeminiProviderMode(aiConfig.provider)) {
    const execCfg = resolveGeminiExecutionConfig(aiConfig);
    if (!execCfg.useSiteFree && !execCfg.apiKey) {
      throw new Error(MISSING_GEMINI_KEY_ERROR);
    }
    const targetModel = execCfg.useSiteFree
      ? execCfg.model
      : preferLiteBuiltin
      ? 'gemini-3.1-flash-lite'
      : execCfg.model;
    const systemInstruction = buildChatSystemInstruction({
      bankName,
      chatMode: 'normal',
      actionMode,
      companionContext,
      questionContext: questionContext ?? null,
      studySnapshot: null,
    });
    const { fullText } = await streamGeminiGenerateContent({
      apiKey: execCfg.apiKey,
      model: targetModel,
      preferProxy: execCfg.preferProxy,
      useSiteFree: execCfg.useSiteFree,
      purpose: actionMode,
      systemInstruction,
      contents: messages.slice(-16).map((m) => ({
        role: m.role,
        parts: [{ text: m.text }],
      })),
      generationConfig: {
        temperature: actionMode === 'live_comment' ? 0.75 : 0.65,
        maxOutputTokens: actionMode === 'live_comment' ? 180 : 1200,
      },
      onDelta: () => {},
      signal,
    });
    const cleaned = fullText.trim();
    if (!cleaned) throw new Error('empty');
    return cleaned;
  }

  if (
    !aiConfig.customBaseUrl.trim() ||
    !aiConfig.customApiKey.trim() ||
    !aiConfig.customModel.trim()
  ) {
    throw new Error('自定义渠道未配置完整');
  }

  const body = {
    provider: 'custom',
    customConfig: {
      baseUrl: aiConfig.customBaseUrl.trim(),
      apiKey: aiConfig.customApiKey.trim(),
      model: aiConfig.customModel.trim(),
    },
    messages,
    theme,
    actionMode,
    chatMode: 'normal',
    bankName,
    questionContext: questionContext ?? null,
    companionContext,
  };

  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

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
      try {
        const parsed = JSON.parse(jsonStr) as {
          delta?: string;
          error?: string;
        };
        if (parsed.error) {
          throw new Error(parsed.error);
        }
        if (parsed.delta) {
          fullText += parsed.delta;
        }
      } catch (err) {
        if (err instanceof Error && err.message && !err.message.includes('JSON')) {
          throw err;
        }
      }
    }
  }

  const cleaned = fullText.trim();
  if (!cleaned) throw new Error('empty');
  return cleaned;
}
