import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AVATAR_GALLERY_CATEGORIES,
  AVATAR_STYLE_PRESETS,
  BUILTIN_AVATAR_SUBJECT_PROMPTS,
  CHIBI_AVATAR_PROPORTION_PREFIX,
  DEFAULT_AVATAR_STYLE_PRESETS,
  composeAvatarNegativePrompt,
  composeFullAvatarPrompt,
  createCustomAvatarStylePreset,
  deleteCustomAvatarStylePreset,
  extractAvatarStyleFromSpriteLock,
  getDefaultAvatarPromptForCharacter,
  mergeAvatarGalleryEntries,
  restoreBuiltinAvatarStylePreset,
  type AvatarGalleryEntry,
} from './avatarGalleryHelpers.ts';
import {
  composeFullSpritePrompt,
  getDefaultAppearancePromptsForCard,
} from './appearanceDnaHelpers.ts';
import type { StoredAvatarGalleryItem } from './modelDb.ts';

test('BUILTIN_AVATAR_SUBJECT_PROMPTS provides crafted portrait prompts for all 5 built-in characters', () => {
  const expectedIds = [
    'builtin-lilu',
    'builtin-mentor',
    'builtin-hanari',
    'builtin-rinya',
    'builtin-milkfrog',
  ];
  for (const id of expectedIds) {
    assert.ok(BUILTIN_AVATAR_SUBJECT_PROMPTS[id]?.length > 30, `missing prompt for ${id}`);
  }
});

test('getDefaultAvatarPromptForCharacter focuses strictly on expression/framing decoupled from spritePrompt appearance', () => {
  assert.equal(
    getDefaultAvatarPromptForCharacter({
      id: 'builtin-rinya',
      name: '凛夜',
      title: '冷御姐',
      systemPrompt: 'test',
    }),
    BUILTIN_AVATAR_SUBJECT_PROMPTS['builtin-rinya']
  );

  const customPrompt = getDefaultAvatarPromptForCharacter({
    id: 'custom-1',
    name: '林小星',
    title: '医学生',
    systemPrompt: '认真笔记',
    spritePrompt: 'holding glowing tablet in full-body standing pose',
  });
  assert.match(customPrompt, /portrait focus/);
  assert.match(customPrompt, /医学生/);
  assert.equal(/holding glowing tablet/i.test(customPrompt), false);

  const fallback = getDefaultAvatarPromptForCharacter({
    id: 'custom-2',
    name: '周医生',
    title: '外科导师',
    systemPrompt: '严谨循证医学指导',
  });
  assert.match(fallback, /外科导师/);
  assert.match(fallback, /严谨循证医学指导/);
});

