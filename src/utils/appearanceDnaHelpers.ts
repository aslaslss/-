import type { CharacterCard, SpriteVariant } from '../types/companion';

export const BUILTIN_LILU_ID = 'builtin-lilu';
export const BUILTIN_MENTOR_ID = 'builtin-mentor';
export const BUILTIN_HANARI_ID = 'builtin-hanari';
export const BUILTIN_RINYA_ID = 'builtin-rinya';
export const BUILTIN_MILKFROG_ID = 'builtin-milkfrog';

export const MILKFROG_IDLE_AVATAR = '/assets/images/milkfrog_avatar.webp';

export const BUILTIN_APPEARANCE_PROMPTS_NORMAL: Record<string, string> = {
  [BUILTIN_LILU_ID]:
    'anime girl, lavender-silver wavy long hair, tall black bunny ears headband with a pastel pink ribbon bow, glowing violet eyes, fair skin, dark purple gothic academy dress with pink necktie and fitted pleats, slender youthful physique',
  [BUILTIN_MENTOR_ID]:
    'intelligent female medical professor, neat deep chestnut brown hair bun, delicate thin metal-framed glasses, sharp calm brown eyes, crisp white lab coat over a dark teal collared shirt and tailored dark skirt, poised mature slender physique',
  [BUILTIN_HANARI_ID]:
    'gentle warm anime senior female student, soft caramel brown shoulder-length hair with a small sakura pink hairclip, warm smiling hazel eyes with light blush, clean white lab coat over a pastel sakura pink knit sweater, soft graceful physique',
  [BUILTIN_RINYA_ID]:
    'cool aloof tall anime woman, sleek jet-black long straight hair with subtle icy blue sheen, sharp piercing ice-blue eyes, pale porcelain skin, tailored obsidian black blazer over a fitted black turtleneck with delicate silver pendant necklace, tall slender physique',
  [BUILTIN_MILKFROG_ID]:
    'smooth matte 3D vinyl designer toy yellow frog creature with no neck, chubby pear-shaped warm egg-yolk yellow body transitioning into a large round cream-beige belly, slightly protruding sage-green ringed eyes with round black pupils, tiny flat mouth, short yellow arms with dark olive-brown 4-finger hands and stubby 3-toed webbed feet',
};

export const BUILTIN_APPEARANCE_PROMPTS_CHIBI: Record<string, string> = {
  [BUILTIN_LILU_ID]:
    'chibi 2-head-tall super-deformed anime girl, big lavender-silver wavy hair, oversized black bunny ears headband with pastel pink bow, large sparkling violet eyes, soft round cheeks, simplified dark purple gothic academy uniform with cute pink bow tie, tiny cute proportions',
  [BUILTIN_MENTOR_ID]:
    'chibi 2-head-tall super-deformed female professor, cute neat chestnut brown hair bun, oversized thin round metal glasses, sharp little brown eyes, round cheeks, mini crisp white lab coat over dark teal collared shirt, adorable tiny professor proportions',
  [BUILTIN_HANARI_ID]:
    'chibi 2-head-tall super-deformed warm anime girl, fluffy caramel brown shoulder-length hair with sakura pink hairclip, big bright hazel eyes with rosy cheeks, cozy white mini lab coat over pastel pink knit sweater, cute round proportions',
  [BUILTIN_RINYA_ID]:
    'chibi 2-head-tall super-deformed cool anime woman, sleek jet-black straight hair with icy blue highlights, sharp adorable ice-blue eyes, mini tailored black blazer over black turtleneck with tiny silver pendant, compact cute proportions',
  [BUILTIN_MILKFROG_ID]:
    'chibi super-deformed miniature matte 3D vinyl toy yellow frog mascot, extra round plump egg-yolk yellow body with big cream-beige belly, oversized cute sage-green ringed eyes with round black pupils, tiny flat mouth, stubby little limbs with dark olive-brown pads',
};

