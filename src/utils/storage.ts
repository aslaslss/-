import type {
  AiProviderConfig,
  BuiltinGeminiModel,
  ChatMessage,
  OrbPosition,
  QuestionBank,
  UiTheme,
  UserPreferences,
  UserStudyState,
} from '../types/quiz';
import { CHAPTERS, QUESTIONS } from '../data/questions';
import {
  CLINICAL_CHAPTERS,
  CLINICAL_QUESTIONS,
} from '../data/clinicalMedicine';
import { EMPTY_STUDY_STATE } from './quizLogic';

const LEGACY_STUDY_KEY = 'medstats_study_state_v1';
const LEGACY_MIGRATED_FLAG = 'medstats_study_migrated_v2';
const BANK_STUDY_PREFIX = 'medstats_study_state_bank_';
const BANKS_STORE_KEY = 'medstats_banks_v2';
const PREFS_KEY = 'medstats_prefs_v1';
const CHAT_KEY = 'medstats_chat_v1';
const ORB_POS_KEY = 'medstats_orb_pos_v1';
const AI_CONFIG_KEY = 'medstats_ai_config_v1';
const AI_SESSION_KEY = 'medstats_ai_custom_key_session_v1';
export const GEMINI_MANUAL_API_KEY_KEY = 'gemini_manual_api_key_v1';
const SHOW_COMBO_ANIMATION_KEY = 'show_combo_animation_v1';
const SHOW_AFFINITY_TOAST_KEY = 'show_affinity_gain_toast_v1';

export const BUILTIN_BANK_ID = 'builtin-medstats';
export const BUILTIN_CLINICAL_BANK_ID = 'builtin-clinical-med';
export const BUILTIN_BANK_IDS: readonly string[] = [
  BUILTIN_CLINICAL_BANK_ID,
  BUILTIN_BANK_ID,
];
export const MIN_UI_SCALE = 0.6;
export const MAX_UI_SCALE = 1.2;

export interface BankStoreState {
  banks: QuestionBank[];
  activeBankId: string | null;
  builtinDeleted: boolean;
  deletedBuiltinIds?: string[];
}

export function isBuiltinBankId(bankId?: string | null): boolean {
  if (!bankId) return false;
  return BUILTIN_BANK_IDS.includes(bankId);
}

export function createClinicalMedicineBank(): QuestionBank {
  return {
    id: BUILTIN_CLINICAL_BANK_ID,
    name: '临床医学概论',
    description:
      '内置题库：涵盖诊断学基础、内科学、外科学、妇产科学、儿科学及急诊急救 141 道单选、多选与填空高频考点',
    isBuiltin: true,
    createdAt: 1700000100000,
    updatedAt: 1700000100000,
    chapters: CLINICAL_CHAPTERS,
    questions: CLINICAL_QUESTIONS,
  };
}

export function createBuiltinBank(): QuestionBank {
  return {
    id: BUILTIN_BANK_ID,
    name: '医学统计学（内置）',
    description: '原课程 PPT 客观题与期末高频名词解释、简答题及综合计算题',
    isBuiltin: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    chapters: CHAPTERS,
    questions: QUESTIONS,
  };
}

export function createBuiltinBanks(): QuestionBank[] {
  return [createClinicalMedicineBank(), createBuiltinBank()];
}

export function clampUiScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, value));
  return Math.round(clamped * 100) / 100;
}

export const MIN_MASCOT_SCALE = 0.7;
export const MAX_MASCOT_SCALE = 1.6;

export function clampMascotScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(MAX_MASCOT_SCALE, Math.max(MIN_MASCOT_SCALE, value));
  return Math.round(clamped * 100) / 100;
}

export const DEFAULT_WRONG_CLEAR_THRESHOLD = 3;

export function clampWrongClearThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WRONG_CLEAR_THRESHOLD;
  return Math.min(10, Math.max(1, Math.round(value)));
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'academic',
  shuffleMode: false,
  autoNextOnCorrect: false,
  uiScale: 1,
  liveAiComment: false,
  focusMode: false,
  examDate: '',
  examLabel: '医学专业考试',
  mascotViewMode: 'paper2d',
  mascotProportion: 'normal',
  mascotScale: 1,
  wrongClearThreshold: DEFAULT_WRONG_CLEAR_THRESHOLD,
  showComboAnimation: true,
  showAffinityToast: true,
};

