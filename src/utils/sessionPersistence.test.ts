import test from 'node:test';
import assert from 'node:assert/strict';
import type { Question, UserStudyState } from '../types/quiz';
import { EMPTY_STUDY_STATE, filterQuestions, shuffleQuestions } from './quizLogic';
import {
  buildWrongSessionFilterSignature,
  clearBankSessionDrafts,
  clearBankWrongSession,
  formatTypeSelectionKey,
  generateShuffleSeed,
  loadBankPracticePosition,
  loadBankWrongSession,
  normalizeSelectedTypes,
  parseTypeSelectionKey,
  resolveSmartPracticeIndex,
  resolveWrongSessionIndex,
  restoreWrongOrderIds,
  saveBankPracticePosition,
  saveBankWrongSession,
  saveLastWrongQuestionId,
  toggleSelectedQuestionType,
} from './sessionPersistence';
import {
  buildPracticeCardTransitionKey,
  resolveTypeSwitchTransition,
} from './practiceTransition';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: { localStorage: typeof mockStorage } }).window = {
    localStorage: mockStorage,
  };
  return {
    store,
    restore() {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    },
  };
}

function makeQuestion(
  id: string,
  type: Question['type'],
  chapterId: string,
  order: number
): Question {
  return {
    id,
    order,
    type,
    chapterId,
    chapterLabel: chapterId,
    stem: `Question ${id}`,
    options: [
      { key: 'A', text: 'Option A' },
      { key: 'B', text: 'Option B' },
    ],
    correctAnswers: ['A'],
    answerSummary: 'A',
    explanation: 'Explanation',
    keyPoint: 'Key point',
    sourceSlide: 'p1',
  };
}

test('toggleSelectedQuestionType enforces mutual exclusion and empty fallback', () => {
  assert.deepEqual(toggleSelectedQuestionType([], 'single'), ['single']);
  assert.deepEqual(toggleSelectedQuestionType(['single'], 'multiple'), [
    'single',
    'multiple',
  ]);
  // Order stays canonical even when toggled in reverse order
  assert.deepEqual(toggleSelectedQuestionType(['case'], 'single'), [
    'single',
    'case',
  ]);
  // Deselecting one of multiple keeps remaining selections
  assert.deepEqual(toggleSelectedQuestionType(['single', 'multiple'], 'single'), [
    'multiple',
  ]);
  // Deselecting the last concrete type falls back to [] (全部题型)
  assert.deepEqual(toggleSelectedQuestionType(['multiple'], 'multiple'), []);
  // Clicking 'all' resets any multi-selection back to []
  assert.deepEqual(
    toggleSelectedQuestionType(['single', 'multiple', 'matching'], 'all'),
    []
  );
});

test('formatTypeSelectionKey and parseTypeSelectionKey stay canonical and deduplicated', () => {
  assert.equal(formatTypeSelectionKey([]), 'all');
  assert.equal(formatTypeSelectionKey(['multiple', 'single']), 'single+multiple');
  assert.equal(
    formatTypeSelectionKey(['case', 'single', 'single', 'matching']),
    'single+matching+case'
  );
  assert.deepEqual(parseTypeSelectionKey('all'), []);
  assert.deepEqual(parseTypeSelectionKey('case+single+invalid'), [
    'single',
    'case',
  ]);
  assert.deepEqual(normalizeSelectedTypes(['short', 'bad', 'single', 'short']), [
    'single',
    'short',
  ]);
});

test('combo keys work with transition resolution and card transition keys', () => {
  assert.equal(
    resolveTypeSwitchTransition('all', 'single+multiple'),
    'type-next'
  );
  assert.equal(
    resolveTypeSwitchTransition('single+multiple', 'multiple+matching'),
    'type-next'
  );
  assert.equal(
    resolveTypeSwitchTransition('term+short', 'single+multiple'),
    'type-prev'
  );
  const k1 = buildPracticeCardTransitionKey({
    questionId: 'q1',
    chapterFilter: 'all',
    typeFilter: 'single',
    drillWrongOnly: false,
    customSessionId: null,
    shuffleMode: true,
    shuffleSeed: 77,
  });
  const k2 = buildPracticeCardTransitionKey({
    questionId: 'q1',
    chapterFilter: 'all',
    typeFilter: 'single+multiple',
    drillWrongOnly: false,
    customSessionId: null,
    shuffleMode: true,
    shuffleSeed: 77,
  });
  assert.notEqual(k1, k2);
});

