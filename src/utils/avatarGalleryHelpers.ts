import type { CharacterCard } from '../types/companion';
import type { StoredAvatarGalleryItem } from './modelDb';

export type AvatarGalleryCategoryId =
  | 'all'
  | 'ai_generated'
  | 'custom_upload'
  | 'portrait';

export interface AvatarGalleryCategoryMeta {
  id: AvatarGalleryCategoryId;
  label: string;
}

export const AVATAR_GALLERY_CATEGORIES: readonly AvatarGalleryCategoryMeta[] = [
  { id: 'all', label: '全部' },
  { id: 'ai_generated', label: 'AI 生成' },
  { id: 'custom_upload', label: '本地上传' },
  { id: 'portrait', label: '基础默认' },
] as const;

export interface AvatarGalleryEntry {
  id: string;
  category: Exclude<AvatarGalleryCategoryId, 'all'>;
  title: string;
  subtitle: string;
  imageUrl: string;
  isBuiltin: boolean;
  prompt?: string;
  engine?: 'comfyui' | 'gemini' | 'upload' | 'sprite_crop';
  createdAt?: number;
}

export type AvatarStylePresetId =
  | 'sync_sprite'
  | 'cel_bust'
  | 'painterly'
  | 'chibi_icon'
  | 'dark_cool'
  | (string & {});

export interface AvatarStylePreset {
  id: AvatarStylePresetId;
  label: string;
  framingLock: string;
  negativeSuffix?: string;
  isBuiltin?: boolean;
}

export const AVATAR_STYLE_PRESETS_STORAGE_KEY = 'avatar_style_presets_custom_v1';

export const DEFAULT_AVATAR_STYLE_PRESETS: readonly AvatarStylePreset[] = [
  {
    id: 'cel_bust',
    label: '日系清透半身像',
    framingLock:
      'masterpiece, best quality, square 1:1 anime character avatar portrait, head and shoulders close-up bust shot, centered face looking at viewer, expressive detailed eyes, crisp clean cel-shaded lineart, luminous soft pastel studio gradient background, clean framing, no text, no watermark, no border',
    negativeSuffix: 'full body, distant view, dark muddy lighting',
    isBuiltin: true,
  },
  {
    id: 'painterly',
    label: '厚涂光影精绘',
    framingLock:
      'masterpiece, best quality, square 1:1 semi-impasto anime illustration portrait avatar, close-up from collarbone up, cinematic rim lighting, delicate hair strands, rich eye reflections, soft atmospheric bokeh background, centered face composition, no text, no watermark',
    negativeSuffix: 'flat coloring, low contrast, full body',
    isBuiltin: true,
  },
  {
    id: 'chibi_icon',
    label: 'Q版萌系徽章',
    framingLock:
      'masterpiece, best quality, square 1:1 super cute 2-head chibi anime character avatar icon, big expressive sparkling eyes, round soft cheeks, pastel clean background with subtle sparkle accents, vibrant cel shading, crisp lineart, centered face, no text, no watermark',
    negativeSuffix: 'realistic proportions, grim dark, full body',
    isBuiltin: true,
  },
  {
    id: 'dark_cool',
    label: '暗夜冷艳特写',
    framingLock:
      'masterpiece, best quality, square 1:1 moody cool anime portrait avatar, head and shoulders close-up, sharp confident gaze, moonlight icy rim glow over deep midnight slate gradient background, clean modern aesthetic, ultra-detailed eyes, no text, no watermark',
    negativeSuffix: 'overly bright pastel, full body, cluttered background',
    isBuiltin: true,
  },
  {
    id: 'sync_sprite',
    label: '同步立绘同款画风',
    framingLock:
      'square 1:1 anime character avatar portrait, head and shoulders close-up bust shot, centered face looking at viewer, expressive detailed eyes, soft luminous studio backdrop, clean framing, no text, no watermark, no border',
    negativeSuffix: 'full body, tiny face, distant figure, blank pure white cutout void',
    isBuiltin: true,
  },
] as const;

export const AVATAR_STYLE_PRESETS: readonly AvatarStylePreset[] =
  DEFAULT_AVATAR_STYLE_PRESETS;

/**
 * Strips full-body standing & pure-white cutout clauses from a character's 2D sprite style lock
 * so only core art-style / brushwork / rendering descriptors carry over into 1:1 avatar portraits.
 */
