import 'dotenv/config';
import express from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import { registerChatRoomRoutes } from './serverChatRoom.ts';
import { registerHubRoutes } from './serverHub.ts';
import { registerPublicGeminiRoutes } from './serverPublicGemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const ALLOWED_THEMES = new Set([
  'academic',
  'sakura',
  'kuromi',
  'midnight',
  'butter',
]);
const ALLOWED_ACTIONS = new Set([
  'free',
  'analyze',
  'hint',
  'mnemonic',
  'diagnose',
  'variant',
  'formula',
  'report',
  'feynman_start',
  'feynman_eval',
  'live_comment',
  'bond_theater',
  'oath_message',
  'casual_continue',
]);

interface IncomingMessage {
  role: 'user' | 'model';
  text: string;
}

interface QuestionContextPayload {
  order: number;
  chapterLabel: string;
  typeLabel: string;
  stem: string;
  options?: Array<{ key: string; text: string }>;
  submitted: boolean;
  selectedKeys?: string[];
  lastResult?: boolean | null;
  source?: 'practice' | 'wrong' | 'exam';
  wrongCount?: number;
  answerSummary?: string;
  explanation?: string;
  keyPoint?: string;
  pitfall?: string;
}

interface StudySnapshotPayload {
  totalQuestions: number;
  practicedCount: number;
  accuracy: number;
  wrongActiveCount: number;
  weakChapters: Array<{
    title: string;
    practiced: number;
    total: number;
    accuracy: number;
    wrongActive: number;
  }>;
  wrongSamples: Array<{
    order: number;
    chapterLabel: string;
    typeLabel: string;
    keyPoint: string;
    wrongCount: number;
  }>;
}

interface CustomProviderPayload {
  baseUrl?: unknown;
  apiKey?: unknown;
  model?: unknown;
}

interface IncomingImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
}

interface CompanionContextPayload {
  name?: unknown;
  title?: unknown;
  systemPrompt?: unknown;
  /** Stage-specific tone/address/attitude prompt for the active intimacy level */
  stagePrompt?: unknown;
  intimacyLevel?: unknown;
  intimacyTitle?: unknown;
  nickname?: unknown;
  equippedTitle?: unknown;
  /** Lv.5 unlocked custom tone/catchphrase tuning prompt */
  toneTweak?: unknown;
  streak?: unknown;
  isFever?: unknown;
  isLateNightCare?: unknown;
  tripleWrongCount?: unknown;
}

interface TavernContextPayload {
  userPersona?: {
    callMe?: unknown;
    bio?: unknown;
  };
  sceneText?: unknown;
  lorebookHits?: Array<{
    title?: unknown;
    content?: unknown;
  }>;
  localTimeContext?: {
    hourLabel?: unknown;
    slotLabel?: unknown;
    careHint?: unknown;
  };
  companionMoodEnabled?: unknown;
}

interface ChatRequestBody {
  messages?: unknown;
  images?: unknown;
  bankName?: unknown;
  provider?: unknown;
  model?: unknown;
  customConfig?: unknown;
  theme?: unknown;
  chatMode?: unknown;
  actionMode?: unknown;
  companionContext?: unknown;
  tavernContext?: unknown;
  questionContext?: unknown;
  studySnapshot?: unknown;
}

interface ExtractQuestionsBody {
  provider?: unknown;
  model?: unknown;
  customConfig?: unknown;
  textChunk?: unknown;
  images?: unknown;
  fillMissingExplanation?: unknown;
  allowAiCompletion?: unknown;
  fixedChapter?: unknown;
  maxOutputTokens?: unknown;
  stream?: unknown;
}

interface RepairQuestionsBody {
  provider?: unknown;
  model?: unknown;
  customConfig?: unknown;
  questions?: unknown;
  scopeMode?: unknown;
  userHint?: unknown;
  bankName?: unknown;
  maxOutputTokens?: unknown;
}

function clampMaxOutputTokens(raw: unknown, fallback = 65536): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(2048, Math.min(65536, Math.floor(num)));
}

function parseOptionalExplicitMaxTokens(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.max(2048, Math.min(65536, Math.floor(num)));
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGES_PER_REQUEST = 8;
const MAX_IMAGE_BASE64_LENGTH = 4_500_000;

function sanitizeImages(raw: unknown): {
  ok: true;
  images: IncomingImage[];
} | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, images: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: '图片参数格式不正确。' };
  }
  if (raw.length > MAX_IMAGES_PER_REQUEST) {
    return {
      ok: false,
      error: `单次最多上传 ${MAX_IMAGES_PER_REQUEST} 张图片，请分批识别。`,
    };
  }

  const images: IncomingImage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: '包含无效的图片项。' };
    }
    const rec = item as Record<string, unknown>;
    const rawMime = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
    const mimeType =
      rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      return {
        ok: false,
        error: '仅支持 JPG、PNG 或 WebP 格式的图片。',
      };
    }
    if (typeof rec.data !== 'string') {
      return { ok: false, error: '图片数据为空或格式错误。' };
    }
    const cleaned = rec.data
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      .replace(/\s+/g, '');
    if (!cleaned || cleaned.length > MAX_IMAGE_BASE64_LENGTH) {
      return {
        ok: false,
        error: '单张图片压缩后体积仍过大，请裁剪或减少分辨率后重试。',
      };
    }
    images.push({
      mimeType: mimeType as IncomingImage['mimeType'],
      data: cleaned,
    });
  }

  return { ok: true, images };
}

function isVisionUnsupportedMessage(status: number, detail: string): boolean {
  const lower = detail.toLowerCase();
  if (status !== 400 && status !== 422 && status !== 404) return false;
  return (
    lower.includes('image') ||
    lower.includes('vision') ||
    lower.includes('multimodal') ||
    lower.includes('image_url') ||
    lower.includes('expected a string') ||
    lower.includes('content must be a string') ||
    lower.includes('does not support')
  );
}

function isPrivateOrReservedIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ipVersion === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(normalized.slice(7));
    }
    if (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

async function validateExternalBaseUrl(
  rawUrl: unknown
): Promise<{ ok: true; baseUrl: string } | { ok: false; error: string }> {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: '请填写有效的接口地址（Base URL）。' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 300) {
    return { ok: false, error: '接口地址为空或长度超出限制。' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: '接口地址格式不正确，请输入完整的 https:// 地址（如 https://api.openai.com/v1）。',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: '出于安全保护，自定义渠道接口地址仅支持 https:// 协议。',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '接口地址中不能包含账号密码凭据。' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, error: '不允许访问本地或内网地址，请填写公网 HTTPS 接口地址。' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, error: '不允许访问私有或保留网段 IP，请填写公网域名或地址。' };
    }
  } else {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (records.length === 0) {
        return { ok: false, error: '无法解析该接口域名，请检查拼写是否正确。' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return {
            ok: false,
            error: '该域名解析到了受限的内网或本地地址，已拒绝连接。',
          };
        }
      }
    } catch {
      return { ok: false, error: '接口域名 DNS 解析失败，请检查地址是否正确。' };
    }
  }

  // Strip trailing slashes and accidental /chat/completions suffix
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.endsWith('/chat/completions')) {
    cleanPath = cleanPath.slice(0, -'/chat/completions'.length);
  } else if (cleanPath.endsWith('/models')) {
    cleanPath = cleanPath.slice(0, -'/models'.length);
  }

  return {
    ok: true,
    baseUrl: `${parsed.origin}${cleanPath}`,
  };
}

function getIntimacyStageModifier(level: number): string {
  switch (level) {
    case 5:
      return '【关系阶段：Lv.5 满绩誓约】从容笃定、全心托底。不刻意煽情，三言两语就能接住思路，既有老搭档的默契，也有考前冲刺时令人安心的专业定力。';
    case 4:
      return '【关系阶段：Lv.4 灵魂契约】深度信任、细致关照。语气更贴近角色本色且真诚护短，除了精准解题，还会主动留意用户的刷题节奏与状态。';
    case 3:
      return '【关系阶段：Lv.3 默契拍档】默契十足、直奔要害。若用户已设置专属称呼可自然呼唤；更善于点出用户容易混淆的考点边界并提醒避坑。';
    case 2:
      return '【关系阶段：Lv.2 刷题搭子】熟络自然、节奏明快。像并肩刷题的熟人一样，在严谨讲解后可简短点评作答习惯，给出轻松真诚的鼓励。';
    default:
      return '【关系阶段：Lv.1 初次结缘】礼貌克制、清晰专业。以“同学”或“你”自然称呼，聚焦题目本身与考点逻辑，保持适度距离感。';
  }
}

function buildDynamicCompanionInstruction(
  _theme: string,
  rawCompanion: CompanionContextPayload | null
): string {
  if (!rawCompanion) {
    return [
      '【角色身份】名称：「默认医学助理」｜头衔：「通用医学 AI 助教」',
      '【角色核心人设】你是一位专业、客观、清晰的通用医学学习 AI 助教，熟悉基础医学、临床医学、药学、预防医学及医学统计学等学科备考规律。请按“核心结论 → 机制/依据拆解 → 易错对比”的结构高效解答医学题目、图片与文档资料问题，语气平和克制、严谨准确。',
      getIntimacyStageModifier(1),
    ].join('\n\n');
  }

  const name =
    typeof rawCompanion.name === 'string' && rawCompanion.name.trim()
      ? rawCompanion.name.trim().slice(0, 24)
      : '默认医学助理';
  const title =
    typeof rawCompanion.title === 'string' && rawCompanion.title.trim()
      ? rawCompanion.title.trim().slice(0, 28)
      : '通用医学 AI 助教';
  const customPrompt =
    typeof rawCompanion.systemPrompt === 'string' && rawCompanion.systemPrompt.trim()
      ? rawCompanion.systemPrompt.trim().slice(0, 1500)
      : `你是「${name}」（${title}），负责陪伴用户高效刷题与攻克医学考点。`;

  const rawLevel =
    typeof rawCompanion.intimacyLevel === 'number' &&
    Number.isFinite(rawCompanion.intimacyLevel)
      ? Math.min(5, Math.max(1, Math.floor(rawCompanion.intimacyLevel)))
      : 1;
  const intimacyTitle =
    typeof rawCompanion.intimacyTitle === 'string' && rawCompanion.intimacyTitle.trim()
      ? rawCompanion.intimacyTitle.trim().slice(0, 16)
      : `Lv.${rawLevel}`;
  const customStagePrompt =
    typeof rawCompanion.stagePrompt === 'string' && rawCompanion.stagePrompt.trim()
      ? rawCompanion.stagePrompt.trim().slice(0, 360)
      : '';
  const nickname =
    rawLevel >= 3 &&
    typeof rawCompanion.nickname === 'string' &&
    rawCompanion.nickname.trim()
      ? rawCompanion.nickname.trim().slice(0, 16)
      : '';
  const equippedTitle =
    typeof rawCompanion.equippedTitle === 'string' &&
    rawCompanion.equippedTitle.trim()
      ? rawCompanion.equippedTitle.trim().slice(0, 24)
      : '';
  const toneTweak =
    rawLevel >= 5 &&
    typeof rawCompanion.toneTweak === 'string' &&
    rawCompanion.toneTweak.trim()
      ? rawCompanion.toneTweak.trim().slice(0, 300)
      : '';
  const streak =
    typeof rawCompanion.streak === 'number' && Number.isFinite(rawCompanion.streak)
      ? Math.max(0, Math.floor(rawCompanion.streak))
      : 0;
  const isFever = Boolean(rawCompanion.isFever) || streak >= 5;
  const isLateNightCare = Boolean(rawCompanion.isLateNightCare);
  const tripleWrongCount =
    typeof rawCompanion.tripleWrongCount === 'number' &&
    Number.isFinite(rawCompanion.tripleWrongCount)
      ? Math.max(0, Math.floor(rawCompanion.tripleWrongCount))
      : 0;

  const stageInstruction = customStagePrompt
    ? `【当前亲密度阶段语气与互动设定（Lv.${rawLevel} · ${intimacyTitle}）】\n请严格在角色底色之上叠加以下阶段语气、称呼倾向与互动分寸（自然克制、切忌生硬或油腻）：\n${customStagePrompt}`
    : getIntimacyStageModifier(rawLevel);

  const lines = [
    `【角色身份】名称：「${name}」｜头衔：「${title}」`,
    `【角色核心人设（必须严格遵守，绝不 OOC）】\n${customPrompt}`,
    stageInstruction,
  ];

  if (toneTweak) {
    lines.push(
      `【Lv.5 专属语气微调指令（叠加到你的人设口癖中自然体现）】\n${toneTweak}`
    );
  }

  if (nickname) {
    lines.push(
      `【专属称呼】用户已解锁 Lv.3 专属称呼，请你自然称呼对方为「${nickname}」（无需每句生硬重复，恰当融入对话即可）。`
    );
  }
  if (equippedTitle) {
    lines.push(
      `【用户当前佩戴成就称号】「${equippedTitle}」（请在合适时机自然夸赞、互动或调侃这个称号）。`
    );
  }

  const stateHints: string[] = [];
  if (isFever) {
    stateHints.push(
      `用户正处于「连击狂热 Fever」状态（当前已连续答对 ${streak} 题），手感火热，可顺势用符合人设的口吻肯定其连击势头！`
    );
  }
  if (isLateNightCare) {
    stateHints.push(
      '现在是本地深夜 0:00–5:00 且用户已熬夜刷满 5 题，请在回答开头或结尾用符合你人设的语气叮嘱对方注意休息、别熬坏身体。'
    );
  }
  if (tripleWrongCount >= 3) {
    stateHints.push(
      `注意：用户在当前这道题已经累计答错 ${tripleWrongCount} 次（同一个坑摔了三次），请用人设语气稍微提醒一下，再给出让人彻底忘不掉的记忆抓手。`
    );
  }
  if (stateHints.length > 0) {
    lines.push(`【实时伴学状态触发】\n- ${stateHints.join('\n- ')}`);
  }

  lines.push(
    '底线要求：无论性格多俏皮、冷峻或温柔，所有医学专业概念、生理病理机制、药理与临床依据、公式推导及结论表述必须 100% 严谨准确。'
  );
  return lines.join('\n\n');
}

