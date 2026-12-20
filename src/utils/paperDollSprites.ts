import type {
  SpriteGenModelId,
  SpriteVariant,
} from '../types/companion';
import {
  BUILTIN_HANARI_ID,
  BUILTIN_LILU_ID,
  BUILTIN_MENTOR_ID,
  BUILTIN_MILKFROG_ID,
  BUILTIN_RINYA_ID,
} from './appearanceDnaHelpers';

// Pre-built AI high-precision paper doll sprite assets
import liluNormalSprite from '../assets/images/lilu_sprite_normal.png';
import liluChibiSprite from '../assets/images/lilu_sprite_chibi.png';
import mentorNormalSprite from '../assets/images/mentor_sprite_normal.png';
import mentorChibiSprite from '../assets/images/mentor_sprite_chibi.png';
import hanariNormalSprite from '../assets/images/hanari_sprite_normal.png';
import hanariChibiSprite from '../assets/images/hanari_sprite_chibi.png';
import rinyaNormalSprite from '../assets/images/rinya_sprite_normal.png';
import rinyaChibiSprite from '../assets/images/rinya_sprite_chibi.png';
import milkfrogNormalSprite from '../assets/images/milkfrog_sprite_normal_1795424474423.jpg';

export interface PrebuiltSpriteEntry {
  normal: string;
  chibi?: string;
}

/**
 * 9 pre-built AI high-precision sprites:
 * - 4 humanoid characters each have both Normal full-body & Chibi 2-head sprites
 * - Milk Frog has its iconic Normal proportion reference-matched sprite
 */
export const PREBUILT_PAPER_SPRITES: Record<string, PrebuiltSpriteEntry> = {
  [BUILTIN_LILU_ID]: {
    normal: liluNormalSprite,
    chibi: liluChibiSprite,
  },
  [BUILTIN_MENTOR_ID]: {
    normal: mentorNormalSprite,
    chibi: mentorChibiSprite,
  },
  [BUILTIN_HANARI_ID]: {
    normal: hanariNormalSprite,
    chibi: hanariChibiSprite,
  },
  [BUILTIN_RINYA_ID]: {
    normal: rinyaNormalSprite,
    chibi: rinyaChibiSprite,
  },
  [BUILTIN_MILKFROG_ID]: {
    normal: milkfrogNormalSprite,
  },
};

export function getPrebuiltPaperSpriteUrl(
  characterId: string,
  variant: SpriteVariant
): { url: string; matchedVariant: SpriteVariant } | null {
  const entry = PREBUILT_PAPER_SPRITES[characterId];
  if (!entry) return null;
  if (variant === 'chibi' && entry.chibi) {
    return { url: entry.chibi, matchedVariant: 'chibi' };
  }
  if (variant === 'normal' && entry.normal) {
    return { url: entry.normal, matchedVariant: 'normal' };
  }
  // Automatically reuse the other available pre-built variant if target doesn't exist
  if (entry.normal) {
    return { url: entry.normal, matchedVariant: 'normal' };
  }
  if (entry.chibi) {
    return { url: entry.chibi, matchedVariant: 'chibi' };
  }
  return null;
}

export {
  BUILTIN_SPRITE_SUBJECT_PROMPTS,
  DEFAULT_STYLE_LOCK_CHIBI,
  DEFAULT_STYLE_LOCK_NORMAL,
  composeFullSpritePrompt,
  getDefaultStyleLock,
  getDefaultSubjectPromptForCharacter,
} from './appearanceDnaHelpers';

export interface SpriteGenModelOption {
  id: SpriteGenModelId;
  label: string;
  hint: string;
}

export const SPRITE_GEN_MODELS: SpriteGenModelOption[] = [
  {
    id: 'gemini-nano-banana-2.1',
    label: 'Nano Banana 2.1（高精优先）',
    hint: '细节与立绘一致性最高，支持 1K 画质，失败自动降级',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Nano Banana Lite（极速）',
    hint: '轻量快速出图，适合高频调试提示词',
  },
  {
    id: 'gemini-2.5-flash-image',
    label: 'Gemini 2.5 Flash Image',
    hint: '经典原生图文生图接口，自动衔接备用通道',
  },
  {
    id: 'imagen-3.0-generate-002',
    label: 'Imagen 3（纯生图备用）',
    hint: '专用 Imagen 图像生成模型，输出标准 PNG',
  },
];
