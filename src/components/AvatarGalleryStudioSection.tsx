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
  Check,
  ChevronDown,
  ChevronUp,
  Crop,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type {
  CharacterCard,
  SpriteGenModelId,
  SpriteVariant,
} from '../types/companion';
import type { AiProviderConfig, UiTheme } from '../types/quiz';
import { SPRITE_GEN_MODELS } from '../utils/paperDollSprites';
import {
  DEFAULT_NEGATIVE_PROMPT,
  loadComfyNegativePrompt,
} from '../services/comfyuiImageService';
import {
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  detectPaperDollHeadBounds,
  type PaperDollHeadBounds,
} from '../utils/moodFaceAnchor';
import {
  AVATAR_CROP_BACKDROPS,
  AVATAR_GALLERY_CATEGORIES,
  BUILTIN_AVATAR_GALLERY_ITEMS,
  composeAvatarNegativePrompt,
  composeFullAvatarPrompt,
  createCustomAvatarStylePreset,
  deleteCustomAvatarStylePreset,
  exportSpriteAvatarCropDataUrl,
  extractAvatarStyleFromSpriteLock,
  generateAvatarViaComfyUI,
  generateAvatarViaGemini,
  getDefaultAvatarPromptForCharacter,
  getDefaultSpriteAvatarCropState,
  imageSourceToAvatarDataUrl,
  loadAvatarStylePresets,
  mergeAvatarGalleryEntries,
  prepareSpriteReferenceForImg2Img,
  renderSpriteAvatarCropToCanvas,
  resolveCharacterSpriteForAvatar,
  restoreBuiltinAvatarStylePreset,
  saveAvatarStylePresets,
  type AvatarCropBackdropId,
  type AvatarGalleryCategoryId,
  type AvatarStylePreset,
  type AvatarStylePresetId,
  type SpriteAvatarCropState,
} from '../utils/avatarGallery';
import {
  PAPER_SPRITE_UPDATED_EVENT,
  deleteAvatarGalleryItem,
  listAvatarGalleryItems,
  saveAvatarGalleryItem,
  type StoredAvatarGalleryItem,
} from '../utils/modelDb';
import { PromptAiAssistantBar } from './PromptAiAssistantBar';

import { getDefaultAppearancePromptsForCard } from '../utils/companionStore';

interface AvatarGalleryStudioSectionProps {
  character: Pick<
    CharacterCard,
    | 'id'
    | 'name'
    | 'title'
    | 'systemPrompt'
    | 'spritePrompt'
    | 'paperDollUrl'
    | 'appearancePromptNormal'
  >;
  avatarUrl: string;
  spritePrompt: string;
  activeSpriteVariant: SpriteVariant;
  activeStyleLock: string;
  theme: UiTheme;
  aiConfig: AiProviderConfig;
  onOpenAiSettings?: () => void;
  onJumpToAppearanceDna?: () => void;
  canQuickSaveAvatar: boolean;
  isAvatarDirty: boolean;
  onApplyAvatarUrl: (nextUrl: string) => void;
  onQuickSaveAvatarUrl?: (nextUrl?: string) => void;
}

type StudioSubTab = 'generate' | 'crop' | 'gallery';
type AvatarGenEngine = 'comfyui' | 'gemini';