test('composeFullAvatarPrompt injects appearancePromptNormal before subject and framingLock, and handles chibi_icon + sync_sprite', () => {
  const full = composeFullAvatarPrompt(
    'calm confident smile looking at viewer。。',
    'painterly',
    {
      appearancePromptNormal: 'silver hair anime scholar with glasses, white lab coat,',
    }
  );
  const painterly = AVATAR_STYLE_PRESETS.find((p) => p.id === 'painterly')!;
  assert.equal(
    full,
    `silver hair anime scholar with glasses, white lab coat, calm confident smile looking at viewer, ${painterly.framingLock}`
  );

  // chibi_icon prepends CHIBI_AVATAR_PROPORTION_PREFIX right before normal DNA (never reads chibi DNA)
  const chibiFull = composeFullAvatarPrompt('sparkling joyful smile', 'chibi_icon', {
    appearancePromptNormal: 'crimson eyes, silver short bob hair, black ribbon headband',
  });
  assert.ok(
    chibiFull.startsWith(
      `${CHIBI_AVATAR_PROPORTION_PREFIX} crimson eyes, silver short bob hair, black ribbon headband, sparkling joyful smile,`
    )
  );

  const spriteStyleLock =
    'anime game character standing sprite, full body from head to toe, cel-shaded illustration, crisp clean lineart, high detail, centered composition, isolated on a solid pure white background (#FFFFFF), no floor shadow, no text';
  const extracted = extractAvatarStyleFromSpriteLock(spriteStyleLock);
  assert.ok(extracted.includes('cel-shaded illustration'));
  assert.ok(extracted.includes('crisp clean lineart'));
  assert.equal(/full body|pure white|#FFFFFF|standing/i.test(extracted), false);

  const synced = composeFullAvatarPrompt('gentle smile', 'sync_sprite', {
    spriteStyleLock,
    appearancePromptNormal: 'emerald eyes, brown braid hair, girl in white coat',
  });
  assert.ok(synced.startsWith('emerald eyes, brown braid hair, girl in white coat, gentle smile,'));
  assert.ok(synced.includes('cel-shaded illustration'));
  assert.ok(synced.includes('square 1:1 anime character avatar portrait'));
  assert.equal(/#FFFFFF|full body from head to toe/i.test(synced), false);
});

test('composeFullSpritePrompt orders [appearance, subject, styleLock] cleanly and built-in cards have pure DNA defaults', () => {
  const dna = getDefaultAppearancePromptsForCard('builtin-lilu');
  assert.ok(dna.normal.length > 30);
  assert.ok(dna.chibi.includes('chibi 2-head-tall'));
  assert.equal(/#FFFFFF|pure white background/i.test(dna.normal), false);

  const assembled = composeFullSpritePrompt(
    'holding flashcards playfully,',
    'normal',
    'cel-shaded, pure white background (#FFFFFF)',
    dna.normal
  );
  assert.ok(assembled.startsWith(dna.normal));
  assert.ok(assembled.includes('holding flashcards playfully, cel-shaded, pure white background (#FFFFFF)'));

  const customDna = getDefaultAppearancePromptsForCard({
    id: 'custom-doc',
    name: '陈学姐',
    title: '临床学霸',
    systemPrompt: '温柔',
  });
  assert.match(customDna.normal, /陈学姐/);
  assert.match(customDna.chibi, /chibi 2-head-tall/);
});

test('custom avatar style preset CRUD and negative prompt composition work cleanly', () => {
  const base = DEFAULT_AVATAR_STYLE_PRESETS.map((p) => ({ ...p }));
  assert.equal(base.length, 5);
  assert.ok(base.some((p) => p.id === 'sync_sprite'));

  const { nextList, created } = createCustomAvatarStylePreset(
    {
      label: '赛博霓虹',
      framingLock: 'square 1:1 cyber neon avatar portrait',
      negativeSuffix: 'blurry neon',
    },
    base
  );
  assert.equal(nextList.length, 6);
  assert.equal(created.isBuiltin, false);

  const modifiedBuiltinList = nextList.map((p) =>
    p.id === 'cel_bust' ? { ...p, framingLock: 'edited lock' } : p
  );
  const restored = restoreBuiltinAvatarStylePreset('cel_bust', modifiedBuiltinList);
  assert.equal(
    restored.find((p) => p.id === 'cel_bust')?.framingLock,
    DEFAULT_AVATAR_STYLE_PRESETS[0].framingLock
  );

  // Built-in presets cannot be deleted via deleteCustomAvatarStylePreset
  const afterAttemptDeleteBuiltin = deleteCustomAvatarStylePreset('cel_bust', restored);
  assert.equal(afterAttemptDeleteBuiltin.length, 6);

  const afterDeleteCustom = deleteCustomAvatarStylePreset(created.id, restored);
  assert.equal(afterDeleteCustom.length, 5);

  assert.equal(
    composeAvatarNegativePrompt('lowres, bad hands,', { negativeSuffix: 'full body' }),
    'lowres, bad hands, full body'
  );
});

test('mergeAvatarGalleryEntries puts custom items first, labels sprite_crop cleanly, and filters by category', () => {
  const customItems: StoredAvatarGalleryItem[] = [
    {
      id: 'custom_ai_1',
      category: 'ai_generated',
      title: '自定义 AI 头像',
      dataUrl: 'data:image/jpeg;base64,AAA',
      prompt: 'test prompt',
      engine: 'comfyui',
      createdAt: 2000,
    },
    {
      id: 'custom_crop_1',
      category: 'portrait',
      title: '立绘精裁头像',
      dataUrl: 'data:image/png;base64,CCC',
      engine: 'sprite_crop',
      createdAt: 1500,
    },
    {
      id: 'custom_up_1',
      category: 'custom_upload',
      title: '本地上传头像',
      dataUrl: 'data:image/jpeg;base64,BBB',
      engine: 'upload',
      createdAt: 1000,
    },
  ];

  const builtinMock: AvatarGalleryEntry[] = [
    {
      id: 'b_portrait_1',
      category: 'portrait',
      title: '基础默认 1',
      subtitle: 'built-in',
      imageUrl: '/p1.png',
      isBuiltin: true,
    },
    {
      id: 'b_portrait_2',
      category: 'portrait',
      title: '基础默认 2',
      subtitle: 'built-in',
      imageUrl: '/p2.png',
      isBuiltin: true,
    },
  ];

  const all = mergeAvatarGalleryEntries(customItems, builtinMock, 'all');
  assert.equal(all.length, 5);
  assert.equal(all[0].id, 'custom_ai_1');
  assert.equal(all[0].subtitle, 'ComfyUI 提示词生成');
  assert.equal(all[0].isBuiltin, false);
  assert.equal(all[1].subtitle, '立绘精裁');
  assert.equal(all[2].subtitle, '本地上传头像');

  const onlyAi = mergeAvatarGalleryEntries(customItems, builtinMock, 'ai_generated');
  assert.deepEqual(
    onlyAi.map((x) => x.id),
    ['custom_ai_1']
  );

  const onlyPortrait = mergeAvatarGalleryEntries(customItems, builtinMock, 'portrait');
  assert.deepEqual(
    onlyPortrait.map((x) => x.id),
    ['custom_crop_1', 'b_portrait_1', 'b_portrait_2']
  );

  // Verify only the 4 clean category definitions exist
  assert.deepEqual(
    AVATAR_GALLERY_CATEGORIES.map((c) => c.id),
    ['all', 'ai_generated', 'custom_upload', 'portrait']
  );
});