test('filterQuestions supports multi-select types array and preserves legacy single type', () => {
  const qs: Question[] = [
    makeQuestion('q1', 'single', 'ch1', 1),
    makeQuestion('q2', 'multiple', 'ch1', 2),
    makeQuestion('q3', 'matching', 'ch1', 3),
    makeQuestion('q4', 'short', 'ch2', 4),
  ];

  // Empty types array means all types
  assert.deepEqual(
    filterQuestions(qs, EMPTY_STUDY_STATE, { chapterId: 'all', types: [] }).map(
      (q) => q.id
    ),
    ['q1', 'q2', 'q3', 'q4']
  );

  // Combined multi-select types
  assert.deepEqual(
    filterQuestions(qs, EMPTY_STUDY_STATE, {
      chapterId: 'ch1',
      types: ['single', 'matching'],
    }).map((q) => q.id),
    ['q1', 'q3']
  );

  // Legacy single type fallback still works
  assert.deepEqual(
    filterQuestions(qs, EMPTY_STUDY_STATE, {
      chapterId: 'all',
      type: 'multiple',
    }).map((q) => q.id),
    ['q2']
  );
});

test('bank practice position migrates legacy lastTypeFilter and persists combo keys, shuffleSeed, and lastStudyMode', () => {
  const env = installMockLocalStorage();
  try {
    // Seed a legacy save containing only lastTypeFilter
    env.store.set(
      'medstats_practice_pos_v1_bank_a',
      JSON.stringify({
        lastTypeFilter: 'multiple',
        lastChapterFilter: 'ch2',
        byType: { multiple: 'q9' },
        updatedAt: 1000,
      })
    );

    const migrated = loadBankPracticePosition('bank_a');
    assert.ok(migrated);
    assert.deepEqual(migrated.lastTypeFilters, ['multiple']);
    assert.equal(migrated.lastChapterFilter, 'ch2');
    assert.equal(migrated.byType.multiple, 'q9');

    // Save multi-select combo, shuffleSeed, and studyMode
    saveBankPracticePosition('bank_a', {
      typeFilters: ['multiple', 'single'],
      chapterFilter: 'ch1',
      questionId: 'q5',
      shuffleSeed: 424242,
      studyMode: 'recite',
    });

    const reloaded = loadBankPracticePosition('bank_a');
    assert.ok(reloaded);
    assert.deepEqual(reloaded.lastTypeFilters, ['single', 'multiple']);
    assert.equal(reloaded.lastTypeFilter, 'all');
    assert.equal(reloaded.byType['single+multiple'], 'q5');
    assert.equal(reloaded.byType.multiple, 'q9'); // existing slot preserved
    assert.equal(reloaded.shuffleSeed, 424242);
    assert.equal(reloaded.lastStudyMode, 'recite');

    // Partial update without seed/mode preserves prior seed & mode
    saveBankPracticePosition('bank_a', {
      typeFilters: ['single', 'multiple'],
      chapterFilter: 'ch1',
      questionId: 'q6',
    });
    const afterPartial = loadBankPracticePosition('bank_a');
    assert.ok(afterPartial);
    assert.equal(afterPartial.shuffleSeed, 424242);
    assert.equal(afterPartial.lastStudyMode, 'recite');
    assert.equal(afterPartial.byType['single+multiple'], 'q6');
  } finally {
    env.restore();
  }
});

