export type QuestionType =
  | 'single'
  | 'multiple'
  | 'matching'
  | 'fill_blank'
  | 'term'
  | 'short'
  | 'case';

export type ChapterId = string;

export interface ChapterInfo {
  id: ChapterId;
  number: string;
  title: string;
  shortTitle: string;
  sourceFile: string;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface MatchingSubQuestion {
  id: string;
  stem: string;
  /** Single shared option key (e.g. 'A'~'E') */
  answer: string;
  explanation?: string;
}

export interface Question {
  id: string;
  order: number;
  chapterId: ChapterId;
  chapterLabel: string;
  type: QuestionType;
  stem: string;
  options?: QuestionOption[];
  /** Shared-options B1 matching sub-questions (type === 'matching' only) */
  subQuestions?: MatchingSubQuestion[];
  /** Correct option keys for single/multiple choice or ordered per-sub answers for matching; empty array for fill_blank/subjective/case questions */
  correctAnswers: string[];
  /** Accepted answers per blank for fill_blank questions: outer index = blank order, inner array = synonymous accepted answers */
  answers?: string[][];
  /** Concise standard answer summary displayed in answer key */
  answerSummary: string;
  /** Detailed step-by-step explanation */
  explanation: string;
  /** Core exam knowledge point */
  keyPoint: string;
  /** Optional common pitfall warning */
  pitfall?: string;
  /** Slide page or exam-module source reference */
  sourceSlide: string;
  /** Local asset path to original uploaded slide image (PPT questions only) */
  sourceImage?: string;
}

export interface QuestionBank {
  id: string;
  name: string;
  description?: string;
  isBuiltin?: boolean;
  createdAt: number;
  updatedAt: number;
  chapters: ChapterInfo[];
  questions: Question[];
}

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Raw base64 payload without data:... prefix */
  base64: string;
  /** Full data URL for local thumbnail rendering */
  previewUrl: string;
  sizeKB: number;
}

export interface ParsedDraftQuestion {
  id: string;
  type: QuestionType;
  chapterLabel: string;
  stem: string;
  options: QuestionOption[];
  subQuestions?: MatchingSubQuestion[];
  correctAnswers: string[];
  answers?: string[][];
  answerSummary: string;
  explanation: string;
  keyPoint: string;
  pitfall?: string;
  sourceSlide?: string;
  aiCompleted?: boolean;
  sourceNumber?: number;
}

export interface QuestionProgress {
  questionId: string;
  attempts: number;
  correctCount: number;
  wrongCount: number;
  lastCorrect: boolean;
  lastSelected: string[];
  /** True if currently in active wrong-question notebook (unmastered) */
  inWrongBook: boolean;
  /** Optional user note for calculation/case questions */
  userNote?: string;
  lastAnsweredAt: number;
  /** Timestamp of the most recent wrong answer (optional for legacy record compatibility) */
  lastWrongAt?: number;
  /** Timestamp when the question first entered (or re-entered) the wrong book */
  firstWrongAt?: number;
  /** True when the user archives a wrong question out of the active queue while retaining history */
  archived?: boolean;
  /** Timestamp when the wrong question was archived */
  archivedAt?: number;
  /** Consecutive/cumulative correct answers across all modes while in wrong book */
  wrongClearStreak?: number;
}

export interface CustomExamQueue {
  nonce: number;
  title: string;
  tagLabel: string;
  questionIds: string[];
  /** Optional direct question payloads (e.g. AI-generated temporary mock exam paper) */
  questions?: Question[];
  isWrongQueue?: boolean;
  isAiTempExam?: boolean;
}

export interface CustomPracticeSession {
  id: string;
  kind: 'weak_module' | 'ai_temp';
  title: string;
  subtitle?: string;
  questionIds?: string[];
  questions?: Question[];
}

export type AiTargetQuestionType =
  | 'single'
  | 'multiple'
  | 'matching'
  | 'term'
  | 'short'
  | 'case';