function buildCasualCompanionInstruction(
  rawCompanion: CompanionContextPayload | null,
  rawTavern: TavernContextPayload | null,
  actionMode: string
): string {
  const name =
    rawCompanion &&
    typeof rawCompanion.name === 'string' &&
    rawCompanion.name.trim()
      ? rawCompanion.name.trim().slice(0, 24)
      : '伴学搭档';
  const title =
    rawCompanion &&
    typeof rawCompanion.title === 'string' &&
    rawCompanion.title.trim()
      ? rawCompanion.title.trim().slice(0, 28)
      : '日常陪聊伙伴';
  const customPrompt =
    rawCompanion &&
    typeof rawCompanion.systemPrompt === 'string' &&
    rawCompanion.systemPrompt.trim()
      ? rawCompanion.systemPrompt.trim().slice(0, 1500)
      : `你是「${name}」（${title}），请保持你独特的性格与口癖与用户自然交流。`;

  const rawLevel =
    rawCompanion &&
    typeof rawCompanion.intimacyLevel === 'number' &&
    Number.isFinite(rawCompanion.intimacyLevel)
      ? Math.min(5, Math.max(1, Math.floor(rawCompanion.intimacyLevel)))
      : 1;
  const intimacyTitle =
    rawCompanion &&
    typeof rawCompanion.intimacyTitle === 'string' &&
    rawCompanion.intimacyTitle.trim()
      ? rawCompanion.intimacyTitle.trim().slice(0, 16)
      : `Lv.${rawLevel}`;
  const customStagePrompt =
    rawCompanion &&
    typeof rawCompanion.stagePrompt === 'string' &&
    rawCompanion.stagePrompt.trim()
      ? rawCompanion.stagePrompt.trim().slice(0, 360)
      : '';
  const lv3Nickname =
    rawCompanion &&
    rawLevel >= 3 &&
    typeof rawCompanion.nickname === 'string' &&
    rawCompanion.nickname.trim()
      ? rawCompanion.nickname.trim().slice(0, 16)
      : '';
  const personaCallMe =
    rawTavern?.userPersona &&
    typeof rawTavern.userPersona.callMe === 'string' &&
    rawTavern.userPersona.callMe.trim()
      ? rawTavern.userPersona.callMe.trim().slice(0, 16)
      : '';
  const effectiveCallMe = personaCallMe || lv3Nickname;
  const personaBio =
    rawTavern?.userPersona &&
    typeof rawTavern.userPersona.bio === 'string' &&
    rawTavern.userPersona.bio.trim()
      ? rawTavern.userPersona.bio.trim().slice(0, 400)
      : '';
  const equippedTitle =
    rawCompanion &&
    typeof rawCompanion.equippedTitle === 'string' &&
    rawCompanion.equippedTitle.trim()
      ? rawCompanion.equippedTitle.trim().slice(0, 24)
      : '';
  const toneTweak =
    rawCompanion &&
    rawLevel >= 5 &&
    typeof rawCompanion.toneTweak === 'string' &&
    rawCompanion.toneTweak.trim()
      ? rawCompanion.toneTweak.trim().slice(0, 300)
      : '';

  const stageInstruction = customStagePrompt
    ? `【当前亲密度阶段（Lv.${rawLevel} · ${intimacyTitle}）】\n在你的性格底色之上叠加此阶段关系分寸与语气：\n${customStagePrompt}`
    : getIntimacyStageModifier(rawLevel);

  const lines: string[] = [
    `【角色扮演模式 · 自由闲聊（SillyTavern 轻量酒馆对话）】`,
    `【角色身份】名称：「${name}」｜头衔：「${title}」`,
    `【角色核心人设与说话口癖（严格遵守，绝不 OOC）】\n${customPrompt}`,
    stageInstruction,
  ];

  if (toneTweak) {
    lines.push(`【Lv.5 专属语气微调】\n${toneTweak}`);
  }

  if (effectiveCallMe || personaBio || equippedTitle) {
    const userLines: string[] = [];
    if (effectiveCallMe) {
      userLines.push(`- 称呼对方为：「${effectiveCallMe}」（自然融入对话，不要每句话生硬重复）`);
    }
    if (personaBio) {
      userLines.push(`- 对方自述与生活背景：${personaBio}`);
    }
    if (equippedTitle) {
      userLines.push(`- 对方当前佩戴称号：「${equippedTitle}」（可偶尔顺嘴调侃或夸赞）`);
    }
    lines.push(`【用户人设（User Persona）】\n${userLines.join('\n')}`);
  }

  const sceneText =
    rawTavern && typeof rawTavern.sceneText === 'string'
      ? rawTavern.sceneText.trim().slice(0, 240)
      : '';
  const timeSlotLabel =
    rawTavern?.localTimeContext &&
    typeof rawTavern.localTimeContext.slotLabel === 'string'
      ? rawTavern.localTimeContext.slotLabel.trim().slice(0, 24)
      : '';
  const hourLabel =
    rawTavern?.localTimeContext &&
    typeof rawTavern.localTimeContext.hourLabel === 'string'
      ? rawTavern.localTimeContext.hourLabel.trim().slice(0, 16)
      : '';
  const careHint =
    rawTavern?.localTimeContext &&
    typeof rawTavern.localTimeContext.careHint === 'string'
      ? rawTavern.localTimeContext.careHint.trim().slice(0, 120)
      : '';

  if (sceneText || timeSlotLabel) {
    const envLines: string[] = [];
    if (sceneText) envLines.push(`- 当前所处场景与氛围：${sceneText}`);
    if (timeSlotLabel) {
      envLines.push(
        `- 本地真实时间：${timeSlotLabel}${hourLabel ? `（${hourLabel}）` : ''}${
          careHint ? `；${careHint}` : ''
        }`
      );
    }
    lines.push(`【当前对话场景与时间线】\n${envLines.join('\n')}`);
  }

  const rawLoreHits = Array.isArray(rawTavern?.lorebookHits)
    ? rawTavern.lorebookHits
    : [];
  const validLore = rawLoreHits
    .map((entry) => {
      const t =
        entry && typeof entry.title === 'string'
          ? entry.title.trim().slice(0, 48)
          : '';
      const c =
        entry && typeof entry.content === 'string'
          ? entry.content.trim().slice(0, 600)
          : '';
      return c ? (t ? `- 「${t}」：${c}` : `- ${c}`) : '';
    })
    .filter(Boolean)
    .slice(0, 5);
  if (validLore.length > 0) {
    lines.push(
      `【触发的世界观 / 共同回忆词条（自然融合，不要生硬背诵设定）】\n${validLore.join('\n')}`
    );
  }

  lines.push(
    [
      '【自由闲聊对话准则（非常重要）】',
      '1. 这是一场纯粹的日常闲聊、情绪接住或小剧场互动——**不要强行把话题扯回做题、背书、网课或医学说教**，除非用户自己主动提起学习或题目。',
      '2. 鼓励使用简洁生动的 `*动作、表情或神态描写*`（例如 `*托着腮帮子瞥了你一眼*`、`*把吸管咬扁了一点*`），与口语对话自然交织，切忌写成长篇大论的小说说明书或分点攻略列表。',
      '3. 回复节奏轻快真实，像真人在身边聊天一样（通常 2～5 句话或一小段生动互动即可，随用户话题深浅自然伸缩）。',
      '4. 若用户主动求助医学知识，再保证专业内容严谨准确，但语气依然贴合角色人设。',
      '5. 【伴学动作联动情绪标签】请在回复最末尾单独附带一个隐形情绪标签（5 选 1，必须严格用英文方括号格式：`[MOOD:happy]`、`[MOOD:gentle]`、`[MOOD:shy]`、`[MOOD:angry]` 或 `[MOOD:cold]`），用以驱动立绘微表情，不要对其做任何解释。',
    ].join('\n')
  );

  if (actionMode === 'casual_continue') {
    lines.push(
      '【续写指令】请紧接着你上一条回复的末尾自然往下续写（接续刚才的动作、神态与语气，不要重复已说过的内容，末尾同样附带 `[MOOD:...]` 标签）。'
    );
  }

  return lines.join('\n\n');
}

function getActionInstruction(actionMode: string, chatMode: string): string {
  if (actionMode === 'feynman_start') {
    return [
      '【当前模式：费曼反向拷打 · 出题发难阶段】',
      '请你用当前角色人设，**故意装作一个有点迷糊但爱抬杠/爱追问的同学**，围绕当前关联题目（尤其是名词解释、简答题或核心概念）或用户刚提到的知识点，抛出 **1 个似是而非的常见误解或犀利疑问**，请用户用自己的话给你讲明白。',
      '要求：',
      '1. 篇幅精炼（3–5 句话内），问题直击最容易混淆的采分点；',
      '2. 绝对不要直接公布标准答案，也不要给出评级；',
      '3. 结尾明确催促用户“快用你自己的话给我讲清楚”。',
    ].join('\n');
  }

  if (actionMode === 'feynman_eval' || chatMode === 'feynman') {
    return [
      '【当前模式：费曼反向拷打 · 听讲评判与打分阶段】',
      '用户正在尝试向你讲解知识点（或回答你的费曼追问）。请按以下规则回应：',
      '1. 如果用户是在明确要求你“出个题/拷打我/换个概念问我”，请直接装作迷糊同学抛出 1 个似是而非的误解让用户讲（此时不要输出评级标签）；',
      '2. 如果用户已经给出了自己的解释或回答，请严格对照该考点的核心采分点进行评判：',
      '   - 必须在回复开头第一行严格输出评级标签（四选一，格式不可改动）：`[费曼评级: S]`、`[费曼评级: A]`、`[费曼评级: B]` 或 `[费曼评级: C]`；',
      '   - 评级标准：S = 逻辑完整且精准命中全部核心采分点并能通俗讲透；A = 主体正确、命中大部分采分点但细节略有欠缺；B = 抓住部分关键词但存在模糊或遗漏关键前提；C = 理解跑偏、过于敷衍或答非所问；',
      '   - 用你的角色人设给出犀利/温柔的点评，列出「已命中的采分点」与「遗漏或易混补充」，最后可顺便抛出 1 句追问邀请继续挑战。',
    ].join('\n');
  }

  switch (actionMode) {
    case 'hint':
      return [
        '【当前指令模式：无剧透思路提示】',
        '重要约束：绝对不要直接说出正确选项字母、最终答案或最终结论！',
        '请按 3 个精炼要点引导学生自己做出判断：',
        '1. 圈出题干中的核心条件/关键词/设计类型；',
        '2. 点明本题对应的核心知识点或判断依据；',
        '3. 给出 1–2 个排除干扰项的思考方向，最后鼓励学生尝试作答。',
      ].join('\n');
    case 'analyze':
      return [
        '【当前指令模式：考点与易错陷阱深度拆解】',
        '请分点输出：1) 核心考点定位；2) 正确思路与逐项排错分析（若有选项）；3) 高频易错陷阱与速记提醒。',
      ].join('\n');
    case 'mnemonic':
      return [
        '【当前指令模式：魔性口诀与离谱记忆法】',
        '请针对当前题目（或用户提到的考点）的核心记忆点，用符合你角色人设的语气，打造一份让人看完就忘不掉的记忆法：',
        '1. **魔性顺口溜 / 极简口诀**（朗朗上口、押韵好背，最好 2–4 句）；',
        '2. **离谱比喻或生活小剧场**（把抽象概念/公式/检验条件翻译成极具画面感的搞笑段子）；',
        '3. **防翻车对照表**（1–2 句点明口诀每个词对应什么专业术语，确保上考场不会记偏）。',
      ].join('\n');
    case 'diagnose':
      return [
        '【当前指令模式：错题诊断与复习提醒】',
        '请紧密结合下方提供的用户真实刷题数据、薄弱章节与错题考点，输出：',
        '1. 当前掌握概况与最需优先攻克的 2–3 个薄弱环节；',
        '2. 针对用户错题规律的具体失分原因分析；',
        '3. 可立即执行的短周期复习提醒与刷题优先级建议（如果用户暂未做题，则给出高效复习路线提醒）。',
      ].join('\n');
    case 'variant':
      return [
        '【当前指令模式：同考点变式练习题】',
        '请围绕当前题目（或用户薄弱考点）原创 1 道高质量同考点变式题（可为单选或简短情景判断）。',
        '重要约束：先只给出题干（及选项）和一句作答提示，**不要立刻公布答案和解析**，明确邀请用户在下一轮回复自己的答案后再为其批改详解。',
      ].join('\n');
    case 'formula':
      return [
        '【当前指令模式：解题方法与公式计算分步指导】',
        '请按标准解题框架输出：',
        '1. 题干条件与适用方法判断（及前提条件/注意事项）；',
        '2. 规范解题步骤、核心公式与关键推导；',
        '3. 关键易错点提醒与标准结论写法。',
      ].join('\n');
    case 'report':
      return [
        '【当前指令模式：今日锐评战报】',
        '请紧密结合用户的真实刷题进度、正确率、错题本分布与连击表现，完全用你的角色人设生成一份有梗、好分享的「今日刷题锐评战报」。',
        '请严格按以下 3 个标签分段输出（便于前端渲染成精美战报卡片，不要输出多余 Markdown 代码块）：',
        '【战报称号】给用户起一个 4–10 字的搞笑/霸气专属称号（如“病例收割机”、“精准避开正确答案大师”）',
        '【锐评正文】120–180 字的角色专属锐评（结合具体题数、正确率、连击或薄弱章节进行幽默吐槽或花式夸夸，有数据、有情绪、有下一步行动建议）',
        '【明日签语】1 句 15–28 字的简短热血/傲娇/温柔收尾金句',
      ].join('\n');
    case 'live_comment':
      return [
        '【当前指令模式：做题实时悬浮极简气泡点评】',
        '用户刚刚作答完一道题，请完全贴合你的人设性格、当前亲密度阶段、连击数与佩戴称号，只输出 **1 句极简犀利或走心的实时点评**。',
        '硬性约束：总字数严格控制在 **20～35 个汉字以内**；严禁换行、严禁使用 Markdown、严禁分点或寒暄套话，直接脱口而出点破易错点或夸奖连击即可。',
      ].join('\n');
    case 'bond_theater':
      return [
        '【当前指令模式：Lv.4 秘密羁绊小剧场 · 考前互动谈心】',
        '你们已达到 Lv.4 灵魂契约，正在深夜自习室或考前间隙进行一次温馨/傲娇/冷峻护短的 2–3 轮谈心互动。',
        '要求：完全沉浸在角色人设中，可带一点简短的场景动作描写（如放在括号里），篇幅控制在 80–150 字，真诚回应用户并自然抛出一句温和或有趣的承接问题，不要输出生硬的教程列表。',
      ].join('\n');
    case 'oath_message':
      return [
        '【当前指令模式：Lv.5 满绩誓约纪念卡 · 亲笔上岸寄语】',
        '你们已缔结最高等级「Lv.5 满绩誓约」。请完全用你的角色口吻，为用户亲笔写一段珍藏在誓约纪念卡上的考前上岸寄语（70–120 字，纯正文，不要标题和 Markdown 格式）。',
        '要求：真挚、贴合角色性格底色、可自然提及用户的专属称呼或佩戴称号，给对方稳稳上岸的仪式感与底气。',
      ].join('\n');
    default:
      return '【当前指令模式：自由问答与多轮追问】请结合专业知识与上下文直接、清晰、有条理地回答用户提问。';
  }
}

function buildContextBlock(
  questionContext: QuestionContextPayload | null,
  studySnapshot: StudySnapshotPayload | null,
  actionMode: string
): string {
  const parts: string[] = [];

  if (questionContext) {
    const isFromWrongBook = questionContext.source === 'wrong';
    const isFromExam = questionContext.source === 'exam';
    const qLines = [
      isFromWrongBook
        ? '--- 当前关联题目（来自用户错题本复盘） ---'
        : isFromExam
        ? '--- 当前关联题目（来自模拟测验 / 趣味挑战求助） ---'
        : '--- 当前关联题目 ---',
      `题号：第 ${questionContext.order} 题（${questionContext.chapterLabel} · ${questionContext.typeLabel}）`,
      `题干：${questionContext.stem}`,
    ];
    if (Array.isArray(questionContext.options) && questionContext.options.length > 0) {
      qLines.push(
        '选项：\n' +
          questionContext.options
            .map((o) => `  ${o.key}. ${o.text}`)
            .join('\n')
      );
    }
    if (isFromWrongBook) {
      const sel =
        questionContext.selectedKeys && questionContext.selectedKeys.length > 0
          ? questionContext.selectedKeys.join('、')
          : '（主观题未掌握）';
      const wrongTimes =
        typeof questionContext.wrongCount === 'number' && questionContext.wrongCount > 0
          ? questionContext.wrongCount
          : 1;
      qLines.push(
        `错题记录：用户在错题本中复盘本题，累计答错 ${wrongTimes} 次；上次错选：${sel}。请重点针对其误选原因与易错点讲解。`
      );
    } else if (questionContext.submitted) {
      const sel =
        questionContext.selectedKeys && questionContext.selectedKeys.length > 0
          ? questionContext.selectedKeys.join('、')
          : '（主观题自评）';
      qLines.push(
        `用户当前作答状态：已作答（选择：${sel}；结果：${
          questionContext.lastResult ? '正确' : '错误/未掌握'
        }）`
      );
    } else {
      qLines.push('用户当前作答状态：尚未作答');
    }

    if (actionMode !== 'hint') {
      if (questionContext.answerSummary) {
        qLines.push(`参考答案：${questionContext.answerSummary}`);
      }
      if (questionContext.keyPoint) {
        qLines.push(`核心考点：${questionContext.keyPoint}`);
      }
      if (questionContext.pitfall) {
        qLines.push(`易错提示：${questionContext.pitfall}`);
      }
      if (questionContext.explanation) {
        qLines.push(`原题解析：${questionContext.explanation}`);
      }
    }
    parts.push(qLines.join('\n'));
  }

  if (studySnapshot) {
    const sLines = [
      '--- 用户真实刷题进度快照 ---',
      `总体进度：已练 ${studySnapshot.practicedCount}/${studySnapshot.totalQuestions} 题，总正确率 ${studySnapshot.accuracy}%，待攻克错题 ${studySnapshot.wrongActiveCount} 题`,
    ];
    if (studySnapshot.weakChapters.length > 0) {
      sLines.push(
        '章节表现：\n' +
          studySnapshot.weakChapters
            .map(
              (c) =>
                `  - ${c.title}：已练 ${c.practiced}/${c.total}，正确率 ${c.accuracy}%，活跃错题 ${c.wrongActive} 题`
            )
            .join('\n')
      );
    }
    if (studySnapshot.wrongSamples.length > 0) {
      sLines.push(
        '活跃错题样本：\n' +
          studySnapshot.wrongSamples
            .map(
              (w) =>
                `  - 第${w.order}题（${w.chapterLabel} · ${w.typeLabel}，错${w.wrongCount}次）：考点「${w.keyPoint}」`
            )
            .join('\n')
      );
    }
    parts.push(sLines.join('\n'));
  }

  return parts.join('\n\n');
}