test('cross-mount shuffle restoration keeps exact deck order and question index', () => {
  const env = installMockLocalStorage();
  try {
    const qs: Question[] = Array.from({ length: 12 }, (_, idx) =>
      makeQuestion(`q${idx + 1}`, idx % 2 === 0 ? 'single' : 'multiple', 'ch1', idx + 1)
    );
    const seed = generateShuffleSeed();
    const shuffledFirstMount = shuffleQuestions(qs, seed);
    const targetQuestion = shuffledFirstMount[7];

    saveBankPracticePosition('bank_shuffle', {
      typeFilters: [],
      chapterFilter: 'all',
      questionId: targetQuestion.id,
      shuffleSeed: seed,
      studyMode: 'flashcard',
    });

    // Simulate leaving PracticeView and remounting fresh
    const saved = loadBankPracticePosition('bank_shuffle');
    assert.ok(saved);
    assert.equal(saved.shuffleSeed, seed);
    assert.equal(saved.lastStudyMode, 'flashcard');

    const shuffledSecondMount = shuffleQuestions(qs, saved.shuffleSeed!);
    assert.deepEqual(
      shuffledSecondMount.map((q) => q.id),
      shuffledFirstMount.map((q) => q.id)
    );

    const studyState: UserStudyState = {
      ...EMPTY_STUDY_STATE,
      lastQuestionId: targetQuestion.id,
    };
    const restoredIdx = resolveSmartPracticeIndex({
      displayedQuestions: shuffledSecondMount,
      studyState,
      savedPos: saved,
      typeFilter: formatTypeSelectionKey(saved.lastTypeFilters ?? []),
      isManualTypeSwitch: false,
    });
    assert.equal(restoredIdx, 7);
    assert.equal(shuffledSecondMount[restoredIdx].id, targetQuestion.id);
  } finally {
    env.restore();
  }
});

test('saveLastWrongQuestionId persists independently without disturbing normal practice slot, filters, or shuffleSeed', () => {
  const env = installMockLocalStorage();
  try {
    saveBankPracticePosition('bank_iso', {
      typeFilters: ['single'],
      chapterFilter: 'ch2',
      questionId: 'q_normal_10',
      shuffleSeed: 98765,
      studyMode: 'recite',
    });

    saveLastWrongQuestionId('bank_iso', 'q_wrong_3');
    const afterWrong = loadBankPracticePosition('bank_iso');
    assert.ok(afterWrong);
    assert.equal(afterWrong.lastWrongQuestionId, 'q_wrong_3');
    assert.equal(afterWrong.byType.single, 'q_normal_10');
    assert.deepEqual(afterWrong.lastTypeFilters, ['single']);
    assert.equal(afterWrong.lastChapterFilter, 'ch2');
    assert.equal(afterWrong.shuffleSeed, 98765);
    assert.equal(afterWrong.lastStudyMode, 'recite');

    // Saving normal position afterwards preserves lastWrongQuestionId
    saveBankPracticePosition('bank_iso', {
      typeFilters: ['single'],
      chapterFilter: 'ch2',
      questionId: 'q_normal_11',
    });
    const afterNormal = loadBankPracticePosition('bank_iso');
    assert.ok(afterNormal);
    assert.equal(afterNormal.byType.single, 'q_normal_11');
    assert.equal(afterNormal.lastWrongQuestionId, 'q_wrong_3');
  } finally {
    env.restore();
  }
});

