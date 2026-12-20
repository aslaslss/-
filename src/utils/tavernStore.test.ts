import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CASUAL_CHATS_KEY,
  clearCasualChatMessages,
  loadCasualChatMessages,
  saveCasualChatMessages,
} from './storage.ts';
import {
  getLocalTimePeriodContext,
  resolveTavernSceneText,
} from './chatHelpers.ts';
import {
  TAVERN_STORE_KEY,
  extractLastMoodTag,
  extractSillyTavernJsonFromPngBuffer,
  loadTavernStore,
  mapChatMoodToReaction,
  matchLorebookEntries,
  normalizeKeywordsInput,
  parseSillyTavernCardFile,
  parseSillyTavernOrNativeJson,
  saveTavernStore,
  stripMoodTags,
  stripStreamingMoodTag,
} from './tavernStore.ts';

function withMockWindowStorage(fn: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(k: string) {
      return store.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    removeItem(k: string) {
      store.delete(k);
    },
    setItem(k: string, v: string) {
      store.set(k, v);
    },
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevCustomEvent = (globalThis as { CustomEvent?: unknown }).CustomEvent;

  (globalThis as { CustomEvent?: unknown }).CustomEvent = class {
    type: string;
    detail?: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  (globalThis as { window?: unknown }).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
  };

  try {
    fn(store);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = prevCustomEvent;
  }
}

function buildPngChunk(type: string, dataBytes: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + dataBytes.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, dataBytes.length, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(dataBytes, 8);
  // Zero CRC is sufficient for chunk layout parsing
  return chunk;
}

function buildSyntheticPngWithTextChunks(
  chunks: Array<{ keyword: string; payload: string }>
): ArrayBuffer {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = buildPngChunk('IHDR', new Uint8Array(13));
  const textChunks = chunks.map(({ keyword, payload }) => {
    const keyBytes = new TextEncoder().encode(keyword);
    const valBytes = new TextEncoder().encode(payload);
    const merged = new Uint8Array(keyBytes.length + 1 + valBytes.length);
    merged.set(keyBytes, 0);
    merged[keyBytes.length] = 0;
    merged.set(valBytes, keyBytes.length + 1);
    return buildPngChunk('tEXt', merged);
  });
  const iend = buildPngChunk('IEND', new Uint8Array(0));

  const parts = [sig, ihdr, ...textChunks, iend];
  const totalLen = parts.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out.buffer;
}

test('mood tag extraction, streaming partial stripping, and reaction mapping work cleanly', () => {
  const raw = '*托着腮望向你* 今天辛苦啦，记得喝口水。 [MOOD:gentle]';
  assert.equal(extractLastMoodTag(raw), 'gentle');
  assert.equal(stripMoodTags(raw), '*托着腮望向你* 今天辛苦啦，记得喝口水。');

  // Partial streaming fragment at the tail should be hidden before completion
  assert.equal(
    stripStreamingMoodTag('先别急着熬夜呀！[MOOD:ha'),
    '先别急着熬夜呀！'
  );
  assert.equal(
    stripStreamingMoodTag('哼，真拿你没办法。[MO'),
    '哼，真拿你没办法。'
  );

  // Multiple tags take the last one, including full-width colon
  assert.equal(
    extractLastMoodTag('第一句 [MOOD:happy] 第二句 [MOOD：shy]'),
    'shy'
  );
  assert.deepEqual(mapChatMoodToReaction('angry'), {
    type: 'wrong',
    styleOverride: 'tsundere',
    label: '炸毛气鼓鼓',
  });
});

test('matchLorebookEntries activates only enabled matching entries within hit budget', () => {
  const entries = [
    {
      id: 'l1',
      title: '急诊夜班',
      keywords: ['夜班', '急诊'],
      content: '今晚值夜班的人特别忙，兜里只有半颗薄荷糖。',
      enabled: true,
      updatedAt: 1,
    },
    {
      id: 'l2',
      title: '已停用词条',
      keywords: ['夜班'],
      content: '不应该被注入。',
      enabled: false,
      updatedAt: 2,
    },
    {
      id: 'l3',
      title: '冰美式',
      keywords: ['咖啡', '冰美式'],
      content: '她习惯吐槽冰美式太苦。',
      enabled: true,
      updatedAt: 3,
    },
  ];

  const hits = matchLorebookEntries(entries, ['刚下急诊夜班回来', '顺路买了杯冰美式'], 4);
  assert.equal(hits.length, 2);
  assert.deepEqual(
    hits.map((h) => h.title),
    ['急诊夜班', '冰美式']
  );

  const noHits = matchLorebookEntries(entries, ['今天天气真好']);
  assert.equal(noHits.length, 0);
});

test('parseSillyTavernOrNativeJson parses SillyTavern V2 cards with multi-greetings and character_book', () => {
  const v2Json = JSON.stringify({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '洛微',
      description: '{{char}}是医学院图书馆管理员学姐，喜欢在雨天煮红茶。',
      personality: '温柔腹黑、爱逗学弟学妹',
      scenario: '安静的旧书阅览室角落',
      first_mes: '*合上手里的病历笔记* "{{char}}等你很久啦，今天想先摸鱼还是聊天？"',
      alternate_greetings: [
        '*端来一杯热红茶* "雨天不适合刷题，先暖暖手吧。"',
        '*合上手里的病历笔记* "{{char}}等你很久啦，今天想先摸鱼还是聊天？"', // duplicate filtered
      ],
      tags: ['图书馆', '学姐'],
      character_book: {
        entries: [
          {
            keys: ['红茶', '伯爵茶'],
            comment: '阅览室茶水间',
            content: '阅览室角落的小茶炉总是备着大吉岭和伯爵红茶。',
            enabled: true,
          },
          {
            keys: ['禁用'],
            comment: '禁用条目',
            content: '不应该启用',
            disable: true,
          },
        ],
      },
    },
  });

  const bundle = parseSillyTavernOrNativeJson(v2Json);
  assert.equal(bundle.sourceFormat, 'sillytavern-json');
  assert.equal(bundle.card.name, '洛微');
  assert.equal(bundle.card.title, '图书馆 · 学姐');
  assert.ok(bundle.card.systemPrompt.includes('洛微是医学院图书馆管理员学姐'));
  assert.equal(bundle.card.greetings?.length, 2);
  assert.ok(bundle.card.greetings?.[0].includes('洛微等你很久啦'));
  assert.equal(bundle.importedLorebookEntries.length, 2);
  assert.equal(bundle.importedLorebookEntries[0].title, '阅览室茶水间');
  assert.equal(bundle.importedLorebookEntries[0].enabled, true);
  assert.equal(bundle.importedLorebookEntries[1].enabled, false);
});

