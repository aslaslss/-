import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { CLINICAL_CHAPTERS, CLINICAL_QUESTIONS } from '../data/clinicalMedicine';
import { gradeQuestion } from './quizLogic';
import {
  BUILTIN_LIVE2D_MODELS,
  BUILTIN_LIVE2D_SENKO_ID,
  BUILTIN_LIVE2D_SENKO_URL,
  CUBISM4_CORE_MIRRORS,
  buildCandidateUrlsForModelUrl,
  guessMimeType,
  inspectMoc3Version,
  isBuiltinLive2dModelId,
  packFolderFilesToZipFile,
  parseLenientJson,
  resolveLive2dModelForCharacter,
  unpackLive2dZipToObjectUrls,
  validateLive2dZipFile,
} from './live2dRuntime';
import { MILKFROG_IDLE_AVATAR } from './appearanceDnaHelpers';
import {
  BUILTIN_BANK_ID,
  BUILTIN_CLINICAL_BANK_ID,
  BUILTIN_PHARMA_BANK_ID,
  BUILTIN_PPT_BANK_ID,
  createBuiltinBanks,
  isBuiltinBankId,
} from './storage';

function makeMoc3Header(version: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(16);
  buf[0] = 0x4d; // 'M'
  buf[1] = 0x4f; // 'O'
  buf[2] = 0x43; // 'C'
  buf[3] = 0x33; // '3'
  buf[4] = version;
  return buf;
}

const TINY_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

test('clinical medicine built-in bank has 6 chapters and 141 valid questions', () => {
  assert.equal(CLINICAL_CHAPTERS.length, 6);
  assert.equal(CLINICAL_QUESTIONS.length, 141);

  const chapterIds = new Set(CLINICAL_CHAPTERS.map((c) => c.id));
  const ids = new Set<string>();
  let singleCount = 0;
  let multipleCount = 0;
  let fillBlankCount = 0;

  for (const q of CLINICAL_QUESTIONS) {
    assert.ok(!ids.has(q.id), `duplicate question id ${q.id}`);
    ids.add(q.id);
    assert.ok(chapterIds.has(q.chapterId), `invalid chapterId ${q.chapterId} on ${q.id}`);
    assert.ok(q.stem.trim().length > 0, `empty stem on ${q.id}`);
    assert.ok(q.explanation.trim().length > 0, `empty explanation on ${q.id}`);

    if (q.type === 'single') {
      singleCount += 1;
      assert.ok(Array.isArray(q.options) && q.options.length >= 4, `single options invalid on ${q.id}`);
      assert.equal(q.correctAnswers.length, 1, `single correctAnswers length invalid on ${q.id}`);
      assert.ok(
        q.options.some((opt) => opt.key === q.correctAnswers[0]),
        `single answer ${String(q.correctAnswers[0])} missing from options on ${q.id}`
      );
    } else if (q.type === 'multiple') {
      multipleCount += 1;
      assert.ok(Array.isArray(q.options) && q.options.length >= 4, `multiple options invalid on ${q.id}`);
      assert.ok(q.correctAnswers.length >= 2, `multiple correctAnswers invalid on ${q.id}`);
      for (const ansKey of q.correctAnswers) {
        assert.ok(
          q.options.some((opt) => opt.key === ansKey),
          `multiple answer ${ansKey} missing from options on ${q.id}`
        );
      }
    } else if (q.type === 'fill_blank') {
      fillBlankCount += 1;
      assert.ok(Array.isArray(q.answers) && q.answers.length >= 1, `fill_blank answers invalid on ${q.id}`);
      assert.ok(q.answers.every((slot) => Array.isArray(slot) && slot.length >= 1), `fill_blank slot empty on ${q.id}`);
    } else {
      assert.fail(`unexpected question type ${q.type} on ${q.id}`);
    }
  }

  assert.equal(singleCount, 95);
  assert.equal(multipleCount, 4);
  assert.equal(fillBlankCount, 42);
});

test('clinical medicine questions grade accurately for single, multiple, and fill_blank types', () => {
  const firstSingle = CLINICAL_QUESTIONS.find((q) => q.type === 'single')!;
  assert.equal(gradeQuestion(firstSingle, firstSingle.correctAnswers), true);
  assert.equal(gradeQuestion(firstSingle, ['Z']), false);

  const firstMultiple = CLINICAL_QUESTIONS.find((q) => q.type === 'multiple')!;
  assert.equal(gradeQuestion(firstMultiple, firstMultiple.correctAnswers), true);
  assert.equal(gradeQuestion(firstMultiple, ['A']), false);

  const firstFill = CLINICAL_QUESTIONS.find((q) => q.type === 'fill_blank')!;
  const canonicalInputs = (firstFill.answers ?? []).map((slot) => slot[0]);
  assert.equal(gradeQuestion(firstFill, canonicalInputs), true);
  assert.equal(gradeQuestion(firstFill, canonicalInputs.map(() => '错误答案')), false);
});