export type AiGenerateDifficulty = 'basic' | 'standard' | 'advanced';

export type AiGenerateSourceMode = 'wrong_weak' | 'chapters' | 'both';

export interface AiTargetedModalSeed {
  sourceMode?: AiGenerateSourceMode;
  focusTopic?: string;
  focusChapterId?: ChapterId;
  entryMode?: 'practice' | 'mock_exam';
}

export interface ExamRecord {
  id: string;
  createdAt: number;
  title: string;
  totalQuestions: number;
  correctQuestions: number;
  accuracy: number;
  durationSec: number;
  questionIds: string[];
}

export interface DailyStudyLog {
  dateKey: string; // YYYY-MM-DD local date
  attempts: number;
  correct: number;
  bestStreak: number;
}

export interface UserStudyState {
  progressById: Record<string, QuestionProgress>;
  bookmarks: string[];
  examHistory: ExamRecord[];
  lastQuestionId: string | null;
  dailyHistory?: Record<string, DailyStudyLog>;
}

export type ActiveTab = 'practice' | 'wrong' | 'bank' | 'progress';

export type UiTheme = 'academic' | 'sakura' | 'kuromi' | 'midnight' | 'butter';

export type PracticeLayoutMode = 'normal' | 'focus' | 'kaoshibao';

export type MascotViewMode = 'paper2d' | 'procedural3d' | 'live2d' | 'glb';
export type MascotProportion = 'normal' | 'chibi';

export interface UserPreferences {
  theme: UiTheme;
  shuffleMode: boolean;
  autoNextOnCorrect: boolean;
  /** Delay in ms before auto-advancing on correct answer (150 - 1500, default 280) */
  autoNextDelayMs?: number;
  /** Main workspace zoom scale (0.60 - 1.20, default 1) */
  uiScale: number;
  /** Independent question stem font size in px (14 - 28, default 17) */
  stemFontSize?: number;
  /** Independent option text font size in px (13 - 24, default 15) */
  optionFontSize?: number;
  /** Practice workspace layout mode: normal / focus / kaoshibao */
  practiceLayoutMode?: PracticeLayoutMode;
  /** Whether to display floating companion mascot in Kaoshibao mode (default false) */
  kaoshibaoShowMascot?: boolean;
  /** Floating real-time AI commentary after answering a question (default false to save quota) */
  liveAiComment: boolean;
  /** Focus practice mode: hides gamified / AI companion entertainment modules for distraction-free study */
  focusMode: boolean;
  /** Configurable target exam date (YYYY-MM-DD) for TopNav exam countdown */
  examDate?: string;
  /** Optional custom exam title for countdown popover */
  examLabel?: string;
  /** Floating companion rendering mode: 2D flat vs 3D figurine/GLB */
  mascotViewMode?: MascotViewMode;
  /** Floating companion proportion: normal vs chibi big-head figure */
  mascotProportion?: MascotProportion;
  /** Floating companion display scale multiplier (0.70 - 1.60, default 1.0) */
  mascotScale?: number;
  /** Number of correct answers (across all modes) required to auto-remove a question from the wrong book (0 = manual remove only, default 3) */
  wrongClearThreshold?: number;
  /** Whether to show flame Combo HUD & Fever burst animation when answering (default true) */
  showComboAnimation?: boolean;
  /** Whether to show left-edge mini affinity gain pill toast when gaining intimacy EXP (default true) */
  showAffinityToast?: boolean;
  /** Unified wrong-book sort order across Normal WrongBook, Kaoshibao Wrong-Book, and Practice drill (default 'order') */
  wrongSortBy?: 'order' | 'wrongCount' | 'recent';
  /** Unified wrong-book time filter (default 'all') */
  wrongTimeFilter?: 'all' | 'today' | '7d' | 'earlier';
  /** Unified wrong-book notes-only toggle (default false) */
  wrongOnlyWithNotes?: boolean;
  /** Unified wrong-book archive tab (default 'active') */
  wrongArchiveTab?: 'active' | 'archived';
}

