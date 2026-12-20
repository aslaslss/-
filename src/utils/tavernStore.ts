import type {
  CharacterCard,
  CompanionChatMood,
  IntimacyStageKey,
  IntimacyStagePrompts,
  LorebookEntry,
  TavernScenePresetId,
  TavernStoreState,
  UserPersonaConfig,
  WrongReactionStyle,
} from '../types/companion';

const SAFE_INTIMACY_KEYS: IntimacyStageKey[] = ['1', '2', '3', '4', '5'];
const FALLBACK_STAGE_PROMPTS: IntimacyStagePrompts = {
  '1': '礼貌克制、清晰自然。以“你”或“同学”自然称呼，保持适度距离感，回应点到为止。',
  '2': '熟络自然、节奏明快。像日常熟人一样互动，语气轻松真诚。',
  '3': '默契十足、自然亲近。若用户已设置专属称呼可自然呼唤，说话更贴近个人风格。',
  '4': '深度信任、细致关照。语气温暖护短，主动留意对方的状态与情绪起伏。',
  '5': '从容笃定、全心托底。不刻意煽情，三言两语就能接住话题，充满老搭档的默契感。',
};

function isSafeCardAvatarUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/jpeg;base64,')) return true;
  if (trimmed.startsWith('data:image/png;base64,')) return true;
  if (trimmed.startsWith('data:image/webp;base64,')) return true;
  if (trimmed.startsWith('data:image/svg+xml;charset=utf-8,')) return true;
  if (trimmed.startsWith('data:image/svg+xml;base64,')) return true;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeCardStagePrompts(raw: unknown): IntimacyStagePrompts {
  const result = { ...FALLBACK_STAGE_PROMPTS };
  if (!raw || typeof raw !== 'object') return result;
  const rec = raw as Record<string, unknown>;
  for (const key of SAFE_INTIMACY_KEYS) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) {
      result[key] = val.trim().slice(0, 320);
    }
  }
  return result;
}

export const TAVERN_STORE_KEY = 'med_quiz_tavern_v1';
export const TAVERN_UPDATED_EVENT = 'med-quiz:tavern-updated';
export const COMPANION_CHAT_MOOD_EVENT = 'med-quiz:companion-chat-mood';

export const DEFAULT_LOREBOOK_ENTRIES: LorebookEntry[] = [
  {
    id: 'lore-sample-hospital',
    title: '白大褂与医院实习日常',
    keywords: ['实习', '医院', '白大褂', '查房', '值班', '科室'],
    content:
      '用户平日常穿白大褂穿梭在教室、实验室或医院见习科室，兜里总揣着笔和小笔记本，偶尔会被病例和值班节奏搞得头晕。',
    enabled: true,
    updatedAt: 1700000000000,
  },
  {
    id: 'lore-sample-finals',
    title: '考试周奶茶续命协议',
    keywords: ['考试', '期末', '熬夜', '奶茶', '咖啡', '通宵', '复习'],
    content:
      '每到考试周或高压冲刺期，用户习惯靠冰美式或全糖奶茶续命；角色心照不宣地记住这个习惯，会半吐槽半叮嘱对方少喝太冰太晚的饮料。',
    enabled: true,
    updatedAt: 1700000000001,
  },
];

export function createDefaultTavernStore(): TavernStoreState {
  return {
    userPersona: {
      callMe: '',
      bio: '',
    },
    lorebook: DEFAULT_LOREBOOK_ENTRIES.map((e) => ({ ...e, keywords: [...e.keywords] })),
    activeSceneId: 'default',
    customSceneText: '',
  };
}

function sanitizeSceneId(raw: unknown): TavernScenePresetId {
  if (
    raw === 'default' ||
    raw === 'study_room' ||
    raw === 'late_desk' ||
    raw === 'cafe' ||
    raw === 'rooftop' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'default';
}

export function normalizeKeywordsInput(raw: string | string[]): string[] {
  const list = Array.isArray(raw) ? raw : raw.split(/[,，、\n]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const trimmed = String(item ?? '').trim().slice(0, 32);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 16) break;
  }
  return out;
}