test('built-in bank catalog includes 临床医学概论, 临床药物治疗, and ppt题 while retiring 医学统计学', () => {
  const builtins = createBuiltinBanks();
  assert.equal(builtins.length, 3);
  assert.equal(builtins[0].id, BUILTIN_CLINICAL_BANK_ID);
  assert.equal(builtins[0].name, '临床医学概论');
  assert.equal(builtins[0].questions.length, 141);
  assert.equal(builtins[1].id, BUILTIN_PHARMA_BANK_ID);
  assert.equal(builtins[1].name, '临床药物治疗');
  assert.equal(builtins[1].questions.length, 113);
  assert.equal(builtins[1].chapters.length, 39);
  assert.equal(builtins[2].id, BUILTIN_PPT_BANK_ID);
  assert.equal(builtins[2].name, 'ppt题');
  assert.equal(builtins[2].questions.length, 84);
  assert.equal(builtins[2].chapters.length, 28);

  assert.equal(isBuiltinBankId(BUILTIN_CLINICAL_BANK_ID), true);
  assert.equal(isBuiltinBankId(BUILTIN_PHARMA_BANK_ID), true);
  assert.equal(isBuiltinBankId(BUILTIN_PPT_BANK_ID), true);
  assert.equal(isBuiltinBankId(BUILTIN_BANK_ID), false);
  assert.equal(isBuiltinBankId('custom-bank-1'), false);
});