export function AvatarGalleryStudioSection({
  character,
  avatarUrl,
  spritePrompt,
  activeSpriteVariant,
  activeStyleLock,
  theme,
  aiConfig,
  onOpenAiSettings,
  onJumpToAppearanceDna,
  canQuickSaveAvatar,
  isAvatarDirty,
  onApplyAvatarUrl,
  onQuickSaveAvatarUrl,
}: AvatarGalleryStudioSectionProps) {
  const [subTab, setSubTab] = useState<StudioSubTab>('generate');

  // Editable & persisted avatar style presets
  const [stylePresets, setStylePresets] = useState<AvatarStylePreset[]>(() =>
    loadAvatarStylePresets()
  );
  const [stylePresetId, setStylePresetId] =
    useState<AvatarStylePresetId>('cel_bust');
  const [styleEditorOpen, setStyleEditorOpen] = useState(false);
  const [addingCustomStyle, setAddingCustomStyle] = useState(false);
  const [newStyleLabel, setNewStyleLabel] = useState('');

  // Appearance DNA toggle (strictly uses Normal Appearance DNA, never Chibi DNA)
  const [useAppearanceDna, setUseAppearanceDna] = useState(true);
  const [showFullPromptPreview, setShowFullPromptPreview] = useState(false);

  const [promptText, setPromptText] = useState<string>(() =>
    getDefaultAvatarPromptForCharacter(character)
  );
  const [engine, setEngine] = useState<AvatarGenEngine>('comfyui');
  const [geminiModel, setGeminiModel] = useState<SpriteGenModelId>(
    'gemini-nano-banana-2.1'
  );
  const [autoApplyGenerated, setAutoApplyGenerated] = useState(true);

  // Track B: Lock current 2D sprite as optional img2img reference (defaults OFF -> pure txt2img unless opted-in)
  const [lockSpriteRef, setLockSpriteRef] = useState(false);
  const [refSpriteVariant, setRefSpriteVariant] =
    useState<SpriteVariant>(activeSpriteVariant);
  const [denoiseStrength, setDenoiseStrength] = useState(0.62);

  const [generating, setGenerating] = useState(false);
  const [progressNote, setProgressNote] = useState('');
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [lastGeneratedPreview, setLastGeneratedPreview] = useState<{
    dataUrl: string;
    engineLabel: string;
    prompt: string;
  } | null>(null);

  // Resolved 2D sprite image & detected head bounds (shared by Track A cropper & Track B reference thumbnail)
  const [cropSpriteVariant, setCropSpriteVariant] =
    useState<SpriteVariant>(activeSpriteVariant);
  const [resolvedSpriteUrl, setResolvedSpriteUrl] = useState<string | null>(null);
  const [resolvedSpriteVariantActual, setResolvedSpriteVariantActual] =
    useState<SpriteVariant>(activeSpriteVariant);
  const [spriteLoading, setSpriteLoading] = useState(false);
  const [loadedSpriteImg, setLoadedSpriteImg] =
    useState<HTMLImageElement | null>(null);
  const [detectedHeadBounds, setDetectedHeadBounds] =
    useState<PaperDollHeadBounds>(DEFAULT_PAPER_DOLL_HEAD_BOUNDS);
  const [cropState, setCropState] = useState<SpriteAvatarCropState>({
    centerX: 0.5,
    centerY: 0.24,
    zoom: 1,
  });
  const [cropBackdrop, setCropBackdrop] =
    useState<AvatarCropBackdropId>('theme_glow');
  const [cropExportBusy, setCropExportBusy] = useState(false);

  // Gallery state
  const [categoryFilter, setCategoryFilter] =
    useState<AvatarGalleryCategoryId>('all');
  const [customItems, setCustomItems] = useState<StoredAvatarGalleryItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const lastCharacterIdRef = useRef<string>(character.id);
  const revocableUrlRef = useRef<string | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origCenterX: number;
    origCenterY: number;
  } | null>(null);

  const activeStylePreset = useMemo(
    () =>
      stylePresets.find((p) => p.id === stylePresetId) ?? stylePresets[0],
    [stylePresets, stylePresetId]
  );

  // Strictly reads Normal Appearance DNA ONLY (never appearancePromptChibi)
  const effectiveNormalAppearanceDna = useMemo(() => {
    if (!useAppearanceDna) return '';
    if (character.appearancePromptNormal !== undefined) {
      return character.appearancePromptNormal.trim();
    }
    return getDefaultAppearancePromptsForCard(character).normal;
  }, [useAppearanceDna, character]);

  const fullComposedAvatarPrompt = useMemo(
    () =>
      composeFullAvatarPrompt(promptText, activeStylePreset, {
        presets: stylePresets,
        spriteStyleLock: activeStyleLock,
        appearancePromptNormal: effectiveNormalAppearanceDna,
      }),
    [
      promptText,
      activeStylePreset,
      stylePresets,
      activeStyleLock,
      effectiveNormalAppearanceDna,
    ]
  );

  // Sync default prompt & variant whenever switching character
  useEffect(() => {
    if (lastCharacterIdRef.current !== character.id) {
      lastCharacterIdRef.current = character.id;
      setPromptText(getDefaultAvatarPromptForCharacter(character));
      setLastGeneratedPreview(null);
      setStatusFeedback(null);
    }
  }, [character]);

  useEffect(() => {
    setRefSpriteVariant(activeSpriteVariant);
    setCropSpriteVariant(activeSpriteVariant);
  }, [activeSpriteVariant]);

  // Which sprite variant to resolve right now (crop tab uses cropSpriteVariant, generate tab uses refSpriteVariant)
  const targetSpriteVariantForResolve =
    subTab === 'crop' ? cropSpriteVariant : refSpriteVariant;

  const loadTargetSprite = useCallback(async () => {
    setSpriteLoading(true);
    try {
      const resolved = await resolveCharacterSpriteForAvatar(
        character.id,
        targetSpriteVariantForResolve,
        character.paperDollUrl
      );
      if (revocableUrlRef.current && revocableUrlRef.current !== resolved?.url) {
        URL.revokeObjectURL(revocableUrlRef.current);
        revocableUrlRef.current = null;
      }
      if (!resolved) {
        setResolvedSpriteUrl(null);
        setLoadedSpriteImg(null);
        setDetectedHeadBounds({ ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS });
        return;
      }
      if (resolved.shouldRevoke) {
        revocableUrlRef.current = resolved.url;
      }
      setResolvedSpriteUrl(resolved.url);
      setResolvedSpriteVariantActual(resolved.resolvedVariant);

      const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('sprite_decode_failed'));
        el.src = resolved.url;
      });
      setLoadedSpriteImg(imgEl);
      const bounds = await detectPaperDollHeadBounds(imgEl);
      setDetectedHeadBounds(bounds);
      const natW = imgEl.naturalWidth || imgEl.width;
      const natH = imgEl.naturalHeight || imgEl.height;
      setCropState(getDefaultSpriteAvatarCropState(bounds, natW, natH));
    } catch {
      setLoadedSpriteImg(null);
    } finally {
      setSpriteLoading(false);
    }
  }, [character.id, character.paperDollUrl, targetSpriteVariantForResolve]);

  useEffect(() => {
    void loadTargetSprite();
    const onSpriteUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ characterId?: string }>).detail;
      if (!detail?.characterId || detail.characterId === character.id) {
        void loadTargetSprite();
      }
    };
    window.addEventListener(PAPER_SPRITE_UPDATED_EVENT, onSpriteUpdated);
    return () => {
      window.removeEventListener(PAPER_SPRITE_UPDATED_EVENT, onSpriteUpdated);
    };
  }, [character.id, loadTargetSprite]);

  // Revoke any local ObjectURL & abort pending generation on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      if (revocableUrlRef.current) {
        URL.revokeObjectURL(revocableUrlRef.current);
        revocableUrlRef.current = null;
      }
    };
  }, []);

  // Re-render 1:1 live crop preview canvas
  useEffect(() => {
    if (subTab !== 'crop' || !loadedSpriteImg || !cropCanvasRef.current) return;
    renderSpriteAvatarCropToCanvas({
      canvas: cropCanvasRef.current,
      img: loadedSpriteImg,
      bounds: detectedHeadBounds,
      cropState,
      backdropId: cropBackdrop,
      theme,
      targetSize: 440,
    });
  }, [subTab, loadedSpriteImg, detectedHeadBounds, cropState, cropBackdrop, theme]);

  // Load persisted custom + AI-generated avatar gallery items from IndexedDB
  useEffect(() => {
    let cancelled = false;
    setGalleryLoading(true);
    void listAvatarGalleryItems()
      .then((items) => {
        if (!cancelled) {
          setCustomItems(items);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setGalleryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const allEntries = useMemo(
    () => mergeAvatarGalleryEntries(customItems, 'all'),
    [customItems]
  );

  const filteredEntries = useMemo(
    () => mergeAvatarGalleryEntries(customItems, categoryFilter),
    [customItems, categoryFilter]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<AvatarGalleryCategoryId, number> = {
      all: allEntries.length,
      ai_generated: 0,
      custom_upload: 0,
      portrait: 0,
    };
    for (const item of allEntries) {
      counts[item.category] += 1;
    }
    return counts;
  }, [allEntries]);

  const updateActiveStylePresetFields = (
    patch: Partial<Pick<AvatarStylePreset, 'label' | 'framingLock' | 'negativeSuffix'>>
  ) => {
    setStylePresets((prev) => {
      const next = prev.map((p) =>
        p.id === activeStylePreset.id ? { ...p, ...patch } : p
      );
      saveAvatarStylePresets(next);
      return next;
    });
  };

  const handleRestoreCurrentStylePreset = () => {
    if (!activeStylePreset?.isBuiltin) return;
    setStylePresets((prev) =>
      restoreBuiltinAvatarStylePreset(activeStylePreset.id, prev)
    );
    setStatusFeedback({
      type: 'ok',
      text: `已恢复画风预设「${activeStylePreset.label}」的默认提示词。`,
    });
  };

  const handleCreateCustomStylePreset = () => {
    const label = newStyleLabel.trim();
    if (!label) {
      setStatusFeedback({ type: 'err', text: '请先输入新画风预设的名称。' });
      return;
    }
    const { nextList, created } = createCustomAvatarStylePreset(
      {
        label,
        framingLock: activeStylePreset?.framingLock || '',
        negativeSuffix: activeStylePreset?.negativeSuffix || '',
      },
      stylePresets
    );
    setStylePresets(nextList);
    setStylePresetId(created.id);
    setAddingCustomStyle(false);
    setNewStyleLabel('');
    setStyleEditorOpen(true);
    setStatusFeedback({
      type: 'ok',
      text: `已新建自定义画风「${created.label}」，可在下方自由修改提示词。`,
    });
  };

  const handleDeleteCustomStylePreset = () => {
    if (!activeStylePreset || activeStylePreset.isBuiltin) return;
    const deletedName = activeStylePreset.label;
    const nextList = deleteCustomAvatarStylePreset(
      activeStylePreset.id,
      stylePresets
    );
    setStylePresets(nextList);
    setStylePresetId(nextList[0]?.id || 'cel_bust');
    setStatusFeedback({
      type: 'ok',
      text: `已删除自定义画风「${deletedName}」。`,
    });
  };

  const handleGenerateAvatar = async () => {
    const trimmed = promptText.trim();
    if (!trimmed && !effectiveNormalAppearanceDna) {
      setStatusFeedback({
        type: 'err',
        text: '请先填写头像神态描述或启用角色外貌基因后再生成。',
      });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setGenerating(true);
    setProgressNote(
      engine === 'comfyui'
        ? '正在提交 ComfyUI 1:1 头像生成队列…'
        : '正在调用云端图像模型绘制方形头像…'
    );
    setStatusFeedback(null);

    try {
      const fullPrompt = composeFullAvatarPrompt(trimmed, activeStylePreset, {
        presets: stylePresets,
        spriteStyleLock: activeStyleLock,
        appearancePromptNormal: effectiveNormalAppearanceDna,
      });
      const baseNegative = loadComfyNegativePrompt() || DEFAULT_NEGATIVE_PROMPT;
      const mergedNegative = composeAvatarNegativePrompt(
        baseNegative,
        activeStylePreset
      );

      let img2imgRef: {
        blob: Blob;
        base64Data: string;
        mimeType: 'image/png';
      } | null = null;
      if (lockSpriteRef && resolvedSpriteUrl) {
        setProgressNote('正在裁切 1024² 参考立绘头肩图…');
        img2imgRef = await prepareSpriteReferenceForImg2Img(
          resolvedSpriteUrl,
          detectedHeadBounds
        );
      }

      const result =
        engine === 'comfyui'
          ? await generateAvatarViaComfyUI({
              fullPrompt,
              negativePrompt: mergedNegative,
              img2img: img2imgRef
                ? { referenceBlob: img2imgRef.blob, denoise: denoiseStrength }
                : null,
              onProgressNote: setProgressNote,
              signal: controller.signal,
            })
          : await generateAvatarViaGemini({
              fullPrompt,
              model: geminiModel,
              referenceImageBase64: img2imgRef?.base64Data,
              referenceMimeType: img2imgRef?.mimeType,
              signal: controller.signal,
            });

      const record: StoredAvatarGalleryItem = {
        id: `avatar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        category: 'ai_generated',
        title: `${character.name || '学伴'} · ${activeStylePreset?.label || 'AI 头像'}`,
        dataUrl: result.dataUrl,
        prompt: trimmed,
        engine,
        createdAt: Date.now(),
      };

      await saveAvatarGalleryItem(record);
      setCustomItems((prev) => [record, ...prev]);
      setLastGeneratedPreview({
        dataUrl: result.dataUrl,
        engineLabel: result.usedEngineLabel,
        prompt: trimmed,
      });

      if (autoApplyGenerated) {
        onApplyAvatarUrl(result.dataUrl);
      }

      const fallbackHint =
        'referenceFallbackNote' in result && result.referenceFallbackNote
          ? `（${result.referenceFallbackNote}）`
          : '';

      setStatusFeedback({
        type: 'ok',
        text: autoApplyGenerated
          ? `头像已生成（${result.usedEngineLabel}），已自动设为当前头像并存入「AI 生成」图库。${fallbackHint}`
          : `头像已生成（${result.usedEngineLabel}）并存入「AI 生成」图库，可点击预览或图库卡片选用。${fallbackHint}`,
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusFeedback({ type: 'err', text: '已取消本次头像生成。' });
      } else {
        setStatusFeedback({
          type: 'err',
          text:
            err instanceof Error
              ? err.message
              : '头像生成失败，请检查提示词或图像引擎配置后重试。',
        });
      }
    } finally {
      setGenerating(false);
      setProgressNote('');
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleCropPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!loadedSpriteImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    cropDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origCenterX: cropState.centerX,
      origCenterY: cropState.centerY,
    };
  };

  const handleCropPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = cropDragRef.current;
    const canvas = cropCanvasRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !loadedSpriteImg || !canvas) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const displaySize = Math.max(80, rect.width);
    const natW = loadedSpriteImg.naturalWidth || loadedSpriteImg.width;
    const natH = loadedSpriteImg.naturalHeight || loadedSpriteImg.height;
    const headHPx = detectedHeadBounds.headH * natH;
    const headWPx = detectedHeadBounds.headHalfW * 2 * natW;
    const baseCropSize = Math.min(
      Math.max(natW, natH) * 1.08,
      Math.max(headHPx * 2.55, headWPx * 1.9, Math.min(natW, natH) * 0.36)
    );
    const cropSize = Math.max(24, baseCropSize / Math.max(0.6, cropState.zoom));

    const dxPx = e.clientX - drag.startX;
    const dyPx = e.clientY - drag.startY;
    const dNormX = (-dxPx / displaySize) * (cropSize / natW);
    const dNormY = (-dyPx / displaySize) * (cropSize / natH);

    setCropState((prev) => ({
      ...prev,
      centerX: Math.max(-0.1, Math.min(1.1, drag.origCenterX + dNormX)),
      centerY: Math.max(-0.1, Math.min(1.1, drag.origCenterY + dNormY)),
    }));
  };

  const handleCropPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (cropDragRef.current?.pointerId === e.pointerId) {
      cropDragRef.current = null;
    }
  };

  const handleExportSpriteCropAvatar = async () => {
    if (!loadedSpriteImg) {
      setStatusFeedback({
        type: 'err',
        text: '当前角色暂无可用的 2D 立绘，请先在下方生成或上传立绘。',
      });
      return;
    }
    setCropExportBusy(true);
    setStatusFeedback(null);
    try {
      const dataUrl = exportSpriteAvatarCropDataUrl({
        img: loadedSpriteImg,
        bounds: detectedHeadBounds,
        cropState,
        backdropId: cropBackdrop,
        theme,
        targetSize: 512,
      });
      const backdropLabel =
        AVATAR_CROP_BACKDROPS.find((b) => b.id === cropBackdrop)?.label ||
        '自定义背景';
      const variantLabel =
        resolvedSpriteVariantActual === 'chibi' ? 'Q版' : '正常版';
      const record: StoredAvatarGalleryItem = {
        id: `avatar_crop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        category: 'portrait',
        title: `${character.name || '学伴'} · 立绘精裁 (${variantLabel}·${backdropLabel})`,
        dataUrl,
        engine: 'sprite_crop',
        createdAt: Date.now(),
      };
      await saveAvatarGalleryItem(record);
      setCustomItems((prev) => [record, ...prev]);
      onApplyAvatarUrl(dataUrl);
      setLastGeneratedPreview({
        dataUrl,
        engineLabel: `立绘精裁 · ${variantLabel}`,
        prompt: `${variantLabel} 2D 立绘头肩精裁（${backdropLabel}）`,
      });
      setStatusFeedback({
        type: 'ok',
        text: `已从「${variantLabel}」立绘高清精裁出 512×512 头像并设为当前头像，同时收入「基础默认」图库！`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '截取立绘头像失败，请重试。',
      });
    } finally {
      setCropExportBusy(false);
    }
  };

  const handleUploadCustomAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusFeedback(null);
    try {
      const dataUrl = await imageSourceToAvatarDataUrl(file, 280);
      const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 18) || '自定义头像';
      const record: StoredAvatarGalleryItem = {
        id: `avatar_up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        category: 'custom_upload',
        title: `${character.name || '学伴'} · ${baseName}`,
        dataUrl,
        engine: 'upload',
        createdAt: Date.now(),
      };
      await saveAvatarGalleryItem(record);
      setCustomItems((prev) => [record, ...prev]);
      onApplyAvatarUrl(dataUrl);
      setCategoryFilter('custom_upload');
      setSubTab('gallery');
      setStatusFeedback({
        type: 'ok',
        text: `已将「${file.name}」裁切入库为高清方形头像并替换当前角色头像。`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '读取上传图片失败，请换一张图片重试。',
      });
    }
  };

  const handleDeleteCustomEntry = async (id: string) => {
    await deleteAvatarGalleryItem(id);
    setCustomItems((prev) => prev.filter((item) => item.id !== id));
    setStatusFeedback({
      type: 'ok',
      text: '已从图库中移除该自定义头像。',
    });
  };

  const handleReusePromptFromEntry = (prompt: string) => {
    setPromptText(prompt);
    setSubTab('generate');
    setStatusFeedback({
      type: 'ok',
      text: '已载入该头像的生成提示词，可直接微调后再次出图。',
    });
  };

  const extractedSyncStyle = useMemo(
    () => extractAvatarStyleFromSpriteLock(activeStyleLock),
    [activeStyleLock]
  );

  return (
    <section className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
      {/* Header + Current Avatar Preview + 3-Tab Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-11 h-11 rounded-xl overflow-hidden border border-line bg-surface shrink-0 flex items-center justify-center">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={`${character.name} 当前头像`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <ImageIcon className="w-5 h-5 text-ink-3" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-ink text-xs sm:text-[13px] inline-flex items-center gap-1.5">
              <Sparkles
                className="w-3.5 h-3.5 text-brand-text shrink-0"
                aria-hidden="true"
              />
              角色头像生成 & 立绘精裁 & 图库
            </h3>
            <p className="text-[11px] text-ink-3 truncate tabular-nums">
              {isAvatarDirty
                ? '头像已更新（待保存生效）'
                : `已收录 ${allEntries.length} 张头像 · 支持垫图锁脸重绘或直接从立绘裁切`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canQuickSaveAvatar && isAvatarDirty && onQuickSaveAvatarUrl && (
            <button
              type="button"
              onClick={() => {
                onQuickSaveAvatarUrl(avatarUrl);
                setStatusFeedback({
                  type: 'ok',
                  text: '已立即保存当前新头像到角色卡！',
                });
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-ok-solid text-white text-[11px] font-semibold hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
            >
              <Check className="w-3 h-3" aria-hidden="true" />
              立即保存头像
            </button>
          )}

          <div
            role="tablist"
            aria-label="头像工坊模式切换"
            className="inline-flex flex-wrap p-0.5 rounded-lg bg-subtle border border-line-soft gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'generate'}
              onClick={() => setSubTab('generate')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'generate'
                  ? 'bg-surface text-brand-text font-semibold shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <Wand2 className="w-3 h-3" aria-hidden="true" />
              提示词生头像
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'crop'}
              onClick={() => setSubTab('crop')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'crop'
                  ? 'bg-surface text-brand-text font-semibold shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <Crop className="w-3 h-3" aria-hidden="true" />
              立绘精裁出头像
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'gallery'}
              onClick={() => setSubTab('gallery')}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                subTab === 'gallery'
                  ? 'bg-surface text-brand-text font-semibold shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <ImageIcon className="w-3 h-3" aria-hidden="true" />
              分类图库 ({allEntries.length})
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusFeedback && (
        <div
          role={statusFeedback.type === 'err' ? 'alert' : 'status'}
          className={`px-2.5 py-2 rounded-lg border text-[11px] leading-relaxed ${
            statusFeedback.type === 'err'
              ? 'bg-err-bg border-err-border text-err-text'
              : 'bg-ok-bg border-ok-border text-ok-text'
          }`}
        >
          {statusFeedback.text}
        </div>
      )}

      {subTab === 'generate' ? (
        <div className="space-y-3 pt-1">
          {/* 1. Editable Style Framing Presets */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-2">
                头像构图与画风预设（可自由修改、新建或同步立绘同款画风）
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingCustomStyle((v) => !v)}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-surface border border-line hover:bg-subtle text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  新增自定义画风
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {stylePresets.map((preset) => {
                const active = activeStylePreset?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStylePresetId(preset.id)}
                    title={preset.label}
                    className={`h-8 px-2 rounded-lg border text-[11px] font-medium transition-colors truncate cursor-pointer ${
                      active
                        ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                        : 'bg-surface border-line text-ink-2 hover:text-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Inline Create Custom Style Form */}
            {addingCustomStyle && (
              <div className="p-2.5 rounded-lg bg-surface border border-brand-border/70 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newStyleLabel}
                  onChange={(e) => setNewStyleLabel(e.target.value)}
                  maxLength={24}
                  placeholder="输入新画风名称（如：赛博霓虹半身像）…"
                  className="flex-1 min-w-[160px] h-7 px-2.5 text-[11px] bg-elevated border border-line rounded-md text-ink focus:outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={handleCreateCustomStylePreset}
                  className="h-7 px-2.5 rounded-md bg-brand text-white text-[11px] font-semibold cursor-pointer"
                >
                  确认新增
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingCustomStyle(false);
                    setNewStyleLabel('');
                  }}
                  className="h-7 px-2 rounded-md bg-elevated border border-line text-[11px] text-ink-2 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            {/* Collapsible Preset Prompt Editor */}
            <div className="rounded-lg border border-line-soft bg-surface/85">
              <button
                type="button"
                onClick={() => setStyleEditorOpen((v) => !v)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] font-medium text-ink-2 hover:text-ink cursor-pointer"
              >
                <span className="truncate">
                  ✏️ 编辑当前画风预设提示词（{activeStylePreset?.label}）
                </span>
                {styleEditorOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                )}
              </button>

              {styleEditorOpen && activeStylePreset && (
                <div className="px-2.5 pb-2.5 pt-2 border-t border-line-soft space-y-2">
                  {activeStylePreset.id === 'sync_sprite' && (
                    <div className="px-2.5 py-1.5 rounded-md bg-brand-soft/60 border border-brand-border/60 text-[10.5px] text-ink-2 leading-relaxed">
                      已自动提取 2D 立绘约束锁中的画风词并剥离全身/纯白底限制：
                      <span className="font-mono text-brand-text ml-1">
                        {extractedSyncStyle || '（当前立绘约束锁偏纯构图词，将直接使用下方 1:1 构图模板）'}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-medium text-ink-2 block">
                        预设名称
                      </label>
                      <input
                        type="text"
                        maxLength={30}
                        value={activeStylePreset.label}
                        onChange={(e) =>
                          updateActiveStylePresetFields({ label: e.target.value })
                        }
                        className="w-full h-7 px-2 text-[11px] bg-elevated border border-line rounded-md text-ink focus:outline-none focus:border-brand"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeStylePreset.isBuiltin ? (
                        <button
                          type="button"
                          onClick={handleRestoreCurrentStylePreset}
                          className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-elevated border border-line hover:bg-subtle text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          恢复该预设默认
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleDeleteCustomStylePreset}
                          className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-err-bg border border-err-border text-err-text text-[10.5px] font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          删除该画风
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-ink-2 block">
                      正面构图与画风提示词（自动拼接在头像主体描述后）
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1200}
                      value={activeStylePreset.framingLock}
                      onChange={(e) =>
                        updateActiveStylePresetFields({
                          framingLock: e.target.value,
                        })
                      }
                      className="w-full p-2 text-[11px] font-mono bg-elevated border border-line rounded-md text-ink focus:outline-none focus:border-brand leading-relaxed resize-y"
                    />
                  </div>

                  <PromptAiAssistantBar
                    aiConfig={aiConfig}
                    onOpenAiSettings={onOpenAiSettings}
                    scene="avatar_style"
                    currentValue={activeStylePreset.framingLock}
                    onApplyValue={(val) =>
                      updateActiveStylePresetFields({ framingLock: val })
                    }
                    characterContext={{
                      name: character.name,
                      title: character.title,
                      presetLabel: activeStylePreset.label,
                    }}
                    placeholder="用中文告诉 AI 怎么改这套画风词，如：改成日系水彩透明感、加逆光发丝高光…"
                  />

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-ink-2 block">
                      画风负面补充词（生成时自动追加到全局负面词末尾，可选）
                    </label>
                    <input
                      type="text"
                      maxLength={600}
                      value={activeStylePreset.negativeSuffix || ''}
                      onChange={(e) =>
                        updateActiveStylePresetFields({
                          negativeSuffix: e.target.value,
                        })
                      }
                      placeholder="例如：full body, distant view, dark muddy lighting"
                      className="w-full h-7 px-2 text-[11px] font-mono bg-elevated border border-line rounded-md text-ink focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 2. Appearance DNA Toggle + Avatar Framing/Expression Prompt + AI Prompt Assistant */}
          <div className="space-y-2">
            {/* Auto-apply Normal Appearance DNA Toggle */}
            <div className="px-2.5 py-2 rounded-lg bg-surface border border-line-soft space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    checked={useAppearanceDna}
                    onChange={(e) => setUseAppearanceDna(e.target.checked)}
                    className="accent-brand rounded cursor-pointer shrink-0"
                  />
                  <span>
                    🔗 自动套用角色「<strong className="text-brand-text">正常版</strong>」外貌词
                  </span>
                </label>

                {onJumpToAppearanceDna && (
                  <button
                    type="button"
                    onClick={onJumpToAppearanceDna}
                    className="text-[10.5px] font-semibold text-brand-text hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    去「基础信息」修改外貌基因 →
                  </button>
                )}
              </div>

              {activeStylePreset?.id === 'chibi_icon' &&
                useAppearanceDna &&
                effectiveNormalAppearanceDna && (
                  <p className="text-[10px] text-brand-text leading-relaxed">
                    ✨ Q版萌系徽章模式：已在正常版外貌基因最前方自动前置「Q版二头身比例改写指令」，保留原本发型、瞳色、头饰与领口不走样。
                  </p>
                )}
              {useAppearanceDna && !effectiveNormalAppearanceDna && (
                <p className="text-[10px] text-warn-text leading-relaxed">
                  当前角色的正常版外貌基因为空，建议前往「基础信息」补全以统一立绘与头像长相。
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`avatar-prompt-${character.id}`}
                className="text-[11px] font-medium text-ink-2"
              >
                头像神态、镜头与氛围词（仅管构图表情 · 外貌由基因注入）
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {spritePrompt.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setPromptText(
                        `${spritePrompt.trim().slice(0, 260)}, close-up face and shoulders portrait focus`
                      );
                      setStatusFeedback({
                        type: 'ok',
                        text: '已从立绘动作/神态词同步表情特征。',
                      });
                    }}
                    className="h-6 px-2 rounded-md bg-surface border border-line hover:bg-subtle text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                  >
                    从立绘同步神态
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPromptText(getDefaultAvatarPromptForCharacter(character));
                    setStatusFeedback(null);
                  }}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-surface border border-line hover:bg-subtle text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                  恢复默认词
                </button>
              </div>
            </div>

            <textarea
              id={`avatar-prompt-${character.id}`}
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="描述头像的表情神态（如微笑、wink、冷峻凝视）、视线朝向与局部光线氛围..."
              className="w-full px-2.5 py-2 text-[11.5px] leading-relaxed bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand resize-y"
            />

            <PromptAiAssistantBar
              aiConfig={aiConfig}
              onOpenAiSettings={onOpenAiSettings}
              scene="avatar_subject"
              currentValue={promptText}
              onApplyValue={setPromptText}
              characterContext={{
                name: character.name,
                title: character.title,
                systemPrompt: character.systemPrompt,
                appearanceNormal: effectiveNormalAppearanceDna,
                spritePrompt,
              }}
              disabled={generating}
              placeholder="用中文告诉 AI 怎么调头像神态与镜头，如：改成温柔鼓励的微笑、眸光带一点暖色逆光…"
            />

            {/* Collapsible Final Composed Avatar Prompt Preview */}
            <div className="rounded-lg border border-line-soft bg-surface/80">
              <button
                type="button"
                onClick={() => setShowFullPromptPreview((v) => !v)}
                className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
              >
                <span>
                  🔍 预览完整最终提示词（外貌基因 + 神态镜头 + 画风预设）
                </span>
                {showFullPromptPreview ? (
                  <ChevronUp className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                )}
              </button>
              {showFullPromptPreview && (
                <div className="px-2.5 pb-2.5 pt-1.5 border-t border-line-soft">
                  <div className="p-2 rounded bg-elevated border border-line-soft font-mono text-[10.5px] text-ink leading-relaxed break-words select-all">
                    {fullComposedAvatarPrompt || '（当前提示词为空）'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 3. Track B: Sprite Reference Identity Lock + Denoise + Engine Action Bar */}
          <div className="p-2.5 rounded-lg bg-surface border border-line-soft space-y-2.5">
            {/* Identity-Lock Sprite Reference Row */}
            <div className="p-2 rounded-lg bg-elevated/70 border border-line-soft space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={lockSpriteRef}
                    disabled={!resolvedSpriteUrl && !spriteLoading}
                    onChange={(e) => setLockSpriteRef(e.target.checked)}
                    className="accent-brand rounded cursor-pointer disabled:opacity-45"
                  />
                  <Lock className="w-3 h-3 text-brand-text" aria-hidden="true" />
                  <span>
                    参考当前立绘锁长相（可选垫图重绘 · 默认关闭走纯文生图）
                  </span>
                </label>

                <div className="flex items-center gap-1.5">
                  <div className="inline-flex p-0.5 rounded-md bg-surface border border-line">
                    {(
                      [
                        { id: 'normal', label: '正常版' },
                        { id: 'chibi', label: 'Q版' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRefSpriteVariant(opt.id)}
                        className={`h-5 px-1.5 rounded text-[10px] font-medium cursor-pointer ${
                          refSpriteVariant === opt.id
                            ? 'bg-brand-soft text-brand-text font-semibold'
                            : 'text-ink-3 hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {resolvedSpriteUrl ? (
                    <img
                      src={resolvedSpriteUrl}
                      alt="参考立绘缩略图"
                      className="w-9 h-9 rounded-md object-cover object-top border border-line bg-white shrink-0"
                    />
                  ) : (
                    <span className="text-[10px] text-ink-3">
                      {spriteLoading ? '读取中…' : '暂无立绘可垫图'}
                    </span>
                  )}
                </div>
              </div>

              {lockSpriteRef && resolvedSpriteUrl && engine === 'comfyui' && (
                <div className="space-y-1 pt-1 border-t border-line-soft">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                    <span className="text-ink-2">
                      重绘幅度 (Denoise)：越低越像原立绘，越高二创变化越强
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {denoiseStrength.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.8}
                    step={0.01}
                    value={denoiseStrength}
                    onChange={(e) => setDenoiseStrength(Number(e.target.value))}
                    className="w-full accent-brand cursor-pointer"
                  />
                  <p className="text-[10px] text-ink-3">
                    8 步加速工作流建议 0.55 ~ 0.70，过低步数不足易模糊（程序将自动补足有效采样步数）
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-0.5 rounded-lg bg-elevated border border-line">
                <button
                  type="button"
                  onClick={() => setEngine('comfyui')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    engine === 'comfyui'
                      ? 'bg-brand-soft text-brand-text font-semibold'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  本地 ComfyUI 工作流 (1024²)
                </button>
                <button
                  type="button"
                  onClick={() => setEngine('gemini')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    engine === 'gemini'
                      ? 'bg-brand-soft text-brand-text font-semibold'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  云端 Gemini 生图 (1:1)
                </button>
              </div>

              {engine === 'gemini' && (
                <select
                  aria-label="选择 Gemini 头像生图模型"
                  value={geminiModel}
                  onChange={(e) =>
                    setGeminiModel(e.target.value as SpriteGenModelId)
                  }
                  className="h-7 px-2 text-[11px] bg-elevated border border-line rounded-md text-ink focus:outline-none focus:border-brand cursor-pointer"
                >
                  {SPRITE_GEN_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoApplyGenerated}
                  onChange={(e) => setAutoApplyGenerated(e.target.checked)}
                  className="accent-brand rounded cursor-pointer"
                />
                生成后自动替换当前头像并存入图库
              </label>

              <div className="flex items-center gap-1.5">
                {generating && (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-err-bg border border-err-border text-err-text text-[11px] font-medium cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    停止
                  </button>
                )}
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerateAvatar()}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-white text-[11.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  {generating ? (
                    <>
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      {progressNote || '头像绘制中…'}
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {lockSpriteRef && resolvedSpriteUrl
                        ? '参考立绘生成头像'
                        : '生成角色头像'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Latest Generated Preview Card */}
          {lastGeneratedPreview && (
            <div className="p-2.5 rounded-xl bg-surface border border-brand-border/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={lastGeneratedPreview.dataUrl}
                  alt="新生成的角色头像预览"
                  className="w-14 h-14 rounded-xl object-cover object-top border border-line shrink-0"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11.5px] font-semibold text-ink truncate">
                    最新头像成果（{lastGeneratedPreview.engineLabel}）
                  </div>
                  <p className="text-[10.5px] text-ink-3 line-clamp-2">
                    {lastGeneratedPreview.prompt}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onApplyAvatarUrl(lastGeneratedPreview.dataUrl);
                    setStatusFeedback({
                      type: 'ok',
                      text: '已将该头像应用为当前角色头像。',
                    });
                  }}
                  className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    avatarUrl === lastGeneratedPreview.dataUrl
                      ? 'bg-ok-bg border border-ok-border text-ok-text'
                      : 'bg-brand hover:bg-brand-hover text-white'
                  }`}
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  {avatarUrl === lastGeneratedPreview.dataUrl
                    ? '当前已选用'
                    : '选用替换头像'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setSubTab('gallery');
                  }}
                  className="h-7 px-2.5 rounded-lg bg-elevated border border-line text-[11px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                >
                  去图库查看
                </button>
              </div>
            </div>
          )}
        </div>
      ) : subTab === 'crop' ? (
        /* TAB 2: TRACK A - SPRITE TO AVATAR SMART CROP & BACKDROP COMPOSER */
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-ink-2">
              直接从当前角色透明立绘自动对准头肩位置，零抽卡失真、100% 同一人！
            </span>

            <div className="inline-flex p-0.5 rounded-lg bg-surface border border-line">
              {(
                [
                  { id: 'normal', label: '正常全身立绘' },
                  { id: 'chibi', label: 'Q版二头身' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCropSpriteVariant(opt.id)}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                    cropSpriteVariant === opt.id
                      ? 'bg-brand-soft text-brand-text font-semibold'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {spriteLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-ink-3">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              正在加载透明立绘并识别头部坐标…
            </div>
          ) : !loadedSpriteImg ? (
            <div className="py-8 px-4 rounded-xl border border-dashed border-line bg-surface text-center space-y-2">
              <p className="text-xs font-medium text-ink-2">
                当前角色尚未配置「{cropSpriteVariant === 'chibi' ? 'Q版' : '正常版'}」2D 立绘
              </p>
              <p className="text-[11px] text-ink-3">
                请先在下方「本地 ComfyUI 生图工作室」生成或上传透明立绘，即可在此一键精裁配背景出头像。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[224px_1fr] gap-3.5 items-start">
              {/* Interactive 1:1 Drag & Zoom Canvas Box */}
              <div className="flex flex-col items-center gap-2">
                <div
                  className="w-[220px] h-[220px] rounded-2xl border-2 border-brand-border/80 overflow-hidden shadow-xs relative select-none"
                  style={
                    cropBackdrop === 'transparent'
                      ? {
                          backgroundImage:
                            'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '14px 14px',
                        }
                      : undefined
                  }
                >
                  <canvas
                    ref={cropCanvasRef}
                    width={440}
                    height={440}
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerCancel={handleCropPointerUp}
                    style={{ touchAction: 'none' }}
                    className="w-full h-full cursor-grab active:cursor-grabbing block"
                  />
                </div>
                <span className="text-[10.5px] text-ink-3">
                  按住方框拖拽调整构图 · 导出 512×512 高清 PNG
                </span>
              </div>

              {/* Right Controls: Zoom, Auto-Center, 6 Backdrops, Export CTA */}
              <div className="space-y-3 p-3 rounded-xl bg-surface border border-line-soft">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-ink-2">
                      取景缩放（放大特写 / 缩小露肩）
                    </span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-mono font-bold text-ink">
                        {cropState.zoom.toFixed(2)}×
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const natW =
                            loadedSpriteImg.naturalWidth || loadedSpriteImg.width;
                          const natH =
                            loadedSpriteImg.naturalHeight || loadedSpriteImg.height;
                          setCropState(
                            getDefaultSpriteAvatarCropState(
                              detectedHeadBounds,
                              natW,
                              natH
                            )
                          );
                        }}
                        className="inline-flex items-center gap-1 text-[10.5px] font-medium text-brand-text hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        自动居中头部
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={2.6}
                    step={0.02}
                    value={cropState.zoom}
                    onChange={(e) =>
                      setCropState((prev) => ({
                        ...prev,
                        zoom: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>

                {/* 6 Backdrop Picker */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-ink-2 block">
                    头像氛围背景（自动填充在透明立绘背后）
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {AVATAR_CROP_BACKDROPS.map((opt) => {
                      const active = cropBackdrop === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCropBackdrop(opt.id)}
                          className={`h-8 px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                              : 'bg-elevated border-line text-ink-2 hover:text-ink'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded border border-line shrink-0"
                            style={{ background: opt.swatchStyle }}
                          />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10.5px] text-ink-3">
                    截取后将自动存入「基础默认」分类图库
                  </span>
                  <button
                    type="button"
                    disabled={cropExportBusy}
                    onClick={() => void handleExportSpriteCropAvatar()}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-55 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
                  >
                    {cropExportBusy ? (
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    一键截取并设为头像
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* TAB 3: CATEGORIZED AVATAR GALLERY */
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Category Filter Buttons */}
            <div
              role="tablist"
              aria-label="头像图库分类筛选"
              className="flex flex-wrap items-center gap-1"
            >
              {AVATAR_GALLERY_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat.id;
                const count = categoryCounts[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                      active
                        ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                        : 'bg-surface border-line text-ink-2 hover:text-ink'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            {/* Quick Local Upload to Gallery */}
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface border border-line hover:bg-subtle text-[11px] font-medium text-ink-2 hover:text-ink whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3 h-3" aria-hidden="true" />
                上传图片入库
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleUploadCustomAvatar(e)}
                className="hidden"
              />
            </div>
          </div>

          {/* Gallery Grid */}
          {galleryLoading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-3">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              正在加载分类头像图库…
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="py-7 px-4 rounded-xl border border-dashed border-line bg-surface text-center space-y-2">
              <p className="text-xs font-medium text-ink-2">
                {categoryFilter === 'ai_generated'
                  ? '暂无 AI 生成的头像记录'
                  : categoryFilter === 'custom_upload'
                  ? '暂无本地上传的头像记录'
                  : '该分类下暂无头像图片'}
              </p>
              <p className="text-[11px] text-ink-3">
                {categoryFilter === 'ai_generated'
                  ? '切回「提示词生头像」写好提示词生成后会自动收录到这里。'
                  : `点击右上角「上传图片入库」或查看全部 ${BUILTIN_AVATAR_GALLERY_ITEMS.length} 张内置精绘头像。`}
              </p>
              {categoryFilter === 'ai_generated' && (
                <button
                  type="button"
                  onClick={() => setSubTab('generate')}
                  className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-brand text-white text-[11px] font-medium cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" aria-hidden="true" />
                  立即去生成头像
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-[340px] overflow-y-auto pr-0.5">
              {filteredEntries.map((item) => {
                const isSelected = avatarUrl === item.imageUrl;
                return (
                  <div
                    key={item.id}
                    className={`group rounded-xl border overflow-hidden bg-surface transition-all flex flex-col ${
                      isSelected
                        ? 'border-brand ring-2 ring-brand/40 shadow-xs'
                        : 'border-line hover:border-brand-border'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplyAvatarUrl(item.imageUrl);
                        setStatusFeedback({
                          type: 'ok',
                          text: `已将「${item.title}」设为当前角色头像。`,
                        });
                      }}
                      title={`点击选用「${item.title}」替换当前头像`}
                      className="relative aspect-square w-full overflow-hidden bg-elevated cursor-pointer block"
                    >
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.04]"
                      />
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-brand text-white text-[9.5px] font-semibold shadow-xs">
                          <Check className="w-2.5 h-2.5" aria-hidden="true" />
                          当前
                        </span>
                      )}
                    </button>

                    <div className="p-1.5 space-y-1 flex-1 flex flex-col justify-between">
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-semibold text-ink truncate">
                          {item.title}
                        </div>
                        <div className="text-[9.5px] text-ink-3 truncate">
                          {item.subtitle}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyAvatarUrl(item.imageUrl);
                            setStatusFeedback({
                              type: 'ok',
                              text: `已将「${item.title}」设为当前角色头像。`,
                            });
                          }}
                          className={`flex-1 h-6 px-1.5 rounded-md text-[10px] font-medium transition-colors truncate cursor-pointer ${
                            isSelected
                              ? 'bg-brand-soft text-brand-text font-semibold'
                              : 'bg-elevated hover:bg-subtle text-ink-2 hover:text-ink'
                          }`}
                        >
                          {isSelected ? '使用中' : '选用替换'}
                        </button>

                        {item.prompt && (
                          <button
                            type="button"
                            onClick={() => handleReusePromptFromEntry(item.prompt!)}
                            title="复用这条头像提示词"
                            aria-label={`复用「${item.title}」的提示词`}
                            className="h-6 px-1.5 rounded-md bg-elevated hover:bg-subtle text-ink-2 hover:text-brand-text text-[10px] font-medium shrink-0 cursor-pointer"
                          >
                            词
                          </button>
                        )}

                        {!item.isBuiltin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomEntry(item.id)}
                            title="从图库删除"
                            aria-label={`删除「${item.title}」`}
                            className="w-6 h-6 rounded-md bg-elevated hover:bg-err-bg text-ink-3 hover:text-err-text inline-flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
