import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIME_CAPSULE_APP_ID,
  buildTimeCapsulePackage,
  collectAppLocalStorageSnapshot,
  isBackupOverdue,
  parseCapsuleJsonPayload,
  restoreCapsuleFullOverwrite,
  restoreCapsuleMergeBanksAndNotes,
} from './timeCapsuleBackup.ts';
import { QUESTION_NOTES_STORAGE_KEY } from './questionNotesStore.ts';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
  };
}

function withMockBrowserStorage(
  storage: Storage,
  fn: () => void | Promise<void>
): Promise<void> | void {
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
    localStorage: storage,
    dispatchEvent: () => true,
  };

  const restore = () => {
    (globalThis as { window?: unknown }).window = prevWindow;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = prevCustomEvent;
  };

  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).then === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test('collectAppLocalStorageSnapshot redacts API keys by default and preserves when opted in', () => {
  const store = createMemoryStorage({
    medstats_ai_config_v1: JSON.stringify({
      provider: 'custom',
      builtinModel: 'gemini-4-hydrogen',
      customBaseUrl: 'https://api.example.com/v1',
      customApiKey: 'sk-secret-key-999',
      customModel: 'gpt-4o',
      sessionOnlyKey: false,
    }),
    [QUESTION_NOTES_STORAGE_KEY]: JSON.stringify({
      'builtin-medstats::q-1': {
        bankId: 'builtin-medstats',
        questionId: 'q-1',
        content: '小心坑点',
        updatedAt: 1700000000000,
        pinnedCount: 0,
      },
    }),
    unrelated_third_party_key: 'should-not-be-captured',
  });

  const redacted = collectAppLocalStorageSnapshot({
    storage: store,
    includeApiKeys: false,
  });
  assert.equal(redacted.hasNonEmptyApiKey, true);
  assert.equal('unrelated_third_party_key' in redacted.entries, false);
  const parsedRedactedAi = JSON.parse(redacted.entries.medstats_ai_config_v1);
  assert.equal(parsedRedactedAi.customApiKey, '');
  assert.equal(parsedRedactedAi.customBaseUrl, 'https://api.example.com/v1');

  const pkgRedacted = buildTimeCapsulePackage({
    ...redacted,
    includeApiKeys: false,
    includesMedia: false,
  });
  assert.equal(pkgRedacted.app, TIME_CAPSULE_APP_ID);
  assert.equal(pkgRedacted.includesApiKeys, false);
  assert.equal(pkgRedacted.meta.notesCount, 1);

  const fullKeys = collectAppLocalStorageSnapshot({
    storage: store,
    includeApiKeys: true,
  });
  const parsedFullAi = JSON.parse(fullKeys.entries.medstats_ai_config_v1);
  assert.equal(parsedFullAi.customApiKey, 'sk-secret-key-999');
  const pkgFull = buildTimeCapsulePackage({
    ...fullKeys,
    includeApiKeys: true,
    includesMedia: false,
  });
  assert.equal(pkgFull.includesApiKeys, true);
});

test('collectAppLocalStorageSnapshot redacts gemini_manual_api_key_v1 by default and preserves when opted in', () => {
  const store = createMemoryStorage({
    gemini_manual_api_key_v1: 'AIzaSyManualGeminiSecret123',
    medstats_ai_config_v1: JSON.stringify({
      provider: 'builtin',
      builtinModel: 'gemini-4-helium',
      geminiApiKey: 'AIzaSyLegacyEmbeddedSecret',
      geminiUseProxy: true,
      customBaseUrl: '',
      customApiKey: '',
      customModel: '',
      sessionOnlyKey: false,
    }),
  });

  const redacted = collectAppLocalStorageSnapshot({
    storage: store,
    includeApiKeys: false,
  });
  assert.equal(redacted.hasNonEmptyApiKey, true);
  assert.equal(redacted.entries.gemini_manual_api_key_v1, undefined);
  assert.equal(
    JSON.parse(redacted.entries.medstats_ai_config_v1).geminiApiKey,
    ''
  );
  assert.equal(
    JSON.parse(redacted.entries.medstats_ai_config_v1).geminiUseProxy,
    true
  );

  const optedIn = collectAppLocalStorageSnapshot({
    storage: store,
    includeApiKeys: true,
  });
  assert.equal(
    optedIn.entries.gemini_manual_api_key_v1,
    'AIzaSyManualGeminiSecret123'
  );
  assert.equal(
    JSON.parse(optedIn.entries.medstats_ai_config_v1).geminiApiKey,
    'AIzaSyLegacyEmbeddedSecret'
  );
});

