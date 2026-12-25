import {
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Award,
  BookOpen,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Flame,
  GraduationCap,
  Heart,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Minus,
  Moon,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stethoscope,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { computeMobileKeyboardViewport } from '../utils/mobileViewport';
import type {
  ActivePracticeContext,
  ActiveTab,
  AiProviderConfig,
  BattleReportSnapshot,
  ChapterInfo,
  ChatActionMode,
  ChatMessage,
  ChatMode,
  FeynmanGrade,
  MascotProportion,
  MascotViewMode,
  OrbDockedEdge,
  OrbPosition,
  Question,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import {
  FEYNMAN_GRADE_EXP,
  type CharacterBondState,
  type CharacterCard,
  type CompanionChatMood,
  type CompanionPromptContext,
  type IntimacyLevelInfo,
  type LiveCommentBubbleData,
  type LorebookEntry,
  type MascotReactionEvent,
  type TavernScenePresetId,
  type TavernStoreState,
  type WrongReactionStyle,
} from '../types/companion';
import {
  BUILTIN_GEMINI_MODELS,
  CASUAL_QUICK_ACTIONS,
  CHAT_QUICK_ACTIONS,
  CUSTOM_CHANNEL_PRESETS,
  ORB_DOCK_PULL_OUT_THRESHOLD_PX,
  ORB_EDGE_MARGIN_PX,
  SITE_FREE_GEMINI_MODELS,
  TAVERN_SCENE_PRESETS,
  buildQuestionContextPayload,
  buildStudySnapshot,
  clampDockedTabY,
  clampOrbPosition,
  evaluateOrbEdgeDrag,
  formatGeminiModelDisplayName,
  getDefaultOrbPosition,
  getLocalTimePeriodContext,
  getOrbBounds,
  getOrbHorizontalBleedPx,
  parseFeynmanGrade,
  resolveTavernSceneText,
  type QuickActionConfig,
} from '../utils/chatHelpers';
import {
  MISSING_GEMINI_KEY_ERROR,
  fetchGeminiAvailableModels,
  fetchPublicGeminiStatus,
  isGeminiKeyMissingError,
  isGeminiProviderMode,
  normalizeGeminiModelId,
  resolveEffectiveGeminiModel,
  resolveGeminiExecutionConfig,
  streamGeminiGenerateContent,
  testGeminiConnection,
  testSiteFreeGeminiConnection,
  type PublicGeminiStatusInfo,
} from '../utils/geminiClient';
import { buildChatSystemInstruction } from '../utils/aiPrompts';
import {
  isMilkFrogCharacter,
  isSafeAvatarUrl,
  resolveCharacterGreetings,
  resolveWrongReactionStyle,
} from '../utils/companionStore';
import {
  loadCharacterGlbModel,
  loadSlotLive2dZip,
} from '../utils/modelDb';
import {
  CUSTOM_LIVE2D_MODELS_EVENT,
  pickLive2dPatBubble,
  resolveLive2dModelForCharacter,
} from '../utils/live2dRuntime';
import {
  MAX_MASCOT_SCALE,
  MIN_MASCOT_SCALE,
  clampMascotScale,
  clearCasualChatMessages,
  clearChatMessages,
  loadCasualChatMessages,
  loadChatMessages,
  loadOrbPosition,
  saveCasualChatMessages,
  saveChatMessages,
  saveOrbPosition,
} from '../utils/storage';
import {
  MAX_CHAT_FILES,
  MAX_CHAT_IMAGES,
  buildPromptWithFileAttachments,
  compressChatImage,
  formatFileSize,
  readChatTextFile,
  type ChatFileAttachment,
  type ChatImageAttachment,
} from '../utils/chatAttachments';
import { BattleReportCard } from './BattleReportCard';
import { ChatMessageBody } from './ChatMessageBody';
import { Mascot3DPetCanvas } from './Mascot3DPetCanvas';
import { Live2DPetCanvas } from './Live2DPetCanvas';
import { AnimatedPaperDoll2D } from './AnimatedPaperDoll2D';
import { pinAiSnippetToQuestionNote } from '../utils/questionNotesStore';
import {
  TAVERN_UPDATED_EVENT,
  dispatchCompanionChatMood,
  extractLastMoodTag,
  loadTavernStore,
  mapChatMoodToReaction,
  matchLorebookEntries,
  normalizeKeywordsInput,
  saveTavernStore,
  stripMoodTags,
  stripStreamingMoodTag,
} from '../utils/tavernStore';
import { playPatHead } from '../utils/soundEngine';

let lastConsumedGlobalAutoActionNonce = 0;

export interface AiAutoActionRequest {
  nonce: number;
  action: 'mnemonic' | 'feynman_start';
}

interface AiTutorWidgetProps {
  theme: UiTheme;
  activeBankId: string | null;
  activeBankName: string;
  aiConfig: AiProviderConfig;
  onChangeAiConfig: (
    updater: AiProviderConfig | ((prev: AiProviderConfig) => AiProviderConfig)
  ) => void;
  openSettingsNonce: number;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  activeTab: ActiveTab;
  inExamMode: boolean;
  activePracticeContext: ActivePracticeContext | null;
  activeWrongContext: ActivePracticeContext | null;
  activeExamContext: ActivePracticeContext | null;
  wrongQuestions: Question[];
  openRequestNonce: number;
  openPrefillPrompt?: string;
  autoActionRequest: AiAutoActionRequest | null;
  onConsumeAutoActionRequest?: () => void;
  activeCharacter: CharacterCard;
  activeBond: CharacterBondState;
  intimacyLevelInfo: IntimacyLevelInfo;
  currentStreak: number;
  isFever: boolean;
  isLateNightCare: boolean;
  isStrictWarning?: boolean;
  companionPromptContext: CompanionPromptContext;
  liveAiComment: boolean;
  onToggleLiveAiComment: () => void;
  liveBubble: LiveCommentBubbleData | null;
  onDismissLiveBubble: () => void;
  equippedTitle: string;
  isGoldTitle: boolean;
  onOpenCharacterManager: () => void;
  onUpdateNickname: (nickname: string) => void;
  onAwardFeynmanGrade: (grade: FeynmanGrade) => void;
  onAiQuerySent?: (meta: { hasMultimodal: boolean }) => void;
  onSelectWrongQuestion: (questionId: string) => void;
  onGoPractice: () => void;
  mascotViewMode: MascotViewMode;
  mascotProportion: MascotProportion;
  mascotScale: number;
  onChangeMascotViewMode: (mode: MascotViewMode) => void;
  onChangeMascotProportion: (proportion: MascotProportion) => void;
  onChangeMascotScale: (scale: number) => void;
  mascotReaction: MascotReactionEvent | null;
  suspendLive2d?: boolean;
  hideFloatingOrb?: boolean;
}

const PET_WIDTH_DESKTOP = 104;
const PET_HEIGHT_DESKTOP = 116;
const PET_WIDTH_MOBILE = 86;
const PET_HEIGHT_MOBILE = 96;
const DRAG_THRESHOLD_PX = 6;

const DESKTOP_WINDOW_BREAKPOINT = 768;
const DEFAULT_DESKTOP_WIDTH = 400;
const DEFAULT_DESKTOP_HEIGHT = 600;
const DESKTOP_ASPECT_RATIO = DEFAULT_DESKTOP_WIDTH / DEFAULT_DESKTOP_HEIGHT; // 2 / 3
const MIN_DESKTOP_WIDTH = 340;
const DESKTOP_WINDOW_STORAGE_KEY = 'ai_tutor_window_rect_v1';

interface DesktopWindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';
type MobileSheetStop = 'half' | 'standard' | 'full';

const MOBILE_SHEET_STOP_RATIOS: Record<MobileSheetStop, number> = {
  half: 0.52,
  standard: 0.76,
  full: 0.92,
};

function getDesktopSizeBounds(vw: number, vh: number): {
  minW: number;
  maxW: number;
} {
  const maxByVw = vw * 0.9;
  const maxByVh = vh * 0.88 * DESKTOP_ASPECT_RATIO;
  const rawMaxW = Math.floor(Math.min(maxByVw, maxByVh));
  const minW = Math.min(MIN_DESKTOP_WIDTH, Math.max(260, rawMaxW));
  const maxW = Math.max(minW, rawMaxW);
  return { minW, maxW };
}

function clampDesktopWindowRect(
  rect: DesktopWindowRect,
  vw: number,
  vh: number
): DesktopWindowRect {
  const { minW, maxW } = getDesktopSizeBounds(vw, vh);
  const width = Math.round(Math.min(maxW, Math.max(minW, rect.width)));
  const height = Math.round(width / DESKTOP_ASPECT_RATIO);
  const minX = Math.min(8, Math.max(0, vw - width));
  const maxX = Math.max(minX, vw - width - 8);
  const minY = 8;
  // Ensure the top title bar always remains within the visible viewport
  const maxY = Math.max(minY, vh - Math.min(height, 64) - 8);
  const x = Math.round(Math.min(maxX, Math.max(minX, rect.x)));
  const y = Math.round(Math.min(maxY, Math.max(minY, rect.y)));
  return { x, y, width, height };
}

function getDefaultDesktopWindowRect(
  vw: number,
  vh: number
): DesktopWindowRect {
  const { minW, maxW } = getDesktopSizeBounds(vw, vh);
  const width = Math.round(
    Math.min(maxW, Math.max(minW, DEFAULT_DESKTOP_WIDTH))
  );
  const height = Math.round(width / DESKTOP_ASPECT_RATIO);
  const x = Math.max(12, vw - width - 20);
  const y = Math.max(12, vh - height - 20);
  return clampDesktopWindowRect({ x, y, width, height }, vw, vh);
}

function loadDesktopWindowRect(
  vw: number,
  vh: number
): DesktopWindowRect {
  if (typeof window === 'undefined') {
    return {
      x: 24,
      y: 24,
      width: DEFAULT_DESKTOP_WIDTH,
      height: DEFAULT_DESKTOP_HEIGHT,
    };
  }
  try {
    const raw = window.localStorage.getItem(DESKTOP_WINDOW_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesktopWindowRect>;
      if (
        typeof parsed.x === 'number' &&
        Number.isFinite(parsed.x) &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.y) &&
        typeof parsed.width === 'number' &&
        Number.isFinite(parsed.width)
      ) {
        const width = parsed.width;
        const height = Math.round(width / DESKTOP_ASPECT_RATIO);
        return clampDesktopWindowRect(
          { x: parsed.x, y: parsed.y, width, height },
          vw,
          vh
        );
      }
    }
  } catch {
    // Ignore storage read failure
  }
  return getDefaultDesktopWindowRect(vw, vh);
}

function saveDesktopWindowRect(rect: DesktopWindowRect): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DESKTOP_WINDOW_STORAGE_KEY,
      JSON.stringify(rect)
    );
  } catch {
    // Ignore storage write failure
  }
}

function isInteractiveHeaderTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, input, select, textarea, [role="button"], [data-no-drag="true"]'
    )
  );
}

function getPetDimensions(scale = 1): { w: number; h: number } {
  const safeScale = clampMascotScale(scale);
  if (typeof window !== 'undefined' && window.innerWidth < 640) {
    return {
      w: Math.round(PET_WIDTH_MOBILE * safeScale),
      h: Math.round(PET_HEIGHT_MOBILE * safeScale),
    };
  }
  return {
    w: Math.round(PET_WIDTH_DESKTOP * safeScale),
    h: Math.round(PET_HEIGHT_DESKTOP * safeScale),
  };
}

function getActionIcon(id: QuickActionConfig['id']) {
  switch (id) {
    case 'analyze':
      return BookOpen;
    case 'hint':
      return Lightbulb;
    case 'mnemonic':
      return Wand2;
    case 'diagnose':
      return Stethoscope;
    case 'variant':
      return Sparkles;
    case 'formula':
      return Calculator;
    case 'report':
      return ScrollText;
  }
}