export function getDefaultAppearancePromptsForCard(
  cardOrId:
    | string
    | Pick<CharacterCard, 'id' | 'name' | 'title' | 'systemPrompt'>
): { normal: string; chibi: string } {
  const id = typeof cardOrId === 'string' ? cardOrId : cardOrId.id;
  if (BUILTIN_APPEARANCE_PROMPTS_NORMAL[id]) {
    return {
      normal: BUILTIN_APPEARANCE_PROMPTS_NORMAL[id],
      chibi:
        BUILTIN_APPEARANCE_PROMPTS_CHIBI[id] ??
        BUILTIN_APPEARANCE_PROMPTS_NORMAL[id],
    };
  }
  const cleanName =
    typeof cardOrId === 'string'
      ? 'Medical Study Companion'
      : cardOrId.name.trim() || 'Medical Study Companion';
  const cleanTitle =
    typeof cardOrId === 'string'
      ? 'anime scholar companion'
      : cardOrId.title.trim() || 'anime scholar companion';
  return {
    normal: `anime medical study companion character "${cleanName}" (${cleanTitle}), expressive detailed eyes, distinctive hairstyle and neat hair accessory, stylish academic white lab coat over tailored uniform collar, balanced youthful physique`,
    chibi: `chibi 2-head-tall super-deformed anime companion "${cleanName}" (${cleanTitle}), oversized sparkling eyes, soft round cheeks, iconic hairstyle with cute simplified hair accessory, mini academic white lab coat outfit, adorable tiny proportions`,
  };
}

export const DEFAULT_STYLE_LOCK_NORMAL =
  'anime game character standing sprite, full body from head to toe, cel-shaded illustration, crisp clean lineart, high detail, centered composition, isolated on a solid pure white background (#FFFFFF), no background elements, no floor shadow, no text, no watermark';

export const DEFAULT_STYLE_LOCK_CHIBI =
  'chibi 2-head-tall anime character figurine sprite, super deformed cute proportions, full body standing pose, crisp clean lineart, vibrant colors, centered, isolated on a solid pure white background (#FFFFFF), no background props, no drop shadow, no text';

export const BUILTIN_SPRITE_SUBJECT_PROMPTS: Record<string, string> = {
  [BUILTIN_LILU_ID]:
    'holding tarot-like study cards in one hand, playful confident smug wink pose, dynamic natural weight shift',
  [BUILTIN_MENTOR_ID]:
    'holding a medical clipboard in one hand and adjusting glasses with the other, poised authoritative stance, calm sharp expression',
  [BUILTIN_HANARI_ID]:
    'hugging a textbook notebook warmly against chest, friendly encouraging smile, gentle slight head tilt, approachable posture',
  [BUILTIN_RINYA_ID]:
    'standing tall with arms lightly folded, calm commanding gaze, cool composed expression',
  [BUILTIN_MILKFROG_ID]:
    'short arms resting politely on round belly, standing upright facing forward, deadpan cute hilarious blank stare',
};

export function getDefaultSubjectPromptForCharacter(
  card: Pick<CharacterCard, 'id' | 'name' | 'title' | 'systemPrompt'>
): string {
  const builtin = BUILTIN_SPRITE_SUBJECT_PROMPTS[card.id];
  if (builtin) return builtin;

  const snippet = card.systemPrompt
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  return `expressive standing pose, holding study notes or medical reference tablet, lively facial expression matching persona (${snippet || card.title.trim() || 'confident study companion'})`;
}

export function getDefaultStyleLock(variant: SpriteVariant): string {
  return variant === 'chibi'
    ? DEFAULT_STYLE_LOCK_CHIBI
    : DEFAULT_STYLE_LOCK_NORMAL;
}

export function composeFullSpritePrompt(
  subjectPrompt: string,
  variant: SpriteVariant,
  customStyleLock?: string,
  appearancePrompt?: string
): string {
  const appearance = (appearancePrompt || '').trim().replace(/[,.，。]+$/, '');
  const subject = subjectPrompt.trim().replace(/[,.，。]+$/, '');
  const styleLock = (customStyleLock?.trim() || getDefaultStyleLock(variant)).replace(
    /^[,.，。]+/,
    ''
  );
  return [appearance, subject, styleLock].filter(Boolean).join(', ');
}
