import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiProviderConfig,
  ImageAttachment,
  ParsedDraftQuestion,
  QuestionBank,
  QuestionType,
} from '../types/quiz';
import { getQuestionTypeLabel } from '../utils/quizLogic';
import {
  appendDraftsToBank,
  bindAnswerKeysToDrafts,
  buildBankFromDrafts,
  cleanImportedText,
  compressImageFile,
  deduplicateDraftsByStem,
  extractTextFromFile,
  extractTrailingAnswerKeySection,
  formatMatchingAnswerSummary,
  parseAiQuestionsResponse,
  parseAnswerKeyMap,
  splitTextIntoChunks,
  type AnswerKeyEntry,
} from '../utils/importUtils';
import {
  extractTextFromPdfFile,
  MAX_PDF_RENDER_PAGES_PER_BATCH,
  renderPdfPagesToImages,
} from '../utils/pdfImportUtils';
import { auditQuestionList } from '../utils/questionQualityValidator';
import {
  applySuggestionToDraft,
  callRepairQuestionsApi,
  draftToRepairInput,
} from '../utils/questionRepair';
import {
  MISSING_GEMINI_KEY_ERROR,
  callGeminiGenerateContent,
  isGeminiKeyMissingError,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
  streamGeminiGenerateContent,
} from '../utils/geminiClient';
import { formatGeminiModelDisplayName } from '../utils/chatHelpers';
import { buildQuestionExtractionPrompt } from '../utils/aiPrompts';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface AiImportModalProps {
  open: boolean;
  aiConfig: AiProviderConfig;
  banks: QuestionBank[];
  onClose: () => void;
  onOpenAiSettings: () => void;
  onOpenExcelImport?: () => void;
  onSaveNewBank: (bank: QuestionBank, switchImmediately: boolean) => void;
  onAppendToBank: (bankId: string, updatedBank: QuestionBank, switchImmediately: boolean) => void;
}

type ImportStep = 'input' | 'parsing' | 'review' | 'save';
type InputMode = 'text' | 'file' | 'image';
type ChunkSizePreset = 1800 | 3500 | 6000 | 0;
type OutputTokensPreset = 'auto' | 32768 | 16384 | 8192;

interface AiImportPrefs {
  streamEnabled: boolean;
  chunkSize: ChunkSizePreset;
  maxOutputTokens: OutputTokensPreset;
}

const AI_IMPORT_PREFS_KEY = 'medstats_ai_import_prefs_v1';
const DEFAULT_AI_IMPORT_PREFS: AiImportPrefs = {
  streamEnabled: true,
  chunkSize: 3500,
  maxOutputTokens: 'auto',
};

const CHUNK_SIZE_OPTIONS: Array<{ value: ChunkSizePreset; label: string }> = [
  { value: 1800, label: '紧凑 (1800字)' },
  { value: 3500, label: '标准 (3500字 · 推荐)' },
  { value: 6000, label: '大段 (6000字 · 省额度)' },
  { value: 0, label: '整篇不拆' },
];

const OUTPUT_TOKEN_OPTIONS: Array<{ value: OutputTokensPreset; label: string }> = [
  { value: 'auto', label: '自动/64K（默认）' },
  { value: 32768, label: '32K' },
  { value: 16384, label: '16K' },
  { value: 8192, label: '8K' },
];

function loadAiImportPrefs(): AiImportPrefs {
  try {
    const raw = window.localStorage.getItem(AI_IMPORT_PREFS_KEY);
    if (!raw) return DEFAULT_AI_IMPORT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AiImportPrefs>;
    const streamEnabled =
      typeof parsed.streamEnabled === 'boolean'
        ? parsed.streamEnabled
        : DEFAULT_AI_IMPORT_PREFS.streamEnabled;
    const chunkSize: ChunkSizePreset =
      parsed.chunkSize === 1800 ||
      parsed.chunkSize === 3500 ||
      parsed.chunkSize === 6000 ||
      parsed.chunkSize === 0
        ? parsed.chunkSize
        : DEFAULT_AI_IMPORT_PREFS.chunkSize;
    const maxOutputTokens: OutputTokensPreset =
      parsed.maxOutputTokens === 'auto' ||
      parsed.maxOutputTokens === 32768 ||
      parsed.maxOutputTokens === 16384 ||
      parsed.maxOutputTokens === 8192
        ? parsed.maxOutputTokens
        : DEFAULT_AI_IMPORT_PREFS.maxOutputTokens;
    return { streamEnabled, chunkSize, maxOutputTokens };
  } catch {
    return DEFAULT_AI_IMPORT_PREFS;
  }
}

