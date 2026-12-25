import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUESTION_NOTES_STORAGE_KEY,
  clearQuestionNote,
  cloneBankQuestionNotes,
  getQuestionNote,
  loadAllQuestionNotes,
  mergeQuestionNotes,
  pinAiSnippetToQuestionNote,
  saveQuestionNote,
} from './questionNotesStore.ts';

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

test('questionNotesStore isolates notes by bankId::questionId and supports CRUD', () => {
  withMockWindowStorage((store) => {
    assert.equal(getQuestionNote('bank-a', 'q-1'), null);

    saveQuestionNote('bank-a', 'q-1', '  注意区分 I 型错误与 II 型错误  ');
    saveQuestionNote('bank-b', 'q-1', '药理题 B 库专属笔记');

    const noteA = getQuestionNote('bank-a', 'q-1');
    const noteB = getQuestionNote('bank-b', 'q-1');
    assert.equal(noteA?.content, '注意区分 I 型错误与 II 型错误');
    assert.equal(noteB?.content, '药理题 B 库专属笔记');
    assert.ok(store.has(QUESTION_NOTES_STORAGE_KEY));

    clearQuestionNote('bank-a', 'q-1');
    assert.equal(getQuestionNote('bank-a', 'q-1'), null);
    assert.equal(getQuestionNote('bank-b', 'q-1')?.content, '药理题 B 库专属笔记');
  });
});

test('pinAiSnippetToQuestionNote formats tag, increments pinnedCount, and deduplicates exact repeats', () => {
  withMockWindowStorage(() => {
    const fixedTime = new Date(2026, 5, 10, 14, 5, 0).getTime();

    const first = pinAiSnippetToQuestionNote({
      bankId: 'builtin-medstats',
      questionId: 'q-3',
      snippet: '口诀：Ⅰ类弃真 α，Ⅱ类取伪 β。',
      characterName: '莉露',
      actionLabel: '魔性口诀',
      nowMs: fixedTime,
    });
    assert.equal(first.status, 'created');
    assert.equal(first.record.pinnedCount, 1);
    assert.ok(first.record.content.includes('【莉露 · 魔性口诀 · 14:05】'));
    assert.ok(first.record.content.includes('口诀：Ⅰ类弃真 α，Ⅱ类取伪 β。'));

    // Duplicate snippet with whitespace differences should not append again
    const dup = pinAiSnippetToQuestionNote({
      bankId: 'builtin-medstats',
      questionId: 'q-3',
      snippet: '  口诀：Ⅰ类弃真 α，Ⅱ类取伪 β。  ',
      characterName: '莉露',
      actionLabel: '魔性口诀',
      nowMs: fixedTime + 60_000,
    });
    assert.equal(dup.status, 'duplicate');
    assert.equal(dup.record.pinnedCount, 1);

    // Different snippet appends cleanly
    const second = pinAiSnippetToQuestionNote({
      bankId: 'builtin-medstats',
      questionId: 'q-3',
      snippet: '检验效能 1 - β 越大越不容易漏诊真差异。',
      characterName: '莉露',
      actionLabel: '反向拷打',
      nowMs: fixedTime + 120_000,
    });
    assert.equal(second.status, 'appended');
    assert.equal(second.record.pinnedCount, 2);
    assert.ok(second.record.content.includes('【莉露 · 反向拷打 · 14:07】'));
  });
});

test('mergeQuestionNotes preserves existing user notes and remaps bank IDs without collision loss', () => {
  withMockWindowStorage(() => {
    saveQuestionNote('bank-local', 'q-1', '本地已有防坑笔记');

    const incoming = {
      'bank-old::q-1': {
        bankId: 'bank-old',
        questionId: 'q-1',
        content: '导入的新补充提示',
        updatedAt: 1700000000000,
        pinnedCount: 1,
      },
      'bank-old::q-2': {
        bankId: 'bank-old',
        questionId: 'q-2',
        content: '第二题导入笔记',
        updatedAt: 1700000000000,
        pinnedCount: 0,
      },
    };

    const summary = mergeQuestionNotes(incoming, { 'bank-old': 'bank-local' });
    assert.equal(summary.added, 1);
    assert.equal(summary.merged, 1);

    const all = loadAllQuestionNotes();
    assert.ok(all['bank-local::q-1'].content.includes('本地已有防坑笔记'));
    assert.ok(all['bank-local::q-1'].content.includes('导入的新补充提示'));
    assert.equal(all['bank-local::q-2'].content, '第二题导入笔记');
  });
});

test('cloneBankQuestionNotes copies all bank notes and pinned AI snippets to target copy cleanly', () => {
  withMockWindowStorage(() => {
    saveQuestionNote('builtin-clinical', 'q-1', '中心性发绀保暖不消退');
    pinAiSnippetToQuestionNote({
      bankId: 'builtin-clinical',
      questionId: 'q-2',
      snippet: '弛张热温差大于2℃且最低高于正常。',
      characterName: '莉露',
      actionLabel: '魔性口诀',
      nowMs: 1700000000000,
    });
    saveQuestionNote('other-bank', 'q-1', '其他题库无关笔记');

    const copiedCount = cloneBankQuestionNotes(
      'builtin-clinical',
      'custom-clinical-copy'
    );
    assert.equal(copiedCount, 2);

    const copied1 = getQuestionNote('custom-clinical-copy', 'q-1');
    const copied2 = getQuestionNote('custom-clinical-copy', 'q-2');
    assert.equal(copied1?.bankId, 'custom-clinical-copy');
    assert.equal(copied1?.content, '中心性发绀保暖不消退');
    assert.equal(copied2?.pinnedCount, 1);
    assert.ok(copied2?.content.includes('弛张热温差大于2℃'));
    assert.equal(copied2?.pinnedHashes?.length, 1);

    // Source and unrelated banks remain intact
    assert.equal(
      getQuestionNote('builtin-clinical', 'q-1')?.content,
      '中心性发绀保暖不消退'
    );
    assert.equal(
      getQuestionNote('other-bank', 'q-1')?.content,
      '其他题库无关笔记'
    );
    assert.equal(getQuestionNote('custom-clinical-copy', 'q-999'), null);
  });
});