export interface ChapterStat {
  chapter: ChapterInfo;
  total: number;
  practiced: number;
  mastered: number;
  wrongActive: number;
  accuracy: number;
  completionRate: number;
}

export interface OverallStats {
  totalQuestions: number;
  practicedCount: number;
  masteredCount: number;
  wrongActiveCount: number;
  bookmarkCount: number;
  totalAttempts: number;
  accuracy: number;
  completionRate: number;
}

export type ChatModelTier = 'standard' | 'fast';

export type SiteFreeGeminiModel =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-flash-lite';

export type BuiltinGeminiModel =
  | 'gemini-4-hydrogen'
  | 'gemini-4-helium'
  | 'gemini-2.5-pro'
  | 'gemini-3.1-flash-lite';

export type AiProviderMode = 'site_free' | 'builtin' | 'custom';

export interface AiProviderConfig {
  provider: AiProviderMode;
  /** Selected free model when provider === 'site_free' (default 'gemini-3.5-flash-lite') */
  siteFreeModel?: SiteFreeGeminiModel;
  builtinModel: BuiltinGeminiModel;
  /** Manual Google Gemini API Key stored in localStorage under gemini_manual_api_key_v1 */
  geminiApiKey?: string;
  /** Optional manually specified Gemini model ID to override preset card selection */
  geminiCustomModel?: string;
  /** Prefer same-origin Cloudflare Pages proxy (/api/gemini/...) with auto direct fallback (default true) */
  geminiUseProxy?: boolean;
  customBaseUrl: string;
  customApiKey: string;
  customModel: string;
  /** If true, customApiKey is saved only in sessionStorage and cleared on tab close */
  sessionOnlyKey: boolean;
}

export type ChatMode = 'normal' | 'feynman' | 'casual';

export type FeynmanGrade = 'S' | 'A' | 'B' | 'C';

export type ChatActionMode =
  | 'free'
  | 'analyze'
  | 'hint'
  | 'mnemonic'
  | 'diagnose'
  | 'variant'
  | 'formula'
  | 'report'
  | 'feynman_start'
  | 'feynman_eval'
  | 'live_comment'
  | 'bond_theater'
  | 'oath_message'
  | 'casual_continue';

export interface BattleReportSnapshot {
  bankName: string;
  practicedCount: number;
  totalQuestions: number;
  accuracy: number;
  wrongActiveCount: number;
  streak: number;
  dateLabel: string;
  characterName: string;
  characterTitle: string;
  characterAvatar: string;
  intimacyLevel: number;
  intimacyTitle: string;
  nickname?: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
}

export interface ChatMessageImageRef {
  name: string;
  /** Tiny thumbnail data URL safe for localStorage persistence */
  thumbUrl: string;
}

export interface ChatMessageFileRef {
  name: string;
  sizeBytes: number;
  truncated?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
  chatMode?: ChatMode;
  actionMode?: ChatActionMode;
  modelTier?: ChatModelTier;
  modelLabel?: string;
  feynmanGrade?: FeynmanGrade;
  reportSnapshot?: BattleReportSnapshot;
  attachedImages?: ChatMessageImageRef[];
  attachedFiles?: ChatMessageFileRef[];
  /** Alternate AI replies generated via Swipe / Regenerate */
  swipes?: string[];
  /** Active index inside swipes array */
  activeSwipeIndex?: number;
  /** Hidden mood cue emitted by AI and linked to companion animation */
  moodTag?: 'happy' | 'gentle' | 'shy' | 'angry' | 'cold';
  error?: string;
}

export type OrbDockedEdge = 'left' | 'right';

export interface OrbPosition {
  x: number;
  y: number;
  dockedEdge?: OrbDockedEdge | null;
}

export interface ActivePracticeContext {
  question: Question;
  submitted: boolean;
  selectedKeys: string[];
  lastResult: boolean | null;
  source?: 'practice' | 'wrong' | 'exam';
  wrongCount?: number;
}