test('built-in Senko Live2D model is registered and Cubism 4 mirrors drop legacy 1.0.2', () => {
  assert.equal(
    BUILTIN_LIVE2D_SENKO_URL,
    'https://raw.githubusercontent.com/Eikanya/Live2d-model/master/Live2D/Senko_Normals/senko.model3.json'
  );
  assert.equal(isBuiltinLive2dModelId(BUILTIN_LIVE2D_SENKO_ID), true);
  assert.equal(BUILTIN_LIVE2D_MODELS.length >= 1, true);
  assert.equal(BUILTIN_LIVE2D_MODELS[0].id, BUILTIN_LIVE2D_SENKO_ID);
  assert.equal(BUILTIN_LIVE2D_MODELS[0].isBuiltin, true);

  const resolvedDefault = resolveLive2dModelForCharacter(
    { live2dModelId: undefined },
    [...BUILTIN_LIVE2D_MODELS]
  );
  assert.equal(resolvedDefault?.id, BUILTIN_LIVE2D_SENKO_ID);
  assert.equal(resolvedDefault?.primaryUrl, BUILTIN_LIVE2D_SENKO_URL);
  assert.equal(resolvedDefault?.expectsCubism4, true);

  const candidates = buildCandidateUrlsForModelUrl(BUILTIN_LIVE2D_SENKO_URL);
  assert.equal(candidates[0], BUILTIN_LIVE2D_SENKO_URL);
  assert.match(candidates[1] ?? '', /^https:\/\/fastly\.jsdelivr\.net\/gh\/Eikanya\/Live2d-model@master\//);
  assert.match(candidates[2] ?? '', /^https:\/\/cdn\.jsdelivr\.net\/gh\/Eikanya\/Live2d-model@master\//);

  assert.equal(
    CUBISM4_CORE_MIRRORS[0],
    'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js'
  );
  assert.equal(
    CUBISM4_CORE_MIRRORS.some((u) => u.includes('1.0.2')),
    false
  );
  assert.ok(CUBISM4_CORE_MIRRORS.some((u) => u.includes('fastly.jsdelivr.net')));
  assert.ok(CUBISM4_CORE_MIRRORS.some((u) => u.includes('cdn.jsdelivr.net')));
});

test('parseLenientJson handles BOM, comments, trailing commas, and keeps URLs intact', () => {
  const raw = `\uFEFF{
    // single line comment
    "url": "https://example.com/a//b/*keep*/",
    /* block
       comment */
    "Textures": ["tex_00.png",],
  }`;
  const parsed = parseLenientJson<{ url: string; Textures: string[] }>(raw);
  assert.equal(parsed.url, 'https://example.com/a//b/*keep*/');
  assert.deepEqual(parsed.Textures, ['tex_00.png']);
});

test('inspectMoc3Version distinguishes Cubism 3~4 (MOC3 v1..4) from Cubism 5 (MOC3 v5+)', () => {
  const v4 = inspectMoc3Version(makeMoc3Header(4));
  assert.equal(v4.isValidMoc3, true);
  assert.equal(v4.version, 4);
  assert.equal(v4.isCubism5, false);
  assert.equal(v4.label, 'Cubism 3~4 (MOC3 v4)');

  const v5 = inspectMoc3Version(makeMoc3Header(5));
  assert.equal(v5.isValidMoc3, true);
  assert.equal(v5.version, 5);
  assert.equal(v5.isCubism5, true);
  assert.equal(v5.label, 'Cubism 5 (MOC3 v5)');
});

test('Live2D zip parser sniffs non-standard index.json (Cubism 4 & Cubism 2) and skips backup dirs', async () => {
  const zipC4 = new JSZip();
  zipC4.file(
    'backup/old.model3.json',
    JSON.stringify({
      FileReferences: { Moc: 'old.moc3', Textures: ['old.png'] },
    })
  );
  zipC4.file(
    'hero/index.json',
    `\uFEFF{
      // hand-edited index.json without .model3.json suffix
      "Version": 3,
      "FileReferences": {
        "Moc": "hero.moc3",
        "Textures": ["textures/00.webp",],
      },
    }`
  );
  zipC4.file('hero/hero.moc3', makeMoc3Header(4));
  zipC4.file('hero/textures/00.webp', TINY_PNG_BYTES);

  const blobC4 = await zipC4.generateAsync({ type: 'blob' });
  const infoC4 = await validateLive2dZipFile(blobC4);
  assert.equal(infoC4.isCubism4, true);
  assert.equal(infoC4.entryPath, 'hero/index.json');
  assert.equal(infoC4.moc3Version, 4);
  assert.equal(infoC4.generationLabel, 'Cubism 3~4 (MOC3 v4)');
  assert.equal(infoC4.isCubism5, false);
  assert.equal(infoC4.textureCount, 1);

  const zipC2 = new JSZip();
  zipC2.file(
    'chibi/index.json',
    JSON.stringify({
      model: 'chibi.moc',
      textures: ['tex.png'],
    })
  );
  zipC2.file('chibi/chibi.moc', new Uint8Array([0x6d, 0x6f, 0x63, 0x32]));
  zipC2.file('chibi/tex.png', TINY_PNG_BYTES);

  const blobC2 = await zipC2.generateAsync({ type: 'blob' });
  const infoC2 = await validateLive2dZipFile(blobC2);
  assert.equal(infoC2.isCubism4, false);
  assert.equal(infoC2.entryPath, 'chibi/index.json');
  assert.equal(infoC2.generationLabel, 'Cubism 2.1');
});

test('VTube Studio package injects stray .exp3.json & .motion3.json without duplicates and adds EyeBlink/LipSync Groups', async () => {
  const zip = new JSZip();
  zip.file(
    'vts_avatar/avatar.model3.json',
    JSON.stringify({
      Version: 3,
      FileReferences: {
        Moc: 'avatar.moc3',
        Textures: ['avatar.2048/texture_00.png'],
        Expressions: [{ Name: 'Smile', File: 'expressions/smile.exp3.json' }],
      },
      Groups: [],
    })
  );
  zip.file('vts_avatar/avatar.vtube.json', JSON.stringify({ Name: 'VTS Avatar' }));
  zip.file('vts_avatar/avatar.moc3', makeMoc3Header(4));
  zip.file('vts_avatar/avatar.2048/texture_00.png', TINY_PNG_BYTES);
  zip.file('vts_avatar/expressions/smile.exp3.json', JSON.stringify({ Type: 'Live2D Expression' }));
  zip.file('vts_avatar/expressions/blush.exp3.json', JSON.stringify({ Type: 'Live2D Expression' }));
  zip.file('vts_avatar/motions/idle_01.motion3.json', JSON.stringify({ Version: 3 }));
  zip.file('vts_avatar/motions/wave.motion3.json', JSON.stringify({ Version: 3 }));

  const blob = await zip.generateAsync({ type: 'blob' });
  const validated = await validateLive2dZipFile(blob);
  assert.equal(validated.hasVtubeConfig, true);
  assert.equal(validated.injectedExpressionCount, 1);
  assert.equal(validated.injectedMotionCount, 2);

  const unpacked = await unpackLive2dZipToObjectUrls(blob);
  try {
    assert.equal(unpacked.hasVtubeConfig, true);
    assert.equal(unpacked.injectedExpressionCount, 1);
    assert.equal(unpacked.injectedMotionCount, 2);

    const refs = unpacked.rewrittenJson.FileReferences as {
      Expressions: Array<{ Name: string; File: string }>;
      Motions: Record<string, Array<{ File: string }>>;
    };
    assert.equal(refs.Expressions.length, 2);
    assert.ok(refs.Expressions.some((e) => e.Name === 'Smile' && e.File.startsWith('blob:')));
    assert.ok(refs.Expressions.some((e) => e.Name === 'blush' && e.File.startsWith('blob:')));
    assert.equal(refs.Motions.Idle?.length, 1);
    assert.equal(refs.Motions.Motion?.length, 1);
    assert.ok(refs.Motions.Idle[0].File.startsWith('blob:'));

    const groups = unpacked.rewrittenJson.Groups as Array<{ Name: string; Ids: string[] }>;
    const eyeBlink = groups.find((g) => g.Name === 'EyeBlink');
    const lipSync = groups.find((g) => g.Name === 'LipSync');
    assert.deepEqual(eyeBlink?.Ids, ['ParamEyeLOpen', 'ParamEyeROpen']);
    assert.deepEqual(lipSync?.Ids, ['ParamMouthOpenY']);
  } finally {
    unpacked.revokeAll();
  }
});

test('multi-model zip exposes candidateEntries, honors preferredEntryPath, and warns on MOC3 v5', async () => {
  const zip = new JSZip();
  zip.file(
    'skin_a/normal.model3.json',
    JSON.stringify({
      FileReferences: { Moc: 'normal.moc3', Textures: ['tex.png'] },
    })
  );
  zip.file('skin_a/normal.moc3', makeMoc3Header(4));
  zip.file('skin_a/tex.png', TINY_PNG_BYTES);

  zip.file(
    'skin_b/sub/cubism5.model3.json',
    JSON.stringify({
      FileReferences: { Moc: 'cubism5.moc3', Textures: ['tex5.png'] },
    })
  );
  zip.file('skin_b/sub/cubism5.moc3', makeMoc3Header(5));
  zip.file('skin_b/sub/tex5.png', TINY_PNG_BYTES);

  const blob = await zip.generateAsync({ type: 'blob' });
  const defaultInfo = await validateLive2dZipFile(blob);
  assert.equal(defaultInfo.candidateEntries.length, 2);
  assert.equal(defaultInfo.entryPath, 'skin_a/normal.model3.json');
  assert.equal(defaultInfo.isCubism5, false);

  const v5Info = await validateLive2dZipFile(blob, 'skin_b/sub/cubism5.model3.json');
  assert.equal(v5Info.entryPath, 'skin_b/sub/cubism5.model3.json');
  assert.equal(v5Info.moc3Version, 5);
  assert.equal(v5Info.isCubism5, true);
  assert.equal(v5Info.generationLabel, 'Cubism 5 (MOC3 v5)');
  assert.match(v5Info.compatibilityWarning ?? '', /Cubism 5|MOC3 v5/);
});

test('packFolderFilesToZipFile bundles folder files into a valid Live2D zip and supports extended MIME types', async () => {
  const f1 = new File(
    [JSON.stringify({ FileReferences: { Moc: 'm.moc3', Textures: ['t.png'] } })],
    'm.model3.json',
    { type: 'application/json' }
  );
  Object.defineProperty(f1, 'webkitRelativePath', { value: 'MyAvatar/m.model3.json' });

  const f2 = new File([makeMoc3Header(4)], 'm.moc3');
  Object.defineProperty(f2, 'webkitRelativePath', { value: 'MyAvatar/m.moc3' });

  const f3 = new File([TINY_PNG_BYTES], 't.png', { type: 'image/png' });
  Object.defineProperty(f3, 'webkitRelativePath', { value: 'MyAvatar/t.png' });

  const packed = await packFolderFilesToZipFile([f1, f2, f3]);
  assert.equal(packed.name, 'MyAvatar.zip');
  const validated = await validateLive2dZipFile(packed);
  assert.equal(validated.entryPath, 'MyAvatar/m.model3.json');
  assert.equal(validated.generationLabel, 'Cubism 3~4 (MOC3 v4)');

  assert.equal(guessMimeType('foo.cdi3.json'), 'application/json');
  assert.equal(guessMimeType('foo.userdata3.json'), 'application/json');
  assert.equal(guessMimeType('foo.webp'), 'image/webp');
  assert.equal(guessMimeType('foo.moc3'), 'application/octet-stream');
});

test('migrated milkfrog avatar, public favicon exist and obsolete SlidePreviewModal is removed', () => {
  assert.equal(MILKFROG_IDLE_AVATAR, '/assets/images/milkfrog_avatar.webp');
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/assets/images/milkfrog_avatar.webp')),
    true
  );
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/favicon.ico')), true);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/assets/aistudio')), false);
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'src/components/SlidePreviewModal.tsx')),
    false
  );
});