test('extractSillyTavernJsonFromPngBuffer & parseSillyTavernCardFile extract base64 UTF-8 chara/ccv3 chunks', async () => {
  const cardObj = {
    spec: 'chara_card_v2',
    data: {
      name: '星野',
      description: '值班室里常备柠檬糖的住院医搭档。',
      first_mes: '*从白大褂兜里摸出一颗柠檬糖* "给，补充点糖分。"',
      alternate_greetings: ['*伸了个懒腰* "终于忙完这一波查房啦！"'],
      character_book: {
        entries: [{ keys: ['柠檬糖'], content: '兜里总装着水果硬糖。', enabled: true }],
      },
    },
  };
  const b64 = Buffer.from(JSON.stringify(cardObj), 'utf-8').toString('base64');
  const pngBuffer = buildSyntheticPngWithTextChunks([{ keyword: 'chara', payload: b64 }]);

  const extractedJson = extractSillyTavernJsonFromPngBuffer(pngBuffer);
  assert.ok(extractedJson.includes('星野'));

  const file = new File([pngBuffer], 'xingye.png', { type: 'image/png' });
  const parsed = await parseSillyTavernCardFile(
    file,
    async () => 'data:image/webp;base64,AAAA'
  );
  assert.equal(parsed.sourceFormat, 'sillytavern-png');
  assert.equal(parsed.card.name, '星野');
  assert.equal(parsed.card.avatarUrl, 'data:image/webp;base64,AAAA');
  assert.equal(parsed.card.greetings?.length, 2);
  assert.equal(parsed.importedLorebookEntries.length, 1);
});

test('tavernStore and per-character casual chat streams persist independently in localStorage', () => {
  withMockWindowStorage((store) => {
    const initial = loadTavernStore();
    assert.ok(initial.lorebook.length >= 1);

    const saved = saveTavernStore({
      userPersona: { callMe: '林同学', bio: '临床八年制冲刺中' },
      lorebook: initial.lorebook,
      activeSceneId: 'cafe',
      customSceneText: '',
    });
    assert.equal(saved.activeSceneId, 'cafe');
    assert.ok(store.has(TAVERN_STORE_KEY));

    const reloaded = loadTavernStore();
    assert.equal(reloaded.userPersona.callMe, '林同学');
    assert.equal(reloaded.activeSceneId, 'cafe');

    saveCasualChatMessages('lilu', [
      { id: 'm1', role: 'user', text: '今天好累', createdAt: 100 },
      { id: 'm2', role: 'model', text: '*递来热饮* 歇会儿吧！', createdAt: 101 },
    ]);
    saveCasualChatMessages('yanxu', [
      { id: 'm3', role: 'user', text: '导师好', createdAt: 102 },
    ]);

    assert.ok(store.has(CASUAL_CHATS_KEY));
    assert.equal(loadCasualChatMessages('lilu').length, 2);
    assert.equal(loadCasualChatMessages('yanxu').length, 1);

    clearCasualChatMessages('lilu');
    assert.equal(loadCasualChatMessages('lilu').length, 0);
    assert.equal(loadCasualChatMessages('yanxu').length, 1);
  });

  assert.deepEqual(normalizeKeywordsInput('医院, 值班、白大褂\n医院'), [
    '医院',
    '值班',
    '白大褂',
  ]);
  assert.ok(resolveTavernSceneText('custom', '雨夜食堂').includes('雨夜食堂'));
  assert.equal(getLocalTimePeriodContext(new Date(2026, 5, 1, 1, 30)).slotLabel, '凌晨深夜');
});
