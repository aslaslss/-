import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Crosshair,
  Dna,
  Download,
  Edit3,
  FileArchive,
  FolderOpen,
  GripVertical,
  Heart,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiProviderConfig,
  MascotProportion,
  MascotViewMode,
  UiTheme,
} from '../types/quiz';
import type {
  CharacterBondState,
  CharacterCard,
  CustomLive2dModelItem,
  CustomLive2dSourceType,
  GlbClipMap,
  GlbDiagnosticReport,
  IntimacyStageKey,
  IntimacyStagePrompts,
  Live2dDiagnosticReport,
  PaperDollPropId,
  SpriteGenPhase,
  SpriteVariant,
  WrongReactionStyle,
} from '../types/companion';
import {
  GENERIC_INTIMACY_STAGE_PROMPTS,
  INTIMACY_STAGE_KEYS,
  INTIMACY_TIERS,
  compressAvatarFile,
  exportCharacterCardToJson,
  getBuiltinDefaultById,
  getDefaultAppearancePromptsForCard,
  getDefaultStagePromptsForCard,
  getIntimacyLevelInfo,
  isMilkFrogCharacter,
  isSafeAvatarUrl,
  resolveCharacterGreetings,
  resolveWrongReactionStyle,
  sanitizeIntimacyStagePrompts,
} from '../utils/companionStore';
import {
  loadTavernStore,
  parseSillyTavernCardFile,
  saveTavernStore,
} from '../utils/tavernStore';
import {
  deleteAllCharacterPaperSprites,
  deleteAllVariantPaperSprites,
  deleteCharacterGlbModel,
  deleteCharacterLive2dZip,
  deleteSlotLive2dZip,
  formatModelBytes,
  loadCharacterGlbModel,
  loadPaperSprite,
  loadSlotLive2dZip,
  saveCharacterGlbModel,
  saveSlotLive2dZip,
  type StoredPaperSpriteRecord,
} from '../utils/modelDb';
import {
  CUSTOM_LIVE2D_MODELS_EVENT,
  createCustomLive2dModelId,
  deleteCustomLive2dModel,
  loadCustomLive2dModels,
  normalizeLive2dModelUrl,
  packFolderFilesToZipFile,
  reorderCustomLive2dModels,
  resolveLive2dModelForCharacter,
  upsertCustomLive2dModel,
  validateLive2dZipFile,
  type ZipModelEntryCandidate,
} from '../utils/live2dRuntime';
import {
  MAX_MASCOT_SCALE,
  MIN_MASCOT_SCALE,
} from '../utils/storage';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  PREBUILT_PAPER_SPRITES,
  composeFullSpritePrompt,
  getDefaultStyleLock,
  getDefaultSubjectPromptForCharacter,
} from '../utils/paperDollSprites';
import {
  DEFAULT_NORMAL_CROP_CONFIG,
  PAPER_DOLL_PROPS_UPDATED_EVENT,
  clampPropPlacement,
  getDefaultPropPlacement,
  getPaperDollPropMeta,
  loadCharacterPaperDollPropsConfig,
  saveCharacterPaperDollPropsConfig,
  type AutoWearScenarioId,
  type CharacterNormalCropConfig,
  type CharacterPaperDollPropsConfig,
} from '../utils/paperDollProps';
import {
  CALIBRATION_SAMPLE_SYMBOLS,
  DEFAULT_MOOD_FACE_ANCHOR_OFFSET,
  DEFAULT_MOOD_HALO_CONFIG,
  DEFAULT_MOOD_SYMBOL_OVERRIDE,
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  MOOD_FACE_ANCHOR_UPDATED_EVENT,
  MOOD_SYMBOL_LABEL_MAP,
  clampMoodFaceAnchorOffset,
  computeRightSidePresetOffsetForSymbol,
  computeSemanticFaceAnchors,
  loadCharacterMoodSymbolOverrides,
  loadMoodFaceAnchorConfig,
  loadMoodHaloConfig,
  resetMoodFaceAnchorConfig,
  resetMoodHaloConfig,
  resetMoodSymbolOverride,
  saveMoodFaceAnchorConfig,
  saveMoodHaloConfig,
  saveMoodSymbolOverride,
  screenDeltaToNormalizedOffsetDelta,
  type CalibrationSampleSymbolId,
  type ImageFitMetrics,
  type MoodAnchorVariant,
  type MoodFaceAnchorOffset,
  type MoodHaloConfig,
  type MoodHaloStyle,
  type MoodSymbolOverride,
  type PaperDollHeadBounds,
} from '../utils/moodFaceAnchor';
import {
  DEFAULT_MATTING_TOLERANCE,
  remattePaperSpriteWithTolerance,
  uploadAndStorePaperSprite,
} from '../services/genaiImageService';
import { generateAndStoreComfyPaperSprite } from '../services/comfyuiImageService';
import { ComfySpriteStudioSection } from './ComfySpriteStudioSection';
import { Mascot3DPetCanvas } from './Mascot3DPetCanvas';
import { Live2DPetCanvas } from './Live2DPetCanvas';
import {
  AnimatedPaperDoll2D,
  type SpriteResolvedInfo,
} from './AnimatedPaperDoll2D';
import { MotionLabWorkshop } from './MotionLabWorkshop';
import { AvatarGalleryStudioSection } from './AvatarGalleryStudioSection';
import { PromptAiAssistantBar } from './PromptAiAssistantBar';
import {
  generateDualAppearancePrompts,
  isAiConfigReadyForPromptHelper,
  streamPromptRewrite,
} from '../utils/promptAiHelper';
import {
  DEFAULT_MANUAL_POSE,
  DEFAULT_MOTION_DURATION_SEC,
  getMotionSlotScript,
  type ManualPoseOverride,
  type MotionSymbolPos,
  type MotionSymbolType,
  type MotionTemplateId,
  type MotionTriggerType,
} from '../utils/motionScriptRuntime';

interface CharacterManagerModalProps {
  open: boolean;
  theme: UiTheme;
  mascotViewMode: MascotViewMode;
  mascotProportion: MascotProportion;
  mascotScale: number;
  characters: CharacterCard[];
  activeCharacterId: string;
  deletedBuiltinCount: number;
  bondsByCharId: Record<string, CharacterBondState>;
  aiConfig: AiProviderConfig;
  onOpenAiSettings: () => void;
  onClose: () => void;
  onSelectCharacter: (charId: string) => void;
  onSaveCharacter: (card: CharacterCard) => void;
  onCreateCharacter: (card: CharacterCard) => void;
  onDeleteCharacter: (charId: string) => void;
  onResetBuiltinCharacter: (charId: string) => void;
  onRestoreBuiltinCharacters: () => void;
  onUpdateToneTweak: (charId: string, toneTweak: string) => void;
  onChangeMascotViewMode: (mode: MascotViewMode) => void;
  onChangeMascotProportion: (proportion: MascotProportion) => void;
  onChangeMascotScale: (scale: number) => void;
  onTestMascotReaction?: (
    type: 'idle' | 'correct' | 'wrong',
    styleOverride?: WrongReactionStyle
  ) => void;
}

interface EditorDraft {
  mode: 'create' | 'edit';
  id: string;
  isBuiltin: boolean;
  name: string;
  title: string;
  avatarUrl: string;
  paperDollUrl: string;
  appearancePromptNormal: string;
  appearancePromptChibi: string;
  spritePrompt: string;
  spriteStyleLockNormal: string;
  spriteStyleLockChibi: string;
  hasCustomNormalSprite: boolean;
  hasCustomChibiSprite: boolean;
  hasGlbModel: boolean;
  glbModelName: string;
  glbSizeBytes: number;
  glbClipMap: GlbClipMap;
  live2dModelId: string;
  systemPrompt: string;
  intimacyStagePrompts: IntimacyStagePrompts;
  greetings: string[];
  toneTweak: string;
  wrongReactionStyle: WrongReactionStyle;
}