export function extractAvatarStyleFromSpriteLock(spriteStyleLock?: string): string {
  const raw = (spriteStyleLock || '').trim();
  if (!raw) return '';

  const fullBodyCutoutPatterns = [
    /full\s*body\s*from\s*head\s*to\s*toe/gi,
    /full\s*body\s*standing\s*pose/gi,
    /full[- ]body\s*standing/gi,
    /standing\s*sprite/gi,
    /standing\s*pose/gi,
    /isolated\s+on\s+(?:a\s+)?(?:solid\s+)?pure\s*white\s*background\s*(?:\(#?ffffff\))?/gi,
    /on\s+(?:a\s+)?pure\s*(?:solid\s*)?white\s*(?:#?ffffff\s*)?background/gi,
    /solid\s*pure\s*white\s*background\s*(?:\(#?ffffff\))?/gi,
    /\(#?ffffff\)/gi,
    /no\s+background\s+elements/gi,
    /no\s+background\s+props/gi,
    /no\s+floor\s+shadow/gi,
    /no\s+drop\s+shadow/gi,
    /no\s+cast\s+shadow/gi,
    /centered\s+composition/gi,
    /no\s+text/gi,
    /no\s+watermark/gi,
  ];

  let cleaned = raw;
  for (const rx of fullBodyCutoutPatterns) {
    cleaned = cleaned.replace(rx, ' ');
  }

  const tokens = cleaned
    .split(',')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 1 && !/^full[- ]body$/i.test(part));

  return tokens.join(', ');
}

export function loadAvatarStylePresets(): AvatarStylePreset[] {
  const defaults = DEFAULT_AVATAR_STYLE_PRESETS.map((p) => ({ ...p }));
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(AVATAR_STYLE_PRESETS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaults;

    const byId = new Map<string, AvatarStylePreset>();
    for (const def of defaults) {
      byId.set(def.id, def);
    }

    const customOnly: AvatarStylePreset[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<AvatarStylePreset>;
      if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
      const id = rec.id.trim();
      const label =
        typeof rec.label === 'string' && rec.label.trim()
          ? rec.label.trim().slice(0, 32)
          : undefined;
      const framingLock =
        typeof rec.framingLock === 'string' && rec.framingLock.trim()
          ? rec.framingLock.trim().slice(0, 1200)
          : undefined;
      const negativeSuffix =
        typeof rec.negativeSuffix === 'string'
          ? rec.negativeSuffix.trim().slice(0, 600)
          : undefined;

      const builtinMatch = byId.get(id);
      if (builtinMatch) {
        byId.set(id, {
          ...builtinMatch,
          label: label ?? builtinMatch.label,
          framingLock: framingLock ?? builtinMatch.framingLock,
          negativeSuffix:
            negativeSuffix !== undefined
              ? negativeSuffix
              : builtinMatch.negativeSuffix,
          isBuiltin: true,
        });
      } else if (label && framingLock) {
        customOnly.push({
          id,
          label,
          framingLock,
          negativeSuffix: negativeSuffix ?? '',
          isBuiltin: false,
        });
      }
    }

    return [...Array.from(byId.values()), ...customOnly];
  } catch {
    return defaults;
  }
}

export function saveAvatarStylePresets(presets: AvatarStylePreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AVATAR_STYLE_PRESETS_STORAGE_KEY,
      JSON.stringify(presets)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function restoreBuiltinAvatarStylePreset(
  presetId: string,
  currentList: AvatarStylePreset[]
): AvatarStylePreset[] {
  const def = DEFAULT_AVATAR_STYLE_PRESETS.find((p) => p.id === presetId);
  if (!def) return currentList;
  const next = currentList.map((p) =>
    p.id === presetId ? { ...def } : p
  );
  saveAvatarStylePresets(next);
  return next;
}

export function createCustomAvatarStylePreset(
  params: { label: string; framingLock: string; negativeSuffix?: string },
  currentList: AvatarStylePreset[]
): { nextList: AvatarStylePreset[]; created: AvatarStylePreset } {
  const created: AvatarStylePreset = {
    id: `custom_avatar_style_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    label: params.label.trim().slice(0, 32) || `自定义画风 ${currentList.length + 1}`,
    framingLock:
      params.framingLock.trim().slice(0, 1200) ||
      DEFAULT_AVATAR_STYLE_PRESETS[0].framingLock,
    negativeSuffix: (params.negativeSuffix ?? '').trim().slice(0, 600),
    isBuiltin: false,
  };
  const nextList = [...currentList, created];
  saveAvatarStylePresets(nextList);
  return { nextList, created };
}

export function deleteCustomAvatarStylePreset(
  presetId: string,
  currentList: AvatarStylePreset[]
): AvatarStylePreset[] {
  const target = currentList.find((p) => p.id === presetId);
  if (!target || target.isBuiltin) return currentList;
  const nextList = currentList.filter((p) => p.id !== presetId);
  saveAvatarStylePresets(nextList);
  return nextList;
}

export const CHIBI_AVATAR_PROPORTION_PREFIX =
  'chibi 2-head-tall cute anime icon portrait, super-deformed adorable proportions, keeping the exact hairstyle, eye color, hair accessories and outfit collar of:';

export const BUILTIN_AVATAR_SUBJECT_PROMPTS: Record<string, string> = {
  'builtin-lilu':
    'playful confident smirk with a slight teasing wink, head tilted slightly, looking directly at viewer, sparkling lively eyes',
  'builtin-mentor':
    'poised scholarly gaze adjusting glasses slightly, calm sharp eyes looking at viewer, composed focused expression',
  'builtin-hanari':
    'warm encouraging smile, gentle soft blush, looking warmly at viewer, soft luminous eye catchlights',
  'builtin-rinya':
    'cool composed gaze, subtle aloof chin lift, sharp piercing stare looking at viewer, subtle moonlight edge highlight',
  'builtin-milkfrog':
    'facing straight ahead with adorable deadpan blank stare, cozy warm pastel studio highlight on round cheeks',
};

export function getDefaultAvatarPromptForCharacter(
  card: Pick<
    CharacterCard,
    'id' | 'name' | 'title' | 'systemPrompt' | 'spritePrompt'
  >
): string {
  const builtin = BUILTIN_AVATAR_SUBJECT_PROMPTS[card.id];
  if (builtin) return builtin;
  const cleanTitle = card.title.trim() || 'study companion';
  const snippet = card.systemPrompt.replace(/\s+/g, ' ').trim().slice(0, 80);
  return `close-up head and shoulders portrait focus, looking directly at viewer, lively expressive facial expression matching "${cleanTitle}" (${snippet || 'confident warm gaze'}), soft flattering rim light`;
}

export function composeFullAvatarPrompt(
  subjectPrompt: string,
  stylePresetOrId: AvatarStylePresetId | AvatarStylePreset,
  options?: {
    presets?: readonly AvatarStylePreset[];
    spriteStyleLock?: string;
    appearancePromptNormal?: string;
  }
): string {
  const sourceList = options?.presets ?? DEFAULT_AVATAR_STYLE_PRESETS;
  const preset =
    typeof stylePresetOrId === 'string'
      ? sourceList.find((p) => p.id === stylePresetOrId) ??
        DEFAULT_AVATAR_STYLE_PRESETS.find((p) => p.id === stylePresetOrId) ??
        DEFAULT_AVATAR_STYLE_PRESETS[0]
      : stylePresetOrId;

  const cleanDna = (options?.appearancePromptNormal || '')
    .trim()
    .replace(/[,.，。]+$/, '');
  const cleanSubject = subjectPrompt.trim().replace(/[,.，。]+$/, '');
  const cleanLock = preset.framingLock.trim().replace(/^[,.，。]+/, '');

  const dnaBlock =
    preset.id === 'chibi_icon' && cleanDna
      ? `${CHIBI_AVATAR_PROPORTION_PREFIX} ${cleanDna}`
      : cleanDna;

  if (preset.id === 'sync_sprite') {
    const extractedStyle = extractAvatarStyleFromSpriteLock(options?.spriteStyleLock);
    return [dnaBlock, cleanSubject, extractedStyle, cleanLock]
      .filter(Boolean)
      .join(', ');
  }

  return [dnaBlock, cleanSubject, cleanLock].filter(Boolean).join(', ');
}

export function composeAvatarNegativePrompt(
  baseNegativePrompt: string,
  preset?: Pick<AvatarStylePreset, 'negativeSuffix'> | null
): string {
  const base = baseNegativePrompt.trim().replace(/[,.，。]+$/, '');
  const extra = (preset?.negativeSuffix ?? '').trim().replace(/^[,.，。]+/, '');
  if (!extra) return base;
  if (!base) return extra;
  return `${base}, ${extra}`;
}

export function mergeAvatarGalleryEntries(
  customItems: StoredAvatarGalleryItem[],
  builtinItems: readonly AvatarGalleryEntry[],
  categoryFilter: AvatarGalleryCategoryId = 'all'
): AvatarGalleryEntry[] {
  const customEntries: AvatarGalleryEntry[] = customItems.map((it) => {
    const normalizedCategory: Exclude<AvatarGalleryCategoryId, 'all'> =
      it.category === 'ai_generated' || it.category === 'custom_upload'
        ? it.category
        : 'portrait';
    return {
      id: it.id,
      category: normalizedCategory,
      title: it.title,
      subtitle:
        it.engine === 'sprite_crop'
          ? '立绘精裁'
          : it.engine === 'comfyui'
          ? 'ComfyUI 提示词生成'
          : it.engine === 'gemini'
          ? 'Gemini 提示词生成'
          : '本地上传头像',
      imageUrl: it.dataUrl,
      isBuiltin: false,
      prompt: it.prompt,
      engine: it.engine,
      createdAt: it.createdAt,
    };
  });

  const combined = [...customEntries, ...builtinItems];
  if (categoryFilter === 'all') return combined;
  return combined.filter((item) => item.category === categoryFilter);
}
