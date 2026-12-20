import type { FeynmanGrade } from './quiz';

export type WrongReactionStyle =
  | 'auto'
  | 'laugh'
  | 'comfort'
  | 'tsundere'
  | 'strict';

export type IntimacyStageKey = '1' | '2' | '3' | '4' | '5';

export type IntimacyStagePrompts = Record<IntimacyStageKey, string>;

export type CustomLive2dSourceType = 'url' | 'zip';

export interface CustomLive2dModelItem {
  id: string;
  name: string;
  sourceType: CustomLive2dSourceType;
  /** Normalized .model3.json / .model.json URL when sourceType === 'url' */
  customUrl?: string;
  /** Original filename when sourceType === 'zip' (binary Blob persisted in IndexedDB keyed by slot:${id}) */
  zipFileName?: string;
  zipSizeBytes?: number;
  zipIsCubism4?: boolean;
  /** Selected model JSON entry path inside a multi-model .zip archive */
  zipModelEntryPath?: string;
  /** Parsed binary MOC3 version (1..4 = Cubism 3~4.2, >=5 = Cubism 5+) */
  zipMoc3Version?: number | null;
  /** Human-readable generation badge e.g. 'Cubism 2.1' | 'Cubism 3~4 (MOC3 v4)' | 'Cubism 5 (MOC3 v5)' */
  zipGenerationLabel?: string;
  /** True when VTube Studio (.vtube.json) metadata was detected inside the package */
  zipHasVtubeConfig?: boolean;
  /** True for chibi / big-head models so silhouette centering frames properly */
  isChibi?: boolean;
  /** True for built-in Live2D presets shipped with the app */
  isBuiltin?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Live2dDiagnosticReport {
  cubismVersion: 'Cubism 4' | 'Cubism 2';
  moc3Version?: number | null;
  generationLabel?: string;
  isCubism5?: boolean;
  hasVtubeConfig?: boolean;
  injectedExpressionCount?: number;
  injectedMotionCount?: number;
  motionGroupCount: number;
  motionGroups: string[];
  nonIdleGroups: string[];
  expressionCount: number;
  expressionNames: string[];
  limbParamCount?: number;
  isChibiModel?: boolean;
  sourceLabel: string;
  summaryText: string;
}

export interface GlbClipMap {
  idle?: string;
  correct?: string;
  wrong?: string;
}

export interface GlbDiagnosticReport {
  source: 'procedural' | 'glb' | 'vrm';
  boneCount: number;
  animationCount: number;
  animationNames: string[];
  expressionCount?: number;
  expressionNames?: string[];
  strategy: 'procedural' | 'vrm_humanoid' | 'glb_mixer' | 'glb_bones' | 'glb_static';
  matchedBones: string[];
  summaryText: string;
  warningText?: string;
}

export type SpriteVariant = 'normal' | 'chibi';

/** 6 Differential Emotion & Micro-Animation Sprite States for 2D Paper Doll */
export type PaperSpriteState =
  | 'idle'
  | 'happy'
  | 'angry'
  | 'shy'
  | 'blink'
  | 'talk';

export const PAPER_SPRITE_STATE_LIST: readonly PaperSpriteState[] = [
  'idle',
  'happy',
  'angry',
  'shy',
  'blink',
  'talk',
] as const;

/** 9 Built-in Vector Paper Doll Props & Contextual Accessories */
export type PaperDollPropId =
  | 'sleepCap'
  | 'coffee'
  | 'sunglasses'
  | 'crown'
  | 'glasses'
  | 'stethoscope'
  | 'blackboard'
  | 'catEars'
  | 'headphones';

export const PAPER_DOLL_PROP_IDS: readonly PaperDollPropId[] = [
  'sleepCap',
  'coffee',
  'sunglasses',
  'crown',
  'glasses',
  'stethoscope',
  'blackboard',
  'catEars',
  'headphones',
] as const;

export type SpriteGenModelId =
  | 'gemini-nano-banana-2.1'
  | 'gemini-3.1-flash-lite-image'
  | 'gemini-2.5-flash-image'
  | 'imagen-3.0-generate-002';

export type SpriteGenPhase =
  | 'idle'
  | 'generating'
  | 'matting'
  | 'ready'
  | 'error';

export interface CharacterCard {
  id: string;
  name: string;
  title: string;
  avatarUrl: string;
  /** Optional legacy user-uploaded transparent PNG cutout (kept for backward compatibility) */
  paperDollUrl?: string;
  /** Single-source normal-proportion appearance & physique DNA (shared by Sprite & Avatar) */
  appearancePromptNormal?: string;
  /** Single-source 2-head chibi appearance & cute outfit DNA (used by Chibi Sprite) */
  appearancePromptChibi?: string;
  /** Editable character Subject/Pose Prompt for the in-app AI Sprite Generation Studio */
  spritePrompt?: string;
  /** Optional user-edited normal full-body global style & white-bg constraint suffix */
  spriteStyleLockNormal?: string;
  /** Optional user-edited chibi 2-head global style & white-bg constraint suffix */
  spriteStyleLockChibi?: string;
  /** True if a custom generated/uploaded normal sprite Blob is stored in IndexedDB */
  hasCustomNormalSprite?: boolean;
  /** True if a custom generated/uploaded chibi sprite Blob is stored in IndexedDB */
  hasCustomChibiSprite?: boolean;
  /** Optional deprecated fields retained for legacy JSON backward compatibility */
  correctAvatarUrl?: string;
  wrongAvatarUrl?: string;
  chibiAvatarUrl?: string;
  /** Optional override for floating mascot wrong-answer animation style ('auto' uses character persona) */
  wrongReactionStyle?: WrongReactionStyle;
  /** True if a local .vrm/.glb/.gltf binary model is persisted in IndexedDB for this character */
  hasGlbModel?: boolean;
  /** Original filename of the uploaded .vrm/.glb/.gltf 3D model */
  glbModelName?: string;
  /** Optional manual mapping of built-in .glb AnimationClips to idle/correct/wrong states */
  glbClipMap?: GlbClipMap;
  /** Bound custom Live2D model ID from the user's Live2D library */
  live2dModelId?: string;
  systemPrompt: string;
  /** Per-intimacy-level (Lv.1 - Lv.5) tone, address, and interaction guidance */
  intimacyStagePrompts?: IntimacyStagePrompts;
  greeting: string;
  /** SillyTavern-style multiple alternate greetings (greetings[0] mirrors greeting) */
  greetings?: string[];
  isBuiltin?: boolean;
  /** True only for the ephemeral fallback medical assistant used when all character cards are deleted */
  isFallback?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type CompanionChatMood = 'happy' | 'gentle' | 'shy' | 'angry' | 'cold';

export type TavernScenePresetId =
  | 'default'
  | 'study_room'
  | 'late_desk'
  | 'cafe'
  | 'rooftop'
  | 'custom';

export interface UserPersonaConfig {
  callMe: string;
  bio: string;
}

export interface LorebookEntry {
  id: string;
  title: string;
  keywords: string[];
  content: string;
  enabled: boolean;
  updatedAt: number;
}

export interface TavernStoreState {
  userPersona: UserPersonaConfig;
  lorebook: LorebookEntry[];
  activeSceneId: TavernScenePresetId;
  customSceneText: string;
}

export interface MascotReactionEvent {
  nonce: number;
  type: 'correct' | 'wrong';
  styleOverride?: WrongReactionStyle;
}

export interface LevelUpCelebrationData {
  nonce: number;
  character: CharacterCard;
  newLevel: IntimacyLevelInfo;
  privilegeText: string;
  congratsQuote: string;
}

export interface Lv2RecognitionNote {
  text: string;
  unlockedAt: number;
}

export interface TheaterTurn {
  role: 'user' | 'model';
  text: string;
}

export interface SavedTheaterRecord {
  id: string;
  topic: string;
  turns: TheaterTurn[];
  savedAt: number;
}

export interface Lv5OathCardRecord {
  serialNo: string;
  unlockedAt: number;
  message: string;
  isAiGenerated?: boolean;
}

export interface CharacterBondState {
  characterId: string;
  exp: number;
  /** Custom nickname unlocked at Lv.3 (>= 250 EXP) */
  nickname: string;
  /** Per-character Lv.2 first recognition short note */
  lv2Note?: Lv2RecognitionNote;
  /** Per-character Lv.4 saved secret bond theater dialogues */
  theaterHistory?: SavedTheaterRecord[];
  /** Per-character Lv.5 full-GPA oath commemorative card */
  oathCard?: Lv5OathCardRecord;
  /** Per-character Lv.5 custom tone/catchphrase tuning prompt */
  toneTweak?: string;
  /** Reserved per-character equipped title override */
  equippedTitle?: string;
  updatedAt: number;
}

export interface IntimacyLevelInfo {
  level: 1 | 2 | 3 | 4 | 5;
  title: string;
  minExp: number;
  nextExp: number | null;
  expInLevel: number;
  expNeededForNext: number;
  progressPct: number;
  isMax: boolean;
  nicknameUnlocked: boolean;
}

export interface DailyFortuneRecord {
  dateKey: string;
  luckLevel: '上上签' | '大吉' | '中吉' | '小吉';
  goodFor: string;
  avoid: string;
  blessing: string;
  drawnAt: number;
}

export type AchievementId =
  // Legacy 12 IDs (preserved for full backward compatibility)
  | 'first_blood'
  | 'streak_15'
  | 'wrong_slayer'
  | 'bank_clear'
  | 'night_owl'
  | 'stubborn_sample'
  | 'feynman_s3'
  | 'bond_lv2'
  | 'bond_lv5'
  | 'rogue_15'
  | 'paper_cns'
  | 'ranked_king'
  // Phase 2 expanded achievements
  | 'answered_100'
  | 'answered_500'
  | 'fill_blank_20'
  | 'exam_90'
  | 'exam_100'
  | 'bank_merge_1'
  | 'wrong_slayer_50'
  | 'bank_collector'
  | 'checkin_3'
  | 'checkin_7'
  | 'early_bird'
  | 'exam_sprint'
  | 'ai_ask_10'
  | 'ai_multimodal_1'
  | 'ai_multimodal_5';

export interface AchievementMetrics {
  totalAnswered: number;
  wrongClearedTotal: number;
  maxBankCompletionPct: number;
  lateNightTotal: number;
  stubbornClearedCount: number;
  feynmanSCount: number;
  rogueBestFloor: number;
  paperBestIF: number;
  paperCnsAchieved: boolean;
  rankedBestScore: number;
  rankedKingAchieved: boolean;
  // Phase 2 extended metrics (default 0 / '' on legacy saves)
  fillBlankCorrectTotal: number;
  examBestAccuracy: number;
  examPerfectCount: number;
  bankMergeCount: number;
  maxBankCount: number;
  studyStreakDays: number;
  lastStudyDateKey: string;
  earlyMorningTotal: number;
  examSprintCount: number;
  aiQuestionsAsked: number;
  aiMultimodalAsked: number;
}

export interface GameRecords {
  rogueBestFloor: number;
  rogueRuns: number;
  paperBestIF: number;
  paperBestRank: string;
  paperRuns: number;
  rankedBestScore: number;
  rankedBestRank: string;
  rankedRuns: number;
}

export interface CompanionStoreState {
  characters: CharacterCard[];
  activeCharacterId: string;
  /** Built-in character IDs explicitly deleted by the user so they never resurrect on reload */
  deletedBuiltinCardIds: string[];
  bondsByCharId: Record<string, CharacterBondState>;
  currentStreak: number;
  bestStreak: number;
  lateNightDateKey: string;
  lateNightCount: number;
  lateNightRewardedDateKey: string | null;
  dailyFortune: DailyFortuneRecord | null;
  /** Currently equipped global achievement title */
  equippedTitle: string;
  /** Unlocked achievement ID -> unlock timestamp */
  unlockedAchievements: Partial<Record<AchievementId, number>>;
  /** Global cross-bank achievement counters */
  metrics: AchievementMetrics;
  /** Best records for the 3 mini-games */
  gameRecords: GameRecords;
}

export interface CompanionToastItem {
  id: string;
  kind: 'exp' | 'levelup' | 'fever' | 'fortune' | 'night' | 'achievement';
  title: string;
  subtitle?: string;
}

export interface CompanionPromptContext {
  characterId: string;
  name: string;
  title: string;
  systemPrompt: string;
  /** Stage-specific tone/address/attitude prompt for the active intimacy level */
  stagePrompt?: string;
  intimacyLevel: 1 | 2 | 3 | 4 | 5;
  intimacyTitle: string;
  nickname: string;
  /** Equipped achievement title injected into AI context when present */
  equippedTitle?: string;
  /** Lv.5 unlocked extra tone/catchphrase tuning prompt */
  toneTweak?: string;
  streak: number;
  isFever: boolean;
  isLateNightCare: boolean;
  tripleWrongCount: number;
}

export interface LiveCommentBubbleData {
  id: string;
  text: string;
  isCorrect: boolean;
  questionOrder: number;
  characterName: string;
  isFallback?: boolean;
  createdAt: number;
}

export const FEYNMAN_GRADE_EXP: Record<FeynmanGrade, number> = {
  S: 25,
  A: 18,
  B: 12,
  C: 6,
};