export const DEFAULT_AI_CONFIG: AiProviderConfig = {
  provider: 'builtin',
  builtinModel: 'gemini-4-hydrogen',
  geminiApiKey: '',
  geminiCustomModel: '',
  geminiUseProxy: true,
  customBaseUrl: '',
  customApiKey: '',
  customModel: '',
  sessionOnlyKey: false,
};

const VALID_THEMES: UiTheme[] = [
  'academic',
  'sakura',
  'kuromi',
  'midnight',
  'butter',
];
const VALID_BUILTIN_MODELS: BuiltinGeminiModel[] = [
  'gemini-4-hydrogen',
  'gemini-4-helium',
  'gemini-2.5-pro',
  'gemini-3.1-flash-lite',
];

function parseStudyStateRaw(raw: string | null): UserStudyState {
  if (!raw) return EMPTY_STUDY_STATE;
  try {
    const parsed = JSON.parse(raw) as Partial<UserStudyState>;
    const dailyHistory: NonNullable<UserStudyState['dailyHistory']> = {};
    if (parsed.dailyHistory && typeof parsed.dailyHistory === 'object') {
      for (const [k, v] of Object.entries(parsed.dailyHistory)) {
        if (!v || typeof v !== 'object') continue;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
        const attempts =
          typeof v.attempts === 'number' && Number.isFinite(v.attempts)
            ? Math.max(0, Math.floor(v.attempts))
            : 0;
        const correct =
          typeof v.correct === 'number' && Number.isFinite(v.correct)
            ? Math.min(attempts, Math.max(0, Math.floor(v.correct)))
            : 0;
        const bestStreak =
          typeof v.bestStreak === 'number' && Number.isFinite(v.bestStreak)
            ? Math.max(0, Math.floor(v.bestStreak))
            : 0;
        if (attempts > 0) {
          dailyHistory[k] = { dateKey: k, attempts, correct, bestStreak };
        }
      }
    }
    return {
      progressById:
        parsed.progressById && typeof parsed.progressById === 'object'
          ? parsed.progressById
          : {},
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      examHistory: Array.isArray(parsed.examHistory) ? parsed.examHistory : [],
      lastQuestionId:
        typeof parsed.lastQuestionId === 'string' ? parsed.lastQuestionId : null,
      dailyHistory,
    };
  } catch {
    return EMPTY_STUDY_STATE;
  }
}

/**
 * One-time automatic migration: moves legacy `medstats_study_state_v1` progress,
 * wrong book, bookmarks, and exam history into the built-in bank's isolated key.
 */
export function migrateLegacyStudyStateIfNeeded(): void {
  try {
    if (window.localStorage.getItem(LEGACY_MIGRATED_FLAG) === '1') return;
    const legacyRaw = window.localStorage.getItem(LEGACY_STUDY_KEY);
    const builtinKey = `${BANK_STUDY_PREFIX}${BUILTIN_BANK_ID}`;
    const existingBuiltinRaw = window.localStorage.getItem(builtinKey);
    if (legacyRaw && !existingBuiltinRaw) {
      const parsed = parseStudyStateRaw(legacyRaw);
      window.localStorage.setItem(builtinKey, JSON.stringify(parsed));
    }
    window.localStorage.setItem(LEGACY_MIGRATED_FLAG, '1');
  } catch {
    // Ignore storage failures silently
  }
}