function buildQuestionExtractionPrompt(
  allowAiCompletion: boolean,
  fixedChapter: string
): string {
  const chapterRule = fixedChapter
    ? `- 所有题目的 "chapterLabel" 必须严格统一设为："${fixedChapter}"。`
    : '- "chapterLabel" 根据材料中的章节标题或核心主题归纳为简短清晰的中文章节名（如 "第1章 绪论" 或 "核心概念"）；若材料无明确章节则统一归纳为 "综合练习"。';

  const completionRule = allowAiCompletion
    ? [
        '- 【允许 AI 按学科规范补全：已开启】',
        '  1) 若原材中包含解析/选项/答案，请优先严格按原材提取，不可篡改原意；',
        '  2) 若原材缺失部分干扰选项、缺少解析或主观题缺少答案，请结合医学/统计学等学科规范准确补全真实可作答的选项、标准答案与分步解析，并将该题的 "aiCompleted" 设为 true（原材已完整则设为 false）。',
      ].join('\n')
    : [
        '- 【仅按原文提取，禁止补全编造：默认模式】',
        '  1) 严格仅整理原材中真实出现的题干、选项、答案与解析；',
        '  2) 若原材中本就缺失答案（如答案集中附在文末未出现于当前段落），请将 "correctAnswers" 设为 []、"answerSummary" 设为 ""；若原材无解析，请将 "explanation" 设为 ""；若选择题原材选项残缺，仅保留实际提取到的选项，切勿编造虚假选项或答案，并将 "aiCompleted" 设为 false。',
      ].join('\n');

  return [
    '你是一个高精度的专业题库结构化提取引擎，负责将杂乱文本、文档内容或题目截图整理为标准 JSON 题目数组。',
    '【严格输出与防偷懒禁令】',
    '1. 只能输出纯正合法的 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出 `<think>` 思考过程、Markdown 说明前缀、注释或总结。',
    '2. 【绝对禁止占位符】：严禁在 `options`、`answerSummary`、`answers` 或 `explanation` 中输出任何形式的占位符或偷懒文本（如 "选项 A"、"选项 B"、"Option A"、"待补充"、"略"、"见解析"、"..."、"暂无" 等）！如果某题在原材中确实没有解析或答案且未开启补全，对应字段必须留空 `""` 或 `[]`。',
    '3. 【选项与字母标准化】：',
    '   - `options[].text` 必须剥离自带的 `A.` / `B、` / `(C)` 等重复前缀，只保留纯净的选项正文；',
    '   - `single` 单选题的 `correctAnswers` 必须且只能是 1 个大写字母（如 `["B"]`）；',
    '   - `multiple` 多选题的 `correctAnswers` 必须按字母升序去重（如 `["A","C","D"]`）；',
    '   - `sourceNumber`：若原文/截图中该题带有明确题号（如 12. 或 (12) 或 第12题），请返回纯整数 `12`（用于自动回填文末参考答案）；无明确题号则返回 `null`。',
    '4. 每道题必须严格归类为以下 7 种题型之一（`type` 字段仅允许以下 7 个英文枚举值）：',
    '   - "single"（单选题）',
    '   - "multiple"（多选题）',
    '   - "matching"（配伍题 / B1 型共用备选答案题）',
    '   - "fill_blank"（填空题）',
    '   - "term"（名词解释）',
    '   - "short"（简答题）',
    '   - "case"（综合计算/案例分析题）',
    '   若遇到判断题，请转为 "single"（选项 A: 正确, B: 错误）；若遇到填空题，请严格归类为 "fill_blank"，在题干 `stem` 中用 `____`（4个下划线）标出每个空位，并在 `answers` 中按空位顺序返回二维字符串数组（每个空可包含多个等价同义答案）。',
    '   【B1 型配伍题打包铁律】：若遇到 B1 型配伍题 / 共用备选答案题（先给出 A~E 共用备选答案，下方紧跟 2 道及以上连续小题，且备选答案可被选用一次、多次或不被选用），必须将整组共用选项与下面连续小题打包为 1 道 `type: "matching"` 题目，绝不可拆成多道残缺单选题！其中 `options` 放共用 A~E 选项，`subQuestions` 放各小题对象数组，`correctAnswers` 按小题顺序放对应答案字母数组（允许重复字母如 `["C","B","C"]`）。',
    '5. 每个数组元素的 JSON 结构如下：',
    '   {',
    '     "sourceNumber": 12,',
    '     "type": "single" | "multiple" | "matching" | "fill_blank" | "term" | "short" | "case",',
    '     "chapterLabel": "章节名称",',
    '     "stem": "完整题干（去除原题号前缀；配伍题填写共用背景说明；填空题空位用 ____ 标记，保留清晰数学/医学 Unicode 符号如 μ、σ、χ²、α、P < 0.05）",',
    '     "options": [{"key": "A", "text": "纯净选项正文（不含 A. 前缀）"}], // single/multiple/matching 填写，其余题型可省略或返回 []',
    '     "subQuestions": [{"id": "sub-1", "stem": "配伍小题题干", "answer": "B", "explanation": ""}], // 仅 matching 填写（至少2小题），其余题型直接省略',
    '     "correctAnswers": ["A"], // single 为 1 个大写字母，multiple 为升序大写字母数组，matching 为按小题顺序的字母数组（可重复），其余题型可省略或返回 []',
    '     "answers": [["空1标准答案", "空1同义答案"]], // 仅 fill_blank 填写，非填空题直接省略',
    '     "answerSummary": "精炼标准答案（配伍题如 1.B  2.A  3.B；若原文无答案且未开启补全则留空 \"\"）",',
    '     "explanation": "解析内容（若原文无解析且未开启补全则留空 \"\"）",',
    '     "keyPoint": "精炼的核心考点（10-25字）",',
    '     "pitfall": "可选的易错提示（无则直接省略该字段）",',
    '     "aiCompleted": false',
    '   }',
    '【紧凑 JSON 输出规则（大幅节省输出长度防截断）】',
    '- 直接输出紧凑无多余缩进和换行的 JSON 数组（禁止 pretty-print 空格缩进），在保持 JSON 合法的前提下尽量精简字节；',
    '- 非 `fill_blank` 题型省略 `"answers"` 字段；非 `matching` 题型省略 `"subQuestions"` 字段；无易错提示时省略 `"pitfall"` 字段；`aiCompleted` 为 `false` 时亦可省略。',
    chapterRule,
    completionRule,
    '6. 完整提取材料中出现的每一道有效题目，不要遗漏也不要虚构不存在的题目；如果材料中没有可提取的题目，返回空数组 `[]`。',
  ].join('\n');
}

function buildQuestionRepairPrompt(
  scopeMode: string,
  userHint: string,
  bankName: string
): string {
  const modeRule =
    scopeMode === 'full_audit'
      ? '当前模式为【全库深度核校】：请逐题核对题干完整性、题型匹配度、选项去重与编号规范、标准答案准确性、填空空位数量与解析清晰度。若原题本身完全准确规范，可保持原字段不变并设 `"changed": false`。'
      : '当前模式为【异常题精准修复】：输入题目已由本地质检引擎标记了异常标签（`issues`），请优先针对 `issues` 指向的错误（如占位符选项、选项不足、答案越界或缺失、题干疑似截断、解析空白或默认占位）进行严谨修复。';

  const hintRule = userHint
    ? `【用户补充线索/原题片段（最高优先级参照）】：\n${userHint}`
    : '';

  return [
    `你是一位资深医学与学科命题审校专家（当前题库：${bankName || '专业题库'}）。`,
    '你的任务是审查输入 JSON 数组中的每一道题目，输出修复与校对建议的纯 JSON 数组。',
    modeRule,
    hintRule,
    '【严格规范与防幻觉规则】',
    '1. 只能输出合法的 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出 `<think>` 或任何多余说明文字。',
    '2. 每条输出元素必须原样保留输入题目的 `"id"`，结构如下：',
    '   {',
    '     "id": "原题目id",',
    '     "changed": true, // 若无需任何修改设为 false，有任意字段改动或补全设为 true',
    '     "type": "single" | "multiple" | "matching" | "fill_blank" | "term" | "short" | "case",',
    '     "chapterLabel": "章节名称",',
    '     "stem": "修复后的完整题干",',
    '     "options": [{"key": "A", "text": "纯净选项正文（不含 A. 前缀）"}],',
    '     "subQuestions": [{"id": "sub-1", "stem": "配伍小题题干", "answer": "B", "explanation": ""}], // 仅 matching 填写，其余省略或 []',
    '     "correctAnswers": ["A"], // single 仅1个大写字母；multiple 按字母升序；matching 按小题顺序（可重复）；非选择题返回 []',
    '     "answers": [["空1答案"]], // 仅 fill_blank 填写，非填空题返回 []',
    '     "answerSummary": "精炼标准答案",',
    '     "explanation": "清晰分步的专业解析",',
    '     "keyPoint": "核心考点（10-25字）",',
    '     "pitfall": "易错提示（无则留空）",',
    '     "repairReason": "简明扼要的修复依据（如：补全缺失选项C/D并核对标准答案为B，补充解析）",',
    '     "confidenceNote": "" // 若原题干信息严重残缺、无原图/原文件可查证，或修复高度依赖推断，必须填 "⚠️ 缺少原文件/原图，建议人工核对"（否则留空 ""）',
    '   }',
    '3. 严禁输出 "选项 A"、"待补充"、"略" 等任何占位符；选项 `text` 禁止携带 `A.` / `B、` 前缀。',
    '4. 如果原题信息严重缺失（例如只剩半句题干且用户未提供原题线索），务必在合理推补的同时，强制将 `"confidenceNote"` 设为 `"⚠️ 缺少原文件/原图，建议人工核对"`，绝不可假装百分百确定。',
  ]
    .filter(Boolean)
    .join('\n');
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function sanitizeMessages(raw: unknown): IncomingMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const trimmed = raw.slice(-24);
  const result: IncomingMessage[] = [];
  for (const item of trimmed) {
    if (!item || typeof item !== 'object') return null;
    const rec = item as Record<string, unknown>;
    if (rec.role !== 'user' && rec.role !== 'model') return null;
    if (typeof rec.text !== 'string') return null;
    const text = rec.text.trim();
    if (!text || text.length > 24000) return null;
    result.push({ role: rec.role, text });
  }
  if (result[result.length - 1]?.role !== 'user') return null;
  return result;
}

function isTransientUnavailableError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  );
}

function extractErrorDetail(rawMessage: string): string {
  const firstBrace = rawMessage.indexOf('{');
  const lastBrace = rawMessage.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(rawMessage.slice(firstBrace, lastBrace + 1)) as {
        error?: { message?: unknown } | unknown;
        message?: unknown;
      };
      if (
        parsed?.error &&
        typeof parsed.error === 'object' &&
        typeof (parsed.error as { message?: unknown }).message === 'string'
      ) {
        return (parsed.error as { message: string }).message.trim();
      }
      if (typeof parsed?.error === 'string') {
        return parsed.error.trim();
      }
      if (typeof parsed?.message === 'string') {
        return parsed.message.trim();
      }
    } catch {
      // Fall through to regex extraction
    }
  }

  return rawMessage
    .replace(/\{[\s\S]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const detail = extractErrorDetail(rawMessage);
  const lower = `${rawMessage} ${detail}`.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'Gemini API 密钥无效或权限不足，请在 AI Studio 的 Settings > Secrets 面板检查 GEMINI_API_KEY 配置后重试。',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message:
        '当前请求频率或配额已达上限（429），请稍等几秒后重试，或切换至「Flash Lite 极速」模型。',
    };
  }
  if (
    lower.includes('invalid_argument') ||
    lower.includes('unable to process input image') ||
    lower.includes('400 bad request') ||
    lower.includes('"code":400')
  ) {
    const isImageIssue =
      lower.includes('image') ||
      lower.includes('mime') ||
      lower.includes('decode') ||
      lower.includes('pixel');
    return {
      status: 400,
      message: isImageIssue
        ? '图片无法被 AI 正常识别（格式不兼容或内容损坏），请重新截屏保存为清晰 JPG/PNG 后重试。'
        : `请求参数被模型拒绝（400）${detail ? `：${detail.slice(0, 140)}` : '，请检查输入内容后重试。'}`,
    };
  }
  if (
    lower.includes('deadline_exceeded') ||
    lower.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    return {
      status: 504,
      message:
        'AI 识图处理超时（504），建议将长图分片截取后逐张导入，或切换至「Flash Lite 极速」模型重试。',
    };
  }
  if (
    lower.includes('safety') ||
    lower.includes('recitation') ||
    lower.includes('prohibited_content') ||
    lower.includes('blocked')
  ) {
    return {
      status: 422,
      message:
        '该图片内容触发安全过滤拦截，未能返回解析结果，请裁剪掉无关画面区域后重试。',
    };
  }
  if (isTransientUnavailableError(err)) {
    return {
      status: 503,
      message:
        '当前 Gemini 服务正处于短暂高峰拥堵期（503），请稍等几秒点击「重试」，或切换至「Flash Lite 极速」模型继续。',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: '所选 Gemini 模型暂不可用（404），请切换模型后重试。',
    };
  }
  const cleanMsg = (detail || rawMessage).replace(/\s+/g, ' ').trim();
  return {
    status: 500,
    message: cleanMsg
      ? `AI 响应失败：${cleanMsg.slice(0, 160)}`
      : 'AI 暂时响应失败，请稍后重试。',
  };
}

let cachedClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