function saveAiImportPrefs(prefs: AiImportPrefs): void {
  try {
    window.localStorage.setItem(AI_IMPORT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors
  }
}

function estimateStreamedQuestionCount(rawText: string): number {
  const matches = rawText.match(/"stem"\s*:/g);
  return matches ? matches.length : 0;
}

function makeTaskId(prefix = 'chunk'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

interface ParseChunkTask {
  id: string;
  index: number;
  label: string;
  textChunk: string;
  images: ImageAttachment[];
  status: 'pending' | 'running' | 'done' | 'error';
  extractedCount: number;
  truncated?: boolean;
  streamedChars?: number;
  estimatedItems?: number;
  error?: string;
  warning?: string;
}

const MAX_IMAGES = 10;
const IMAGES_PER_BATCH = 1;
const ACCEPTED_DOC_EXT_REGEX = /\.(txt|md|docx|pdf|pptx|xlsx|xls|csv|html|htm|rtf|json)$/i;
const DOC_FORMAT_TAGS = [
  '.pdf (含扫描版转图)',
  '.pptx',
  '.docx',
  '.xlsx / .xls / .csv',
  '.txt / .md',
  '.html / .rtf / .json',
];

function getChannelSummary(cfg: AiProviderConfig): {
  channelLabel: string;
  modelLabel: string;
  ready: boolean;
} {
  if (cfg.provider === 'site_free') {
    return {
      channelLabel: '免Key公共池（公益直连）',
      modelLabel: formatGeminiModelDisplayName(cfg),
      ready: true,
    };
  }
  if (cfg.provider === 'custom') {
    const model = cfg.customModel.trim() || '未填写模型';
    const ready =
      cfg.customBaseUrl.trim().length > 0 &&
      cfg.customApiKey.trim().length > 0 &&
      cfg.customModel.trim().length > 0;
    return {
      channelLabel: '自定义 OpenAI 渠道',
      modelLabel: model,
      ready,
    };
  }
  const geminiKeyReady = (cfg.geminiApiKey ?? '').trim().length > 0;
  return {
    channelLabel: 'Google Gemini',
    modelLabel: formatGeminiModelDisplayName(cfg),
    ready: geminiKeyReady,
  };
}

export function AiImportModal({
  open,
  aiConfig,
  banks,
  onClose,
  onOpenAiSettings,
  onOpenExcelImport,
  onSaveNewBank,
  onAppendToBank,
}: AiImportModalProps) {
  useBodyScrollLock(open);
  const [step, setStep] = useState<ImportStep>('input');
  const [inputMode, setInputMode] = useState<InputMode>('text');

  // Input materials
  const [rawText, setRawText] = useState('');
  const [manualAnswerText, setManualAnswerText] = useState('');
  const [showAnswerBox, setShowAnswerBox] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedFileKind, setUploadedFileKind] = useState<
    'normal' | 'spreadsheet' | 'pdf'
  >('normal');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileDragActive, setFileDragActive] = useState(false);
  const [imageDragActive, setImageDragActive] = useState(false);
  const [scannedPdf, setScannedPdf] = useState<{
    file: File;
    pageCount: number;
    avgCharsPerPage: number;
  } | null>(null);
  const [pdfStartPage, setPdfStartPage] = useState(1);
  const [pdfEndPage, setPdfEndPage] = useState(1);
  const [pdfRenderProgress, setPdfRenderProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [imageNote, setImageNote] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  // Extraction options
  const [allowAiCompletion, setAllowAiCompletion] = useState(false);
  const [fixedChapter, setFixedChapter] = useState('');
  const [importPrefs, setImportPrefs] = useState<AiImportPrefs>(() =>
    loadAiImportPrefs()
  );

  const updateImportPrefs = useCallback(
    (patch: Partial<AiImportPrefs>) => {
      setImportPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveAiImportPrefs(next);
        return next;
      });
    },
    []
  );

  // Parsing state
  const [tasks, setTasks] = useState<ParseChunkTask[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [stoppedByUser, setStoppedByUser] = useState(false);
  const [draftsByChunk, setDraftsByChunk] = useState<
    Record<number, ParsedDraftQuestion[]>
  >({});
  const [activeAnswerKeyMap, setActiveAnswerKeyMap] = useState<
    Record<number, AnswerKeyEntry>
  >({});
  const abortRef = useRef<AbortController | null>(null);

  // Review & inline editor state
  const [drafts, setDrafts] = useState<ParsedDraftQuestion[]>([]);
  const [expandedDraftId, setExpandedDraftId] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'issues'>('all');
  const [isRepairingIssues, setIsRepairingIssues] = useState(false);
  const [repairProgress, setRepairProgress] = useState<{
    done: number;
    total: number;
    notice?: string;
    error?: string;
  } | null>(null);
  const repairAbortRef = useRef<AbortController | null>(null);

  // Save step state
  const customBanks = useMemo(
    () => banks.filter((b) => !b.isBuiltin),
    [banks]
  );
  const [saveMode, setSaveMode] = useState<'new' | 'append'>('new');
  const [newBankName, setNewBankName] = useState('');
  const [appendTargetId, setAppendTargetId] = useState('');
  const [savedSummary, setSavedSummary] = useState<{
    bankId: string;
    bankName: string;
    addedCount: number;
    duplicateSkipped: number;
  } | null>(null);

  const docInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const channelInfo = useMemo(() => getChannelSummary(aiConfig), [aiConfig]);

  // Reset modal state on close
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      repairAbortRef.current?.abort();
      repairAbortRef.current = null;
      setIsParsing(false);
      setIsRepairingIssues(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isParsing && !isRepairingIssues) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isParsing, isRepairingIssues, onClose]);

  // Default append target if custom banks exist
  useEffect(() => {
    if (customBanks.length > 0 && !customBanks.some((b) => b.id === appendTargetId)) {
      setAppendTargetId(customBanks[0].id);
    }
  }, [customBanks, appendTargetId]);

  const addImageFiles = useCallback(async (fileList: File[] | Blob[]) => {
    setInputError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) {
      setInputError(`单次最多上传 ${MAX_IMAGES} 张题目截图，请先删除部分图片。`);
      return;
    }

    const toProcess = incoming.slice(0, remaining);
    const added: ImageAttachment[] = [];
    for (let i = 0; i < toProcess.length; i += 1) {
      try {
        const compressed = await compressImageFile(
          toProcess[i],
          `截图-${images.length + i + 1}.jpg`
        );
        added.push(compressed);
      } catch (err) {
        setInputError(
          err instanceof Error ? err.message : '部分图片压缩失败，请检查图片格式。'
        );
      }
    }

    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES));
    }
    if (incoming.length > remaining) {
      setInputError(`已添加前 ${remaining} 张图片（单次上限 ${MAX_IMAGES} 张）。`);
    }
  }, [images.length]);

  // Support Ctrl+V image paste anywhere inside the modal on step 1
  useEffect(() => {
    if (!open || step !== 'input') return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) pastedImages.push(file);
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        setInputMode('image');
        void addImageFiles(pastedImages);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, step, addImageFiles]);

  const processUploadedDocument = async (file: File) => {
    setInputError(null);
    setScannedPdf(null);
    setPdfRenderProgress(null);
    setFileLoading(true);
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.pdf')) {
        const res = await extractTextFromPdfFile(file);
        setUploadedFileName(file.name);
        setUploadedFileKind('pdf');
        setRawText(res.text);
        if (res.isLikelyScanned) {
          setScannedPdf({
            file,
            pageCount: res.pageCount,
            avgCharsPerPage: Math.round(res.avgCharsPerPage),
          });
          setPdfStartPage(1);
          setPdfEndPage(Math.min(res.pageCount, MAX_PDF_RENDER_PAGES_PER_BATCH));
        }
      } else {
        const extracted = await extractTextFromFile(file);
        setRawText(extracted);
        setUploadedFileName(file.name);
        setUploadedFileKind(
          /\.(xlsx|xls|csv)$/i.test(lower) ? 'spreadsheet' : 'normal'
        );
      }

      if (!newBankName.trim()) {
        const baseName = file.name
          .replace(ACCEPTED_DOC_EXT_REGEX, '')
          .trim();
        if (baseName) setNewBankName(baseName.slice(0, 40));
      }
    } catch (err) {
      setInputError(
        err instanceof Error ? err.message : '文档读取失败，请检查文件格式。'
      );
    } finally {
      setFileLoading(false);
    }
  };

  const handleDocUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedDocument(file);
  };

  const handleDocDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setFileDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void processUploadedDocument(file);
    }
  };

  const handleConvertScannedPdfToImages = async () => {
    if (!scannedPdf) return;
    setInputError(null);
    const maxPage = scannedPdf.pageCount;
    const start = Math.max(1, Math.min(maxPage, Math.floor(pdfStartPage || 1)));
    const requestedEnd = Math.max(
      start,
      Math.min(maxPage, Math.floor(pdfEndPage || start))
    );
    const cappedEnd = Math.min(
      requestedEnd,
      start + MAX_PDF_RENDER_PAGES_PER_BATCH - 1
    );

    const remainingSlots = MAX_IMAGES - images.length;
    if (remainingSlots <= 0) {
      setInputError(`「识图导题」待识别队列已满（最多 ${MAX_IMAGES} 张），请先清理后再转换。`);
      return;
    }

    const finalEnd = Math.min(cappedEnd, start + remainingSlots - 1);
    setPdfRenderProgress({ done: 0, total: finalEnd - start + 1 });
    try {
      const rendered = await renderPdfPagesToImages(
        scannedPdf.file,
        start,
        finalEnd,
        (done, total) => setPdfRenderProgress({ done, total })
      );
      setImages((prev) => [...prev, ...rendered].slice(0, MAX_IMAGES));
      setScannedPdf(null);
      setInputMode('image');
      if (requestedEnd > finalEnd) {
        setInputError(
          `为防内存溢出，单次已渲染第 ${start}~${finalEnd} 页共 ${rendered.length} 张送入识图，其余页码可分批添加。`
        );
      }
    } catch (err) {
      setInputError(
        err instanceof Error ? err.message : 'PDF 页面渲染转图失败，请重试。'
      );
    } finally {
      setPdfRenderProgress(null);
    }
  };

  const handleImagePickerChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      void addImageFiles(files);
    }
  };

  const handleImageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setImageDragActive(false);
    const dropped = Array.from(e.dataTransfer?.files ?? []).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name)
    );
    if (dropped.length > 0) {
      void addImageFiles(dropped);
    } else if ((e.dataTransfer?.files?.length ?? 0) > 0) {
      setInputError('请拖入 .png / .jpg / .jpeg / .webp / .bmp 格式的题目截图。');
    }
  };

  const detectedMaterial = useMemo(() => {
    const splitResult = rawText.trim()
      ? extractTrailingAnswerKeySection(rawText)
      : {
          mainText: '',
          answerSectionText: '',
          answerMap: {} as Record<number, AnswerKeyEntry>,
          detectedCount: 0,
        };
    const manualMap = manualAnswerText.trim()
      ? parseAnswerKeyMap(manualAnswerText)
      : {};
    const combined: Record<number, AnswerKeyEntry> = {
      ...splitResult.answerMap,
      ...manualMap,
    };
    const autoKeyCount = Object.keys(splitResult.answerMap).length;
    const manualKeyCount = Object.keys(manualMap).length;
    const combinedCount = Object.keys(combined).length;
    return {
      mainText: splitResult.mainText,
      autoKeyCount,
      manualKeyCount,
      combinedCount,
      combinedMap: combined,
    };
  }, [rawText, manualAnswerText]);

  const buildTasksFromCurrentInput = (): {
    tasks: ParseChunkTask[];
    answerMap: Record<number, AnswerKeyEntry>;
  } => {
    const answerMap = detectedMaterial.combinedMap;

    if (inputMode === 'image') {
      const batches: ParseChunkTask[] = [];
      for (let i = 0; i < images.length; i += IMAGES_PER_BATCH) {
        const slice = images.slice(i, i + IMAGES_PER_BATCH);
        const startNo = i + 1;
        const endNo = i + slice.length;
        batches.push({
          id: makeTaskId('img-chunk'),
          index: batches.length,
          label:
            startNo === endNo
              ? `第 ${startNo} 张图片`
              : `第 ${startNo}-${endNo} 张图片`,
          textChunk: imageNote.trim(),
          images: slice,
          status: 'pending',
          extractedCount: 0,
        });
      }
      return { tasks: batches, answerMap };
    }

    const bodyForChunks =
      detectedMaterial.autoKeyCount >= 2 && detectedMaterial.mainText.trim()
        ? detectedMaterial.mainText
        : cleanImportedText(rawText);
    const chunks =
      importPrefs.chunkSize === 0
        ? bodyForChunks
          ? [bodyForChunks]
          : []
        : splitTextIntoChunks(bodyForChunks, importPrefs.chunkSize);
    return {
      tasks: chunks.map((chunk, idx) => ({
        id: makeTaskId('txt-chunk'),
        index: idx,
        label:
          chunks.length === 1 && importPrefs.chunkSize === 0
            ? `整篇文本（约 ${chunk.length} 字）`
            : `第 ${idx + 1} 段文本（约 ${chunk.length} 字）`,
        textChunk: chunk,
        images: [],
        status: 'pending',
        extractedCount: 0,
      })),
      answerMap,
    };
  };

  const runChunkTasks = async (
    taskList: ParseChunkTask[],
    indicesToRun: number[],
    existingMap: Record<number, ParsedDraftQuestion[]>,
    answerKeyMap: Record<number, AnswerKeyEntry>
  ) => {
    setIsParsing(true);
    setStoppedByUser(false);
    const controller = new AbortController();
    abortRef.current = controller;

    const currentMap: Record<number, ParsedDraftQuestion[]> = { ...existingMap };
    const useStreaming = importPrefs.streamEnabled;
    const builtinMaxTokens =
      importPrefs.maxOutputTokens === 'auto' ? 65536 : importPrefs.maxOutputTokens;
    const customExplicitMaxTokens =
      importPrefs.maxOutputTokens === 'auto'
        ? undefined
        : importPrefs.maxOutputTokens;

    for (const idx of indicesToRun) {
      if (controller.signal.aborted) break;
      const task = taskList[idx];
      if (!task) continue;

      setTasks((prev) =>
        prev.map((t) =>
          t.index === idx
            ? {
                ...t,
                status: 'running',
                error: undefined,
                warning: undefined,
                truncated: false,
                streamedChars: 0,
                estimatedItems: 0,
              }
            : t
        )
      );

      const requestPayload =
        aiConfig.provider === 'custom'
          ? {
              provider: 'custom',
              customConfig: {
                baseUrl: aiConfig.customBaseUrl.trim(),
                apiKey: aiConfig.customApiKey.trim(),
                model: aiConfig.customModel.trim(),
              },
              textChunk: task.textChunk,
              images: task.images.map((img) => ({
                mimeType: img.mimeType,
                data: img.base64,
              })),
              fillMissingExplanation: allowAiCompletion,
              allowAiCompletion,
              fixedChapter: fixedChapter.trim(),
              ...(customExplicitMaxTokens !== undefined
                ? { maxOutputTokens: customExplicitMaxTokens }
                : {}),
            }
          : {
              provider: 'builtin',
              model: aiConfig.builtinModel,
              textChunk: task.textChunk,
              images: task.images.map((img) => ({
                mimeType: img.mimeType,
                data: img.base64,
              })),
              fillMissingExplanation: allowAiCompletion,
              allowAiCompletion,
              fixedChapter: fixedChapter.trim(),
              maxOutputTokens: builtinMaxTokens,
            };

      const createStreamProgressReporter = () => {
        let lastUiFlushAt = 0;
        let accumulated = '';
        const flush = (force = false) => {
          const now = Date.now();
          if (!force && now - lastUiFlushAt < 180) return;
          lastUiFlushAt = now;
          const chars = accumulated.length;
          const estItems = estimateStreamedQuestionCount(accumulated);
          setTasks((prev) =>
            prev.map((t) =>
              t.index === idx
                ? {
                    ...t,
                    streamedChars: chars,
                    estimatedItems: estItems,
                  }
                : t
            )
          );
        };
        return {
          pushDelta: (delta: string) => {
            accumulated += delta;
            flush(false);
          },
          flushFinal: () => flush(true),
          getText: () => accumulated,
        };
      };

      const executeSingleChunkRequest = async () => {
        if (isGeminiProviderMode(aiConfig.provider)) {
          const execCfg = resolveGeminiExecutionConfig(aiConfig);
          if (!execCfg.useSiteFree && !execCfg.apiKey) {
            throw new Error(MISSING_GEMINI_KEY_ERROR);
          }
          const systemInstruction = buildQuestionExtractionPrompt(
            allowAiCompletion,
            fixedChapter.trim()
          );
          const parts: Array<
            | { text: string }
            | { inlineData: { mimeType: string; data: string } }
          > = [];
          if (task.images.length > 0) {
            for (const img of task.images) {
              parts.push({
                inlineData: { mimeType: img.mimeType, data: img.base64 },
              });
            }
          }
          parts.push({
            text: task.textChunk.trim()
              ? `请从以下文本中提取全部题目并输出标准 JSON 数组：\n\n${task.textChunk}`
              : '请识别上述图片中的全部题目并输出标准 JSON 数组。',
          });

          const generationConfig = {
            temperature: 0.1,
            maxOutputTokens: builtinMaxTokens,
            responseMimeType: 'application/json',
            ...(!allowAiCompletion
              ? { thinkingConfig: { thinkingLevel: 'LOW' as const } }
              : {}),
          };

          let rawText = '';
          let truncated = false;

          if (useStreaming) {
            const reporter = createStreamProgressReporter();
            const streamed = await streamGeminiGenerateContent({
              apiKey: execCfg.apiKey,
              model: execCfg.model,
              preferProxy: execCfg.preferProxy,
              useSiteFree: execCfg.useSiteFree,
              systemInstruction,
              contents: [{ role: 'user', parts }],
              generationConfig,
              onDelta: (delta) => reporter.pushDelta(delta),
              signal: controller.signal,
              idleTimeoutMs: 60_000,
              maxTotalTimeoutMs: 300_000,
            });
            reporter.flushFinal();
            rawText = streamed.fullText;
            truncated = streamed.truncated;
          } else {
            const res = await callGeminiGenerateContent({
              apiKey: execCfg.apiKey,
              model: execCfg.model,
              preferProxy: execCfg.preferProxy,
              useSiteFree: execCfg.useSiteFree,
              systemInstruction,
              contents: [{ role: 'user', parts }],
              generationConfig,
              signal: controller.signal,
              timeoutMs: 180_000,
            });
            rawText = res.text;
            truncated = res.truncated;
          }

          if (!rawText.trim()) {
            throw new Error('AI 未返回有效内容，请重试该分段。');
          }
          const rawParsed = parseAiQuestionsResponse(rawText, fixedChapter);
          const parsed =
            Object.keys(answerKeyMap).length > 0
              ? bindAnswerKeysToDrafts(rawParsed, answerKeyMap).drafts
              : rawParsed;
          return { parsed, truncated };
        }

        // === Custom OpenAI-Compatible Provider ===
        if (useStreaming) {
          const chunkController = new AbortController();
          let timeoutReason: 'idle' | 'total' | null = null;
          let idleTimer: number | null = null;
          const armIdleTimer = () => {
            if (idleTimer !== null) window.clearTimeout(idleTimer);
            idleTimer = window.setTimeout(() => {
              timeoutReason = 'idle';
              chunkController.abort();
            }, 65_000);
          };
          armIdleTimer();
          const totalTimer = window.setTimeout(() => {
            timeoutReason = 'total';
            chunkController.abort();
          }, 305_000);
          const onStop = () => chunkController.abort();
          controller.signal.addEventListener('abort', onStop, { once: true });

          try {
            const res = await fetch('/api/extract-questions-stream', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: chunkController.signal,
              body: JSON.stringify(requestPayload),
            });

            if (!res.ok) {
              const rawBody = await res.text().catch(() => '');
              let errData: { error?: string } = {};
              if (rawBody.trim()) {
                try {
                  errData = JSON.parse(rawBody) as { error?: string };
                } catch {
                  // Ignore non-JSON error
                }
              }
              const fallbackHttpError =
                res.status === 413
                  ? '请求图片体积超出网关上限（HTTP 413），请裁剪长图或降低分辨率后重试。'
                  : res.status === 502 || res.status === 504
                  ? `服务网关响应超时或中断（HTTP ${res.status}），建议缩短分段或重试。`
                  : `AI 解析失败（HTTP ${res.status}）`;
              throw new Error(errData.error || fallbackHttpError);
            }

            if (!res.body) {
              throw new Error('未收到流式响应体，请尝试关闭流式提取后重试。');
            }

            const reporter = createStreamProgressReporter();
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            let truncated = false;

            const processSseLine = (rawLine: string) => {
              const trimmed = rawLine.trim();
              if (!trimmed.startsWith('data:')) return;
              const dataStr = trimmed.slice(5).trim();
              if (!dataStr || dataStr === '[DONE]') return;
              let parsedEvent: {
                delta?: string;
                done?: boolean;
                truncated?: boolean;
                error?: string;
              };
              try {
                parsedEvent = JSON.parse(dataStr);
              } catch {
                return;
              }
              if (parsedEvent.error) {
                throw new Error(parsedEvent.error);
              }
              if (typeof parsedEvent.delta === 'string' && parsedEvent.delta) {
                reporter.pushDelta(parsedEvent.delta);
              }
              if (parsedEvent.done) {
                truncated = Boolean(parsedEvent.truncated);
              }
            };

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              armIdleTimer();
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';
              for (const line of lines) {
                processSseLine(line);
              }
            }
            if (buffer.trim()) {
              processSseLine(buffer);
            }
            reporter.flushFinal();

            const fullText = reporter.getText();
            if (!fullText.trim()) {
              throw new Error('AI 未返回有效内容，请重试该分段。');
            }
            const rawParsed = parseAiQuestionsResponse(fullText, fixedChapter);
            const parsed =
              Object.keys(answerKeyMap).length > 0
                ? bindAnswerKeysToDrafts(rawParsed, answerKeyMap).drafts
                : rawParsed;
            return { parsed, truncated };
          } catch (err) {
            if (
              (err as Error)?.name === 'AbortError' &&
              timeoutReason &&
              !controller.signal.aborted
            ) {
              throw new Error(
                timeoutReason === 'total'
                  ? '本分段流式解析总耗时超过上限（300秒），建议缩短分段重试。'
                  : '本分段流式解析空闲超时（连续65秒无新输出），请重试或关闭流式提取。'
              );
            }
            throw err;
          } finally {
            if (idleTimer !== null) window.clearTimeout(idleTimer);
            window.clearTimeout(totalTimer);
            controller.signal.removeEventListener('abort', onStop);
          }
        }

        const chunkController = new AbortController();
        let timedOut = false;
        const timeoutId = window.setTimeout(() => {
          timedOut = true;
          chunkController.abort();
        }, 180_000);
        const onStop = () => chunkController.abort();
        controller.signal.addEventListener('abort', onStop, { once: true });

        try {
          const res = await fetch('/api/extract-questions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: chunkController.signal,
            body: JSON.stringify(requestPayload),
          });
          const rawBody = await res.text();
          let data: { rawText?: string; error?: string; truncated?: boolean } = {};
          if (rawBody.trim()) {
            try {
              data = JSON.parse(rawBody) as {
                rawText?: string;
                error?: string;
                truncated?: boolean;
              };
            } catch {
              // Keep empty data
            }
          }

          if (!res.ok) {
            const fallbackHttpError =
              res.status === 413
                ? '请求图片体积超出网关上限（HTTP 413），请裁剪长图或降低分辨率后重试。'
                : res.status === 502 || res.status === 504
                ? `服务网关响应超时或中断（HTTP ${res.status}），建议开启流式提取或缩短文本后重试。`
                : `AI 解析失败（HTTP ${res.status}）`;
            throw new Error(data.error || fallbackHttpError);
          }
          if (!data.rawText) {
            throw new Error('AI 未返回有效内容，请重试该分段。');
          }

          const rawParsed = parseAiQuestionsResponse(data.rawText, fixedChapter);
          const parsed =
            Object.keys(answerKeyMap).length > 0
              ? bindAnswerKeysToDrafts(rawParsed, answerKeyMap).drafts
              : rawParsed;
          return { parsed, truncated: Boolean(data.truncated) };
        } catch (err) {
          if (
            (err as Error)?.name === 'AbortError' &&
            timedOut &&
            !controller.signal.aborted
          ) {
            throw new Error('本分段解析超时（180秒熔断），建议开启流式提取或缩短分段后重试。');
          }
          throw err;
        } finally {
          window.clearTimeout(timeoutId);
          controller.signal.removeEventListener('abort', onStop);
        }
      };

      try {
        let attemptResult: { parsed: ParsedDraftQuestion[]; truncated: boolean };
        try {
          attemptResult = await executeSingleChunkRequest();
        } catch (firstErr) {
          if (
            controller.signal.aborted ||
            (firstErr as Error)?.name === 'AbortError'
          ) {
            throw firstErr;
          }
          // Silent automatic retry once per failed chunk
          await new Promise((r) => window.setTimeout(r, 650));
          if (controller.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          attemptResult = await executeSingleChunkRequest();
        }

        const { parsed, truncated } = attemptResult;
        currentMap[idx] = parsed;
        setDraftsByChunk({ ...currentMap });

        let warning: string | undefined;
        if (parsed.length === 0) {
          warning =
            task.images.length > 0
              ? '未从该图片中识别出有效题目。若截图过长或字号较小，建议分片截取后重试，或点击右上角切换模型。'
              : '未从该段文本中提取到有效题目格式，请检查内容后重试。';
        } else if (truncated) {
          warning = `输出达到模型单次长度上限，已自动抢救保存完整的前 ${parsed.length} 题；可点击右侧「拆半重试本段」自动补齐遗漏题目。`;
        }

        setTasks((prev) =>
          prev.map((t) =>
            t.index === idx
              ? {
                  ...t,
                  status: 'done',
                  extractedCount: parsed.length,
                  truncated: Boolean(truncated),
                  error: undefined,
                  warning,
                }
              : t
          )
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setTasks((prev) =>
            prev.map((t) =>
              t.index === idx && t.status === 'running'
                ? { ...t, status: 'pending' }
                : t
            )
          );
          break;
        }
        const message =
          err instanceof Error ? err.message : '解析请求失败，请重试。';
        setTasks((prev) =>
          prev.map((t) =>
            t.index === idx
              ? {
                  ...t,
                  status: 'error',
                  truncated: false,
                  error: message,
                  warning: undefined,
                }
              : t
          )
        );
      }
    }

    abortRef.current = null;
    setIsParsing(false);

    const flattened: ParsedDraftQuestion[] = [];
    taskList.forEach((t) => {
      if (currentMap[t.index]) {
        flattened.push(...currentMap[t.index]);
      }
    });
    const deduped = deduplicateDraftsByStem(flattened, []).unique;
    setDrafts(
      Object.keys(answerKeyMap).length > 0
        ? bindAnswerKeysToDrafts(deduped, answerKeyMap).drafts
        : deduped
    );
  };

  const handleStartParse = () => {
    setInputError(null);
    if (!channelInfo.ready) {
      setInputError(
        aiConfig.provider === 'builtin'
          ? MISSING_GEMINI_KEY_ERROR
          : '当前自定义渠道尚未配置完整（请补全 Base URL、API Key 与模型名），可点击右上角「切换渠道 / 设置」完善配置。'
      );
      if (aiConfig.provider === 'builtin') {
        onOpenAiSettings();
      }
      return;
    }

    if (inputMode === 'image') {
      if (images.length === 0) {
        setInputError('请先选择题目截图，或按 Ctrl+V 直接粘贴截图。');
        return;
      }
    } else if (!rawText.trim()) {
      setInputError(
        inputMode === 'file'
          ? '请先上传 .txt / .md / .docx 文档提取文字。'
          : '请先粘贴需要解析的题目文本内容。'
      );
      return;
    }

    const { tasks: builtTasks, answerMap } = buildTasksFromCurrentInput();
    if (builtTasks.length === 0) {
      setInputError('未检测到有效内容，请检查输入材料。');
      return;
    }

    setActiveAnswerKeyMap(answerMap);
    setTasks(builtTasks);
    setDraftsByChunk({});
    setDrafts([]);
    setSavedSummary(null);
    setRepairProgress(null);
    setReviewFilter('all');
    setStep('parsing');
    void runChunkTasks(
      builtTasks,
      builtTasks.map((t) => t.index),
      {},
      answerMap
    );
  };

  const handleStopParse = () => {
    setStoppedByUser(true);
    abortRef.current?.abort();
  };

  const handleRetryFailedChunks = () => {
    if (isParsing) return;
    const failedIndices = tasks
      .filter((t) => t.status === 'error' || t.status === 'pending')
      .map((t) => t.index);
    if (failedIndices.length === 0) return;
    void runChunkTasks(tasks, failedIndices, draftsByChunk, activeAnswerKeyMap);
  };

  const handleSplitHalfRetry = (taskIndex: number) => {
    if (isParsing) return;
    const target = tasks[taskIndex];
    if (!target || target.images.length > 0) return;
    const sourceText = target.textChunk.trim();
    if (sourceText.length < 160) return;

    let parts = splitTextIntoChunks(
      sourceText,
      Math.max(900, Math.floor(sourceText.length / 2))
    );

    // Fallback midpoint line split when a dense block has no detectable question boundaries
    if (parts.length < 2) {
      const mid = Math.floor(sourceText.length / 2);
      const newlineAfter = sourceText.indexOf('\n', mid);
      const newlineBefore = sourceText.lastIndexOf('\n', mid);
      const splitAt =
        newlineAfter > 0 && newlineAfter - mid < sourceText.length * 0.25
          ? newlineAfter
          : newlineBefore > sourceText.length * 0.25
          ? newlineBefore
          : mid;
      const firstHalf = sourceText.slice(0, splitAt).trim();
      const secondHalf = sourceText.slice(splitAt).trim();
      if (firstHalf && secondHalf) {
        parts = [firstHalf, secondHalf];
      }
    }

    if (parts.length < 2) {
      void runChunkTasks(tasks, [taskIndex], draftsByChunk, activeAnswerKeyMap);
      return;
    }

    const baseTitle = target.label.replace(/（约\s*\d+\s*字）$/, '').trim();
    const replacementTasks: ParseChunkTask[] = parts.map((chunkText, subIdx) => ({
      id: makeTaskId('split-chunk'),
      index: taskIndex + subIdx,
      label: `${baseTitle} · 拆半 ${subIdx + 1}/${parts.length}（约 ${chunkText.length} 字）`,
      textChunk: chunkText,
      images: [],
      status: 'pending',
      extractedCount: 0,
      truncated: false,
      streamedChars: 0,
      estimatedItems: 0,
    }));

    const delta = replacementTasks.length - 1;
    const nextTasks: ParseChunkTask[] = [
      ...tasks.slice(0, taskIndex),
      ...replacementTasks,
      ...tasks.slice(taskIndex + 1),
    ].map((t, idx) => ({ ...t, index: idx }));

    const nextDraftsByChunk: Record<number, ParsedDraftQuestion[]> = {};
    for (const [rawKey, list] of Object.entries(draftsByChunk)) {
      const oldIdx = Number(rawKey);
      if (oldIdx === taskIndex) continue;
      const mappedIdx = oldIdx > taskIndex ? oldIdx + delta : oldIdx;
      nextDraftsByChunk[mappedIdx] = list;
    }

    const indicesToRun = replacementTasks.map((_, subIdx) => taskIndex + subIdx);
    setTasks(nextTasks);
    setDraftsByChunk(nextDraftsByChunk);
    void runChunkTasks(
      nextTasks,
      indicesToRun,
      nextDraftsByChunk,
      activeAnswerKeyMap
    );
  };

  const handleEnterReview = () => {
    const flattened: ParsedDraftQuestion[] = [];
    tasks.forEach((t) => {
      if (draftsByChunk[t.index]) {
        flattened.push(...draftsByChunk[t.index]);
      }
    });
    const deduped = deduplicateDraftsByStem(flattened, []).unique;
    setDrafts(
      Object.keys(activeAnswerKeyMap).length > 0
        ? bindAnswerKeysToDrafts(deduped, activeAnswerKeyMap).drafts
        : deduped
    );
    setReviewFilter('all');
    setRepairProgress(null);
    setStep('review');
  };

  const updateDraft = (
    draftId: string,
    updater: (prev: ParsedDraftQuestion) => ParsedDraftQuestion
  ) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === draftId ? updater(d) : d))
    );
  };

  const handleDeleteDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
    if (expandedDraftId === draftId) setExpandedDraftId(null);
  };

  const reviewAudit = useMemo(() => auditQuestionList(drafts), [drafts]);

  useEffect(() => {
    if (reviewFilter === 'issues' && reviewAudit.errorCount === 0) {
      setReviewFilter('all');
    }
  }, [reviewFilter, reviewAudit.errorCount]);

  const handleRepairFlaggedDrafts = async () => {
    if (isRepairingIssues) return;
    if (!channelInfo.ready) {
      setRepairProgress({
        done: 0,
        total: 0,
        error:
          aiConfig.provider === 'builtin'
            ? MISSING_GEMINI_KEY_ERROR
            : '当前自定义渠道配置不完整，请先点击右上角「切换渠道 / 设置」完善配置。',
      });
      if (aiConfig.provider === 'builtin' && isGeminiKeyMissingError(MISSING_GEMINI_KEY_ERROR)) {
        onOpenAiSettings();
      }
      return;
    }

    const flagged = drafts.filter((d) => reviewAudit.reportsById[d.id]?.hasError);
    if (flagged.length === 0) return;

    const controller = new AbortController();
    repairAbortRef.current = controller;
    setIsRepairingIssues(true);
    setRepairProgress({ done: 0, total: flagged.length });

    const BATCH_SIZE = 7;
    let fixedCount = 0;
    let lastErr: string | undefined;

    for (let i = 0; i < flagged.length; i += BATCH_SIZE) {
      if (controller.signal.aborted) break;
      const slice = flagged.slice(i, i + BATCH_SIZE);
      const inputs = slice.map((d) => {
        const issues =
          reviewAudit.reportsById[d.id]?.issues.map(
            (iss) => `${iss.label}: ${iss.message}`
          ) ?? [];
        return draftToRepairInput(d, issues);
      });

      try {
        const res = await callRepairQuestionsApi({
          aiConfig,
          questions: inputs,
          scopeMode: 'issues_only',
          bankName: newBankName.trim() || uploadedFileName || 'AI 导题预览',
          signal: controller.signal,
        });
        const byId = new Map(res.suggestions.map((s) => [s.id, s]));
        fixedCount += res.suggestions.length;
        setDrafts((prev) =>
          prev.map((d) => {
            const sug = byId.get(d.id);
            return sug ? applySuggestionToDraft(d, sug) : d;
          })
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') break;
        lastErr = err instanceof Error ? err.message : '部分批次修复失败';
      }

      setRepairProgress({
        done: Math.min(i + slice.length, flagged.length),
        total: flagged.length,
        error: lastErr,
      });
    }

    repairAbortRef.current = null;
    setIsRepairingIssues(false);
    setRepairProgress((prev) =>
      prev
        ? {
            ...prev,
            notice:
              fixedCount > 0
                ? `已完成定向修复（处理 ${fixedCount} 题），本地质检已自动重算`
                : prev.notice,
          }
        : null
    );
  };

  const handleConfirmSave = (switchImmediately: boolean) => {
    if (drafts.length === 0) return;
    if (saveMode === 'append' && customBanks.length > 0) {
      const target = customBanks.find((b) => b.id === appendTargetId);
      if (!target) return;
      const deduped = deduplicateDraftsByStem(
        drafts,
        target.questions.map((q) => q.stem)
      );
      if (deduped.unique.length === 0) {
        setInputError('所有待保存题目均与目标题库现有题干完全重复，已自动跳过重复导入。');
        return;
      }
      const updated = appendDraftsToBank(target, deduped.unique);
      onAppendToBank(target.id, updated, switchImmediately);
      setSavedSummary({
        bankId: updated.id,
        bankName: updated.name,
        addedCount: deduped.unique.length,
        duplicateSkipped: deduped.duplicateCount,
      });
      if (switchImmediately) onClose();
      return;
    }

    const deduped = deduplicateDraftsByStem(drafts, []);
    const name =
      newBankName.trim() ||
      uploadedFileName.replace(ACCEPTED_DOC_EXT_REGEX, '').trim() ||
      `AI 导题库 ${new Date().toLocaleDateString()}`;
    const created = buildBankFromDrafts(name, deduped.unique);
    onSaveNewBank(created, switchImmediately);
    setSavedSummary({
      bankId: created.id,
      bankName: created.name,
      addedCount: created.questions.length,
      duplicateSkipped: deduped.duplicateCount,
    });
    if (switchImmediately) onClose();
  };

  const handleResetWizard = () => {
    abortRef.current?.abort();
    repairAbortRef.current?.abort();
    setStep('input');
    setRawText('');
    setManualAnswerText('');
    setShowAnswerBox(false);
    setUploadedFileName('');
    setUploadedFileKind('normal');
    setScannedPdf(null);
    setPdfRenderProgress(null);
    setImages([]);
    setImageNote('');
    setInputError(null);
    setTasks([]);
    setDraftsByChunk({});
    setDrafts([]);
    setSavedSummary(null);
    setRepairProgress(null);
    setReviewFilter('all');
  };

  // Stats for parsing & review
  const totalExtractedSoFar = Object.values(draftsByChunk).reduce(
    (sum, list) => sum + list.length,
    0
  );
  const completedChunks = tasks.filter((t) => t.status === 'done').length;
  const failedChunks = tasks.filter((t) => t.status === 'error').length;
  const runningChunk = tasks.find((t) => t.status === 'running');
  const progressPct =
    tasks.length > 0
      ? Math.round(
          ((completedChunks + failedChunks) / tasks.length) * 100
        )
      : 0;

  const typeCounts = useMemo(() => {
    const counts: Record<QuestionType, number> = {
      single: 0,
      multiple: 0,
      matching: 0,
      fill_blank: 0,
      term: 0,
      short: 0,
      case: 0,
    };
    for (const d of drafts) {
      counts[d.type] = (counts[d.type] ?? 0) + 1;
    }
    return counts;
  }, [drafts]);

  const bodyTextForEstimate = useMemo(() => {
    if (inputMode === 'image' || !rawText.trim()) return '';
    return detectedMaterial.autoKeyCount >= 2 && detectedMaterial.mainText.trim()
      ? detectedMaterial.mainText
      : cleanImportedText(rawText);
  }, [inputMode, rawText, detectedMaterial.autoKeyCount, detectedMaterial.mainText]);

  const estimatedChunkCount = useMemo(() => {
    if (!bodyTextForEstimate) return 0;
    if (importPrefs.chunkSize === 0) return 1;
    return splitTextIntoChunks(bodyTextForEstimate, importPrefs.chunkSize).length;
  }, [bodyTextForEstimate, importPrefs.chunkSize]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-2.5 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="AI 智能导题"
      onClick={() => {
        if (!isParsing) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header with synced AI channel bar */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line bg-surface shrink-0 touch-none space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
                <Sparkles
                  className="w-4 h-4 text-brand-text"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-ink truncate">
                  AI 智能导题
                </h2>
                <p className="text-xs text-ink-3 truncate">
                  粘贴文本、上传文档或识别题目截图，一键生成标准题库
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isParsing) handleStopParse();
                onClose();
              }}
              aria-label="关闭 AI 智能导题"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Synced AI Provider Strip */}
          <div className="px-3 py-2 rounded-xl bg-elevated border border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-ink-3 shrink-0">当前 AI 渠道：</span>
              <span className="font-semibold text-brand-text truncate">
                {channelInfo.channelLabel}
              </span>
              <span aria-hidden="true" className="text-ink-3">
                ·
              </span>
              <span className="font-mono text-ink-2 truncate max-w-[200px]">
                {channelInfo.modelLabel}
              </span>
              {!channelInfo.ready && (
                <span className="text-err-text font-medium shrink-0">
                  （未配置完整）
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenAiSettings}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-brand-text bg-surface border border-brand-border hover:bg-brand-soft rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              切换渠道 / 设置
            </button>
          </div>

          {/* 4-Step Progress Indicator */}
          <ol className="grid grid-cols-4 gap-1.5 text-[11px] sm:text-xs">
            {(
              [
                { id: 'input', label: '1. 输入材料' },
                { id: 'parsing', label: '2. AI 解析' },
                { id: 'review', label: '3. 预览校对' },
                { id: 'save', label: '4. 保存入库' },
              ] as const
            ).map((s, idx) => {
              const stepOrder: ImportStep[] = [
                'input',
                'parsing',
                'review',
                'save',
              ];
              const currIdx = stepOrder.indexOf(step);
              const isCurrent = s.id === step;
              const isPast = idx < currIdx;
              return (
                <li
                  key={s.id}
                  className={`px-2 py-1.5 rounded-lg border text-center font-medium truncate transition-colors ${
                    isCurrent
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : isPast
                      ? 'bg-elevated border-line text-ink-2'
                      : 'bg-surface border-line-soft text-ink-3'
                  }`}
                >
                  {s.label}
                </li>
              );
            })}
          </ol>
        </header>

        {/* Body Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4">
          {/* ================= STEP 1: INPUT ================= */}
          {step === 'input' && (
            <>
              {/* 3 Input Mode Tabs */}
              <div
                role="tablist"
                aria-label="选择材料输入方式"
                className="grid grid-cols-3 gap-1.5 p-1 bg-subtle rounded-xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'text'}
                  onClick={() => {
                    setInputMode('text');
                    setInputError(null);
                  }}
                  className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    inputMode === 'text'
                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">粘贴文本</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'file'}
                  onClick={() => {
                    setInputMode('file');
                    setInputError(null);
                  }}
                  className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    inputMode === 'file'
                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">上传文档</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'image'}
                  onClick={() => {
                    setInputMode('image');
                    setInputError(null);
                  }}
                  className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    inputMode === 'image'
                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    识图导题{images.length > 0 ? ` (${images.length})` : ''}
                  </span>
                </button>
              </div>

              {/* Mode A: Paste Text */}
              {inputMode === 'text' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
                    <span>
                      直接粘贴来自 Word、PDF、网页或群聊的杂乱题干与答案（自动识别题型）
                    </span>
                    <span className="tabular-nums shrink-0">
                      {rawText.length} 字
                      {estimatedChunkCount > 1
                        ? ` · 自动分 ${estimatedChunkCount} 段解析`
                        : ''}
                    </span>
                  </div>
                  <textarea
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    rows={9}
                    placeholder={
                      '示例：\n1. 人体安静状态下，维持动脉血压相对稳定的主要调节机制是（  ）\nA. 化学感受性反射  B. 压力感受性反射  C. 肾素-血管紧张素系统  D. 局部代谢产物调节\n答案：B\n\n2. 药物体内过程包括吸收、____、代谢和____四个环节。\n答案：分布；排泄/消除'
                    }
                    className="w-full p-3.5 text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand leading-relaxed resize-y"
                  />
                </div>
              )}

              {/* Mode B: Upload .pdf / .pptx / .docx / .xlsx / .html / .rtf / .json / .txt */}
              {inputMode === 'file' && (
                <div className="space-y-3">
                  <div
                    onClick={() => docInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setFileDragActive(true);
                    }}
                    onDragLeave={() => setFileDragActive(false)}
                    onDrop={handleDocDrop}
                    className={`p-5 sm:p-6 rounded-xl border-2 border-dashed transition-colors text-center space-y-2.5 cursor-pointer ${
                      fileDragActive
                        ? 'border-brand bg-brand-soft/45'
                        : 'border-line hover:border-brand bg-elevated'
                    }`}
                  >
                    {fileLoading ? (
                      <Loader2
                        className="w-7 h-7 mx-auto text-brand-text animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Upload
                        className="w-7 h-7 mx-auto text-brand-text"
                        aria-hidden="true"
                      />
                    )}
                    <p className="text-sm font-medium text-ink break-words">
                      {uploadedFileName
                        ? `已读取：${uploadedFileName}（点击或拖入新文件替换）`
                        : '点击或拖拽文档至此上传解析'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                      {DOC_FORMAT_TAGS.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 text-[11px] font-medium text-ink-2 bg-surface border border-line-soft rounded-md"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-ink-3 leading-relaxed">
                      纯前端本地提取文字，不上传原始文档，支持直接预览并微调提取内容
                    </p>
                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".txt,.md,.docx,.pdf,.pptx,.xlsx,.xls,.csv,.html,.htm,.rtf,.json"
                      onChange={(e) => void handleDocUpload(e)}
                      className="hidden"
                    />
                  </div>

                  {/* Gentle notice when irregular spreadsheet uploaded */}
                  {uploadedFileKind === 'spreadsheet' && rawText && (
                    <div className="p-3 rounded-xl bg-brand-soft/60 border border-brand-border text-xs text-ink-2 flex flex-wrap items-center justify-between gap-2 leading-relaxed">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <FileSpreadsheet
                          className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          已将表格按行扁平化提取。若您的表格符合标准 12 列格式，可使用「📊 Excel/CSV 模板导题」零 AI 消耗秒导。
                        </span>
                      </div>
                      {onOpenExcelImport && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenExcelImport();
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-brand-text bg-surface border border-brand-border hover:bg-brand-soft rounded-lg shrink-0 cursor-pointer"
                        >
                          前往离线模板导题
                        </button>
                      )}
                    </div>
                  )}

                  {/* Scanned PDF smart fallback banner */}
                  {scannedPdf && (
                    <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/70 space-y-3 text-xs">
                      <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200 leading-relaxed">
                        <AlertTriangle
                          className="w-4 h-4 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="space-y-1 min-w-0">
                          <p className="font-semibold">
                            检测到该 PDF（共 {scannedPdf.pageCount} 页，平均每页仅{' '}
                            {scannedPdf.avgCharsPerPage} 字）疑似图片扫描版 PDF
                          </p>
                          <p className="opacity-90">
                            纯文本提取几乎无文字层。请选择需要识别的页码范围（单次建议 1～{MAX_PDF_RENDER_PAGES_PER_BATCH} 页以防内存溢出），一键渲染为高清图片并自动送入「识图导题」。
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-amber-200/80 dark:border-amber-800/60">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-ink">
                            <span>第</span>
                            <input
                              type="number"
                              min={1}
                              max={scannedPdf.pageCount}
                              value={pdfStartPage}
                              onChange={(e) =>
                                setPdfStartPage(
                                  Math.max(1, Math.min(scannedPdf.pageCount, Number(e.target.value) || 1))
                                )
                              }
                              aria-label="PDF起始页码"
                              className="w-16 h-8 px-2 text-center font-mono text-xs bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                            />
                            <span>页 至 第</span>
                            <input
                              type="number"
                              min={pdfStartPage}
                              max={scannedPdf.pageCount}
                              value={pdfEndPage}
                              onChange={(e) =>
                                setPdfEndPage(
                                  Math.max(pdfStartPage, Math.min(scannedPdf.pageCount, Number(e.target.value) || pdfStartPage))
                                )
                              }
                              aria-label="PDF结束页码"
                              className="w-16 h-8 px-2 text-center font-mono text-xs bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                            />
                            <span>页</span>
                          </label>
                          {pdfEndPage - pdfStartPage + 1 > MAX_PDF_RENDER_PAGES_PER_BATCH && (
                            <span className="text-[11px] text-amber-700 dark:text-amber-300">
                              （将截取前 {MAX_PDF_RENDER_PAGES_PER_BATCH} 页）
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(pdfRenderProgress)}
                          onClick={() => void handleConvertScannedPdfToImages()}
                          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          {pdfRenderProgress ? (
                            <>
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin"
                                aria-hidden="true"
                              />
                              正在渲染第 {pdfRenderProgress.done}/{pdfRenderProgress.total} 页…
                            </>
                          ) : (
                            <>
                              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                              一键渲染选定页码转为图片 → 自动送入「识图导题」
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {rawText && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-ink-3">
                        <span>已提取文本预览（可直接微调）</span>
                        <span className="tabular-nums">
                          {rawText.length} 字
                          {estimatedChunkCount > 1
                            ? ` · 自动分 ${estimatedChunkCount} 段`
                            : ''}
                        </span>
                      </div>
                      <textarea
                        value={rawText}
                        onChange={(e) => setRawText(e.target.value)}
                        rows={7}
                        className="w-full p-3 text-xs sm:text-sm text-ink bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand leading-relaxed"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Mode C: Vision Image Import */}
              {inputMode === 'image' && (
                <div className="space-y-3">
                  <div
                    onClick={() => imgInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setImageDragActive(true);
                    }}
                    onDragLeave={() => setImageDragActive(false)}
                    onDrop={handleImageDrop}
                    className={`p-5 rounded-xl border-2 border-dashed transition-colors text-center space-y-2 cursor-pointer ${
                      imageDragActive
                        ? 'border-brand bg-brand-soft/45'
                        : 'border-line hover:border-brand bg-elevated'
                    }`}
                  >
                    <ImageIcon
                      className="w-7 h-7 mx-auto text-brand-text"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium text-ink">
                      点击、拖入多张题目截图，或按{' '}
                      <kbd className="px-1.5 py-0.5 text-xs font-mono bg-surface border border-line rounded">
                        Ctrl+V
                      </kbd>{' '}
                      粘贴截图
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {['.png', '.jpg / .jpeg', '.webp', '.bmp'].map((fmt) => (
                        <span
                          key={fmt}
                          className="px-2 py-0.5 text-[11px] font-medium text-ink-2 bg-surface border border-line-soft rounded-md"
                        >
                          {fmt}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-ink-3 leading-relaxed">
                      最多 {MAX_IMAGES} 张，本地自动高清压缩后逐张独立识别防超时，失败可单张重试
                    </p>
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.bmp,image/png,image/jpeg,image/webp,image/bmp"
                      multiple
                      onChange={handleImagePickerChange}
                      className="hidden"
                    />
                  </div>

                  {images.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {images.map((img, i) => (
                        <div
                          key={img.id}
                          className="relative group rounded-xl border border-line bg-elevated overflow-hidden"
                        >
                          <img
                            src={img.previewUrl}
                            alt={`待识别题目截图 ${i + 1}`}
                            className="w-full h-28 object-cover"
                          />
                          <div className="px-2 py-1 text-[11px] text-ink-3 flex items-center justify-between gap-1 bg-surface border-t border-line-soft">
                            <span className="truncate">图 {i + 1}</span>
                            <span className="tabular-nums shrink-0">
                              {img.sizeKB} KB
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setImages((prev) =>
                                prev.filter((item) => item.id !== img.id)
                              )
                            }
                            aria-label={`移除第 ${i + 1} 张图片`}
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-err-solid transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor="ai-import-image-note"
                      className="block text-xs font-medium text-ink-2"
                    >
                      补充说明（选填，例如：截图中的答案在右下角 / 全部按单选题处理）
                    </label>
                    <input
                      id="ai-import-image-note"
                      type="text"
                      value={imageNote}
                      onChange={(e) => setImageNote(e.target.value)}
                      placeholder="留空则直接识别图片中的全部题目、选项、公式与答案"
                      className="w-full h-9 px-3 text-xs sm:text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>
              )}

              {/* Auto-detected Trailing Answer Hint + Optional Collapsible Answer Sheet */}
              <div className="rounded-xl bg-elevated border border-line-soft overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAnswerBox((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-left hover:bg-subtle/60 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-medium text-ink">
                      单独粘贴参考答案区（选填）
                    </span>
                    {detectedMaterial.combinedCount > 0 && (
                      <span className="text-[11px] font-medium text-ok-text tabular-nums">
                        ✓ 已识别可回填答案 {detectedMaterial.combinedCount} 题
                        {detectedMaterial.autoKeyCount > 0 &&
                        detectedMaterial.manualKeyCount === 0
                          ? '（文末自动剥离）'
                          : ''}
                      </span>
                    )}
                  </div>
                  <span className="text-ink-3 inline-flex items-center gap-1 shrink-0">
                    {showAnswerBox ? (
                      <>
                        收起
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        展开
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </>
                    )}
                  </span>
                </button>
                {showAnswerBox && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-line-soft space-y-1.5">
                    <p className="text-[11px] text-ink-3 leading-relaxed">
                      若题干与答案分开在不同位置（如 1-5 ABCDA、6. C、7. A B 及解析），可贴入此处按题号自动回填绑定到对应题目。
                    </p>
                    <textarea
                      value={manualAnswerText}
                      onChange={(e) => setManualAnswerText(e.target.value)}
                      rows={4}
                      placeholder={'例如：\n1-5 A B C D A\n6. C  7. AB（多选）\n8. 参考答案：样本量估算需确定检验水准 α 与检验效能 1-β。'}
                      className="w-full p-2.5 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand leading-relaxed resize-y"
                    />
                  </div>
                )}
              </div>

              {/* Extraction Controls */}
              <div className="space-y-3 pt-2 border-t border-line-soft">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-elevated border border-line-soft flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs sm:text-sm font-medium text-ink">
                        缺失选项或解析时允许 AI 按学科规范补全
                      </p>
                      <p className="text-[11px] text-ink-3 leading-relaxed">
                        默认关闭（严格仅提取原文）；开启后自动补齐缺失项并标「AI补全」
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={allowAiCompletion}
                      onChange={(e) => setAllowAiCompletion(e.target.checked)}
                      aria-label="缺失选项或解析时允许 AI 按学科规范补全"
                      className="mt-1 w-4 h-4 accent-[var(--color-brand)] rounded cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-elevated border border-line-soft space-y-1.5">
                    <label
                      htmlFor="ai-import-fixed-chapter"
                      className="block text-xs sm:text-sm font-medium text-ink"
                    >
                      统一指定章节（选填）
                    </label>
                    <input
                      id="ai-import-fixed-chapter"
                      type="text"
                      value={fixedChapter}
                      onChange={(e) => setFixedChapter(e.target.value)}
                      maxLength={48}
                      placeholder="留空则由 AI 自动归纳章节"
                      className="w-full h-8 px-2.5 text-xs sm:text-sm text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                {/* Streaming, Chunk Size & Output Limit Controls */}
                <div
                  data-testid="ai-import-advanced-prefs"
                  className="p-3 rounded-xl bg-elevated border border-line-soft space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs sm:text-sm font-medium text-ink flex items-center gap-1.5">
                        <Zap
                          className="w-3.5 h-3.5 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                        <span>流式提取</span>
                      </p>
                      <p className="text-[11px] text-ink-3 leading-relaxed">
                        实时边生成边接收，避免长文本 60 秒超时，少数不支持流式的自定义中转可关闭
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={importPrefs.streamEnabled}
                      onChange={(e) =>
                        updateImportPrefs({ streamEnabled: e.target.checked })
                      }
                      aria-label="流式提取"
                      data-testid="ai-import-stream-toggle"
                      className="mt-1 w-4 h-4 accent-[var(--color-brand)] rounded cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-line-soft/70">
                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-ink-2">
                        单段长度
                      </span>
                      <div
                        role="group"
                        aria-label="单段长度"
                        className="flex flex-wrap gap-1"
                      >
                        {CHUNK_SIZE_OPTIONS.map((opt) => {
                          const active = importPrefs.chunkSize === opt.value;
                          return (
                            <button
                              key={String(opt.value)}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                updateImportPrefs({ chunkSize: opt.value })
                              }
                              className={`px-2 py-1 text-[11px] rounded-lg border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                  : 'bg-surface border-line-soft text-ink-2 hover:text-ink hover:border-line'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-ink-2">
                        输出上限
                      </span>
                      <div
                        role="group"
                        aria-label="输出上限"
                        className="flex flex-wrap gap-1"
                      >
                        {OUTPUT_TOKEN_OPTIONS.map((opt) => {
                          const active = importPrefs.maxOutputTokens === opt.value;
                          return (
                            <button
                              key={String(opt.value)}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                updateImportPrefs({
                                  maxOutputTokens: opt.value,
                                })
                              }
                              className={`px-2 py-1 text-[11px] rounded-lg border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                  : 'bg-surface border-line-soft text-ink-2 hover:text-ink hover:border-line'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {importPrefs.chunkSize === 0 &&
                    bodyTextForEstimate.length > 18000 && (
                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-1.5 leading-relaxed">
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          当前正文共 {bodyTextForEstimate.length.toLocaleString()} 字，选择「整篇不拆」可能触发单次模型输出上限；建议切换为「标准 (3500字)」或「大段 (6000字)」分段提取更稳妥。
                        </span>
                      </div>
                    )}
                </div>
              </div>

              {inputError && (
                <div className="p-3 rounded-xl bg-err-bg border border-err-border text-xs text-err-text flex items-start gap-2 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{inputError}</span>
                </div>
              )}
            </>
          )}

          {/* ================= STEP 2: PARSING PROGRESS ================= */}
          {step === 'parsing' && (
            <div className="space-y-4">
              <div className="p-4 sm:p-5 rounded-xl bg-elevated border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    {isParsing ? (
                      <Loader2
                        className="w-4 h-4 text-brand-text animate-spin shrink-0"
                        aria-hidden="true"
                      />
                    ) : failedChunks > 0 ? (
                      <AlertCircle
                        className="w-4 h-4 text-err-text shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check
                        className="w-4 h-4 text-ok-text shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isParsing && runningChunk
                        ? `正在解析第 ${runningChunk.index + 1}/${tasks.length} 段，已提取 ${totalExtractedSoFar} 题`
                        : stoppedByUser
                        ? `已停止解析（已完成 ${completedChunks}/${tasks.length} 段，共提取 ${totalExtractedSoFar} 题）`
                        : failedChunks > 0
                        ? `解析完成，有 ${failedChunks} 个分段失败，已提取 ${totalExtractedSoFar} 题`
                        : `全部 ${tasks.length} 段解析完成，共提取 ${totalExtractedSoFar} 题`}
                    </span>
                  </div>

                  <span className="text-xs font-mono font-semibold text-brand-text tabular-nums">
                    {progressPct}%
                  </span>
                </div>

                <div className="h-2 rounded-full bg-subtle overflow-hidden">
                  <div
                    className="h-full bg-brand transition-all duration-300"
                    style={{ width: `${Math.max(progressPct, isParsing ? 8 : 0)}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isParsing ? (
                    <button
                      type="button"
                      onClick={handleStopParse}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                      停止解析
                    </button>
                  ) : (
                    <>
                      {tasks.some(
                        (t) => t.status === 'error' || t.status === 'pending'
                      ) && (
                        <button
                          type="button"
                          onClick={handleRetryFailedChunks}
                          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          重试失败 / 未完成分段
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStep('input')}
                        className="h-8 px-3 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                      >
                        返回修改材料
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Chunk Status List */}
              <div className="space-y-2">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-3 rounded-xl bg-surface border border-line flex flex-col gap-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        {task.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-medium tabular-nums ${
                            task.status === 'done'
                              ? task.extractedCount === 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-ok-text'
                              : task.status === 'error'
                              ? 'text-err-text'
                              : task.status === 'running'
                              ? 'text-brand-text'
                              : 'text-ink-3'
                          }`}
                        >
                          {task.status === 'done'
                            ? `完成 · 提取 ${task.extractedCount} 题`
                            : task.status === 'error'
                            ? '解析失败'
                            : task.status === 'running'
                            ? task.streamedChars && task.streamedChars > 0
                              ? `流式提取中 · 已收 ${task.streamedChars.toLocaleString()} 字${
                                  task.estimatedItems && task.estimatedItems > 0
                                    ? ` · 约 ${task.estimatedItems} 题`
                                    : ''
                                }…`
                              : importPrefs.streamEnabled
                              ? '流式连接中…'
                              : 'AI 解析中…'
                            : '等待中'}
                        </span>
                        {!isParsing &&
                          (task.status === 'error' ||
                            (task.status === 'done' &&
                              task.extractedCount === 0)) && (
                            <button
                              type="button"
                              onClick={() =>
                                void runChunkTasks(
                                  tasks,
                                  [task.index],
                                  draftsByChunk,
                                  activeAnswerKeyMap
                                )
                              }
                              className="px-2 py-0.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border rounded hover:opacity-90 cursor-pointer"
                            >
                              重试
                            </button>
                          )}
                      </div>
                    </div>
                    {task.error && (
                      <p className="text-err-text bg-err-bg border border-err-border rounded-lg px-2.5 py-1.5 leading-relaxed">
                        {task.error}
                      </p>
                    )}
                    {task.warning && !task.error && (
                      <div className="text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 leading-relaxed">
                        <span className="flex-1 min-w-0">{task.warning}</span>
                        {task.truncated &&
                          task.images.length === 0 &&
                          task.textChunk.trim().length >= 160 && (
                            <button
                              type="button"
                              disabled={isParsing}
                              onClick={() => handleSplitHalfRetry(task.index)}
                              data-testid={`ai-import-split-half-${task.index}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-100 bg-amber-200/75 dark:bg-amber-800/70 hover:bg-amber-200 dark:hover:bg-amber-700/80 disabled:opacity-50 border border-amber-300 dark:border-amber-600 rounded-md transition-colors cursor-pointer shrink-0"
                            >
                              <Scissors
                                className="w-3 h-3"
                                aria-hidden="true"
                              />
                              拆半重试本段
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= STEP 3: PREVIEW & PROOFREAD ================= */}
          {step === 'review' && (
            <div className="space-y-4">
              {/* Quality Gate Summary & Action Banner */}
              <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                    <span className="font-semibold text-ink">
                      共识别 {reviewAudit.totalCount} 题
                    </span>
                    <span className="text-ok-text font-medium">
                      ✓ {reviewAudit.passedCount} 题通过
                    </span>
                    {reviewAudit.errorCount > 0 ? (
                      <span className="text-err-text font-semibold">
                        ✕ {reviewAudit.errorCount} 题异常待修
                      </span>
                    ) : (
                      <span className="text-ok-text">0 题异常</span>
                    )}
                    {reviewAudit.warningOnlyCount > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        · {reviewAudit.warningOnlyCount} 题轻度提示（不阻断入库）
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('input')}
                    className="text-brand-text font-medium hover:underline cursor-pointer"
                  >
                    重新输入材料
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-soft">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReviewFilter('all')}
                      className={`h-7 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        reviewFilter === 'all'
                          ? 'bg-brand-soft border-brand-border text-brand-text'
                          : 'bg-surface border-line text-ink-2 hover:bg-subtle'
                      }`}
                    >
                      全部 ({drafts.length})
                    </button>
                    {reviewAudit.errorCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setReviewFilter('issues')}
                        className={`h-7 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          reviewFilter === 'issues'
                            ? 'bg-err-bg border-err-border text-err-text'
                            : 'bg-surface border-line text-err-text hover:bg-err-bg/60'
                        }`}
                      >
                        只看异常题 ({reviewAudit.errorCount})
                      </button>
                    )}
                    <span className="text-ink-3 hidden sm:inline ml-1 tabular-nums">
                      单选 {typeCounts.single} · 多选 {typeCounts.multiple} · 配伍{' '}
                      {typeCounts.matching} · 填空{' '}
                      {typeCounts.fill_blank} · 名词 {typeCounts.term} · 简答{' '}
                      {typeCounts.short} · 计算 {typeCounts.case}
                    </span>
                  </div>

                  {reviewAudit.errorCount > 0 && (
                    <div className="flex items-center gap-2">
                      {isRepairingIssues ? (
                        <button
                          type="button"
                          onClick={() => repairAbortRef.current?.abort()}
                          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg cursor-pointer"
                        >
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          停止修复 ({repairProgress?.done ?? 0}/{repairProgress?.total ?? 0})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRepairFlaggedDrafts()}
                          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          AI 一键定向修复这 {reviewAudit.errorCount} 道异常题
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {repairProgress && (repairProgress.notice || repairProgress.error) && (
                  <p
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] leading-relaxed ${
                      repairProgress.error
                        ? 'bg-err-bg border-err-border text-err-text'
                        : 'bg-ok-bg border-ok-border text-ok-text'
                    }`}
                  >
                    {repairProgress.error || repairProgress.notice}
                  </p>
                )}
              </div>

              {drafts.length === 0 ? (
                <div className="p-8 rounded-xl bg-elevated border border-line text-center space-y-2">
                  <p className="text-sm font-medium text-ink">
                    预览列表已清空或未提取到题目
                  </p>
                  <button
                    type="button"
                    onClick={() => setStep('input')}
                    className="px-4 py-2 text-xs font-medium text-white bg-brand rounded-lg cursor-pointer"
                  >
                    返回重新导题
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {drafts.map((draft, idx) => {
                    const report = reviewAudit.reportsById[draft.id];
                    const hasErr = Boolean(report?.hasError);
                    if (reviewFilter === 'issues' && !hasErr) return null;

                    const isExpanded = expandedDraftId === draft.id;
                    const isObj =
                      draft.type === 'single' || draft.type === 'multiple';
                    const isMatching = draft.type === 'matching';
                    const isFill = draft.type === 'fill_blank';

                    return (
                      <article
                        key={draft.id}
                        className={`rounded-xl border overflow-hidden transition-colors ${
                          hasErr
                            ? 'bg-err-bg/20 border-err-border'
                            : 'bg-elevated border-line'
                        }`}
                      >
                        <div className="p-3.5 flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3 tabular-nums">
                              <span className="font-mono font-semibold text-ink-2">
                                #{idx + 1}
                                {draft.sourceNumber ? ` (原题${draft.sourceNumber})` : ''}
                              </span>
                              <span className="font-medium text-brand-text">
                                {getQuestionTypeLabel(draft.type)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-ink-2">
                                {draft.chapterLabel}
                              </span>
                              {draft.aiCompleted && (
                                <span className="px-1.5 py-0.5 rounded bg-brand-soft border border-brand-border text-brand-text font-medium">
                                  AI补全
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-medium text-ink leading-relaxed whitespace-pre-line">
                              {draft.stem}
                            </p>
                            {report && report.issues.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {report.issues.map((iss, issIdx) => (
                                  <span
                                    key={`${iss.code}-${issIdx}`}
                                    title={iss.message}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                                      iss.severity === 'error'
                                        ? 'bg-err-bg border-err-border text-err-text'
                                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    {iss.severity === 'error' ? '✕' : '!'} {iss.label}
                                  </span>
                                ))}
                              </div>
                            )}
                            {!isExpanded && (
                              <p className="text-xs text-ink-3 truncate">
                                标准答案：{draft.answerSummary || '（缺失，建议修复）'}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDraftId(isExpanded ? null : draft.id)
                              }
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                            >
                              {isExpanded ? (
                                <>
                                  收起
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                </>
                              ) : (
                                <>
                                  校对编辑
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDraft(draft.id)}
                              aria-label={`删除第 ${idx + 1} 题`}
                              className="w-8 h-8 flex items-center justify-center text-ink-3 hover:text-err-text hover:bg-surface rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Expanded Inline Editor */}
                        {isExpanded && (
                          <div className="px-3.5 pb-4 pt-3 border-t border-line-soft bg-surface space-y-3 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="block font-medium text-ink-2">
                                  题型
                                </label>
                                <select
                                  value={draft.type}
                                  onChange={(e) => {
                                    const nextType = e.target.value as QuestionType;
                                    updateDraft(draft.id, (prev) => {
                                      const nextObj =
                                        nextType === 'single' ||
                                        nextType === 'multiple';
                                      const nextMatch = nextType === 'matching';
                                      const nextFill = nextType === 'fill_blank';
                                      const nextAnswers = nextFill
                                        ? prev.answers && prev.answers.length > 0
                                          ? prev.answers
                                          : [[prev.answerSummary || '']]
                                        : undefined;
                                      const nextOptions =
                                        (nextObj || nextMatch) &&
                                        prev.options.length === 0
                                          ? [
                                              { key: 'A', text: '' },
                                              { key: 'B', text: '' },
                                              { key: 'C', text: '' },
                                              { key: 'D', text: '' },
                                              ...(nextMatch
                                                ? [{ key: 'E', text: '' }]
                                                : []),
                                            ]
                                          : nextObj || nextMatch
                                          ? prev.options
                                          : [];
                                      const nextSubs = nextMatch
                                        ? prev.subQuestions &&
                                          prev.subQuestions.length >= 2
                                          ? prev.subQuestions
                                          : [
                                              { id: 'sub-1', stem: '', answer: 'A' },
                                              { id: 'sub-2', stem: '', answer: 'B' },
                                            ]
                                        : undefined;
                                      return {
                                        ...prev,
                                        type: nextType,
                                        options: nextOptions,
                                        subQuestions: nextSubs,
                                        correctAnswers: nextMatch
                                          ? (nextSubs ?? []).map((s) => s.answer)
                                          : nextType === 'single'
                                          ? prev.correctAnswers.slice(0, 1)
                                          : nextObj
                                          ? prev.correctAnswers
                                          : [],
                                        answers: nextAnswers,
                                        answerSummary: nextMatch
                                          ? formatMatchingAnswerSummary(
                                              nextSubs ?? []
                                            )
                                          : prev.answerSummary,
                                      };
                                    });
                                  }}
                                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                                >
                                  <option value="single">单选题</option>
                                  <option value="multiple">多选题</option>
                                  <option value="matching">配伍题</option>
                                  <option value="fill_blank">填空题</option>
                                  <option value="term">名词解释</option>
                                  <option value="short">简答题</option>
                                  <option value="case">综合计算</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="block font-medium text-ink-2">
                                  所属章节
                                </label>
                                <input
                                  type="text"
                                  value={draft.chapterLabel}
                                  onChange={(e) =>
                                    updateDraft(draft.id, (prev) => ({
                                      ...prev,
                                      chapterLabel: e.target.value,
                                    }))
                                  }
                                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="block font-medium text-ink-2">
                                题干
                              </label>
                              <textarea
                                value={draft.stem}
                                onChange={(e) =>
                                  updateDraft(draft.id, (prev) => ({
                                    ...prev,
                                    stem: e.target.value,
                                  }))
                                }
                                rows={3}
                                className="w-full p-2.5 text-xs sm:text-sm text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                              />
                            </div>

                            {/* Options editor for objective questions */}
                            {isObj && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-ink-2">
                                    选项（点击左侧字母标为正确答案）
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDraft(draft.id, (prev) => {
                                        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
                                        const nextKey =
                                          letters[prev.options.length] ??
                                          String(prev.options.length + 1);
                                        return {
                                          ...prev,
                                          options: [
                                            ...prev.options,
                                            { key: nextKey, text: '' },
                                          ],
                                        };
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                    添加选项
                                  </button>
                                </div>
                                <div className="space-y-1.5">
                                  {draft.options.map((opt, optIdx) => {
                                    const isCorrect = draft.correctAnswers.includes(
                                      opt.key
                                    );
                                    return (
                                      <div
                                        key={`${opt.key}-${optIdx}`}
                                        className="flex items-center gap-2"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateDraft(draft.id, (prev) => {
                                              let nextAnswers: string[];
                                              if (prev.type === 'single') {
                                                nextAnswers = [opt.key];
                                              } else {
                                                nextAnswers =
                                                  prev.correctAnswers.includes(opt.key)
                                                    ? prev.correctAnswers.filter(
                                                        (k) => k !== opt.key
                                                      )
                                                    : [...prev.correctAnswers, opt.key].sort();
                                              }
                                              return {
                                                ...prev,
                                                correctAnswers: nextAnswers,
                                                answerSummary:
                                                  nextAnswers.join('、') ||
                                                  prev.answerSummary,
                                              };
                                            })
                                          }
                                          title={
                                            isCorrect
                                              ? '当前为正确选项'
                                              : '设为正确选项'
                                          }
                                          className={`w-8 h-8 rounded-lg border text-xs font-mono font-semibold shrink-0 cursor-pointer transition-colors ${
                                            isCorrect
                                              ? 'bg-ok-solid border-ok-solid text-white'
                                              : 'bg-elevated border-line text-ink-2 hover:border-brand'
                                          }`}
                                        >
                                          {opt.key}
                                        </button>
                                        <input
                                          type="text"
                                          value={opt.text}
                                          onChange={(e) =>
                                            updateDraft(draft.id, (prev) => ({
                                              ...prev,
                                              options: prev.options.map((o, j) =>
                                                j === optIdx
                                                  ? { ...o, text: e.target.value }
                                                  : o
                                              ),
                                            }))
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                        {draft.options.length > 2 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateDraft(draft.id, (prev) => ({
                                                ...prev,
                                                options: prev.options.filter(
                                                  (_, j) => j !== optIdx
                                                ),
                                                correctAnswers:
                                                  prev.correctAnswers.filter(
                                                    (k) => k !== opt.key
                                                  ),
                                              }))
                                            }
                                            aria-label={`删除选项 ${opt.key}`}
                                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* B1 Matching shared options + subQuestions editor */}
                            {isMatching && (
                              <div className="space-y-3">
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-ink-2">
                                      共用备选答案（A–E）
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDraft(draft.id, (prev) => {
                                          const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
                                          const nextKey =
                                            letters[prev.options.length] ??
                                            String(prev.options.length + 1);
                                          return {
                                            ...prev,
                                            options: [
                                              ...prev.options,
                                              { key: nextKey, text: '' },
                                            ],
                                          };
                                        })
                                      }
                                      className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" aria-hidden="true" />
                                      添加备选项
                                    </button>
                                  </div>
                                  <div className="space-y-1.5">
                                    {draft.options.map((opt, optIdx) => (
                                      <div
                                        key={`${opt.key}-${optIdx}`}
                                        className="flex items-center gap-2"
                                      >
                                        <span className="w-8 h-8 rounded-lg border border-line bg-elevated text-ink-2 text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                                          {opt.key}
                                        </span>
                                        <input
                                          type="text"
                                          value={opt.text}
                                          onChange={(e) =>
                                            updateDraft(draft.id, (prev) => ({
                                              ...prev,
                                              options: prev.options.map((o, j) =>
                                                j === optIdx
                                                  ? { ...o, text: e.target.value }
                                                  : o
                                              ),
                                            }))
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                        {draft.options.length > 2 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateDraft(draft.id, (prev) => ({
                                                ...prev,
                                                options: prev.options.filter(
                                                  (_, j) => j !== optIdx
                                                ),
                                              }))
                                            }
                                            aria-label={`删除备选项 ${opt.key}`}
                                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-ink-2">
                                      配伍小题及对应字母（允许重复选择同一备选项）
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDraft(draft.id, (prev) => {
                                          const curr = prev.subQuestions ?? [];
                                          const nextSubs = [
                                            ...curr,
                                            {
                                              id: `sub-${curr.length + 1}`,
                                              stem: '',
                                              answer: prev.options[0]?.key ?? 'A',
                                            },
                                          ];
                                          return {
                                            ...prev,
                                            subQuestions: nextSubs,
                                            correctAnswers: nextSubs.map(
                                              (s) => s.answer
                                            ),
                                            answerSummary:
                                              formatMatchingAnswerSummary(nextSubs),
                                          };
                                        })
                                      }
                                      className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" aria-hidden="true" />
                                      添加小题
                                    </button>
                                  </div>
                                  <div className="space-y-1.5">
                                    {(draft.subQuestions ?? []).map((sq, sqIdx) => (
                                      <div
                                        key={sq.id || sqIdx}
                                        className="flex items-center gap-2"
                                      >
                                        <span className="px-2 py-1 rounded-md bg-brand-soft border border-brand-border text-brand-text font-mono font-semibold text-[11px] shrink-0">
                                          ({sqIdx + 1})
                                        </span>
                                        <input
                                          type="text"
                                          value={sq.stem}
                                          placeholder="输入配伍小题干"
                                          onChange={(e) =>
                                            updateDraft(draft.id, (prev) => ({
                                              ...prev,
                                              subQuestions: (
                                                prev.subQuestions ?? []
                                              ).map((s, j) =>
                                                j === sqIdx
                                                  ? { ...s, stem: e.target.value }
                                                  : s
                                              ),
                                            }))
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                        <select
                                          value={sq.answer}
                                          onChange={(e) =>
                                            updateDraft(draft.id, (prev) => {
                                              const nextSubs = (
                                                prev.subQuestions ?? []
                                              ).map((s, j) =>
                                                j === sqIdx
                                                  ? { ...s, answer: e.target.value }
                                                  : s
                                              );
                                              return {
                                                ...prev,
                                                subQuestions: nextSubs,
                                                correctAnswers: nextSubs.map(
                                                  (s) => s.answer
                                                ),
                                                answerSummary:
                                                  formatMatchingAnswerSummary(
                                                    nextSubs
                                                  ),
                                              };
                                            })
                                          }
                                          className="w-16 h-8 px-1.5 text-xs font-mono font-semibold text-ink bg-elevated border border-line rounded-lg cursor-pointer"
                                        >
                                          {draft.options.map((o) => (
                                            <option key={o.key} value={o.key}>
                                              {o.key}
                                            </option>
                                          ))}
                                        </select>
                                        {(draft.subQuestions?.length ?? 0) > 2 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateDraft(draft.id, (prev) => {
                                                const nextSubs = (
                                                  prev.subQuestions ?? []
                                                ).filter((_, j) => j !== sqIdx);
                                                return {
                                                  ...prev,
                                                  subQuestions: nextSubs,
                                                  correctAnswers: nextSubs.map(
                                                    (s) => s.answer
                                                  ),
                                                  answerSummary:
                                                    formatMatchingAnswerSummary(
                                                      nextSubs
                                                    ),
                                                };
                                              })
                                            }
                                            aria-label={`删除第 ${sqIdx + 1} 小题`}
                                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Fill-in-the-blank answers editor */}
                            {isFill && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-ink-2">
                                    各空标准答案（同义答案可用 / 分隔，题干空位建议用 ____ 标记）
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDraft(draft.id, (prev) => {
                                        const curr = prev.answers?.length
                                          ? prev.answers
                                          : [['']];
                                        return {
                                          ...prev,
                                          answers: [...curr, ['']],
                                        };
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer shrink-0"
                                  >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                    添加空位
                                  </button>
                                </div>
                                <div className="space-y-1.5">
                                  {(draft.answers?.length ? draft.answers : [['']]).map(
                                    (synList, blankIdx, arr) => (
                                      <div
                                        key={blankIdx}
                                        className="flex items-center gap-2"
                                      >
                                        <span className="px-2 py-1 rounded-md bg-brand-soft border border-brand-border text-brand-text font-mono font-semibold text-[11px] shrink-0">
                                          第{blankIdx + 1}空
                                        </span>
                                        <input
                                          type="text"
                                          value={synList.join(' / ')}
                                          placeholder="输入标准答案（如：排泄 / 消除）"
                                          onChange={(e) => {
                                            const parsedSyns = e.target.value
                                              .split(/[/|｜]/)
                                              .map((s) => s.trim())
                                              .filter(Boolean);
                                            updateDraft(draft.id, (prev) => {
                                              const base = prev.answers?.length
                                                ? [...prev.answers]
                                                : [['']];
                                              base[blankIdx] =
                                                parsedSyns.length > 0
                                                  ? parsedSyns
                                                  : [e.target.value];
                                              const summary = base
                                                .map((s, i) =>
                                                  base.length > 1
                                                    ? `(${i + 1}) ${s
                                                        .filter(Boolean)
                                                        .join(' / ')}`
                                                    : s
                                                        .filter(Boolean)
                                                        .join(' / ')
                                                )
                                                .join('；');
                                              return {
                                                ...prev,
                                                answers: base,
                                                answerSummary: summary,
                                              };
                                            });
                                          }}
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                        {arr.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateDraft(draft.id, (prev) => {
                                                const next = (
                                                  prev.answers ?? []
                                                ).filter((_, j) => j !== blankIdx);
                                                return {
                                                  ...prev,
                                                  answers: next.length
                                                    ? next
                                                    : [['']],
                                                };
                                              })
                                            }
                                            aria-label={`删除第 ${blankIdx + 1} 空`}
                                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                                          >
                                            <X
                                              className="w-3.5 h-3.5"
                                              aria-hidden="true"
                                            />
                                          </button>
                                        )}
                                      </div>
                                    )
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="space-y-1">
                              <label className="block font-medium text-ink-2">
                                标准答案摘要
                              </label>
                              <input
                                type="text"
                                value={draft.answerSummary}
                                onChange={(e) =>
                                  updateDraft(draft.id, (prev) => ({
                                    ...prev,
                                    answerSummary: e.target.value,
                                  }))
                                }
                                className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block font-medium text-ink-2">
                                详细解析
                              </label>
                              <textarea
                                value={draft.explanation}
                                onChange={(e) =>
                                  updateDraft(draft.id, (prev) => ({
                                    ...prev,
                                    explanation: e.target.value,
                                  }))
                                }
                                rows={3}
                                placeholder="选填，可留空"
                                className="w-full p-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="block font-medium text-ink-2">
                                  核心考点
                                </label>
                                <input
                                  type="text"
                                  value={draft.keyPoint}
                                  onChange={(e) =>
                                    updateDraft(draft.id, (prev) => ({
                                      ...prev,
                                      keyPoint: e.target.value,
                                    }))
                                  }
                                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block font-medium text-ink-2">
                                  易错提醒（选填）
                                </label>
                                <input
                                  type="text"
                                  value={draft.pitfall ?? ''}
                                  onChange={(e) =>
                                    updateDraft(draft.id, (prev) => ({
                                      ...prev,
                                      pitfall: e.target.value || undefined,
                                    }))
                                  }
                                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= STEP 4: SAVE INTO BANK ================= */}
          {step === 'save' && (
            <div className="space-y-4">
              {savedSummary ? (
                <div className="p-6 rounded-xl bg-ok-bg border border-ok-border text-center space-y-3">
                  <div className="w-11 h-11 rounded-full bg-ok-solid text-white mx-auto flex items-center justify-center">
                    <Check className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-ink">
                    已成功入库 {savedSummary.addedCount} 道题目
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-2">
                    目标题库：「{savedSummary.bankName}」
                    {savedSummary.duplicateSkipped > 0
                      ? `（已自动去重跳过 ${savedSummary.duplicateSkipped} 道重复题干）`
                      : ''}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={handleResetWizard}
                      className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                    >
                      继续导入下一批
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-9 px-4 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                    >
                      完成关闭
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-xl bg-elevated border border-line space-y-1">
                    <p className="text-sm font-semibold text-ink">
                      准备入库 {drafts.length} 道校对完成的题目
                    </p>
                    <p className="text-xs text-ink-3 tabular-nums">
                      单选 {typeCounts.single} · 多选 {typeCounts.multiple} · 配伍{' '}
                      {typeCounts.matching} · 填空{' '}
                      {typeCounts.fill_blank} · 名词解释 {typeCounts.term} · 简答{' '}
                      {typeCounts.short} · 综合计算 {typeCounts.case}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSaveMode('new')}
                      className={`p-4 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                        saveMode === 'new'
                          ? 'bg-brand-soft border-brand-border'
                          : 'bg-elevated border-line hover:border-brand-border'
                      }`}
                    >
                      <p className="text-sm font-semibold text-ink">
                        保存为全新独立题库
                      </p>
                      <p className="text-xs text-ink-3">
                        拥有独立的做题进度、错题本、收藏与模拟测验记录
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={customBanks.length === 0}
                      onClick={() => setSaveMode('append')}
                      className={`p-4 rounded-xl border text-left transition-colors space-y-1 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                        saveMode === 'append'
                          ? 'bg-brand-soft border-brand-border'
                          : 'bg-elevated border-line hover:border-brand-border'
                      }`}
                    >
                      <p className="text-sm font-semibold text-ink">
                        追加到已有自定义题库
                      </p>
                      <p className="text-xs text-ink-3">
                        {customBanks.length > 0
                          ? `已有 ${customBanks.length} 个自定义题库可供追加`
                          : '暂无自定义题库，请先新建一个'}
                      </p>
                    </button>
                  </div>

                  {saveMode === 'new' ? (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="new-bank-name-input"
                        className="block text-xs sm:text-sm font-medium text-ink-2"
                      >
                        新题库名称
                      </label>
                      <input
                        id="new-bank-name-input"
                        type="text"
                        value={newBankName}
                        onChange={(e) => setNewBankName(e.target.value)}
                        maxLength={60}
                        placeholder="例如：内科学期末高频题库 / 病理学错题冲刺"
                        className="w-full h-10 px-3.5 text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="append-bank-select"
                        className="block text-xs sm:text-sm font-medium text-ink-2"
                      >
                        选择要追加的目标自定义题库
                      </label>
                      <select
                        id="append-bank-select"
                        value={appendTargetId}
                        onChange={(e) => {
                          setAppendTargetId(e.target.value);
                          setInputError(null);
                        }}
                        className="w-full h-10 px-3 text-sm text-ink bg-elevated border border-line rounded-xl focus:outline-none focus:border-brand cursor-pointer"
                      >
                        {customBanks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}（现有 {b.questions.length} 题）
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {inputError && (
                    <div className="p-3 rounded-xl bg-err-bg border border-err-border text-xs text-err-text flex items-start gap-2 leading-relaxed">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{inputError}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation Bar */}
        <footer className="px-4 sm:px-6 py-3.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          {step === 'input' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleStartParse}
                className="inline-flex items-center gap-1.5 h-10 px-5 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                开始 AI 解析
              </button>
            </>
          )}

          {step === 'parsing' && (
            <>
              <span className="text-xs text-ink-3">
                {isParsing
                  ? '正在分批解析中，可随时停止并查看已提取题目'
                  : '点击右侧按钮进入预览校对与在线编辑'}
              </span>
              <button
                type="button"
                disabled={isParsing || totalExtractedSoFar === 0}
                onClick={handleEnterReview}
                className="h-10 px-5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
              >
                进入预览校对（{totalExtractedSoFar} 题）
              </button>
            </>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                onClick={() => setStep('parsing')}
                className="h-9 px-3.5 text-xs sm:text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                返回解析状态
              </button>
              <button
                type="button"
                disabled={drafts.length === 0}
                onClick={() => setStep('save')}
                className="h-10 px-5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
              >
                下一步：保存入库（{drafts.length} 题）
              </button>
            </>
          )}

          {step === 'save' && !savedSummary && (
            <>
              <button
                type="button"
                onClick={() => setStep('review')}
                className="h-9 px-3.5 text-xs sm:text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                返回继续校对
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleConfirmSave(false)}
                  className="h-10 px-4 text-xs sm:text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  仅保存不切换
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmSave(true)}
                  className="h-10 px-5 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                >
                  保存并立即切换刷题
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