export function loadBankStore(): BankStoreState {
  migrateLegacyStudyStateIfNeeded();
  const builtinCatalog = createBuiltinBanks();
  const builtinById = new Map(builtinCatalog.map((b) => [b.id, b]));

  try {
    const raw = window.localStorage.getItem(BANKS_STORE_KEY);
    if (!raw) {
      return {
        banks: builtinCatalog,
        activeBankId: BUILTIN_CLINICAL_BANK_ID,
        builtinDeleted: false,
        deletedBuiltinIds: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<BankStoreState>;
    const legacyBuiltinDeleted = Boolean(parsed.builtinDeleted);
    const deletedSet = new Set<string>(
      Array.isArray(parsed.deletedBuiltinIds)
        ? parsed.deletedBuiltinIds.filter(
            (id): id is string => typeof id === 'string' && isBuiltinBankId(id)
          )
        : legacyBuiltinDeleted
        ? [BUILTIN_BANK_ID]
        : []
    );
    const rawBanks = Array.isArray(parsed.banks) ? parsed.banks : [];

    // Validate stored banks and refresh built-in bank content so updates take effect
    const validBanks: QuestionBank[] = [];
    const seenBuiltinIds = new Set<string>();
    for (const b of rawBanks) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string') continue;
      const freshBuiltin = builtinById.get(b.id);
      if (freshBuiltin || b.isBuiltin) {
        const resolvedBuiltin = freshBuiltin ?? createBuiltinBank();
        if (!deletedSet.has(resolvedBuiltin.id) && !seenBuiltinIds.has(resolvedBuiltin.id)) {
          seenBuiltinIds.add(resolvedBuiltin.id);
          validBanks.push({
            ...resolvedBuiltin,
            name:
              typeof b.name === 'string' && b.name.trim()
                ? b.name.trim()
                : resolvedBuiltin.name,
          });
        }
        continue;
      }
      if (
        typeof b.name === 'string' &&
        Array.isArray(b.chapters) &&
        Array.isArray(b.questions)
      ) {
        validBanks.push(b as QuestionBank);
      }
    }

    // Automatically inject any new/non-deleted built-in banks (e.g. 临床医学概论 for existing users)
    for (let i = builtinCatalog.length - 1; i >= 0; i -= 1) {
      const def = builtinCatalog[i];
      if (!deletedSet.has(def.id) && !seenBuiltinIds.has(def.id)) {
        seenBuiltinIds.add(def.id);
        validBanks.unshift(def);
      }
    }

    const activeBankId =
      typeof parsed.activeBankId === 'string' &&
      validBanks.some((b) => b.id === parsed.activeBankId)
        ? parsed.activeBankId
        : validBanks[0]?.id ?? null;

    const deletedBuiltinIds = Array.from(deletedSet);
    return {
      banks: validBanks,
      activeBankId,
      builtinDeleted: deletedBuiltinIds.length > 0,
      deletedBuiltinIds,
    };
  } catch {
    return {
      banks: builtinCatalog,
      activeBankId: BUILTIN_CLINICAL_BANK_ID,
      builtinDeleted: false,
      deletedBuiltinIds: [],
    };
  }
}

export function saveBankStore(store: BankStoreState): boolean {
  try {
    // Store lightweight metadata marker for builtin banks to avoid duplicating bundled questions in localStorage
    const serializable: BankStoreState = {
      ...store,
      deletedBuiltinIds: store.deletedBuiltinIds ?? [],
      banks: store.banks.map((b) =>
        isBuiltinBankId(b.id) || b.isBuiltin
          ? {
              ...b,
              chapters: [],
              questions: [],
            }
          : b
      ),
    };
    window.localStorage.setItem(BANKS_STORE_KEY, JSON.stringify(serializable));
    return true;
  } catch {
    return false;
  }
}

export function loadBankStudyState(bankId: string | null): UserStudyState {
  if (!bankId) return EMPTY_STUDY_STATE;
  migrateLegacyStudyStateIfNeeded();
  try {
    const raw = window.localStorage.getItem(`${BANK_STUDY_PREFIX}${bankId}`);
    return parseStudyStateRaw(raw);
  } catch {
    return EMPTY_STUDY_STATE;
  }
}

export function saveBankStudyState(
  bankId: string | null,
  state: UserStudyState
): void {
  if (!bankId) return;
  try {
    window.localStorage.setItem(
      `${BANK_STUDY_PREFIX}${bankId}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota / private mode failures silently
  }
}

export function clearBankStudyState(bankId: string | null): void {
  if (!bankId) return;
  try {
    window.localStorage.removeItem(`${BANK_STUDY_PREFIX}${bankId}`);
  } catch {
    // Ignore
  }
}

export function deleteBankStudyState(bankId: string): void {
  clearBankStudyState(bankId);
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const examDate =
      typeof parsed.examDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.examDate.trim())
        ? parsed.examDate.trim()
        : '';
    const examLabel =
      typeof parsed.examLabel === 'string' && parsed.examLabel.trim()
        ? parsed.examLabel.trim().slice(0, 24)
        : '医学专业考试';
    const mascotViewMode =
      parsed.mascotViewMode === 'live2d'
        ? 'live2d'
        : parsed.mascotViewMode === 'glb'
        ? 'glb'
        : parsed.mascotViewMode === 'procedural3d'
        ? 'procedural3d'
        : 'paper2d';
    const mascotProportion =
      parsed.mascotProportion === 'chibi' ? 'chibi' : 'normal';
    const mascotScale =
      typeof parsed.mascotScale === 'number'
        ? clampMascotScale(parsed.mascotScale)
        : 1;
    const wrongClearThreshold =
      typeof parsed.wrongClearThreshold === 'number'
        ? clampWrongClearThreshold(parsed.wrongClearThreshold)
        : DEFAULT_WRONG_CLEAR_THRESHOLD;
    const rawComboFlag = window.localStorage.getItem(SHOW_COMBO_ANIMATION_KEY);
    const rawAffinityFlag = window.localStorage.getItem(SHOW_AFFINITY_TOAST_KEY);
    const showComboAnimation =
      typeof parsed.showComboAnimation === 'boolean'
        ? parsed.showComboAnimation
        : rawComboFlag === null
          ? true
          : rawComboFlag !== '0' && rawComboFlag !== 'false';
    const showAffinityToast =
      typeof parsed.showAffinityToast === 'boolean'
        ? parsed.showAffinityToast
        : rawAffinityFlag === null
          ? true
          : rawAffinityFlag !== '0' && rawAffinityFlag !== 'false';
    return {
      theme:
        parsed.theme && VALID_THEMES.includes(parsed.theme)
          ? parsed.theme
          : 'academic',
      shuffleMode: Boolean(parsed.shuffleMode),
      autoNextOnCorrect: Boolean(parsed.autoNextOnCorrect),
      uiScale:
        typeof parsed.uiScale === 'number'
          ? clampUiScale(parsed.uiScale)
          : 1,
      liveAiComment: Boolean(parsed.liveAiComment),
      focusMode: Boolean(parsed.focusMode),
      examDate,
      examLabel,
      mascotViewMode,
      mascotProportion,
      mascotScale,
      wrongClearThreshold,
      showComboAnimation,
      showAffinityToast,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    window.localStorage.setItem(
      SHOW_COMBO_ANIMATION_KEY,
      (prefs.showComboAnimation ?? true) ? '1' : '0'
    );
    window.localStorage.setItem(
      SHOW_AFFINITY_TOAST_KEY,
      (prefs.showAffinityToast ?? true) ? '1' : '0'
    );
  } catch {
    // Ignore storage failures silently
  }
}

export function loadAiProviderConfig(): AiProviderConfig {
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AiProviderConfig>) : {};
    const sessionOnlyKey = Boolean(parsed.sessionOnlyKey);
    const storedKey = sessionOnlyKey
      ? window.sessionStorage.getItem(AI_SESSION_KEY) ?? ''
      : typeof parsed.customApiKey === 'string'
      ? parsed.customApiKey
      : '';
    const manualGeminiKey =
      window.localStorage.getItem(GEMINI_MANUAL_API_KEY_KEY) ??
      (typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '');

    return {
      provider: parsed.provider === 'custom' ? 'custom' : 'builtin',
      builtinModel:
        parsed.builtinModel && VALID_BUILTIN_MODELS.includes(parsed.builtinModel)
          ? parsed.builtinModel
          : 'gemini-4-hydrogen',
      geminiApiKey: manualGeminiKey,
      geminiCustomModel:
        typeof parsed.geminiCustomModel === 'string'
          ? parsed.geminiCustomModel
          : '',
      geminiUseProxy:
        typeof parsed.geminiUseProxy === 'boolean'
          ? parsed.geminiUseProxy
          : true,
      customBaseUrl:
        typeof parsed.customBaseUrl === 'string' ? parsed.customBaseUrl : '',
      customApiKey: storedKey,
      customModel:
        typeof parsed.customModel === 'string' ? parsed.customModel : '',
      sessionOnlyKey,
    };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

export function saveAiProviderConfig(config: AiProviderConfig): void {
  try {
    const trimmedGeminiKey = (config.geminiApiKey ?? '').trim();
    if (trimmedGeminiKey) {
      window.localStorage.setItem(GEMINI_MANUAL_API_KEY_KEY, trimmedGeminiKey);
    } else {
      window.localStorage.removeItem(GEMINI_MANUAL_API_KEY_KEY);
    }

    // Keep geminiApiKey out of medstats_ai_config_v1 so gemini_manual_api_key_v1 is the single source of truth
    const sanitizedForConfig: AiProviderConfig = {
      ...config,
      geminiApiKey: '',
    };

    if (config.sessionOnlyKey) {
      window.sessionStorage.setItem(AI_SESSION_KEY, config.customApiKey);
      window.localStorage.setItem(
        AI_CONFIG_KEY,
        JSON.stringify({ ...sanitizedForConfig, customApiKey: '' })
      );
    } else {
      window.sessionStorage.removeItem(AI_SESSION_KEY);
      window.localStorage.setItem(
        AI_CONFIG_KEY,
        JSON.stringify(sanitizedForConfig)
      );
    }
  } catch {
    // Ignore storage failures silently
  }
}

export const CASUAL_CHATS_KEY = 'medstats_casual_chats_v1';

function sanitizeChatMessageList(raw: unknown, maxCount = 40): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is ChatMessage =>
        Boolean(m) &&
        typeof m === 'object' &&
        typeof (m as ChatMessage).id === 'string' &&
        ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'model') &&
        typeof (m as ChatMessage).text === 'string'
    )
    .slice(-maxCount);
}

export function loadChatMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeChatMessageList(parsed, 40);
  } catch {
    return [];
  }
}

export function saveChatMessages(messages: ChatMessage[]): void {
  const recent = messages.slice(-40);
  try {
    window.localStorage.setItem(CHAT_KEY, JSON.stringify(recent));
  } catch {
    // Quota fallback: strip inline thumbnail data URLs while preserving attachment names & text
    try {
      const stripped = recent.slice(-24).map((m) =>
        m.attachedImages
          ? {
              ...m,
              attachedImages: m.attachedImages.map((img) => ({
                name: img.name,
                thumbUrl: '',
              })),
            }
          : m
      );
      window.localStorage.setItem(CHAT_KEY, JSON.stringify(stripped));
    } catch {
      // Ignore storage quota failures silently
    }
  }
}

export function clearChatMessages(): void {
  try {
    window.localStorage.removeItem(CHAT_KEY);
  } catch {
    // Ignore
  }
}

export function loadAllCasualChatStreams(): Record<string, ChatMessage[]> {
  try {
    const raw = window.localStorage.getItem(CASUAL_CHATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, ChatMessage[]> = {};
    for (const [charId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!charId) continue;
      const sanitized = sanitizeChatMessageList(list, 40);
      if (sanitized.length > 0) {
        result[charId] = sanitized;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveAllCasualChatStreams(map: Record<string, ChatMessage[]>): void {
  const compact: Record<string, ChatMessage[]> = {};
  for (const [charId, list] of Object.entries(map)) {
    if (!charId || !Array.isArray(list) || list.length === 0) continue;
    compact[charId] = list.slice(-40);
  }
  try {
    window.localStorage.setItem(CASUAL_CHATS_KEY, JSON.stringify(compact));
  } catch {
    try {
      const stripped: Record<string, ChatMessage[]> = {};
      for (const [charId, list] of Object.entries(compact)) {
        stripped[charId] = list.slice(-20).map((m) =>
          m.attachedImages
            ? {
                ...m,
                attachedImages: m.attachedImages.map((img) => ({
                  name: img.name,
                  thumbUrl: '',
                })),
              }
            : m
        );
      }
      window.localStorage.setItem(CASUAL_CHATS_KEY, JSON.stringify(stripped));
    } catch {
      // Ignore storage quota failures silently
    }
  }
}

export function loadCasualChatMessages(characterId: string): ChatMessage[] {
  if (!characterId) return [];
  const all = loadAllCasualChatStreams();
  return all[characterId] ?? [];
}

export function saveCasualChatMessages(
  characterId: string,
  messages: ChatMessage[]
): void {
  if (!characterId) return;
  const all = loadAllCasualChatStreams();
  if (messages.length === 0) {
    delete all[characterId];
  } else {
    all[characterId] = messages.slice(-40);
  }
  saveAllCasualChatStreams(all);
}

export function clearCasualChatMessages(characterId: string): void {
  if (!characterId) return;
  const all = loadAllCasualChatStreams();
  delete all[characterId];
  saveAllCasualChatStreams(all);
}

export function loadOrbPosition(): OrbPosition | null {
  try {
    const raw = window.localStorage.getItem(ORB_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OrbPosition>;
    if (
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveOrbPosition(pos: OrbPosition): void {
  try {
    window.localStorage.setItem(ORB_POS_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage failures silently
  }
}