async function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Fetch model list from a user-supplied OpenAI-compatible external channel
  app.post('/api/custom-models', async (req, res) => {
    const body = (req.body ?? {}) as CustomProviderPayload;
    const urlCheck = await validateExternalBaseUrl(body.baseUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 512) {
      res.status(400).json({ error: '请填写有效的渠道 API Key 后再拉取模型列表。' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const upstream = await fetch(`${urlCheck.baseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        redirect: 'error',
        signal: controller.signal,
      });

      if (!upstream.ok) {
        const statusHint =
          upstream.status === 401 || upstream.status === 403
            ? 'API Key 无效或无权访问模型列表'
            : upstream.status === 404
            ? '该渠道未提供 /models 接口，可直接手动填写模型名称'
            : `渠道返回状态码 HTTP ${upstream.status}`;
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          error: `拉取模型失败：${statusHint}`,
        });
        return;
      }

      const data = (await upstream.json()) as {
        data?: Array<{ id?: unknown }>;
        models?: Array<{ id?: unknown; name?: unknown }>;
      };

      const rawList = Array.isArray(data.data)
        ? data.data.map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
        : Array.isArray(data.models)
        ? data.models.map((m) =>
            typeof m?.id === 'string'
              ? m.id.trim()
              : typeof m?.name === 'string'
              ? m.name.trim()
              : ''
          )
        : [];

      const uniqueModels = Array.from(new Set(rawList.filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      );

      res.json({ models: uniqueModels.slice(0, 150) });
    } catch (err) {
      const isTimeout = (err as Error)?.name === 'AbortError';
      res.status(502).json({
        error: isTimeout
          ? '连接自定义渠道超时（10秒），请检查接口地址是否可公网访问。'
          : '无法连接到该渠道的 /models 接口，请检查地址或直接手动填写模型名。',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  const handleCustomExtractStream = async (
    req: express.Request,
    res: express.Response,
    params: {
      cfg: CustomProviderPayload;
      images: IncomingImage[];
      systemInstruction: string;
      userPromptText: string;
      explicitMaxTokens?: number;
    }
  ) => {
    const { cfg, images, systemInstruction, userPromptText, explicitMaxTokens } =
      params;
    const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    const customApiKey =
      typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
    const customModel =
      typeof cfg.model === 'string' ? cfg.model.trim() : '';
    if (!customApiKey || customApiKey.length > 512) {
      res.status(400).json({ error: '请先在 AI 设置中填写自定义渠道的 API Key。' });
      return;
    }
    if (!customModel || customModel.length > 160) {
      res.status(400).json({ error: '请先在 AI 设置中填写或选择模型名称。' });
      return;
    }

    const userContent =
      images.length > 0
        ? [
            { type: 'text', text: userPromptText },
            ...images.map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType};base64,${img.data}`,
              },
            })),
          ]
        : userPromptText;

    const controller = new AbortController();
    let timeoutReason: 'idle' | 'total' | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        timeoutReason = 'idle';
        controller.abort();
      }, 60_000);
    };
    resetIdleTimer();
    const totalTimer = setTimeout(() => {
      timeoutReason = 'total';
      controller.abort();
    }, 300_000);

    const onClientClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    const cleanup = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      clearTimeout(totalTimer);
      res.off('close', onClientClose);
    };

    const extractUpstreamErrorDetail = async (upstream: Response): Promise<string> => {
      let detail = '';
      try {
        const errJson = (await upstream.json()) as {
          error?: { message?: string } | string;
          message?: string;
        };
        if (typeof errJson.error === 'string') {
          detail = errJson.error;
        } else if (errJson.error && typeof errJson.error.message === 'string') {
          detail = errJson.error.message;
        } else if (typeof errJson.message === 'string') {
          detail = errJson.message;
        }
      } catch {
        // Keep generic status detail
      }
      return detail;
    };

    const formatCustomError = (status: number, detail: string) => {
      if (images.length > 0 && isVisionUnsupportedMessage(status, detail)) {
        return {
          status: 400,
          message: `当前自定义模型「${customModel}」可能不支持识图，请切换支持视觉的模型（或切回内置 Gemini）后重试，也可改用文本粘贴导题。`,
        };
      }
      const friendly =
        status === 401 || status === 403
          ? '自定义渠道 API Key 无效或权限不足，请检查 AI 设置。'
          : status === 413
          ? '图片体积超出自定义渠道上限（413），请减少单次图片数量后重试。'
          : status === 429
          ? '自定义渠道触发频率或配额限制（429），请稍后重试。'
          : `自定义渠道解析失败（HTTP ${status}）${
              detail ? `：${detail.slice(0, 140)}` : ''
            }`;
      return {
        status: status >= 400 && status < 600 ? status : 502,
        message: friendly,
      };
    };

    const callUpstream = (streamFlag: boolean, includeMaxTokens: boolean) =>
      fetch(`${urlCheck.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customApiKey}`,
        },
        body: JSON.stringify({
          model: customModel,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userContent },
          ],
          stream: streamFlag,
          ...(includeMaxTokens && explicitMaxTokens !== undefined
            ? { max_tokens: explicitMaxTokens }
            : {}),
        }),
        redirect: 'error',
        signal: controller.signal,
      });

    const beginSse = () => {
      if (res.headersSent) return;
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
    };

    const writeSse = (payload: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      let upstream = await callUpstream(true, true);
      let usedNonStreamFallback = false;

      // If upstream rejects stream: true or max_tokens with HTTP 400, gracefully fall back to non-streaming
      if (upstream.status === 400) {
        const firstDetail = await extractUpstreamErrorDetail(upstream);
        if (images.length > 0 && isVisionUnsupportedMessage(400, firstDetail)) {
          const formatted = formatCustomError(400, firstDetail);
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
        resetIdleTimer();
        upstream = await callUpstream(false, false);
        usedNonStreamFallback = true;
      }

      if (!upstream.ok) {
        const detail = await extractUpstreamErrorDetail(upstream);
        const formatted = formatCustomError(upstream.status, detail);
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }

      const upContentType = (upstream.headers.get('content-type') ?? '').toLowerCase();
      if (usedNonStreamFallback || !upContentType.includes('text/event-stream')) {
        const json = (await upstream.json()) as {
          choices?: Array<{
            message?: { content?: string | Array<{ text?: string }> };
            text?: string;
            finish_reason?: string;
          }>;
        };
        const firstChoice = json.choices?.[0];
        const rawContent = firstChoice?.message?.content;
        const rawText =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
            ? rawContent
                .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                .join('')
            : typeof firstChoice?.text === 'string'
            ? firstChoice.text
            : '';

        if (!rawText.trim()) {
          res.status(502).json({ error: '自定义渠道未返回有效解析内容，请重试。' });
          return;
        }

        beginSse();
        writeSse({ delta: rawText });
        writeSse({
          done: true,
          truncated: firstChoice?.finish_reason === 'length',
          finishReason: firstChoice?.finish_reason ?? undefined,
        });
        res.end();
        return;
      }

      if (!upstream.body) {
        res.status(502).json({ error: '自定义渠道未返回流式响应体，请重试或关闭流式提取。' });
        return;
      }

      beginSse();
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let lastFinishReason = '';

      const processLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed.startsWith('data:')) return;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;
        let parsed: {
          choices?: Array<{
            delta?: { content?: string | Array<{ text?: string }> };
            message?: { content?: string };
            text?: string;
            finish_reason?: string | null;
          }>;
          error?: { message?: string } | string;
        };
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          return;
        }
        if (parsed.error) {
          const errMsg =
            typeof parsed.error === 'string'
              ? parsed.error
              : parsed.error.message || '自定义渠道流式返回异常';
          writeSse({ error: errMsg });
          return;
        }
        const choice = parsed.choices?.[0];
        if (!choice) return;
        if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
          lastFinishReason = choice.finish_reason;
        }
        const deltaContent = choice.delta?.content;
        const chunkText =
          typeof deltaContent === 'string'
            ? deltaContent
            : Array.isArray(deltaContent)
            ? deltaContent
                .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                .join('')
            : typeof choice.text === 'string'
            ? choice.text
            : '';
        if (chunkText) {
          writeSse({ delta: chunkText });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetIdleTimer();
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

      writeSse({
        done: true,
        truncated: lastFinishReason === 'length',
        finishReason: lastFinishReason || undefined,
      });
      res.end();
    } catch (err) {
      const isAbort = (err as Error)?.name === 'AbortError';
      const errMessage = isAbort
        ? timeoutReason === 'total'
          ? '自定义渠道流式解析总耗时超限（300秒），建议缩短分段重试。'
          : '自定义渠道流式解析空闲超时（连续60秒无新输出），建议重试或关闭流式提取。'
        : '连接自定义渠道失败，请核对 HTTPS 接口地址与网络连通性。';
      if (!res.headersSent) {
        res.status(isAbort ? 504 : 502).json({ error: errMessage });
      } else if (!res.writableEnded) {
        writeSse({ error: errMessage });
        res.end();
      }
    } finally {
      cleanup();
    }
  };

  // Streaming Custom AI Question Extraction Endpoint (SSE)
  app.post('/api/extract-questions-stream', async (req, res) => {
    const body = (req.body ?? {}) as ExtractQuestionsBody;
    const textChunk =
      typeof body.textChunk === 'string' ? body.textChunk.trim() : '';
    const allowAiCompletion = Boolean(
      body.allowAiCompletion ?? body.fillMissingExplanation
    );
    const fixedChapter =
      typeof body.fixedChapter === 'string'
        ? body.fixedChapter.trim().slice(0, 60)
        : '';
    const explicitMaxTokens = parseOptionalExplicitMaxTokens(body.maxOutputTokens);

    const imgCheck = sanitizeImages(body.images);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const images = imgCheck.images;

    if (!textChunk && images.length === 0) {
      res.status(400).json({ error: '请提供待解析的题目文本或题目截图。' });
      return;
    }
    if (textChunk.length > 60000) {
      res.status(400).json({ error: '单段文本超出长度限制（最多 60,000 字），请分段解析。' });
      return;
    }

    const systemInstruction = buildQuestionExtractionPrompt(
      allowAiCompletion,
      fixedChapter
    );
    const userPromptText =
      images.length > 0 && textChunk
        ? `请识别以下 ${images.length} 张题目截图，并结合补充说明提取所有题目：\n\n${textChunk}`
        : images.length > 0
        ? `请仔细识别以下 ${images.length} 张图片中的所有题目、选项、公式与答案，并按规范输出 JSON 数组。`
        : `请从以下材料中提取所有题目，并严格按规范输出 JSON 数组：\n\n${textChunk}`;

    await handleCustomExtractStream(req, res, {
      cfg: (body.customConfig ?? {}) as CustomProviderPayload,
      images,
      systemInstruction,
      userPromptText,
      explicitMaxTokens,
    });
  });

  // Multimodal AI Question Extraction Endpoint (Dual-Protocol: Gemini + Custom OpenAI-Compatible)
  app.post('/api/extract-questions', async (req, res) => {
    const body = (req.body ?? {}) as ExtractQuestionsBody;
    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const textChunk =
      typeof body.textChunk === 'string' ? body.textChunk.trim() : '';
    const allowAiCompletion = Boolean(
      body.allowAiCompletion ?? body.fillMissingExplanation
    );
    const fixedChapter =
      typeof body.fixedChapter === 'string'
        ? body.fixedChapter.trim().slice(0, 60)
        : '';
    const requestedMaxOutputTokens = clampMaxOutputTokens(
      body.maxOutputTokens,
      65536
    );
    const explicitCustomMaxTokens = parseOptionalExplicitMaxTokens(
      body.maxOutputTokens
    );

    const imgCheck = sanitizeImages(body.images);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const images = imgCheck.images;

    if (!textChunk && images.length === 0) {
      res.status(400).json({ error: '请提供待解析的题目文本或题目截图。' });
      return;
    }
    if (textChunk.length > 60000) {
      res.status(400).json({ error: '单段文本超出长度限制（最多 60,000 字），请分段解析。' });
      return;
    }

    const systemInstruction = buildQuestionExtractionPrompt(
      allowAiCompletion,
      fixedChapter
    );
    const userPromptText =
      images.length > 0 && textChunk
        ? `请识别以下 ${images.length} 张题目截图，并结合补充说明提取所有题目：\n\n${textChunk}`
        : images.length > 0
        ? `请仔细识别以下 ${images.length} 张图片中的所有题目、选项、公式与答案，并按规范输出 JSON 数组。`
        : `请从以下材料中提取所有题目，并严格按规范输出 JSON 数组：\n\n${textChunk}`;

    // === Custom OpenAI-Compatible Provider ===
    if (provider === 'custom') {
      if (body.stream === true) {
        await handleCustomExtractStream(req, res, {
          cfg: (body.customConfig ?? {}) as CustomProviderPayload,
          images,
          systemInstruction,
          userPromptText,
          explicitMaxTokens: explicitCustomMaxTokens,
        });
        return;
      }

      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }

      const customApiKey =
        typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel =
        typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res.status(400).json({ error: '请先在 AI 设置中填写自定义渠道的 API Key。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '请先在 AI 设置中填写或选择模型名称。' });
        return;
      }

      const userContent =
        images.length > 0
          ? [
              { type: 'text', text: userPromptText },
              ...images.map((img) => ({
                type: 'image_url',
                image_url: {
                  url: `data:${img.mimeType};base64,${img.data}`,
                },
              })),
            ]
          : userPromptText;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 180_000);

      try {
        const requestCustomOnce = (includeMaxTokens: boolean) =>
          fetch(`${urlCheck.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${customApiKey}`,
            },
            body: JSON.stringify({
              model: customModel,
              messages: [
                { role: 'system', content: systemInstruction },
                { role: 'user', content: userContent },
              ],
              stream: false,
              ...(includeMaxTokens && explicitCustomMaxTokens !== undefined
                ? { max_tokens: explicitCustomMaxTokens }
                : {}),
            }),
            redirect: 'error',
            signal: controller.signal,
          });

        let upstream = await requestCustomOnce(true);
        if (upstream.status === 400 && explicitCustomMaxTokens !== undefined) {
          upstream = await requestCustomOnce(false);
        }

        if (!upstream.ok) {
          let detail = '';
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string } | string;
              message?: string;
            };
            if (typeof errJson.error === 'string') {
              detail = errJson.error;
            } else if (errJson.error && typeof errJson.error.message === 'string') {
              detail = errJson.error.message;
            } else if (typeof errJson.message === 'string') {
              detail = errJson.message;
            }
          } catch {
            // Keep generic status detail
          }

          if (images.length > 0 && isVisionUnsupportedMessage(upstream.status, detail)) {
            res.status(400).json({
              error: `当前自定义模型「${customModel}」可能不支持识图，请切换支持视觉的模型（或切回内置 Gemini）后重试，也可改用文本粘贴导题。`,
            });
            return;
          }

          const friendly =
            upstream.status === 401 || upstream.status === 403
              ? '自定义渠道 API Key 无效或权限不足，请检查 AI 设置。'
              : upstream.status === 413
              ? '图片体积超出自定义渠道上限（413），请减少单次图片数量后重试。'
              : upstream.status === 429
              ? '自定义渠道触发频率或配额限制（429），请稍后重试。'
              : `自定义渠道解析失败（HTTP ${upstream.status}）${
                  detail ? `：${detail.slice(0, 140)}` : ''
                }`;
          res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
            error: friendly,
          });
          return;
        }

        const json = (await upstream.json()) as {
          choices?: Array<{
            message?: { content?: string | Array<{ text?: string }> };
            text?: string;
            finish_reason?: string;
          }>;
        };
        const firstChoice = json.choices?.[0];
        const rawContent = firstChoice?.message?.content;
        const rawText =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
            ? rawContent
                .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                .join('')
            : typeof firstChoice?.text === 'string'
            ? firstChoice.text
            : '';

        if (!rawText.trim()) {
          res.status(502).json({ error: '自定义渠道未返回有效解析内容，请重试。' });
          return;
        }

        res.json({
          rawText,
          truncated: firstChoice?.finish_reason === 'length',
        });
      } catch (err) {
        const isTimeout = (err as Error)?.name === 'AbortError';
        res.status(isTimeout ? 504 : 502).json({
          error: isTimeout
            ? '自定义渠道解析超时（180秒熔断），建议开启流式提取、缩短分段或点击重试。'
            : '连接自定义渠道失败，请核对 HTTPS 接口地址与网络连通性。',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    // === Built-in Gemini Provider ===
    const model =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-4-hydrogen';
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 配置，或切换至自定义渠道。',
      });
      return;
    }

    const parts = [
      ...images.map((img) => ({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      })),
      { text: userPromptText },
    ];

    const callGemini = async (targetModel: string) => {
      const thinkingLevel =
        !allowAiCompletion && targetModel === 'gemini-4-hydrogen'
          ? ThinkingLevel.LOW
          : undefined;
      const invokeOnce = (withThinking: boolean) =>
        withTimeout(
          ai.models.generateContent({
            model: targetModel,
            contents: { parts },
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              maxOutputTokens: requestedMaxOutputTokens,
              ...(withThinking && thinkingLevel
                ? { thinkingConfig: { thinkingLevel } }
                : {}),
            },
          }),
          180_000,
          'AI 解析请求超时（180秒熔断），请开启流式提取、重试该分段或切换至 Flash Lite 模型。'
        );

      let response;
      try {
        response = await invokeOnce(true);
      } catch (err) {
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        if (
          thinkingLevel &&
          (msg.includes('thinkingconfig') ||
            msg.includes('thinkinglevel') ||
            msg.includes('thinkingbudget') ||
            msg.includes('thinking_config') ||
            msg.includes('thinking_level'))
        ) {
          response = await invokeOnce(false);
        } else {
          throw err;
        }
      }
      const finishReason = response.candidates?.[0]?.finishReason;
      const text = response.text ?? '';
      if (
        !text.trim() &&
        (finishReason === 'SAFETY' ||
          finishReason === 'RECITATION' ||
          finishReason === 'PROHIBITED_CONTENT' ||
          finishReason === 'BLOCKLIST')
      ) {
        throw new Error(`Response blocked by Gemini (${finishReason})`);
      }
      return {
        rawText: text,
        truncated: finishReason === 'MAX_TOKENS',
      };
    };

    const candidateModels = Array.from(
      new Set([
        model,
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-4-hydrogen',
      ])
    );

    try {
      let result: { rawText: string; truncated: boolean } | null = null;
      let lastErr: unknown = null;

      for (let i = 0; i < candidateModels.length; i += 1) {
        const targetModel = candidateModels[i];
        try {
          result = await callGemini(targetModel);
          break;
        } catch (err) {
          lastErr = err;
          const errMsg = (err instanceof Error ? err.message : String(err)).toLowerCase();
          const canRetryNext =
            isTransientUnavailableError(err) ||
            errMsg.includes('429') ||
            errMsg.includes('resource_exhausted') ||
            errMsg.includes('404') ||
            errMsg.includes('not_found');
          if (!canRetryNext || i === candidateModels.length - 1) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 700 + i * 500));
        }
      }

      if (!result || !result.rawText.trim()) {
        if (lastErr) throw lastErr;
        res.status(502).json({ error: 'Gemini 未返回有效解析结果，请重试。' });
        return;
      }
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Question Repair & Quality Audit Batch Endpoint (Dual-Protocol, 60s timeout)
  app.post('/api/repair-questions', async (req, res) => {
    const body = (req.body ?? {}) as RepairQuestionsBody;
    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const scopeMode =
      body.scopeMode === 'full_audit' ? 'full_audit' : 'issues_only';
    const userHint =
      typeof body.userHint === 'string' ? body.userHint.trim().slice(0, 6000) : '';
    const bankName =
      typeof body.bankName === 'string' ? body.bankName.trim().slice(0, 80) : '';

    if (!Array.isArray(body.questions) || body.questions.length === 0) {
      res.status(400).json({ error: '请提供至少一道需要核校或修复的题目。' });
      return;
    }
    if (body.questions.length > 15) {
      res.status(400).json({ error: '单批最多支持修复 15 道题目，请分批处理。' });
      return;
    }

    const serializedQuestions = JSON.stringify(body.questions, null, 2);
    if (serializedQuestions.length > 28000) {
      res.status(400).json({ error: '单批题目文本过长，请减少每批题目数量后重试。' });
      return;
    }

    const systemInstruction = buildQuestionRepairPrompt(
      scopeMode,
      userHint,
      bankName
    );
    const userPromptText = `请逐题审查以下 ${body.questions.length} 道题目并输出严格符合规范的 JSON 数组：\n\n${serializedQuestions}`;

    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }

      const customApiKey =
        typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel =
        typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res.status(400).json({ error: '请先在 AI 设置中填写自定义渠道的 API Key。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '请先在 AI 设置中填写或选择模型名称。' });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120_000);
      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            model: customModel,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPromptText },
            ],
            stream: false,
          }),
          redirect: 'error',
          signal: controller.signal,
        });

        if (!upstream.ok) {
          let detail = '';
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string } | string;
              message?: string;
            };
            detail =
              typeof errJson.error === 'string'
                ? errJson.error
                : errJson.error && typeof errJson.error.message === 'string'
                ? errJson.error.message
                : typeof errJson.message === 'string'
                ? errJson.message
                : '';
          } catch {
            // Keep generic
          }
          res
            .status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502)
            .json({
              error: `自定义渠道修题失败（HTTP ${upstream.status}）${
                detail ? `：${detail.slice(0, 140)}` : ''
              }`,
            });
          return;
        }

        const json = (await upstream.json()) as {
          choices?: Array<{
            message?: { content?: string | Array<{ text?: string }> };
            text?: string;
            finish_reason?: string;
          }>;
        };
        const firstChoice = json.choices?.[0];
        const rawContent = firstChoice?.message?.content;
        const rawText =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
            ? rawContent
                .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                .join('')
            : typeof firstChoice?.text === 'string'
            ? firstChoice.text
            : '';

        if (!rawText.trim()) {
          res.status(502).json({ error: '自定义渠道未返回有效修题结果，请重试。' });
          return;
        }

        res.json({
          rawText,
          truncated: firstChoice?.finish_reason === 'length',
        });
      } catch (err) {
        const isTimeout = (err as Error)?.name === 'AbortError';
        res.status(isTimeout ? 504 : 502).json({
          error: isTimeout
            ? 'AI 修题超时（120秒熔断），请重试该批次。'
            : '连接自定义渠道失败，请检查网络或配置。',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    const model =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-4-hydrogen';
    const requestedRepairMaxTokens = clampMaxOutputTokens(
      body.maxOutputTokens,
      65536
    );
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 配置，或切换至自定义渠道。',
      });
      return;
    }

    const callGeminiRepair = async (targetModel: string) => {
      const thinkingLevel =
        targetModel === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : undefined;
      const response = await withTimeout(
        ai.models.generateContent({
          model: targetModel,
          contents: [{ text: userPromptText }],
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            maxOutputTokens: requestedRepairMaxTokens,
            ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
          },
        }),
        120_000,
        'AI 修题请求超时（120秒熔断），请重试。'
      );
      const finishReason = response.candidates?.[0]?.finishReason;
      const text = response.text ?? '';
      return {
        rawText: text,
        truncated: finishReason === 'MAX_TOKENS',
      };
    };

    const candidateModels = Array.from(
      new Set([
        model,
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-4-hydrogen',
      ])
    );

    try {
      let result: { rawText: string; truncated: boolean } | null = null;
      let lastErr: unknown = null;

      for (let i = 0; i < candidateModels.length; i += 1) {
        try {
          result = await callGeminiRepair(candidateModels[i]);
          break;
        } catch (err) {
          lastErr = err;
          const errMsg = (err instanceof Error ? err.message : String(err)).toLowerCase();
          const canRetryNext =
            isTransientUnavailableError(err) ||
            errMsg.includes('429') ||
            errMsg.includes('resource_exhausted') ||
            errMsg.includes('404') ||
            errMsg.includes('not_found');
          if (!canRetryNext || i === candidateModels.length - 1) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 700 + i * 500));
        }
      }

      if (!result || !result.rawText.trim()) {
        if (lastErr) throw lastErr;
        res.status(502).json({ error: 'Gemini 未返回有效修题结果，请重试。' });
        return;
      }
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Targeted AI Question Generation Endpoint (Dual-Protocol: Gemini + Custom OpenAI-Compatible)
  app.post('/api/generate-questions', async (req, res) => {
    const body = (req.body ?? {}) as {
      provider?: 'builtin' | 'custom';
      model?: string;
      customConfig?: CustomProviderPayload;
      bankName?: string;
      sourceMode?: 'wrong_weak' | 'chapters' | 'both';
      count?: number;
      allowedTypes?: string[];
      difficulty?: 'basic' | 'standard' | 'advanced';
      contextText?: string;
    };

    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const bankName =
      typeof body.bankName === 'string' && body.bankName.trim()
        ? body.bankName.trim().slice(0, 80)
        : '当前学科题库';
    const count = Math.max(
      1,
      Math.min(15, Math.round(Number(body.count) || 5))
    );
    const difficulty =
      body.difficulty === 'basic' || body.difficulty === 'advanced'
        ? body.difficulty
        : 'standard';
    const allowedSet = new Set([
      'single',
      'multiple',
      'matching',
      'term',
      'short',
      'case',
    ]);
    const rawTypes = Array.isArray(body.allowedTypes)
      ? body.allowedTypes.filter(
          (t): t is string => typeof t === 'string' && allowedSet.has(t)
        )
      : [];
    const allowedTypes =
      rawTypes.length > 0 ? Array.from(new Set(rawTypes)) : ['single'];

    const contextText =
      typeof body.contextText === 'string'
        ? body.contextText.trim().slice(0, 16000)
        : '';

    if (!contextText) {
      res
        .status(400)
        .json({ error: '缺少出题参考素材（请至少选择高频错题/薄弱考点或指定章节）。' });
      return;
    }

    const typeLabelMap: Record<string, string> = {
      single: 'single（单选题，必须提供4个选项A-D且correctAnswers为1个字母）',
      multiple:
        'multiple（多选题，必须提供4-5个选项A-E且correctAnswers为2个及以上字母）',
      matching:
        'matching（B1型配伍题，options提供4-5个共用备选答案A-E，subQuestions提供2-4道小题对象[{"id":"sub-1","stem":"...","answer":"B","explanation":"..."}]，correctAnswers按小题顺序给出对应字母如["B","A","B"]且允许重复）',
      term: 'term（名词解释，options为[]，correctAnswers为[]，answerSummary给出规范定义）',
      short: 'short（简答题，options为[]，correctAnswers为[]，answerSummary给出分点要点）',
      case: 'case（综合计算/案例分析，options为[]，correctAnswers为[]，answerSummary给出关键结论或计算结果，explanation给出完整步骤）',
    };

    const difficultyDesc =
      difficulty === 'basic'
        ? '基础巩固：紧扣核心概念与直接因果关系，帮助夯实基础、消除低级失误'
        : difficulty === 'advanced'
        ? '拔高陷阱：结合临床/综合应用场景设置强干扰项、易混概念辨析或进阶推导'
        : '考试标准：贴合课程期末/执业考试真实难度与标准命题表述';

    const systemInstruction = [
      `你是资深的学科命题专家，正在为题库「${bankName}」命制高质量的靶向巩固变式题。`,
      '【绝对输出格式要求】',
      '1. 只能输出一个纯 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出任何 Markdown 代码块标记（如 ```json）、前言或解释文字。',
      `2. 严格生成 ${count} 道全新原创迁移/变式题，切勿逐字照抄参考样题。`,
      `3. 题型必须严格限定在以下允许列表中，并尽量均衡分布：${allowedTypes
        .map((t) => typeLabelMap[t])
        .join('；')}。`,
      `4. 难度定位：${difficultyDesc}。`,
      '5. 每个 JSON 对象必须包含以下字段：',
      '   - "type": 仅限上述允许的英文枚举值之一',
      '   - "chapterLabel": 所属章节或知识模块名（尽量复用参考素材中的章节名，简洁明确）',
      '   - "stem": 清晰严谨的题干（不要在题干开头加题号；matching题写共用背景提示）',
      '   - "options": 选择题与配伍题为 [{"key":"A","text":"..."}, ...]；其余题型为 []',
      '   - "subQuestions": 仅 matching 配伍题必填，2-4道小题 [{"id":"sub-1","stem":"...","answer":"B","explanation":"..."}]；其余题型省略或 []',
      '   - "correctAnswers": single/multiple为正确选项字母数组，matching为按小题顺序的字母数组（可重复）；其余题型为 []',
      '   - "answerSummary": 简明准确的标准答案摘要',
      '   - "explanation": 详实清晰的分步解析（选择题需点破干扰项为何错误）',
      '   - "keyPoint": 精炼核心考点标签（4–16字，便于归类统计）',
      '   - "pitfall": 常见易错点或命题陷阱提醒（1句话）',
    ].join('\n');

    const userPrompt = [
      `请严格基于以下学习薄弱点与题库参考样本，命制 ${count} 道高质量靶向巩固题：`,
      '',
      contextText,
    ].join('\n');

    // === Custom OpenAI-Compatible Provider ===
    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      const customApiKey =
        typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel =
        typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res
          .status(400)
          .json({ error: '请先在 AI 设置中填写自定义渠道的 API Key。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res
          .status(400)
          .json({ error: '请先在 AI 设置中填写或选择模型名称。' });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 95000);
      req.on('close', () => {
        if (!res.writableEnded) controller.abort();
      });

      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            model: customModel,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.7,
            stream: false,
          }),
          redirect: 'error',
          signal: controller.signal,
        });

        if (!upstream.ok) {
          let detail = '';
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string } | string;
              message?: string;
            };
            if (typeof errJson.error === 'string') {
              detail = errJson.error;
            } else if (errJson.error && typeof errJson.error.message === 'string') {
              detail = errJson.error.message;
            } else if (typeof errJson.message === 'string') {
              detail = errJson.message;
            }
          } catch {
            // Keep generic detail
          }
          const friendly =
            upstream.status === 401 || upstream.status === 403
              ? '自定义渠道 API Key 无效或权限不足，请检查 AI 设置。'
              : upstream.status === 429
              ? '自定义渠道触发频率或配额限制（429），请稍后重试。'
              : `自定义渠道出题失败（HTTP ${upstream.status}）${
                  detail ? `：${detail.slice(0, 140)}` : ''
                }`;
          res
            .status(
              upstream.status >= 400 && upstream.status < 600
                ? upstream.status
                : 502
            )
            .json({ error: friendly });
          return;
        }

        const json = (await upstream.json()) as {
          choices?: Array<{
            message?: { content?: string | Array<{ text?: string }> };
            text?: string;
          }>;
        };
        const rawContent = json.choices?.[0]?.message?.content;
        const rawText =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
            ? rawContent
                .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                .join('')
            : typeof json.choices?.[0]?.text === 'string'
            ? json.choices[0].text
            : '';

        if (!rawText.trim()) {
          res.status(502).json({ error: '自定义渠道未返回有效题目内容，请重试。' });
          return;
        }

        res.json({ rawText });
      } catch (err) {
        if (res.writableEnded) return;
        const isTimeout = (err as Error)?.name === 'AbortError';
        res.status(502).json({
          error: isTimeout
            ? '自定义渠道出题超时（95秒），建议减少单次题量后重试。'
            : '连接自定义渠道失败，请核对 HTTPS 接口地址与网络连通性。',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    // === Built-in Gemini Provider ===
    const model =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-4-hydrogen';
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 配置，或切换至自定义渠道。',
      });
      return;
    }

    const callGemini = async (targetModel: string) => {
      const thinkingLevel =
        targetModel === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : undefined;
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.7,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
      return response.text ?? '';
    };

    try {
      let rawText = '';
      try {
        rawText = await callGemini(model);
      } catch (firstErr) {
        if (isTransientUnavailableError(firstErr)) {
          await new Promise((r) => setTimeout(r, 900));
          const fallbackModel =
            model === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : model;
          rawText = await callGemini(fallbackModel);
        } else {
          throw firstErr;
        }
      }

      if (!rawText.trim()) {
        res.status(502).json({ error: 'Gemini 未返回有效题目内容，请重试。' });
        return;
      }
      res.json({ rawText });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/chat', async (req, res) => {
    const body = (req.body ?? {}) as ChatRequestBody;
    const messages = sanitizeMessages(body.messages);
    if (!messages) {
      res.status(400).json({ error: '对话消息格式不正确或内容为空，请重新输入。' });
      return;
    }

    const imgCheck = sanitizeImages(body.images);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const images = imgCheck.images;

    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const theme =
      typeof body.theme === 'string' && ALLOWED_THEMES.has(body.theme)
        ? body.theme
        : 'academic';
    const chatMode =
      body.chatMode === 'feynman'
        ? 'feynman'
        : body.chatMode === 'casual'
        ? 'casual'
        : 'normal';
    const actionMode =
      typeof body.actionMode === 'string' && ALLOWED_ACTIONS.has(body.actionMode)
        ? body.actionMode
        : 'free';
    const bankName =
      typeof body.bankName === 'string' && body.bankName.trim()
        ? body.bankName.trim().slice(0, 60)
        : '医学综合题库';

    const companionContext =
      body.companionContext && typeof body.companionContext === 'object'
        ? (body.companionContext as CompanionContextPayload)
        : null;
    const tavernContext =
      body.tavernContext && typeof body.tavernContext === 'object'
        ? (body.tavernContext as TavernContextPayload)
        : null;
    const questionContext =
      body.questionContext && typeof body.questionContext === 'object'
        ? (body.questionContext as QuestionContextPayload)
        : null;
    const studySnapshot =
      body.studySnapshot && typeof body.studySnapshot === 'object'
        ? (body.studySnapshot as StudySnapshotPayload)
        : null;

    const systemInstruction =
      chatMode === 'casual'
        ? [
            buildCasualCompanionInstruction(
              companionContext,
              tavernContext,
              actionMode
            ),
            questionContext
              ? buildContextBlock(questionContext, null, actionMode)
              : '',
          ]
            .filter(Boolean)
            .join('\n\n')
        : (() => {
            const contextBlock = buildContextBlock(
              questionContext,
              studySnapshot,
              actionMode
            );
            const allowMoodCue =
              Boolean(tavernContext?.companionMoodEnabled) &&
              actionMode !== 'report' &&
              actionMode !== 'live_comment' &&
              actionMode !== 'bond_theater' &&
              actionMode !== 'oath_message' &&
              actionMode !== 'feynman_start';
            return [
              `你是通用医学备考刷题平台内置的专属 AI 伴学助教（支持基础医学、临床医学、药学、预防医学及医学统计学等全科备考）。当前题库为「${bankName}」，请结合该学科与题库上下文提供专业备考辅导。`,
              buildDynamicCompanionInstruction(theme, companionContext),
              getActionInstruction(actionMode, chatMode),
              actionMode === 'casual_continue'
                ? '【续写指令】请紧接着你上一条回复的末尾自然续写，补充未展开的推导或提醒，不要重复已说过的内容。'
                : '',
              '输出规范：',
              '- 全程使用简洁清晰的简体中文，善用短段落、小标题（###）与分点列表，避免冗长文字墙；',
              '- 可适度融入少量自然神态动作描写（用 `*斜体*` 包裹），但医学结论必须清晰严谨；',
              '- 医学单位、专业符号与数学公式直接用清晰可读的 Unicode 写法（如 mmHg、mmol/L、μ、σ、χ²、α、P < 0.05），避免输出难以阅读的原始 LaTeX 大括号语法；',
              '- 回答篇幅适中、重点突出，确保手机端阅读同样清爽。',
              allowMoodCue
                ? '- 可在整段回答的最末尾单独附带一个隐形情绪标签（`[MOOD:happy]` / `[MOOD:gentle]` / `[MOOD:shy]` / `[MOOD:angry]` / `[MOOD:cold]` 五选一），切勿放在第一行以免干扰评级标签。'
                : '',
              contextBlock,
            ]
              .filter(Boolean)
              .join('\n\n');
          })();

    // === Custom External OpenAI-Compatible Provider ===
    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }

      const customApiKey =
        typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel =
        typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res.status(400).json({ error: '请先在模型设置中填写自定义渠道的 API Key。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '请先在模型设置中填写或选择要调用的模型名称。' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const upstreamAbort = new AbortController();
      let clientClosed = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
          upstreamAbort.abort();
        }
      });

      const openaiMessages = [
        { role: 'system', content: systemInstruction },
        ...messages.map((m, idx) => {
          const isLatestUser = idx === messages.length - 1 && m.role === 'user';
          if (isLatestUser && images.length > 0) {
            return {
              role: 'user',
              content: [
                { type: 'text', text: m.text },
                ...images.map((img) => ({
                  type: 'image_url',
                  image_url: {
                    url: `data:${img.mimeType};base64,${img.data}`,
                  },
                })),
              ],
            };
          }
          return {
            role: m.role === 'model' ? 'assistant' : 'user',
            content: m.text,
          };
        }),
      ];

      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            model: customModel,
            messages: openaiMessages,
            stream: true,
          }),
          redirect: 'error',
          signal: upstreamAbort.signal,
        });

        if (!upstream.ok) {
          let detail = '';
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string } | string;
              message?: string;
            };
            if (typeof errJson.error === 'string') {
              detail = errJson.error;
            } else if (errJson.error && typeof errJson.error.message === 'string') {
              detail = errJson.error.message;
            } else if (typeof errJson.message === 'string') {
              detail = errJson.message;
            }
          } catch {
            // Keep generic status detail
          }
          const friendly =
            images.length > 0 && isVisionUnsupportedMessage(upstream.status, detail)
              ? `当前模型「${customModel}」可能不支持识图，请切换视觉模型或改用文本提问。`
              : upstream.status === 401 || upstream.status === 403
              ? '自定义渠道 API Key 无效或权限不足，请检查密钥配置。'
              : upstream.status === 404
              ? `自定义渠道接口路径或模型「${customModel}」不存在（404），请核对 Base URL 与模型名。`
              : upstream.status === 429
              ? '自定义渠道触发频率或配额限制（429），请稍后重试。'
              : `自定义渠道返回错误（HTTP ${upstream.status}）${
                  detail ? `：${detail.slice(0, 140)}` : ''
                }`;
          if (!clientClosed) {
            res.write(`data: ${JSON.stringify({ error: friendly })}\n\n`);
            res.end();
          }
          return;
        }

        const contentType = upstream.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          // Graceful fallback for relays that return non-streaming JSON
          const json = (await upstream.json()) as {
            choices?: Array<{
              message?: { content?: string };
              text?: string;
            }>;
          };
          const fullText =
            json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? '';
          if (!clientClosed) {
            if (fullText) {
              res.write(`data: ${JSON.stringify({ delta: fullText })}\n\n`);
            }
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            res.end();
          }
          return;
        }

        if (!upstream.body) {
          if (!clientClosed) {
            res.write(
              `data: ${JSON.stringify({
                error: '自定义渠道未返回有效响应流，请检查接口地址。',
              })}\n\n`
            );
            res.end();
          }
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done || clientClosed) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payloadStr) as {
                choices?: Array<{
                  delta?: { content?: string | Array<{ text?: string }> };
                  message?: { content?: string };
                }>;
                error?: { message?: string };
              };
              if (parsed.error?.message) {
                if (!clientClosed) {
                  res.write(
                    `data: ${JSON.stringify({
                      error: `自定义渠道返回错误：${parsed.error.message.slice(0, 140)}`,
                    })}\n\n`
                  );
                  res.end();
                }
                return;
              }
              const deltaRaw = parsed.choices?.[0]?.delta?.content;
              let deltaText = '';
              if (typeof deltaRaw === 'string') {
                deltaText = deltaRaw;
              } else if (Array.isArray(deltaRaw)) {
                deltaText = deltaRaw
                  .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                  .join('');
              } else if (typeof parsed.choices?.[0]?.message?.content === 'string') {
                deltaText = parsed.choices[0].message.content;
              }
              if (deltaText && !clientClosed) {
                res.write(`data: ${JSON.stringify({ delta: deltaText })}\n\n`);
              }
            } catch {
              // Ignore partial non-JSON lines
            }
          }
        }

        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
        }
      } catch (err) {
        if (!clientClosed) {
          const msg =
            (err as Error)?.name === 'AbortError'
              ? '请求已取消。'
              : '连接自定义渠道失败，请核对 HTTPS 接口地址、网络连通性与跨域/中转配置。';
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
          res.end();
        }
      }
      return;
    }

    // === Built-in Gemini Provider (Server-Side GEMINI_API_KEY) ===
    const model =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-4-hydrogen';

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 面板配置，或在上方模型设置中切换至自定义渠道。',
      });
      return;
    }

    const priorTurns = messages.slice(0, -1);
    const latestMessage = messages[messages.length - 1];

    // Ensure Gemini history starts with a user turn while preserving leading greeting turns
    const history: Content[] = [];
    for (const m of priorTurns) {
      if (history.length === 0 && m.role === 'model') {
        history.push({
          role: 'user',
          parts: [{ text: '（对话开始）' }],
        });
      }
      history.push({
        role: m.role,
        parts: [{ text: m.text }],
      });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const latestParts =
      images.length > 0
        ? [
            ...images.map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            })),
            { text: latestMessage.text },
          ]
        : latestMessage.text;

    const streamFromModel = async (targetModel: string): Promise<void> => {
      const thinkingLevel =
        targetModel === 'gemini-4-hydrogen'
          ? actionMode === 'formula' || actionMode === 'diagnose'
            ? ThinkingLevel.MEDIUM
            : ThinkingLevel.LOW
          : undefined;

      const chat = ai.chats.create({
        model: targetModel,
        config: {
          systemInstruction,
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
        history: history.length > 0 ? history : undefined,
      });

      const stream = await chat.sendMessageStream({
        message: latestParts,
      });

      for await (const chunk of stream) {
        if (clientClosed) break;
        const delta = chunk.text;
        if (delta) {
          emittedAnyChunk = true;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      }
    };

    let emittedAnyChunk = false;

    try {
      try {
        await streamFromModel(model);
      } catch (firstErr) {
        // Retry gracefully on transient 503 high-demand spikes before any output was sent
        if (
          !clientClosed &&
          !emittedAnyChunk &&
          isTransientUnavailableError(firstErr)
        ) {
          await new Promise((r) => setTimeout(r, 900));
          if (!clientClosed) {
            const retryModel =
              model === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : model;
            await streamFromModel(retryModel);
          }
        } else {
          throw firstErr;
        }
      }

      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      }
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  // Dedicated Motion Lab JS Choreography Codegen Endpoint (Dual-Protocol: Built-in Gemini + Custom OpenAI-Compatible)
  app.post('/api/generate-motion-script', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: unknown;
      templateId?: unknown;
      triggerType?: unknown;
      displayMode?: unknown;
      refineCurrentCode?: unknown;
      currentCode?: unknown;
      provider?: unknown;
      model?: unknown;
      customConfig?: unknown;
    };

    const userPrompt =
      typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1500) : '';
    if (!userPrompt) {
      res.status(400).json({ error: '请先填写动作提示词备注后再让 AI 生成代码。' });
      return;
    }

    const templateId =
      typeof body.templateId === 'string' ? body.templateId.trim().slice(0, 24) : 'auto';
    const triggerType = body.triggerType === 'correct' ? 'correct' : 'wrong';
    const displayMode =
      body.displayMode === 'paper2d' || body.displayMode === '3d'
        ? body.displayMode
        : 'live2d';
    const refineCurrentCode = Boolean(body.refineCurrentCode);
    const currentCode =
      typeof body.currentCode === 'string' ? body.currentCode.trim().slice(0, 8000) : '';
    const provider = body.provider === 'custom' ? 'custom' : 'builtin';

    const modeTitle =
      displayMode === 'paper2d'
        ? '2D 纸片人动画导演'
        : displayMode === '3d'
          ? '3D 模型动画编舞工程师'
          : 'Live2D 看板娘实时动作编舞工程师';

    const allowedCtxLines =
      displayMode === 'paper2d'
        ? [
            '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
            '  - `ctx.setOffset({ y, rot })`: 2D 上下弹跳/位移与侧倾运镜（y: -0.04 ~ 0.03，rot: 弧度或微角度 ±3 内）',
            '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
            '  - `ctx.setProp(propId, visible)`: 动作期间临时显示/隐藏纸娃娃矢量挂件，propId 为 "sleepCap" | "coffee" | "sunglasses" | "crown" | "glasses" | "stethoscope" | "blackboard" | "catEars" | "headphones"，visible 为 true | false',
            '  - 严禁调用 `ctx.setHead`、`ctx.setBody`、`ctx.setEyeBall`、`ctx.setHand`、`ctx.setEarTail`、`ctx.setBreath`、`ctx.setParam`（2D 纸片人不具备这些骨骼参数）。',
          ]
        : displayMode === '3d'
          ? [
              '  - `ctx.setHead({ x, y, z })`: 头部三轴角度（x 左右转 -28~28，y 上下仰俯 -24~24，z 歪头 -20~20）',
              '  - `ctx.setBody({ x, y, z })`: 3D 躯干转向与倾斜（x -14~14，y -12~12，z -14~14）',
              '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
              '  - `ctx.setOffset({ y, rot })`: 3D 整体弹跳升降与轻倾（y: -0.04 ~ 0.03，rot: ±3 内）',
              '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
              '  - 严禁调用 `ctx.setEyeBall`、`ctx.setHand`、`ctx.setEarTail`、`ctx.setBreath`、`ctx.setProp`、`ctx.setParam`。',
            ]
          : [
              '  - `ctx.setHead({ x, y, z })`: 头部三轴角度（x 左右转 -28~28，y 上下仰俯 -24~24，z 歪头 -20~20）',
              '  - `ctx.setBody({ x, y, z })`: 上半身躯干角度（x -14~14，y -12~12，z -14~14）',
              '  - `ctx.setEyeBall(x, y)`: 眼球视线落点（-1 ~ 1）',
              '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
              '  - `ctx.setHand(side, pose, strength)`: 驱动手臂/手部，side 为 "left" | "right" | "both"，pose 为 "clap" | "coverMouth" | "pat" | "clasp" | "wave" | "fold" | "fist" | "raise" | "down"，strength 为 0~1',
              '  - `ctx.setEarTail(value)`: 驱动耳尾/配饰（-1 ~ 1）',
              '  - `ctx.setBreath(value)`: 胸廓呼吸起伏（0 ~ 1）',
              '  - `ctx.setOffset({ y, rot })`: 极克制的重心微沉与倾角（y 建议 0 ~ 0.025 正值微沉，切勿大幅向上跳导致顶头；rot 为弧度制 ±0.06 内）',
              '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
              '  - `ctx.setParam(paramId, value)`: 可选的原始 Live2D 参数直驱（底层自动钳位）',
              '  - 严禁调用 2D 纸片人专属的 `ctx.setProp`。',
            ];

    const systemInstruction = [
      `你是 ${modeTitle}，负责根据用户的中文动作描述，输出一段干净、顺滑、零报错的纯 JavaScript 函数体代码。`,
      '代码将在浏览器沙盒 `new Function("t", "duration", "progress", "ctx", "\'use strict\';\\n" + code)` 中以 60fps 每帧执行：',
      '- `t`: 当前已播放秒数（0 ~ duration，通常 duration ≈ 2.4 秒）',
      '- `duration`: 动作总时长（秒）',
      '- `progress`: 归一化进度（0 ~ 1）',
      '- `ctx`: 严格受限的动作控制接口（当前形态仅允许使用以下接口）：',
      ...allowedCtxLines,
      '  - 内置数学与缓动工具：`ctx.clamp(v, min, max)`、`ctx.lerp(a, b, p)`、`ctx.easeInOut(p)`、`ctx.easeOut(p)`、`ctx.easeOutBack(p)`',
      '【严格编码纪律（新手可读性第一）】',
      '1. 只输出纯 JavaScript 函数体代码，严禁包裹 Markdown 代码块（不要 ```js）、严禁写 function 声明头、严禁输出任何解释性前后文。',
      '2. 必须采用新手一眼看懂的 `if (progress < 0.35) { ... } else if (progress < 0.78) { ... } else { ... }` 分阶段写法，并在每个阶段附上简明中文注释（如 `// 第 1 阶段：...`），尽量避免冗长晦涩的嵌套数学公式。',
      '3. 最后一个 `else` 阶段（progress >= 0.78）请让角色姿态平稳回正，严禁高频生硬抖动或大幅上跳。',
      '4. 严禁出现 `window`、`document`、`globalThis`、`fetch`、`XMLHttpRequest`、`eval`、`Function`、`import`、`localStorage`、`while`、`setTimeout`、`setInterval` 或任何外部依赖，仅使用 `t`、`duration`、`progress`、`ctx`、`Math`。',
    ].join('\n');

    const triggerLabel = triggerType === 'correct' ? '答对动作' : '答错动作';
    const userMessageParts = [
      `目标模板槽位：${templateId} · ${triggerLabel} · 当前形态：${displayMode}`,
      `用户动作提示词：\n${userPrompt}`,
    ];
    if (refineCurrentCode && currentCode) {
      userMessageParts.push(
        `请在以下当前代码的基础上按上述提示词进行保留优点与针对性微调：\n${currentCode}`
      );
    }
    userMessageParts.push('请直接输出纯 JS 函数体代码（无 Markdown 围栏，无额外解释）：');
    const finalUserMessage = userMessageParts.join('\n\n');

    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel = typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!apiKey || apiKey.length > 512) {
        res.status(400).json({ error: '自定义渠道 API Key 未填写或格式无效，请点击「切换 AI 渠道」检查配置。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '自定义渠道模型名未填写，请点击「切换 AI 渠道」选择模型。' });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            model: customModel,
            temperature: 0.45,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: finalUserMessage },
            ],
          }),
          redirect: 'error',
          signal: controller.signal,
        });

        if (!upstream.ok) {
          const hint =
            upstream.status === 401 || upstream.status === 403
              ? 'API Key 无效或无权访问该模型'
              : upstream.status === 429
              ? '请求频率超限或额度不足（429）'
              : upstream.status === 503
              ? '外部模型服务暂时拥堵（503），请稍后重试'
              : `外部渠道返回 HTTP ${upstream.status}`;
          res
            .status(
              upstream.status >= 400 && upstream.status < 600
                ? upstream.status
                : 502
            )
            .json({ error: `动作代码生成失败：${hint}` });
          return;
        }

        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: unknown } }>;
        };
        const rawText =
          typeof data.choices?.[0]?.message?.content === 'string'
            ? data.choices[0].message.content.trim()
            : '';
        if (!rawText) {
          res.status(502).json({ error: '外部模型未返回有效代码内容，请重试。' });
          return;
        }
        res.json({ code: rawText, usedModel: customModel });
      } catch (err) {
        const isTimeout = (err as Error)?.name === 'AbortError';
        res.status(502).json({
          error: isTimeout
            ? '生成动作代码超时（45秒），请稍后重试或切换更快的模型。'
            : '无法连接到自定义 AI 渠道，请检查网络或接口配置。',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    // Built-in Gemini proxy
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 Settings > Secrets 配置密钥，或点击「切换 AI 渠道」改用自定义接口。',
      });
      return;
    }

    const requestedModel =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-3.1-flash-lite';

    const generateWithModel = async (targetModel: string) => {
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: [{ role: 'user', parts: [{ text: finalUserMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.45,
        },
      });
      return (response.text ?? '').trim();
    };

    try {
      let text = '';
      let usedModel = requestedModel;
      try {
        text = await generateWithModel(requestedModel);
      } catch (firstErr) {
        if (isTransientUnavailableError(firstErr)) {
          await new Promise((r) => setTimeout(r, 800));
          const fallbackModel =
            requestedModel === 'gemini-4-hydrogen'
              ? 'gemini-3.1-flash-lite'
              : requestedModel;
          usedModel = fallbackModel;
          text = await generateWithModel(fallbackModel);
        } else {
          throw firstErr;
        }
      }
      if (!text) {
        res.status(502).json({ error: 'AI 未返回有效动作代码，请调整提示词后重试。' });
        return;
      }
      res.json({ code: text, usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Reusable Text-AI Real-time Prompt Rewriting Endpoint (Dual-Protocol SSE: Built-in Gemini + Custom OpenAI-Compatible)
  const ALLOWED_PROMPT_SCENES = new Set([
    'appearance_normal',
    'appearance_chibi',
    'appearance_to_chibi',
    'avatar_subject',
    'avatar_style',
    'sprite_subject',
    'sprite_style_lock',
    'sprite_negative',
    'persona_system',
  ]);

  app.post('/api/rewrite-prompt', async (req, res) => {
    const body = (req.body ?? {}) as {
      provider?: unknown;
      model?: unknown;
      customConfig?: unknown;
      scene?: unknown;
      currentPrompt?: unknown;
      instruction?: unknown;
      characterContext?: {
        name?: unknown;
        title?: unknown;
        systemPrompt?: unknown;
        spritePrompt?: unknown;
        appearanceNormal?: unknown;
        appearanceChibi?: unknown;
        variant?: unknown;
        presetLabel?: unknown;
      };
    };

    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const scene =
      typeof body.scene === 'string' && ALLOWED_PROMPT_SCENES.has(body.scene)
        ? body.scene
        : 'avatar_subject';
    const currentPrompt =
      typeof body.currentPrompt === 'string'
        ? body.currentPrompt.trim().slice(0, 3500)
        : '';
    const instruction =
      typeof body.instruction === 'string'
        ? body.instruction.trim().slice(0, 800)
        : '';

    if (!instruction) {
      res.status(400).json({ error: '请输入需要 AI 修改的提示词指令。' });
      return;
    }

    const ctx = body.characterContext ?? {};
    const charName =
      typeof ctx.name === 'string' && ctx.name.trim()
        ? ctx.name.trim().slice(0, 32)
        : '学伴角色';
    const charTitle =
      typeof ctx.title === 'string' && ctx.title.trim()
        ? ctx.title.trim().slice(0, 40)
        : '';
    const charSystem =
      typeof ctx.systemPrompt === 'string' && ctx.systemPrompt.trim()
        ? ctx.systemPrompt.trim().slice(0, 600)
        : '';
    const charSpritePrompt =
      typeof ctx.spritePrompt === 'string' && ctx.spritePrompt.trim()
        ? ctx.spritePrompt.trim().slice(0, 600)
        : '';
    const variantLabel = ctx.variant === 'chibi' ? 'Q版二头身' : '正常比例';
    const presetLabel =
      typeof ctx.presetLabel === 'string' && ctx.presetLabel.trim()
        ? ctx.presetLabel.trim().slice(0, 40)
        : '';

    const charAppearanceNormal =
      typeof ctx.appearanceNormal === 'string' && ctx.appearanceNormal.trim()
        ? ctx.appearanceNormal.trim().slice(0, 800)
        : '';

    const sceneInstructions: Record<string, string> = {
      appearance_normal:
        '你是专业的二次元角色「正常版外貌与身材基因（Appearance DNA）」提示词工程师。请输出纯正英文外貌描述，仅刻画五官、瞳色、发型发色、标志性头饰/眼镜/饰品、服装款式细节与身材体态。严禁包含姿势动作（standing/sitting/holding）、场景或背景词（这些由下游构图层控制）。',
      appearance_chibi:
        '你是专业的二次元角色「Q版二头身外貌与萌态基因」提示词工程师。请输出纯正英文描述，以 chibi 2-head-tall super-deformed 比例重构该角色的圆润大眼、可爱脸颊与简化版同款配色服饰/标志头饰，严禁包含动作、手持物品或背景词。',
      appearance_to_chibi:
        '请将给定的「正常版外貌与身材词」精准转写为同一角色的「Q版二头身外貌与萌态词」（纯正英文）。必须严格继承原本的发色、发型、瞳色、头饰、眼镜与核心服装色彩款式，仅将比例转化为 chibi 2-head-tall super-deformed、big sparkling eyes、soft round cheeks 与可爱简化版穿搭，严禁加入动作或背景词。',
      avatar_subject:
        '你是专业的二次元角色头像「神态、镜头与氛围层」提示词工程师。角色外貌基因已在上游独立管理，请聚焦输出表情神态、眼神朝向、头肩特写动态与局部光影氛围的英文提示词（Flux / Qwen / Stable Diffusion / Gemini 通用），不要加入纯白背景抠图指令或全身站姿词。',
      avatar_style:
        '你是专业的 1:1 头像画风与镜头构图提示词工程师。请根据用户指令调整画风、光影质感、眼部精绘与背景氛围词，必须清晰保留 1:1 方形特写半身/头肩构图意图（如 square 1:1 avatar portrait, head and shoulders close-up），使用流畅英文逗号分隔标签输出。',
      sprite_subject:
        `你是专业的二次元立绘「姿势、手持物与神态层」提示词工程师（当前立绘形态：${variantLabel}）。角色基础外貌与穿着已由外貌基因层自动拼接，请重点描述站姿动作、手持学具/医疗道具与面部神态表情的英文短语，不要添加背景场景词。`,
      sprite_style_lock:
        `你是专业的 2D 透明立绘画风约束锁工程师（当前形态：${variantLabel}）。请根据用户需求调整画风、线稿、光影渲染词，但必须强制保留“全身站姿”与“纯白无影背景去背”核心英文约束词（包含 full body standing 及 isolated on a solid pure white background (#FFFFFF), no floor shadow, no text），以确保自动四边去背算法正常工作。`,
      sprite_negative:
        '你是专业的图像生成负面提示词（Negative Prompt）工程师。请输出高质量、逗号分隔的英文负面标签，用于抑制畸形肢体、崩手、多余手指、复杂背景、投影、文字水印与低画质瑕疵。',
      persona_system:
        '你是资深的二次元学习陪伴角色人设策划师。请根据用户指令，使用生动自然、极具角色张力与记忆点的简体中文，重写或润色该医学伴学角色的 System Prompt 人设提示词（包含身份定位、性格反差、口头禅、称呼方式与医学备考引导风格）。',
    };

    const systemInstruction = [
      sceneInstructions[scene] || sceneInstructions.avatar_subject,
      '【严格输出规则】',
      '1. 只输出最终可直接写入输入框的提示词正文，严禁输出任何解释说明、开场白、结束语或标号。',
      '2. 严禁输出 <think> 思考过程、Markdown 代码块（```）或首尾引号。',
      '3. 若用户在保留原词的基础上微调，请保留原本未被要求修改的优秀特征，只针对指令做精准改写或中译英润色。',
    ].join('\n');

    const contextLines: string[] = [`角色名称：${charName}`];
    if (charTitle) contextLines.push(`角色头衔：${charTitle}`);
    if (presetLabel) contextLines.push(`当前预设：${presetLabel}`);
    if (charSystem && scene !== 'persona_system') {
      contextLines.push(`人设参考：${charSystem}`);
    }
    if (charAppearanceNormal) {
      contextLines.push(`正常版外貌基因参考：${charAppearanceNormal}`);
    }
    if (charSpritePrompt && scene === 'avatar_subject') {
      contextLines.push(`2D 立绘动作/神态参考：${charSpritePrompt}`);
    }

    const userPromptContent = [
      contextLines.join('\n'),
      currentPrompt
        ? `当前提示词原文：\n${currentPrompt}`
        : '当前提示词原文：（目前为空，请直接根据指令与角色信息新建）',
      `用户改词指令：\n${instruction}`,
      '请直接输出最终结果文本：',
    ].join('\n\n');

    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      const customApiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel = typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res.status(400).json({ error: '自定义渠道 API Key 未填写或格式无效，请检查 AI 渠道配置。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '自定义渠道模型名称未填写，请检查 AI 渠道配置。' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let clientClosed = false;
      const upstreamAbort = new AbortController();
      const timeoutId = setTimeout(() => upstreamAbort.abort(), 58000);
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
          upstreamAbort.abort();
        }
      });

      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            model: customModel,
            temperature: 0.45,
            stream: true,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPromptContent },
            ],
          }),
          redirect: 'error',
          signal: upstreamAbort.signal,
        });

        if (!upstream.ok) {
          let detail = '';
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string } | string;
              message?: string;
            };
            detail =
              typeof errJson.error === 'string'
                ? errJson.error
                : errJson.error && typeof errJson.error.message === 'string'
                ? errJson.error.message
                : typeof errJson.message === 'string'
                ? errJson.message
                : '';
          } catch {
            // ignore
          }
          if (!clientClosed) {
            res.write(
              `data: ${JSON.stringify({
                error: `自定义渠道改词失败（HTTP ${upstream.status}）${
                  detail ? `：${detail.slice(0, 120)}` : ''
                }`,
              })}\n\n`
            );
            res.end();
          }
          return;
        }

        const contentType = upstream.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          const json = (await upstream.json()) as {
            choices?: Array<{
              message?: { content?: string };
              text?: string;
            }>;
          };
          const fullText =
            json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? '';
          if (!clientClosed) {
            if (fullText) {
              res.write(`data: ${JSON.stringify({ delta: fullText })}\n\n`);
            }
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            res.end();
          }
          return;
        }

        if (!upstream.body) {
          if (!clientClosed) {
            res.write(
              `data: ${JSON.stringify({ error: '自定义渠道未返回有效响应流。' })}\n\n`
            );
            res.end();
          }
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done || clientClosed) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payloadStr) as {
                choices?: Array<{
                  delta?: { content?: string | Array<{ text?: string }> };
                  message?: { content?: string };
                }>;
                error?: { message?: string };
              };
              if (parsed.error?.message) {
                if (!clientClosed) {
                  res.write(
                    `data: ${JSON.stringify({
                      error: `自定义渠道返回错误：${parsed.error.message.slice(0, 140)}`,
                    })}\n\n`
                  );
                  res.end();
                }
                return;
              }
              const deltaRaw = parsed.choices?.[0]?.delta?.content;
              let deltaText = '';
              if (typeof deltaRaw === 'string') {
                deltaText = deltaRaw;
              } else if (Array.isArray(deltaRaw)) {
                deltaText = deltaRaw
                  .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                  .join('');
              } else if (typeof parsed.choices?.[0]?.message?.content === 'string') {
                deltaText = parsed.choices[0].message.content;
              }
              if (deltaText && !clientClosed) {
                res.write(`data: ${JSON.stringify({ delta: deltaText })}\n\n`);
              }
            } catch {
              // ignore partial JSON chunk
            }
          }
        }

        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
        }
      } catch (err) {
        if (!clientClosed) {
          const msg =
            (err as Error)?.name === 'AbortError'
              ? '请求已取消或超时，请重试。'
              : '连接自定义 AI 渠道失败，请核对配置后重试。';
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
          res.end();
        }
      } finally {
        clearTimeout(timeoutId);
      }
      return;
    }

    // Built-in Gemini streaming proxy
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 Settings > Secrets 配置密钥，或点击「切换 AI 渠道」改用自定义接口。',
      });
      return;
    }

    const requestedModel =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-3.1-flash-lite';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const streamWithModel = async (targetModel: string) => {
      const stream = await ai.models.generateContentStream({
        model: targetModel,
        contents: [{ role: 'user', parts: [{ text: userPromptContent }] }],
        config: {
          systemInstruction,
          temperature: 0.45,
          thinkingConfig: {
            thinkingLevel:
              targetModel === 'gemini-4-hydrogen'
                ? ThinkingLevel.LOW
                : ThinkingLevel.MINIMAL,
          },
        },
      });
      for await (const chunk of stream) {
        if (clientClosed) break;
        const deltaText = chunk.text ?? '';
        if (deltaText) {
          res.write(`data: ${JSON.stringify({ delta: deltaText })}\n\n`);
        }
      }
    };

    try {
      try {
        await streamWithModel(requestedModel);
      } catch (firstErr) {
        if (!clientClosed && isTransientUnavailableError(firstErr)) {
          await new Promise((r) => setTimeout(r, 700));
          const fallbackModel =
            requestedModel === 'gemini-4-hydrogen'
              ? 'gemini-3.1-flash-lite'
              : requestedModel;
          await streamWithModel(fallbackModel);
        } else {
          throw firstErr;
        }
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      }
    } catch (err) {
      if (!clientClosed) {
        const formatted = formatGeminiError(err);
        res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  // One-click Dual-Version Appearance DNA Generator (returns JSON { normal, chibi })
  app.post('/api/generate-appearance-dna', async (req, res) => {
    const body = (req.body ?? {}) as {
      provider?: unknown;
      model?: unknown;
      customConfig?: unknown;
      name?: unknown;
      title?: unknown;
      systemPrompt?: unknown;
    };

    const provider = body.provider === 'custom' ? 'custom' : 'builtin';
    const charName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 32)
        : '医学学伴';
    const charTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 40)
        : '伴学搭档';
    const charSystem =
      typeof body.systemPrompt === 'string' && body.systemPrompt.trim()
        ? body.systemPrompt.trim().slice(0, 1200)
        : '';

    const systemInstruction = [
      '你是资深的二次元角色美术设定师与图像提示词工程师。',
      '请根据角色名称、头衔和性格人设，一次性提炼并返回纯正英文的双版本「角色外貌与身材基因（Appearance DNA）」。',
      '严格要求：',
      '1. normal：正常比例外貌与身材词。仅描述五官、瞳色、发型发色、标志头饰/眼镜/饰品、服装款式细节与身材体态；严禁包含动作姿势、手持道具或背景词。',
      '2. chibi：Q版外貌与萌态词。必须严格继承 normal 的同一套发色、发型、瞳色、头饰与核心服装配色，但改写为 chibi 2-head-tall super-deformed、big sparkling eyes、round soft cheeks 与可爱简化版服饰和二头身比例；严禁包含动作或背景词。',
      '3. 只返回合法 JSON 对象，格式严格为：{"normal":"...","chibi":"..."}，不要输出任何额外说明或 <think> 内容。',
    ].join('\n');

    const userPromptContent = [
      `角色名称：${charName}`,
      `角色头衔：${charTitle}`,
      charSystem ? `性格与人设描述：\n${charSystem}` : '',
      '请严格以 {"normal":"...","chibi":"..."} JSON 格式输出双版本纯英文外貌基因：',
    ]
      .filter(Boolean)
      .join('\n\n');

    const extractJsonPair = (rawText: string): { normal: string; chibi: string } | null => {
      let cleaned = (rawText || '')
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
      try {
        const parsed = JSON.parse(cleaned) as { normal?: unknown; chibi?: unknown };
        const normal =
          typeof parsed.normal === 'string' ? parsed.normal.trim().slice(0, 1000) : '';
        const chibi =
          typeof parsed.chibi === 'string' ? parsed.chibi.trim().slice(0, 1000) : '';
        if (normal && chibi) return { normal, chibi };
      } catch {
        // fallback regex extraction
      }
      return null;
    };

    if (provider === 'custom') {
      const cfg = (body.customConfig ?? {}) as CustomProviderPayload;
      const urlCheck = await validateExternalBaseUrl(cfg.baseUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      const customApiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
      const customModel = typeof cfg.model === 'string' ? cfg.model.trim() : '';
      if (!customApiKey || customApiKey.length > 512) {
        res.status(400).json({ error: '自定义渠道 API Key 未填写或格式无效，请检查 AI 渠道配置。' });
        return;
      }
      if (!customModel || customModel.length > 160) {
        res.status(400).json({ error: '自定义渠道模型名称未填写，请检查 AI 渠道配置。' });
        return;
      }

      const upstreamAbort = new AbortController();
      const timeoutId = setTimeout(() => upstreamAbort.abort(), 58000);
      try {
        const upstream = await fetch(`${urlCheck.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            model: customModel,
            temperature: 0.5,
            stream: false,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPromptContent },
            ],
          }),
          redirect: 'error',
          signal: upstreamAbort.signal,
        });

        if (!upstream.ok) {
          res.status(502).json({ error: `自定义渠道生成外貌基因失败（HTTP ${upstream.status}）` });
          return;
        }
        const json = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string }; text?: string }>;
        };
        const rawText = json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? '';
        const pair = extractJsonPair(rawText);
        if (!pair) {
          res.status(502).json({ error: 'AI 返回格式未包含有效的双版外貌 JSON，请重试。' });
          return;
        }
        res.json(pair);
      } catch (err) {
        const msg =
          (err as Error)?.name === 'AbortError'
            ? 'AI 生成外貌基因超时（58秒），请重试。'
            : '连接自定义 AI 渠道失败，请核对配置后重试。';
        res.status(502).json({ error: msg });
      } finally {
        clearTimeout(timeoutId);
      }
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 Settings > Secrets 配置密钥，或点击「切换 AI 渠道」改用自定义接口。',
      });
      return;
    }

    const requestedModel =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-3.1-flash-lite';

    const runGemini = async (targetModel: string) => {
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: [{ role: 'user', parts: [{ text: userPromptContent }] }],
        config: {
          systemInstruction,
          temperature: 0.5,
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingLevel:
              targetModel === 'gemini-4-hydrogen'
                ? ThinkingLevel.LOW
                : ThinkingLevel.MINIMAL,
          },
        },
      });
      return response.text ?? '';
    };

    try {
      let rawText = '';
      try {
        rawText = await runGemini(requestedModel);
      } catch (firstErr) {
        if (isTransientUnavailableError(firstErr)) {
          await new Promise((r) => setTimeout(r, 700));
          const fallbackModel =
            requestedModel === 'gemini-4-hydrogen'
              ? 'gemini-3.1-flash-lite'
              : requestedModel;
          rawText = await runGemini(fallbackModel);
        } else {
          throw firstErr;
        }
      }
      const pair = extractJsonPair(rawText);
      if (!pair) {
        res.status(502).json({ error: 'AI 未返回有效的双版外貌基因 JSON，请重试。' });
        return;
      }
      res.json(pair);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(502).json({ error: formatted.message });
    }
  });

  // Server-side Google GenAI Image Generation Proxy (Prioritizes Nano Banana 2.1 with model switching & automatic fallback + optional multimodal img2img reference)
  const ALLOWED_IMAGE_GEN_MODELS = [
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-lite-image',
    'gemini-2.5-flash-image',
    'imagen-3.0-generate-002',
  ] as const;

  app.post('/api/gemini/generate-image', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: unknown;
      variant?: unknown;
      model?: unknown;
      referenceImage?: unknown;
    };

    const prompt =
      typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 3200) : '';
    if (!prompt) {
      res.status(400).json({ error: '立绘提示词不能为空，请填写角色描述后重试。' });
      return;
    }

    let referenceImage: IncomingImage | null = null;
    if (body.referenceImage !== undefined && body.referenceImage !== null) {
      const refCheck = sanitizeImages([body.referenceImage]);
      if (!refCheck.ok || refCheck.images.length === 0) {
        res.status(400).json({
          error: refCheck.ok ? '参考图片格式无效。' : refCheck.error,
        });
        return;
      }
      referenceImage = refCheck.images[0];
    }

    const variant = body.variant === 'chibi' ? 'chibi' : 'normal';
    const aspectRatio = variant === 'chibi' ? '1:1' : '3:4';
    const requestedModel =
      typeof body.model === 'string' &&
      (ALLOWED_IMAGE_GEN_MODELS as readonly string[]).includes(body.model)
        ? body.model
        : 'gemini-nano-banana-2.1';

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          '服务端尚未配置有效的 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 面板配置密钥后再生成立绘。',
      });
      return;
    }

    // Build ordered fallback chain starting with the user's selected model
    const fallbackChain = [
      requestedModel,
      ...ALLOWED_IMAGE_GEN_MODELS.filter((m) => m !== requestedModel),
    ];

    const extractInlineImageFromContent = (
      response: Awaited<ReturnType<typeof ai.models.generateContent>>
    ): { mimeType: string; base64Data: string } | null => {
      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          return {
            mimeType: part.inlineData.mimeType || 'image/png',
            base64Data: part.inlineData.data,
          };
        }
      }
      return null;
    };

    let lastErr: unknown = null;
    for (const targetModel of fallbackChain) {
      try {
        if (targetModel === 'imagen-3.0-generate-002') {
          const imgRes = await ai.models.generateImages({
            model: targetModel,
            prompt,
            config: {
              numberOfImages: 1,
              aspectRatio,
              outputMimeType: 'image/png',
            },
          });
          const bytes = imgRes.generatedImages?.[0]?.image?.imageBytes;
          if (bytes) {
            res.json({
              mimeType: 'image/png',
              base64Data: bytes,
              usedModel: targetModel,
              ...(referenceImage
                ? {
                    referenceFallbackNote:
                      '当前降级至 Imagen 3 纯文本生成，未应用立绘垫图参考',
                  }
                : {}),
            });
            return;
          }
          lastErr = new Error('Imagen 未返回有效图像数据');
          continue;
        }

        const imageConfig: Record<string, string> = { aspectRatio };
        if (targetModel === 'gemini-nano-banana-2.1') {
          imageConfig.imageSize = '1K';
        }

        const contentParts = referenceImage
          ? [
              {
                inlineData: {
                  mimeType: referenceImage.mimeType,
                  data: referenceImage.data,
                },
              },
              {
                text: `Strictly preserve the exact character identity from the attached reference portrait (keep exact face features, eye color, hair color, hairstyle, headwear/accessories, and signature collar/outfit design). Redraw her/him into the following portrait composition and style:\n\n${prompt}`,
              },
            ]
          : [{ text: prompt }];

        const response = await ai.models.generateContent({
          model: targetModel,
          contents: {
            parts: contentParts,
          },
          config: {
            responseModalities: ['IMAGE'],
            imageConfig,
          },
        });

        const extracted = extractInlineImageFromContent(response);
        if (extracted) {
          res.json({
            mimeType: extracted.mimeType,
            base64Data: extracted.base64Data,
            usedModel: targetModel,
          });
          return;
        }
        lastErr = new Error(`模型 ${targetModel} 未返回图像数据`);
      } catch (err) {
        lastErr = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        // If API key itself is invalid/unauthorized globally, stop immediately
        if (msg.includes('api_key_invalid') || msg.includes('api key not valid')) {
          break;
        }
        // Otherwise continue trying next fallback model in chain
      }
    }

    const formatted = formatGeminiError(lastErr);
    res.status(formatted.status).json({
      error:
        formatted.status === 429 || formatted.status === 403
          ? `${formatted.message}（若使用 Nano Banana 2.1 等付费图像模型，请在 AI Studio 的 Settings > Secrets 绑定已开启计费的 API Key，或直接上传本地 PNG 立绘）`
          : formatted.message,
    });
  });

  // Same-origin Announcements & Public Shared Repository Hub (returned engine bridges admin auth & public pool toggle)
  const hubEngine = registerHubRoutes(app);

  // Strict allowlisted public free Gemini gateway (only 3.5 Flash Lite & 3.1 Flash Lite)
  registerPublicGeminiRoutes(app, {
    hubBridge: {
      storageMode: hubEngine.storageMode,
      verifyAdminFromHeader: hubEngine.verifyAdminFromHeader,
      getPublicPoolEnabled: hubEngine.getPublicPoolEnabled,
      setPublicPoolEnabled: hubEngine.setPublicPoolEnabled,
    },
  });

  // Transparent same-origin proxy for /api/gemini/* (matches functions/api/gemini/[[path]].ts)
  app.all(/^\/api\/gemini\/(.+)$/, async (req, res) => {
    const corsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-goog-api-key',
      'Access-Control-Max-Age': '86400',
    };
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.setHeader(k, v);
    }

    const method = req.method.toUpperCase();
    if (method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (method !== 'GET' && method !== 'POST') {
      res.status(405).json({
        error: { message: 'Method not allowed. Only GET, POST and OPTIONS are supported.' },
      });
      return;
    }

    const rawSubPath = (req.params as Record<string, string>)[0] ?? '';
    const subPath = rawSubPath
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== '.' && s !== '..')
      .join('/');
    if (!subPath || subPath === 'generate-image') {
      res.status(400).json({ error: { message: 'Missing upstream Gemini API path.' } });
      return;
    }

    const apiKeyHeader = req.headers['x-goog-api-key'];
    const apiKey = (Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader ?? '').trim();
    if (!apiKey) {
      res.status(400).json({
        error: { message: '缺少 x-goog-api-key 请求头，请先填写 Google Gemini API Key。' },
      });
      return;
    }

    const defaultUpstream = 'https://generativelanguage.googleapis.com';
    const rawUpstream = (process.env.GEMINI_UPSTREAM_BASE ?? '').trim().replace(/\/+$/, '');
    let upstreamBase = defaultUpstream;
    if (rawUpstream) {
      try {
        const parsed = new URL(rawUpstream);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          upstreamBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
        }
      } catch {
        upstreamBase = defaultUpstream;
      }
    }

    const incomingUrl = new URL(req.originalUrl, 'http://localhost');
    // Strip any accidental `key` query param so keys never leak into upstream URLs/logs
    incomingUrl.searchParams.delete('key');
    const queryString = incomingUrl.searchParams.toString();
    const targetUrl = `${upstreamBase}/${subPath}${queryString ? `?${queryString}` : ''}`;

    const upstreamHeaders: Record<string, string> = {
      'x-goog-api-key': apiKey,
    };
    const contentType = req.headers['content-type'];
    if (typeof contentType === 'string' && contentType) {
      upstreamHeaders['Content-Type'] = contentType;
    }
    const accept = req.headers['accept'];
    if (typeof accept === 'string' && accept) {
      upstreamHeaders['Accept'] = accept;
    }

    const controller = new AbortController();
    let timedOut = false;
    let idleTimeoutId: ReturnType<typeof setTimeout> | null = null;
    const PROXY_IDLE_TIMEOUT_MS = 120_000;
    const PROXY_MAX_TOTAL_TIMEOUT_MS = 300_000;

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

    let upstream: Response;
    try {
      upstream = await fetch(targetUrl, {
        method,
        headers: upstreamHeaders,
        body: method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined,
        signal: controller.signal,
      });
    } catch {
      cleanup();
      if (!res.writableEnded && !res.headersSent) {
        if (timedOut) {
          res.status(504).json({
            error: {
              message: '本地代理请求 Google Gemini 上游超时（最长 300 秒），请稍后重试。',
            },
          });
        } else {
          res.status(502).json({
            error: {
              message: '本地代理连接 Google Gemini 上游失败，请检查网络或 GEMINI_UPSTREAM_BASE 配置。',
            },
          });
        }
      }
      return;
    }

    resetIdleTimeout();
    res.status(upstream.status);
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

    const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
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

  // Same-origin Study Chat Room (REST + SSE, zero external/proxy dependency)
  registerChatRoomRoutes(app);

  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const useViteDev =
    process.env.NODE_ENV === 'development' || !fs.existsSync(distIndex);

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.warn('[server] Unhandled promise rejection:', reason);
});

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