export function sanitizeLorebookEntries(raw: unknown): LorebookEntry[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_LOREBOOK_ENTRIES.map((e) => ({ ...e, keywords: [...e.keywords] }));
  }
  const out: LorebookEntry[] = [];
  const seenIds = new Set<string>();
  for (const item of raw.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 64)
        : `lore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 48)
        : '未命名世界观条目';
    const content =
      typeof rec.content === 'string' ? rec.content.trim().slice(0, 600) : '';
    if (!content) continue;
    const keywords = normalizeKeywordsInput(
      Array.isArray(rec.keywords)
        ? (rec.keywords as string[])
        : typeof rec.keywords === 'string'
        ? rec.keywords
        : []
    );
    out.push({
      id,
      title,
      keywords,
      content,
      enabled: rec.enabled !== false,
      updatedAt:
        typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
          ? rec.updatedAt
          : Date.now(),
    });
  }
  return out;
}

export function loadTavernStore(): TavernStoreState {
  try {
    if (typeof window === 'undefined') return createDefaultTavernStore();
    const raw = window.localStorage.getItem(TAVERN_STORE_KEY);
    if (!raw) return createDefaultTavernStore();
    const parsed = JSON.parse(raw) as Partial<TavernStoreState>;
    const rawPersona =
      parsed.userPersona && typeof parsed.userPersona === 'object'
        ? (parsed.userPersona as Partial<UserPersonaConfig>)
        : {};
    const lorebook =
      parsed.lorebook === undefined
        ? DEFAULT_LOREBOOK_ENTRIES.map((e) => ({ ...e, keywords: [...e.keywords] }))
        : sanitizeLorebookEntries(parsed.lorebook);
    return {
      userPersona: {
        callMe:
          typeof rawPersona.callMe === 'string'
            ? rawPersona.callMe.trim().slice(0, 16)
            : '',
        bio:
          typeof rawPersona.bio === 'string'
            ? rawPersona.bio.trim().slice(0, 300)
            : '',
      },
      lorebook,
      activeSceneId: sanitizeSceneId(parsed.activeSceneId),
      customSceneText:
        typeof parsed.customSceneText === 'string'
          ? parsed.customSceneText.trim().slice(0, 120)
          : '',
    };
  } catch {
    return createDefaultTavernStore();
  }
}

export function saveTavernStore(state: TavernStoreState): TavernStoreState {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TAVERN_STORE_KEY, JSON.stringify(state));
      window.dispatchEvent(new CustomEvent(TAVERN_UPDATED_EVENT));
    }
  } catch {
    // Ignore localStorage quota issues silently
  }
  return state;
}

/**
 * Scans ONLY the recent conversation texts (typically last 3 turns + current prompt)
 * and returns enabled Lorebook entries whose keywords hit. Zero wasted tokens otherwise.
 */
export function matchLorebookEntries(
  entries: LorebookEntry[],
  recentTexts: string[],
  maxHits = 4
): Array<{ title: string; content: string }> {
  const corpus = recentTexts
    .filter((t) => typeof t === 'string' && t.trim().length > 0)
    .join('\n')
    .toLowerCase();
  if (!corpus) return [];

  const hits: Array<{ title: string; content: string }> = [];
  for (const entry of entries) {
    if (!entry.enabled || !entry.content.trim()) continue;
    if (entry.keywords.length === 0) continue;
    const matched = entry.keywords.some((kw) => {
      const k = kw.trim().toLowerCase();
      return k.length > 0 && corpus.includes(k);
    });
    if (matched) {
      hits.push({
        title: entry.title,
        content: entry.content.trim(),
      });
      if (hits.length >= maxHits) break;
    }
  }
  return hits;
}

const VALID_MOODS = new Set<CompanionChatMood>([
  'happy',
  'gentle',
  'shy',
  'angry',
  'cold',
]);

/**
 * Extracts the final [MOOD:happy|gentle|shy|angry|cold] tag from a model response.
 */
export function extractLastMoodTag(rawText: string): CompanionChatMood | null {
  if (!rawText) return null;
  const matches = Array.from(
    rawText.matchAll(/\[\s*MOOD\s*[:：]\s*(happy|gentle|shy|angry|cold)\s*\]/gi)
  );
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1]?.[1]?.toLowerCase();
  return last && VALID_MOODS.has(last as CompanionChatMood)
    ? (last as CompanionChatMood)
    : null;
}

/**
 * Strips all [MOOD:...] tags completely so users never see raw control tags.
 */
export function stripMoodTags(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(/\[\s*MOOD\s*[:：]\s*[a-zA-Z]+\s*\]/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .trimEnd();
}

/**
 * Strips complete [MOOD:...] tags AND any partial trailing "[MOOD..." fragment during SSE streaming.
 */
export function stripStreamingMoodTag(rawText: string): string {
  const cleaned = stripMoodTags(rawText);
  return cleaned.replace(/\[\s*M(?:O(?:O(?:D(?:\s*[:：][a-zA-Z\s]*)?)?)?)?$/i, '').trimEnd();
}

export function mapChatMoodToReaction(mood: CompanionChatMood): {
  type: 'correct' | 'wrong';
  styleOverride: WrongReactionStyle;
  label: string;
} {
  switch (mood) {
    case 'happy':
      return { type: 'correct', styleOverride: 'laugh', label: '开心雀跃' };
    case 'gentle':
      return { type: 'correct', styleOverride: 'comfort', label: '温柔治愈' };
    case 'shy':
      return { type: 'correct', styleOverride: 'tsundere', label: '害羞脸红' };
    case 'angry':
      return { type: 'wrong', styleOverride: 'tsundere', label: '炸毛气鼓鼓' };
    case 'cold':
      return { type: 'wrong', styleOverride: 'strict', label: '高冷淡淡瞥一眼' };
  }
}

export function dispatchCompanionChatMood(mood: CompanionChatMood): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ mood: CompanionChatMood; nonce: number }>(
      COMPANION_CHAT_MOOD_EVENT,
      {
        detail: { mood, nonce: Date.now() },
      }
    )
  );
}

export interface ImportedCharacterBundle {
  card: CharacterCard;
  importedLorebookEntries: LorebookEntry[];
  sourceFormat: 'native' | 'sillytavern-json' | 'sillytavern-png';
}

function decodeBase64Utf8(base64Str: string): string {
  const cleaned = base64Str.replace(/\s+/g, '');
  let binary = '';
  if (typeof atob === 'function') {
    binary = atob(cleaned);
  } else if (typeof Buffer !== 'undefined') {
    return Buffer.from(cleaned, 'base64').toString('utf-8');
  } else {
    throw new Error('当前运行环境不支持 Base64 解码。');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * Pure frontend PNG binary chunk parser reading SillyTavern V1/V2/V3 embedded `tEXt` (`chara` / `ccv3`)
 * or uncompressed `iTXt` chunks without any backend dependency.
 */
export function extractSillyTavernJsonFromPngBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 16 || PNG_SIG.some((b, i) => bytes[i] !== b)) {
    throw new Error('所选文件不是有效的 PNG 图片。');
  }

  const latin1 = new TextDecoder('latin1');
  let offset = 8;
  let charaPayload: string | null = null;
  let ccv3Payload: string | null = null;

  while (offset + 8 <= bytes.length) {
    const length =
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
      0;
    const chunkType = latin1.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.length) break;

    if (chunkType === 'tEXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const nulIdx = chunkBytes.indexOf(0);
      if (nulIdx > 0) {
        const keyword = latin1.decode(chunkBytes.subarray(0, nulIdx)).trim().toLowerCase();
        if (keyword === 'chara' || keyword === 'ccv3') {
          const textVal = latin1.decode(chunkBytes.subarray(nulIdx + 1));
          if (keyword === 'ccv3') ccv3Payload = textVal;
          else charaPayload = textVal;
        }
      }
    } else if (chunkType === 'iTXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const nulIdx = chunkBytes.indexOf(0);
      if (nulIdx > 0) {
        const keyword = latin1.decode(chunkBytes.subarray(0, nulIdx)).trim().toLowerCase();
        if (keyword === 'chara' || keyword === 'ccv3') {
          // compressionFlag (1 byte), compressionMethod (1 byte)
          const compFlag = chunkBytes[nulIdx + 1] ?? 0;
          if (compFlag === 0) {
            // Skip language tag \0 and translated keyword \0
            let pos = nulIdx + 3;
            const langEnd = chunkBytes.indexOf(0, pos);
            if (langEnd >= 0) {
              pos = langEnd + 1;
              const transEnd = chunkBytes.indexOf(0, pos);
              if (transEnd >= 0) {
                pos = transEnd + 1;
                const textVal = new TextDecoder('utf-8').decode(chunkBytes.subarray(pos));
                if (keyword === 'ccv3') ccv3Payload = textVal;
                else charaPayload = textVal;
              }
            }
          }
        }
      }
    } else if (chunkType === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // skip 4-byte CRC
  }

  const rawPayload = ccv3Payload ?? charaPayload;
  if (!rawPayload || !rawPayload.trim()) {
    throw new Error('这张 PNG 图片中没有检测到 SillyTavern 角色卡数据（缺少 chara/ccv3 文本块）。');
  }

  const trimmed = rawPayload.trim();
  if (trimmed.startsWith('{')) {
    return trimmed;
  }
  return decodeBase64Utf8(trimmed);
}

function sanitizeGreetingsList(
  primary: unknown,
  alternates: unknown,
  fallbackText: string
): { greeting: string; greetings: string[] } {
  const list: string[] = [];
  const pushUnique = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim().slice(0, 360);
    if (!trimmed) return;
    if (!list.includes(trimmed)) {
      list.push(trimmed);
    }
  };
  pushUnique(primary);
  if (Array.isArray(alternates)) {
    for (const item of alternates) {
      pushUnique(item);
      if (list.length >= 10) break;
    }
  }
  if (list.length === 0) {
    list.push(fallbackText);
  }
  return {
    greeting: list[0],
    greetings: list,
  };
}

function extractSillyTavernLorebook(rawBook: unknown): LorebookEntry[] {
  if (!rawBook || typeof rawBook !== 'object') return [];
  const book = rawBook as Record<string, unknown>;
  const rawEntries = Array.isArray(book.entries)
    ? book.entries
    : book.entries && typeof book.entries === 'object'
    ? Object.values(book.entries as Record<string, unknown>)
    : [];

  const now = Date.now();
  const entries: LorebookEntry[] = [];
  for (const item of rawEntries.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const content =
      typeof rec.content === 'string' ? rec.content.trim().slice(0, 600) : '';
    if (!content) continue;
    const keysRaw = Array.isArray(rec.keys)
      ? rec.keys
      : Array.isArray(rec.keywords)
      ? rec.keywords
      : typeof rec.key === 'string'
      ? [rec.key]
      : [];
    const keywords = normalizeKeywordsInput(keysRaw.map(String));
    const title =
      (typeof rec.comment === 'string' && rec.comment.trim()) ||
      (typeof rec.name === 'string' && rec.name.trim()) ||
      (keywords[0] ? `世界书·${keywords[0]}` : '导入的世界观设定');
    entries.push({
      id: `lore-st-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.slice(0, 48),
      keywords: keywords.length > 0 ? keywords : ['设定'],
      content,
      enabled: rec.enabled !== false && rec.disable !== true,
      updatedAt: now,
    });
  }
  return entries;
}