function getShortModelLabel(cfg: AiProviderConfig): string {
  if (cfg.provider === 'site_free') {
    return cfg.siteFreeModel === 'gemini-3.1-flash-lite'
      ? '3.1 FL · 公共池'
      : '3.5 FL · 公共池';
  }
  if (cfg.provider === 'custom') {
    const name = cfg.customModel.trim();
    if (!name) return '自定义模型';
    const short = name.includes('/') ? name.split('/').pop() ?? name : name;
    return short.length > 14 ? `${short.slice(0, 13)}…` : short;
  }
  const override = (cfg.geminiCustomModel ?? '').trim().replace(/^models\//i, '');
  if (override) {
    return override.length > 14 ? `${override.slice(0, 13)}…` : override;
  }
  switch (cfg.builtinModel) {
    case 'gemini-4-helium':
      return 'Helium';
    case 'gemini-2.5-pro':
      return '2.5 Pro';
    case 'gemini-3.1-flash-lite':
      return 'Flash Lite';
    default:
      return 'Hydrogen';
  }
}

function resolvePinActionLabel(msg: ChatMessage): string {
  if (
    msg.chatMode === 'feynman' ||
    msg.actionMode === 'feynman_start' ||
    msg.actionMode === 'feynman_eval'
  ) {
    return '反向拷打';
  }
  switch (msg.actionMode) {
    case 'mnemonic':
      return '魔性口诀';
    case 'analyze':
      return '深度精讲';
    case 'hint':
      return '思路点拨';
    case 'diagnose':
      return '错因诊断';
    case 'variant':
      return '变形考法';
    case 'formula':
      return '公式推演';
    default:
      return 'AI 精讲';
  }
}

export function AiTutorWidget({
  theme,
  activeBankId,
  activeBankName,
  aiConfig,
  onChangeAiConfig,
  openSettingsNonce,
  chapters,
  allQuestions,
  studyState,
  activeTab,
  inExamMode,
  activePracticeContext,
  activeWrongContext,
  activeExamContext,
  wrongQuestions,
  openRequestNonce,
  openPrefillPrompt,
  autoActionRequest,
  onConsumeAutoActionRequest,
  activeCharacter,
  activeBond,
  intimacyLevelInfo,
  currentStreak,
  isFever,
  isLateNightCare,
  isStrictWarning = false,
  companionPromptContext,
  liveAiComment,
  onToggleLiveAiComment,
  liveBubble,
  onDismissLiveBubble,
  equippedTitle,
  isGoldTitle,
  onOpenCharacterManager,
  onUpdateNickname,
  onAwardFeynmanGrade,
  onAiQuerySent,
  onSelectWrongQuestion,
  onGoPractice,
  mascotViewMode,
  mascotProportion,
  mascotScale,
  onChangeMascotViewMode,
  onChangeMascotProportion,
  onChangeMascotScale,
  mascotReaction,
  suspendLive2d = false,
  hideFloatingOrb = false,
}: AiTutorWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTavernPanel, setShowTavernPanel] = useState(false);
  const [showIntimacyDetail, setShowIntimacyDetail] = useState(false);
  const [chatMode, setChatMode] = useState<ChatMode>('normal');
  const [nicknameDraft, setNicknameDraft] = useState(activeBond.nickname);
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [pinnedMsgKeys, setPinnedMsgKeys] = useState<Record<string, boolean>>({});
  const [pinToast, setPinToast] = useState<string | null>(null);
  const pinToastTimerRef = useRef<number | null>(null);

  // Tavern persona, lorebook, scene & multi-greeting state
  const [tavernStore, setTavernStore] = useState<TavernStoreState>(() =>
    loadTavernStore()
  );
  const [personaCallMeDraft, setPersonaCallMeDraft] = useState(
    () => loadTavernStore().userPersona.callMe || activeBond.nickname || ''
  );
  const [personaBioDraft, setPersonaBioDraft] = useState(
    () => loadTavernStore().userPersona.bio || ''
  );
  const [personaSaved, setPersonaSaved] = useState(false);
  const [loreFormOpen, setLoreFormOpen] = useState(false);
  const [loreEditingId, setLoreEditingId] = useState<string | null>(null);
  const [loreTitleDraft, setLoreTitleDraft] = useState('');
  const [loreKeywordsDraft, setLoreKeywordsDraft] = useState('');
  const [loreContentDraft, setLoreContentDraft] = useState('');
  const [greetingIdx, setGreetingIdx] = useState(0);

  // Inline message editing & swipe/continue reaction state
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [chatMoodReaction, setChatMoodReaction] = useState<{
    mood: CompanionChatMood;
    type: 'correct' | 'wrong';
    styleOverride: WrongReactionStyle;
    label: string;
    nonce: number;
  } | null>(null);
  const chatMoodTimerRef = useRef<number | null>(null);

  // Multimodal attachment composer state (+ menu: images & text/docx files)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<ChatFileAttachment[]>([]);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachNotice, setAttachNotice] = useState<{
    type: 'info' | 'err';
    text: string;
  } | null>(null);
  const attachMenuRef = useRef<HTMLDivElement | null>(null);
  const chatImageInputRef = useRef<HTMLInputElement | null>(null);
  const chatFileInputRef = useRef<HTMLInputElement | null>(null);

  const [qaMessages, setQaMessages] = useState<ChatMessage[]>(() =>
    loadChatMessages()
  );
  const [casualMessages, setCasualMessages] = useState<ChatMessage[]>(() =>
    loadCasualChatMessages(activeCharacter.id)
  );
  const messages = chatMode === 'casual' ? casualMessages : qaMessages;
  const activeCharIdRef = useRef(activeCharacter.id);
  activeCharIdRef.current = activeCharacter.id;
  const qaMessagesRef = useRef(qaMessages);
  qaMessagesRef.current = qaMessages;
  const casualMessagesRef = useRef(casualMessages);
  casualMessagesRef.current = casualMessages;

  const [inputText, setInputText] = useState('');
  const inputTextRef = useRef(inputText);
  inputTextRef.current = inputText;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const pendingDefaultPromptRef = useRef<string | null>(null);
  const setAiConfig = onChangeAiConfig;
  const [showCustomKey, setShowCustomKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const geminiKeyInputRef = useRef<HTMLInputElement | null>(null);
  const [testingSiteFreeConn, setTestingSiteFreeConn] = useState(false);
  const [siteFreeFeedback, setSiteFreeFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [publicPoolStatus, setPublicPoolStatus] =
    useState<PublicGeminiStatusInfo | null>(null);
  const [loadingPublicPoolStatus, setLoadingPublicPoolStatus] = useState(false);
  const [liveCommentPoolHint, setLiveCommentPoolHint] = useState<string | null>(
    null
  );
  const [testingGeminiConn, setTestingGeminiConn] = useState(false);
  const [fetchingGeminiModels, setFetchingGeminiModels] = useState(false);
  const [geminiAvailableModels, setGeminiAvailableModels] = useState<string[]>([]);
  const [geminiFeedback, setGeminiFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsFeedback, setModelsFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [attachQuestion, setAttachQuestion] = useState(true);
  const [isStreaming, setIsStreaming] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

  // 3D IndexedDB .glb + Live2D .zip blobs, fallback toast, double-click pat & reaction state
  const [glbBlob, setGlbBlob] = useState<Blob | null>(null);
  const [glbFailed, setGlbFailed] = useState(false);
  const [live2dZipBlob, setLive2dZipBlob] = useState<Blob | null>(null);
  const [live2dFallbackKey, setLive2dFallbackKey] = useState<string | null>(
    null
  );
  const [live2dToast, setLive2dToast] = useState<string | null>(null);
  const [patNonce, setPatNonce] = useState(0);
  const [patBubble, setPatBubble] = useState<{
    characterName: string;
    text: string;
  } | null>(null);

  const [activeReaction, setActiveReaction] = useState<
    'correct' | 'wrong' | null
  >(null);
  const [dropNonce, setDropNonce] = useState(0);
  const [dragVelocity, setDragVelocity] = useState({ vx: 0, vy: 0 });
  const [slotOverridesRev, setSlotOverridesRev] = useState(0);
  const [petDims, setPetDims] = useState<{ w: number; h: number }>(() =>
    getPetDimensions(mascotScale)
  );

  // Responsive viewport & soft keyboard state for Desktop floating window vs Mobile 3-stop sheet
  const [viewportSize, setViewportSize] = useState<{ vw: number; vh: number }>(
    () => ({
      vw: typeof window !== 'undefined' ? window.innerWidth : 1024,
      vh: typeof window !== 'undefined' ? window.innerHeight : 768,
    })
  );
  const isDesktopWindow = viewportSize.vw >= DESKTOP_WINDOW_BREAKPOINT;
  useBodyScrollLock(isOpen && !isDesktopWindow);

  const [desktopRect, setDesktopRect] = useState<DesktopWindowRect>(() =>
    typeof window !== 'undefined'
      ? loadDesktopWindowRect(window.innerWidth, window.innerHeight)
      : {
          x: 24,
          y: 24,
          width: DEFAULT_DESKTOP_WIDTH,
          height: DEFAULT_DESKTOP_HEIGHT,
        }
  );
  const desktopRectRef = useRef<DesktopWindowRect>(desktopRect);
  desktopRectRef.current = desktopRect;

  const [isWindowMoving, setIsWindowMoving] = useState(false);
  const [activeResizeCorner, setActiveResizeCorner] =
    useState<ResizeCorner | null>(null);

  const windowMoveRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const windowResizeRef = useRef<{
    pointerId: number;
    corner: ResizeCorner;
    anchorX: number;
    anchorY: number;
  } | null>(null);

  // Mobile 3-stop bottom sheet state (52% half / 76% standard / 92% full)
  const [mobileSheetStop, setMobileSheetStop] =
    useState<MobileSheetStop>('standard');
  const [mobileDragHeightPx, setMobileDragHeightPx] = useState<number | null>(
    null
  );
  const composerFocusedRef = useRef(false);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const baselineViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 768
  );
  const lastViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );
  const blurRecheckTimersRef = useRef<number[]>([]);
  const [visualViewportState, setVisualViewportState] = useState<{
    offsetTop: number;
    height: number | null;
    keyboardOpen: boolean;
  }>({
    offsetTop: 0,
    height: null,
    keyboardOpen: false,
  });

  const mobileSheetDragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeightPx: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  } | null>(null);

  // Draggable frameless pet position (persisted & clamped with true width/height + horizontal bleed)
  const initialSavedOrb = useMemo(
    () => (typeof window !== 'undefined' ? loadOrbPosition() : null),
    []
  );
  const [dockedEdge, setDockedEdge] = useState<OrbDockedEdge | null>(() => {
    const edge = initialSavedOrb?.dockedEdge;
    return edge === 'left' || edge === 'right' ? edge : null;
  });
  const dockedEdgeRef = useRef<OrbDockedEdge | null>(dockedEdge);
  dockedEdgeRef.current = dockedEdge;

  const [orbPos, setOrbPos] = useState<OrbPosition>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 24, dockedEdge: null };
    const dims = getPetDimensions(mascotScale);
    const bleed = getOrbHorizontalBleedPx(dims.w);
    const saved = initialSavedOrb;
    if (saved) {
      const edge =
        saved.dockedEdge === 'left' || saved.dockedEdge === 'right'
          ? saved.dockedEdge
          : null;
      if (edge) {
        const bounds = getOrbBounds(
          window.innerWidth,
          window.innerHeight,
          { width: dims.w, height: dims.h },
          ORB_EDGE_MARGIN_PX,
          8,
          bleed,
          8
        );
        return {
          x: edge === 'left' ? bounds.minX : bounds.maxX,
          y: clampDockedTabY(saved.y, window.innerHeight),
          dockedEdge: edge,
        };
      }
      return clampOrbPosition(
        { x: saved.x, y: saved.y, dockedEdge: null },
        window.innerWidth,
        window.innerHeight,
        { width: dims.w, height: dims.h },
        ORB_EDGE_MARGIN_PX,
        8,
        bleed,
        8
      );
    }
    return getDefaultOrbPosition(
      window.innerWidth,
      window.innerHeight,
      { width: dims.w, height: dims.h },
      12,
      bleed
    );
  });
  const [isDragging, setIsDragging] = useState(false);
  const [rubberOffsetX, setRubberOffsetX] = useState(0);
  const [edgeDockPreview, setEdgeDockPreview] = useState<OrbDockedEdge | null>(
    null
  );
  const edgeDockPreviewRef = useRef<OrbDockedEdge | null>(null);
  const [dockTabPullPx, setDockTabPullPx] = useState(0);

  const dockTabDragRef = useRef<{
    pointerId: number;
    edge: OrbDockedEdge;
    startClientX: number;
    startClientY: number;
    originY: number;
    movedVertically: boolean;
    pulledOut: boolean;
  } | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
    longPressed: boolean;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const orbPosRef = useRef<OrbPosition>(orbPos);
  orbPosRef.current = orbPos;

  const abortRef = useRef<AbortController | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const awardedGradesRef = useRef<Set<string>>(new Set());
  const handledAutoActionNonceRef = useRef<number>(0);
  const reactionTimerRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const patBubbleTimerRef = useRef<number | null>(null);
  const live2dToastTimerRef = useRef<number | null>(null);

  const resolvedLive2dModel = useMemo(
    () => resolveLive2dModelForCharacter(activeCharacter),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCharacter.live2dModelId, activeCharacter.id, slotOverridesRev]
  );

  const live2dSourceKey = `${activeCharacter.id}|${
    activeCharacter.live2dModelId ?? ''
  }|${resolvedLive2dModel?.sourceType ?? ''}|${
    resolvedLive2dModel?.zipFileName ?? ''
  }|${activeCharacter.updatedAt}|${slotOverridesRev}`;
  const isFrog = isMilkFrogCharacter(activeCharacter);
  const isLive2dFallbacked = live2dFallbackKey === live2dSourceKey;
  const shouldRenderLive2d =
    mascotViewMode === 'live2d' &&
    Boolean(resolvedLive2dModel) &&
    !isLive2dFallbacked;
  const shouldUseGlb =
    mascotViewMode === 'glb' && Boolean(glbBlob) && !glbFailed;
  const shouldRender3DCanvas =
    shouldUseGlb || (mascotViewMode === 'procedural3d' && isFrog);

  const closeAiDrawer = () => {
    if (
      pendingDefaultPromptRef.current !== null &&
      inputTextRef.current.trim() === pendingDefaultPromptRef.current
    ) {
      setInputText('');
    }
    pendingDefaultPromptRef.current = null;
    setMobileDragHeightPx(null);
    setIsOpen(false);
  };

  const handleLive2dFallback = (reason: string) => {
    setLive2dFallbackKey(live2dSourceKey);
    const fallbackLabel = isFrog ? '2D 纸片人' : '2D 纸片人';
    const msg =
      reason && reason.trim()
        ? `${reason}，已无感切回「${fallbackLabel}」`
        : `Live2D 资源加载超时，已自动切回「${fallbackLabel}」`;
    setLive2dToast(msg);
    if (live2dToastTimerRef.current !== null) {
      window.clearTimeout(live2dToastTimerRef.current);
    }
    live2dToastTimerRef.current = window.setTimeout(() => {
      live2dToastTimerRef.current = null;
      setLive2dToast(null);
    }, 5500);
  };

  // Reset avatar error state when switching or editing active character base avatar
  useEffect(() => {
    setAvatarBroken(false);
  }, [activeCharacter.avatarUrl]);

  // Load user-uploaded .glb/.gltf binary from IndexedDB whenever active character updates
  useEffect(() => {
    let cancelled = false;
    setGlbFailed(false);
    if (!activeCharacter.hasGlbModel) {
      setGlbBlob(null);
      return;
    }
    void loadCharacterGlbModel(activeCharacter.id)
      .then((record) => {
        if (!cancelled) {
          setGlbBlob(record?.blob ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGlbBlob(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeCharacter.id, activeCharacter.hasGlbModel, activeCharacter.updatedAt]);

  // Load offline Live2D .zip from IndexedDB for bound custom model
  useEffect(() => {
    let cancelled = false;
    if (resolvedLive2dModel?.sourceType === 'zip') {
      void loadSlotLive2dZip(resolvedLive2dModel.id)
        .then((record) => {
          if (!cancelled) {
            setLive2dZipBlob(record?.blob ?? null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLive2dZipBlob(null);
          }
        });
      return () => {
        cancelled = true;
      };
    }

    setLive2dZipBlob(null);
    return undefined;
  }, [
    resolvedLive2dModel?.id,
    resolvedLive2dModel?.sourceType,
    slotOverridesRev,
  ]);

  // Trigger timed companion reaction (multi-state 3D/Live2D choreography)
  useEffect(() => {
    if (reactionTimerRef.current !== null) {
      window.clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
    }
    if (!mascotReaction) {
      setActiveReaction(null);
      return;
    }
    setActiveReaction(mascotReaction.type);
    reactionTimerRef.current = window.setTimeout(() => {
      reactionTimerRef.current = null;
      setActiveReaction(null);
    }, 2700);
  }, [mascotReaction?.nonce, mascotReaction?.type]);

  useEffect(() => {
    return () => {
      if (reactionTimerRef.current !== null) {
        window.clearTimeout(reactionTimerRef.current);
      }
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
      if (patBubbleTimerRef.current !== null) {
        window.clearTimeout(patBubbleTimerRef.current);
      }
      if (live2dToastTimerRef.current !== null) {
        window.clearTimeout(live2dToastTimerRef.current);
      }
      if (chatMoodTimerRef.current !== null) {
        window.clearTimeout(chatMoodTimerRef.current);
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      blurRecheckTimersRef.current.forEach((id) => window.clearTimeout(id));
      blurRecheckTimersRef.current = [];
    };
  }, []);

  // Refresh when user custom Live2D library is updated in CharacterManagerModal
  useEffect(() => {
    const onCustomLive2dChanged = () => {
      setSlotOverridesRev((r) => r + 1);
      setLive2dFallbackKey(null);
    };
    window.addEventListener(CUSTOM_LIVE2D_MODELS_EVENT, onCustomLive2dChanged);
    return () => {
      window.removeEventListener(
        CUSTOM_LIVE2D_MODELS_EVENT,
        onCustomLive2dChanged
      );
    };
  }, []);

  // Sync Tavern store (User Persona, Lorebook, Scene) across modal imports & tabs
  useEffect(() => {
    const syncTavern = () => {
      const next = loadTavernStore();
      setTavernStore(next);
      if (next.userPersona.callMe) {
        setPersonaCallMeDraft(next.userPersona.callMe);
      }
      setPersonaBioDraft(next.userPersona.bio);
    };
    window.addEventListener(TAVERN_UPDATED_EVENT, syncTavern);
    return () => window.removeEventListener(TAVERN_UPDATED_EVENT, syncTavern);
  }, []);

  // Sync nickname draft, multi-greeting index, and per-character casual stream when switching character
  useEffect(() => {
    setNicknameDraft(activeBond.nickname);
    setNicknameSaved(false);
    setGreetingIdx(0);
    setEditingMsgId(null);
    setEditingMsgText('');
    setCasualMessages(loadCasualChatMessages(activeCharacter.id));
    if (!tavernStore.userPersona.callMe && activeBond.nickname) {
      setPersonaCallMeDraft(activeBond.nickname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCharacter.id, activeBond.nickname]);

  const prevOpenRequestNonceRef = useRef(openRequestNonce);
  const prevOpenSettingsNonceRef = useRef(openSettingsNonce);

  // Open drawer only when openRequestNonce strictly increments after mount (prevents remount after Focus Mode from auto-opening)
  useEffect(() => {
    if (openRequestNonce <= prevOpenRequestNonceRef.current) {
      prevOpenRequestNonceRef.current = openRequestNonce;
      return;
    }
    prevOpenRequestNonceRef.current = openRequestNonce;
    if (openRequestNonce > 0) {
      setIsOpen(true);
      setShowSettings(false);
      setShowTavernPanel(false);
      if (chatMode === 'casual') {
        setChatMode('normal');
      }
      setAttachQuestion(true);
      if (openPrefillPrompt && openPrefillPrompt.trim()) {
        const trimmedPrefill = openPrefillPrompt.trim();
        setInputText(trimmedPrefill);
        pendingDefaultPromptRef.current = trimmedPrefill;
      }
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 90);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequestNonce]);

  // Open drawer straight into settings only when openSettingsNonce strictly increments after mount
  useEffect(() => {
    if (openSettingsNonce <= prevOpenSettingsNonceRef.current) {
      prevOpenSettingsNonceRef.current = openSettingsNonce;
      return;
    }
    prevOpenSettingsNonceRef.current = openSettingsNonce;
    if (openSettingsNonce > 0) {
      setIsOpen(true);
      setShowSettings(true);
      setShowTavernPanel(false);
      if (aiConfig.provider === 'builtin' && !(aiConfig.geminiApiKey ?? '').trim()) {
        setGeminiFeedback({
          type: 'err',
          text: MISSING_GEMINI_KEY_ERROR,
        });
      }
      window.setTimeout(() => {
        if (aiConfig.provider === 'builtin') {
          geminiKeyInputRef.current?.focus();
        }
      }, 120);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSettingsNonce]);

  // Resolve currently linked question across Practice, WrongBook, and MockExam/Mini-Games views
  const currentLinkedContext: ActivePracticeContext | null = useMemo(() => {
    if (inExamMode) return activeExamContext;
    if (activeTab === 'practice') return activePracticeContext;
    if (activeTab === 'wrong') return activeWrongContext;
    return null;
  }, [
    inExamMode,
    activeExamContext,
    activeTab,
    activePracticeContext,
    activeWrongContext,
  ]);

  const hasLinkedQuestion = currentLinkedContext !== null;

  const studySnapshot = useMemo(
    () => buildStudySnapshot(chapters, allQuestions, studyState),
    [chapters, allQuestions, studyState]
  );

  // Persist QA & per-character casual streams whenever non-streaming messages update
  useEffect(() => {
    if (!isStreaming) {
      saveChatMessages(qaMessages);
    }
  }, [qaMessages, isStreaming]);

  useEffect(() => {
    if (!isStreaming) {
      saveCasualChatMessages(activeCharacter.id, casualMessages);
    }
  }, [casualMessages, activeCharacter.id, isStreaming]);

  const characterGreetings = useMemo(
    () => resolveCharacterGreetings(activeCharacter),
    [activeCharacter]
  );
  const safeGreetingIdx = Math.min(
    greetingIdx,
    Math.max(0, characterGreetings.length - 1)
  );
  const selectedGreeting =
    characterGreetings[safeGreetingIdx] ?? activeCharacter.greeting;

  const effectiveCompanionReaction = chatMoodReaction?.type ?? activeReaction;
  const effectiveCompanionReactionNonce = Math.max(
    mascotReaction?.nonce ?? 0,
    chatMoodReaction?.nonce ?? 0
  );
  const effectiveCompanionReactionStyle =
    chatMoodReaction?.styleOverride ??
    mascotReaction?.styleOverride ??
    activeCharacter.wrongReactionStyle ??
    'auto';

  // Keep frameless pet & desktop chat window clamped inside viewport on resize / orientation change
  useEffect(() => {
    const syncDimsAndClamp = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewportSize({ vw, vh });
      const dims = getPetDimensions(mascotScale);
      setPetDims(dims);
      const bleed = getOrbHorizontalBleedPx(dims.w);
      setOrbPos((prev) => {
        const edge = dockedEdgeRef.current;
        if (edge) {
          const bounds = getOrbBounds(
            vw,
            vh,
            { width: dims.w, height: dims.h },
            ORB_EDGE_MARGIN_PX,
            8,
            bleed,
            8
          );
          return {
            x: edge === 'left' ? bounds.minX : bounds.maxX,
            y: clampDockedTabY(prev.y, vh),
            dockedEdge: edge,
          };
        }
        return clampOrbPosition(
          prev,
          vw,
          vh,
          { width: dims.w, height: dims.h },
          ORB_EDGE_MARGIN_PX,
          8,
          bleed,
          8
        );
      });
      setDesktopRect((prev) => clampDesktopWindowRect(prev, vw, vh));
    };
    syncDimsAndClamp();
    window.addEventListener('resize', syncDimsAndClamp);
    return () => window.removeEventListener('resize', syncDimsAndClamp);
  }, [mascotScale]);

  const clearBlurRecheckTimers = useCallback(() => {
    blurRecheckTimersRef.current.forEach((id) => window.clearTimeout(id));
    blurRecheckTimersRef.current = [];
  }, []);

  // Mobile visualViewport soft-keyboard sync:
  // ONLY apply inline top/height when keyboardOverlap >= 140px (iOS Safari overlay keyboard).
  // When keyboardOverlap < 140px (Android browsers with bottom nav bar + interactive-widget=resizes-content),
  // NEVER write height: vv.height — leave outer wrapper as pure `fixed inset-0` so no bottom gap appears.
  const syncMobileVisualViewport = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const innerH = window.innerHeight;
    const vv = window.visualViewport;

    if (Math.abs(vw - lastViewportWidthRef.current) > 2) {
      lastViewportWidthRef.current = vw;
      baselineViewportHeightRef.current = Math.max(
        innerH,
        vv?.height ?? innerH
      );
    }

    if (!isOpenRef.current || vw >= DESKTOP_WINDOW_BREAKPOINT) {
      baselineViewportHeightRef.current = Math.max(
        innerH,
        vv?.height ?? innerH
      );
      setVisualViewportState((prev) =>
        prev.height === null && prev.offsetTop === 0 && !prev.keyboardOpen
          ? prev
          : { offsetTop: 0, height: null, keyboardOpen: false }
      );
      return;
    }

    const computed = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: innerH,
      visualViewportHeight: vv ? vv.height : null,
      visualViewportOffsetTop: vv ? vv.offsetTop : 0,
    });

    if (!computed.hasKeyboardOverlay || computed.height === null) {
      if (!composerFocusedRef.current && innerH >= baselineViewportHeightRef.current - 24) {
        baselineViewportHeightRef.current = Math.max(
          innerH,
          baselineViewportHeightRef.current
        );
      }
      setViewportSize((prev) =>
        prev.vw === vw && prev.vh === innerH ? prev : { vw, vh: innerH }
      );
      setVisualViewportState((prev) =>
        prev.height === null && prev.offsetTop === 0 && !prev.keyboardOpen
          ? prev
          : { offsetTop: 0, height: null, keyboardOpen: false }
      );
      return;
    }

    setVisualViewportState((prev) => {
      if (!prev.keyboardOpen) {
        window.setTimeout(() => {
          threadEndRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'end',
          });
        }, 60);
      }
      return {
        offsetTop: computed.offsetTop,
        height: computed.height,
        keyboardOpen: true,
      };
    });
  }, []);

  useEffect(() => {
    syncMobileVisualViewport();
    if (!isOpen || isDesktopWindow) {
      return;
    }

    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncMobileVisualViewport);
    vv?.addEventListener('scroll', syncMobileVisualViewport);
    window.addEventListener('resize', syncMobileVisualViewport);
    return () => {
      vv?.removeEventListener('resize', syncMobileVisualViewport);
      vv?.removeEventListener('scroll', syncMobileVisualViewport);
      window.removeEventListener('resize', syncMobileVisualViewport);
    };
  }, [isOpen, isDesktopWindow, syncMobileVisualViewport]);

  // Smoothly auto-resize bottom textarea height between 1 and 4 lines without clipping placeholder
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(104, Math.max(38, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [inputText, isOpen, showSettings, chatMode]);

  // Reset mobile sheet to standard (76%) stop whenever drawer opens fresh
  useEffect(() => {
    if (isOpen) {
      setMobileDragHeightPx(null);
      setMobileSheetStop((prev) => prev || 'standard');
    } else {
      composerFocusedRef.current = false;
      setIsComposerFocused(false);
      clearBlurRecheckTimers();
    }
  }, [isOpen, clearBlurRecheckTimers]);

  // Desktop Header Drag & Mobile Sheet Drag handlers
  const getCurrentMobileSheetHeightPx = () => {
    const baseVh =
      visualViewportState.height !== null && visualViewportState.height > 0
        ? visualViewportState.height
        : viewportSize.vh;
    if (mobileDragHeightPx !== null) {
      return Math.min(baseVh - 8, Math.max(220, mobileDragHeightPx));
    }
    const targetRatio = MOBILE_SHEET_STOP_RATIOS[mobileSheetStop];
    const referenceFullVh = Math.max(
      viewportSize.vh,
      baselineViewportHeightRef.current
    );
    return Math.round(
      Math.min(baseVh - 8, Math.max(240, referenceFullVh * targetRatio))
    );
  };

  const startMobileSheetDrag = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const currentH = getCurrentMobileSheetHeightPx();
    mobileSheetDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeightPx: currentH,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      moved: false,
    };
  };

  const moveMobileSheetDrag = (e: PointerEvent<HTMLElement>) => {
    const state = mobileSheetDragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const dy = e.clientY - state.startY;
    const now = performance.now();
    const dt = Math.max(1, now - state.lastTime);
    const vy = (e.clientY - state.lastY) / dt; // positive = dragging downward
    state.lastY = e.clientY;
    state.lastTime = now;
    state.velocityY = state.velocityY * 0.35 + vy * 0.65;

    if (!state.moved && Math.abs(dy) > 4) {
      state.moved = true;
    }
    if (state.moved) {
      const availH =
        visualViewportState.height !== null && visualViewportState.height > 0
          ? visualViewportState.height
          : viewportSize.vh;
      const maxH = Math.round(
        Math.min(availH - 8, viewportSize.vh * 0.94)
      );
      const nextH = Math.round(
        Math.min(maxH, Math.max(180, state.startHeightPx - dy))
      );
      setMobileDragHeightPx(nextH);
    }
  };

  const endMobileSheetDrag = (
    e: PointerEvent<HTMLElement>,
    allowTapCycle = false
  ) => {
    const state = mobileSheetDragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    mobileSheetDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!state.moved) {
      setMobileDragHeightPx(null);
      if (allowTapCycle) {
        setMobileSheetStop((prev) =>
          prev === 'half' ? 'standard' : prev === 'standard' ? 'full' : 'half'
        );
      }
      return;
    }

    const finalHeight =
      mobileDragHeightPx ?? state.startHeightPx - (e.clientY - state.startY);
    const ratio = finalHeight / Math.max(1, viewportSize.vh);
    const vy = state.velocityY; // px/ms, positive = downward

    setMobileDragHeightPx(null);

    // Close drawer if user flicks down fast or drags below 38% viewport height
    if ((vy > 0.65 && ratio < 0.68) || ratio < 0.38) {
      closeAiDrawer();
      return;
    }

    // Project ratio with velocity for natural snap to 52% / 76% / 92%
    const projectedRatio = ratio - vy * 0.16;
    const stops: MobileSheetStop[] = ['half', 'standard', 'full'];
    let bestStop: MobileSheetStop = 'standard';
    let bestDiff = Infinity;
    for (const st of stops) {
      const diff = Math.abs(projectedRatio - MOBILE_SHEET_STOP_RATIOS[st]);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestStop = st;
      }
    }
    setMobileSheetStop(bestStop);
  };

  const handleHeaderPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (isInteractiveHeaderTarget(e.target)) return;
    if (!isDesktopWindow) {
      startMobileSheetDrag(e);
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    windowMoveRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: desktopRectRef.current.x,
      originY: desktopRectRef.current.y,
    };
    setIsWindowMoving(true);
  };

  const handleHeaderPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!isDesktopWindow) {
      moveMobileSheetDrag(e);
      return;
    }
    const move = windowMoveRef.current;
    if (!move || move.pointerId !== e.pointerId) return;
    const dx = e.clientX - move.startX;
    const dy = e.clientY - move.startY;
    const next = clampDesktopWindowRect(
      {
        ...desktopRectRef.current,
        x: move.originX + dx,
        y: move.originY + dy,
      },
      window.innerWidth,
      window.innerHeight
    );
    setDesktopRect(next);
  };

  const handleHeaderPointerEnd = (e: PointerEvent<HTMLElement>) => {
    if (!isDesktopWindow) {
      endMobileSheetDrag(e, false);
      return;
    }
    const move = windowMoveRef.current;
    if (!move || move.pointerId !== e.pointerId) return;
    windowMoveRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsWindowMoving(false);
    saveDesktopWindowRect(desktopRectRef.current);
  };

  const handleHeaderDoubleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (!isDesktopWindow || isInteractiveHeaderTarget(e.target)) return;
    const resetRect = getDefaultDesktopWindowRect(
      window.innerWidth,
      window.innerHeight
    );
    setDesktopRect(resetRect);
    saveDesktopWindowRect(resetRect);
  };

  // Desktop 4-Corner Fixed Aspect-Ratio Resize Handlers (anchors opposite corner)
  const handleCornerResizePointerDown = (
    corner: ResizeCorner,
    e: PointerEvent<HTMLDivElement>
  ) => {
    if (!isDesktopWindow) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = desktopRectRef.current;
    const anchorX =
      corner === 'se' || corner === 'ne' ? r.x : r.x + r.width;
    const anchorY =
      corner === 'se' || corner === 'sw' ? r.y : r.y + r.height;
    windowResizeRef.current = {
      pointerId: e.pointerId,
      corner,
      anchorX,
      anchorY,
    };
    setActiveResizeCorner(corner);
  };

  const handleCornerResizePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = windowResizeRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const { corner, anchorX, anchorY } = state;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { minW, maxW: globalMaxW } = getDesktopSizeBounds(vw, vh);

    const rawW =
      corner === 'se' || corner === 'ne'
        ? e.clientX - anchorX
        : anchorX - e.clientX;
    const rawH =
      corner === 'se' || corner === 'sw'
        ? e.clientY - anchorY
        : anchorY - e.clientY;

    const candidateW = (rawW + rawH * DESKTOP_ASPECT_RATIO) / 2;

    // Respect viewport limits while keeping the opposite anchor vertex stationary
    const maxByAnchorX =
      corner === 'se' || corner === 'ne'
        ? vw - 8 - anchorX
        : anchorX - 8;
    const maxByAnchorY =
      corner === 'se' || corner === 'sw'
        ? (vh - 8 - anchorY) * DESKTOP_ASPECT_RATIO
        : (anchorY - 8) * DESKTOP_ASPECT_RATIO;

    const effectiveMaxW = Math.max(
      minW,
      Math.floor(Math.min(globalMaxW, maxByAnchorX, maxByAnchorY))
    );

    const nextW = Math.round(
      Math.min(effectiveMaxW, Math.max(minW, candidateW))
    );
    const nextH = Math.round(nextW / DESKTOP_ASPECT_RATIO);
    const nextX =
      corner === 'se' || corner === 'ne' ? anchorX : anchorX - nextW;
    const nextY =
      corner === 'se' || corner === 'sw' ? anchorY : anchorY - nextH;

    setDesktopRect({
      x: Math.round(nextX),
      y: Math.round(nextY),
      width: nextW,
      height: nextH,
    });
  };

  const handleCornerResizePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const state = windowResizeRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    windowResizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setActiveResizeCorner(null);
    saveDesktopWindowRect(desktopRectRef.current);
  };

  // Auto-scroll to latest message inside drawer
  useEffect(() => {
    if (isOpen && !showSettings && !showTavernPanel && !editingMsgId) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isOpen, showSettings, showTavernPanel, editingMsgId]);

  // Cleanup active SSE stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Close drawer with Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingMsgId) {
          setEditingMsgId(null);
          setEditingMsgText('');
        } else if (showSettings) {
          setShowSettings(false);
        } else if (showTavernPanel) {
          setShowTavernPanel(false);
        } else {
          closeAiDrawer();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showSettings, showTavernPanel, editingMsgId]);

  const expandFromDockedEdge = useCallback(
    (edge: OrbDockedEdge, anchorY?: number) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : viewportSize.vw;
      const vh = typeof window !== 'undefined' ? window.innerHeight : viewportSize.vh;
      const bleed = getOrbHorizontalBleedPx(petDims.w);
      const bounds = getOrbBounds(
        vw,
        vh,
        { width: petDims.w, height: petDims.h },
        ORB_EDGE_MARGIN_PX,
        8,
        bleed,
        8
      );
      const targetX = edge === 'left' ? bounds.minX : bounds.maxX;
      const baseY = anchorY ?? orbPosRef.current.y;
      const targetY = Math.round(
        Math.min(bounds.maxY, Math.max(bounds.minY, baseY))
      );
      const nextPos: OrbPosition = {
        x: targetX,
        y: targetY,
        dockedEdge: null,
      };
      dockedEdgeRef.current = null;
      setDockedEdge(null);
      setDockTabPullPx(0);
      setOrbPos(nextPos);
      orbPosRef.current = nextPos;
      saveOrbPosition(nextPos);
    },
    [petDims.w, petDims.h, viewportSize.vw, viewportSize.vh]
  );

  // Unified pointer drag + click + edge-dock handlers for full companion
  const handleOrbPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (dockedEdgeRef.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    edgeDockPreviewRef.current = null;
    setEdgeDockPreview(null);
    setRubberOffsetX(0);
    const state = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      originX: orbPosRef.current.x,
      originY: orbPosRef.current.y,
      moved: false,
      longPressed: false,
    };
    dragStateRef.current = state;
  };

  const handleOrbPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const vx = e.clientX - drag.lastClientX;
    const vy = e.clientY - drag.lastClientY;
    drag.lastClientX = e.clientX;
    drag.lastClientY = e.clientY;

    if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      drag.moved = true;
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      setIsDragging(true);
    }
    if (drag.moved) {
      const evaluated = evaluateOrbEdgeDrag({
        rawX: drag.originX + dx,
        rawY: drag.originY + dy,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        orbWidth: petDims.w,
        orbHeight: petDims.h,
        prevDockPreview: edgeDockPreviewRef.current,
        margin: ORB_EDGE_MARGIN_PX,
        topSafeOffset: 8,
        bottomSafeOffset: 8,
      });
      const next: OrbPosition = {
        x: evaluated.clampedX,
        y: evaluated.clampedY,
        dockedEdge: null,
      };
      setOrbPos(next);
      orbPosRef.current = next;
      setRubberOffsetX(evaluated.rubberOffsetX);
      if (evaluated.nextDockPreview !== edgeDockPreviewRef.current) {
        edgeDockPreviewRef.current = evaluated.nextDockPreview;
        setEdgeDockPreview(evaluated.nextDockPreview);
      }
      setDragVelocity({ vx, vy });
    }
  };

  const finishOrbPointer = (
    e: PointerEvent<HTMLButtonElement>,
    cancelled: boolean
  ) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pendingDock = !cancelled ? edgeDockPreviewRef.current : null;
    edgeDockPreviewRef.current = null;
    setEdgeDockPreview(null);
    setRubberOffsetX(0);
    setIsDragging(false);
    setDragVelocity({ vx: 0, vy: 0 });

    if (drag.moved) {
      if (pendingDock) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const bleed = getOrbHorizontalBleedPx(petDims.w);
        const bounds = getOrbBounds(
          vw,
          vh,
          { width: petDims.w, height: petDims.h },
          ORB_EDGE_MARGIN_PX,
          8,
          bleed,
          8
        );
        const dockedY = clampDockedTabY(orbPosRef.current.y, vh);
        const dockedPos: OrbPosition = {
          x: pendingDock === 'left' ? bounds.minX : bounds.maxX,
          y: dockedY,
          dockedEdge: pendingDock,
        };
        dockedEdgeRef.current = pendingDock;
        setDockedEdge(pendingDock);
        setOrbPos(dockedPos);
        orbPosRef.current = dockedPos;
        saveOrbPosition(dockedPos);
      } else {
        const settled: OrbPosition = {
          x: orbPosRef.current.x,
          y: orbPosRef.current.y,
          dockedEdge: null,
        };
        saveOrbPosition(settled);
        setDropNonce((n) => n + 1);
      }
    } else if (!cancelled) {
      // Disambiguate single-click (open AI drawer) vs double-click (head-pat motion + teasing bubble)
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
        playPatHead();
        setPatNonce((n) => n + 1);
        setDropNonce((n) => n + 1);
        setPatBubble({
          characterName: activeCharacter.name,
          text: pickLive2dPatBubble(activeCharacter.name),
        });
        if (patBubbleTimerRef.current !== null) {
          window.clearTimeout(patBubbleTimerRef.current);
        }
        patBubbleTimerRef.current = window.setTimeout(() => {
          patBubbleTimerRef.current = null;
          setPatBubble(null);
        }, 3400);
      } else {
        clickTimerRef.current = window.setTimeout(() => {
          clickTimerRef.current = null;
          if (isOpenRef.current) {
            closeAiDrawer();
          } else {
            setIsOpen(true);
          }
        }, 220);
      }
    }
  };

  // Pointer gestures for docked half-circle avatar tab (vertical slide / inward pull-out / single tap to expand)
  const handleDockTabPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const edge = dockedEdgeRef.current;
    if (!edge) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDockTabPullPx(0);
    dockTabDragRef.current = {
      pointerId: e.pointerId,
      edge,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originY: clampDockedTabY(orbPosRef.current.y, window.innerHeight),
      movedVertically: false,
      pulledOut: false,
    };
  };

  const handleDockTabPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = dockTabDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || drag.pulledOut) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const inwardPx = drag.edge === 'left' ? dx : -dx;

    if (inwardPx > ORB_DOCK_PULL_OUT_THRESHOLD_PX) {
      drag.pulledOut = true;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      expandFromDockedEdge(drag.edge, orbPosRef.current.y);
      return;
    }

    setDockTabPullPx(Math.max(0, Math.min(20, Math.round(inwardPx * 0.6))));

    if (Math.abs(dy) > 4) {
      drag.movedVertically = true;
      const nextY = clampDockedTabY(drag.originY + dy, window.innerHeight);
      const nextPos: OrbPosition = {
        x: orbPosRef.current.x,
        y: nextY,
        dockedEdge: drag.edge,
      };
      setOrbPos(nextPos);
      orbPosRef.current = nextPos;
    }
  };

  const finishDockTabPointer = (
    e: PointerEvent<HTMLButtonElement>,
    cancelled: boolean
  ) => {
    const drag = dockTabDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dockTabDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDockTabPullPx(0);

    if (drag.pulledOut) return;
    if (drag.movedVertically) {
      saveOrbPosition({
        x: orbPosRef.current.x,
        y: clampDockedTabY(orbPosRef.current.y, window.innerHeight),
        dockedEdge: drag.edge,
      });
    } else if (!cancelled) {
      expandFromDockedEdge(drag.edge, orbPosRef.current.y);
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const updateThreadMessages = useCallback(
    (
      targetMode: ChatMode,
      targetCharId: string,
      updater: (prev: ChatMessage[]) => ChatMessage[]
    ) => {
      if (targetMode === 'casual') {
        if (targetCharId === activeCharIdRef.current) {
          setCasualMessages((prev) => {
            const next = updater(prev);
            saveCasualChatMessages(targetCharId, next);
            return next;
          });
        } else {
          const existing = loadCasualChatMessages(targetCharId);
          saveCasualChatMessages(targetCharId, updater(existing));
        }
      } else {
        setQaMessages((prev) => {
          const next = updater(prev);
          saveChatMessages(next);
          return next;
        });
      }
    },
    []
  );

  const triggerChatMoodReaction = useCallback((mood: CompanionChatMood) => {
    if (chatMoodTimerRef.current !== null) {
      window.clearTimeout(chatMoodTimerRef.current);
      chatMoodTimerRef.current = null;
    }
    const mapped = mapChatMoodToReaction(mood);
    setChatMoodReaction({
      mood,
      ...mapped,
      nonce: Date.now(),
    });
    dispatchCompanionChatMood(mood);
    chatMoodTimerRef.current = window.setTimeout(() => {
      chatMoodTimerRef.current = null;
      setChatMoodReaction(null);
    }, 3600);
  }, []);

  const handleSwitchChatMode = (nextMode: ChatMode) => {
    if (nextMode === chatMode) return;
    if (isStreaming) {
      handleStopStreaming();
    }
    setEditingMsgId(null);
    setEditingMsgText('');
    setChatMode(nextMode);
    if (nextMode === 'casual') {
      setAttachQuestion(false);
    } else if (chatMode === 'casual' && hasLinkedQuestion) {
      setAttachQuestion(true);
    }
  };

  const handleClearChat = () => {
    handleStopStreaming();
    setEditingMsgId(null);
    setEditingMsgText('');
    if (chatMode === 'casual') {
      setCasualMessages([]);
      clearCasualChatMessages(activeCharacter.id);
      setGreetingIdx(0);
    } else {
      setQaMessages([]);
      clearChatMessages();
    }
  };

  const handleFetchCustomModels = async () => {
    const baseUrl = aiConfig.customBaseUrl.trim();
    const apiKey = aiConfig.customApiKey.trim();
    if (!baseUrl || !apiKey) {
      setModelsFeedback({
        type: 'err',
        text: '请先填写完整的 HTTPS 接口地址与 API Key。',
      });
      return;
    }

    setFetchingModels(true);
    setModelsFeedback(null);
    try {
      const res = await fetch('/api/custom-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey }),
      });
      const data = (await res.json()) as { models?: string[]; error?: string };
      if (!res.ok) {
        setModelsFeedback({
          type: 'err',
          text: data.error ?? `拉取模型失败（HTTP ${res.status}）`,
        });
        return;
      }
      const list = Array.isArray(data.models) ? data.models : [];
      setFetchedModels(list);
      if (list.length > 0) {
        if (!aiConfig.customModel.trim()) {
          setAiConfig((prev) => ({ ...prev, customModel: list[0] }));
        }
        setModelsFeedback({
          type: 'ok',
          text: `已成功获取 ${list.length} 个可用模型，可在下方直接点选。`,
        });
      } else {
        setModelsFeedback({
          type: 'err',
          text: '该接口返回了空列表，你可以直接在上方手动填写模型名。',
        });
      }
    } catch {
      setModelsFeedback({
        type: 'err',
        text: '网络请求失败，请检查接口地址后重试。',
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const refreshPublicPoolStatus = useCallback(async (signal?: AbortSignal) => {
    setLoadingPublicPoolStatus(true);
    try {
      const info = await fetchPublicGeminiStatus(signal);
      if (!signal?.aborted) {
        setPublicPoolStatus(info);
      }
    } catch {
      // Keep previous cached status quietly on transient network hiccup
    } finally {
      if (!signal?.aborted) {
        setLoadingPublicPoolStatus(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !showSettings || aiConfig.provider !== 'site_free') return;
    const controller = new AbortController();
    void refreshPublicPoolStatus(controller.signal);
    return () => controller.abort();
  }, [isOpen, showSettings, aiConfig.provider, refreshPublicPoolStatus]);

  useEffect(() => {
    if (aiConfig.provider !== 'site_free') {
      setLiveCommentPoolHint(null);
    }
  }, [aiConfig.provider]);

  useEffect(() => {
    if (!liveCommentPoolHint) return;
    const timer = window.setTimeout(() => setLiveCommentPoolHint(null), 4000);
    return () => window.clearTimeout(timer);
  }, [liveCommentPoolHint]);

  const handleToggleLiveAiCommentGuarded = () => {
    if (aiConfig.provider === 'site_free') {
      setLiveCommentPoolHint(
        '为保障免Key公共池每日额度，实时点评仅在使用「Gemini Key」或「自定义渠道」时可用'
      );
      return;
    }
    setLiveCommentPoolHint(null);
    onToggleLiveAiComment();
  };

  const handleTestSiteFreeConnection = async () => {
    setTestingSiteFreeConn(true);
    setSiteFreeFeedback(null);
    try {
      const res = await testSiteFreeGeminiConnection();
      if (res.status) {
        setPublicPoolStatus(res.status);
      }
      setSiteFreeFeedback({
        type: res.ok ? 'ok' : 'err',
        text: res.message,
      });
    } catch (err) {
      setSiteFreeFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : '免Key公共池连通性检查失败，请稍后重试。',
      });
    } finally {
      setTestingSiteFreeConn(false);
    }
  };

  const handleTestGeminiConnection = async () => {
    const apiKey = (aiConfig.geminiApiKey ?? '').trim();
    if (!apiKey) {
      setGeminiFeedback({
        type: 'err',
        text: MISSING_GEMINI_KEY_ERROR,
      });
      geminiKeyInputRef.current?.focus();
      return;
    }
    setTestingGeminiConn(true);
    setGeminiFeedback(null);
    try {
      const targetModel = resolveEffectiveGeminiModel(aiConfig);
      const res = await testGeminiConnection({
        apiKey,
        model: targetModel,
        preferProxy: aiConfig.geminiUseProxy !== false,
      });
      if (res.models.length > 0) {
        setGeminiAvailableModels(res.models);
      }
      setGeminiFeedback({
        type: 'ok',
        text: res.message,
      });
    } catch (err) {
      setGeminiFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '连接测试失败，请检查 Key 与网络。',
      });
    } finally {
      setTestingGeminiConn(false);
    }
  };

  const handleFetchGeminiModels = async () => {
    const apiKey = (aiConfig.geminiApiKey ?? '').trim();
    if (!apiKey) {
      setGeminiFeedback({
        type: 'err',
        text: MISSING_GEMINI_KEY_ERROR,
      });
      geminiKeyInputRef.current?.focus();
      return;
    }
    setFetchingGeminiModels(true);
    setGeminiFeedback(null);
    try {
      const res = await fetchGeminiAvailableModels({
        apiKey,
        preferProxy: aiConfig.geminiUseProxy !== false,
      });
      setGeminiAvailableModels(res.models);
      if (res.models.length === 0) {
        setGeminiFeedback({
          type: 'err',
          text: '已连接接口，但未筛选到支持 generateContent 的模型，可手动填写模型 ID。',
        });
        return;
      }

      // Auto-prefer matched official ID when current preset isn't listed verbatim
      const currentTarget = resolveEffectiveGeminiModel(aiConfig);
      let autoNote = '';
      if (!res.models.includes(currentTarget) && !(aiConfig.geminiCustomModel ?? '').trim()) {
        const preferredMatch =
          aiConfig.builtinModel === 'gemini-4-helium'
            ? res.preferred.helium
            : aiConfig.builtinModel === 'gemini-4-hydrogen'
            ? res.preferred.hydrogen
            : aiConfig.builtinModel === 'gemini-2.5-pro'
            ? res.preferred.pro25
            : res.preferred.flashLite;
        if (preferredMatch) {
          setAiConfig((prev) => ({ ...prev, geminiCustomModel: preferredMatch }));
          autoNote = `，已自动匹配最新官方 ID「${preferredMatch}」`;
        }
      }

      const routeTag = res.viaProxy ? '同源代理' : '官方直连';
      setGeminiFeedback({
        type: 'ok',
        text: `已通过${routeTag}获取 ${res.models.length} 个可用模型${autoNote}，可在下方直接点选。`,
      });
    } catch (err) {
      setGeminiFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '拉取可用模型失败，请检查 Key 与网络。',
      });
    } finally {
      setFetchingGeminiModels(false);
    }
  };

  const isGeminiConfigReady = (aiConfig.geminiApiKey ?? '').trim().length > 0;

  const isCustomConfigReady =
    aiConfig.provider === 'site_free'
      ? true
      : aiConfig.provider === 'builtin'
      ? isGeminiConfigReady
      : aiConfig.customBaseUrl.trim().length > 0 &&
        aiConfig.customApiKey.trim().length > 0 &&
        aiConfig.customModel.trim().length > 0;

  // Close + attachment menu on click-outside or Escape
  useEffect(() => {
    if (!attachMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        attachMenuRef.current &&
        !attachMenuRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [attachMenuOpen]);

  const handleAddChatImages = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_CHAT_IMAGES - pendingImages.length;
    if (remainingSlots <= 0) {
      setAttachNotice({
        type: 'err',
        text: `单次提问最多附加 ${MAX_CHAT_IMAGES} 张图片，请先移除已有图片再添加。`,
      });
      return;
    }

    const batch = incoming.slice(0, remainingSlots);
    setAttachBusy(true);
    setAttachNotice(null);
    const added: ChatImageAttachment[] = [];
    const errors: string[] = [];

    for (const file of batch) {
      try {
        const compressed = await compressChatImage(file);
        added.push(compressed);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : '图片处理失败');
      }
    }

    if (added.length > 0) {
      setPendingImages((prev) => [...prev, ...added].slice(0, MAX_CHAT_IMAGES));
    }
    if (errors.length > 0) {
      setAttachNotice({ type: 'err', text: errors[0] });
    } else if (incoming.length > remainingSlots) {
      setAttachNotice({
        type: 'info',
        text: `已添加 ${added.length} 张图片（单次上限 ${MAX_CHAT_IMAGES} 张）。`,
      });
    }
    setAttachBusy(false);
  };

  const handleChatImageInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void handleAddChatImages(files);
    }
    e.target.value = '';
  };

  const handleChatFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_CHAT_FILES - pendingFiles.length;
    if (remainingSlots <= 0) {
      setAttachNotice({
        type: 'err',
        text: `单次提问最多附加 ${MAX_CHAT_FILES} 个文件，请先移除已有附件。`,
      });
      return;
    }

    const batch = files.slice(0, remainingSlots);
    setAttachBusy(true);
    setAttachNotice(null);
    const added: ChatFileAttachment[] = [];
    const errors: string[] = [];

    for (const file of batch) {
      try {
        const parsed = await readChatTextFile(file);
        added.push(parsed);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : '读取文件失败');
      }
    }

    if (added.length > 0) {
      setPendingFiles((prev) => [...prev, ...added].slice(0, MAX_CHAT_FILES));
    }
    if (errors.length > 0) {
      setAttachNotice({ type: 'err', text: errors[0] });
    } else if (added.some((f) => f.truncated)) {
      setAttachNotice({
        type: 'info',
        text: '部分文件内容较长，发送时将自动截取前段核心内容提交给 AI。',
      });
    }
    setAttachBusy(false);
  };

  const handleComposerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      void handleAddChatImages(pastedImages);
    }
  };

  // Shared low-level SSE streaming runner (supports normal send, swipe regenerate, continue, edit-resend)
  const runChatCompletion = async (params: {
    targetMode: ChatMode;
    targetCharId: string;
    assistantId: string;
    apiMessages: Array<{ role: 'user' | 'model'; text: string }>;
    actionMode: ChatActionMode;
    questionContext: ReturnType<typeof buildQuestionContextPayload> | null;
    imagesToSend?: ChatImageAttachment[];
    continuePrefix?: string;
    appendSwipeMode?: boolean;
  }) => {
    const {
      targetMode,
      targetCharId,
      assistantId,
      apiMessages,
      actionMode,
      questionContext,
      imagesToSend = [],
      continuePrefix = '',
      appendSwipeMode = false,
    } = params;

    const controller = new AbortController();
    abortRef.current = controller;

    const recentTextSamples = [
      ...apiMessages.slice(-6).map((m) => m.text),
    ];
    const lorebookHits = matchLorebookEntries(
      tavernStore.lorebook,
      recentTextSamples
    ).map((entry) => ({
      title: entry.title,
      content: entry.content,
    }));

    const effectiveCallMe =
      tavernStore.userPersona.callMe.trim() || activeBond.nickname.trim();
    const tavernContext = {
      userPersona: {
        callMe: effectiveCallMe,
        bio: tavernStore.userPersona.bio.trim(),
      },
      sceneText:
        targetMode === 'casual'
          ? resolveTavernSceneText(
              tavernStore.activeSceneId,
              tavernStore.customSceneText
            )
          : '',
      lorebookHits,
      localTimeContext: getLocalTimePeriodContext(),
      companionMoodEnabled: true,
    };

    const apiImages =
      imagesToSend.length > 0
        ? imagesToSend.map((img) => ({
            mimeType: img.mimeType,
            data: img.base64,
          }))
        : undefined;

    const requestBody =
      aiConfig.provider === 'custom'
        ? {
            provider: 'custom',
            customConfig: {
              baseUrl: aiConfig.customBaseUrl.trim(),
              apiKey: aiConfig.customApiKey.trim(),
              model: aiConfig.customModel.trim(),
            },
            messages: apiMessages,
            ...(apiImages ? { images: apiImages } : {}),
            theme,
            actionMode,
            chatMode: targetMode,
            bankName: activeBankName,
            questionContext,
            studySnapshot: targetMode === 'casual' ? null : studySnapshot,
            companionContext: companionPromptContext,
            tavernContext,
          }
        : {
            provider: 'builtin',
            model: aiConfig.builtinModel,
            messages: apiMessages,
            ...(apiImages ? { images: apiImages } : {}),
            theme,
            actionMode,
            chatMode: targetMode,
            bankName: activeBankName,
            questionContext,
            studySnapshot: targetMode === 'casual' ? null : studySnapshot,
            companionContext: companionPromptContext,
            tavernContext,
          };

    const applyStreamedText = (
      visibleText: string,
      opts?: { finalize?: boolean; moodTag?: CompanionChatMood | null; error?: string }
    ) => {
      updateThreadMessages(targetMode, targetCharId, (prev) =>
        prev.map((m) => {
          if (m.id !== assistantId) return m;
          const baseSwipes =
            m.swipes && m.swipes.length > 0
              ? [...m.swipes]
              : [m.text];
          if (appendSwipeMode) {
            const targetIdx =
              typeof m.activeSwipeIndex === 'number'
                ? m.activeSwipeIndex
                : baseSwipes.length - 1;
            baseSwipes[targetIdx] = visibleText;
            return {
              ...m,
              text: visibleText,
              swipes: baseSwipes,
              activeSwipeIndex: targetIdx,
              ...(opts?.moodTag ? { moodTag: opts.moodTag } : {}),
              ...(opts?.error !== undefined ? { error: opts.error } : { error: undefined }),
            };
          }
          const activeIdx =
            typeof m.activeSwipeIndex === 'number' &&
            m.activeSwipeIndex < baseSwipes.length
              ? m.activeSwipeIndex
              : 0;
          if (opts?.finalize) {
            baseSwipes[activeIdx] = visibleText;
          }
          return {
            ...m,
            text: visibleText,
            ...(opts?.finalize ? { swipes: baseSwipes, activeSwipeIndex: activeIdx } : {}),
            ...(opts?.moodTag ? { moodTag: opts.moodTag } : {}),
            ...(opts?.error !== undefined ? { error: opts.error } : { error: undefined }),
          };
        })
      );
    };

    try {
      let finalRawAccumulated = '';
      let detectedMood: CompanionChatMood | null = null;

      if (isGeminiProviderMode(aiConfig.provider)) {
        const execCfg = resolveGeminiExecutionConfig(aiConfig);
        if (!execCfg.useSiteFree && !execCfg.apiKey) {
          updateThreadMessages(targetMode, targetCharId, (prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, error: MISSING_GEMINI_KEY_ERROR }
                : m
            )
          );
          return;
        }

        const systemInstruction = buildChatSystemInstruction({
          bankName: activeBankName,
          chatMode: targetMode,
          actionMode,
          companionContext: companionPromptContext,
          tavernContext,
          questionContext,
          studySnapshot: targetMode === 'casual' ? null : studySnapshot,
        });

        const contents = apiMessages.slice(-24).map((msg, idx, arr) => {
          const isLastUser = idx === arr.length - 1 && msg.role === 'user';
          const parts: Array<
            | { text: string }
            | { inlineData: { mimeType: string; data: string } }
          > = [{ text: msg.text }];
          if (isLastUser && apiImages && apiImages.length > 0) {
            for (const img of apiImages) {
              parts.push({
                inlineData: { mimeType: img.mimeType, data: img.data },
              });
            }
          }
          return { role: msg.role, parts };
        });

        const { fullText } = await streamGeminiGenerateContent({
          apiKey: execCfg.apiKey,
          model: execCfg.model,
          preferProxy: execCfg.preferProxy,
          useSiteFree: execCfg.useSiteFree,
          systemInstruction,
          contents,
          generationConfig: {
            temperature: targetMode === 'casual' ? 0.85 : 0.65,
            maxOutputTokens: 4096,
          },
          signal: controller.signal,
          onDelta: (delta) => {
            finalRawAccumulated += delta;
            const visible =
              continuePrefix + stripStreamingMoodTag(finalRawAccumulated);
            applyStreamedText(visible);
          },
        });
        finalRawAccumulated = fullText;
      } else {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(requestBody),
        });

        if (!response.ok) {
          let errorMsg = `请求失败（HTTP ${response.status}）`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) errorMsg = errJson.error;
          } catch {
            // Keep default status message
          }
          updateThreadMessages(targetMode, targetCharId, (prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, error: errorMsg } : m
            )
          );
          return;
        }

        if (!response.body) {
          updateThreadMessages(targetMode, targetCharId, (prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, error: '服务端未返回有效流式内容，请重试。' }
                : m
            )
          );
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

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
              const payload = JSON.parse(jsonStr) as {
                delta?: string;
                done?: boolean;
                error?: string;
              };
              if (payload.error) {
                const visibleOnErr =
                  continuePrefix + stripStreamingMoodTag(finalRawAccumulated);
                applyStreamedText(visibleOnErr, { error: payload.error });
                return;
              }
              if (payload.delta) {
                finalRawAccumulated += payload.delta;
                const visible =
                  continuePrefix + stripStreamingMoodTag(finalRawAccumulated);
                applyStreamedText(visible);
              }
            } catch {
              // Ignore malformed SSE fragments
            }
          }
        }
      }

      const finalVisible = (
        continuePrefix + stripMoodTags(finalRawAccumulated)
      ).trim();

      if (!finalVisible) {
        updateThreadMessages(targetMode, targetCharId, (prev) =>
          prev.map((m) =>
            m.id === assistantId && !m.error
              ? { ...m, error: '未收到 AI 回复内容，请点击重试。' }
              : m
          )
        );
        return;
      }

      detectedMood = extractLastMoodTag(finalRawAccumulated);
      applyStreamedText(finalVisible, {
        finalize: true,
        moodTag: detectedMood,
      });

      if (detectedMood) {
        triggerChatMoodReaction(detectedMood);
      }

      if (
        actionMode === 'feynman_eval' ||
        (targetMode === 'feynman' && actionMode !== 'feynman_start')
      ) {
        const parsedGrade = parseFeynmanGrade(finalVisible);
        if (parsedGrade && !awardedGradesRef.current.has(assistantId)) {
          awardedGradesRef.current.add(assistantId);
          updateThreadMessages(targetMode, targetCharId, (prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, feynmanGrade: parsedGrade } : m
            )
          );
          onAwardFeynmanGrade(parsedGrade);
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        updateThreadMessages(targetMode, targetCharId, (prev) =>
          prev.map((m) =>
            m.id === assistantId && !m.text.trim()
              ? { ...m, text: '（已停止生成）' }
              : m
          )
        );
      } else {
        const errText =
          err instanceof Error && err.message.trim()
            ? err.message
            : '网络连接异常或服务端未响应，请稍后重试。';
        updateThreadMessages(targetMode, targetCharId, (prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  error: errText,
                }
              : m
          )
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  // Core click-to-run streaming request to /api/chat
  const sendMessage = async (
    userText: string,
    actionMode: ChatActionMode,
    options?: {
      baseHistory?: ChatMessage[];
      modeOverride?: ChatMode;
      forceAttachQuestion?: boolean;
      images?: ChatImageAttachment[];
      files?: ChatFileAttachment[];
    }
  ) => {
    const imagesToSend = options?.images ?? [];
    const filesToSend = options?.files ?? [];
    const hasMultimodal = imagesToSend.length > 0 || filesToSend.length > 0;
    const trimmed = userText.trim();
    if ((!trimmed && !hasMultimodal) || isStreaming) return;

    if (aiConfig.provider === 'builtin' && !isGeminiConfigReady) {
      setShowSettings(true);
      setShowTavernPanel(false);
      setGeminiFeedback({
        type: 'err',
        text: MISSING_GEMINI_KEY_ERROR,
      });
      window.setTimeout(() => geminiKeyInputRef.current?.focus(), 100);
      return;
    }

    if (aiConfig.provider === 'custom' && !isCustomConfigReady) {
      setShowSettings(true);
      setShowTavernPanel(false);
      setModelsFeedback({
        type: 'err',
        text: '当前已选择自定义渠道，请补全接口地址、API Key 和模型名称后再发送。',
      });
      return;
    }

    const effectiveMode = options?.modeOverride ?? chatMode;
    const targetCharId = activeCharacter.id;
    const effectiveAction: ChatActionMode =
      effectiveMode === 'feynman' && actionMode === 'free'
        ? 'feynman_eval'
        : actionMode;

    const { modelText, displayText, anyTruncated, sentFileChars } =
      buildPromptWithFileAttachments(trimmed, filesToSend, imagesToSend.length > 0);

    const activeModelLabel = getShortModelLabel(aiConfig);
    const sourceMessages =
      options?.baseHistory ??
      (effectiveMode === 'casual'
        ? casualMessagesRef.current
        : qaMessagesRef.current);
    const prior = sourceMessages.filter((m) => !m.error && m.text.trim());

    // In casual mode starting from an empty thread, seed the user's selected multi-greeting opener
    const seededPrior: ChatMessage[] =
      effectiveMode === 'casual' &&
      prior.length === 0 &&
      selectedGreeting.trim()
        ? [
            {
              id: `greet-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              role: 'model',
              text: selectedGreeting.trim(),
              createdAt: Date.now() - 1,
              chatMode: 'casual',
              swipes: [selectedGreeting.trim()],
              activeSwipeIndex: 0,
            },
          ]
        : prior;

    const reportSnapshot: BattleReportSnapshot | undefined =
      effectiveAction === 'report'
        ? {
            bankName: activeBankName,
            practicedCount: studySnapshot.practicedCount,
            totalQuestions: studySnapshot.totalQuestions,
            accuracy: studySnapshot.accuracy,
            wrongActiveCount: studySnapshot.wrongActiveCount,
            streak: currentStreak,
            characterName: activeCharacter.name,
            characterTitle: activeCharacter.title,
            characterAvatar: activeCharacter.avatarUrl,
            intimacyLevel: intimacyLevelInfo.level,
            intimacyTitle: intimacyLevelInfo.title,
            equippedTitle: equippedTitle || undefined,
            isGoldTitle,
            dateLabel: new Date().toLocaleDateString('zh-CN', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }),
          }
        : undefined;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: displayText,
      createdAt: Date.now(),
      actionMode: effectiveAction,
      chatMode: effectiveMode,
      modelLabel: activeModelLabel,
      ...(imagesToSend.length > 0
        ? {
            attachedImages: imagesToSend.map((img) => ({
              name: img.name,
              thumbUrl: img.thumbUrl,
            })),
          }
        : {}),
      ...(filesToSend.length > 0
        ? {
            attachedFiles: filesToSend.map((f) => ({
              name: f.name,
              sizeBytes: f.sizeBytes,
              truncated: f.truncated || anyTruncated,
            })),
          }
        : {}),
    };
    const assistantId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
      createdAt: Date.now(),
      actionMode: effectiveAction,
      chatMode: effectiveMode,
      modelLabel: activeModelLabel,
      swipes: [''],
      activeSwipeIndex: 0,
      ...(reportSnapshot ? { reportSnapshot } : {}),
    };

    const nextMessages = [...seededPrior, userMsg, assistantPlaceholder];
    updateThreadMessages(effectiveMode, targetCharId, () => nextMessages);
    setInputText('');
    pendingDefaultPromptRef.current = null;
    if (options?.images) setPendingImages([]);
    if (options?.files) setPendingFiles([]);
    setAttachMenuOpen(false);
    setAttachNotice(
      anyTruncated && sentFileChars > 0
        ? {
            type: 'info',
            text: `文件内容较长，已自动截取前 ${sentFileChars} 字发送给 AI。`,
          }
        : null
    );
    setShowSettings(false);
    setShowTavernPanel(false);
    setIsStreaming(true);

    onAiQuerySent?.({ hasMultimodal });

    const shouldAttach =
      hasLinkedQuestion &&
      (options?.forceAttachQuestion ??
        (effectiveMode === 'casual' ? false : attachQuestion));
    const questionContext = shouldAttach
      ? buildQuestionContextPayload(currentLinkedContext, effectiveAction)
      : null;

    const apiMessages = [
      ...seededPrior.slice(-19).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      { role: 'user' as const, text: modelText },
    ];

    await runChatCompletion({
      targetMode: effectiveMode,
      targetCharId,
      assistantId,
      apiMessages,
      actionMode: effectiveAction,
      questionContext,
      imagesToSend,
    });
  };

  // Auto-trigger action (e.g., from StudyCompanionCard triple-wrong "让 AI 编个离谱口诀")
  useEffect(() => {
    if (!autoActionRequest) return;
    if (
      autoActionRequest.nonce <= handledAutoActionNonceRef.current ||
      autoActionRequest.nonce <= lastConsumedGlobalAutoActionNonce
    ) {
      return;
    }
    handledAutoActionNonceRef.current = autoActionRequest.nonce;
    lastConsumedGlobalAutoActionNonce = autoActionRequest.nonce;
    onConsumeAutoActionRequest?.();

    setIsOpen(true);
    setShowSettings(false);
    setShowTavernPanel(false);
    setAttachQuestion(true);

    if (autoActionRequest.action === 'mnemonic') {
      setChatMode('normal');
      const mnemonicAction = CHAT_QUICK_ACTIONS.find(
        (a) => a.id === 'mnemonic'
      );
      if (mnemonicAction) {
        void sendMessage(mnemonicAction.prompt, 'mnemonic', {
          modeOverride: 'normal',
          forceAttachQuestion: true,
        });
      }
    } else if (autoActionRequest.action === 'feynman_start') {
      setChatMode('feynman');
      void sendMessage(
        '请开始费曼反向拷打！针对当前题目的核心考点，扮成一知半解的同学向我提出一个带着常见误解的问题，考考我能不能讲明白。',
        'feynman_start',
        { modeOverride: 'feynman', forceAttachQuestion: true }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoActionRequest?.nonce]);

  const handleQuickAction = (action: QuickActionConfig) => {
    if (isStreaming) return;
    if (action.requiresQuestion && !hasLinkedQuestion) {
      updateThreadMessages(chatMode, activeCharacter.id, (prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: 'model',
          text: `当前页面暂未关联具体题目。你可以进入「刷题练习」或「错题本」点选一道题后再使用「${action.shortLabel}」，或者直接点「错题分析」与「今日锐评战报」。`,
          createdAt: Date.now(),
        },
      ]);
      return;
    }

    const promptText =
      !hasLinkedQuestion && action.fallbackPromptWithoutQuestion
        ? action.fallbackPromptWithoutQuestion
        : action.prompt;

    void sendMessage(promptText, action.id, { modeOverride: 'normal' });
  };

  const handleCasualQuickAction = (item: (typeof CASUAL_QUICK_ACTIONS)[number]) => {
    if (isStreaming) return;
    const prompt = item.prompt.replace(/\{\{char\}\}/g, activeCharacter.name);
    void sendMessage(prompt, 'free', {
      modeOverride: 'casual',
      forceAttachQuestion: false,
    });
  };

  const handleStartFeynman = () => {
    if (isStreaming) return;
    const prompt = hasLinkedQuestion
      ? '请开始费曼反向拷打！围绕当前关联题目的核心考点，假装你是有点迷糊的同学，抛出一个带着典型易错误区的追问考考我。'
      : '请开始费曼反向拷打！挑一个我当前薄弱章节的高频核心考点，假装你是有点迷糊的同学向我抛出追问，考考我能不能讲清楚。';
    void sendMessage(prompt, 'feynman_start', { modeOverride: 'feynman' });
  };

  const handleRetryMessage = (failedMsgId: string) => {
    if (isStreaming) return;
    const failedIdx = messages.findIndex((m) => m.id === failedMsgId);
    if (failedIdx <= 0) return;
    const prevUser = messages[failedIdx - 1];
    if (!prevUser || prevUser.role !== 'user') return;
    const priorHistory = messages.slice(0, failedIdx - 1);
    void sendMessage(prevUser.text, prevUser.actionMode ?? 'free', {
      baseHistory: priorHistory,
      modeOverride: prevUser.chatMode ?? chatMode,
    });
  };

  // SillyTavern Swipe / Regenerate (creates a new swipe branch on the same AI message)
  const handleSwipeRegenerate = async (msg: ChatMessage) => {
    if (isStreaming) return;
    const idx = messages.findIndex((m) => m.id === msg.id);
    if (idx < 0) return;
    const targetMode = msg.chatMode ?? chatMode;
    const targetCharId = activeCharacter.id;
    const existingSwipes =
      msg.swipes && msg.swipes.length > 0 ? msg.swipes : [msg.text];
    const newSwipeIndex = existingSwipes.length;

    const priorTurns = messages.slice(0, idx).filter((m) => !m.error && m.text.trim());
    const apiMessages =
      priorTurns.length > 0 && priorTurns[priorTurns.length - 1].role === 'user'
        ? priorTurns.slice(-20).map((m) => ({ role: m.role, text: m.text }))
        : [
            ...priorTurns.slice(-19).map((m) => ({ role: m.role, text: m.text })),
            {
              role: 'user' as const,
              text: '请换一种语气或角度再回应一次刚才的话。',
            },
          ];

    updateThreadMessages(targetMode, targetCharId, (prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              text: '',
              error: undefined,
              swipes: [...existingSwipes, ''],
              activeSwipeIndex: newSwipeIndex,
            }
          : m
      )
    );
    setIsStreaming(true);

    const effectiveAction = msg.actionMode ?? 'free';
    const shouldAttach =
      hasLinkedQuestion &&
      (targetMode === 'casual' ? false : attachQuestion);
    const questionContext = shouldAttach
      ? buildQuestionContextPayload(currentLinkedContext, effectiveAction)
      : null;

    await runChatCompletion({
      targetMode,
      targetCharId,
      assistantId: msg.id,
      apiMessages,
      actionMode: effectiveAction,
      questionContext,
      appendSwipeMode: true,
    });
  };

  const handleNavigateSwipe = (msgId: string, delta: -1 | 1) => {
    if (isStreaming) return;
    updateThreadMessages(chatMode, activeCharacter.id, (prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.swipes || m.swipes.length <= 1) return m;
        const curr = m.activeSwipeIndex ?? 0;
        const nextIdx =
          (curr + delta + m.swipes.length) % m.swipes.length;
        return {
          ...m,
          activeSwipeIndex: nextIdx,
          text: m.swipes[nextIdx] ?? m.text,
        };
      })
    );
  };

  // SillyTavern Continue (appends continuation directly onto current reply & active swipe)
  const handleContinueMessage = async (msg: ChatMessage) => {
    if (isStreaming || !msg.text.trim()) return;
    const idx = messages.findIndex((m) => m.id === msg.id);
    if (idx < 0) return;
    const targetMode = msg.chatMode ?? chatMode;
    const targetCharId = activeCharacter.id;
    const priorTurns = messages.slice(0, idx).filter((m) => !m.error && m.text.trim());
    const apiMessages = [
      ...priorTurns.slice(-18).map((m) => ({ role: m.role, text: m.text })),
      { role: 'model' as const, text: msg.text },
      {
        role: 'user' as const,
        text: '请顺着你上一条回复的末尾自然续写下去，保持人设、动作神态与语境连贯，不要重复已说过的内容。',
      },
    ];

    setIsStreaming(true);
    const shouldAttach =
      hasLinkedQuestion &&
      (targetMode === 'casual' ? false : attachQuestion);
    const questionContext = shouldAttach
      ? buildQuestionContextPayload(currentLinkedContext, 'casual_continue')
      : null;

    await runChatCompletion({
      targetMode,
      targetCharId,
      assistantId: msg.id,
      apiMessages,
      actionMode: 'casual_continue',
      questionContext,
      continuePrefix: msg.text,
      appendSwipeMode: true,
    });
  };

  // Delete this message and everything after it ("从此处删楼")
  const handleDeleteFromMessage = (msgId: string) => {
    if (isStreaming) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    setEditingMsgId(null);
    setEditingMsgText('');
    updateThreadMessages(chatMode, activeCharacter.id, (prev) =>
      prev.slice(0, idx)
    );
  };

  const handleStartEditMessage = (msg: ChatMessage) => {
    if (isStreaming) return;
    setEditingMsgId(msg.id);
    setEditingMsgText(msg.text);
  };

  const handleSaveAiEdit = (msgId: string) => {
    const trimmed = editingMsgText.trim();
    if (!trimmed) return;
    updateThreadMessages(chatMode, activeCharacter.id, (prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const nextSwipes =
          m.swipes && m.swipes.length > 0 ? [...m.swipes] : [m.text];
        const activeIdx =
          typeof m.activeSwipeIndex === 'number' &&
          m.activeSwipeIndex < nextSwipes.length
            ? m.activeSwipeIndex
            : 0;
        nextSwipes[activeIdx] = trimmed;
        return {
          ...m,
          text: trimmed,
          swipes: nextSwipes,
          activeSwipeIndex: activeIdx,
        };
      })
    );
    setEditingMsgId(null);
    setEditingMsgText('');
  };

  const handleSaveUserEditAndResend = (msg: ChatMessage) => {
    if (isStreaming) return;
    const trimmed = editingMsgText.trim();
    if (!trimmed) return;
    const idx = messages.findIndex((m) => m.id === msg.id);
    if (idx < 0) return;
    const priorHistory = messages.slice(0, idx);
    setEditingMsgId(null);
    setEditingMsgText('');
    void sendMessage(trimmed, msg.actionMode ?? 'free', {
      baseHistory: priorHistory,
      modeOverride: msg.chatMode ?? chatMode,
    });
  };

  const handleComposerSubmit = () => {
    const hasPending = pendingImages.length > 0 || pendingFiles.length > 0;
    if ((!inputText.trim() && !hasPending) || isStreaming || attachBusy) return;
    const action: ChatActionMode =
      chatMode === 'feynman' ? 'feynman_eval' : 'free';
    void sendMessage(inputText, action, {
      modeOverride: chatMode,
      images: pendingImages,
      files: pendingFiles,
    });
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleComposerSubmit();
    }
  };

  const handleSaveNickname = () => {
    const nextNick = nicknameDraft.trim().slice(0, 16);
    onUpdateNickname(nextNick);
    setPersonaCallMeDraft(nextNick);
    const updatedTavern = saveTavernStore({
      ...tavernStore,
      userPersona: {
        ...tavernStore.userPersona,
        callMe: nextNick,
      },
    });
    setTavernStore(updatedTavern);
    setNicknameSaved(true);
    window.setTimeout(() => setNicknameSaved(false), 1800);
  };

  const handleSaveUserPersona = () => {
    const nextCallMe = personaCallMeDraft.trim().slice(0, 16);
    const nextBio = personaBioDraft.trim().slice(0, 400);
    const updated = saveTavernStore({
      ...tavernStore,
      userPersona: {
        callMe: nextCallMe,
        bio: nextBio,
      },
    });
    setTavernStore(updated);
    if (nextCallMe !== activeBond.nickname) {
      onUpdateNickname(nextCallMe);
      setNicknameDraft(nextCallMe);
    }
    setPersonaSaved(true);
    window.setTimeout(() => setPersonaSaved(false), 1800);
  };

  const handleSaveLoreEntry = () => {
    const title = loreTitleDraft.trim().slice(0, 48);
    const keywords = normalizeKeywordsInput(loreKeywordsDraft);
    const content = loreContentDraft.trim().slice(0, 600);
    if (!title || !content || keywords.length === 0) {
      showPinNotice('请填写词条标题、至少 1 个触发关键词与设定正文');
      return;
    }
    const now = Date.now();
    const nextList: LorebookEntry[] = loreEditingId
      ? tavernStore.lorebook.map((item) =>
          item.id === loreEditingId
            ? { ...item, title, keywords, content, updatedAt: now }
            : item
        )
      : [
          {
            id: `lore-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            title,
            keywords,
            content,
            enabled: true,
            updatedAt: now,
          },
          ...tavernStore.lorebook,
        ];
    const updated = saveTavernStore({
      ...tavernStore,
      lorebook: nextList,
    });
    setTavernStore(updated);
    setLoreFormOpen(false);
    setLoreEditingId(null);
    setLoreTitleDraft('');
    setLoreKeywordsDraft('');
    setLoreContentDraft('');
  };

  const handleToggleLoreEnabled = (id: string) => {
    const updated = saveTavernStore({
      ...tavernStore,
      lorebook: tavernStore.lorebook.map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item
      ),
    });
    setTavernStore(updated);
  };

  const handleDeleteLoreEntry = (id: string) => {
    const updated = saveTavernStore({
      ...tavernStore,
      lorebook: tavernStore.lorebook.filter((item) => item.id !== id),
    });
    setTavernStore(updated);
  };

  const handleChangeScene = (sceneId: TavernScenePresetId) => {
    const updated = saveTavernStore({
      ...tavernStore,
      activeSceneId: sceneId,
    });
    setTavernStore(updated);
  };

  const handleChangeCustomSceneText = (text: string) => {
    const updated = saveTavernStore({
      ...tavernStore,
      customSceneText: text.slice(0, 120),
    });
    setTavernStore(updated);
  };

  const showPinNotice = (text: string) => {
    setPinToast(text);
    if (pinToastTimerRef.current !== null) {
      window.clearTimeout(pinToastTimerRef.current);
    }
    pinToastTimerRef.current = window.setTimeout(() => {
      pinToastTimerRef.current = null;
      setPinToast(null);
    }, 2400);
  };

  const handleCopyReply = async (msg: ChatMessage) => {
    if (!msg.text.trim()) return;
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
      }, 1500);
    } catch {
      showPinNotice('当前环境不支持自动复制，请手动长按选中文本。');
    }
  };

  const handlePinReplyToNote = (msg: ChatMessage) => {
    if (!activeBankId || !currentLinkedContext?.question?.id) {
      showPinNotice('请先在刷题页打开对应题目');
      return;
    }
    const qId = currentLinkedContext.question.id;
    const pinKey = `${msg.id}::${activeBankId}::${qId}`;
    try {
      const res = pinAiSnippetToQuestionNote({
        bankId: activeBankId,
        questionId: qId,
        snippet: msg.text,
        characterName: activeCharacter.name,
        actionLabel: resolvePinActionLabel(msg),
      });
      setPinnedMsgKeys((prev) => ({ ...prev, [pinKey]: true }));
      if (res.status === 'duplicate') {
        showPinNotice('当前题目笔记已包含该片段，未重复追加');
      } else {
        showPinNotice('📌 已保存到当前题目的防坑笔记');
      }
    } catch {
      showPinNotice('保存笔记失败，请检查浏览器存储空间');
    }
  };

  const shortModelLabel = getShortModelLabel(aiConfig);
  const expSummaryLabel = intimacyLevelInfo.nextExp
    ? `Lv.${intimacyLevelInfo.level} ${activeBond.exp}/${intimacyLevelInfo.nextExp}`
    : `Lv.${intimacyLevelInfo.level} MAX`;

  return (
    <>
      {/* Lightweight Top-Left Toast on Live2D Timeout/Fallback or Pin Note Feedback */}
      {(live2dToast || pinToast) && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-[10px] sm:left-3.5 top-[max(10px,env(safe-area-inset-top))] sm:top-3 z-[86] w-fit max-w-[min(320px,calc(100vw-20px))] min-h-7 px-2.5 py-1 rounded-2xl bg-surface/92 border border-brand-border/75 backdrop-blur-md shadow-sm text-[11.5px] font-medium text-ink inline-flex items-center gap-1.5 affinity-pill-enter"
        >
          <Sparkles className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
          <span className="leading-tight flex-1">{pinToast ?? live2dToast}</span>
          <button
            type="button"
            onClick={() => {
              setPinToast(null);
              setLive2dToast(null);
            }}
            aria-label="关闭提示"
            className="w-5 h-5 -mr-0.5 rounded-full flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle/80 cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Frameless Transparent Floating Companion (3D / Live2D / .glb) + Edge Half-Circle Dock */}
      {(() => {
        const vw = viewportSize.vw;
        const vh = viewportSize.vh;
        const bubbleWidth =
          vw < 640
            ? Math.min(228, Math.max(180, vw - 20))
            : Math.min(246, vw - 20);
        const bubbleFlipBelow = orbPos.y < 164;
        const petCenterX = orbPos.x + petDims.w * 0.5;
        const clampedViewportLeft = Math.max(
          10,
          Math.min(vw - 10 - bubbleWidth, petCenterX - bubbleWidth * 0.5)
        );
        const bubbleLeftRel = Math.round(clampedViewportLeft - orbPos.x);
        const tailLeftPx = Math.round(
          Math.max(14, Math.min(bubbleWidth - 22, petCenterX - clampedViewportLeft - 5))
        );
        const wrongStyle = resolveWrongReactionStyle(activeCharacter);
        const activeBubble = liveBubble
          ? {
              characterName: liveBubble.characterName,
              text: liveBubble.text,
              dotClass: liveBubble.isCorrect ? 'bg-ok-solid' : 'bg-err-solid',
              isPat: false,
            }
          : patBubble
          ? {
              characterName: patBubble.characterName,
              text: patBubble.text,
              dotClass: 'bg-brand',
              isPat: true,
            }
          : null;

        if (hideFloatingOrb) {
          return null;
        }

        const isDocked = dockedEdge !== null;
        const dockTabY = clampDockedTabY(orbPos.y, vh);
        const dockTabPullOffset =
          dockedEdge === 'left'
            ? dockTabPullPx
            : dockedEdge === 'right'
            ? -dockTabPullPx
            : 0;
        const hasValidAvatar = isSafeAvatarUrl(activeCharacter.avatarUrl);
        const avatarFallbackChar = (activeCharacter.name || '伴').slice(0, 1);

        return (
          <>
            {/* Full Floating Companion Container (always kept mounted when docked so Live2D never reloads) */}
            <div
              data-testid="floating-orb-container"
              data-docked-edge={dockedEdge ?? ''}
              aria-hidden={isOpen || isDocked}
              style={{
                transform: `translate3d(${orbPos.x + rubberOffsetX}px, ${orbPos.y}px, 0)`,
                width: `${petDims.w}px`,
                height: `${petDims.h}px`,
                transition: isDragging
                  ? 'none'
                  : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className={`fixed top-0 left-0 z-40 group ${
                isOpen
                  ? 'hidden pointer-events-none'
                  : isDocked
                  ? 'opacity-0 pointer-events-none'
                  : 'opacity-100'
              }`}
            >
              {/* Compact Scrollable Speech Bubble Anchored Directly Above/Below Character Head */}
              {activeBubble && !isOpen && !isDocked && !isDragging && (
                <div
                  role="status"
                  aria-live="polite"
                  style={{
                    width: `${bubbleWidth}px`,
                    left: `${bubbleLeftRel}px`,
                  }}
                  onClick={() => {
                    if (activeBubble.isPat) {
                      setPatBubble(null);
                    } else {
                      onDismissLiveBubble();
                    }
                    setIsOpen(true);
                    setShowSettings(false);
                    setShowTavernPanel(false);
                    if (chatMode === 'casual') {
                      setChatMode('normal');
                    }
                    setAttachQuestion(true);
                  }}
                  title="点击展开 AI 助教继续追问"
                  className={`absolute ${
                    bubbleFlipBelow
                      ? 'top-[calc(100%+4px)]'
                      : 'bottom-[calc(100%+2px)]'
                  } bg-surface border border-brand-border rounded-xl shadow-lg px-2.5 py-2 cursor-pointer hover:border-brand transition-colors z-30`}
                >
                  {/* Speech Bubble Tail pointing cleanly toward character head */}
                  <span
                    aria-hidden="true"
                    style={{ left: `${tailLeftPx}px` }}
                    className={`pointer-events-none absolute w-2.5 h-2.5 rotate-45 bg-surface ${
                      bubbleFlipBelow
                        ? '-top-[6px] border-l border-t border-brand-border'
                        : '-bottom-[6px] border-r border-b border-brand-border'
                    }`}
                  />

                  {/* Minimal 1-line Header: Character Name + Tiny Dismiss X */}
                  <div className="relative z-10 flex items-center justify-between gap-1.5 mb-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeBubble.dotClass}`}
                      />
                      <span className="text-[11px] font-semibold text-ink truncate">
                        {activeBubble.characterName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeBubble.isPat) {
                          setPatBubble(null);
                        } else {
                          onDismissLiveBubble();
                        }
                      }}
                      aria-label="关闭气泡"
                      className="p-0.5 -mr-0.5 text-ink-3 hover:text-ink rounded cursor-pointer shrink-0 leading-none"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Scrollable Commentary Body */}
                  <div className="relative z-10 max-h-32 overflow-y-auto pr-1 live-bubble-scroll">
                    <p className="text-xs text-ink-2 leading-relaxed break-words">
                      {activeBubble.text}
                    </p>
                  </div>
                </div>
              )}

              {/* Frameless Transparent Interactive Pet Hit Surface (Zero Border/Radius/Background) */}
              <button
                type="button"
                data-testid="floating-orb-btn"
                tabIndex={isDocked ? -1 : 0}
                aria-label={
                  isOpen
                    ? '收起 AI 伴学助教'
                    : `打开 ${activeCharacter.name} AI 伴学助教（单击打开 · 双击摸头 · 按住拖动）`
                }
                aria-expanded={isOpen}
                title={`${activeCharacter.name} · 单击打开助教 · 双击摸头互动 · 按住拖动（向左右外推可贴边收纳）`}
                onPointerDown={handleOrbPointerDown}
                onPointerMove={handleOrbPointerMove}
                onPointerUp={(e) => finishOrbPointer(e, false)}
                onPointerCancel={(e) => finishOrbPointer(e, true)}
                className={`relative w-full h-full p-0 bg-transparent border-0 rounded-none shadow-none touch-none select-none focus-visible:outline-2 focus-visible:outline-brand transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                } ${
                  isDocked
                    ? 'scale-75 opacity-0'
                    : edgeDockPreview !== null
                    ? 'scale-[0.84] opacity-[0.68]'
                    : 'scale-100 opacity-100'
                }`}
              >
                {shouldRenderLive2d ? (
                  !suspendLive2d ? (
                    <Live2DPetCanvas
                      character={activeCharacter}
                      theme={theme}
                      reaction={effectiveCompanionReaction}
                      reactionNonce={effectiveCompanionReactionNonce}
                      reactionStyle={effectiveCompanionReactionStyle}
                      wrongStyle={wrongStyle}
                      isFever={isFever}
                      patNonce={patNonce}
                      live2dZipBlob={live2dZipBlob}
                      widthPx={petDims.w}
                      heightPx={petDims.h}
                      trackGaze={true}
                      paused={isOpen || isDocked}
                      onFallbackTo3D={handleLive2dFallback}
                    />
                  ) : null
                ) : shouldRender3DCanvas ? (
                  <Mascot3DPetCanvas
                    character={activeCharacter}
                    theme={theme}
                    proportion="normal"
                    reaction={effectiveCompanionReaction}
                    reactionNonce={effectiveCompanionReactionNonce}
                    reactionStyle={effectiveCompanionReactionStyle}
                    wrongStyle={wrongStyle}
                    isFever={isFever}
                    isDragging={isDragging}
                    dragVelocity={dragVelocity}
                    dropNonce={dropNonce}
                    glbBlob={shouldUseGlb ? glbBlob : null}
                    useGlb={shouldUseGlb}
                    glbClipMap={activeCharacter.glbClipMap}
                    widthPx={petDims.w}
                    heightPx={petDims.h}
                    onGlbError={() => setGlbFailed(true)}
                  />
                ) : (
                  <AnimatedPaperDoll2D
                    character={activeCharacter}
                    theme={theme}
                    proportion={mascotProportion}
                    reaction={effectiveCompanionReaction}
                    reactionNonce={effectiveCompanionReactionNonce}
                    reactionStyle={effectiveCompanionReactionStyle}
                    wrongStyle={wrongStyle}
                    isFever={isFever}
                    isTalking={
                      isStreaming || Boolean(liveBubble) || Boolean(patBubble)
                    }
                    isLateNightCare={isLateNightCare}
                    isStrictWarning={isStrictWarning}
                    isCasualChat={isOpen && !showSettings && chatMode === 'casual'}
                    consecutiveWrongCount={
                      currentLinkedContext
                        ? studyState.progressById[
                            currentLinkedContext.question.id
                          ]?.wrongCount ?? 0
                        : 0
                    }
                    intimacyLevel={intimacyLevelInfo.level}
                    isDragging={isDragging}
                    dragVelocity={dragVelocity}
                    dropNonce={dropNonce}
                    patNonce={patNonce}
                    widthPx={petDims.w}
                    heightPx={petDims.h}
                    trackGaze={true}
                  />
                )}
              </button>

              {/* Desktop Minimalist Hover Bar (- / + / Settings) — hidden completely below 768px */}
              {!isOpen && !isDragging && !isDocked && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="hidden md:inline-flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-surface/95 border border-line shadow-sm whitespace-nowrap absolute -bottom-7 left-1/2 -translate-x-1/2 z-20 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 pointer-events-none group-hover:pointer-events-auto focus-within:pointer-events-auto"
                >
                  <button
                    type="button"
                    disabled={mascotScale <= MIN_MASCOT_SCALE + 0.001}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeMascotScale(mascotScale - 0.15);
                    }}
                    aria-label="缩小悬浮学伴"
                    title={`缩小悬浮学伴（当前 ${Math.round(mascotScale * 100)}%）`}
                    className="w-5 h-5 inline-flex items-center justify-center rounded-full text-ink-2 hover:text-brand-text hover:bg-subtle disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <Minus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={mascotScale >= MAX_MASCOT_SCALE - 0.001}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeMascotScale(mascotScale + 0.15);
                    }}
                    aria-label="放大悬浮学伴"
                    title={`放大悬浮学伴（当前 ${Math.round(mascotScale * 100)}%）`}
                    className="w-5 h-5 inline-flex items-center justify-center rounded-full text-ink-2 hover:text-brand-text hover:bg-subtle disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                  </button>
                  <span
                    aria-hidden="true"
                    className="w-px h-3 bg-line/80 mx-0.5 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCharacterManager();
                    }}
                    aria-label="角色与形态设置"
                    title="角色与形态设置"
                    className="w-5 h-5 inline-flex items-center justify-center rounded-full text-ink-2 hover:text-brand-text hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <Settings className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Edge-Dock Preview Ghost + Minimal Hint while pushing decisively past left/right edge */}
            {!isOpen && !isDocked && isDragging && edgeDockPreview !== null && (
              <div
                data-testid="orb-dock-preview"
                data-preview-edge={edgeDockPreview}
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${dockTabY}px, 0)`,
                }}
                className={`fixed top-0 z-[41] pointer-events-none flex items-center gap-2 transition-all duration-200 ${
                  edgeDockPreview === 'left'
                    ? 'left-0 flex-row'
                    : 'right-0 flex-row-reverse'
                }`}
              >
                <div
                  className={`h-12 w-[34px] flex items-center bg-surface/80 backdrop-blur-sm border border-brand-border/90 shadow-md opacity-85 ${
                    edgeDockPreview === 'left'
                      ? 'border-l-0 rounded-r-full pl-[1px] pr-[4px] justify-end'
                      : 'border-r-0 rounded-l-full pr-[1px] pl-[4px] justify-start'
                  }`}
                >
                  <div className="w-7 h-7 rounded-full overflow-hidden ring-1 ring-brand-border/80 bg-brand-soft flex items-center justify-center shrink-0">
                    {hasValidAvatar ? (
                      <img
                        src={activeCharacter.avatarUrl}
                        alt=""
                        className="w-full h-full object-cover opacity-90"
                        draggable={false}
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-brand-text">
                        {avatarFallbackChar}
                      </span>
                    )}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-surface/92 border border-brand-border/80 shadow-sm text-[11px] font-medium text-brand-text whitespace-nowrap">
                  松手贴边收纳
                </span>
              </div>
            )}

            {/* Docked Micro-Transparent Half-Circle Avatar Tab */}
            {!isOpen && isDocked && (
              <button
                type="button"
                data-testid="orb-docked-tab"
                data-docked-edge={dockedEdge}
                aria-label={`展开悬浮学伴 ${activeCharacter.name}（轻点或向内拉出展开，上下拖动可调整高度）`}
                title={`轻点或向内拉出展开 ${activeCharacter.name} · 上下拖动可调高度`}
                onPointerDown={handleDockTabPointerDown}
                onPointerMove={handleDockTabPointerMove}
                onPointerUp={(e) => finishDockTabPointer(e, false)}
                onPointerCancel={(e) => finishDockTabPointer(e, true)}
                style={{
                  transform: `translate3d(${dockTabPullOffset}px, ${dockTabY}px, 0)`,
                }}
                className={`fixed top-0 z-40 h-12 w-[34px] flex items-center bg-surface/92 backdrop-blur-sm border border-brand-border/80 shadow-[0_2px_10px_rgba(15,23,42,0.12)] opacity-60 hover:opacity-95 active:opacity-100 transition-[opacity,background-color,box-shadow] duration-250 ease-out touch-none select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-brand ${
                  dockedEdge === 'left'
                    ? 'left-0 border-l-0 rounded-r-full pl-[1px] pr-[4px] justify-end'
                    : 'right-0 border-r-0 rounded-l-full pr-[1px] pl-[4px] justify-start'
                }`}
              >
                <span className="relative w-7 h-7 rounded-full overflow-hidden ring-1 ring-brand-border/75 bg-brand-soft flex items-center justify-center shrink-0">
                  {hasValidAvatar ? (
                    <img
                      src={activeCharacter.avatarUrl}
                      alt={activeCharacter.name}
                      className="w-full h-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <span className="text-xs font-bold text-brand-text">
                      {avatarFallbackChar}
                    </span>
                  )}
                </span>
                {Boolean(liveBubble) && (
                  <span
                    data-testid="orb-docked-unread-dot"
                    aria-hidden="true"
                    className={`absolute top-1.5 w-2 h-2 rounded-full bg-brand ring-2 ring-surface animate-pulse ${
                      dockedEdge === 'left' ? 'right-1' : 'left-1'
                    }`}
                  />
                )}
              </button>
            )}
          </>
        );
      })()}

      {/* Slim Anti-Bloat Multi-Turn AI Tutor Window (Desktop Free-Drag Aspect-Ratio Window / Mobile 3-Stop Bottom Sheet) */}
      {isOpen && (() => {
        const isMobileKeyboardOpen =
          !isDesktopWindow && visualViewportState.keyboardOpen;

        return (
        <>
          {/* Mobile backdrop kept independent of visualViewport pan so full screen stays dimmed */}
          {!isDesktopWindow && mobileSheetStop !== 'half' && (
            <div
              onClick={closeAiDrawer}
              className="fixed inset-0 z-[74] bg-black/35 transition-opacity duration-200 touch-none"
              aria-hidden="true"
            />
          )}

          <div
            data-testid="ai-tutor-overlay"
            style={
              isDesktopWindow || visualViewportState.height === null
                ? undefined
                : {
                    top: `${visualViewportState.offsetTop}px`,
                    bottom: 'auto',
                    height: `${visualViewportState.height}px`,
                  }
            }
            className={
              isDesktopWindow
                ? 'fixed inset-0 z-[75] pointer-events-none'
                : 'fixed inset-0 z-[75] pointer-events-none flex flex-col justify-end'
            }
            role="dialog"
            aria-modal="false"
            aria-label="AI 伴学助教"
          >
            <aside
              style={
                isDesktopWindow
                  ? {
                      left: `${desktopRect.x}px`,
                      top: `${desktopRect.y}px`,
                      width: `${desktopRect.width}px`,
                      height: `${desktopRect.height}px`,
                    }
                  : {
                      height: isMobileKeyboardOpen
                        ? 'calc(100% - 8px)'
                        : `${getCurrentMobileSheetHeightPx()}px`,
                      maxHeight: 'calc(100% - 8px)',
                    }
              }
              className={
                isDesktopWindow
                  ? `pointer-events-auto fixed bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden ${
                      isWindowMoving || activeResizeCorner
                        ? 'select-none transition-none'
                        : 'transition-shadow duration-150'
                    }`
                  : `pointer-events-auto relative w-full bg-surface border-t border-x border-line rounded-t-2xl shadow-2xl flex flex-col overflow-hidden ${
                      mobileDragHeightPx !== null
                        ? 'select-none transition-none'
                        : isMobileKeyboardOpen
                          ? 'transition-none'
                          : 'transition-[height] duration-200 ease-out'
                    }`
              }
            >
            {/* Desktop 4-Corner Fixed Aspect-Ratio Resize Handles (Anchors Opposite Corner) */}
            {isDesktopWindow && (
              <>
                <div
                  role="separator"
                  aria-label="左上角等比缩放窗口"
                  title="拖拽等比缩放窗口"
                  onPointerDown={(e) => handleCornerResizePointerDown('nw', e)}
                  onPointerMove={handleCornerResizePointerMove}
                  onPointerUp={handleCornerResizePointerEnd}
                  onPointerCancel={handleCornerResizePointerEnd}
                  className="absolute top-0 left-0 w-3.5 h-3.5 cursor-nwse-resize z-30 touch-none"
                />
                <div
                  role="separator"
                  aria-label="右上角等比缩放窗口"
                  title="拖拽等比缩放窗口"
                  onPointerDown={(e) => handleCornerResizePointerDown('ne', e)}
                  onPointerMove={handleCornerResizePointerMove}
                  onPointerUp={handleCornerResizePointerEnd}
                  onPointerCancel={handleCornerResizePointerEnd}
                  className="absolute top-0 right-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
                />
                <div
                  role="separator"
                  aria-label="左下角等比缩放窗口"
                  title="拖拽等比缩放窗口"
                  onPointerDown={(e) => handleCornerResizePointerDown('sw', e)}
                  onPointerMove={handleCornerResizePointerMove}
                  onPointerUp={handleCornerResizePointerEnd}
                  onPointerCancel={handleCornerResizePointerEnd}
                  className="absolute bottom-0 left-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
                />
                <div
                  role="separator"
                  aria-label="右下角等比缩放窗口"
                  title="拖拽等比缩放窗口"
                  onPointerDown={(e) => handleCornerResizePointerDown('se', e)}
                  onPointerMove={handleCornerResizePointerMove}
                  onPointerUp={handleCornerResizePointerEnd}
                  onPointerCancel={handleCornerResizePointerEnd}
                  className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize z-30 touch-none flex items-end justify-end p-1 text-ink-3/70 hover:text-brand-text transition-colors"
                >
                  <svg
                    viewBox="0 0 10 10"
                    className="w-2.5 h-2.5 pointer-events-none"
                    aria-hidden="true"
                  >
                    <path
                      d="M9 1L1 9M9 5L5 9M9 8.5L8.5 9"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              </>
            )}

            {/* Top Drag Navigation Bar with Horizontal Pill Handle (Desktop/Tablet Position Drag & Mobile 3-Stop Sheet Drag) */}
            {isDesktopWindow ? (
              <div
                role="separator"
                aria-label="按住顶部导航条拖拽悬浮窗位置（双击恢复默认位置与大小）"
                title="按住拖拽悬浮窗位置 · 双击恢复默认位置与大小"
                onPointerDown={handleHeaderPointerDown}
                onPointerMove={handleHeaderPointerMove}
                onPointerUp={handleHeaderPointerEnd}
                onPointerCancel={handleHeaderPointerEnd}
                onDoubleClick={handleHeaderDoubleClick}
                className={`h-6 px-4 bg-elevated/90 hover:bg-subtle/90 border-b border-line-soft flex items-center justify-center shrink-0 touch-none select-none group/dragbar transition-colors ${
                  isWindowMoving ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <div
                  className={`h-1.5 rounded-full transition-all duration-150 ${
                    isWindowMoving
                      ? 'w-14 bg-brand'
                      : 'w-11 bg-ink-3/45 group-hover/dragbar:w-13 group-hover/dragbar:bg-brand/80'
                  }`}
                />
              </div>
            ) : (
              <div
                role="separator"
                aria-label="上下拖拽调节助教抽屉高度（半屏看题 / 标准 / 全屏）"
                title="上下拖拽切换半屏看题(52%)、标准(76%)、全屏(92%)，快速下滑关闭"
                onPointerDown={startMobileSheetDrag}
                onPointerMove={moveMobileSheetDrag}
                onPointerUp={(e) => endMobileSheetDrag(e, true)}
                onPointerCancel={(e) => endMobileSheetDrag(e, false)}
                className="pt-2 pb-1 px-4 flex items-center justify-center bg-surface shrink-0 touch-none select-none cursor-ns-resize"
              >
                <div className="w-10 h-1.5 rounded-full bg-line-soft border border-line/70" />
              </div>
            )}

            {/* Compact Drawer Header: Pure Circular Avatar Entry + Right Action Group */}
            <header
              onPointerDown={handleHeaderPointerDown}
              onPointerMove={handleHeaderPointerMove}
              onPointerUp={handleHeaderPointerEnd}
              onPointerCancel={handleHeaderPointerEnd}
              onDoubleClick={handleHeaderDoubleClick}
              title={
                isDesktopWindow
                  ? '按住标题栏空白处自由拖拽，双击空白处恢复默认位置与尺寸'
                  : undefined
              }
              className={`px-2.5 md:px-3.5 py-1.5 border-b border-line flex items-center justify-between gap-2 flex-nowrap bg-surface shrink-0 select-none touch-none ${
                isDesktopWindow
                  ? isWindowMoving
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : ''
              }`}
            >
              <button
                type="button"
                data-no-drag="true"
                onClick={onOpenCharacterManager}
                title={`点击管理/切换角色：${activeCharacter.name}`}
                aria-label={`点击管理/切换角色：${activeCharacter.name}`}
                className="relative w-8 h-8 shrink-0 rounded-full p-0 transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer group/avatar"
              >
                <div
                  className={`w-8 h-8 rounded-full overflow-hidden border border-brand-border/90 bg-brand-soft flex items-center justify-center shadow-xs group-hover/avatar:border-brand transition-colors ${
                    intimacyLevelInfo.nicknameUnlocked ? 'lv3-avatar-halo' : ''
                  }`}
                >
                  {avatarBroken || !activeCharacter.avatarUrl ? (
                    <Sparkles
                      className="w-4 h-4 text-brand-text"
                      aria-hidden="true"
                    />
                  ) : (
                    <img
                      src={activeCharacter.avatarUrl}
                      alt={`${activeCharacter.name}头像`}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarBroken(true)}
                      className="w-full h-full object-cover object-top"
                    />
                  )}
                </div>
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-surface border border-brand-border text-brand-text flex items-center justify-center shadow-xs pointer-events-none"
                >
                  <Edit3 className="w-2 h-2" />
                </span>
              </button>

              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={() => {
                    setShowTavernPanel((v) => {
                      if (!v) setShowSettings(false);
                      return !v;
                    });
                  }}
                  aria-expanded={showTavernPanel}
                  title="角色扮演设定：自定义你的人设与轻量世界书（Lorebook）"
                  className={`inline-flex items-center justify-center gap-1 h-8 min-w-[32px] px-2 sm:px-2.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showTavernPanel
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink hover:bg-subtle'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">角色扮演</span>
                </button>

                <button
                  type="button"
                  data-no-drag="true"
                  data-testid="drawer-live-comment-btn"
                  onClick={handleToggleLiveAiCommentGuarded}
                  aria-pressed={aiConfig.provider === 'site_free' ? false : liveAiComment}
                  title={
                    aiConfig.provider === 'site_free'
                      ? '免Key公共池暂不支持实时点评，切换至「Gemini Key」或「自定义渠道」后可用'
                      : '开关做题实时 AI 点评（默认关闭节省额度，推荐轻量模型）'
                  }
                  className={`inline-flex items-center justify-center gap-1 h-8 px-1.5 sm:px-2 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    aiConfig.provider === 'site_free'
                      ? 'bg-elevated border-line text-ink-3 opacity-55 hover:opacity-75'
                      : liveAiComment
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-3 hover:text-ink hover:bg-subtle'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    点评{aiConfig.provider !== 'site_free' && liveAiComment ? '开' : '关'}
                  </span>
                </button>

                <button
                  type="button"
                  data-no-drag="true"
                  onClick={() => {
                    setShowSettings((s) => {
                      if (!s) setShowTavernPanel(false);
                      return !s;
                    });
                  }}
                  aria-expanded={showSettings}
                  title="切换模型、3D 悬浮学伴比例与渠道配置"
                  className={`inline-flex items-center justify-center gap-1 h-8 px-1.5 sm:px-2 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap min-w-0 cursor-pointer ${
                    showSettings
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink hover:bg-subtle'
                  }`}
                >
                  <SlidersHorizontal
                    className="w-3.5 h-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="max-w-[78px] truncate">{shortModelLabel}</span>
                </button>

                {messages.length > 0 && !showSettings && !showTavernPanel && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={handleClearChat}
                    aria-label={chatMode === 'casual' ? '开启新对话' : '清空对话历史'}
                    title={chatMode === 'casual' ? '开启新对话' : '清空对话'}
                    className="w-8 h-8 shrink-0 flex items-center justify-center text-ink-3 hover:text-err-text hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag="true"
                  onClick={closeAiDrawer}
                  aria-label="关闭助教面板"
                  className="w-8 h-8 shrink-0 flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </header>

            {/* Single-Row Context Strip + Compact Intimacy Capsule (hidden on mobile while keyboard is open or inside Tavern subview) */}
            {!isMobileKeyboardOpen && !showTavernPanel && (
            <div className="border-b border-line-soft bg-elevated shrink-0">
              <div className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2 text-xs text-ink-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {chatMode === 'casual' ? (
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <label
                        htmlFor="tavern-scene-select"
                        className="text-[11px] text-ink-3 whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span className="hidden sm:inline">场景</span>
                      </label>
                      <select
                        id="tavern-scene-select"
                        value={tavernStore.activeSceneId}
                        onChange={(e) =>
                          handleChangeScene(e.target.value as TavernScenePresetId)
                        }
                        className="min-w-0 flex-1 max-w-[180px] h-6 px-1.5 text-[11px] font-medium text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand truncate cursor-pointer"
                      >
                        {TAVERN_SCENE_PRESETS.map((scene) => (
                          <option key={scene.id} value={scene.id}>
                            {scene.label}
                          </option>
                        ))}
                      </select>
                      {casualMessages.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearChat}
                          title="开启新对话"
                          className="text-[11px] font-medium text-brand-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          新对话
                        </button>
                      )}
                    </div>
                  ) : hasLinkedQuestion && currentLinkedContext ? (
                    <>
                      <div className="min-w-0 flex-1">
                        {activeTab === 'wrong' && wrongQuestions.length > 1 ? (
                          <div className="flex items-center gap-1 min-w-0">
                            <label
                              htmlFor="ai-wrong-question-picker"
                              className="sr-only"
                            >
                              选择关联的错题
                            </label>
                            <select
                              id="ai-wrong-question-picker"
                              value={currentLinkedContext.question.id}
                              onChange={(e) =>
                                onSelectWrongQuestion(e.target.value)
                              }
                              className="min-w-0 w-full h-6 px-1.5 text-[11px] font-medium text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand truncate cursor-pointer"
                            >
                              {wrongQuestions.map((wq) => {
                                const wc =
                                  studyState.progressById[wq.id]?.wrongCount ??
                                  1;
                                return (
                                  <option key={wq.id} value={wq.id}>
                                    错题·第{wq.order}题（错{wc}次）
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        ) : (
                          <span className="block text-[11px] truncate">
                            {currentLinkedContext.source === 'wrong'
                              ? `错题 第${currentLinkedContext.question.order}题`
                              : currentLinkedContext.source === 'exam'
                              ? `模拟/挑战 第${currentLinkedContext.question.order}题 · ${currentLinkedContext.question.chapterLabel}`
                              : `第${currentLinkedContext.question.order}题 · ${currentLinkedContext.question.chapterLabel}`}
                          </span>
                        )}
                      </div>

                      <label className="inline-flex items-center gap-1 text-[11px] text-ink-2 whitespace-nowrap shrink-0 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={attachQuestion}
                          onChange={(e) => setAttachQuestion(e.target.checked)}
                          className="accent-[var(--color-brand)] rounded cursor-pointer"
                        />
                        附带本题
                      </label>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] truncate tabular-nums">
                        已练 {studySnapshot.practicedCount}/
                        {studySnapshot.totalQuestions} · 错题{' '}
                        {studySnapshot.wrongActiveCount}
                      </span>
                      {activeTab !== 'practice' && !inExamMode && (
                        <button
                          type="button"
                          onClick={() => onGoPractice()}
                          className="text-[11px] font-medium text-brand-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          去刷题
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Clickable Compact Intimacy & Mood Capsule */}
                <button
                  type="button"
                  onClick={() => setShowIntimacyDetail((v) => !v)}
                  aria-expanded={showIntimacyDetail}
                  title="查看亲密度等级、羁绊状态与专属称呼"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    showIntimacyDetail || isFever
                      ? 'bg-brand-soft border-brand-border text-brand-text'
                      : 'bg-surface border-line text-brand-text hover:border-brand-border'
                  }`}
                >
                  <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>{expSummaryLabel}</span>
                  {isFever && (
                    <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                </button>
              </div>

              {chatMode === 'casual' && tavernStore.activeSceneId === 'custom' && (
                <div className="px-3.5 pb-1.5">
                  <input
                    type="text"
                    maxLength={120}
                    value={tavernStore.customSceneText}
                    onChange={(e) => handleChangeCustomSceneText(e.target.value)}
                    placeholder="输入自定义氛围或场景（如：雨天医院值班室休息区，窗外在下雨…）"
                    className="w-full h-7 px-2.5 text-[11px] text-ink placeholder:text-ink-3 bg-surface border border-line rounded-md focus:outline-none focus:border-brand"
                  />
                </div>
              )}

              {/* Expandable Intimacy Progress & Lv.3+ Nickname Drawer */}
              {showIntimacyDetail && (
                <div className="px-3.5 pb-2.5 pt-1 border-t border-line-soft space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      Lv.{intimacyLevelInfo.level} · {intimacyLevelInfo.title}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-ink-3 tabular-nums">
                      {isFever && (
                        <span className="inline-flex items-center gap-0.5 text-brand-text font-medium">
                          <Flame className="w-3 h-3" aria-hidden="true" />
                          Fever 1.5x
                        </span>
                      )}
                      {isLateNightCare && (
                        <span className="inline-flex items-center gap-0.5 text-brand-text">
                          <Moon className="w-3 h-3" aria-hidden="true" />
                          深夜关怀
                        </span>
                      )}
                      <span>
                        {intimacyLevelInfo.isMax
                          ? `${activeBond.exp} EXP（满级）`
                          : `${activeBond.exp} / ${intimacyLevelInfo.nextExp} EXP`}
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 bg-subtle rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand rounded-full transition-all duration-300"
                      style={{ width: `${intimacyLevelInfo.progressPct}%` }}
                    />
                  </div>

                  {companionPromptContext.equippedTitle && (
                    <p className="text-[11px] text-brand-text">
                      当前佩戴称号：{companionPromptContext.equippedTitle}
                    </p>
                  )}

                  {intimacyLevelInfo.nicknameUnlocked ? (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <label
                        htmlFor="companion-nickname-input"
                        className="text-[11px] text-ink-2 whitespace-nowrap shrink-0"
                      >
                        专属称呼
                      </label>
                      <input
                        id="companion-nickname-input"
                        type="text"
                        maxLength={16}
                        value={nicknameDraft}
                        onChange={(e) => setNicknameDraft(e.target.value)}
                        placeholder={`让${activeCharacter.name}怎么称呼你？`}
                        className="flex-1 min-w-0 h-7 px-2 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-md focus:outline-none focus:border-brand"
                      />
                      <button
                        type="button"
                        onClick={handleSaveNickname}
                        className="h-7 px-2.5 text-[11px] font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {nicknameSaved ? '已保存' : '保存'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-ink-3">
                      答对新题 +5 · 攻克错题 +10 · 费曼高评级最高 +25 · 升至 Lv.3 解锁专属称呼与头像光环
                    </p>
                  )}
                </div>
              )}
            </div>
            )}

            {liveCommentPoolHint && (
              <div
                role="status"
                data-testid="live-comment-pool-hint"
                className="mx-4 mt-2 px-3 py-2 rounded-lg bg-elevated border border-line text-[11px] text-ink-2 leading-relaxed flex items-center justify-between gap-2 shrink-0"
              >
                <span>{liveCommentPoolHint}</span>
                <button
                  type="button"
                  onClick={() => setLiveCommentPoolHint(null)}
                  aria-label="关闭提示"
                  className="text-ink-3 hover:text-ink shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Model & Custom Channel Settings Panel OR Slim Chat Area */}
            {showSettings ? (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 py-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    模型切换与渠道配置
                  </h3>
                  <p className="text-[11px] text-ink-3 mt-0.5 leading-relaxed">
                    支持免Key公共池公益直连（免填密钥开箱即用），也可切换至自备 Gemini Key 或自定义 OpenAI 兼容渠道
                  </p>
                </div>

                {/* Channel Mode Toggle (3 Tabs: 免Key公共池 / Gemini Key / 自定义渠道) */}
                <div
                  role="group"
                  aria-label="AI 渠道类型"
                  className="grid grid-cols-3 gap-1 p-1 bg-subtle border border-line-soft rounded-xl"
                >
                  <button
                    type="button"
                    data-testid="ai-channel-tab-site-free"
                    onClick={() => {
                      setAiConfig((prev) => ({ ...prev, provider: 'site_free' }));
                      setGeminiFeedback(null);
                      setModelsFeedback(null);
                    }}
                    className={`py-1.5 px-1.5 text-center rounded-lg border transition-all cursor-pointer min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 ${
                      aiConfig.provider === 'site_free'
                        ? 'bg-surface text-brand-text border-brand-border shadow-xs font-semibold'
                        : 'border-transparent text-ink-2 hover:text-ink hover:bg-surface/40 font-medium'
                    }`}
                  >
                    <span className="block text-xs truncate leading-tight">
                      免Key公共池
                    </span>
                    <span className="block text-[10px] opacity-75 truncate mt-0.5 leading-tight">
                      公益直连
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="ai-channel-tab-builtin"
                    onClick={() => {
                      setAiConfig((prev) => ({ ...prev, provider: 'builtin' }));
                      setSiteFreeFeedback(null);
                      setModelsFeedback(null);
                    }}
                    className={`py-1.5 px-1.5 text-center rounded-lg border transition-all cursor-pointer min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 ${
                      aiConfig.provider === 'builtin'
                        ? 'bg-surface text-brand-text border-brand-border shadow-xs font-semibold'
                        : 'border-transparent text-ink-2 hover:text-ink hover:bg-surface/40 font-medium'
                    }`}
                  >
                    <span className="block text-xs truncate leading-tight">
                      Gemini Key
                    </span>
                    <span className="block text-[10px] opacity-75 truncate mt-0.5 leading-tight">
                      自备密钥
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="ai-channel-tab-custom"
                    onClick={() => {
                      setAiConfig((prev) => ({ ...prev, provider: 'custom' }));
                      setSiteFreeFeedback(null);
                      setGeminiFeedback(null);
                    }}
                    className={`py-1.5 px-1.5 text-center rounded-lg border transition-all cursor-pointer min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 ${
                      aiConfig.provider === 'custom'
                        ? 'bg-surface text-brand-text border-brand-border shadow-xs font-semibold'
                        : 'border-transparent text-ink-2 hover:text-ink hover:bg-surface/40 font-medium'
                    }`}
                  >
                    <span className="block text-xs truncate leading-tight">
                      自定义渠道
                    </span>
                    <span className="block text-[10px] opacity-75 truncate mt-0.5 leading-tight">
                      Key / URL
                    </span>
                  </button>
                </div>

                {aiConfig.provider === 'site_free' ? (
                  <div
                    data-testid="ai-channel-panel-site-free"
                    className="space-y-3"
                  >
                    {/* Same-Origin Proxy Status Strip */}
                    <div
                      data-testid="site-free-proxy-strip"
                      className="px-3 py-2 rounded-xl bg-elevated border border-line flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            publicPoolStatus && !publicPoolStatus.enabled
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-[11px] font-medium text-ink-2 truncate">
                          ☑ 已默认走本站同源代理（部署后国内免梯子）
                        </span>
                      </div>
                      {publicPoolStatus && !publicPoolStatus.enabled && (
                        <span
                          data-testid="site-free-paused-badge"
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 shrink-0"
                        >
                          公共池已暂停
                        </span>
                      )}
                    </div>

                    {/* Compact Today's Public Pool Quota Card */}
                    <div
                      data-testid="site-free-quota-card"
                      className="p-3 rounded-xl bg-elevated border border-line space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-ink">
                            今日公共池额度
                          </span>
                          {publicPoolStatus?.dateKey && (
                            <span className="text-[10px] text-ink-3 tabular-nums">
                              · {publicPoolStatus.dateKey}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void refreshPublicPoolStatus()}
                          disabled={loadingPublicPoolStatus}
                          aria-label="刷新今日公共池额度"
                          title="刷新今日额度"
                          className="inline-flex items-center gap-1 text-[10.5px] text-ink-3 hover:text-ink disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              loadingPublicPoolStatus ? 'animate-spin' : ''
                            }`}
                            aria-hidden="true"
                          />
                          刷新
                        </button>
                      </div>

                      {publicPoolStatus && !publicPoolStatus.enabled && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 leading-relaxed">
                          站长已暂时暂停免Key公共池，请切换至第 2 栏「Gemini Key」填入个人密钥继续使用。
                        </p>
                      )}

                      <div className="space-y-2">
                        {(
                          publicPoolStatus?.models ?? [
                            {
                              id: 'gemini-3.5-flash-lite' as const,
                              used: 0,
                              limit: 500,
                              remaining: 500,
                            },
                            {
                              id: 'gemini-3.1-flash-lite' as const,
                              used: 0,
                              limit: 500,
                              remaining: 500,
                            },
                          ]
                        ).map((q) => {
                          const label =
                            q.id === 'gemini-3.5-flash-lite'
                              ? '3.5 Flash Lite'
                              : '3.1 Flash Lite';
                          const pctRemaining =
                            q.limit > 0
                              ? Math.max(
                                  0,
                                  Math.min(100, Math.round((q.remaining / q.limit) * 100))
                                )
                              : 0;
                          return (
                            <div key={q.id} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-medium text-ink-2">
                                  {label}
                                </span>
                                <span className="text-ink-3 tabular-nums">
                                  今日剩余{' '}
                                  <strong className="font-semibold text-ink">
                                    {q.remaining}
                                  </strong>{' '}
                                  / {q.limit}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    pctRemaining > 25
                                      ? 'bg-brand'
                                      : pctRemaining > 10
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${pctRemaining}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10.5px] text-ink-3 leading-snug">
                          遇晚高峰限流自动互补切换 · 每日随美西时间重置
                        </p>
                        <button
                          type="button"
                          data-testid="test-site-free-btn"
                          disabled={testingSiteFreeConn}
                          onClick={() => void handleTestSiteFreeConnection()}
                          className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft hover:opacity-90 border border-brand-border rounded-md transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {testingSiteFreeConn ? (
                            <Loader2
                              className="w-3 h-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          )}
                          测试通道
                        </button>
                      </div>

                      {siteFreeFeedback && (
                        <p
                          role="status"
                          data-testid="site-free-feedback"
                          className={`text-[11px] leading-relaxed p-2 rounded-lg border ${
                            siteFreeFeedback.type === 'ok'
                              ? 'bg-ok-bg border-ok-border text-ok-text'
                              : 'bg-err-bg border-err-border text-err-text'
                          }`}
                        >
                          {siteFreeFeedback.text}
                        </p>
                      )}
                    </div>

                    {/* Strictly 2 Allowlisted Free Model Cards */}
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-ink-2">
                        选择公共池模型（仅开放以下 2 款轻量高速模型）
                      </p>
                      {SITE_FREE_GEMINI_MODELS.map((m) => {
                        const activeFreeModel =
                          aiConfig.siteFreeModel ?? 'gemini-3.5-flash-lite';
                        const selected = activeFreeModel === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            data-testid={`site-free-model-${m.id}`}
                            onClick={() =>
                              setAiConfig((prev) => ({
                                ...prev,
                                provider: 'site_free',
                                siteFreeModel: m.id,
                              }))
                            }
                            className={`w-full p-3 text-left rounded-xl border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                              selected
                                ? 'bg-brand-soft border-brand-border text-ink'
                                : 'bg-elevated border-line hover:bg-subtle text-ink'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-xs font-semibold text-ink">
                                  {m.label}
                                </p>
                                <span className="text-[10px] font-mono text-ink-3">
                                  {m.id}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-3 leading-relaxed">
                                {m.description}
                              </p>
                            </div>
                            {selected && (
                              <Check
                                className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-ink-3 leading-relaxed">
                      免Key公共池请勿发送个人敏感隐私信息
                    </p>
                  </div>
                ) : aiConfig.provider === 'builtin' ? (
                  <div className="space-y-3.5">
                    {/* Google Gemini API Key Input (NO Base URL input) */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="gemini-manual-api-key"
                        className="block text-xs font-medium text-ink-2"
                      >
                        Google Gemini API Key
                      </label>
                      <div className="relative">
                        <input
                          ref={geminiKeyInputRef}
                          id="gemini-manual-api-key"
                          type={showGeminiKey ? 'text' : 'password'}
                          autoComplete="off"
                          spellCheck={false}
                          value={aiConfig.geminiApiKey ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAiConfig((prev) => ({
                              ...prev,
                              geminiApiKey: val,
                            }));
                            if (
                              geminiFeedback?.type === 'err' &&
                              isGeminiKeyMissingError(geminiFeedback.text)
                            ) {
                              setGeminiFeedback(null);
                            }
                          }}
                          placeholder="请输入 Google AI Studio API Key（以 AIza 开头）"
                          className="w-full h-10 pl-3 pr-10 text-xs font-mono placeholder:font-sans text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                        />
                        <button
                          type="button"
                          onClick={() => setShowGeminiKey((v) => !v)}
                          aria-label={showGeminiKey ? '隐藏 Gemini 密钥' : '显示 Gemini 密钥'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-3 hover:text-ink cursor-pointer"
                        >
                          {showGeminiKey ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {/* Compact Action Bar */}
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={testingGeminiConn}
                            onClick={() => void handleTestGeminiConnection()}
                            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft hover:opacity-90 border border-brand-border rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            {testingGeminiConn ? (
                              <Loader2
                                className="w-3 h-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check className="w-3 h-3" aria-hidden="true" />
                            )}
                            测试连接
                          </button>
                          <button
                            type="button"
                            disabled={!(aiConfig.geminiApiKey ?? '').length}
                            onClick={() => {
                              setAiConfig((prev) => ({
                                ...prev,
                                geminiApiKey: '',
                              }));
                              setGeminiAvailableModels([]);
                              setGeminiFeedback({
                                type: 'ok',
                                text: '已清空本地保存的 Google Gemini API Key。',
                              });
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-err-text bg-elevated hover:bg-err-bg border border-line hover:border-err-border rounded-md transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            清空 Key
                          </button>
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] text-ink-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={aiConfig.geminiUseProxy !== false}
                            onChange={(e) =>
                              setAiConfig((prev) => ({
                                ...prev,
                                geminiUseProxy: e.target.checked,
                              }))
                            }
                            className="accent-[var(--color-brand)] rounded cursor-pointer"
                          />
                          <span>优先走本站同源代理（部署后国内免梯子）</span>
                        </label>
                      </div>

                      <p className="text-[11px] text-ink-3 leading-relaxed">
                        密钥仅保存在当前浏览器本地（localStorage），不会上传至第三方或写入云端数据库
                      </p>

                      {geminiFeedback && (
                        <p
                          role="status"
                          className={`text-[11px] leading-relaxed p-2 rounded-lg border ${
                            geminiFeedback.type === 'ok'
                              ? 'bg-ok-bg border-ok-border text-ok-text'
                              : 'bg-err-bg border-err-border text-err-text'
                          }`}
                        >
                          {geminiFeedback.text}
                        </p>
                      )}
                    </div>

                    {/* 4 Preset Model Cards + Fetch Latest Models */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink-2">
                          选择 Gemini 模型
                        </p>
                        <button
                          type="button"
                          disabled={fetchingGeminiModels}
                          onClick={() => void handleFetchGeminiModels()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-text hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {fetchingGeminiModels ? (
                            <Loader2
                              className="w-3 h-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          )}
                          拉取可用模型
                        </button>
                      </div>

                      {BUILTIN_GEMINI_MODELS.map((m) => {
                        const hasOverride =
                          (aiConfig.geminiCustomModel ?? '').trim().length > 0;
                        const selected =
                          !hasOverride && aiConfig.builtinModel === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setAiConfig((prev) => ({
                                ...prev,
                                builtinModel: m.id,
                                geminiCustomModel: '',
                              }))
                            }
                            className={`w-full p-3 text-left rounded-xl border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                              selected
                                ? 'bg-brand-soft border-brand-border text-ink'
                                : 'bg-elevated border-line hover:bg-subtle text-ink'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-xs font-semibold text-ink">
                                  {m.label}
                                </p>
                                <span className="text-[10px] font-mono text-ink-3">
                                  {m.id}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-3 leading-relaxed">
                                {m.description}
                              </p>
                            </div>
                            {selected && (
                              <Check
                                className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}

                      {/* Fetched Models One-Click Picker */}
                      {geminiAvailableModels.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <label
                            htmlFor="gemini-fetched-model-select"
                            className="block text-[11px] text-ink-3"
                          >
                            从账号可用模型中一键点选（共 {geminiAvailableModels.length} 个）：
                          </label>
                          <select
                            id="gemini-fetched-model-select"
                            value={
                              geminiAvailableModels.includes(
                                resolveEffectiveGeminiModel(aiConfig)
                              )
                                ? resolveEffectiveGeminiModel(aiConfig)
                                : ''
                            }
                            onChange={(e) => {
                              const picked = normalizeGeminiModelId(e.target.value);
                              if (!picked) return;
                              const matchingPreset = BUILTIN_GEMINI_MODELS.find(
                                (m) => m.id === picked
                              );
                              setAiConfig((prev) => ({
                                ...prev,
                                ...(matchingPreset
                                  ? {
                                      builtinModel: matchingPreset.id,
                                      geminiCustomModel: '',
                                    }
                                  : { geminiCustomModel: picked }),
                              }));
                            }}
                            className="w-full h-9 px-2.5 text-xs font-mono text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                          >
                            <option value="">
                              选择模型（支持 generateContent）
                            </option>
                            {geminiAvailableModels.map((modelId) => (
                              <option key={modelId} value={modelId}>
                                {modelId}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Compact Optional Manual Gemini Model ID Override */}
                      <div className="pt-1 space-y-1">
                        <label
                          htmlFor="gemini-custom-model-override"
                          className="block text-[11px] text-ink-3"
                        >
                          或手动指定 Gemini 模型 ID（选填，留空则使用上方卡片）
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id="gemini-custom-model-override"
                            type="text"
                            spellCheck={false}
                            value={aiConfig.geminiCustomModel ?? ''}
                            onChange={(e) =>
                              setAiConfig((prev) => ({
                                ...prev,
                                geminiCustomModel: e.target.value,
                              }))
                            }
                            placeholder={`当前生效：${formatGeminiModelDisplayName(aiConfig)}`}
                            className="flex-1 min-w-0 h-8 px-2.5 text-xs font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                          />
                          {(aiConfig.geminiCustomModel ?? '').trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                setAiConfig((prev) => ({
                                  ...prev,
                                  geminiCustomModel: '',
                                }))
                              }
                              className="h-8 px-2 text-[11px] text-ink-3 hover:text-ink bg-elevated border border-line rounded-lg cursor-pointer shrink-0"
                            >
                              恢复预设
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {/* Quick Base URL Presets */}
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-ink-2">
                        常用 OpenAI 兼容渠道快填
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_CHANNEL_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setAiConfig((prev) => ({
                                ...prev,
                                customBaseUrl: preset.baseUrl,
                                customModel:
                                  prev.customModel.trim() ||
                                  preset.suggestedModel,
                              }));
                              setModelsFeedback(null);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:text-brand-text bg-elevated hover:bg-brand-soft border border-line hover:border-brand-border rounded-md transition-colors cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Base URL */}
                    <div className="space-y-1">
                      <label
                        htmlFor="custom-channel-url"
                        className="block text-xs font-medium text-ink-2"
                      >
                        接口地址（Base URL，仅支持 HTTPS）
                      </label>
                      <input
                        id="custom-channel-url"
                        type="url"
                        value={aiConfig.customBaseUrl}
                        onChange={(e) =>
                          setAiConfig((prev) => ({
                            ...prev,
                            customBaseUrl: e.target.value,
                          }))
                        }
                        placeholder="https://api.openai.com/v1"
                        className="w-full h-10 px-3 text-xs font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                      />
                    </div>

                    {/* API Key */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="custom-channel-key"
                          className="block text-xs font-medium text-ink-2"
                        >
                          渠道 API Key
                        </label>
                        {aiConfig.customApiKey && (
                          <button
                            type="button"
                            onClick={() =>
                              setAiConfig((prev) => ({
                                ...prev,
                                customApiKey: '',
                              }))
                            }
                            className="text-[11px] text-err-text hover:underline cursor-pointer"
                          >
                            清空密钥
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="custom-channel-key"
                          type={showCustomKey ? 'text' : 'password'}
                          autoComplete="off"
                          value={aiConfig.customApiKey}
                          onChange={(e) =>
                            setAiConfig((prev) => ({
                              ...prev,
                              customApiKey: e.target.value,
                            }))
                          }
                          placeholder="sk-..."
                          className="w-full h-10 pl-3 pr-10 text-xs font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCustomKey((v) => !v)}
                          aria-label={showCustomKey ? '隐藏密钥' : '显示密钥'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-3 hover:text-ink cursor-pointer"
                        >
                          {showCustomKey ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-3 pt-0.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={aiConfig.sessionOnlyKey}
                          onChange={(e) =>
                            setAiConfig((prev) => ({
                              ...prev,
                              sessionOnlyKey: e.target.checked,
                            }))
                          }
                          className="accent-[var(--color-brand)] rounded cursor-pointer"
                        />
                        仅当前浏览器会话保存密钥（关闭页面自动清除）
                      </label>
                    </div>

                    {/* Model Name + Fetch Models */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="custom-channel-model"
                          className="block text-xs font-medium text-ink-2"
                        >
                          模型名称（Model ID）
                        </label>
                        <button
                          type="button"
                          disabled={fetchingModels}
                          onClick={() => void handleFetchCustomModels()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-text hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {fetchingModels ? (
                            <Loader2
                              className="w-3 h-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          )}
                          拉取可用模型
                        </button>
                      </div>
                      <input
                        id="custom-channel-model"
                        type="text"
                        value={aiConfig.customModel}
                        onChange={(e) =>
                          setAiConfig((prev) => ({
                            ...prev,
                            customModel: e.target.value,
                          }))
                        }
                        placeholder="例如：deepseek-chat、gpt-4o-mini"
                        className="w-full h-10 px-3 text-xs font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                      />

                      {fetchedModels.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <label
                            htmlFor="fetched-model-select"
                            className="block text-[11px] text-ink-3"
                          >
                            从渠道返回的模型中直接选择：
                          </label>
                          <select
                            id="fetched-model-select"
                            value={
                              fetchedModels.includes(aiConfig.customModel)
                                ? aiConfig.customModel
                                : ''
                            }
                            onChange={(e) => {
                              if (e.target.value) {
                                setAiConfig((prev) => ({
                                  ...prev,
                                  customModel: e.target.value,
                                }));
                              }
                            }}
                            className="w-full h-9 px-2.5 text-xs font-mono text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                          >
                            <option value="">
                              选择模型（共 {fetchedModels.length} 个）
                            </option>
                            {fetchedModels.map((modelId) => (
                              <option key={modelId} value={modelId}>
                                {modelId}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {modelsFeedback && (
                        <p
                          className={`text-[11px] leading-relaxed ${
                            modelsFeedback.type === 'ok'
                              ? 'text-ok-text'
                              : 'text-err-text'
                          }`}
                        >
                          {modelsFeedback.text}
                        </p>
                      )}
                    </div>

                    <p className="text-[11px] text-ink-3 leading-relaxed">
                      你的自定义 Key 仅保留在当前浏览器本地，发起提问时通过安全 HTTPS 代理直连目标渠道，服务端不会记录或持久化你的密钥。
                    </p>
                  </div>
                )}

                {/* Unified 3-Mode Floating Companion Switcher + Proportion + Live Preview */}
                <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-ink">
                      悬浮学伴显示形态与体型比例
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettings(false);
                        onOpenCharacterManager();
                      }}
                      className="text-[11px] font-medium text-brand-text hover:underline cursor-pointer"
                    >
                      2D立绘 / Live2D / .vrm/.glb 体检 →
                    </button>
                  </div>

                  {/* Unified Companion Mode Radio */}
                  <div
                    role="radiogroup"
                    aria-label="悬浮学伴显示形态"
                    className={`grid gap-1 p-1 bg-subtle rounded-lg ${
                      isFrog ? 'grid-cols-4' : 'grid-cols-3'
                    }`}
                  >
                    {(
                      [
                        { id: 'paper2d', label: '2D 纸片人' },
                        ...(isFrog
                          ? ([{ id: 'procedural3d', label: '奶蛙 3D' }] as const)
                          : []),
                        { id: 'live2d', label: 'Live2D' },
                        { id: 'glb', label: 'VRM / GLB' },
                      ] as ReadonlyArray<{ id: MascotViewMode; label: string }>
                    ).map((opt) => {
                      const effectiveMode: MascotViewMode =
                        mascotViewMode === 'procedural3d' && !isFrog
                          ? 'paper2d'
                          : mascotViewMode;
                      const active = effectiveMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            if (opt.id === 'live2d') {
                              setLive2dFallbackKey(null);
                            }
                            onChangeMascotViewMode(opt.id);
                          }}
                          className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-surface text-brand-text shadow-xs font-semibold'
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="w-[74px] h-[84px] shrink-0 flex items-center justify-center">
                      {shouldRenderLive2d ? (
                        <div className="w-[68px] h-[76px] rounded-xl bg-brand-soft/60 border border-brand-border/70 flex flex-col items-center justify-center gap-1 p-1.5 text-center">
                          <img
                            src={activeCharacter.avatarUrl}
                            alt={activeCharacter.name}
                            className="w-10 h-10 rounded-full object-cover border border-surface shadow-xs"
                          />
                          <span className="text-[9.5px] font-medium text-brand-text leading-tight">
                            Live2D 已启用
                          </span>
                        </div>
                      ) : shouldRender3DCanvas ? (
                        <Mascot3DPetCanvas
                          character={activeCharacter}
                          theme={theme}
                          proportion="normal"
                          reaction={effectiveCompanionReaction}
                          reactionNonce={effectiveCompanionReactionNonce}
                          reactionStyle={effectiveCompanionReactionStyle}
                          wrongStyle={resolveWrongReactionStyle(activeCharacter)}
                          isFever={isFever}
                          glbBlob={shouldUseGlb ? glbBlob : null}
                          useGlb={shouldUseGlb}
                          glbClipMap={activeCharacter.glbClipMap}
                          widthPx={74}
                          heightPx={84}
                          trackGaze={true}
                          onGlbError={() => setGlbFailed(true)}
                        />
                      ) : (
                        <AnimatedPaperDoll2D
                          character={activeCharacter}
                          theme={theme}
                          proportion={mascotProportion}
                          reaction={effectiveCompanionReaction}
                          reactionNonce={effectiveCompanionReactionNonce}
                          reactionStyle={effectiveCompanionReactionStyle}
                          wrongStyle={resolveWrongReactionStyle(activeCharacter)}
                          isFever={isFever}
                          isTalking={
                            isStreaming ||
                            Boolean(liveBubble) ||
                            Boolean(patBubble)
                          }
                          isLateNightCare={isLateNightCare}
                          consecutiveWrongCount={
                            currentLinkedContext
                              ? studyState.progressById[
                                  currentLinkedContext.question.id
                                ]?.wrongCount ?? 0
                              : 0
                          }
                          intimacyLevel={intimacyLevelInfo.level}
                          patNonce={patNonce}
                          widthPx={74}
                          heightPx={84}
                          trackGaze={true}
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      {(mascotViewMode === 'paper2d' ||
                        (mascotViewMode === 'procedural3d' && !isFrog)) && (
                        <div
                          role="radiogroup"
                          aria-label="悬浮学伴体型比例"
                          className="grid grid-cols-2 gap-1 p-1 bg-subtle rounded-full"
                        >
                          {(
                            [
                              { id: 'normal', label: '正常版' },
                              { id: 'chibi', label: 'Q版' },
                            ] as const
                          ).map((opt) => {
                            const active = mascotProportion === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => onChangeMascotProportion(opt.id)}
                                className={`py-1 text-[11px] font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                                  active
                                    ? 'bg-surface text-brand-text shadow-xs font-semibold'
                                    : 'text-ink-2 hover:text-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <p className="text-[11px] text-ink-3 leading-relaxed">
                        {mascotViewMode === 'live2d'
                          ? !resolvedLive2dModel
                            ? '当前角色暂未绑定自定义 Live2D 模型，已平滑展示无框「2D 纸片人」；可前往角色管理导入在线链接或本地 .zip 模型包。'
                            : resolvedLive2dModel.sourceType === 'zip'
                            ? `当前使用自定义模型「${resolvedLive2dModel.name}」（本地包 ${resolvedLive2dModel.zipFileName || 'model.zip'}）；完全离线加载，支持视线追踪、双击摸头与动作联动。`
                            : `当前使用自定义 Live2D 模型「${resolvedLive2dModel.name}」，支持视线追踪与动作联动，加载超时将自动切回 2D 纸片人。`
                          : mascotViewMode === 'glb'
                          ? activeCharacter.hasGlbModel
                            ? `已启用自定义 3D 模型（${activeCharacter.glbModelName || '.vrm/.glb'}），支持 .vrm 表情物理与自动破除 T-Pose。`
                            : '当前角色未上传 .vrm / .glb 模型，已自动展示无框「2D 纸片人」；可点右上前往上传。'
                          : mascotViewMode === 'procedural3d' && isFrog
                          ? '奶蛙专属 Three.js 精雕 3D 软胶人偶，支持视线跟随、摸头互动与全套答题反馈动作。'
                          : 'AI 精绘无框透明 2D 纸片人，支持正常全身/Q版切换、2.5D 呼吸惯性与全套答错差分反馈，零外网秒开。'}
                      </p>
                    </div>
                  </div>

                  {/* Universal Floating Companion Size Slider (Drawer Settings) */}
                  <div className="pt-2.5 border-t border-line-soft space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label
                        htmlFor="drawer-mascot-scale"
                        className="font-medium text-ink-2"
                      >
                        悬浮学伴尺寸（全形态通用）
                      </label>
                      <div className="flex items-center gap-1 tabular-nums">
                        {(
                          [
                            { label: '小', value: 0.8 },
                            { label: '标准', value: 1.0 },
                            { label: '大', value: 1.35 },
                          ] as const
                        ).map((preset) => {
                          const active = Math.abs(mascotScale - preset.value) < 0.04;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => onChangeMascotScale(preset.value)}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-brand-soft text-brand-text font-semibold'
                                  : 'text-ink-3 hover:text-ink'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                        <span className="font-mono font-semibold text-ink pl-1">
                          {Math.round(mascotScale * 100)}%
                        </span>
                      </div>
                    </div>
                    <input
                      id="drawer-mascot-scale"
                      type="range"
                      min={Math.round(MIN_MASCOT_SCALE * 100)}
                      max={Math.round(MAX_MASCOT_SCALE * 100)}
                      step={5}
                      value={Math.round(mascotScale * 100)}
                      onChange={(e) =>
                        onChangeMascotScale(Number(e.target.value) / 100)
                      }
                      className="w-full accent-brand cursor-pointer"
                    />
                  </div>
                </div>

                {/* Real-Time AI Commentary Setting */}
                <div className="p-3.5 rounded-xl bg-elevated border border-line flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <MessageSquareText className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
                      做题实时 AI 点评（默认关闭）
                    </div>
                    <p className="text-[11px] text-ink-3 leading-relaxed">
                      {aiConfig.provider === 'site_free'
                        ? '为保障免Key公共池每日额度，实时点评仅在使用「Gemini Key」或「自定义渠道」时可用。'
                        : '开启后每次在刷题页作答完毕将弹出 1～2 句角色气泡点评；关闭时绝不消耗 API 额度，推荐搭配 Flash Lite 等轻量化模型。'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiConfig.provider === 'site_free' ? false : liveAiComment}
                    onClick={handleToggleLiveAiCommentGuarded}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      aiConfig.provider === 'site_free'
                        ? 'bg-subtle border-line opacity-55'
                        : liveAiComment
                        ? 'bg-brand border-brand'
                        : 'bg-subtle border-line'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                        aiConfig.provider !== 'site_free' && liveAiComment
                          ? 'translate-x-4'
                          : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="pt-2 border-t border-line-soft">
                  <button
                    type="button"
                    onClick={() => setShowSettings(false)}
                    className="w-full h-10 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl transition-colors cursor-pointer"
                  >
                    完成设置并返回对话
                  </button>
                </div>
              </div>
            ) : showTavernPanel ? (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 py-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-brand-text" aria-hidden="true" />
                    角色扮演设定 · 用户人设与轻量世界书
                  </h3>
                  <p className="text-[11px] text-ink-3 mt-0.5 leading-relaxed">
                    让 {activeCharacter.name} 与所有伴学角色自然记住你的称呼与身份设定；世界书仅在最近 3 轮对话命中关键词时才注入，节省额度。
                  </p>
                </div>

                {/* User Persona Card */}
                <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      我的角色人设（User Persona）
                    </span>
                    <span className="text-[10.5px] text-ink-3">
                      称呼与亲密度档案双向同步
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="tavern-persona-callme"
                      className="block text-[11px] font-medium text-ink-2"
                    >
                      希望对方怎么称呼你
                    </label>
                    <input
                      id="tavern-persona-callme"
                      type="text"
                      maxLength={16}
                      value={personaCallMeDraft}
                      onChange={(e) => setPersonaCallMeDraft(e.target.value)}
                      placeholder="例如：阿林、学弟、林大夫（留空则按亲密度默认称呼）"
                      className="w-full h-8 px-2.5 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="tavern-persona-bio"
                      className="block text-[11px] font-medium text-ink-2"
                    >
                      我的个人简介 / 状态背景（可选）
                    </label>
                    <textarea
                      id="tavern-persona-bio"
                      rows={3}
                      maxLength={400}
                      value={personaBioDraft}
                      onChange={(e) => setPersonaBioDraft(e.target.value)}
                      placeholder="例如：医学统计考研/期末冲刺党，正在临床见习轮转，喜欢一边喝冰美式一边刷题吐槽…"
                      className="w-full px-2.5 py-2 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleSaveUserPersona}
                      className="h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                    >
                      {personaSaved ? '已保存人设 ✓' : '保存人设'}
                    </button>
                  </div>
                </div>

                {/* Lightweight Lorebook Section */}
                <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-ink">
                        轻量世界书（Lorebook · {tavernStore.lorebook.length} 条）
                      </h4>
                      <p className="text-[10.5px] text-ink-3">
                        导入角色卡附带的世界书也会自动归入这里
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (loreFormOpen && !loreEditingId) {
                          setLoreFormOpen(false);
                        } else {
                          setLoreEditingId(null);
                          setLoreTitleDraft('');
                          setLoreKeywordsDraft('');
                          setLoreContentDraft('');
                          setLoreFormOpen(true);
                        }
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-brand-text bg-brand-soft border border-brand-border rounded-lg hover:opacity-90 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      新增词条
                    </button>
                  </div>

                  {loreFormOpen && (
                    <div className="p-3 rounded-lg bg-surface border border-brand-border/70 space-y-2">
                      <input
                        type="text"
                        maxLength={48}
                        value={loreTitleDraft}
                        onChange={(e) => setLoreTitleDraft(e.target.value)}
                        placeholder="词条标题（如：深夜图书馆约定）"
                        className="w-full h-8 px-2.5 text-xs text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-md focus:outline-none focus:border-brand"
                      />
                      <input
                        type="text"
                        value={loreKeywordsDraft}
                        onChange={(e) => setLoreKeywordsDraft(e.target.value)}
                        placeholder="触发关键词（用逗号/顿号分隔，如：图书馆, 通宵, 自习室）"
                        className="w-full h-8 px-2.5 text-xs text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-md focus:outline-none focus:border-brand"
                      />
                      <textarea
                        rows={3}
                        maxLength={600}
                        value={loreContentDraft}
                        onChange={(e) => setLoreContentDraft(e.target.value)}
                        placeholder="命中关键词时补充给 AI 的设定内容…"
                        className="w-full px-2.5 py-2 text-xs text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-md focus:outline-none focus:border-brand resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setLoreFormOpen(false);
                            setLoreEditingId(null);
                          }}
                          className="h-7 px-2.5 text-[11px] font-medium text-ink-2 bg-subtle rounded-md hover:text-ink cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveLoreEntry}
                          className="h-7 px-3 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
                        >
                          {loreEditingId ? '保存词条修改' : '保存新词条'}
                        </button>
                      </div>
                    </div>
                  )}

                  {tavernStore.lorebook.length === 0 ? (
                    <p className="text-[11px] text-ink-3 text-center py-3">
                      暂无世界书词条，点击右上角「新增词条」或导入角色卡即可添加。
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {tavernStore.lorebook.map((entry) => (
                        <div
                          key={entry.id}
                          className={`p-2.5 rounded-lg border transition-colors ${
                            entry.enabled
                              ? 'bg-surface border-line'
                              : 'bg-subtle/60 border-line-soft opacity-70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink truncate">
                              {entry.title}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={entry.enabled}
                                aria-label={entry.enabled ? '停用词条' : '启用词条'}
                                onClick={() => handleToggleLoreEnabled(entry.id)}
                                className={`relative inline-flex h-4 w-7 items-center rounded-full border transition-colors cursor-pointer ${
                                  entry.enabled
                                    ? 'bg-brand border-brand'
                                    : 'bg-subtle border-line'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${
                                    entry.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLoreEditingId(entry.id);
                                  setLoreTitleDraft(entry.title);
                                  setLoreKeywordsDraft(entry.keywords.join(', '));
                                  setLoreContentDraft(entry.content);
                                  setLoreFormOpen(true);
                                }}
                                aria-label={`编辑 ${entry.title}`}
                                className="p-1 text-ink-3 hover:text-ink rounded cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLoreEntry(entry.id)}
                                aria-label={`删除 ${entry.title}`}
                                className="p-1 text-ink-3 hover:text-err-text rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                          {entry.keywords.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {entry.keywords.map((kw) => (
                                <span
                                  key={`${entry.id}-${kw}`}
                                  className="px-1.5 py-0.5 text-[10px] font-medium rounded-md bg-brand-soft text-brand-text border border-brand-border/60"
                                >
                                  {kw}
                                </span>
                              ))}
                            </div>
                          )}
                          <p className="text-[11px] text-ink-2 leading-relaxed mt-1.5 line-clamp-2">
                            {entry.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-line-soft">
                  <button
                    type="button"
                    onClick={() => setShowTavernPanel(false)}
                    className="w-full h-10 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl transition-colors cursor-pointer"
                  >
                    完成设置并返回对话
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Top Single-Row Segmented Mode Toggle (Normal | Feynman | Casual Tavern) + Merged Inline Proportion Toggle Pill */}
                {!isMobileKeyboardOpen && (
                <div className="px-2.5 sm:px-3.5 py-1.5 border-b border-line-soft bg-surface flex items-center justify-between gap-1.5 flex-nowrap shrink-0">
                  <div
                    role="group"
                    aria-label="助教互动模式"
                    className="inline-flex items-center p-0.5 bg-subtle rounded-lg min-w-0 shrink"
                  >
                    <button
                      type="button"
                      onClick={() => handleSwitchChatMode('normal')}
                      className={`px-2 sm:px-2.5 py-1 text-xs sm:text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        chatMode === 'normal'
                          ? 'bg-surface text-brand-text shadow-xs font-semibold'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      常规答疑
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchChatMode('feynman')}
                      className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs sm:text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        chatMode === 'feynman'
                          ? 'bg-surface text-brand-text shadow-xs font-semibold'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      <GraduationCap className="hidden sm:inline-block w-3 h-3 shrink-0" aria-hidden="true" />
                      反向拷打
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchChatMode('casual')}
                      className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs sm:text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        chatMode === 'casual'
                          ? 'bg-surface text-brand-text shadow-xs font-semibold'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      <Coffee className="hidden sm:inline-block w-3 h-3 shrink-0" aria-hidden="true" />
                      自由闲聊
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {chatMode === 'feynman' && (
                      <button
                        type="button"
                        disabled={isStreaming}
                        onClick={handleStartFeynman}
                        title="开始反向拷打本题"
                        className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-45 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span className="sm:hidden">拷打</span>
                        <span className="hidden sm:inline">开始拷打本题</span>
                      </button>
                    )}

                    {/* Inline Single Toggle Pill for Normal / Q版 (hidden in Live2D, Milk Frog 3D, and custom GLB) */}
                    {(mascotViewMode === 'paper2d' ||
                      (mascotViewMode === 'procedural3d' && !isFrog)) && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeMascotProportion(
                            mascotProportion === 'normal' ? 'chibi' : 'normal'
                          )
                        }
                        aria-label={`当前为${mascotProportion === 'normal' ? '正常版' : 'Q版'}，点击切换为${mascotProportion === 'normal' ? 'Q版' : '正常版'}`}
                        title={`切换正常/Q版比例（当前：${mascotProportion === 'normal' ? '正常版' : 'Q版'}）`}
                        className={`inline-flex items-center justify-center px-2.5 py-1 text-[11px] font-semibold rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          mascotProportion === 'chibi'
                            ? 'bg-brand-soft border-brand-border text-brand-text'
                            : 'bg-subtle border-line text-ink-2 hover:text-ink hover:border-brand-border/70'
                        }`}
                      >
                        {mascotProportion === 'normal' ? '正常' : 'Q版'}
                      </button>
                    )}
                  </div>
                </div>
                )}

                {/* Scrollable Multi-Turn Message Thread (Maximized Height on Mobile) */}
                <div
                  className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3.5 py-3 space-y-3.5"
                  aria-live="polite"
                >
                  {messages.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-elevated border border-line flex items-start gap-3.5">
                      {activeCharacter.avatarUrl &&
                      isSafeAvatarUrl(activeCharacter.avatarUrl) &&
                      !avatarBroken ? (
                        <div className="w-16 h-16 shrink-0 rounded-2xl overflow-hidden bg-brand-soft ring-2 ring-brand-border/80 shadow-md">
                          <img
                            src={activeCharacter.avatarUrl}
                            alt={activeCharacter.name}
                            onError={() => setAvatarBroken(true)}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="w-16 h-[74px] shrink-0 flex items-center justify-center">
                          <AnimatedPaperDoll2D
                            character={activeCharacter}
                            theme={theme}
                            proportion={mascotProportion}
                            reaction={effectiveCompanionReaction}
                            reactionNonce={effectiveCompanionReactionNonce}
                            reactionStyle={effectiveCompanionReactionStyle}
                            wrongStyle={resolveWrongReactionStyle(activeCharacter)}
                            isFever={isFever}
                            isTalking={
                              isStreaming ||
                              Boolean(liveBubble) ||
                              Boolean(patBubble)
                            }
                            isLateNightCare={isLateNightCare}
                            consecutiveWrongCount={
                              currentLinkedContext
                                ? studyState.progressById[
                                    currentLinkedContext.question.id
                                  ]?.wrongCount ?? 0
                                : 0
                            }
                            intimacyLevel={intimacyLevelInfo.level}
                            patNonce={patNonce}
                            widthPx={64}
                            heightPx={74}
                            trackGaze={true}
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-ink truncate">
                              {activeCharacter.name}
                            </span>
                            <span className="text-[11px] text-brand-text whitespace-nowrap">
                              Lv.{intimacyLevelInfo.level} {intimacyLevelInfo.title}
                            </span>
                          </div>
                          {characterGreetings.length > 1 && (
                            <div className="inline-flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setGreetingIdx(
                                    (i) =>
                                      (i - 1 + characterGreetings.length) %
                                      characterGreetings.length
                                  )
                                }
                                aria-label="上一句开场白"
                                className="w-5 h-5 inline-flex items-center justify-center rounded border border-line bg-surface text-ink-2 hover:text-ink cursor-pointer"
                              >
                                <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <span className="px-1 text-[10.5px] font-medium text-ink-3 tabular-nums">
                                {safeGreetingIdx + 1}/{characterGreetings.length}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setGreetingIdx(
                                    (i) => (i + 1) % characterGreetings.length
                                  )
                                }
                                aria-label="下一句开场白"
                                className="w-5 h-5 inline-flex items-center justify-center rounded border border-line bg-surface text-ink-2 hover:text-ink cursor-pointer"
                              >
                                <ChevronRight className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="text-[13px] text-ink leading-relaxed">
                          <ChatMessageBody text={selectedGreeting} />
                        </div>
                        <p className="text-[11px] text-ink-3 leading-relaxed">
                          {chatMode === 'casual'
                            ? '自由闲聊已就绪：无需绑定题目，支持用 *动作* 互动；右上「角色扮演」可配置你的人设与世界书～'
                            : chatMode === 'feynman'
                            ? '费曼模式已就绪：点上方「开始拷打本题」让我扮演迷糊同学向你追问，讲清楚即可获得 S/A/B/C 评级与高额亲密度！'
                            : '点击左上角角色可切换 2D 纸片人 / Live2D / 自定义 .vrm·.glb 模型与试播动作；双击悬浮学伴还能摸头互动哦～'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const isEditingThis = editingMsgId === msg.id;
                      const isLastModel =
                        !isUser &&
                        isStreaming &&
                        msg.id === messages[messages.length - 1]?.id;

                      const isReportCard =
                        !isUser &&
                        msg.actionMode === 'report' &&
                        Boolean(msg.reportSnapshot) &&
                        Boolean(msg.text.trim());

                      const swipeCount = msg.swipes?.length ?? 0;
                      const activeSwipe =
                        typeof msg.activeSwipeIndex === 'number' &&
                        msg.activeSwipeIndex >= 0 &&
                        msg.activeSwipeIndex < swipeCount
                          ? msg.activeSwipeIndex
                          : Math.max(0, swipeCount - 1);

                      return (
                        <div
                          key={msg.id}
                          className={`flex gap-2 ${
                            isUser ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          {!isUser && (
                            <div className="w-7 h-7 rounded-full overflow-hidden border border-line bg-brand-soft shrink-0 mt-0.5 flex items-center justify-center">
                              {avatarBroken || !activeCharacter.avatarUrl ? (
                                <Sparkles
                                  className="w-3.5 h-3.5 text-brand-text"
                                  aria-hidden="true"
                                />
                              ) : (
                                <img
                                  src={activeCharacter.avatarUrl}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover object-top"
                                />
                              )}
                            </div>
                          )}

                          <div
                            className={`flex flex-col ${
                              isUser
                                ? 'items-end max-w-[85%]'
                                : isReportCard
                                ? 'items-start flex-1 min-w-0 max-w-[92%]'
                                : 'items-start max-w-[85%]'
                            }`}
                          >
                            <div
                              className={
                                isReportCard
                                  ? 'w-full'
                                  : `w-full rounded-2xl px-3.5 py-2.5 ${
                                      isUser
                                        ? 'bg-brand text-white rounded-br-sm text-[13.5px] leading-6 whitespace-pre-wrap'
                                        : 'bg-elevated border border-line rounded-bl-sm'
                                    }`
                              }
                            >
                              {isUser ? (
                                isEditingThis ? (
                                  <div className="space-y-2 min-w-[200px]">
                                    <textarea
                                      rows={3}
                                      value={editingMsgText}
                                      onChange={(e) => setEditingMsgText(e.target.value)}
                                      className="w-full px-2.5 py-1.5 text-xs text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand resize-y"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingMsgId(null);
                                          setEditingMsgText('');
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium rounded-md bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                                      >
                                        取消
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!editingMsgText.trim()}
                                        onClick={() => handleSaveUserEditAndResend(msg)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-surface text-brand-text hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                      >
                                        <Check className="w-3 h-3" aria-hidden="true" />
                                        保存并重发
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="space-y-2">
                                    {msg.attachedImages && msg.attachedImages.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {msg.attachedImages.map((img, idx) =>
                                          img.thumbUrl ? (
                                            <img
                                              key={`${msg.id}-img-${idx}`}
                                              src={img.thumbUrl}
                                              alt={img.name}
                                              className="w-16 h-16 object-cover rounded-lg border border-white/25 bg-black/15"
                                            />
                                          ) : (
                                            <span
                                              key={`${msg.id}-img-${idx}`}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 text-[11px]"
                                            >
                                              <ImageIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                                              <span className="truncate max-w-[120px]">{img.name}</span>
                                            </span>
                                          )
                                        )}
                                      </div>
                                    )}
                                    {msg.attachedFiles && msg.attachedFiles.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {msg.attachedFiles.map((f, idx) => (
                                          <span
                                            key={`${msg.id}-file-${idx}`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 text-[11px] leading-tight"
                                          >
                                            <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                                            <span className="truncate max-w-[140px]">{f.name}</span>
                                            <span className="opacity-75 shrink-0">
                                              ({formatFileSize(f.sizeBytes)})
                                            </span>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                    <div>{msg.text}</div>
                                  </div>
                                )
                              ) : isReportCard && msg.reportSnapshot ? (
                                <BattleReportCard
                                  rawText={msg.text}
                                  snapshot={msg.reportSnapshot}
                                  theme={theme}
                                  isStreaming={isLastModel}
                                />
                              ) : (
                                <div className="space-y-2">
                                  {msg.feynmanGrade && (
                                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-brand-soft border border-brand-border text-[11px] font-semibold text-brand-text">
                                      <Award
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        费曼评级 {msg.feynmanGrade} · 亲密度 +
                                        {FEYNMAN_GRADE_EXP[msg.feynmanGrade] *
                                          (intimacyLevelInfo.level >= 4 ? 2 : 1)}
                                        {intimacyLevelInfo.level >= 4 ? ' (Lv.4 ×2)' : ''}
                                      </span>
                                    </div>
                                  )}

                                  {isEditingThis ? (
                                    <div className="space-y-2 min-w-[210px]">
                                      <textarea
                                        rows={4}
                                        value={editingMsgText}
                                        onChange={(e) => setEditingMsgText(e.target.value)}
                                        className="w-full px-2.5 py-1.5 text-xs text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand resize-y"
                                      />
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingMsgId(null);
                                            setEditingMsgText('');
                                          }}
                                          className="px-2 py-1 text-[11px] font-medium rounded-md bg-subtle text-ink-2 hover:text-ink cursor-pointer"
                                        >
                                          取消
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!editingMsgText.trim()}
                                          onClick={() => handleSaveAiEdit(msg.id)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-brand text-white hover:bg-brand-hover disabled:opacity-50 cursor-pointer"
                                        >
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          保存修改
                                        </button>
                                      </div>
                                    </div>
                                  ) : msg.text ? (
                                    <ChatMessageBody text={msg.text} />
                                  ) : isLastModel ? (
                                    <p className="text-xs text-ink-3">
                                      {msg.actionMode === 'report'
                                        ? '正在整理你的今日锐评战报…'
                                        : msg.actionMode === 'feynman_eval'
                                        ? '正在认真检查你的讲解逻辑并评级…'
                                        : chatMode === 'casual'
                                        ? `${activeCharacter.name}正在回话中…`
                                        : '正在分析并组织解答…'}
                                    </p>
                                  ) : null}

                                  {msg.error && (
                                    <div
                                      className={
                                        msg.text
                                          ? 'pt-2 border-t border-err-border/60 space-y-2'
                                          : 'space-y-2'
                                      }
                                    >
                                      <p className="text-xs text-err-text leading-relaxed">
                                        {msg.error}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleRetryMessage(msg.id)
                                          }
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-err-text bg-err-bg border border-err-border rounded-md hover:opacity-90 cursor-pointer"
                                        >
                                          <RotateCcw
                                            className="w-3 h-3"
                                            aria-hidden="true"
                                          />
                                          重试本次提问
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setShowSettings(true);
                                            window.setTimeout(
                                              () => geminiKeyInputRef.current?.focus(),
                                              100
                                            );
                                          }}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-2 bg-surface border border-line rounded-md hover:bg-subtle cursor-pointer"
                                        >
                                          {isGeminiKeyMissingError(msg.error)
                                            ? '去填写 API Key'
                                            : '切换模型/渠道'}
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {Boolean(msg.text.trim()) &&
                                    !isLastModel &&
                                    !isEditingThis && (
                                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 mt-1.5 pt-1.5 border-t border-line-soft/80 text-[11px] text-ink-3 opacity-75 hover:opacity-100 transition-opacity">
                                        {swipeCount > 1 && (
                                          <div className="inline-flex items-center gap-0.5 rounded bg-subtle/70 px-0.5 py-0.5">
                                            <button
                                              type="button"
                                              disabled={isStreaming}
                                              onClick={() =>
                                                handleNavigateSwipe(msg.id, -1)
                                              }
                                              aria-label="上一条候选回复"
                                              className="w-4 h-4 inline-flex items-center justify-center text-ink-2 hover:text-ink disabled:opacity-40 cursor-pointer"
                                            >
                                              <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                                            </button>
                                            <span className="px-0.5 text-[10px] font-medium text-ink-3 tabular-nums">
                                              {activeSwipe + 1}/{swipeCount}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={isStreaming}
                                              onClick={() =>
                                                handleNavigateSwipe(msg.id, 1)
                                              }
                                              aria-label="下一条候选回复"
                                              className="w-4 h-4 inline-flex items-center justify-center text-ink-2 hover:text-ink disabled:opacity-40 cursor-pointer"
                                            >
                                              <ChevronRight className="w-3 h-3" aria-hidden="true" />
                                            </button>
                                          </div>
                                        )}

                                        <button
                                          type="button"
                                          disabled={isStreaming}
                                          onClick={() => void handleSwipeRegenerate(msg)}
                                          title="重摇一条新回复（保留原分支可左右切换）"
                                          className="inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium text-ink-2 hover:text-ink hover:bg-subtle/80 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>重摇</span>
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isStreaming}
                                          onClick={() => void handleContinueMessage(msg)}
                                          title="顺着当前回复继续往下写"
                                          className="inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium text-ink-2 hover:text-ink hover:bg-subtle/80 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <Play className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>续写</span>
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isStreaming}
                                          onClick={() => handleStartEditMessage(msg)}
                                          title="直接编辑该条回复正文"
                                          className="inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium text-ink-2 hover:text-ink hover:bg-subtle/80 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <Edit3 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>编辑</span>
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isStreaming}
                                          onClick={() => handleDeleteFromMessage(msg.id)}
                                          title="从这一楼开始删除后续对话"
                                          className="inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium text-ink-2 hover:text-err-text hover:bg-err-bg/60 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>删楼</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => void handleCopyReply(msg)}
                                          className={`inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                            copiedMsgId === msg.id
                                              ? 'text-ok-text hover:bg-ok-bg/60'
                                              : 'text-ink-2 hover:text-ink hover:bg-subtle/80'
                                          }`}
                                        >
                                          {copiedMsgId === msg.id ? (
                                            <>
                                              <Check
                                                className="w-3 h-3 shrink-0"
                                                aria-hidden="true"
                                              />
                                              <span>已复制</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy
                                                className="w-3 h-3 shrink-0"
                                                aria-hidden="true"
                                              />
                                              <span>复制</span>
                                            </>
                                          )}
                                        </button>

                                        {(chatMode === 'normal' ||
                                          chatMode === 'feynman') &&
                                          (() => {
                                            const linkedQId =
                                              currentLinkedContext?.question?.id ??
                                              null;
                                            const hasQuestionTarget = Boolean(
                                              activeBankId && linkedQId
                                            );
                                            const pinKey = `${msg.id}::${
                                              activeBankId ?? ''
                                            }::${linkedQId ?? ''}`;
                                            const isPinned = Boolean(
                                              pinnedMsgKeys[pinKey]
                                            );
                                            return (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handlePinReplyToNote(msg)
                                                }
                                                title={
                                                  hasQuestionTarget
                                                    ? `保存到第 ${currentLinkedContext?.question.order ?? ''} 题的防坑笔记`
                                                    : '请先在刷题页打开对应题目'
                                                }
                                                aria-disabled={!hasQuestionTarget}
                                                className={`inline-flex items-center gap-1 px-1 py-0.5 -mx-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                                                  !hasQuestionTarget
                                                    ? 'text-ink-3 opacity-55 cursor-not-allowed'
                                                    : isPinned
                                                    ? 'text-ok-text hover:bg-ok-bg/60 font-semibold cursor-pointer'
                                                    : 'text-brand-text hover:bg-brand-soft/70 cursor-pointer'
                                                }`}
                                              >
                                                {isPinned ? (
                                                  <>
                                                    <Check
                                                      className="w-3 h-3 shrink-0"
                                                      aria-hidden="true"
                                                    />
                                                    <span>已钉入</span>
                                                  </>
                                                ) : (
                                                  <>
                                                    <Pin
                                                      className="w-3 h-3 shrink-0"
                                                      aria-hidden="true"
                                                    />
                                                    <span>钉进笔记</span>
                                                  </>
                                                )}
                                              </button>
                                            );
                                          })()}
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>

                            {isUser && !isStreaming && !isEditingThis && (
                              <div className="flex items-center gap-2 mt-1 pr-0.5 text-[10.5px] text-ink-3">
                                <button
                                  type="button"
                                  onClick={() => handleStartEditMessage(msg)}
                                  className="inline-flex items-center gap-0.5 hover:text-ink transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-2.5 h-2.5" aria-hidden="true" />
                                  编辑并重发
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFromMessage(msg.id)}
                                  className="inline-flex items-center gap-0.5 hover:text-err-text transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-2.5 h-2.5" aria-hidden="true" />
                                  从此处删楼
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={threadEndRef} />
                </div>

                {/* Single-Line Horizontal Scroll Quick-Action Chip Rail (hidden on mobile while keyboard is open) */}
                {!isMobileKeyboardOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                    className="px-3 py-2 border-t border-line-soft bg-surface flex items-center gap-2 overflow-x-auto overscroll-x-contain no-scrollbar shrink-0"
                  >
                    {chatMode === 'casual'
                      ? CASUAL_QUICK_ACTIONS.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            disabled={isStreaming}
                            onClick={() => handleCasualQuickAction(item)}
                            title={item.prompt.replace(/\{\{char\}\}/g, activeCharacter.name)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium text-ink-2 hover:text-brand-text bg-subtle hover:bg-brand-soft border border-transparent hover:border-brand-border rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            {item.label}
                          </button>
                        ))
                      : CHAT_QUICK_ACTIONS.map((action) => {
                          const Icon = getActionIcon(action.id);
                          return (
                            <button
                              key={action.id}
                              type="button"
                              disabled={isStreaming}
                              onClick={() => handleQuickAction(action)}
                              title={action.label}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium text-ink-2 hover:text-brand-text bg-subtle hover:bg-brand-soft border border-transparent hover:border-brand-border rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                            >
                              <Icon className="w-3 h-3" aria-hidden="true" />
                              {action.shortLabel}
                            </button>
                          );
                        })}
                  </div>
                )}

                {/* Compact Input Composer with + Image/File Multimodal Menu */}
                <div
                  data-testid="ai-tutor-composer-footer"
                  className={`px-3 pt-2.5 border-t border-line bg-surface shrink-0 space-y-2 ${
                    !isDesktopWindow && (isComposerFocused || isMobileKeyboardOpen)
                      ? 'pb-2'
                      : 'pb-[max(10px,env(safe-area-inset-bottom))]'
                  }`}
                >
                  {/* Pending Attachments Preview Strip */}
                  {(pendingImages.length > 0 || pendingFiles.length > 0 || attachNotice) && (
                    <div className="space-y-1.5">
                      {pendingImages.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          {pendingImages.map((img) => (
                            <div
                              key={img.id}
                              className="relative group w-14 h-14 rounded-lg overflow-hidden border border-line bg-elevated shrink-0"
                            >
                              <img
                                src={img.previewUrl}
                                alt={img.name}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingImages((prev) =>
                                    prev.filter((item) => item.id !== img.id)
                                  )
                                }
                                aria-label={`移除图片 ${img.name}`}
                                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-err-solid transition-colors cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <span className="absolute bottom-0 inset-x-0 bg-black/55 text-[9px] text-white text-center truncate px-1 tabular-nums">
                                {img.sizeKB}KB
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {pendingFiles.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {pendingFiles.map((f) => (
                            <div
                              key={f.id}
                              className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg bg-elevated border border-line text-[11px] text-ink"
                            >
                              <FileText
                                className="w-3.5 h-3.5 text-brand-text shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate max-w-[140px] font-medium">
                                {f.name}
                              </span>
                              <span className="text-ink-3 shrink-0 tabular-nums">
                                {formatFileSize(f.sizeBytes)}
                              </span>
                              {f.truncated && (
                                <span className="text-[10px] text-brand-text shrink-0">
                                  已截取
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingFiles((prev) =>
                                    prev.filter((item) => item.id !== f.id)
                                  )
                                }
                                aria-label={`移除文件 ${f.name}`}
                                className="w-4 h-4 rounded-full text-ink-3 hover:text-err-text flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {attachNotice && (
                        <div
                          className={`flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg text-[11px] ${
                            attachNotice.type === 'err'
                              ? 'bg-err-bg text-err-text border border-err-border'
                              : 'bg-brand-soft/60 text-brand-text border border-brand-border'
                          }`}
                        >
                          <span className="leading-snug">{attachNotice.text}</span>
                          <button
                            type="button"
                            onClick={() => setAttachNotice(null)}
                            aria-label="关闭提示"
                            className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Hidden File Inputs */}
                  <input
                    ref={chatImageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={handleChatImageInputChange}
                    className="hidden"
                  />
                  <input
                    ref={chatFileInputRef}
                    type="file"
                    accept=".txt,.md,.json,.csv,.docx,text/plain,text/markdown,application/json,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    multiple
                    onChange={(e) => void handleChatFileInputChange(e)}
                    className="hidden"
                  />

                  <div className="flex items-end gap-2">
                    {/* + Multimodal Popover Button */}
                    <div ref={attachMenuRef} className="relative shrink-0">
                      <button
                        type="button"
                        disabled={isStreaming || attachBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAttachMenuOpen((v) => !v);
                        }}
                        aria-haspopup="menu"
                        aria-expanded={attachMenuOpen}
                        aria-label="添加图片或文档附件"
                        title="上传图片或文档直接提问（支持粘贴截图）"
                        className={`w-10 h-10 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-45 ${
                          attachMenuOpen ||
                          pendingImages.length > 0 ||
                          pendingFiles.length > 0
                            ? 'bg-brand-soft border-brand-border text-brand-text'
                            : 'bg-elevated border-line text-ink-2 hover:text-brand-text hover:border-brand-border'
                        }`}
                      >
                        {attachBusy ? (
                          <Loader2
                            className="w-4 h-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Plus
                            className={`w-4 h-4 transition-transform duration-150 ${
                              attachMenuOpen ? 'rotate-45' : ''
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </button>

                      {attachMenuOpen && (
                        <div
                          role="menu"
                          aria-label="上传附件菜单"
                          onClick={(e) => e.stopPropagation()}
                          className="absolute left-0 bottom-[calc(100%+8px)] z-50 w-56 max-w-[calc(100vw-2rem)] p-1.5 rounded-xl bg-surface border border-brand-border shadow-2xl space-y-1"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAttachMenuOpen(false);
                              chatImageInputRef.current?.click();
                            }}
                            className="w-full px-3 py-2 text-left rounded-lg hover:bg-subtle transition-colors flex items-start gap-2.5 cursor-pointer"
                          >
                            <ImageIcon
                              className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-ink">
                                上传图片
                              </p>
                              <p className="text-[10.5px] text-ink-3 leading-tight mt-0.5">
                                JPG/PNG/WebP（最多 {MAX_CHAT_IMAGES} 张，支持粘贴）
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAttachMenuOpen(false);
                              chatFileInputRef.current?.click();
                            }}
                            className="w-full px-3 py-2 text-left rounded-lg hover:bg-subtle transition-colors flex items-start gap-2.5 cursor-pointer"
                          >
                            <FileText
                              className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-ink">
                                上传文件
                              </p>
                              <p className="text-[10.5px] text-ink-3 leading-tight mt-0.5">
                                支持 .txt / .md / .docx / .csv / .json
                              </p>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>

                    <label htmlFor="ai-tutor-input" className="sr-only">
                      向 AI 伴学助教提问
                    </label>
                    <textarea
                      id="ai-tutor-input"
                      ref={inputRef}
                      rows={1}
                      value={inputText}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setInputText(nextVal);
                        if (
                          pendingDefaultPromptRef.current !== null &&
                          nextVal.trim() !== pendingDefaultPromptRef.current
                        ) {
                          pendingDefaultPromptRef.current = null;
                        }
                      }}
                      onKeyDown={handleComposerKeyDown}
                      onPaste={handleComposerPaste}
                      onFocus={() => {
                        clearBlurRecheckTimers();
                        composerFocusedRef.current = true;
                        setIsComposerFocused(true);
                        syncMobileVisualViewport();
                        blurRecheckTimersRef.current.push(
                          window.setTimeout(() => syncMobileVisualViewport(), 60),
                          window.setTimeout(() => syncMobileVisualViewport(), 220)
                        );
                      }}
                      onBlur={() => {
                        clearBlurRecheckTimers();
                        composerFocusedRef.current = false;
                        setIsComposerFocused(false);
                        syncMobileVisualViewport();
                        blurRecheckTimersRef.current.push(
                          window.setTimeout(() => syncMobileVisualViewport(), 150),
                          window.setTimeout(() => syncMobileVisualViewport(), 380)
                        );
                      }}
                      placeholder={
                        chatMode === 'casual'
                          ? `跟${activeCharacter.name}聊聊日常、吐槽，或用 *动作* 互动...`
                          : chatMode === 'feynman'
                          ? '用你自己的话讲给我听，我会按采分点给你打 S/A/B/C 评级…'
                          : `问问${activeCharacter.name}，或点左侧「+」发题目截图/笔记提问…`
                      }
                      disabled={isStreaming}
                      className="flex-1 min-w-0 min-h-[38px] max-h-[104px] px-3 py-2 text-[13.5px] leading-5 text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand resize-none overflow-y-auto disabled:opacity-60"
                    />

                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={handleStopStreaming}
                        aria-label="停止生成"
                        className="h-10 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-err-text bg-err-bg border border-err-border hover:opacity-90 rounded-xl transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Square
                          className="w-3.5 h-3.5 fill-current"
                          aria-hidden="true"
                        />
                        停止
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          (!inputText.trim() &&
                            pendingImages.length === 0 &&
                            pendingFiles.length === 0) ||
                          attachBusy
                        }
                        onClick={handleComposerSubmit}
                        aria-label="发送消息"
                        className="h-10 px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        发送
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
            </aside>
          </div>
        </>
        );
      })()}
    </>
  );
}