test('BankWrongSessionState persists, restores, sanitizes, and clears independently per bank', () => {
  const env = installMockLocalStorage();
  try {
    const sig = buildWrongSessionFilterSignature({
      archiveTab: 'active',
      timeRange: 'all',
      chapterId: 'all',
      tag: 'all',
      onlyWithNotes: false,
      sortBy: 'firstWrong',
      shuffleMode: false,
      shuffleSeed: 0,
    });
    const sigShuffled = buildWrongSessionFilterSignature({
      archiveTab: 'active',
      timeRange: 'all',
      chapterId: 'all',
      tag: 'all',
      onlyWithNotes: false,
      sortBy: 'firstWrong',
      shuffleMode: true,
      shuffleSeed: 12345,
    });
    assert.notEqual(sig, sigShuffled);

    // Save normal practice position to verify complete isolation
    saveBankPracticePosition('bank_w1', {
      typeFilters: ['single'],
      chapterFilter: 'ch1',
      questionId: 'q_normal_1',
      shuffleSeed: 111,
      studyMode: 'quiz',
    });

    saveBankWrongSession('bank_w1', {
      lastWrongQuestionId: 'w_3',
      answeredById: {
        w_1: { isCorrect: true, selectedKeys: ['A'], answeredAt: 1000 },
        w_2: { isCorrect: false, selectedKeys: ['B', 'C'], answeredAt: 2000 },
      },
      retainedIds: ['w_1', 'w_1', ''],
      frozenOrderIds: ['w_2', 'w_1', 'w_3', 'w_2'],
      filterSignature: sig,
      updatedAt: 2500,
    });

    // Different bank has no leaked session
    assert.equal(loadBankWrongSession('bank_w2'), null);

    // Exact key name check & reload
    assert.ok(env.store.has('medstats_wrong_session_v1_bank_w1'));
    const loaded = loadBankWrongSession('bank_w1');
    assert.ok(loaded);
    assert.equal(loaded.lastWrongQuestionId, 'w_3');
    assert.deepEqual(loaded.retainedIds, ['w_1']);
    assert.deepEqual(loaded.frozenOrderIds, ['w_2', 'w_1', 'w_3']);
    assert.equal(loaded.filterSignature, sig);
    assert.deepEqual(loaded.answeredById.w_1, {
      isCorrect: true,
      selectedKeys: ['A'],
      answeredAt: 1000,
    });
    assert.deepEqual(loaded.answeredById.w_2, {
      isCorrect: false,
      selectedKeys: ['B', 'C'],
      answeredAt: 2000,
    });

    // Normal position key untouched
    const normalPos = loadBankPracticePosition('bank_w1');
    assert.ok(normalPos);
    assert.equal(normalPos.byType.single, 'q_normal_1');

    // Malformed JSON resilience
    env.store.set('medstats_wrong_session_v1_bank_bad', '{broken-json');
    assert.equal(loadBankWrongSession('bank_bad'), null);
    env.store.set('medstats_wrong_session_v1_bank_nosig', JSON.stringify({ lastWrongQuestionId: 'w_1' }));
    assert.equal(loadBankWrongSession('bank_nosig'), null);

    // clearBankWrongSession removes only that bank's wrong session
    clearBankWrongSession('bank_w1');
    assert.equal(loadBankWrongSession('bank_w1'), null);
    assert.equal(loadBankPracticePosition('bank_w1')?.byType.single, 'q_normal_1');

    // clearBankSessionDrafts also clears wrong session
    saveBankWrongSession('bank_w1', {
      lastWrongQuestionId: 'w_2',
      answeredById: {},
      retainedIds: [],
      frozenOrderIds: ['w_2'],
      filterSignature: sig,
      updatedAt: 3000,
    });
    assert.ok(loadBankWrongSession('bank_w1'));
    clearBankSessionDrafts('bank_w1');
    assert.equal(loadBankWrongSession('bank_w1'), null);
  } finally {
    env.restore();
  }
});

test('restoreWrongOrderIds preserves frozen order, drops removed IDs, keeps retained IDs, and appends new IDs', () => {
  const restored = restoreWrongOrderIds(
    ['w_3', 'w_removed', 'w_1', 'w_retained', 'w_1'],
    ['w_1', 'w_3', 'w_new_1', 'w_new_2'],
    ['w_retained']
  );
  assert.deepEqual(restored, ['w_3', 'w_1', 'w_retained', 'w_new_1', 'w_new_2']);

  assert.equal(resolveWrongSessionIndex(restored, 'w_retained', 0), 2);
  assert.equal(resolveWrongSessionIndex(restored, 'missing_id', 99), 4);
  assert.equal(resolveWrongSessionIndex(restored, null, -5), 0);
  assert.equal(resolveWrongSessionIndex([], 'w_1', 3), 0);
});