test('restoreCapsuleFullOverwrite restores keys and rolls back cleanly on write error', async () => {
  const targetStorage = createMemoryStorage({
    medstats_prefs_v1: JSON.stringify({ theme: 'academic' }),
    unrelated_browser_key: 'keep-me',
  });

  const backupPkg = buildTimeCapsulePackage({
    entries: {
      medstats_prefs_v1: JSON.stringify({ theme: 'kuromi' }),
      [QUESTION_NOTES_STORAGE_KEY]: JSON.stringify({
        'builtin-medstats::q-2': {
          bankId: 'builtin-medstats',
          questionId: 'q-2',
          content: '恢复出来的笔记',
          updatedAt: 1700000000000,
          pinnedCount: 1,
        },
      }),
    },
    hasNonEmptyApiKey: false,
    includeApiKeys: false,
    includesMedia: false,
  });

  const reparsed = parseCapsuleJsonPayload(JSON.stringify(backupPkg));
  await restoreCapsuleFullOverwrite(
    {
      fileName: 'backup.json',
      fileSizeBytes: 512,
      isZip: false,
      capsule: reparsed,
    },
    targetStorage
  );

  assert.equal(
    JSON.parse(targetStorage.getItem('medstats_prefs_v1') ?? '{}').theme,
    'kuromi'
  );
  assert.equal(targetStorage.getItem('unrelated_browser_key'), 'keep-me');

  // Verify rollback on simulated storage quota failure
  const failingStorage: Storage = {
    get length() {
      return targetStorage.length;
    },
    clear: () => targetStorage.clear(),
    getItem: (k: string) => targetStorage.getItem(k),
    key: (i: number) => targetStorage.key(i),
    removeItem: (k: string) => targetStorage.removeItem(k),
    setItem: (k: string, v: string) => {
      if (k === QUESTION_NOTES_STORAGE_KEY) {
        throw new Error('QuotaExceededError');
      }
      targetStorage.setItem(k, v);
    },
  };

  const brokenPkg = buildTimeCapsulePackage({
    entries: {
      medstats_prefs_v1: JSON.stringify({ theme: 'sakura' }),
      [QUESTION_NOTES_STORAGE_KEY]: '{}',
    },
    hasNonEmptyApiKey: false,
    includeApiKeys: false,
    includesMedia: false,
  });

  await assert.rejects(() =>
    restoreCapsuleFullOverwrite(
      {
        fileName: 'broken.json',
        fileSizeBytes: 100,
        isZip: false,
        capsule: brokenPkg,
      },
      failingStorage
    )
  );
  // Rolled back to kuromi!
  assert.equal(
    JSON.parse(targetStorage.getItem('medstats_prefs_v1') ?? '{}').theme,
    'kuromi'
  );
});

test('restoreCapsuleMergeBanksAndNotes adds banks & notes without overwriting existing progress or intimacy', async () => {
  const existingStudyState = JSON.stringify({
    progressById: {
      'q-1': { attempts: 5, correctCount: 5, wrongCount: 0, lastCorrect: true, inWrongBook: false },
    },
    bookmarks: ['q-1'],
    examHistory: [],
    lastQuestionId: 'q-1',
  });
  const existingCompanion = JSON.stringify({
    activeCharacterId: 'lilu',
    currentStreak: 9,
    bondsByCharId: { lilu: { exp: 888, nickname: '小医生' } },
  });

  const store = createMemoryStorage({
    'medstats_study_state_bank_builtin-medstats': existingStudyState,
    medstats_companion_store_v1: existingCompanion,
    medstats_study_migrated_v2: '1',
  });

  await withMockBrowserStorage(store, () => {
    const incomingBank = {
      id: 'bank-pharma',
      name: '药理学重点库',
      description: '导入测试',
      isBuiltin: false,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      chapters: [{ id: 'ch-1', title: '第一章', shortTitle: '一', sourceFile: 'a.pdf' }],
      questions: [
        {
          id: 'p-1',
          order: 1,
          chapterId: 'ch-1',
          chapterLabel: '第一章',
          type: 'single',
          stem: '阿托品的作用机制是？',
          options: [{ key: 'A', text: '阻断M受体' }],
          correctAnswers: ['A'],
          answerSummary: 'A',
          explanation: 'M受体阻断药',
          keyPoint: 'M胆碱受体',
        },
      ],
    };

    const incomingCapsule = buildTimeCapsulePackage({
      entries: {
        medstats_banks_v2: JSON.stringify({
          banks: [incomingBank],
          activeBankId: 'bank-pharma',
          builtinDeleted: false,
        }),
        [QUESTION_NOTES_STORAGE_KEY]: JSON.stringify({
          'bank-pharma::p-1': {
            bankId: 'bank-pharma',
            questionId: 'p-1',
            content: '阿托品解救有机磷中毒记住阿托品化体征',
            updatedAt: 1700000000000,
            pinnedCount: 1,
          },
        }),
        medstats_companion_store_v1: JSON.stringify({
          activeCharacterId: 'other',
          currentStreak: 0,
          bondsByCharId: { other: { exp: 5 } },
        }),
      },
      hasNonEmptyApiKey: false,
      includeApiKeys: false,
      includesMedia: false,
    });

    const summary = restoreCapsuleMergeBanksAndNotes({
      fileName: 'merge.json',
      fileSizeBytes: 1000,
      isZip: false,
      capsule: incomingCapsule,
    });

    assert.equal(summary.addedBanksCount, 1);
    assert.equal(summary.addedNotesCount, 1);
    // Progress and companion store remained 100% untouched!
    assert.equal(
      store.getItem('medstats_study_state_bank_builtin-medstats'),
      existingStudyState
    );
    assert.equal(store.getItem('medstats_companion_store_v1'), existingCompanion);
  });
});

test('isBackupOverdue triggers only after 14 days without backup', async () => {
  const now = 1_800_000_000_000;
  const freshStore = createMemoryStorage({
    med_quiz_last_backup_at_v1: String(now - 3 * 86_400_000),
  });
  await withMockBrowserStorage(freshStore, () => {
    assert.equal(isBackupOverdue(now), false);
  });

  const staleStore = createMemoryStorage({
    med_quiz_last_backup_at_v1: String(now - 15 * 86_400_000),
  });
  await withMockBrowserStorage(staleStore, () => {
    assert.equal(isBackupOverdue(now), true);
  });
});