export function CharacterManagerModal({
  open,
  theme,
  mascotViewMode,
  mascotProportion,
  mascotScale,
  characters,
  activeCharacterId,
  deletedBuiltinCount,
  bondsByCharId,
  aiConfig,
  onOpenAiSettings,
  onClose,
  onSelectCharacter,
  onSaveCharacter,
  onCreateCharacter,
  onDeleteCharacter,
  onResetBuiltinCharacter,
  onRestoreBuiltinCharacters,
  onUpdateToneTweak,
  onChangeMascotViewMode,
  onChangeMascotProportion,
  onChangeMascotScale,
  onTestMascotReaction,
}: CharacterManagerModalProps) {
  const [editor, setEditor] = useState<EditorDraft | null>(null);
  useBodyScrollLock(open);
  const [activeEditorTab, setActiveEditorTab] = useState<'basic' | 'motion'>(
    'basic'
  );
  const [showIntimacyStages, setShowIntimacyStages] = useState(false);
  const [activeStageTab, setActiveStageTab] = useState<IntimacyStageKey>('1');
  const [previewOverrideScript, setPreviewOverrideScript] = useState<
    string | null
  >(null);
  const [previewOverrideNonce, setPreviewOverrideNonce] = useState(0);
  const [scriptRuntimeError, setScriptRuntimeError] = useState<string | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRestoreAll, setConfirmRestoreAll] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [paperDollBusy, setPaperDollBusy] = useState(false);
  const [removePaperDollWhiteBg, setRemovePaperDollWhiteBg] = useState(true);
  const [glbBusy, setGlbBusy] = useState(false);
  const [live2dZipBusy, setLive2dZipBusy] = useState(false);

  // Character Appearance DNA editor & AI helper state
  const [activeAppearanceTab, setActiveAppearanceTab] = useState<'normal' | 'chibi'>('normal');
  const [dnaBusyMode, setDnaBusyMode] = useState<null | 'dual' | 'toChibi'>(null);
  const [dnaFeedback, setDnaFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    missingConfig?: boolean;
  } | null>(null);
  const [dnaUndoSnapshot, setDnaUndoSnapshot] = useState<{
    normal: string;
    chibi: string;
  } | null>(null);
  const [useSpriteAppearanceDna, setUseSpriteAppearanceDna] = useState(true);
  const dnaSectionRef = useRef<HTMLDivElement | null>(null);
  const dnaAbortRef = useRef<AbortController | null>(null);

  // AI Paper Doll Sprite Studio state
  const [spritePhase, setSpritePhase] = useState<SpriteGenPhase>('idle');
  const [spriteError, setSpriteError] = useState<string | null>(null);
  const [comfyProgressNote, setComfyProgressNote] = useState<string>('');
  const [spriteTolerance, setSpriteTolerance] = useState<number>(
    DEFAULT_MATTING_TOLERANCE
  );
  const [rematteBusy, setRematteBusy] = useState(false);
  const [spriteMetaNormal, setSpriteMetaNormal] =
    useState<StoredPaperSpriteRecord | null>(null);
  const [spriteMetaChibi, setSpriteMetaChibi] =
    useState<StoredPaperSpriteRecord | null>(null);
  const [propEditMode, setPropEditMode] = useState(false);
  const [selectedEditPropId, setSelectedEditPropId] =
    useState<PaperDollPropId | null>(null);
  const [previewContextScenario, setPreviewContextScenario] =
    useState<AutoWearScenarioId | null>(null);
  const [moodAnchorEditMode, setMoodAnchorEditMode] = useState(false);
  const [moodSampleSymbolId, setMoodSampleSymbolId] =
    useState<CalibrationSampleSymbolId>('sweat');
  const [moodAnchorOffset, setMoodAnchorOffset] =
    useState<MoodFaceAnchorOffset>(DEFAULT_MOOD_FACE_ANCHOR_OFFSET);
  const [selectedMoodSymbol, setSelectedMoodSymbol] = useState<{
    type: MotionSymbolType;
    pos: MotionSymbolPos;
  } | null>(null);
  const [moodSymbolOverrides, setMoodSymbolOverrides] = useState<
    Partial<Record<MotionSymbolType, MoodSymbolOverride>>
  >({});
  const [resolvedSpriteInfo, setResolvedSpriteInfo] =
    useState<SpriteResolvedInfo | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const calibrationMetricsRef = useRef<{
    cropConfig: CharacterNormalCropConfig;
    imageFitMetrics: ImageFitMetrics;
    headBounds: PaperDollHeadBounds;
  }>({
    cropConfig: DEFAULT_NORMAL_CROP_CONFIG,
    imageFitMetrics: {
      stageWidthPx: 196,
      stageHeightPx: 212,
      naturalWidth: 512,
      naturalHeight: 768,
      mode: 'sprite',
    },
    headBounds: { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS },
  });
  const anchorDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOffset: MoodFaceAnchorOffset;
  } | null>(null);
  const suppressStageClickRef = useRef(false);
  const moodAnchorEditModeRef = useRef(moodAnchorEditMode);
  moodAnchorEditModeRef.current = moodAnchorEditMode;

  const handlePropEditModeChange = useCallback((next: boolean) => {
    setPropEditMode(next);
    if (next) {
      setMoodAnchorEditMode(false);
      setSelectedMoodSymbol(null);
      anchorDragRef.current = null;
    }
  }, []);

  const handleSelectEditProp = useCallback((propId: PaperDollPropId | null) => {
    setSelectedEditPropId(propId);
    if (propId) {
      setSelectedMoodSymbol(null);
    }
  }, []);

  const handleSelectMoodSymbol = useCallback(
    (sym: { type: MotionSymbolType; pos: MotionSymbolPos }) => {
      if (!moodAnchorEditModeRef.current) {
        setTimelinePlaying(false);
        setTimelineActive(true);
      }
      setSelectedEditPropId(null);
      setSelectedMoodSymbol(sym);
    },
    []
  );

  const handleReportCalibrationMetrics = useCallback(
    (payload: {
      cropConfig: CharacterNormalCropConfig;
      imageFitMetrics: ImageFitMetrics;
      headBounds: PaperDollHeadBounds;
    }) => {
      calibrationMetricsRef.current = payload;
    },
    []
  );

  // Live preview + 3D / Live2D diagnostic & action test bar state
  const [previewGlbBlob, setPreviewGlbBlob] = useState<Blob | null>(null);
  const [previewZipBlob, setPreviewZipBlob] = useState<Blob | null>(null);
  const [previewLive2dLoading, setPreviewLive2dLoading] = useState(false);
  const [previewLive2dFallback, setPreviewLive2dFallback] = useState(false);
  const [previewLive2dError, setPreviewLive2dError] = useState<string | null>(
    null
  );
  const [live2dRetryNonce, setLive2dRetryNonce] = useState(0);
  const [live2dDiagnostic, setLive2dDiagnostic] =
    useState<Live2dDiagnosticReport | null>(null);
  const [glbDiagnostic, setGlbDiagnostic] =
    useState<GlbDiagnosticReport | null>(null);
  const [testReaction, setTestReaction] = useState<'correct' | 'wrong' | null>(
    null
  );
  const [testReactionNonce, setTestReactionNonce] = useState(0);
  const handleClearRuntimeError = useCallback(() => {
    setScriptRuntimeError(null);
  }, []);

  // Motion Lab timeline scrubber, slow-mo playback, live pose picker & recenter state
  const [timelineActive, setTimelineActive] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [timelineProgress, setTimelineProgress] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.5 | 1>(1);
  const [manualPose, setManualPose] =
    useState<ManualPoseOverride>(DEFAULT_MANUAL_POSE);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [apiDrawerOpen, setApiDrawerOpen] = useState(false);
  const playbackRateRef = useRef<0.5 | 1>(1);
  playbackRateRef.current = playbackRate;
  const activeWorkshopDraftRef = useRef<{
    templateId: MotionTemplateId;
    trigger: MotionTriggerType;
    code: string;
  } | null>(null);

  // User-owned Custom Live2D Model Library (online URL + offline .zip)
  const [customLive2dModels, setCustomLive2dModels] = useState<
    CustomLive2dModelItem[]
  >(() => loadCustomLive2dModels());
  const [live2dFormOpen, setLive2dFormOpen] = useState(false);
  const [live2dEditingId, setLive2dEditingId] = useState<string | null>(null);
  const [live2dSourceTab, setLive2dSourceTab] =
    useState<CustomLive2dSourceType>('url');
  const [live2dDraftName, setLive2dDraftName] = useState('');
  const [live2dDraftUrl, setLive2dDraftUrl] = useState('');
  const [live2dDraftIsChibi, setLive2dDraftIsChibi] = useState(false);
  const [live2dDraftZipFile, setLive2dDraftZipFile] = useState<File | null>(
    null
  );
  const [live2dDraftEntryPath, setLive2dDraftEntryPath] = useState<string>('');
  const [live2dDraftZipMeta, setLive2dDraftZipMeta] = useState<{
    fileName: string;
    sizeBytes: number;
    isCubism4: boolean;
    textureCount?: number;
    entryPath?: string;
    moc3Version?: number | null;
    generationLabel?: string;
    isCubism5?: boolean;
    compatibilityWarning?: string;
    hasVtubeConfig?: boolean;
    injectedExpressionCount?: number;
    injectedMotionCount?: number;
    candidateEntries?: ZipModelEntryCandidate[];
  } | null>(null);
  const [live2dFormError, setLive2dFormError] = useState<string | null>(null);
  const [draggingModelId, setDraggingModelId] = useState<string | null>(null);
  const [moodHaloConfig, setMoodHaloConfig] = useState<MoodHaloConfig>(
    DEFAULT_MOOD_HALO_CONFIG
  );

  const testTimerRef = useRef<number | null>(null);
  const rematteDebounceRef = useRef<number | null>(null);
  const genAbortRef = useRef<AbortController | null>(null);

  const importJsonRef = useRef<HTMLInputElement | null>(null);
  const uploadAvatarRef = useRef<HTMLInputElement | null>(null);
  const uploadPaperDollRef = useRef<HTMLInputElement | null>(null);
  const uploadGlbRef = useRef<HTMLInputElement | null>(null);
  const uploadLive2dZipRef = useRef<HTMLInputElement | null>(null);
  const uploadLive2dFolderRef = useRef<HTMLInputElement | null>(null);

  const activeSpriteVariant: SpriteVariant =
    mascotProportion === 'chibi' ? 'chibi' : 'normal';
  const activeSpriteRecord =
    activeSpriteVariant === 'chibi' ? spriteMetaChibi : spriteMetaNormal;

  // Sync tolerance slider to active variant's persisted tolerance when switching variant or character
  useEffect(() => {
    setSpriteTolerance(
      activeSpriteRecord?.tolerance ?? DEFAULT_MATTING_TOLERANCE
    );
  }, [
    activeSpriteVariant,
    editor?.id,
    activeSpriteRecord?.tolerance,
  ]);

  // Sync Paper Doll Props config for compact live-adjustment bar under preview stage
  const [previewPropsConfig, setPreviewPropsConfig] =
    useState<CharacterPaperDollPropsConfig | null>(null);

  const isEditingFrogTop = editor
    ? isMilkFrogCharacter({
        id: editor.id,
        name: editor.name,
      })
    : false;
  const topEffectivePreviewMode: MascotViewMode =
    mascotViewMode === 'procedural3d' && !isEditingFrogTop
      ? 'paper2d'
      : mascotViewMode;
  const resolvedEditorLive2dModel = useMemo(() => {
    if (!editor) return null;
    return resolveLive2dModelForCharacter(
      { live2dModelId: editor.live2dModelId },
      customLive2dModels
    );
  }, [editor?.live2dModelId, customLive2dModels]);
  const topPreviewUses3D =
    (topEffectivePreviewMode === 'glb' && Boolean(previewGlbBlob)) ||
    (topEffectivePreviewMode === 'procedural3d' && isEditingFrogTop);
  const calibrationVariant: MoodAnchorVariant =
    topEffectivePreviewMode === 'live2d' && Boolean(resolvedEditorLive2dModel)
      ? 'live2d'
      : topPreviewUses3D
        ? '3d'
        : activeSpriteVariant;

  useEffect(() => {
    if (!editor?.id) {
      setMoodAnchorOffset(DEFAULT_MOOD_FACE_ANCHOR_OFFSET);
      setMoodSymbolOverrides({});
      setMoodHaloConfig(DEFAULT_MOOD_HALO_CONFIG);
      return;
    }
    const syncAnchor = () => {
      setMoodAnchorOffset(
        loadMoodFaceAnchorConfig(editor.id, calibrationVariant)
      );
      setMoodSymbolOverrides(
        loadCharacterMoodSymbolOverrides(editor.id, calibrationVariant)
      );
      setMoodHaloConfig(loadMoodHaloConfig(editor.id));
    };
    syncAnchor();
    window.addEventListener(MOOD_FACE_ANCHOR_UPDATED_EVENT, syncAnchor);
    return () =>
      window.removeEventListener(
        MOOD_FACE_ANCHOR_UPDATED_EVENT,
        syncAnchor
      );
  }, [editor?.id, calibrationVariant]);

  useEffect(() => {
    const canCalibrateMood =
      activeEditorTab === 'motion' &&
      (topEffectivePreviewMode === 'paper2d' ||
        (topEffectivePreviewMode === 'live2d' &&
          Boolean(resolvedEditorLive2dModel)) ||
        topPreviewUses3D);
    if (!canCalibrateMood) {
      setMoodAnchorEditMode(false);
      anchorDragRef.current = null;
    }
    if (activeEditorTab !== 'motion') {
      setSelectedMoodSymbol(null);
    }
  }, [
    activeEditorTab,
    topEffectivePreviewMode,
    resolvedEditorLive2dModel,
    topPreviewUses3D,
  ]);

  useEffect(() => {
    if (!editor?.id) {
      setPreviewPropsConfig(null);
      return;
    }
    const syncProps = () => {
      setPreviewPropsConfig(
        loadCharacterPaperDollPropsConfig(editor.id, activeSpriteVariant)
      );
    };
    syncProps();
    window.addEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, syncProps);
    return () =>
      window.removeEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, syncProps);
  }, [editor?.id, activeSpriteVariant]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      genAbortRef.current?.abort();
      genAbortRef.current = null;
      dnaAbortRef.current?.abort();
      dnaAbortRef.current = null;
      setDnaBusyMode(null);
      setDnaFeedback(null);
      setDnaUndoSnapshot(null);
      if (rematteDebounceRef.current !== null) {
        window.clearTimeout(rematteDebounceRef.current);
        rematteDebounceRef.current = null;
      }
      setEditor(null);
      setConfirmDeleteId(null);
      setConfirmRestoreAll(false);
      setFeedback(null);
      setPreviewGlbBlob(null);
      setPreviewZipBlob(null);
      setPreviewLive2dLoading(false);
      setPreviewLive2dFallback(false);
      setPreviewLive2dError(null);
      setLive2dDiagnostic(null);
      setGlbDiagnostic(null);
      setTestReaction(null);
      setPropEditMode(false);
      setSelectedEditPropId(null);
      setPreviewContextScenario(null);
      setMoodAnchorEditMode(false);
      setSelectedMoodSymbol(null);
      anchorDragRef.current = null;
      setTimelineActive(false);
      setTimelinePlaying(false);
      setTimelineProgress(0);
      setManualPose((prev) =>
        prev.active === false && prev.headX === 0 && prev.headY === 0 && prev.headZ === 0
          ? prev
          : DEFAULT_MANUAL_POSE
      );
      setApiDrawerOpen(false);
      setSpritePhase('idle');
      setSpriteError(null);
      setComfyProgressNote('');
      setSpriteMetaNormal(null);
      setSpriteMetaChibi(null);
      setResolvedSpriteInfo(null);
      setLive2dFormOpen(false);
      setLive2dEditingId(null);
      setLive2dDraftZipFile(null);
      setLive2dDraftZipMeta(null);
      setLive2dFormError(null);
      setDraggingModelId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (apiDrawerOpen) return;
        if (editor) {
          setEditor(null);
        } else {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, Boolean(editor), apiDrawerOpen]);

  // Single-source-of-truth requestAnimationFrame driver for Motion Lab timeline & slow-mo playback
  useEffect(() => {
    if (!open || !timelineActive || !timelinePlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setTimelineProgress((prev) => {
        const next =
          prev + (dtSec * playbackRateRef.current) / DEFAULT_MOTION_DURATION_SEC;
        if (next >= 1) {
          setTimelinePlaying(false);
          return 1;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [open, timelineActive, timelinePlaying]);

  const handleActiveDraftChange = useCallback(
    (info: {
      templateId: MotionTemplateId;
      trigger: MotionTriggerType;
      code: string;
    }) => {
      activeWorkshopDraftRef.current = info;
    },
    []
  );

  const handleChangeManualPose = useCallback((next: ManualPoseOverride) => {
    setManualPose(next);
    if (next.active) {
      setTimelinePlaying(false);
    }
  }, []);

  const handleResetManualPose = useCallback(() => {
    setManualPose(DEFAULT_MANUAL_POSE);
    setRecenterNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    return () => {
      if (testTimerRef.current !== null) {
        window.clearTimeout(testTimerRef.current);
      }
      if (rematteDebounceRef.current !== null) {
        window.clearTimeout(rematteDebounceRef.current);
      }
      genAbortRef.current?.abort();
      dnaAbortRef.current?.abort();
    };
  }, []);

  // Sync user-owned Custom Live2D Model Library from localStorage
  useEffect(() => {
    const sync = () => setCustomLive2dModels(loadCustomLive2dModels());
    window.addEventListener(CUSTOM_LIVE2D_MODELS_EVENT, sync);
    return () => window.removeEventListener(CUSTOM_LIVE2D_MODELS_EVENT, sync);
  }, []);

  // Sync previewZipBlob with the currently bound custom Live2D model's local .zip in IndexedDB
  useEffect(() => {
    let cancelled = false;
    if (
      !open ||
      !resolvedEditorLive2dModel ||
      resolvedEditorLive2dModel.sourceType !== 'zip'
    ) {
      setPreviewZipBlob(null);
      return;
    }
    void loadSlotLive2dZip(resolvedEditorLive2dModel.id)
      .then((rec) => {
        if (!cancelled) {
          setPreviewZipBlob(rec?.blob ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewZipBlob(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, resolvedEditorLive2dModel]);

  // Reset Live2D preview fallback & diagnostic whenever the draft Live2D source changes
  useEffect(() => {
    setPreviewLive2dFallback(false);
    setPreviewLive2dError(null);
    setLive2dDiagnostic(null);
    if (mascotViewMode !== 'live2d' || !resolvedEditorLive2dModel) {
      setPreviewLive2dLoading(false);
    }
  }, [
    editor?.id,
    editor?.live2dModelId,
    mascotViewMode,
    resolvedEditorLive2dModel,
  ]);

  const previewCard: CharacterCard | null = useMemo(() => {
    if (!editor) return null;
    return {
      id: editor.id,
      name: editor.name.trim() || '预览角色',
      title: editor.title.trim() || '医学学伴',
      avatarUrl: editor.avatarUrl,
      paperDollUrl: editor.paperDollUrl || undefined,
      appearancePromptNormal: editor.appearancePromptNormal.trim() || undefined,
      appearancePromptChibi: editor.appearancePromptChibi.trim() || undefined,
      spritePrompt: editor.spritePrompt.trim() || undefined,
      spriteStyleLockNormal: editor.spriteStyleLockNormal.trim() || undefined,
      spriteStyleLockChibi: editor.spriteStyleLockChibi.trim() || undefined,
      hasCustomNormalSprite: editor.hasCustomNormalSprite,
      hasCustomChibiSprite: editor.hasCustomChibiSprite,
      hasGlbModel: editor.hasGlbModel,
      glbModelName: editor.glbModelName || undefined,
      glbClipMap: editor.glbClipMap,
      live2dModelId: editor.live2dModelId || undefined,
      systemPrompt: editor.systemPrompt,
      intimacyStagePrompts: editor.intimacyStagePrompts,
      greeting: editor.greetings[0] ?? '',
      greetings: editor.greetings,
      wrongReactionStyle: editor.wrongReactionStyle,
      isBuiltin: editor.isBuiltin,
      createdAt: 0,
      updatedAt: 0,
    };
  }, [editor]);

  if (!open) return null;

  const triggerTestAction = (
    type: 'idle' | 'correct' | 'wrong',
    options?: {
      overrideCode?: string | null;
      styleOverride?: WrongReactionStyle;
      syncMainFloating?: boolean;
    }
  ) => {
    if (testTimerRef.current !== null) {
      window.clearTimeout(testTimerRef.current);
      testTimerRef.current = null;
    }
    const syncMain = options?.syncMainFloating ?? true;
    setManualPose((prev) => (prev.active ? { ...prev, active: false } : prev));
    if (type === 'idle') {
      setPreviewOverrideScript(null);
      setTestReaction(null);
      setTimelineActive(false);
      setTimelinePlaying(false);
      setTimelineProgress(0);
      setSelectedMoodSymbol(null);
      if (syncMain) {
        onTestMascotReaction?.('idle');
      }
      return;
    }
    setPreviewOverrideScript(options?.overrideCode ?? null);
    setPreviewOverrideNonce((n) => n + 1);
    setTestReaction(type);
    setTestReactionNonce((n) => n + 1);
    setTimelineActive(true);
    setTimelineProgress(0);
    setTimelinePlaying(true);
    if (syncMain) {
      onTestMascotReaction?.(
        type,
        options?.styleOverride ?? editor?.wrongReactionStyle
      );
    }
  };

  const handleRecenterPreview = () => {
    if (testTimerRef.current !== null) {
      window.clearTimeout(testTimerRef.current);
      testTimerRef.current = null;
    }
    setTimelineActive(false);
    setTimelinePlaying(false);
    setTimelineProgress(0);
    setSelectedMoodSymbol(null);
    setManualPose(DEFAULT_MANUAL_POSE);
    setPreviewOverrideScript(null);
    setTestReaction(null);
    setScriptRuntimeError(null);
    setRecenterNonce((n) => n + 1);
    onTestMascotReaction?.('idle');
  };

  const ensureScrubScriptReady = () => {
    if (testReaction) return;
    const draft = activeWorkshopDraftRef.current;
    const trigger: MotionTriggerType = draft?.trigger ?? 'correct';
    const tpl: MotionTemplateId =
      draft?.templateId ?? editor?.wrongReactionStyle ?? 'auto';
    const code =
      draft?.code?.trim() || getMotionSlotScript(tpl, trigger).code;
    setPreviewOverrideScript(code);
    setPreviewOverrideNonce((n) => n + 1);
    setTestReaction(trigger);
    setTestReactionNonce((n) => n + 1);
  };

  const handleToggleTimelinePlay = () => {
    setManualPose((prev) => (prev.active ? { ...prev, active: false } : prev));
    if (timelineActive && timelinePlaying) {
      setTimelinePlaying(false);
      return;
    }
    ensureScrubScriptReady();
    if (!timelineActive || timelineProgress >= 0.995) {
      setTimelineProgress(0);
    }
    setTimelineActive(true);
    setTimelinePlaying(true);
  };

  const handleScrubProgress = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setManualPose((prev) => (prev.active ? { ...prev, active: false } : prev));
    ensureScrubScriptReady();
    setTimelineActive(true);
    setTimelinePlaying(false);
    setTimelineProgress(clamped);
  };

  const handlePreviewMotionScript = (
    templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string
  ) => {
    triggerTestAction(trigger, {
      overrideCode: code,
      styleOverride: templateId,
      syncMainFloating: false,
    });
  };

  const handleApplyAndPlayMotionScript = (
    templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string
  ) => {
    triggerTestAction(trigger, {
      overrideCode: code,
      styleOverride: templateId,
      syncMainFloating: true,
    });
  };

  const handleScrubPreviewMotionScript = (
    _templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string,
    targetProgress: number
  ) => {
    if (testTimerRef.current !== null) {
      window.clearTimeout(testTimerRef.current);
      testTimerRef.current = null;
    }
    const clamped = Math.max(0, Math.min(1, targetProgress));
    setManualPose((prev) => (prev.active ? { ...prev, active: false } : prev));
    setPreviewOverrideScript(code);
    setPreviewOverrideNonce((n) => n + 1);
    setTestReaction(trigger);
    setTestReactionNonce((n) => n + 1);
    setTimelineActive(true);
    setTimelinePlaying(false);
    setTimelineProgress(clamped);
  };

  const bindLive2dModelToDraft = (modelId: string) => {
    setPreviewLive2dFallback(false);
    setPreviewLive2dError(null);
    setLive2dDiagnostic(null);
    setLive2dRetryNonce((n) => n + 1);
    setEditor((prev) => (prev ? { ...prev, live2dModelId: modelId } : null));
    if (editor && editor.mode === 'edit') {
      const existing = characters.find((c) => c.id === editor.id);
      if (existing) {
        onSaveCharacter({
          ...existing,
          live2dModelId: modelId || undefined,
          updatedAt: Date.now(),
        });
      }
    }
  };

  const openAddCustomLive2dForm = (defaultTab: CustomLive2dSourceType = 'url') => {
    setLive2dEditingId(null);
    setLive2dSourceTab(defaultTab);
    setLive2dDraftName('');
    setLive2dDraftUrl('');
    setLive2dDraftIsChibi(false);
    setLive2dDraftZipFile(null);
    setLive2dDraftEntryPath('');
    setLive2dDraftZipMeta(null);
    setLive2dFormError(null);
    setLive2dFormOpen(true);
  };

  const openEditCustomLive2dForm = (item: CustomLive2dModelItem) => {
    setLive2dEditingId(item.id);
    setLive2dSourceTab(item.sourceType);
    setLive2dDraftName(item.name);
    setLive2dDraftUrl(item.customUrl ?? '');
    setLive2dDraftIsChibi(Boolean(item.isChibi));
    setLive2dDraftZipFile(null);
    setLive2dDraftEntryPath(item.zipModelEntryPath ?? '');
    setLive2dDraftZipMeta(
      item.sourceType === 'zip' && item.zipFileName
        ? {
            fileName: item.zipFileName,
            sizeBytes: item.zipSizeBytes ?? 0,
            isCubism4: item.zipIsCubism4 !== false,
            entryPath: item.zipModelEntryPath,
            moc3Version: item.zipMoc3Version ?? null,
            generationLabel:
              item.zipGenerationLabel ||
              (item.zipIsCubism4 !== false ? 'Cubism 4' : 'Cubism 2.1'),
            isCubism5:
              typeof item.zipMoc3Version === 'number' && item.zipMoc3Version >= 5,
            hasVtubeConfig: Boolean(item.zipHasVtubeConfig),
          }
        : null
    );
    setLive2dFormError(null);
    setLive2dFormOpen(true);

    if (item.sourceType === 'zip') {
      void loadSlotLive2dZip(item.id)
        .then(async (rec) => {
          if (!rec?.blob) return;
          const validated = await validateLive2dZipFile(
            rec.blob,
            item.zipModelEntryPath
          );
          setLive2dDraftEntryPath(validated.entryPath);
          setLive2dDraftZipMeta({
            fileName: item.zipFileName || rec.fileName,
            sizeBytes: item.zipSizeBytes ?? rec.sizeBytes,
            isCubism4: validated.isCubism4,
            textureCount: validated.textureCount,
            entryPath: validated.entryPath,
            moc3Version: validated.moc3Version,
            generationLabel: validated.generationLabel,
            isCubism5: validated.isCubism5,
            compatibilityWarning: validated.compatibilityWarning,
            hasVtubeConfig: validated.hasVtubeConfig,
            injectedExpressionCount: validated.injectedExpressionCount,
            injectedMotionCount: validated.injectedMotionCount,
            candidateEntries: validated.candidateEntries,
          });
        })
        .catch(() => {
          // Keep stored metadata when offline blob inspect fails
        });
    }
  };

  const applyValidatedZipFileToForm = async (
    file: File,
    preferredEntryPath?: string
  ) => {
    const validated = await validateLive2dZipFile(file, preferredEntryPath);
    setLive2dDraftZipFile(file);
    setLive2dDraftEntryPath(validated.entryPath);
    setLive2dDraftZipMeta({
      fileName: file.name,
      sizeBytes: file.size,
      isCubism4: validated.isCubism4,
      textureCount: validated.textureCount,
      entryPath: validated.entryPath,
      moc3Version: validated.moc3Version,
      generationLabel: validated.generationLabel,
      isCubism5: validated.isCubism5,
      compatibilityWarning: validated.compatibilityWarning,
      hasVtubeConfig: validated.hasVtubeConfig,
      injectedExpressionCount: validated.injectedExpressionCount,
      injectedMotionCount: validated.injectedMotionCount,
      candidateEntries: validated.candidateEntries,
    });
    if (!live2dDraftName.trim()) {
      setLive2dDraftName(file.name.replace(/\.zip$/i, '').slice(0, 28));
    }
  };

  const handleSelectZipFileForForm = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLive2dZipBusy(true);
    setLive2dFormError(null);
    try {
      await applyValidatedZipFileToForm(file);
    } catch (err) {
      setLive2dDraftZipFile(null);
      setLive2dDraftEntryPath('');
      setLive2dFormError(
        err instanceof Error ? err.message : '校验本地 Live2D .zip 模型包失败。'
      );
    } finally {
      setLive2dZipBusy(false);
    }
  };

  const handleSelectFolderForForm = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);
    e.target.value = '';
    setLive2dZipBusy(true);
    setLive2dFormError(null);
    try {
      const packedZip = await packFolderFilesToZipFile(fileArray);
      await applyValidatedZipFileToForm(packedZip);
    } catch (err) {
      setLive2dDraftZipFile(null);
      setLive2dDraftEntryPath('');
      setLive2dFormError(
        err instanceof Error ? err.message : '打包或校验本地 Live2D 模型文件夹失败。'
      );
    } finally {
      setLive2dZipBusy(false);
    }
  };

  const handleSwitchZipCandidateEntry = async (nextEntryPath: string) => {
    setLive2dDraftEntryPath(nextEntryPath);
    setLive2dFormError(null);
    setLive2dZipBusy(true);
    try {
      let targetBlob: Blob | null = live2dDraftZipFile;
      if (!targetBlob && live2dEditingId) {
        const stored = await loadSlotLive2dZip(live2dEditingId);
        targetBlob = stored?.blob ?? null;
      }
      if (!targetBlob) return;
      const validated = await validateLive2dZipFile(targetBlob, nextEntryPath);
      setLive2dDraftEntryPath(validated.entryPath);
      setLive2dDraftZipMeta((prev) => ({
        fileName: prev?.fileName || live2dDraftZipFile?.name || 'model.zip',
        sizeBytes: prev?.sizeBytes ?? live2dDraftZipFile?.size ?? 0,
        isCubism4: validated.isCubism4,
        textureCount: validated.textureCount,
        entryPath: validated.entryPath,
        moc3Version: validated.moc3Version,
        generationLabel: validated.generationLabel,
        isCubism5: validated.isCubism5,
        compatibilityWarning: validated.compatibilityWarning,
        hasVtubeConfig: validated.hasVtubeConfig,
        injectedExpressionCount: validated.injectedExpressionCount,
        injectedMotionCount: validated.injectedMotionCount,
        candidateEntries: validated.candidateEntries,
      }));
    } catch (err) {
      setLive2dFormError(
        err instanceof Error ? err.message : '切换包内模型入口失败。'
      );
    } finally {
      setLive2dZipBusy(false);
    }
  };

  const handleSaveCustomLive2dModel = async () => {
    setLive2dFormError(null);
    if (live2dSourceTab === 'url') {
      const trimmedUrl = live2dDraftUrl.trim();
      if (!trimmedUrl) {
        setLive2dFormError(
          '请填写模型 JSON 链接（.model3.json 或 .model.json）。'
        );
        return;
      }
      const normalized = normalizeLive2dModelUrl(trimmedUrl);
      if (!/^https?:\/\//i.test(normalized)) {
        setLive2dFormError(
          '链接须以 https:// 开头，支持自动将 github.com/.../blob/... 转为 raw 直链。'
        );
        return;
      }
      setLive2dZipBusy(true);
      try {
        const modelId = live2dEditingId || createCustomLive2dModelId();
        await deleteSlotLive2dZip(modelId);
        const saved = upsertCustomLive2dModel({
          id: modelId,
          name: live2dDraftName.trim() || '在线 Live2D 模型',
          sourceType: 'url',
          customUrl: normalized,
          isChibi: live2dDraftIsChibi,
        });
        setCustomLive2dModels(loadCustomLive2dModels());
        setLive2dFormOpen(false);
        setLive2dEditingId(null);
        setPreviewZipBlob(null);
        bindLive2dModelToDraft(saved.id);
        onChangeMascotViewMode('live2d');
        setFeedback({
          type: 'ok',
          text: `已${live2dEditingId ? '更新' : '添加'}在线 Live2D 模型「${saved.name}」并绑定到当前角色预览。`,
        });
      } catch (err) {
        setLive2dFormError(
          err instanceof Error ? err.message : '保存 Live2D 模型链接失败。'
        );
      } finally {
        setLive2dZipBusy(false);
      }
      return;
    }

    // Local .zip / folder mode
    const existingItem = live2dEditingId
      ? customLive2dModels.find((m) => m.id === live2dEditingId) ?? null
      : null;
    if (!live2dDraftZipFile && (!existingItem || existingItem.sourceType !== 'zip')) {
      setLive2dFormError('请选择一个包含 Live2D 模型的本地 .zip 压缩包或本地模型文件夹。');
      return;
    }

    setLive2dZipBusy(true);
    try {
      const modelId = live2dEditingId || createCustomLive2dModelId();
      let zipFileName = existingItem?.zipFileName ?? 'model.zip';
      let zipSizeBytes = existingItem?.zipSizeBytes ?? 0;
      let zipIsCubism4 = live2dDraftZipMeta?.isCubism4 ?? (existingItem?.zipIsCubism4 !== false);
      let zipModelEntryPath =
        live2dDraftEntryPath || existingItem?.zipModelEntryPath || undefined;
      let zipMoc3Version: number | null | undefined =
        live2dDraftZipMeta?.moc3Version ?? existingItem?.zipMoc3Version;
      let zipGenerationLabel =
        live2dDraftZipMeta?.generationLabel ?? existingItem?.zipGenerationLabel;
      let zipHasVtubeConfig =
        live2dDraftZipMeta?.hasVtubeConfig ?? existingItem?.zipHasVtubeConfig;

      if (live2dDraftZipFile) {
        const validated = await validateLive2dZipFile(
          live2dDraftZipFile,
          live2dDraftEntryPath || undefined
        );
        const stored = await saveSlotLive2dZip(modelId, live2dDraftZipFile);
        zipFileName = stored.fileName;
        zipSizeBytes = stored.sizeBytes;
        zipIsCubism4 = validated.isCubism4;
        zipModelEntryPath = validated.entryPath;
        zipMoc3Version = validated.moc3Version;
        zipGenerationLabel = validated.generationLabel;
        zipHasVtubeConfig = validated.hasVtubeConfig;
        setPreviewZipBlob(stored.blob);
      }

      const saved = upsertCustomLive2dModel({
        id: modelId,
        name:
          live2dDraftName.trim() ||
          zipFileName.replace(/\.zip$/i, '').slice(0, 28) ||
          '本地 Live2D 模型',
        sourceType: 'zip',
        zipFileName,
        zipSizeBytes,
        zipIsCubism4,
        zipModelEntryPath,
        zipMoc3Version,
        zipGenerationLabel,
        zipHasVtubeConfig,
        isChibi: live2dDraftIsChibi,
      });
      setCustomLive2dModels(loadCustomLive2dModels());
      setLive2dFormOpen(false);
      setLive2dEditingId(null);
      setLive2dDraftZipFile(null);
      setLive2dDraftEntryPath('');
      bindLive2dModelToDraft(saved.id);
      onChangeMascotViewMode('live2d');
      setFeedback({
        type: 'ok',
        text: `已${live2dEditingId ? '更新' : '离线导入'}本地 Live2D 模型「${saved.name}」（${
          zipGenerationLabel || (zipIsCubism4 ? 'Cubism 4' : 'Cubism 2.1')
        } · ${formatModelBytes(zipSizeBytes)}），正在实时预览。`,
      });
    } catch (err) {
      setLive2dFormError(
        err instanceof Error ? err.message : '保存本地 Live2D 模型失败。'
      );
    } finally {
      setLive2dZipBusy(false);
    }
  };

  const handleDeleteCustomLive2dModel = async (item: CustomLive2dModelItem) => {
    setLive2dZipBusy(true);
    try {
      await deleteSlotLive2dZip(item.id);
      const nextList = deleteCustomLive2dModel(item.id);
      setCustomLive2dModels(nextList);
      if (live2dEditingId === item.id) {
        setLive2dFormOpen(false);
        setLive2dEditingId(null);
      }
      if (editor?.live2dModelId === item.id) {
        setPreviewZipBlob(null);
        setPreviewLive2dFallback(false);
        setPreviewLive2dError(null);
        setLive2dDiagnostic(null);
        bindLive2dModelToDraft('');
      }
      setFeedback({
        type: 'ok',
        text: `已删除自定义 Live2D 模型「${item.name}」。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '删除自定义 Live2D 模型失败。',
      });
    } finally {
      setLive2dZipBusy(false);
    }
  };

  const handleMoveCustomLive2dModel = (
    modelId: string,
    direction: 'up' | 'down'
  ) => {
    const ids = customLive2dModels.map((m) => m.id);
    const idx = ids.indexOf(modelId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ids.length) return;
    const nextIds = [...ids];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    setCustomLive2dModels(reorderCustomLive2dModels(nextIds));
  };

  const handleDropReorderCustomLive2dModel = (targetId: string) => {
    if (!draggingModelId || draggingModelId === targetId) {
      setDraggingModelId(null);
      return;
    }
    const ids = customLive2dModels.map((m) => m.id);
    const fromIdx = ids.indexOf(draggingModelId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx !== -1 && toIdx !== -1) {
      const nextIds = [...ids];
      const [moved] = nextIds.splice(fromIdx, 1);
      nextIds.splice(toIdx, 0, moved);
      setCustomLive2dModels(reorderCustomLive2dModels(nextIds));
    }
    setDraggingModelId(null);
  };

  const handleRetryLive2dPreview = () => {
    setPreviewLive2dFallback(false);
    setPreviewLive2dError(null);
    setPreviewLive2dLoading(true);
    setLive2dDiagnostic(null);
    setLive2dRetryNonce((n) => n + 1);
  };

  const setVariantIdleRecord = (
    variant: SpriteVariant,
    record: StoredPaperSpriteRecord | null
  ) => {
    if (variant === 'chibi') {
      setSpriteMetaChibi(record);
    } else {
      setSpriteMetaNormal(record);
    }
  };

  const openEdit = (card: CharacterCard) => {
    genAbortRef.current?.abort();
    genAbortRef.current = null;
    dnaAbortRef.current?.abort();
    dnaAbortRef.current = null;
    setDnaBusyMode(null);
    setDnaFeedback(null);
    setDnaUndoSnapshot(null);
    setActiveAppearanceTab('normal');
    setFeedback(null);
    setConfirmDeleteId(null);
    setConfirmRestoreAll(false);
    setPreviewGlbBlob(null);
    setPreviewZipBlob(null);
    setPreviewLive2dFallback(false);
    setLive2dDiagnostic(null);
    setGlbDiagnostic(null);
    setTestReaction(null);
    setTimelineActive(false);
    setTimelinePlaying(false);
    setTimelineProgress(0);
    setManualPose(DEFAULT_MANUAL_POSE);
    setApiDrawerOpen(false);
    setSpritePhase('idle');
    setSpriteError(null);
    setSpriteMetaNormal(null);
    setSpriteMetaChibi(null);
    setPropEditMode(false);
    setSelectedEditPropId(null);
    setMoodAnchorEditMode(false);
    setSelectedMoodSymbol(null);
    anchorDragRef.current = null;
    setComfyProgressNote('');
    setLive2dFormOpen(false);
    setLive2dEditingId(null);
    setLive2dFormError(null);
    setActiveEditorTab('basic');
    setShowIntimacyStages(false);
    setPreviewOverrideScript(null);
    setScriptRuntimeError(null);
    const bond = bondsByCharId[card.id];
    const currentLv = getIntimacyLevelInfo(bond?.exp ?? 0).level;
    setActiveStageTab(String(currentLv) as IntimacyStageKey);
    const defaultDna = getDefaultAppearancePromptsForCard(card);
    setEditor({
      mode: 'edit',
      id: card.id,
      isBuiltin: Boolean(card.isBuiltin),
      name: card.name,
      title: card.title,
      avatarUrl: card.avatarUrl,
      paperDollUrl: card.paperDollUrl ?? '',
      appearancePromptNormal:
        card.appearancePromptNormal?.trim() || defaultDna.normal,
      appearancePromptChibi:
        card.appearancePromptChibi?.trim() || defaultDna.chibi,
      spritePrompt:
        card.spritePrompt?.trim() || getDefaultSubjectPromptForCharacter(card),
      spriteStyleLockNormal:
        card.spriteStyleLockNormal?.trim() || getDefaultStyleLock('normal'),
      spriteStyleLockChibi:
        card.spriteStyleLockChibi?.trim() || getDefaultStyleLock('chibi'),
      hasCustomNormalSprite: Boolean(card.hasCustomNormalSprite),
      hasCustomChibiSprite: Boolean(card.hasCustomChibiSprite),
      hasGlbModel: Boolean(card.hasGlbModel),
      glbModelName: card.glbModelName ?? '',
      glbSizeBytes: 0,
      glbClipMap: { ...(card.glbClipMap ?? {}) },
      live2dModelId: card.live2dModelId ?? '',
      systemPrompt: card.systemPrompt,
      intimacyStagePrompts: sanitizeIntimacyStagePrompts(
        card.intimacyStagePrompts,
        card.id
      ),
      greetings: resolveCharacterGreetings(card),
      toneTweak: bond?.toneTweak ?? '',
      wrongReactionStyle: card.wrongReactionStyle ?? 'auto',
    });
    void Promise.all([
      loadPaperSprite(card.id, 'normal', 'idle'),
      loadPaperSprite(card.id, 'chibi', 'idle'),
    ]).then(([normalRec, chibiRec]) => {
      setSpriteMetaNormal(normalRec);
      setSpriteMetaChibi(chibiRec);
      setEditor((prev) =>
        prev && prev.id === card.id
          ? {
              ...prev,
              hasCustomNormalSprite: Boolean(normalRec),
              hasCustomChibiSprite: Boolean(chibiRec),
            }
          : prev
      );
    });
    void loadCharacterGlbModel(card.id).then((rec) => {
      if (!rec) return;
      setPreviewGlbBlob(rec.blob);
      setEditor((prev) =>
        prev && prev.id === card.id
          ? {
              ...prev,
              hasGlbModel: true,
              glbModelName: rec.fileName,
              glbSizeBytes: rec.sizeBytes,
            }
          : prev
      );
    });
  };

  const openCreate = () => {
    genAbortRef.current?.abort();
    genAbortRef.current = null;
    dnaAbortRef.current?.abort();
    dnaAbortRef.current = null;
    setDnaBusyMode(null);
    setDnaFeedback(null);
    setDnaUndoSnapshot(null);
    setActiveAppearanceTab('normal');
    setFeedback(null);
    setConfirmDeleteId(null);
    setConfirmRestoreAll(false);
    setPreviewGlbBlob(null);
    setPreviewZipBlob(null);
    setPreviewLive2dFallback(false);
    setLive2dDiagnostic(null);
    setGlbDiagnostic(null);
    setTestReaction(null);
    setTimelineActive(false);
    setTimelinePlaying(false);
    setTimelineProgress(0);
    setManualPose(DEFAULT_MANUAL_POSE);
    setApiDrawerOpen(false);
    setSpritePhase('idle');
    setSpriteError(null);
    setSpriteMetaNormal(null);
    setSpriteMetaChibi(null);
    setPropEditMode(false);
    setSelectedEditPropId(null);
    setMoodAnchorEditMode(false);
    setSelectedMoodSymbol(null);
    anchorDragRef.current = null;
    setComfyProgressNote('');
    setLive2dFormOpen(false);
    setLive2dEditingId(null);
    setLive2dFormError(null);
    setActiveEditorTab('basic');
    setShowIntimacyStages(false);
    setPreviewOverrideScript(null);
    setScriptRuntimeError(null);
    setActiveStageTab('1');
    const newId = `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const defaultPrompt =
      '你是一个性格鲜明、讲题透彻的医学刷题伴学角色。请结合基础医学、临床医学、药学或预防医学考点用自然口语陪伴用户复习，同时保证专业知识与推导 100% 准确。';
    const draftCard = {
      id: newId,
      name: '医学伴学搭档',
      title: '专属医学学伴',
      systemPrompt: defaultPrompt,
    };
    const defaultDna = getDefaultAppearancePromptsForCard(draftCard);
    setEditor({
      mode: 'create',
      id: newId,
      isBuiltin: false,
      name: '',
      title: '专属医学学伴',
      avatarUrl: '',
      paperDollUrl: '',
      appearancePromptNormal: defaultDna.normal,
      appearancePromptChibi: defaultDna.chibi,
      spritePrompt: getDefaultSubjectPromptForCharacter(draftCard),
      spriteStyleLockNormal: getDefaultStyleLock('normal'),
      spriteStyleLockChibi: getDefaultStyleLock('chibi'),
      hasCustomNormalSprite: false,
      hasCustomChibiSprite: false,
      hasGlbModel: false,
      glbModelName: '',
      glbSizeBytes: 0,
      glbClipMap: {},
      live2dModelId: '',
      systemPrompt: defaultPrompt,
      intimacyStagePrompts: { ...GENERIC_INTIMACY_STAGE_PROMPTS },
      greetings: [
        '你好呀！*轻轻挥了挥手* 今天想聊点什么？如果碰到卡壳的医学题目或截图也可以丢给我～',
      ],
      toneTweak: '',
      wrongReactionStyle: 'auto',
    });
  };

  const handleJumpToAppearanceDna = (focusTab?: 'normal' | 'chibi') => {
    if (focusTab) setActiveAppearanceTab(focusTab);
    setActiveEditorTab('basic');
    window.setTimeout(() => {
      dnaSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 80);
  };

  const handleCancelDnaAi = () => {
    dnaAbortRef.current?.abort();
    dnaAbortRef.current = null;
    setDnaBusyMode(null);
  };

  const handleGenerateDualAppearanceDna = async () => {
    if (!editor || dnaBusyMode) return;
    const ready = isAiConfigReadyForPromptHelper(aiConfig);
    if (!ready.ok) {
      setDnaFeedback({
        type: 'err',
        text: ready.reason || 'AI 渠道尚未配置完整。',
        missingConfig: true,
      });
      return;
    }
    dnaAbortRef.current?.abort();
    const controller = new AbortController();
    dnaAbortRef.current = controller;
    setDnaBusyMode('dual');
    setDnaFeedback(null);
    setDnaUndoSnapshot({
      normal: editor.appearancePromptNormal,
      chibi: editor.appearancePromptChibi,
    });
    try {
      const result = await generateDualAppearancePrompts({
        aiConfig,
        name: editor.name.trim() || '医学学伴',
        title: editor.title.trim() || '伴学角色',
        systemPrompt: editor.systemPrompt.trim(),
        signal: controller.signal,
      });
      setEditor((prev) =>
        prev && prev.id === editor.id
          ? {
              ...prev,
              appearancePromptNormal: result.normal.slice(0, 1000),
              appearancePromptChibi: result.chibi.slice(0, 1000),
            }
          : prev
      );
      setDnaFeedback({
        type: 'ok',
        text: '已根据人设一键同步生成「正常版」与「Q版」外貌基因词！',
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setDnaFeedback({ type: 'err', text: '已取消 AI 生成外貌基因。' });
      } else {
        setDnaFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'AI 生成双版外貌基因失败。',
        });
      }
    } finally {
      if (dnaAbortRef.current === controller) {
        dnaAbortRef.current = null;
      }
      setDnaBusyMode(null);
    }
  };

  const handleConvertNormalToChibiDna = async () => {
    if (!editor || dnaBusyMode) return;
    const normalSrc = editor.appearancePromptNormal.trim();
    if (!normalSrc) {
      setDnaFeedback({
        type: 'err',
        text: '请先填写「正常版外貌基因」，再同步转写为 Q 版。',
      });
      setActiveAppearanceTab('normal');
      return;
    }
    const ready = isAiConfigReadyForPromptHelper(aiConfig);
    if (!ready.ok) {
      setDnaFeedback({
        type: 'err',
        text: ready.reason || 'AI 渠道尚未配置完整。',
        missingConfig: true,
      });
      return;
    }
    dnaAbortRef.current?.abort();
    const controller = new AbortController();
    dnaAbortRef.current = controller;
    setDnaBusyMode('toChibi');
    setDnaFeedback(null);
    setDnaUndoSnapshot({
      normal: editor.appearancePromptNormal,
      chibi: editor.appearancePromptChibi,
    });
    setActiveAppearanceTab('chibi');
    try {
      const converted = await streamPromptRewrite({
        aiConfig,
        scene: 'appearance_to_chibi',
        currentPrompt: normalSrc,
        instruction:
          '保留发色、瞳色、标志头饰与核心穿搭元素，将该正常版外貌词精确转写为 Q 版二头身圆润大眼与简化萌系服装外貌基因（不含动作与背景）。',
        characterContext: {
          name: editor.name,
          title: editor.title,
          appearanceNormal: normalSrc,
          appearanceChibi: editor.appearancePromptChibi,
        },
        onPartialText: (partial) => {
          setEditor((prev) =>
            prev && prev.id === editor.id
              ? { ...prev, appearancePromptChibi: partial.slice(0, 1000) }
              : prev
          );
        },
        signal: controller.signal,
      });
      setEditor((prev) =>
        prev && prev.id === editor.id
          ? { ...prev, appearancePromptChibi: converted.slice(0, 1000) }
          : prev
      );
      setDnaFeedback({
        type: 'ok',
        text: '已将正常版外貌同步转写为同款发色与服饰的「Q版外貌基因」。',
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setDnaFeedback({ type: 'err', text: '已取消转写 Q 版外貌词。' });
      } else {
        setDnaFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : '同步转写 Q 版外貌词失败。',
        });
      }
    } finally {
      if (dnaAbortRef.current === controller) {
        dnaAbortRef.current = null;
      }
      setDnaBusyMode(null);
    }
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    setAvatarBusy(true);
    setFeedback(null);
    try {
      const compressed = await compressAvatarFile(file);
      setEditor((prev) => (prev ? { ...prev, avatarUrl: compressed } : null));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '头像图片处理失败。',
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleCancelComfyGenerate = () => {
    genAbortRef.current?.abort();
    genAbortRef.current = null;
    setSpritePhase('idle');
    setComfyProgressNote('');
  };

  const handleGenerateComfySprite = async (comfyParams: {
    apiUrl: string;
    workflowJson: string;
    negativePrompt: string;
    presetName: string;
  }) => {
    if (!editor) return;
    const variant = activeSpriteVariant;
    const subject = editor.spritePrompt.trim();
    const appearancePrompt = useSpriteAppearanceDna
      ? (variant === 'chibi'
          ? editor.appearancePromptChibi
          : editor.appearancePromptNormal
        ).trim()
      : '';
    if (!subject && !appearancePrompt) {
      setSpriteError('请先填写角色外貌基因或立绘动作/神态提示词。');
      setSpritePhase('error');
      return;
    }

    genAbortRef.current?.abort();
    const controller = new AbortController();
    genAbortRef.current = controller;

    const customLock =
      variant === 'chibi'
        ? editor.spriteStyleLockChibi
        : editor.spriteStyleLockNormal;
    const fullPrompt = composeFullSpritePrompt(
      subject,
      variant,
      customLock,
      appearancePrompt
    );

    setSpriteError(null);
    setFeedback(null);
    setComfyProgressNote(
      `正在生成「${variant === 'chibi' ? 'Q版二头身' : '正常全身'}」透明立绘…`
    );
    try {
      const { record, usedPresetName } = await generateAndStoreComfyPaperSprite({
        characterId: editor.id,
        variant,
        state: 'idle',
        apiUrl: comfyParams.apiUrl,
        workflowJson: comfyParams.workflowJson,
        positivePrompt: fullPrompt,
        negativePrompt: comfyParams.negativePrompt,
        tolerance: spriteTolerance,
        presetName: comfyParams.presetName,
        onPhaseChange: setSpritePhase,
        onProgressNote: setComfyProgressNote,
        signal: controller.signal,
      });

      setVariantIdleRecord(variant, record);
      setEditor((prev) =>
        prev && prev.id === editor.id
          ? {
              ...prev,
              hasCustomNormalSprite:
                variant === 'normal' ? true : prev.hasCustomNormalSprite,
              hasCustomChibiSprite:
                variant === 'chibi' ? true : prev.hasCustomChibiSprite,
            }
          : prev
      );
      onChangeMascotViewMode('paper2d');
      setFeedback({
        type: 'ok',
        text: `已由本地 ComfyUI（${usedPresetName}）生成「${
          variant === 'chibi' ? 'Q版' : '正常版'
        }」透明立绘并完成四边连通去背与裁切（${formatModelBytes(
          record.sizeBytes
        )}），已存入本地 IndexedDB。`,
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setSpritePhase('idle');
        setComfyProgressNote('');
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'ComfyUI 立绘生成失败，请检查连接与工作流节点。';
      setSpritePhase('error');
      setSpriteError(msg);
    } finally {
      if (genAbortRef.current === controller) {
        genAbortRef.current = null;
      }
    }
  };

  const handlePaperDollUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    const variant = activeSpriteVariant;
    setPaperDollBusy(true);
    setSpriteError(null);
    setFeedback(null);
    try {
      const record = await uploadAndStorePaperSprite({
        characterId: editor.id,
        variant,
        state: 'idle',
        file,
        removeWhiteBg: removePaperDollWhiteBg,
        tolerance: spriteTolerance,
        onPhaseChange: setSpritePhase,
      });
      setVariantIdleRecord(variant, record);
      setEditor((prev) =>
        prev && prev.id === editor.id
          ? {
              ...prev,
              paperDollUrl: '',
              hasCustomNormalSprite:
                variant === 'normal' ? true : prev.hasCustomNormalSprite,
              hasCustomChibiSprite:
                variant === 'chibi' ? true : prev.hasCustomChibiSprite,
            }
          : prev
      );
      onChangeMascotViewMode('paper2d');
      setFeedback({
        type: 'ok',
        text: record.isAnimated
          ? `已原样无损导入动态透明图（${formatModelBytes(
              record.sizeBytes
            )}），保留全部动画帧直通存入 IndexedDB。`
          : removePaperDollWhiteBg
          ? `已导入「${
              variant === 'chibi' ? 'Q版' : '正常版'
            }」立绘并完成四边连通去背与 1px 边缘羽化（${formatModelBytes(
              record.sizeBytes
            )}），存入 IndexedDB。`
          : `已导入本地透明立绘（${formatModelBytes(
              record.sizeBytes
            )}），存入 IndexedDB。`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '自定义立绘处理失败。';
      setSpritePhase('error');
      setSpriteError(msg);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setPaperDollBusy(false);
    }
  };

  const handleRestoreDefaultSprite = async () => {
    if (!editor) return;
    const variant = activeSpriteVariant;
    setPaperDollBusy(true);
    setSpriteError(null);
    try {
      await deleteAllVariantPaperSprites(editor.id, variant);
      setVariantIdleRecord(variant, null);
      setSpriteTolerance(DEFAULT_MATTING_TOLERANCE);
      setSpritePhase('idle');
      setEditor((prev) =>
        prev && prev.id === editor.id
          ? {
              ...prev,
              paperDollUrl: '',
              hasCustomNormalSprite:
                variant === 'normal' ? false : prev.hasCustomNormalSprite,
              hasCustomChibiSprite:
                variant === 'chibi' ? false : prev.hasCustomChibiSprite,
            }
          : prev
      );
      setFeedback({
        type: 'ok',
        text: `已恢复该角色「${
          variant === 'chibi' ? 'Q版' : '正常版'
        }」为内置默认 AI 精绘立绘。`,
      });
    } finally {
      setPaperDollBusy(false);
    }
  };

  const handleRematteIdleTolerance = async (nextTolerance: number) => {
    if (!editor) return;
    const charId = editor.id;
    const variant = activeSpriteVariant;
    const prebuiltEntry = PREBUILT_PAPER_SPRITES[charId];
    const fallbackSourceUrl =
      variant === 'chibi'
        ? prebuiltEntry?.chibi ?? prebuiltEntry?.normal ?? null
        : prebuiltEntry?.normal ?? prebuiltEntry?.chibi ?? null;

    setRematteBusy(true);
    try {
      const updated = await remattePaperSpriteWithTolerance({
        characterId: charId,
        variant,
        state: 'idle',
        tolerance: nextTolerance,
        fallbackSourceUrl,
      });
      if (!updated) return;
      setVariantIdleRecord(variant, updated);
      setEditor((prev) =>
        prev && prev.id === charId
          ? {
              ...prev,
              hasCustomNormalSprite:
                variant === 'normal' ? true : prev.hasCustomNormalSprite,
              hasCustomChibiSprite:
                variant === 'chibi' ? true : prev.hasCustomChibiSprite,
            }
          : prev
      );
    } catch {
      // Non-fatal slider adjustment error
    } finally {
      setRematteBusy(false);
    }
  };

  const handleToleranceChange = (nextTolerance: number) => {
    setSpriteTolerance(nextTolerance);
    if (!editor) return;
    if (rematteDebounceRef.current !== null) {
      window.clearTimeout(rematteDebounceRef.current);
    }
    rematteDebounceRef.current = window.setTimeout(() => {
      rematteDebounceRef.current = null;
      void handleRematteIdleTolerance(nextTolerance);
    }, 160);
  };

  const handleGlbUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    setGlbBusy(true);
    setFeedback(null);
    try {
      const saved = await saveCharacterGlbModel(editor.id, file);
      setPreviewGlbBlob(saved.blob);
      setGlbDiagnostic(null);
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              hasGlbModel: true,
              glbModelName: saved.fileName,
              glbSizeBytes: saved.sizeBytes,
              glbClipMap: {},
            }
          : null
      );
      onChangeMascotViewMode('glb');
      const isVrm = saved.fileName.toLowerCase().endsWith('.vrm');
      setFeedback({
        type: 'ok',
        text: isVrm
          ? `已将 VRM 二次元人偶「${saved.fileName}」(${formatModelBytes(saved.sizeBytes)}) 存入 IndexedDB，已自动破除 T-Pose 并开启表情/发丝物理驱动！`
          : `已将 3D 模型「${saved.fileName}」(${formatModelBytes(saved.sizeBytes)}) 存入 IndexedDB 并切换至「自定义 .vrm/.glb」预览，下方可查看骨骼体检报告。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '上传 3D 模型失败。',
      });
    } finally {
      setGlbBusy(false);
    }
  };

  const handleClearGlb = async () => {
    if (!editor) return;
    setGlbBusy(true);
    try {
      await deleteCharacterGlbModel(editor.id);
      setPreviewGlbBlob(null);
      setGlbDiagnostic(null);
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              hasGlbModel: false,
              glbModelName: '',
              glbSizeBytes: 0,
              glbClipMap: {},
            }
          : null
      );
      setFeedback({ type: 'ok', text: '已清除该角色的本地 .vrm / .glb 3D 模型。' });
    } finally {
      setGlbBusy(false);
    }
  };

  const handleCommitEditor = () => {
    if (!editor) return;
    const name = editor.name.trim().slice(0, 24);
    const title = editor.title.trim().slice(0, 28) || '伴学搭档';
    const avatarUrl = editor.avatarUrl.trim();
    const systemPrompt = editor.systemPrompt.trim().slice(0, 1500);
    const cleanedGreetings: string[] = [];
    for (const g of editor.greetings) {
      const trimmed = g.trim().slice(0, 360);
      if (trimmed && !cleanedGreetings.includes(trimmed)) {
        cleanedGreetings.push(trimmed);
      }
      if (cleanedGreetings.length >= 10) break;
    }
    if (cleanedGreetings.length === 0) {
      cleanedGreetings.push(`你好，我是${name}！一起开始吧。`);
    }
    const greeting = cleanedGreetings[0];

    if (!name) {
      setFeedback({ type: 'err', text: '请填写角色名称。' });
      return;
    }
    if (!systemPrompt) {
      setFeedback({ type: 'err', text: '请填写角色的 System Prompt 人设提示词。' });
      return;
    }
    if (!isSafeAvatarUrl(avatarUrl)) {
      setFeedback({
        type: 'err',
        text: '头像地址仅支持上传本地图片、相对路径或 https:// 图片链接。',
      });
      return;
    }

    const cleanedClipMap: GlbClipMap = {};
    if (editor.glbClipMap.idle?.trim()) {
      cleanedClipMap.idle = editor.glbClipMap.idle.trim();
    }
    if (editor.glbClipMap.correct?.trim()) {
      cleanedClipMap.correct = editor.glbClipMap.correct.trim();
    }
    if (editor.glbClipMap.wrong?.trim()) {
      cleanedClipMap.wrong = editor.glbClipMap.wrong.trim();
    }

    const now = Date.now();
    const existing = characters.find((c) => c.id === editor.id);
    void deleteCharacterLive2dZip(editor.id);
    const card: CharacterCard = {
      id: editor.id,
      name,
      title,
      avatarUrl,
      paperDollUrl: editor.paperDollUrl || undefined,
      appearancePromptNormal:
        editor.appearancePromptNormal.trim().slice(0, 1000) || undefined,
      appearancePromptChibi:
        editor.appearancePromptChibi.trim().slice(0, 1000) || undefined,
      spritePrompt: editor.spritePrompt.trim().slice(0, 1200) || undefined,
      spriteStyleLockNormal:
        editor.spriteStyleLockNormal.trim().slice(0, 800) || undefined,
      spriteStyleLockChibi:
        editor.spriteStyleLockChibi.trim().slice(0, 800) || undefined,
      hasCustomNormalSprite: editor.hasCustomNormalSprite,
      hasCustomChibiSprite: editor.hasCustomChibiSprite,
      hasGlbModel: editor.hasGlbModel,
      glbModelName: editor.hasGlbModel ? editor.glbModelName : undefined,
      glbClipMap:
        editor.hasGlbModel && Object.keys(cleanedClipMap).length > 0
          ? cleanedClipMap
          : undefined,
      live2dModelId: editor.live2dModelId || undefined,
      systemPrompt,
      intimacyStagePrompts: sanitizeIntimacyStagePrompts(
        editor.intimacyStagePrompts,
        editor.isBuiltin ? editor.id : undefined
      ),
      greeting,
      greetings: cleanedGreetings,
      wrongReactionStyle: editor.wrongReactionStyle,
      isBuiltin: editor.isBuiltin,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    if (editor.mode === 'create') {
      onCreateCharacter(card);
      setFeedback({ type: 'ok', text: `已新建并切换至角色「${card.name}」。` });
    } else {
      onSaveCharacter(card);
      const editBondLevel = getIntimacyLevelInfo(bondsByCharId[card.id]?.exp ?? 0).level;
      if (editBondLevel >= 5) {
        onUpdateToneTweak(card.id, editor.toneTweak.trim().slice(0, 300));
      }
      setFeedback({ type: 'ok', text: `已保存「${card.name}」的角色设定。` });
    }
    setEditor(null);
  };

  const handleQuickSaveAvatarUrl = (nextUrl?: string) => {
    if (!editor || editor.mode !== 'edit') return;
    const targetAvatar = (nextUrl ?? editor.avatarUrl).trim();
    if (!isSafeAvatarUrl(targetAvatar)) {
      setFeedback({
        type: 'err',
        text: '头像地址仅支持上传本地图片、相对路径或 https:// 图片链接。',
      });
      return;
    }
    const existing = characters.find((c) => c.id === editor.id);
    if (!existing) return;
    onSaveCharacter({
      ...existing,
      avatarUrl: targetAvatar,
      updatedAt: Date.now(),
    });
    setFeedback({
      type: 'ok',
      text: `已将「${existing.name}」的头像立即保存并同步到全站。`,
    });
  };

  const handleRestoreBuiltin = () => {
    if (!editor || !editor.isBuiltin) return;
    const def = getBuiltinDefaultById(editor.id);
    if (!def) return;
    void deleteCharacterGlbModel(editor.id);
    void deleteCharacterLive2dZip(editor.id);
    void deleteAllCharacterPaperSprites(editor.id);
    setPreviewGlbBlob(null);
    setPreviewZipBlob(null);
    setPreviewLive2dFallback(false);
    setLive2dDiagnostic(null);
    setSpriteMetaNormal(null);
    setSpriteMetaChibi(null);
    setSpriteTolerance(DEFAULT_MATTING_TOLERANCE);
    setSpritePhase('idle');
    setSpriteError(null);
    setGlbDiagnostic(null);
    setPropEditMode(false);
    setSelectedEditPropId(null);
    setMoodAnchorEditMode(false);
    anchorDragRef.current = null;
    onResetBuiltinCharacter(editor.id);
    const defaultDna = getDefaultAppearancePromptsForCard(def);
    setDnaFeedback(null);
    setDnaUndoSnapshot(null);
    setEditor({
      mode: 'edit',
      id: def.id,
      isBuiltin: true,
      name: def.name,
      title: def.title,
      avatarUrl: def.avatarUrl,
      paperDollUrl: '',
      appearancePromptNormal: defaultDna.normal,
      appearancePromptChibi: defaultDna.chibi,
      spritePrompt: getDefaultSubjectPromptForCharacter(def),
      spriteStyleLockNormal: getDefaultStyleLock('normal'),
      spriteStyleLockChibi: getDefaultStyleLock('chibi'),
      hasCustomNormalSprite: false,
      hasCustomChibiSprite: false,
      hasGlbModel: false,
      glbModelName: '',
      glbSizeBytes: 0,
      glbClipMap: {},
      live2dModelId: def.live2dModelId ?? '',
      systemPrompt: def.systemPrompt,
      intimacyStagePrompts: sanitizeIntimacyStagePrompts(
        def.intimacyStagePrompts,
        def.id
      ),
      greetings: resolveCharacterGreetings(def),
      toneTweak: bondsByCharId[def.id]?.toneTweak ?? '',
      wrongReactionStyle: def.wrongReactionStyle ?? 'auto',
    });
    setFeedback({ type: 'ok', text: `已将「${def.name}」恢复为默认人设、内置 AI 立绘与模型配置。` });
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const bundle = await parseSillyTavernCardFile(file, compressAvatarFile);
      onCreateCharacter(bundle.card);

      let addedLoreCount = 0;
      if (bundle.importedLorebookEntries.length > 0) {
        const currentTavern = loadTavernStore();
        const existingSignatures = new Set(
          currentTavern.lorebook.map((item) => `${item.title}::${item.content}`)
        );
        const freshEntries = bundle.importedLorebookEntries.filter(
          (item) => !existingSignatures.has(`${item.title}::${item.content}`)
        );
        addedLoreCount = freshEntries.length;
        if (freshEntries.length > 0) {
          saveTavernStore({
            ...currentTavern,
            lorebook: [...freshEntries, ...currentTavern.lorebook].slice(0, 60),
          });
        }
      }

      const greetingCount = bundle.card.greetings?.length ?? 1;
      const sourceLabel =
        bundle.sourceFormat === 'sillytavern-png'
          ? 'PNG 角色卡'
          : bundle.sourceFormat === 'sillytavern-json'
          ? '标准 JSON 角色卡'
          : '角色卡 JSON';
      const detailParts: string[] = [];
      if (greetingCount > 1) detailParts.push(`${greetingCount} 条开场白`);
      if (addedLoreCount > 0) detailParts.push(`写入 ${addedLoreCount} 条世界书`);
      setFeedback({
        type: 'ok',
        text: `已导入${sourceLabel}「${bundle.card.name}」并自动切换${
          detailParts.length > 0 ? `（含 ${detailParts.join('、')}）` : ''
        }。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '导入角色卡文件失败。',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="伴学角色卡管理"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${
          editor && activeEditorTab === 'motion' ? 'max-w-6xl' : 'max-w-2xl'
        } max-h-[92dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink transition-[max-width] duration-200`}
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line flex items-center justify-between gap-3 bg-surface shrink-0 touch-none">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-ink truncate">
              {editor
                ? editor.mode === 'create'
                  ? '新建自定义角色卡'
                  : `编辑角色 · ${editor.name || '未命名'}`
                : '伴学角色卡管理'}
            </h2>
            <p className="text-xs text-ink-3 truncate">
              {editor
                ? activeEditorTab === 'basic'
                  ? '编辑角色基础人设、头像与开场白，清爽直达'
                  : '悬浮学伴外观配置 · 实时预览 · 动作提示词与 JS 编舞工坊'
                : '所有内置与自定义角色均开放编辑，亲密度按角色独立累积'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭角色管理弹窗"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        {/* Compact Dual-Capsule Tab Bar when editing */}
        {editor && (
          <div className="px-4 sm:px-6 py-2 border-b border-line-soft bg-elevated/70 flex items-center justify-between gap-3 shrink-0">
            <div
              role="tablist"
              aria-label="角色编辑分区"
              className="inline-flex items-center p-1 rounded-full bg-subtle border border-line/70 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeEditorTab === 'basic'}
                onClick={() => setActiveEditorTab('basic')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  activeEditorTab === 'basic'
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                基础信息
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeEditorTab === 'motion'}
                onClick={() => setActiveEditorTab('motion')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  activeEditorTab === 'motion'
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Code2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                动作实验室
              </button>
            </div>

            <span className="hidden sm:inline-block text-[11px] text-ink-3 truncate">
              {activeEditorTab === 'basic'
                ? '外观、Live2D 模型与 JS 动作编排已收纳至「动作实验室」'
                : '修改代码后可 0 秒热试播，自动同步至悬浮学伴与答题反馈'}
            </span>
          </div>
        )}

        {/* Feedback banner */}
        {feedback && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 shrink-0 ${
              feedback.type === 'ok'
                ? 'bg-ok-bg border-ok-border text-ok-text'
                : 'bg-err-bg border-err-border text-err-text'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="关闭提示"
              className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Body */}
        {editor ? (
          activeEditorTab === 'basic' ? (
            /* ================= TAB 1: 基础信息 (Ultra-Slim) ================= */
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4 text-xs">
              {/* Avatar + Name/Title Row */}
              <div className="flex flex-col sm:flex-row items-start gap-4">
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden border border-line bg-brand-soft flex items-center justify-center">
                    {editor.avatarUrl ? (
                      <img
                        src={editor.avatarUrl}
                        alt={editor.name || '角色头像预览'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <Sparkles className="w-7 h-7 text-brand-text" aria-hidden="true" />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => uploadAvatarRef.current?.click()}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <ImageIcon className="w-3 h-3" aria-hidden="true" />
                      {avatarBusy ? '压缩中…' : '上传头像'}
                    </button>
                    {(editor.isBuiltin
                      ? editor.avatarUrl !==
                        (getBuiltinDefaultById(editor.id)?.avatarUrl ?? '')
                      : Boolean(editor.avatarUrl)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const defaultUrl = editor.isBuiltin
                            ? getBuiltinDefaultById(editor.id)?.avatarUrl ?? ''
                            : '';
                          setEditor((prev) =>
                            prev ? { ...prev, avatarUrl: defaultUrl } : null
                          );
                        }}
                        title="恢复默认头像"
                        className="inline-flex items-center justify-center h-7 px-2 text-[11px] font-medium text-ink-2 hover:text-ink bg-elevated border border-line rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    ref={uploadAvatarRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarUpload(e)}
                    className="hidden"
                  />
                </div>

                <div className="flex-1 w-full space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="char-edit-name"
                        className="block font-medium text-ink-2"
                      >
                        角色名称
                      </label>
                      <input
                        id="char-edit-name"
                        type="text"
                        maxLength={24}
                        value={editor.name}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev ? { ...prev, name: e.target.value } : null
                          )
                        }
                        placeholder="例如：奶蛙 / 莉露 / 高冷学神"
                        className="w-full h-9 px-3 text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="char-edit-title"
                        className="block font-medium text-ink-2"
                      >
                        副标题头衔
                      </label>
                      <input
                        id="char-edit-title"
                        type="text"
                        maxLength={28}
                        value={editor.title}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev ? { ...prev, title: e.target.value } : null
                          )
                        }
                        placeholder="例如：贱萌乐子人学伴"
                        className="w-full h-9 px-3 text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="char-edit-avatar-url"
                      className="block font-medium text-ink-2"
                    >
                      基础头像链接（用于角色列表、抽屉顶栏与战报卡片）
                    </label>
                    <input
                      id="char-edit-avatar-url"
                      type="text"
                      value={
                        editor.avatarUrl.startsWith('data:image/')
                          ? '（已上传本地压缩头像，可粘贴新链接覆盖）'
                          : editor.avatarUrl
                      }
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev ? { ...prev, avatarUrl: e.target.value } : null
                        )
                      }
                      placeholder="https://example.com/avatar.png（留空显示默认图标）"
                      className="w-full h-9 px-3 text-xs font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>
              </div>

              {/* System Prompt */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="char-edit-prompt"
                    className="font-medium text-ink-2"
                  >
                    System Prompt 人设提示词（决定说话风格与性格底色）
                  </label>
                  <span className="text-[11px] text-ink-3 tabular-nums">
                    {editor.systemPrompt.length}/1500
                  </span>
                </div>
                <textarea
                  id="char-edit-prompt"
                  rows={5}
                  maxLength={1500}
                  value={editor.systemPrompt}
                  onChange={(e) =>
                    setEditor((prev) =>
                      prev ? { ...prev, systemPrompt: e.target.value } : null
                    )
                  }
                  placeholder="描述角色的身份、语气特点、口头禅与医学辅导风格..."
                  className="w-full p-3 text-xs sm:text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand leading-relaxed resize-y"
                />
                <PromptAiAssistantBar
                  aiConfig={aiConfig}
                  onOpenAiSettings={onOpenAiSettings}
                  scene="persona_system"
                  currentValue={editor.systemPrompt}
                  onApplyValue={(val) =>
                    setEditor((prev) =>
                      prev ? { ...prev, systemPrompt: val.slice(0, 1500) } : null
                    )
                  }
                  characterContext={{
                    name: editor.name,
                    title: editor.title,
                  }}
                  defaultCollapsed={true}
                  collapseLabel="✨ AI 帮我写 / 润色人设提示词"
                  placeholder="用中文告诉 AI 怎么改角色人设，如：说话更毒舌傲娇一点、加个医学生学姐反差萌…"
                />
              </div>

              {/* Character Appearance DNA (Shared Single Source of Truth for Sprites & Avatars) */}
              {(() => {
                const defaultDna = getDefaultAppearancePromptsForCard({
                  id: editor.id,
                  name: editor.name || '医学伴学搭档',
                  title: editor.title || '专属医学学伴',
                  systemPrompt: editor.systemPrompt,
                });
                const isChibiDnaTab = activeAppearanceTab === 'chibi';
                const currentDnaValue = isChibiDnaTab
                  ? editor.appearancePromptChibi
                  : editor.appearancePromptNormal;

                return (
                  <div
                    ref={dnaSectionRef}
                    className="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                          <Dna
                            className="w-3.5 h-3.5 text-brand-text shrink-0"
                            aria-hidden="true"
                          />
                          <span>角色外貌与身材基因（立绘与头像共用 · 单一数据源）</span>
                        </div>
                        <p className="text-[11px] text-ink-3 mt-0.5 leading-relaxed">
                          纯描述发色、瞳色、头饰、服饰款式与体态（不含姿势与背景）；立绘与头像生成时自动读取注入，彻底告别撞脸或穿搭串台
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {dnaUndoSnapshot && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditor((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      appearancePromptNormal: dnaUndoSnapshot.normal,
                                      appearancePromptChibi: dnaUndoSnapshot.chibi,
                                    }
                                  : null
                              );
                              setDnaUndoSnapshot(null);
                              setDnaFeedback({
                                type: 'ok',
                                text: '已撤销上次 AI 修改的外貌基因。',
                              });
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            撤销 AI 改动
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setDnaUndoSnapshot({
                              normal: editor.appearancePromptNormal,
                              chibi: editor.appearancePromptChibi,
                            });
                            setEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    ...(isChibiDnaTab
                                      ? { appearancePromptChibi: defaultDna.chibi }
                                      : { appearancePromptNormal: defaultDna.normal }),
                                  }
                                : null
                            );
                            setDnaFeedback({
                              type: 'ok',
                              text: `已恢复「${isChibiDnaTab ? 'Q版' : '正常版'}」默认外貌基因词。`,
                            });
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-ink-2 hover:text-brand-text bg-surface border border-line rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          恢复默认
                        </button>
                      </div>
                    </div>

                    {/* Normal vs Chibi DNA Switcher + One-Click AI Generation Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        role="tablist"
                        aria-label="角色外貌基因版本切换"
                        className="inline-flex items-center p-0.5 rounded-lg bg-subtle border border-line/70 gap-0.5"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeAppearanceTab === 'normal'}
                          onClick={() => setActiveAppearanceTab('normal')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            activeAppearanceTab === 'normal'
                              ? 'bg-surface text-brand-text shadow-xs font-semibold'
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          正常版外貌（立绘+头像共用）
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeAppearanceTab === 'chibi'}
                          onClick={() => setActiveAppearanceTab('chibi')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            activeAppearanceTab === 'chibi'
                              ? 'bg-surface text-brand-text shadow-xs font-semibold'
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          Q版二头身外貌（Q版立绘专用）
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {dnaBusyMode ? (
                          <button
                            type="button"
                            onClick={handleCancelDnaAi}
                            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-err-text bg-err-bg border border-err-border rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Square className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                            停止{dnaBusyMode === 'dual' ? '生成' : '转写'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleGenerateDualAppearanceDna()}
                              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <Sparkles className="w-3 h-3" aria-hidden="true" />
                              AI 按人设一键生成双版外貌词
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleConvertNormalToChibiDna()}
                              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <Wand2 className="w-3 h-3" aria-hidden="true" />
                              正常版同步转写 Q 版
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {dnaBusyMode && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-brand-soft/60 border border-brand-border text-[11px] text-brand-text">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                        <span>
                          {dnaBusyMode === 'dual'
                            ? 'AI 正在根据人设同步提炼「正常版 + Q版」双份纯英文外貌基因…'
                            : 'AI 正在将正常版外貌与穿搭等比例浓缩为 Q 版二头身外貌基因…'}
                        </span>
                      </div>
                    )}

                    {dnaFeedback && (
                      <div
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                          dnaFeedback.type === 'ok'
                            ? 'bg-ok-bg border-ok-border text-ok-text'
                            : 'bg-err-bg border-err-border text-err-text'
                        }`}
                      >
                        <span>{dnaFeedback.text}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {dnaFeedback.missingConfig && (
                            <button
                              type="button"
                              onClick={onOpenAiSettings}
                              className="underline font-semibold cursor-pointer"
                            >
                              前往配置 AI 渠道
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDnaFeedback(null)}
                            aria-label="关闭外貌基因提示"
                            className="opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="char-edit-appearance-dna"
                          className="font-medium text-ink-2 text-[11px]"
                        >
                          {isChibiDnaTab
                            ? 'Q版二头身外貌基因（chibi proportions · 仅在 Q 版立绘生图时注入）'
                            : '正常版外貌与身材基因（立绘正常全身 + 所有 1:1 头像默认读取此条）'}
                        </label>
                        <span className="text-[10.5px] text-ink-3 tabular-nums">
                          {currentDnaValue.length}/1000
                        </span>
                      </div>
                      <textarea
                        id="char-edit-appearance-dna"
                        rows={3}
                        maxLength={1000}
                        value={currentDnaValue}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setEditor((prev) =>
                            prev
                              ? isChibiDnaTab
                                ? { ...prev, appearancePromptChibi: nextVal }
                                : { ...prev, appearancePromptNormal: nextVal }
                              : null
                          );
                        }}
                        placeholder={
                          isChibiDnaTab
                            ? '例：chibi 2-head-tall cute anime girl, oversized ruby eyes, silver bob hair with black bow headband, simplified tiny gothic academy dress...'
                            : '例：slender petite anime girl, silver-white short bob haircut, crimson eyes, black ribbon headband, crisp white lab coat over dark collar...'
                        }
                        className="w-full p-2.5 text-xs font-mono text-ink placeholder:text-ink-3 bg-surface border border-line rounded-xl focus:outline-none focus:border-brand leading-relaxed resize-y"
                      />
                    </div>

                    <PromptAiAssistantBar
                      aiConfig={aiConfig}
                      onOpenAiSettings={onOpenAiSettings}
                      scene={isChibiDnaTab ? 'appearance_chibi' : 'appearance_normal'}
                      currentValue={currentDnaValue}
                      onApplyValue={(val) =>
                        setEditor((prev) =>
                          prev
                            ? isChibiDnaTab
                              ? { ...prev, appearancePromptChibi: val.slice(0, 1000) }
                              : { ...prev, appearancePromptNormal: val.slice(0, 1000) }
                            : null
                        )
                      }
                      characterContext={{
                        name: editor.name,
                        title: editor.title,
                        systemPrompt: editor.systemPrompt,
                        appearanceNormal: editor.appearancePromptNormal,
                        appearanceChibi: editor.appearancePromptChibi,
                      }}
                      defaultCollapsed={true}
                      collapseLabel={
                        isChibiDnaTab
                          ? '✨ AI 微调 Q 版外貌词（支持中文指令）'
                          : '✨ AI 微调正常版外貌与穿搭（支持中文指令）'
                      }
                      placeholder={
                        isChibiDnaTab
                          ? '例：把头饰改成猫耳发箍、脸颊画得更圆润呆萌一些…'
                          : '例：保留银发红瞳不变，换成长款白大褂配蓝色听诊器挂脖、高马尾…'
                      }
                    />
                  </div>
                );
              })()}

              {/* Character Avatar Prompt Generator & Sprite-Crop & Categorized Gallery (Exclusively in Basic Info Tab) */}
              {previewCard && (
                <AvatarGalleryStudioSection
                  character={previewCard}
                  avatarUrl={editor.avatarUrl}
                  spritePrompt={editor.spritePrompt}
                  activeSpriteVariant={activeSpriteVariant}
                  activeStyleLock={
                    activeSpriteVariant === 'chibi'
                      ? editor.spriteStyleLockChibi
                      : editor.spriteStyleLockNormal
                  }
                  theme={theme}
                  aiConfig={aiConfig}
                  onOpenAiSettings={onOpenAiSettings}
                  onJumpToAppearanceDna={() => handleJumpToAppearanceDna('normal')}
                  canQuickSaveAvatar={editor.mode === 'edit'}
                  isAvatarDirty={Boolean(
                    editor.mode === 'edit' &&
                      characters.find((c) => c.id === editor.id)?.avatarUrl !==
                        editor.avatarUrl
                  )}
                  onApplyAvatarUrl={(nextUrl) =>
                    setEditor((prev) =>
                      prev ? { ...prev, avatarUrl: nextUrl } : null
                    )
                  }
                  onQuickSaveAvatarUrl={handleQuickSaveAvatarUrl}
                />
              )}

              {/* Multi-Greetings (Alternate Greetings) */}
              <div className="space-y-2 p-3 rounded-xl bg-elevated border border-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="block font-medium text-ink-2">
                      多开场白（Alternate Greetings · 聊天欢迎卡支持左右切换）
                    </span>
                    <span className="text-[11px] text-ink-3">
                      支持编写多套开场白（可用 *动作* 描写）；第 1 条为主开场白
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={editor.greetings.length >= 10}
                    onClick={() =>
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              greetings: [
                                ...prev.greetings,
                                '',
                              ],
                            }
                          : null
                      )
                    }
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border rounded-lg hover:opacity-90 cursor-pointer disabled:opacity-45"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    新增开场白 ({editor.greetings.length}/10)
                  </button>
                </div>

                <div className="space-y-2">
                  {editor.greetings.map((greetText, gIdx) => (
                    <div
                      key={`greet-edit-${gIdx}`}
                      className="p-2.5 rounded-lg bg-surface border border-line-soft space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-ink-2">
                          {gIdx === 0 ? '开场白 #1（主开场白）' : `备选开场白 #${gIdx + 1}`}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-ink-3 tabular-nums">
                            {greetText.length}/360
                          </span>
                          {editor.greetings.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditor((prev) => {
                                  if (!prev) return null;
                                  const next = prev.greetings.filter((_, i) => i !== gIdx);
                                  return {
                                    ...prev,
                                    greetings: next.length > 0 ? next : [''],
                                  };
                                })
                              }
                              aria-label={`删除第 ${gIdx + 1} 条开场白`}
                              className="inline-flex items-center gap-0.5 text-ink-3 hover:text-err-text cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              删除
                            </button>
                          )}
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={360}
                        value={greetText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditor((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  greetings: prev.greetings.map((item, i) =>
                                    i === gIdx ? val : item
                                  ),
                                }
                              : null
                          );
                        }}
                        placeholder="输入开场白（可用 *托着腮瞥了你一眼* 等动作描写）..."
                        className="w-full p-2.5 text-xs sm:text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand leading-relaxed resize-y"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Lv.5 Unlocked Custom Tone/Catchphrase Tuning Box */}
              {(() => {
                const editExp = bondsByCharId[editor.id]?.exp ?? 0;
                const editLevelInfo = getIntimacyLevelInfo(editExp);
                const unlockedLv5 = editor.mode === 'edit' && editLevelInfo.level >= 5;
                if (!unlockedLv5) return null;
                return (
                  <div className="p-3.5 rounded-xl border space-y-2 bg-star-bg/40 border-star-border">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="char-edit-tone-tweak"
                        className="inline-flex items-center gap-1.5 font-semibold text-ink"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-star-text" aria-hidden="true" />
                        Lv.5 自由调教语气微调框
                      </label>
                      <span className="text-[11px] text-ink-3 tabular-nums">
                        {editor.toneTweak.length}/300 · 已解锁
                      </span>
                    </div>
                    <textarea
                      id="char-edit-tone-tweak"
                      rows={2}
                      maxLength={300}
                      value={editor.toneTweak}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev ? { ...prev, toneTweak: e.target.value } : null
                        )
                      }
                      placeholder="输入额外口癖、称呼习惯或语气微调指令（例如：每段结尾加一句轻声打气 / 稍微更毒舌一点），将自动叠加到人设中…"
                      className="w-full p-2.5 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand leading-relaxed resize-none"
                    />
                  </div>
                );
              })()}

              {/* Character Card Import / Export Row (.json / SillyTavern .png) */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-elevated border border-line">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">角色卡导入 / 导出（支持通用 .json / .png 角色卡）</p>
                  <p className="text-[11px] text-ink-3">
                    导出当前角色 JSON，或导入原生卡、通用 V1/V2 JSON 及嵌入 chara 元数据的 .png 角色卡
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {previewCard && (
                    <button
                      type="button"
                      onClick={() => {
                        exportCharacterCardToJson(previewCard);
                        setFeedback({
                          type: 'ok',
                          text: `已导出角色卡「${previewCard.name}」JSON 文件。`,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      导出当前 JSON
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => importJsonRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    导入角色卡 (.json/.png)
                  </button>
                  <input
                    ref={importJsonRef}
                    type="file"
                    accept=".json,.png,application/json,image/png"
                    onChange={(e) => void handleImportJson(e)}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Collapsed-by-default Lv.1–Lv.5 Intimacy Stage Prompts Accordion */}
              {(() => {
                const editExp = bondsByCharId[editor.id]?.exp ?? 0;
                const currentLevelStr = String(
                  getIntimacyLevelInfo(editExp).level
                ) as IntimacyStageKey;
                const stageDefaults = getDefaultStagePromptsForCard(
                  editor.isBuiltin ? editor.id : undefined
                );
                const activeTier =
                  INTIMACY_TIERS.find(
                    (t) => String(t.level) === activeStageTab
                  ) ?? INTIMACY_TIERS[0];
                const currentStageVal =
                  editor.intimacyStagePrompts[activeStageTab] ?? '';

                return (
                  <div className="rounded-xl bg-elevated border border-line overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowIntimacyStages((v) => !v)}
                      aria-expanded={showIntimacyStages}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-subtle/60 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                          <Heart
                            className="w-3.5 h-3.5 text-brand-text fill-current shrink-0"
                            aria-hidden="true"
                          />
                          <span>Lv.1–Lv.5 亲密度分阶段人设</span>
                          <span className="text-[10.5px] font-normal text-ink-3">
                            （默认折叠 · 点击展开微调各阶段称呼与语气）
                          </span>
                        </div>
                      </div>
                      {showIntimacyStages ? (
                        <ChevronUp className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {showIntimacyStages && (
                      <div className="px-3.5 pb-3.5 pt-2 border-t border-line-soft space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-ink-3">
                            AI 对话会自动注入当前亲密度阶段对应的称呼、语气与互动倾向
                          </p>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditor((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        intimacyStagePrompts: {
                                          ...prev.intimacyStagePrompts,
                                          [activeStageTab]:
                                            stageDefaults[activeStageTab],
                                        },
                                      }
                                    : null
                                )
                              }
                              className="px-2 py-1 text-[11px] font-medium text-ink-2 hover:text-brand-text bg-surface border border-line rounded-md transition-colors cursor-pointer"
                            >
                              恢复本阶段默认
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditor((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        intimacyStagePrompts: { ...stageDefaults },
                                      }
                                    : null
                                )
                              }
                              className="px-2 py-1 text-[11px] font-medium text-ink-2 hover:text-brand-text bg-surface border border-line rounded-md transition-colors cursor-pointer"
                            >
                              重置全部
                            </button>
                          </div>
                        </div>

                        <div
                          role="tablist"
                          aria-label="亲密度阶段选择"
                          className="grid grid-cols-5 gap-1 p-1 bg-subtle rounded-lg"
                        >
                          {INTIMACY_STAGE_KEYS.map((key) => {
                            const tier = INTIMACY_TIERS.find(
                              (t) => String(t.level) === key
                            );
                            const isSelected = activeStageTab === key;
                            const isCurrentLevel =
                              editor.mode === 'edit' && currentLevelStr === key;
                            return (
                              <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={isSelected}
                                onClick={() => setActiveStageTab(key)}
                                className={`relative px-1.5 py-1.5 rounded-md text-[11px] font-medium transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                                  isSelected
                                    ? 'bg-surface text-brand-text shadow-xs font-semibold'
                                    : 'text-ink-2 hover:text-ink'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  Lv.{key}
                                  {isCurrentLevel && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-brand shrink-0"
                                      title="当前生效阶段"
                                    />
                                  )}
                                </span>
                                <span className="text-[10px] opacity-80 truncate max-w-full">
                                  {tier?.title ?? ''}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium text-ink-2">
                              Lv.{activeTier.level} · {activeTier.title}
                              {editor.mode === 'edit' &&
                                currentLevelStr === activeStageTab && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-brand-soft text-brand-text font-semibold text-[10px]">
                                    当前生效
                                  </span>
                                )}
                            </span>
                            <span className="text-ink-3 tabular-nums">
                              {currentStageVal.length}/320
                            </span>
                          </div>
                          <textarea
                            rows={3}
                            maxLength={320}
                            value={currentStageVal}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setEditor((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      intimacyStagePrompts: {
                                        ...prev.intimacyStagePrompts,
                                        [activeStageTab]: nextVal,
                                      },
                                    }
                                  : null
                              );
                            }}
                            placeholder={`填写 Lv.${activeTier.level}（${activeTier.title}）阶段的称呼、语气、鼓励方式与互动分寸…`}
                            className="w-full p-2.5 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand leading-relaxed resize-y"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Compact Bottom Display Mode Switcher + Motion Lab Shortcut */}
              {previewCard && (() => {
                const isEditingFrog = isMilkFrogCharacter(previewCard);
                const effectivePreviewMode: MascotViewMode =
                  mascotViewMode === 'procedural3d' && !isEditingFrog
                    ? 'paper2d'
                    : mascotViewMode;
                return (
                  <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                        <Layers
                          className="w-3.5 h-3.5 text-brand-text"
                          aria-hidden="true"
                        />
                        悬浮学伴显示形态切换
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveEditorTab('motion')}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline cursor-pointer whitespace-nowrap"
                      >
                        进入动作实验室配置外观与编排动作
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="悬浮学伴显示形态"
                      className={`grid gap-1 p-1 bg-subtle rounded-lg ${
                        isEditingFrog ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                      }`}
                    >
                      {(
                        [
                          { id: 'paper2d', label: '2D 纸片人' },
                          ...(isEditingFrog
                            ? ([{ id: 'procedural3d', label: '奶蛙 3D' }] as const)
                            : []),
                          { id: 'live2d', label: 'Live2D 看板娘' },
                          { id: 'glb', label: '自定义 .vrm/.glb' },
                        ] as ReadonlyArray<{ id: MascotViewMode; label: string }>
                      ).map((opt) => {
                        const active = effectivePreviewMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => onChangeMascotViewMode(opt.id)}
                            className={`py-1.5 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
                  </div>
                );
              })()}
            </div>
          ) : (
            /* ================= TAB 2: 动作实验室 (Desktop Sticky Preview Left + Right Config & Motion Workshop) ================= */
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 text-xs">
            {previewCard && (() => {
              const isEditingFrog = isMilkFrogCharacter(previewCard);
              const effectivePreviewMode: MascotViewMode =
                mascotViewMode === 'procedural3d' && !isEditingFrog
                  ? 'paper2d'
                  : mascotViewMode;
              const hasLive2dModelBound = Boolean(resolvedEditorLive2dModel);
              const previewUsesLive2d =
                effectivePreviewMode === 'live2d' &&
                hasLive2dModelBound &&
                !previewLive2dFallback;
              const previewUses3D =
                (effectivePreviewMode === 'glb' && Boolean(previewGlbBlob)) ||
                (effectivePreviewMode === 'procedural3d' && isEditingFrog);
              const canCalibrateMoodOnStage =
                effectivePreviewMode === 'paper2d' ||
                previewUsesLive2d ||
                previewUses3D;
              const activeScrubProgress = timelineActive ? timelineProgress : null;
              const activeScrubPaused = timelineActive && !timelinePlaying;

              return (
              <div className="grid grid-cols-1 lg:grid-cols-[316px_minmax(0,1fr)] lg:items-start gap-4 lg:gap-5">
                {/* LEFT COLUMN: STICKY PREVIEW CARD + TIMELINE & SLOW-MO CONTROL BAR */}
                <aside className="lg:sticky lg:top-0 space-y-3">
                  <div className="p-3 sm:p-3.5 rounded-2xl bg-surface border border-line shadow-xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 font-bold text-ink text-xs sm:text-[13px]">
                        <Activity
                          className="w-3.5 h-3.5 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                        实时预览 & 逐帧试播
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canCalibrateMoodOnStage && (
                          <button
                            type="button"
                            aria-pressed={moodAnchorEditMode}
                            onClick={() => {
                              setMoodAnchorEditMode((prev) => {
                                const next = !prev;
                                if (next) {
                                  setPropEditMode(false);
                                  setSelectedEditPropId(null);
                                } else {
                                  anchorDragRef.current = null;
                                }
                                return next;
                              });
                            }}
                            className={`inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[10.5px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                              moodAnchorEditMode
                                ? 'bg-brand text-white border-brand shadow-xs'
                                : 'bg-elevated border-line text-ink-2 hover:text-brand-text hover:border-brand/60'
                            }`}
                          >
                            🎯 调特效位置
                          </button>
                        )}
                        <span className="text-[10.5px] text-ink-3 whitespace-nowrap">
                          {moodAnchorEditMode
                            ? '特效校准中'
                            : manualPose.active
                              ? '摆拍定格中'
                              : activeScrubPaused
                                ? '时间轴定格'
                                : timelinePlaying
                                  ? `${playbackRate}x 试播中`
                                  : '待机跟随'}
                        </span>
                      </div>
                    </div>

                    {/* Preview Stage */}
                    <div
                      ref={previewStageRef}
                      onPointerDown={(
                        e: ReactPointerEvent<HTMLDivElement>
                      ) => {
                        if (!moodAnchorEditMode || !editor) return;
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {
                          // ignore capture errors
                        }
                        suppressStageClickRef.current = false;
                        anchorDragRef.current = {
                          pointerId: e.pointerId,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          startOffset: moodAnchorOffset,
                        };
                      }}
                      onPointerMove={(
                        e: ReactPointerEvent<HTMLDivElement>
                      ) => {
                        const drag = anchorDragRef.current;
                        if (
                          !drag ||
                          drag.pointerId !== e.pointerId ||
                          !moodAnchorEditMode ||
                          !editor
                        ) {
                          return;
                        }
                        const dx = e.clientX - drag.startClientX;
                        const dy = e.clientY - drag.startClientY;
                        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
                          suppressStageClickRef.current = true;
                        }
                        let dOffsetX = 0;
                        let dOffsetY = 0;
                        if (previewUsesLive2d || previewUses3D) {
                          const rect =
                            previewStageRef.current?.getBoundingClientRect();
                          const w = Math.max(1, rect?.width ?? 196);
                          const h = Math.max(1, rect?.height ?? 212);
                          dOffsetX = dx / w;
                          dOffsetY = dy / h;
                        } else {
                          const metrics = calibrationMetricsRef.current;
                          const delta = screenDeltaToNormalizedOffsetDelta(
                            dx,
                            dy,
                            metrics.cropConfig,
                            metrics.imageFitMetrics
                          );
                          dOffsetX = delta.dOffsetX;
                          dOffsetY = delta.dOffsetY;
                        }
                        const next = clampMoodFaceAnchorOffset({
                          ...drag.startOffset,
                          offsetX: drag.startOffset.offsetX + dOffsetX,
                          offsetY: drag.startOffset.offsetY + dOffsetY,
                        });
                        const saved = saveMoodFaceAnchorConfig(
                          editor.id,
                          calibrationVariant,
                          next
                        );
                        setMoodAnchorOffset(saved);
                      }}
                      onPointerUp={(e: ReactPointerEvent<HTMLDivElement>) => {
                        if (anchorDragRef.current?.pointerId === e.pointerId) {
                          anchorDragRef.current = null;
                          try {
                            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                              e.currentTarget.releasePointerCapture(
                                e.pointerId
                              );
                            }
                          } catch {
                            // ignore
                          }
                        }
                      }}
                      onPointerCancel={(
                        e: ReactPointerEvent<HTMLDivElement>
                      ) => {
                        if (anchorDragRef.current?.pointerId === e.pointerId) {
                          anchorDragRef.current = null;
                        }
                      }}
                      onClick={() => {
                        if (suppressStageClickRef.current) {
                          suppressStageClickRef.current = false;
                          return;
                        }
                        setSelectedMoodSymbol(null);
                        if (
                          effectivePreviewMode === 'paper2d' &&
                          !moodAnchorEditMode
                        ) {
                          setSelectedEditPropId(null);
                        }
                      }}
                      className={`relative w-[160px] h-[176px] lg:w-[196px] lg:h-[212px] mx-auto rounded-2xl border border-line-soft flex items-center justify-center overflow-hidden ${
                        moodAnchorEditMode
                          ? 'touch-none select-none cursor-grab active:cursor-grabbing ring-2 ring-brand/70'
                          : effectivePreviewMode === 'paper2d' && propEditMode
                            ? 'touch-none ring-1 ring-brand/60'
                            : ''
                      } ${
                        effectivePreviewMode === 'paper2d'
                          ? 'studio-checkerboard'
                          : 'bg-elevated/65'
                      }`}
                    >
                      {effectivePreviewMode === 'live2d' && !hasLive2dModelBound ? (
                        <div className="px-3 text-center space-y-2">
                          <div className="w-10 h-10 rounded-xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
                            <Sparkles
                              className="w-5 h-5 text-brand-text"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="text-[11px] font-semibold text-ink leading-snug">
                            暂未绑定 Live2D 模型
                          </p>
                          <p className="text-[10px] text-ink-3 leading-relaxed">
                            请在右侧点击「+ 添加 Live2D 模型」导入在线链接或本地 .zip 模型包
                          </p>
                        </div>
                      ) : previewUsesLive2d ? (
                        <Live2DPetCanvas
                          character={previewCard}
                          theme={theme}
                          reaction={testReaction}
                          reactionNonce={testReactionNonce}
                          reactionStyle={editor.wrongReactionStyle}
                          wrongStyle={resolveWrongReactionStyle(previewCard)}
                          overrideScriptCode={previewOverrideScript}
                          overrideScriptNonce={previewOverrideNonce}
                          scrubProgress={activeScrubProgress}
                          scrubPaused={activeScrubPaused}
                          manualPose={manualPose}
                          recenterNonce={recenterNonce}
                          live2dZipBlob={previewZipBlob}
                          widthPx={196}
                          heightPx={212}
                          trackGaze={true}
                          reloadNonce={live2dRetryNonce}
                          hideBuiltinLoader={true}
                          moodAnchorEditMode={moodAnchorEditMode}
                          moodSampleSymbolId={moodSampleSymbolId}
                          symbolInteractive={true}
                          selectedMoodSymbolType={selectedMoodSymbol?.type ?? null}
                          onSelectMoodSymbol={handleSelectMoodSymbol}
                          onDiagnostic={setLive2dDiagnostic}
                          onScriptRuntimeError={setScriptRuntimeError}
                          onLoadingChange={setPreviewLive2dLoading}
                          onLoaded={() => {
                            setPreviewLive2dLoading(false);
                            setPreviewLive2dFallback(false);
                            setPreviewLive2dError(null);
                          }}
                          onFallbackTo3D={(reason) => {
                            setPreviewLive2dLoading(false);
                            setPreviewLive2dFallback(true);
                            setPreviewLive2dError(reason);
                          }}
                        />
                      ) : previewUses3D ? (
                        <Mascot3DPetCanvas
                          character={previewCard}
                          theme={theme}
                          proportion="normal"
                          reaction={testReaction}
                          reactionNonce={testReactionNonce}
                          reactionStyle={editor.wrongReactionStyle}
                          wrongStyle={resolveWrongReactionStyle(previewCard)}
                          overrideScriptCode={previewOverrideScript}
                          overrideScriptNonce={previewOverrideNonce}
                          scrubProgress={activeScrubProgress}
                          scrubPaused={activeScrubPaused}
                          manualPose={manualPose}
                          recenterNonce={recenterNonce}
                          glbBlob={previewGlbBlob}
                          useGlb={
                            effectivePreviewMode === 'glb' &&
                            Boolean(previewGlbBlob)
                          }
                          glbClipMap={editor.glbClipMap}
                          widthPx={196}
                          heightPx={212}
                          trackGaze={true}
                          moodAnchorEditMode={moodAnchorEditMode}
                          moodSampleSymbolId={moodSampleSymbolId}
                          symbolInteractive={true}
                          selectedMoodSymbolType={selectedMoodSymbol?.type ?? null}
                          onSelectMoodSymbol={handleSelectMoodSymbol}
                          onDiagnostic={setGlbDiagnostic}
                          onScriptRuntimeError={setScriptRuntimeError}
                        />
                      ) : (
                        <AnimatedPaperDoll2D
                          character={previewCard}
                          theme={theme}
                          proportion={mascotProportion}
                          reaction={testReaction}
                          reactionNonce={testReactionNonce}
                          reactionStyle={editor.wrongReactionStyle}
                          wrongStyle={resolveWrongReactionStyle(previewCard)}
                          overrideScriptCode={previewOverrideScript}
                          overrideScriptNonce={previewOverrideNonce}
                          scrubProgress={activeScrubProgress}
                          scrubPaused={activeScrubPaused}
                          manualPose={manualPose}
                          recenterNonce={recenterNonce}
                          widthPx={196}
                          heightPx={212}
                          trackGaze={true}
                          propEditMode={propEditMode}
                          propInteractive={true}
                          selectedEditPropId={selectedEditPropId}
                          onSelectEditProp={handleSelectEditProp}
                          previewContextScenario={previewContextScenario}
                          moodAnchorEditMode={moodAnchorEditMode}
                          moodSampleSymbolId={moodSampleSymbolId}
                          onReportCalibrationMetrics={
                            handleReportCalibrationMetrics
                          }
                          symbolInteractive={true}
                          selectedMoodSymbolType={selectedMoodSymbol?.type ?? null}
                          onSelectMoodSymbol={handleSelectMoodSymbol}
                          intimacyLevel={
                            getIntimacyLevelInfo(
                              bondsByCharId[editor.id]?.exp ?? 0
                            ).level
                          }
                          onSpriteResolved={setResolvedSpriteInfo}
                          onScriptRuntimeError={setScriptRuntimeError}
                        />
                      )}

                      {/* Model Preview Loading Overlay */}
                      {effectivePreviewMode === 'live2d' &&
                        previewLive2dLoading &&
                        !previewLive2dFallback && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-surface/88 backdrop-blur-[2px] px-2 text-center"
                          >
                            <span
                              className="model-preview-spinner"
                              aria-hidden="true"
                            />
                            <span className="text-[10.5px] font-medium text-ink-2 leading-tight">
                              当前模型加载中…
                            </span>
                          </div>
                        )}

                      {/* 15s Timeout / Load Failure Overlay with Retry Button */}
                      {effectivePreviewMode === 'live2d' &&
                        previewLive2dFallback && (
                          <div
                            role="alert"
                            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-surface/90 backdrop-blur-[2px] px-2 text-center"
                          >
                            <AlertTriangle
                              className="w-4 h-4 text-star-text shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-[10.5px] font-medium text-ink leading-tight">
                              模型加载失败
                            </span>
                            <button
                              type="button"
                              onClick={handleRetryLive2dPreview}
                              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <RefreshCw
                                className="w-3 h-3 shrink-0"
                                aria-hidden="true"
                              />
                              重试
                            </button>
                          </div>
                        )}
                    </div>

                    {/* Compact Interactive Mood Symbol Auxiliary Strip (directly under Preview Stage when a mood symbol is selected) */}
                    {selectedMoodSymbol &&
                      editor &&
                      (() => {
                        const symOv =
                          moodSymbolOverrides[selectedMoodSymbol.type] ??
                          DEFAULT_MOOD_SYMBOL_OVERRIDE;
                        const symLabel =
                          MOOD_SYMBOL_LABEL_MAP[selectedMoodSymbol.type] ??
                          selectedMoodSymbol.type;
                        const resolveSemanticForRightSide = () => {
                          if (previewUsesLive2d) {
                            return computeSemanticFaceAnchors(
                              {
                                headCenterX: 0.5,
                                headTopY: 0.16,
                                headHalfW: 0.19,
                                headH: 0.19,
                                bodyBottomY: 0.96,
                                detected: true,
                              },
                              moodAnchorOffset
                            );
                          }
                          if (previewUses3D) {
                            return computeSemanticFaceAnchors(
                              {
                                headCenterX: 0.5,
                                headTopY: 0.14,
                                headHalfW: 0.18,
                                headH: 0.19,
                                bodyBottomY: 0.96,
                                detected: true,
                              },
                              moodAnchorOffset
                            );
                          }
                          return computeSemanticFaceAnchors(
                            calibrationMetricsRef.current.headBounds,
                            moodAnchorOffset,
                            calibrationMetricsRef.current.cropConfig
                          );
                        };

                        return (
                          <div className="p-2.5 rounded-xl bg-elevated/95 border border-brand-border/75 space-y-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-ink truncate">
                                贴图：{symLabel}
                              </span>
                              <span className="font-mono text-[10px] font-bold text-brand-text tabular-nums whitespace-nowrap">
                                大小 {Math.round(symOv.scale * 100)}%
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10.5px] text-ink-2 shrink-0">
                                大小
                              </span>
                              <input
                                type="range"
                                aria-label={`调整${symLabel}大小`}
                                min={45}
                                max={160}
                                step={5}
                                value={Math.round(symOv.scale * 100)}
                                onChange={(e) => {
                                  const saved = saveMoodSymbolOverride(
                                    editor.id,
                                    calibrationVariant,
                                    selectedMoodSymbol.type,
                                    {
                                      ...symOv,
                                      scale: Number(e.target.value) / 100,
                                    }
                                  );
                                  setMoodSymbolOverrides((prev) => ({
                                    ...prev,
                                    [selectedMoodSymbol.type]: saved,
                                  }));
                                }}
                                className="flex-1 min-w-0 accent-brand cursor-pointer"
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const sem = resolveSemanticForRightSide();
                                  const preset =
                                    computeRightSidePresetOffsetForSymbol(
                                      sem,
                                      selectedMoodSymbol.type,
                                      selectedMoodSymbol.pos,
                                      symOv.scale
                                    );
                                  const saved = saveMoodSymbolOverride(
                                    editor.id,
                                    calibrationVariant,
                                    selectedMoodSymbol.type,
                                    preset
                                  );
                                  setMoodSymbolOverrides((prev) => ({
                                    ...prev,
                                    [selectedMoodSymbol.type]: saved,
                                  }));
                                }}
                                className="inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-surface hover:bg-subtle border border-line text-[10.5px] font-medium text-ink-2 hover:text-brand-text whitespace-nowrap cursor-pointer"
                              >
                                ➡ 一键放人物右侧
                              </button>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    resetMoodSymbolOverride(
                                      editor.id,
                                      calibrationVariant,
                                      selectedMoodSymbol.type
                                    );
                                    setMoodSymbolOverrides((prev) => {
                                      const next = { ...prev };
                                      delete next[selectedMoodSymbol.type];
                                      return next;
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-surface hover:bg-subtle border border-line text-[10.5px] font-medium text-ink-2 hover:text-ink whitespace-nowrap cursor-pointer"
                                >
                                  重置
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedMoodSymbol(null);
                                    if (!moodAnchorEditMode) {
                                      ensureScrubScriptReady();
                                      if (
                                        !timelineActive ||
                                        timelineProgress >= 0.995
                                      ) {
                                        setTimelineProgress(0);
                                      }
                                      setTimelineActive(true);
                                      setTimelinePlaying(true);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white text-[10.5px] font-semibold whitespace-nowrap cursor-pointer"
                                >
                                  <Play
                                    className="w-2.5 h-2.5"
                                    aria-hidden="true"
                                  />
                                  继续播放
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                    {/* Compact Mood Face-Anchor Calibration Strip (directly under Preview Stage) */}
                    {moodAnchorEditMode && canCalibrateMoodOnStage && (
                        <div className="p-2.5 rounded-xl bg-elevated/95 border border-brand-border/75 space-y-2 text-[11px]">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-bold text-ink truncate">
                              特效贴脸校准（
                              {calibrationVariant === 'live2d'
                                ? 'Live2D'
                                : calibrationVariant === '3d'
                                  ? '3D'
                                  : calibrationVariant === 'chibi'
                                    ? 'Q版'
                                    : '正常版'}
                              ）
                            </span>
                            <span className="font-mono text-[10px] font-semibold text-brand-text tabular-nums whitespace-nowrap">
                              X {moodAnchorOffset.offsetX >= 0 ? '+' : ''}
                              {Math.round(moodAnchorOffset.offsetX * 100)}% · Y{' '}
                              {moodAnchorOffset.offsetY >= 0 ? '+' : ''}
                              {Math.round(moodAnchorOffset.offsetY * 100)}%
                            </span>
                          </div>

                          <div
                            role="radiogroup"
                            aria-label="试看示例表情符号"
                            className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-subtle border border-line-soft"
                          >
                            {CALIBRATION_SAMPLE_SYMBOLS.map((item) => {
                              const active = item.id === moodSampleSymbolId;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() =>
                                    setMoodSampleSymbolId(item.id)
                                  }
                                  className={`py-1 px-1.5 rounded-md text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                    active
                                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                                      : 'text-ink-2 hover:text-ink'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-ink-2">贴脸宽窄</span>
                              <span className="font-mono font-bold text-ink tabular-nums">
                                {Math.round(moodAnchorOffset.spread * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="微调特效贴脸宽窄"
                              min={0.55}
                              max={1.5}
                              step={0.02}
                              value={moodAnchorOffset.spread}
                              onChange={(e) => {
                                const saved = saveMoodFaceAnchorConfig(
                                  editor.id,
                                  calibrationVariant,
                                  {
                                    ...moodAnchorOffset,
                                    spread: Number(e.target.value),
                                  }
                                );
                                setMoodAnchorOffset(saved);
                              }}
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>

                          <div className="flex items-center justify-between gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                const reset = resetMoodFaceAnchorConfig(
                                  editor.id,
                                  calibrationVariant
                                );
                                setMoodAnchorOffset(reset);
                              }}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface hover:bg-subtle border border-line text-[11px] font-medium text-ink-2 hover:text-ink whitespace-nowrap cursor-pointer"
                            >
                              <RotateCcw
                                className="w-3 h-3"
                                aria-hidden="true"
                              />
                              重置默认
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMoodAnchorEditMode(false);
                                anchorDragRef.current = null;
                              }}
                              className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Check
                                className="w-3 h-3"
                                aria-hidden="true"
                              />
                              完成校准
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Compact Active-Prop Quick Adjustment Bar (pinned directly under Preview Stage during Prop Edit Mode) */}
                    {effectivePreviewMode === 'paper2d' &&
                      propEditMode &&
                      previewPropsConfig && (() => {
                        const equipped = previewPropsConfig.equippedProps;
                        const activePropId: PaperDollPropId | null =
                          selectedEditPropId &&
                          equipped.includes(selectedEditPropId)
                            ? selectedEditPropId
                            : equipped[0] ?? null;
                        const activePlacement = activePropId
                          ? clampPropPlacement(
                              previewPropsConfig.placements[activePropId] ??
                                getDefaultPropPlacement(
                                  activePropId,
                                  activeSpriteVariant
                                ),
                              getDefaultPropPlacement(
                                activePropId,
                                activeSpriteVariant
                              )
                            )
                          : null;

                        const commitPropPlacement = (
                          propId: PaperDollPropId,
                          nextPlacement: NonNullable<typeof activePlacement>
                        ) => {
                          const saved = saveCharacterPaperDollPropsConfig(
                            editor.id,
                            activeSpriteVariant,
                            {
                              ...previewPropsConfig,
                              placements: {
                                ...previewPropsConfig.placements,
                                [propId]: nextPlacement,
                              },
                            }
                          );
                          setPreviewPropsConfig(saved);
                        };

                        return (
                          <div className="p-2.5 rounded-xl bg-elevated/95 border border-brand-border/75 space-y-2 text-[11px]">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-bold text-ink truncate">
                                当前选中挂件微调
                              </span>
                              <span className="text-[10px] text-brand-text whitespace-nowrap">
                                单指拖动预览框内挂件位置
                              </span>
                            </div>

                            {equipped.length > 0 &&
                            activePropId &&
                            activePlacement ? (
                              <>
                                <div className="flex flex-wrap items-center gap-1">
                                  {equipped.map((id) => {
                                    const m = getPaperDollPropMeta(id);
                                    const active = id === activePropId;
                                    return (
                                      <button
                                        key={id}
                                        type="button"
                                        onClick={() => setSelectedEditPropId(id)}
                                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                                          active
                                            ? 'bg-brand text-white border-brand'
                                            : 'bg-surface text-ink-2 border-line hover:text-ink'
                                        }`}
                                      >
                                        {m.shortName}
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className="space-y-1.5">
                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between text-[10.5px]">
                                      <span className="text-ink-2">大小</span>
                                      <span className="font-mono font-bold text-ink tabular-nums">
                                        {Math.round(activePlacement.scale * 100)}%
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      aria-label="微调当前挂件大小"
                                      min={30}
                                      max={220}
                                      step={5}
                                      value={Math.round(
                                        activePlacement.scale * 100
                                      )}
                                      onChange={(e) => {
                                        setSelectedEditPropId(activePropId);
                                        commitPropPlacement(
                                          activePropId,
                                          clampPropPlacement(
                                            {
                                              ...activePlacement,
                                              scale: Number(e.target.value) / 100,
                                            },
                                            activePlacement
                                          )
                                        );
                                      }}
                                      className="w-full accent-brand cursor-pointer"
                                    />
                                  </div>

                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between text-[10.5px]">
                                      <span className="text-ink-2">旋转</span>
                                      <span className="font-mono font-bold text-ink tabular-nums">
                                        {activePlacement.rotationDeg}°
                                      </span>
                                    </div>
                                    <input
                                      type="range"
                                      aria-label="微调当前挂件旋转"
                                      min={-180}
                                      max={180}
                                      step={1}
                                      value={activePlacement.rotationDeg}
                                      onChange={(e) => {
                                        setSelectedEditPropId(activePropId);
                                        commitPropPlacement(
                                          activePropId,
                                          clampPropPlacement(
                                            {
                                              ...activePlacement,
                                              rotationDeg: Number(
                                                e.target.value
                                              ),
                                            },
                                            activePlacement
                                          )
                                        );
                                      }}
                                      className="w-full accent-brand cursor-pointer"
                                    />
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextPlacements = {
                                        ...previewPropsConfig.placements,
                                      };
                                      delete nextPlacements[activePropId];
                                      const saved =
                                        saveCharacterPaperDollPropsConfig(
                                          editor.id,
                                          activeSpriteVariant,
                                          {
                                            ...previewPropsConfig,
                                            placements: nextPlacements,
                                          }
                                        );
                                      setPreviewPropsConfig(saved);
                                    }}
                                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface hover:bg-subtle border border-line text-[11px] font-medium text-ink-2 hover:text-ink whitespace-nowrap cursor-pointer"
                                  >
                                    <RotateCcw
                                      className="w-3 h-3"
                                      aria-hidden="true"
                                    />
                                    重置摆位
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handlePropEditModeChange(false);
                                      setSelectedEditPropId(null);
                                    }}
                                    className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                                  >
                                    <Check
                                      className="w-3 h-3"
                                      aria-hidden="true"
                                    />
                                    完成摆位
                                  </button>
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-3">
                                <span>请先在右侧点选佩戴至少 1 件挂件</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handlePropEditModeChange(false);
                                    setSelectedEditPropId(null);
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-brand text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                                >
                                  完成摆位
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                    {/* One-Click Action Test Buttons + One-Click Recenter */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => triggerTestAction('idle')}
                        className={`inline-flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          testReaction === null && !manualPose.active
                            ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        <Play className="w-3 h-3 shrink-0" aria-hidden="true" />
                        播待机
                      </button>
                      <button
                        type="button"
                        onClick={handleRecenterPreview}
                        title="停止试播、姿态归零并将角色画幅与视线一键回中"
                        className="inline-flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium rounded-lg border border-line bg-elevated hover:bg-subtle hover:border-brand/60 text-ink-2 hover:text-brand-text transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Crosshair
                          className="w-3 h-3 shrink-0"
                          aria-hidden="true"
                        />
                        一键回中
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerTestAction('correct')}
                        className={`inline-flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          testReaction === 'correct'
                            ? 'bg-ok-bg border-ok-border text-ok-text font-semibold'
                            : 'bg-elevated border-line text-ink-2 hover:text-ok-text'
                        }`}
                      >
                        测答对
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerTestAction('wrong')}
                        className={`inline-flex items-center justify-center gap-1 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          testReaction === 'wrong'
                            ? 'bg-err-bg border-err-border text-err-text font-semibold'
                            : 'bg-elevated border-line text-ink-2 hover:text-err-text'
                        }`}
                      >
                        测答错
                      </button>
                    </div>

                    {effectivePreviewMode === 'paper2d' && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeMascotProportion(
                            mascotProportion === 'chibi' ? 'normal' : 'chibi'
                          )
                        }
                        className="w-full inline-flex items-center justify-center gap-1 h-7 px-3 text-[11px] font-medium rounded-lg bg-elevated border border-line hover:border-brand-border text-ink-2 hover:text-brand-text transition-colors cursor-pointer"
                      >
                        切正常/Q版（当前：
                        {mascotProportion === 'chibi' ? 'Q版' : '正常版'}）
                      </button>
                    )}

                    {/* Compact Motion Timeline & Slow-Mo Control Bar */}
                    <div className="p-2.5 rounded-xl bg-elevated/80 border border-line-soft space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleToggleTimelinePlay}
                            aria-label={timelinePlaying ? '暂停时间轴' : '播放时间轴'}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {timelinePlaying ? (
                              <>
                                <Pause
                                  className="w-3 h-3 fill-current"
                                  aria-hidden="true"
                                />
                                暂停
                              </>
                            ) : (
                              <>
                                <Play
                                  className="w-3 h-3 fill-current"
                                  aria-hidden="true"
                                />
                                播放
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setPlaybackRate((r) => (r === 1 ? 0.5 : 1))
                            }
                            aria-pressed={playbackRate === 0.5}
                            className={`inline-flex items-center h-7 px-2 rounded-full border text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              playbackRate === 0.5
                                ? 'bg-brand-soft border-brand text-brand-text'
                                : 'bg-surface border-line text-ink-2 hover:text-ink'
                            }`}
                          >
                            {playbackRate === 0.5 ? '0.5x 慢放' : '1x 常速'}
                          </button>
                        </div>

                        <span
                          className="font-mono text-[11px] font-bold text-ink tabular-nums"
                          data-testid="timeline-progress-value"
                        >
                          {timelineProgress.toFixed(2)}
                        </span>
                      </div>

                      <div className="space-y-0.5">
                        <input
                          type="range"
                          aria-label="动作时间轴进度 progress"
                          min={0}
                          max={1}
                          step={0.01}
                          value={Number(timelineProgress.toFixed(2))}
                          onChange={(e) =>
                            handleScrubProgress(Number(e.target.value))
                          }
                          className="w-full accent-brand cursor-pointer"
                        />
                        <div className="flex items-center justify-between text-[9.5px] font-mono tabular-nums text-ink-3">
                          <span>0.00</span>
                          <span>progress (0~1)</span>
                          <span>1.00</span>
                        </div>
                      </div>
                    </div>

                    {/* Diagnostic Summary Banner */}
                    <div className="px-2.5 py-2 rounded-xl bg-elevated/80 border border-line-soft text-[11px] text-ink-2 leading-relaxed">
                      {effectivePreviewMode === 'paper2d' ? (
                        resolvedSpriteInfo?.source === 'idb-genai' ? (
                          <span>
                            当前渲染：
                            <strong className="text-ink">
                              AI 工作室精绘透明立绘
                            </strong>
                            {resolvedSpriteInfo.modelUsed
                              ? `（${resolvedSpriteInfo.modelUsed}）`
                              : ''}
                            {resolvedSpriteInfo.reusedOpposite
                              ? ' · 跨比例平滑缩放复用中'
                              : ''}
                            {' · '}IndexedDB 本地存储，支持 2.5D 呼吸惯性与答题表情贴片。
                          </span>
                        ) : resolvedSpriteInfo?.source === 'idb-upload' ? (
                          <span>
                            当前渲染：
                            <strong className="text-ink">
                              本地透明 PNG 立绘
                            </strong>
                            {resolvedSpriteInfo.fileName
                              ? `（${resolvedSpriteInfo.fileName}）`
                              : ''}
                            {resolvedSpriteInfo.reusedOpposite
                              ? ' · 跨比例平滑缩放复用中'
                              : ''}
                            {' · '}四边连通 BFS 去背，可拖动下方容差滑块实时精调边缘。
                          </span>
                        ) : resolvedSpriteInfo?.source === 'prebuilt' ? (
                          <span>
                            当前渲染：
                            <strong className="text-ink">
                              内置 AI 精绘无框立绘（
                              {resolvedSpriteInfo.matchedVariant === 'chibi'
                                ? 'Q版二头身'
                                : '正常全身'}
                              ）
                            </strong>
                            {resolvedSpriteInfo.reusedOpposite
                              ? ' · 当前比例自动平滑复用已有立绘'
                              : ''}
                            {' · '}零外网秒开，支持右侧 AI 工作室重绘与去背容差精调。
                          </span>
                        ) : (
                          <span>
                            当前渲染：
                            <strong className="text-ink">
                              高清头像柔焦回退展示
                            </strong>
                            {' · '}该自定义角色尚未生成专属透明立绘，可在右侧「AI 立绘生成工作室」一键生成或上传 PNG。
                          </span>
                        )
                      ) : effectivePreviewMode === 'live2d' ? (
                        !resolvedEditorLive2dModel ? (
                          <span>
                            当前角色尚未绑定自定义 Live2D 模型（不加载任何外部资源）；请在右侧「我的 Live2D 自定义模型库」添加在线链接或本地 .zip 包，主页面悬浮学伴将平滑回退为「2D 纸片人」。
                          </span>
                        ) : previewLive2dFallback ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-star-text">
                            <span>
                              {previewLive2dError ||
                                'Live2D 加载超时（>15秒）或外链不可访问，已平滑降级为无框「2D 纸片人」；可点击重试、更换模型链接或改用本地 .zip 包。'}
                            </span>
                            <button
                              type="button"
                              onClick={handleRetryLive2dPreview}
                              className="inline-flex items-center gap-1 h-6 px-2 text-[10.5px] font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RefreshCw
                                className="w-2.5 h-2.5 shrink-0"
                                aria-hidden="true"
                              />
                              重试加载
                            </button>
                          </div>
                        ) : live2dDiagnostic ? (
                          <span>
                            <strong className="text-ink">
                              {live2dDiagnostic.summaryText}
                            </strong>
                            {live2dDiagnostic.motionGroups.length > 0 && (
                              <span className="text-ink-3">
                                {' '}
                                （动作组：{live2dDiagnostic.motionGroups.slice(0, 4).join(' / ')}
                                {live2dDiagnostic.motionGroups.length > 4 ? '…' : ''}）
                              </span>
                            )}
                          </span>
                        ) : resolvedEditorLive2dModel.sourceType === 'zip' ? (
                          <span>
                            正在解包并加载本地模型「
                            <strong className="text-ink">
                              {resolvedEditorLive2dModel.name}
                            </strong>
                            」（
                            <strong className="text-ink">
                              {resolvedEditorLive2dModel.zipFileName || 'model.zip'}
                            </strong>
                            ）并扫描动作组、表情与肢体参数…
                          </span>
                        ) : (
                          <span>
                            正在加载自定义在线模型「
                            <strong className="text-ink">
                              {resolvedEditorLive2dModel.name}
                            </strong>
                            」（超时 15 秒将自动平滑降级）…
                          </span>
                        )
                      ) : effectivePreviewMode === 'glb' && !previewGlbBlob ? (
                        <span>
                          尚未为该角色上传 <code className="font-mono">.vrm / .glb</code> 模型，当前自动展示无框「2D 纸片人」；请在右侧上传模型文件。
                        </span>
                      ) : (
                        <span>
                          {glbDiagnostic?.summaryText ??
                            '正在检测 3D 模型骨骼、VRM 表情与内置动画轨道…'}
                        </span>
                      )}
                    </div>

                    {/* Zero-Bone Static .glb Warning */}
                    {effectivePreviewMode === 'glb' &&
                      previewGlbBlob &&
                      glbDiagnostic?.warningText && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-star-bg/50 border border-star-border text-[11px] text-star-text flex items-start gap-1.5 leading-relaxed">
                          <AlertTriangle
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{glbDiagnostic.warningText}</span>
                        </div>
                      )}

                    {/* Universal Floating Companion Size Slider (70% ~ 160%) */}
                    <div className="pt-2 border-t border-line-soft space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <label
                          htmlFor="modal-mascot-scale"
                          className="font-medium text-ink-2 inline-flex items-center gap-1"
                        >
                          <SlidersHorizontal
                            className="w-3 h-3 text-brand-text shrink-0"
                            aria-hidden="true"
                          />
                          悬浮尺寸
                        </label>
                        <div className="flex items-center gap-1 tabular-nums">
                          {(
                            [
                              { label: '小', value: 0.8 },
                              { label: '标准', value: 1.0 },
                              { label: '大', value: 1.35 },
                            ] as const
                          ).map((preset) => {
                            const active =
                              Math.abs(mascotScale - preset.value) < 0.04;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => onChangeMascotScale(preset.value)}
                                className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-medium border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                    : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                          <span className="font-mono font-semibold text-ink pl-1 min-w-[34px] text-right">
                            {Math.round(mascotScale * 100)}%
                          </span>
                        </div>
                      </div>
                      <input
                        id="modal-mascot-scale"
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
                </aside>

                {/* RIGHT COLUMN: DISPLAY CONFIG + MOTION LAB WORKSHOP */}
                <div className="min-w-0 space-y-4">
                  {/* 1. Unified Companion Display Selector */}
                  <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                          <Layers
                            className="w-3.5 h-3.5 text-brand-text"
                            aria-hidden="true"
                          />
                          当前形态专属配置（全形态无框透明底）
                        </span>
                        <span className="text-[10.5px] text-brand-text font-medium">
                          {isEditingFrog
                            ? '奶蛙支持「2D 纸片人」与专属「奶蛙 3D」软胶模型'
                            : '支持 2D 纸片人、Live2D 看板娘与 .vrm/.glb 3D 模型'}
                        </span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="悬浮学伴显示形态"
                        className={`grid gap-1 p-1 bg-subtle rounded-lg ${
                          isEditingFrog ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                        }`}
                      >
                        {(
                          [
                            { id: 'paper2d', label: '2D 纸片人' },
                            ...(isEditingFrog
                              ? ([{ id: 'procedural3d', label: '奶蛙 3D' }] as const)
                              : []),
                            { id: 'live2d', label: 'Live2D 看板娘' },
                            { id: 'glb', label: '自定义 .vrm/.glb' },
                          ] as ReadonlyArray<{ id: MascotViewMode; label: string }>
                        ).map((opt) => {
                          const active = effectivePreviewMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => onChangeMascotViewMode(opt.id)}
                              className={`py-1.5 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
                    </div>

                {/* 3.5 Local ComfyUI Paper Doll Sprite Studio (Single-Sprite + Workflow Presets + Visual Node Editor + BFS Matting + Normal Crop + Props Dress-Up) */}
                {effectivePreviewMode === 'paper2d' && (() => {
                  const activeStyleLock =
                    activeSpriteVariant === 'chibi'
                      ? editor.spriteStyleLockChibi
                      : editor.spriteStyleLockNormal;
                  const hasCustomForActive =
                    Boolean(activeSpriteRecord) ||
                    Boolean(editor.paperDollUrl);
                  const canAdjustTolerance =
                    !activeSpriteRecord?.isAnimated &&
                    (Boolean(activeSpriteRecord?.sourceBlob) ||
                      Boolean(PREBUILT_PAPER_SPRITES[editor.id]));
                  const editIntimacyLevel = getIntimacyLevelInfo(
                    bondsByCharId[editor.id]?.exp ?? 0
                  ).level;

                  return (
                    <>
                      <ComfySpriteStudioSection
                        characterId={editor.id}
                        characterName={editor.name}
                        characterTitle={editor.title}
                        systemPrompt={editor.systemPrompt}
                        aiConfig={aiConfig}
                        onOpenAiSettings={onOpenAiSettings}
                        theme={theme}
                        intimacyLevel={editIntimacyLevel}
                        activeSpriteVariant={activeSpriteVariant}
                        onChangeMascotProportion={onChangeMascotProportion}
                        appearancePromptNormal={editor.appearancePromptNormal}
                        appearancePromptChibi={editor.appearancePromptChibi}
                        useAppearanceDna={useSpriteAppearanceDna}
                        onChangeUseAppearanceDna={setUseSpriteAppearanceDna}
                        onJumpToAppearanceDna={() =>
                          handleJumpToAppearanceDna(activeSpriteVariant)
                        }
                        spritePrompt={editor.spritePrompt}
                        onChangeSpritePrompt={(val) =>
                          setEditor((prev) =>
                            prev ? { ...prev, spritePrompt: val } : null
                          )
                        }
                        onRestoreDefaultPrompt={() =>
                          setEditor((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  spritePrompt:
                                    getDefaultSubjectPromptForCharacter({
                                      id: prev.id,
                                      name: prev.name,
                                      title: prev.title,
                                      systemPrompt: prev.systemPrompt,
                                    }),
                                }
                              : null
                          )
                        }
                        activeStyleLock={activeStyleLock}
                        onChangeActiveStyleLock={(val) =>
                          setEditor((prev) => {
                            if (!prev) return null;
                            return activeSpriteVariant === 'chibi'
                              ? { ...prev, spriteStyleLockChibi: val }
                              : { ...prev, spriteStyleLockNormal: val };
                          })
                        }
                        onResetActiveStyleLock={() =>
                          setEditor((prev) => {
                            if (!prev) return null;
                            return activeSpriteVariant === 'chibi'
                              ? {
                                  ...prev,
                                  spriteStyleLockChibi:
                                    getDefaultStyleLock('chibi'),
                                }
                              : {
                                  ...prev,
                                  spriteStyleLockNormal:
                                    getDefaultStyleLock('normal'),
                                };
                          })
                        }
                        activeSpriteRecord={activeSpriteRecord}
                        propEditMode={propEditMode}
                        onChangePropEditMode={handlePropEditModeChange}
                        selectedEditPropId={selectedEditPropId}
                        onSelectEditPropId={setSelectedEditPropId}
                        previewContextScenario={previewContextScenario}
                        onChangePreviewContextScenario={setPreviewContextScenario}
                        hasPrebuiltSprite={Boolean(
                          PREBUILT_PAPER_SPRITES[editor.id]
                        )}
                        hasCustomForActive={hasCustomForActive}
                        canAdjustTolerance={canAdjustTolerance}
                        spriteTolerance={spriteTolerance}
                        rematteBusy={rematteBusy}
                        onToleranceChange={handleToleranceChange}
                        spritePhase={spritePhase}
                        spriteError={spriteError}
                        progressNote={comfyProgressNote}
                        paperDollBusy={paperDollBusy}
                        removePaperDollWhiteBg={removePaperDollWhiteBg}
                        onChangeRemovePaperDollWhiteBg={
                          setRemovePaperDollWhiteBg
                        }
                        onTriggerComfyGenerate={(params) =>
                          void handleGenerateComfySprite(params)
                        }
                        onCancelComfyGenerate={handleCancelComfyGenerate}
                        onClickUploadLocal={() =>
                          uploadPaperDollRef.current?.click()
                        }
                        onRestoreDefaultSprite={() =>
                          void handleRestoreDefaultSprite()
                        }
                        formatModelBytes={formatModelBytes}
                      />
                      <input
                        ref={uploadPaperDollRef}
                        type="file"
                        accept="image/png,image/webp,image/jpeg,image/gif"
                        onChange={(e) => void handlePaperDollUpload(e)}
                        className="hidden"
                      />
                    </>
                  );
                })()}

                {/* 4. Live2D Settings (Built-in Senko + User-Owned Custom Live2D Library: Online Link + Offline .zip) */}
                {effectivePreviewMode === 'live2d' && (
                <div className="pt-3 border-t border-line-soft space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        Live2D 模型库（含内置仙狐 Senko · 支持在线链接与本地 .zip）
                      </p>
                      <p className="text-[10.5px] text-ink-3 mt-0.5">
                        已内置「仙狐 Senko」Cubism 4 看板娘，也可继续添加自定义 .model3.json / .model.json 链接或离线 .zip 模型包
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAddCustomLive2dForm('url')}
                      className="inline-flex items-center gap-1 h-8 px-3 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      添加 Live2D 模型（在线链接 / 本地 .zip）
                    </button>
                  </div>

                  {customLive2dModels.length === 0 ? (
                    <div className="p-4 rounded-xl bg-surface border border-dashed border-line text-center space-y-2.5">
                      <div className="w-10 h-10 rounded-xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
                        <FileArchive
                          className="w-5 h-5 text-brand-text"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-ink">
                          模型库当前为空
                        </p>
                        <p className="text-[11px] text-ink-3 leading-relaxed max-w-md mx-auto">
                          点击上方「添加 Live2D 模型」即可导入你的 GitHub / CDN 模型 JSON 链接，或直接上传本地 .zip 压缩包离线运行。
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => openAddCustomLive2dForm('url')}
                          className="inline-flex items-center gap-1 h-8 px-3 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                          导入在线链接
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddCustomLive2dForm('zip')}
                          className="inline-flex items-center gap-1 h-8 px-3 text-[11px] font-medium text-ink-2 hover:text-ink bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                        >
                          <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                          导入本地 .zip 包
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {customLive2dModels.map((item, idx) => {
                        const isExplicitlySelected = editor.live2dModelId === item.id;
                        const isImplicitDefault =
                          !editor.live2dModelId &&
                          Boolean(item.isBuiltin) &&
                          resolvedEditorLive2dModel?.id === item.id;
                        const selected = isExplicitlySelected || isImplicitDefault;
                        const isEditingItem = live2dFormOpen && live2dEditingId === item.id;
                        const isDragging = draggingModelId === item.id;
                        const cubismTag =
                          item.sourceType === 'zip'
                            ? item.zipGenerationLabel ||
                              (item.zipIsCubism4 !== false ? 'Cubism 4' : 'Cubism 2.1')
                            : item.customUrl &&
                                item.customUrl.toLowerCase().includes('model3.json')
                              ? 'Cubism 4'
                              : 'Cubism 2.1';

                        return (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={() => setDraggingModelId(item.id)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropReorderCustomLive2dModel(item.id);
                            }}
                            onDragEnd={() => setDraggingModelId(null)}
                            className={`rounded-xl border p-2.5 transition-colors flex items-start justify-between gap-2 ${
                              isDragging
                                ? 'opacity-50 border-dashed border-brand bg-brand-soft/30'
                                : selected
                                  ? 'bg-brand-soft border-brand-border'
                                  : isEditingItem
                                    ? 'bg-surface border-brand'
                                    : 'bg-surface border-line hover:border-brand-border/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                bindLive2dModelToDraft(
                                  isExplicitlySelected && !item.isBuiltin
                                    ? ''
                                    : item.id
                                );
                              }}
                              className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer"
                            >
                              <GripVertical
                                className="w-3.5 h-3.5 text-ink-3/60 shrink-0 mt-0.5 cursor-grab"
                                aria-hidden="true"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="font-semibold text-[11.5px] text-ink truncate">
                                    {item.name}
                                  </span>
                                  {item.isBuiltin && (
                                    <span className="px-1.5 py-0.5 rounded bg-elevated border border-line text-[9.5px] font-medium text-ink-2 shrink-0">
                                      内置
                                    </span>
                                  )}
                                  {selected && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-brand text-white text-[9.5px] font-semibold shrink-0">
                                      <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                      {isExplicitlySelected ? '当前绑定' : '默认生效'}
                                    </span>
                                  )}
                                  {item.isChibi && (
                                    <span className="px-1.5 py-0.5 rounded bg-elevated border border-line text-[9.5px] font-medium text-brand-text shrink-0">
                                      Q版大脸
                                    </span>
                                  )}
                                  {item.zipHasVtubeConfig && (
                                    <span className="px-1.5 py-0.5 rounded bg-elevated border border-line text-[9.5px] font-medium text-ink-2 shrink-0">
                                      VTS
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-ink-3 truncate">
                                  {cubismTag} ·{' '}
                                  {item.sourceType === 'zip'
                                    ? `本地 .zip（${item.zipFileName || 'model.zip'}${
                                        item.zipSizeBytes
                                          ? ` · ${formatModelBytes(item.zipSizeBytes)}`
                                          : ''
                                      }）`
                                    : `${item.isBuiltin ? '内置模型' : '在线链接'} · ${item.customUrl}`}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  handleMoveCustomLive2dModel(item.id, 'up')
                                }
                                title="上移"
                                aria-label={`上移 ${item.name}`}
                                className="w-6 h-6 inline-flex items-center justify-center rounded text-ink-3 hover:text-ink hover:bg-elevated disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === customLive2dModels.length - 1}
                                onClick={() =>
                                  handleMoveCustomLive2dModel(item.id, 'down')
                                }
                                title="下移"
                                aria-label={`下移 ${item.name}`}
                                className="w-6 h-6 inline-flex items-center justify-center rounded text-ink-3 hover:text-ink hover:bg-elevated disabled:opacity-30 cursor-pointer"
                              >
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              {!item.isBuiltin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditCustomLive2dForm(item)}
                                    title="编辑模型"
                                    aria-label={`编辑 ${item.name}`}
                                    className="w-6 h-6 inline-flex items-center justify-center rounded text-ink-3 hover:text-brand-text hover:bg-elevated cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={live2dZipBusy}
                                    onClick={() =>
                                      void handleDeleteCustomLive2dModel(item)
                                    }
                                    title="删除模型"
                                    aria-label={`删除 ${item.name}`}
                                    className="w-6 h-6 inline-flex items-center justify-center rounded text-ink-3 hover:text-err-text hover:bg-err-bg cursor-pointer disabled:opacity-40"
                                  >
                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add / Edit Custom Live2D Model Form */}
                  {live2dFormOpen && (() => {
                    const looksLikeGhBlob =
                      /^https?:\/\/github\.com\/[^/]+\/[^/]+\/(?:blob|raw)\//i.test(
                        live2dDraftUrl.trim()
                      );

                    return (
                      <div className="p-3 rounded-xl bg-surface border border-brand-border/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-ink text-[11px]">
                            {live2dEditingId
                              ? '编辑自定义 Live2D 模型'
                              : '添加自定义 Live2D 模型'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setLive2dFormOpen(false);
                              setLive2dEditingId(null);
                              setLive2dFormError(null);
                            }}
                            className="text-[10.5px] text-ink-3 hover:text-ink cursor-pointer"
                          >
                            收起
                          </button>
                        </div>

                        <div
                          role="tablist"
                          aria-label="Live2D 导入方式切换"
                          className="grid grid-cols-2 p-0.5 rounded-lg bg-elevated border border-line"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={live2dSourceTab === 'url'}
                            onClick={() => {
                              setLive2dSourceTab('url');
                              setLive2dFormError(null);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 h-7 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              live2dSourceTab === 'url'
                                ? 'bg-surface text-brand-text shadow-xs font-semibold'
                                : 'text-ink-2 hover:text-ink'
                            }`}
                          >
                            <Link2 className="w-3 h-3" aria-hidden="true" />
                            在线链接
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={live2dSourceTab === 'zip'}
                            onClick={() => {
                              setLive2dSourceTab('zip');
                              setLive2dFormError(null);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 h-7 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              live2dSourceTab === 'zip'
                                ? 'bg-surface text-brand-text shadow-xs font-semibold'
                                : 'text-ink-2 hover:text-ink'
                            }`}
                          >
                            <FileArchive className="w-3 h-3" aria-hidden="true" />
                            本地包 / 文件夹
                          </button>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="custom-live2d-name"
                            className="block text-[10.5px] font-medium text-ink-2"
                          >
                            模型显示名称
                          </label>
                          <input
                            id="custom-live2d-name"
                            type="text"
                            maxLength={32}
                            value={live2dDraftName}
                            onChange={(e) => setLive2dDraftName(e.target.value)}
                            placeholder="例如：我的看板娘 / 自制医学学伴模型"
                            className="w-full h-8 px-2.5 text-[11px] text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                          />
                        </div>

                        {live2dSourceTab === 'url' ? (
                          <div className="space-y-1">
                            <label
                              htmlFor="custom-live2d-url"
                              className="block text-[10.5px] font-medium text-ink-2"
                            >
                              模型 JSON 链接（.model3.json / .model.json · 支持 GitHub 链接自动转为 raw 直链）
                            </label>
                            <input
                              id="custom-live2d-url"
                              type="url"
                              value={live2dDraftUrl}
                              onChange={(e) => {
                                setLive2dDraftUrl(e.target.value);
                                setLive2dFormError(null);
                              }}
                              placeholder="https://raw.githubusercontent.com/.../model.model3.json"
                              className="w-full h-8 px-2.5 text-[11px] font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                            />
                            {looksLikeGhBlob && (
                              <p className="text-[10px] text-brand-text">
                                检测到 GitHub 文件页链接，保存时将自动转换为 raw.githubusercontent.com 直链。
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="p-2.5 rounded-lg bg-elevated border border-line-soft space-y-2.5">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="font-semibold text-[11px] text-ink break-all">
                                  {live2dDraftZipMeta
                                    ? `已选择：${live2dDraftZipMeta.fileName}`
                                    : '导入本地 Live2D 模型（.zip 压缩包或本地文件夹 · 完全离线）'}
                                </p>
                                <p className="text-[10.5px] text-ink-3 leading-relaxed">
                                  {live2dDraftZipMeta
                                    ? `${
                                        live2dDraftZipMeta.generationLabel ||
                                        (live2dDraftZipMeta.isCubism4
                                          ? 'Cubism 4'
                                          : 'Cubism 2.1')
                                      }${
                                        live2dDraftZipMeta.textureCount !== undefined
                                          ? ` · ${live2dDraftZipMeta.textureCount} 张贴图`
                                          : ''
                                      } · ${formatModelBytes(live2dDraftZipMeta.sizeBytes)}`
                                    : '支持 .model3.json / .model.json / index.json 与 VTube Studio (.vtube.json) 导出包，自动补全表情动作并离线存入 IndexedDB'}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={live2dZipBusy}
                                  onClick={() => uploadLive2dZipRef.current?.click()}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                                >
                                  <Upload className="w-3 h-3" aria-hidden="true" />
                                  {live2dDraftZipMeta ? '重选 .zip' : '选择 .zip'}
                                </button>
                                <button
                                  type="button"
                                  disabled={live2dZipBusy}
                                  onClick={() => uploadLive2dFolderRef.current?.click()}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                                >
                                  <FolderOpen className="w-3 h-3" aria-hidden="true" />
                                  选择本地模型文件夹
                                </button>
                              </div>
                            </div>

                            {live2dDraftZipMeta?.hasVtubeConfig && (
                              <div className="px-2.5 py-1.5 rounded-md bg-brand-soft/65 border border-brand-border/70 text-[10.5px] text-brand-text leading-relaxed">
                                已识别 VTube Studio（.vtube.json）导出包
                                {(live2dDraftZipMeta.injectedExpressionCount ?? 0) +
                                  (live2dDraftZipMeta.injectedMotionCount ?? 0) >
                                0
                                  ? `，并自动扫描补全 ${
                                      live2dDraftZipMeta.injectedExpressionCount ?? 0
                                    } 个散落表情、${
                                      live2dDraftZipMeta.injectedMotionCount ?? 0
                                    } 个动作与眨眼/口型分组。`
                                  : '，已自动兼容眨眼与口型分组。'}
                              </div>
                            )}

                            {!live2dDraftZipMeta?.hasVtubeConfig &&
                              ((live2dDraftZipMeta?.injectedExpressionCount ?? 0) > 0 ||
                                (live2dDraftZipMeta?.injectedMotionCount ?? 0) > 0) && (
                                <p className="text-[10.5px] text-brand-text">
                                  已自动扫描并合并未注册的 {live2dDraftZipMeta?.injectedExpressionCount ?? 0} 个表情、{live2dDraftZipMeta?.injectedMotionCount ?? 0} 个动作。
                                </p>
                              )}

                            {live2dDraftZipMeta?.candidateEntries &&
                              live2dDraftZipMeta.candidateEntries.length > 1 && (
                                <div className="space-y-1 pt-0.5">
                                  <label
                                    htmlFor="custom-live2d-entry-select"
                                    className="block text-[10.5px] font-medium text-ink-2"
                                  >
                                    检测到包内含 {live2dDraftZipMeta.candidateEntries.length} 套模型配置，选择要加载的入口：
                                  </label>
                                  <select
                                    id="custom-live2d-entry-select"
                                    value={live2dDraftEntryPath || live2dDraftZipMeta.entryPath || ''}
                                    disabled={live2dZipBusy}
                                    onChange={(e) =>
                                      void handleSwitchZipCandidateEntry(e.target.value)
                                    }
                                    className="w-full h-8 px-2 text-[11px] text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                                  >
                                    {live2dDraftZipMeta.candidateEntries.map((cand) => (
                                      <option key={cand.entryPath} value={cand.entryPath}>
                                        {cand.entryPath}（{cand.generationLabel}）
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}

                            {live2dDraftZipMeta?.isCubism5 &&
                              live2dDraftZipMeta.compatibilityWarning && (
                                <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-md bg-err-bg/75 border border-err-border text-[10.5px] text-err-text leading-relaxed">
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                  <span>{live2dDraftZipMeta.compatibilityWarning}</span>
                                </div>
                              )}

                            <input
                              ref={uploadLive2dZipRef}
                              type="file"
                              accept=".zip,application/zip,application/x-zip-compressed"
                              onChange={(e) => void handleSelectZipFileForForm(e)}
                              className="hidden"
                            />
                            <input
                              ref={uploadLive2dFolderRef}
                              type="file"
                              multiple
                              {...({ webkitdirectory: '', directory: '' } as Record<
                                string,
                                string
                              >)}
                              onChange={(e) => void handleSelectFolderForForm(e)}
                              className="hidden"
                            />
                          </div>
                        )}

                        <label className="inline-flex items-center gap-2 text-[11px] text-ink-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={live2dDraftIsChibi}
                            onChange={(e) =>
                              setLive2dDraftIsChibi(e.target.checked)
                            }
                            className="accent-brand rounded cursor-pointer"
                          />
                          <span>
                            是否为 Q 版大脸模型（开启后自动适配更紧凑的上半身取景与贴脸锚点）
                          </span>
                        </label>

                        {live2dFormError && (
                          <p className="text-[10.5px] text-err-text">
                            {live2dFormError}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setLive2dFormOpen(false);
                              setLive2dEditingId(null);
                              setLive2dFormError(null);
                            }}
                            className="h-8 px-3 text-[11px] font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={live2dZipBusy}
                            onClick={() => void handleSaveCustomLive2dModel()}
                            className="inline-flex items-center gap-1 h-8 px-3.5 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {live2dZipBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {live2dEditingId ? '保存修改并预览' : '保存并绑定预览'}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                )}

                {/* 5. Custom .vrm / .glb / .gltf 3D Avatar Upload + Built-in Clip Mapping */}
                {effectivePreviewMode === 'glb' && (
                <div className="pt-3 border-t border-line-soft space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0">
                      <Box
                        className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">
                          自定义 3D 虚拟人偶（原生 .vrm + .glb / .gltf · 存入 IndexedDB）
                        </p>
                        <p className="text-[11px] text-ink-3 truncate">
                          {editor.hasGlbModel
                            ? `已绑定：${editor.glbModelName || '自定义3D模型'}${
                                editor.glbSizeBytes > 0
                                  ? `（${formatModelBytes(editor.glbSizeBytes)}）`
                                  : ''
                              }`
                            : '推荐 VRoid Hub 导出的 .vrm 二次元人偶（自动破除 T-Pose、发丝物理与喜怒表情），亦兼容 .glb'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={glbBusy}
                        onClick={() => uploadGlbRef.current?.click()}
                        className="inline-flex items-center gap-1 h-8 px-3 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3 h-3" aria-hidden="true" />
                        {glbBusy
                          ? '写入中…'
                          : editor.hasGlbModel
                          ? '替换 .vrm/.glb'
                          : '上传 .vrm/.glb'}
                      </button>
                      {editor.hasGlbModel && (
                        <button
                          type="button"
                          disabled={glbBusy}
                          onClick={() => void handleClearGlb()}
                          className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          清除模型
                        </button>
                      )}
                      <input
                        ref={uploadGlbRef}
                        type="file"
                        accept=".vrm,.glb,.gltf,model/gltf-binary,model/gltf+json"
                        onChange={(e) => void handleGlbUpload(e)}
                        className="hidden"
                      />
                    </div>
                  </div>

                  {/* Manual .glb AnimationClip Dropdowns when embedded animations exist */}
                  {editor.hasGlbModel &&
                    glbDiagnostic &&
                    glbDiagnostic.animationNames.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-surface border border-line-soft space-y-2">
                        <p className="text-[11px] font-semibold text-ink">
                          内置动作轨道绑定（检测到{' '}
                          {glbDiagnostic.animationNames.length} 个动作）
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {(
                            [
                              { key: 'idle', label: '待机动作' },
                              { key: 'correct', label: '答对动作' },
                              { key: 'wrong', label: '答错动作' },
                            ] as const
                          ).map(({ key, label }) => (
                            <div key={key} className="space-y-1">
                              <label
                                htmlFor={`glb-clip-${key}`}
                                className="block text-[10.5px] text-ink-3"
                              >
                                {label}
                              </label>
                              <select
                                id={`glb-clip-${key}`}
                                value={editor.glbClipMap[key] ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditor((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          glbClipMap: {
                                            ...prev.glbClipMap,
                                            [key]: val || undefined,
                                          },
                                        }
                                      : null
                                  );
                                }}
                                className="w-full h-8 px-2 text-[11px] font-mono text-ink bg-elevated border border-line rounded-md focus:outline-none focus:border-brand cursor-pointer"
                              >
                                <option value="">自动智能匹配</option>
                                {glbDiagnostic.animationNames.map((clipName) => (
                                  <option key={clipName} value={clipName}>
                                    {clipName}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 6. Milk Frog Exclusive 3D Notice */}
                {effectivePreviewMode === 'procedural3d' && isEditingFrog && (
                  <div className="pt-3 border-t border-line-soft">
                    <div className="p-2.5 rounded-lg bg-surface border border-line-soft text-[11px] text-ink-2 leading-relaxed">
                      当前使用奶蛙专属纯本地 Three.js 软胶 3D 模型，零网络依赖并实时响应答对欢呼与「捧腹嘲笑」等答错反馈动画；点击左侧「测答对 / 测答错」即可即时试看。
                    </div>
                  </div>
                )}
                  {/* Shared Mood Symbol & Behind-Character Halo Customization (Available across all 3 morphologies) */}
                  <div className="pt-3 border-t border-line-soft space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                        <Sparkles
                          className="w-3.5 h-3.5 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                        心情符号与背后光晕定制
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canCalibrateMoodOnStage && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoodAnchorEditMode((prev) => {
                                const next = !prev;
                                if (next) {
                                  setPropEditMode(false);
                                  setSelectedEditPropId(null);
                                } else {
                                  anchorDragRef.current = null;
                                }
                                return next;
                              });
                            }}
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                              moodAnchorEditMode
                                ? 'bg-brand text-white border-brand'
                                : 'bg-surface border-line text-ink-2 hover:text-brand-text hover:border-brand/60'
                            }`}
                          >
                            🎯 {moodAnchorEditMode ? '退出符号校准' : '校准心情符号位置'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const nextHalo = resetMoodHaloConfig(editor.id);
                            const nextAnchor = resetMoodFaceAnchorConfig(
                              editor.id,
                              calibrationVariant
                            );
                            setMoodHaloConfig(nextHalo);
                            setMoodAnchorOffset(nextAnchor);
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[10.5px] font-medium text-ink-2 hover:text-ink bg-surface border border-line cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          重置光晕与锚点
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-surface border border-line-soft space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[11px] font-medium text-ink cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={moodHaloConfig.enabled}
                            onChange={(e) => {
                              const saved = saveMoodHaloConfig(editor.id, {
                                ...moodHaloConfig,
                                enabled: e.target.checked,
                              });
                              setMoodHaloConfig(saved);
                            }}
                            className="accent-brand rounded cursor-pointer"
                          />
                          <span>开启角色背后柔光光晕</span>
                        </label>
                        <span className="text-[10.5px] text-ink-3">
                          当前试看符号：
                          {CALIBRATION_SAMPLE_SYMBOLS.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setMoodSampleSymbolId(item.id)}
                              className={`ml-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors cursor-pointer ${
                                moodSampleSymbolId === item.id
                                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                  : 'bg-elevated border-line text-ink-3 hover:text-ink'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </span>
                      </div>

                      {moodHaloConfig.enabled && (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'auto', label: '跟随主题' },
                                { id: 'brand', label: '主题辉光' },
                                { id: 'warm', label: '暖金治愈' },
                                { id: 'dreamy', label: '幻紫星空' },
                                { id: 'sakura', label: '樱粉柔光' },
                              ] as ReadonlyArray<{ id: MoodHaloStyle; label: string }>
                            ).map((styleOpt) => {
                              const active = moodHaloConfig.style === styleOpt.id;
                              return (
                                <button
                                  key={styleOpt.id}
                                  type="button"
                                  onClick={() => {
                                    const saved = saveMoodHaloConfig(editor.id, {
                                      ...moodHaloConfig,
                                      style: styleOpt.id,
                                    });
                                    setMoodHaloConfig(saved);
                                  }}
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-medium border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-brand text-white border-brand shadow-xs'
                                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                  }`}
                                >
                                  {styleOpt.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-ink-2">光晕柔和强度</span>
                              <span className="font-mono font-bold text-ink tabular-nums">
                                {Math.round(moodHaloConfig.intensity * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="调整背后光晕强度"
                              min={25}
                              max={150}
                              step={5}
                              value={Math.round(moodHaloConfig.intensity * 100)}
                              onChange={(e) => {
                                const saved = saveMoodHaloConfig(editor.id, {
                                  ...moodHaloConfig,
                                  intensity: Number(e.target.value) / 100,
                                });
                                setMoodHaloConfig(saved);
                              }}
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  </div>

                  {/* 7. Personality Action Templates + Motion Lab JS Workshop (Strictly Isolated by Active Morphology) */}
                  <MotionLabWorkshop
                    displayMode={
                      effectivePreviewMode === 'paper2d'
                        ? 'paper2d'
                        : effectivePreviewMode === 'live2d'
                          ? 'live2d'
                          : '3d'
                    }
                    characterTemplate={editor.wrongReactionStyle}
                    onChangeCharacterTemplate={(style) =>
                      setEditor((prev) =>
                        prev ? { ...prev, wrongReactionStyle: style } : null
                      )
                    }
                    aiConfig={aiConfig}
                    onOpenAiSettings={onOpenAiSettings}
                    runtimeError={scriptRuntimeError}
                    onClearRuntimeError={handleClearRuntimeError}
                    onPreviewScript={handlePreviewMotionScript}
                    onApplyAndPlay={handleApplyAndPlayMotionScript}
                    onScrubPreviewScript={handleScrubPreviewMotionScript}
                    activeTimelineProgress={
                      timelineActive ? timelineProgress : null
                    }
                    manualPose={manualPose}
                    onChangeManualPose={handleChangeManualPose}
                    onResetManualPose={handleResetManualPose}
                    onActiveDraftChange={handleActiveDraftChange}
                    onApiDrawerOpenChange={setApiDrawerOpen}
                  />
                </div>
              </div>
              );
            })()}
            </div>
          )
        ) : (
          <>
            {/* Action Toolbar */}
            <div className="px-4 sm:px-6 py-3 border-b border-line-soft bg-elevated flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  新建自定义角色
                </button>
                <button
                  type="button"
                  onClick={() => importJsonRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  导入角色卡 (.json / .png)
                </button>
                <input
                  ref={importJsonRef}
                  type="file"
                  accept=".json,.png,application/json,image/png"
                  onChange={(e) => void handleImportJson(e)}
                  className="hidden"
                />
              </div>
              <span className="text-xs text-ink-3 tabular-nums">
                共 {characters.length} 位角色
              </span>
            </div>

            {/* Character Cards List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-3">
              {characters.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line bg-elevated p-6 sm:p-8 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
                    <Sparkles
                      className="w-6 h-6 text-brand-text"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-sm sm:text-base font-bold text-ink">
                      当前未保留自定义/内置学伴角色
                    </h3>
                    <p className="text-xs text-ink-3 leading-relaxed max-w-md mx-auto">
                      已自动切换为简洁的「默认医学助理」（通用医学 AI 助教），所有 AI 答疑、识图与文档提问均可正常使用。你可以随时新建角色、导入 JSON，或恢复默认内置角色。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={openCreate}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      新建自定义角色
                    </button>
                    {deletedBuiltinCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreBuiltinCharacters();
                          setConfirmRestoreAll(false);
                          setFeedback({
                            type: 'ok',
                            text: '已恢复全部默认内置角色。',
                          });
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        恢复默认内置角色
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                characters.map((char) => {
                  const isActive = char.id === activeCharacterId;
                  const bond = bondsByCharId[char.id];
                  const levelInfo = getIntimacyLevelInfo(bond?.exp ?? 0);
                  const isConfirmDelete = confirmDeleteId === char.id;

                  return (
                    <article
                      key={char.id}
                      className={`rounded-xl border p-3.5 sm:p-4 transition-colors space-y-3 ${
                        isActive
                          ? 'bg-brand-soft/65 border-brand-border'
                          : 'bg-elevated border-line hover:border-brand-border/70'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-13 h-13 rounded-xl overflow-hidden border border-line bg-brand-soft shrink-0 flex items-center justify-center ${
                            levelInfo.nicknameUnlocked ? 'lv3-avatar-halo' : ''
                          }`}
                        >
                          {char.avatarUrl ? (
                            <img
                              src={char.avatarUrl}
                              alt={char.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <Sparkles
                              className="w-5 h-5 text-brand-text"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <h3 className="text-sm font-bold text-ink truncate">
                              {char.name}
                            </h3>
                            <span className="text-xs text-brand-text font-medium truncate">
                              {char.title}
                            </span>
                            {char.isBuiltin && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium text-ink-3 bg-surface border border-line rounded">
                                内置
                              </span>
                            )}
                            {isActive && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ok-text">
                                <Check className="w-3 h-3" aria-hidden="true" />
                                陪伴中
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-ink-2 line-clamp-2 leading-relaxed">
                            {char.greeting}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-3 tabular-nums pt-0.5">
                            <span className="inline-flex items-center gap-1 text-brand-text font-medium">
                              <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                              Lv.{levelInfo.level} {levelInfo.title}
                            </span>
                            <span>
                              亲密度 {bond?.exp ?? 0}
                              {levelInfo.nextExp !== null ? `/${levelInfo.nextExp}` : ' (满级)'}
                            </span>
                            {bond?.nickname && levelInfo.nicknameUnlocked && (
                              <span>称呼：{bond.nickname}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-soft">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCharacter(char.id);
                                setFeedback({
                                  type: 'ok',
                                  text: `已切换至「${char.name}」伴学。`,
                                });
                              }}
                              className="h-8 px-3 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                            >
                              切换使用
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(char)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            编辑设定
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportCharacterCardToJson(char);
                              setFeedback({
                                type: 'ok',
                                text: `已导出「${char.name}」角色卡 JSON。`,
                              });
                            }}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            导出
                          </button>
                        </div>

                        {!isConfirmDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(char.id)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-err-text bg-surface border border-line hover:bg-err-bg hover:border-err-border rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            删除
                          </button>
                        )}
                      </div>

                      {isConfirmDelete && (
                        <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-err-text font-medium leading-relaxed">
                            {char.isBuiltin
                              ? `确认删除内置角色「${char.name}」？刷新后不会自动恢复，日后可随时在底部一键找回。`
                              : `确认删除自定义角色「${char.name}」？`}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-7 px-2.5 text-xs text-ink-2 bg-surface border border-line rounded-md cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void deleteCharacterGlbModel(char.id);
                                void deleteCharacterLive2dZip(char.id);
                                void deleteAllCharacterPaperSprites(char.id);
                                onDeleteCharacter(char.id);
                                setConfirmDeleteId(null);
                                setFeedback({
                                  type: 'ok',
                                  text: `已删除角色「${char.name}」。`,
                                });
                              }}
                              className="h-7 px-3 text-xs font-medium text-white bg-err-solid rounded-md cursor-pointer"
                            >
                              确认删除
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {/* Subtle List Footer with Restore Default Built-in Characters Entry */}
            {deletedBuiltinCount > 0 && characters.length > 0 && (
              <footer className="px-4 sm:px-6 py-2.5 border-t border-line-soft bg-elevated/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <span className="text-ink-3">
                  已隐藏 {deletedBuiltinCount} 位内置默认角色
                </span>
                {confirmRestoreAll ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-ink-2">确认恢复全部被删除的内置角色？</span>
                    <button
                      type="button"
                      onClick={() => setConfirmRestoreAll(false)}
                      className="h-7 px-2.5 text-xs text-ink-2 bg-surface border border-line rounded-md cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreBuiltinCharacters();
                        setConfirmRestoreAll(false);
                        setFeedback({
                          type: 'ok',
                          text: '已恢复全部默认内置角色。',
                        });
                      }}
                      className="h-7 px-2.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
                    >
                      确认恢复
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreAll(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    恢复默认内置角色
                  </button>
                )}
              </footer>
            )}
          </>
        )}

        {/* Footer when editing */}
        {editor && (
          <footer className="px-4 sm:px-6 py-3.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="h-9 px-3.5 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                返回列表
              </button>
              {editor.isBuiltin && (
                <button
                  type="button"
                  onClick={handleRestoreBuiltin}
                  className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  恢复默认
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleCommitEditor}
              className="inline-flex items-center gap-1.5 h-9 px-5 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
            >
              {editor.mode === 'create' ? (
                <>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  创建并切换
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  保存修改
                </>
              )}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