export function parseSillyTavernOrNativeJson(
  rawJson: string,
  options?: { avatarUrlOverride?: string; sourceFormat?: 'sillytavern-json' | 'sillytavern-png' }
): ImportedCharacterBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('角色卡 JSON 解析失败，请确认文件格式有效。');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('角色卡数据格式无效。');
  }

  const root = parsed as Record<string, unknown>;

  // Case A: Native medstudy-character-card JSON
  if (root.type === 'medstudy-character-card' || root.character) {
    const data =
      root.character && typeof root.character === 'object'
        ? (root.character as Record<string, unknown>)
        : root;
    const name = typeof data.name === 'string' ? data.name.trim().slice(0, 24) : '';
    const systemPrompt =
      typeof data.systemPrompt === 'string' ? data.systemPrompt.trim().slice(0, 1500) : '';
    if (!name || !systemPrompt) {
      throw new Error('原生角色卡缺少名称或人设提示词。');
    }
    const pickSafeUrl = (val: unknown): string =>
      typeof val === 'string' && isSafeCardAvatarUrl(val) ? val.trim() : '';
    const { greeting, greetings } = sanitizeGreetingsList(
      data.greeting,
      data.greetings,
      `你好，我是${name}！`
    );
    const now = Date.now();
    const wrongReactionStyle: WrongReactionStyle =
      data.wrongReactionStyle === 'laugh' ||
      data.wrongReactionStyle === 'comfort' ||
      data.wrongReactionStyle === 'tsundere' ||
      data.wrongReactionStyle === 'strict'
        ? data.wrongReactionStyle
        : 'auto';

    return {
      sourceFormat: 'native',
      importedLorebookEntries: [],
      card: {
        id: `char-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        title:
          typeof data.title === 'string' && data.title.trim()
            ? data.title.trim().slice(0, 28)
            : '自定义伴学角色',
        avatarUrl: options?.avatarUrlOverride || pickSafeUrl(data.avatarUrl),
        paperDollUrl: pickSafeUrl(data.paperDollUrl) || undefined,
        appearancePromptNormal:
          typeof data.appearancePromptNormal === 'string' && data.appearancePromptNormal.trim()
            ? data.appearancePromptNormal.trim().slice(0, 1000)
            : undefined,
        appearancePromptChibi:
          typeof data.appearancePromptChibi === 'string' && data.appearancePromptChibi.trim()
            ? data.appearancePromptChibi.trim().slice(0, 1000)
            : undefined,
        spritePrompt:
          typeof data.spritePrompt === 'string' && data.spritePrompt.trim()
            ? data.spritePrompt.trim().slice(0, 1200)
            : undefined,
        spriteStyleLockNormal:
          typeof data.spriteStyleLockNormal === 'string' && data.spriteStyleLockNormal.trim()
            ? data.spriteStyleLockNormal.trim().slice(0, 800)
            : undefined,
        spriteStyleLockChibi:
          typeof data.spriteStyleLockChibi === 'string' && data.spriteStyleLockChibi.trim()
            ? data.spriteStyleLockChibi.trim().slice(0, 800)
            : undefined,
        wrongReactionStyle,
        live2dModelId:
          typeof data.live2dModelId === 'string' && data.live2dModelId.trim()
            ? data.live2dModelId.trim().slice(0, 64)
            : undefined,
        systemPrompt,
        intimacyStagePrompts: sanitizeCardStagePrompts(data.intimacyStagePrompts),
        greeting,
        greetings,
        isBuiltin: false,
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  // Case B: SillyTavern V2 (`spec === 'chara_card_v2'` with `.data`) or V1 root fields
  const stData =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root;

  const rawName =
    (typeof stData.name === 'string' && stData.name.trim()) ||
    (typeof root.name === 'string' && root.name.trim()) ||
    '';
  const name = rawName.slice(0, 24);
  if (!name) {
    throw new Error('角色卡缺少角色名称（name），请检查文件是否为 SillyTavern V1/V2 格式。');
  }

  const description =
    typeof stData.description === 'string' ? stData.description.trim() : '';
  const personality =
    typeof stData.personality === 'string' ? stData.personality.trim() : '';
  const scenario =
    typeof stData.scenario === 'string' ? stData.scenario.trim() : '';
  const customSys =
    typeof stData.system_prompt === 'string'
      ? stData.system_prompt.trim()
      : typeof stData.systemPrompt === 'string'
      ? stData.systemPrompt.trim()
      : '';

  const promptBlocks: string[] = [];
  if (customSys) promptBlocks.push(customSys);
  if (description) promptBlocks.push(`角色设定：${description}`);
  if (personality) promptBlocks.push(`性格特点：${personality}`);
  if (scenario) promptBlocks.push(`场景背景：${scenario}`);

  const mergedSystemPrompt = (
    promptBlocks.join('\n\n') || `你是「${name}」，请始终贴合角色性格陪伴用户聊天与学习。`
  )
    .replace(/\{\{char\}\}/gi, name)
    .slice(0, 1500);

  const firstMesRaw =
    typeof stData.first_mes === 'string'
      ? stData.first_mes.replace(/\{\{char\}\}/gi, name)
      : typeof stData.greeting === 'string'
      ? stData.greeting
      : '';
  const altGreetingsRaw = Array.isArray(stData.alternate_greetings)
    ? stData.alternate_greetings.map((g) =>
        typeof g === 'string' ? g.replace(/\{\{char\}\}/gi, name) : g
      )
    : stData.greetings;

  const { greeting, greetings } = sanitizeGreetingsList(
    firstMesRaw,
    altGreetingsRaw,
    `你好，我是${name}，很高兴见到你！`
  );

  const creatorNotesTitle =
    (Array.isArray(stData.tags) && stData.tags.length > 0
      ? String(stData.tags.slice(0, 2).join(' · '))
      : '') || '酒馆导入角色';

  const importedLorebookEntries = extractSillyTavernLorebook(
    stData.character_book ?? root.character_book
  );

  const pickSafeUrl = (val: unknown): string =>
    typeof val === 'string' && isSafeCardAvatarUrl(val) ? val.trim() : '';

  const now = Date.now();
  return {
    sourceFormat: options?.sourceFormat ?? 'sillytavern-json',
    importedLorebookEntries,
    card: {
      id: `char-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      title: creatorNotesTitle.slice(0, 28) || '酒馆导入角色',
      avatarUrl: options?.avatarUrlOverride || pickSafeUrl(stData.avatar),
      wrongReactionStyle: 'auto',
      systemPrompt: mergedSystemPrompt,
      intimacyStagePrompts: sanitizeCardStagePrompts(undefined),
      greeting,
      greetings,
      isBuiltin: false,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function parseSillyTavernCardFile(
  file: File,
  compressAvatarFn?: (file: File) => Promise<string>
): Promise<ImportedCharacterBundle> {
  const lowerName = file.name.toLowerCase();
  const isPng =
    file.type === 'image/png' || lowerName.endsWith('.png');

  if (isPng) {
    const buffer = await file.arrayBuffer();
    const jsonStr = extractSillyTavernJsonFromPngBuffer(buffer);
    let avatarUrlOverride = '';
    if (compressAvatarFn) {
      try {
        avatarUrlOverride = await compressAvatarFn(file);
      } catch {
        avatarUrlOverride = '';
      }
    }
    return parseSillyTavernOrNativeJson(jsonStr, {
      avatarUrlOverride,
      sourceFormat: 'sillytavern-png',
    });
  }

  const rawText = await file.text();
  return parseSillyTavernOrNativeJson(rawText, {
    sourceFormat: 'sillytavern-json',
  });
}
