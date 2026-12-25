import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CHAPTERS, QUESTIONS } from '../data/questions';
import {
  DEFAULT_WRONG_SORT_BY,
  EMPTY_STUDY_STATE,
  WRONG_BOOK_SORT_OPTIONS,
  computeChapterStats,
  computeOverallStats,
  filterAndSortWrongQuestions,
  filterQuestions,
  formatDuration,
  formatStemForDisplay,
  getInitialQuestionViewState,
  getQuestionTypeLabel,
  getWrongQuestionTag,
  gradeMatchingQuestion,
  gradeQuestion,
  isAutoGradableQuestion,
  isMatchingQuestion,
  isObjectiveQuestion,
  isSubjectiveQuestion,
  normalizeWrongArchiveTab,
  normalizeWrongSortBy,
  normalizeWrongTimeRange,
  recordAttempt,
  removeFromWrongBook,
  resetAnswerMarks,
  resolveSwipeDirection,
  selectMockExamQuestions,
  setWrongQuestionArchived,
  shuffleQuestions,
  toggleBookmark,
} from './quizLogic';
import {
  DEFAULT_AUTO_NEXT_DELAY_MS,
  clampAutoNextDelayMs,
  clampWrongClearThreshold,
  getAutoNextPresetIndex,
  loadHeatmapWrongRange,
  loadMockExamViewPrefs,
  loadOrbPosition,
  loadPreferences,
  loadQuestionBankViewFilters,
  saveHeatmapWrongRange,
  saveMockExamViewPrefs,
  saveOrbPosition,
  savePreferences,
  saveQuestionBankViewFilters,
} from './storage';
import {
  CHAT_QUICK_ACTIONS,
  ORB_EDGE_MARGIN_PX,
  buildQuestionContextPayload,
  buildStudySnapshot,
  clampDockedTabY,
  clampOrbPosition,
  evaluateOrbEdgeDrag,
  getDefaultOrbPosition,
  getOrbHorizontalBleedPx,
} from './chatHelpers';

test('question bank integrity: 75 unique questions across 9 chapters with valid answers and existing slide assets', () => {
  assert.equal(CHAPTERS.length, 9);
  assert.equal(QUESTIONS.length, 75);

  const ids = new Set<string>();
  const chapterIds = new Set(CHAPTERS.map((c) => c.id));
  const typeCounts: Record<string, number> = {};
  let slideBackedCount = 0;

  for (const q of QUESTIONS) {
    assert.ok(!ids.has(q.id), `Duplicate question ID: ${q.id}`);
    ids.add(q.id);
    assert.ok(chapterIds.has(q.chapterId), `Invalid chapterId for ${q.id}`);
    assert.ok(q.stem.trim().length > 5, `Empty stem for ${q.id}`);
    assert.ok(q.explanation.trim().length > 10, `Missing explanation for ${q.id}`);
    assert.ok(q.answerSummary.trim().length > 0, `Missing answerSummary for ${q.id}`);
    typeCounts[q.type] = (typeCounts[q.type] ?? 0) + 1;

    if (isObjectiveQuestion(q.type)) {
      assert.ok(q.options && q.options.length >= 4, `Options missing for ${q.id}`);
      const optionKeys = new Set(q.options.map((o) => o.key));
      assert.ok(q.correctAnswers.length >= 1, `Correct answers missing for ${q.id}`);
      if (q.type === 'single') {
        assert.equal(q.correctAnswers.length, 1, `Single choice must have 1 answer: ${q.id}`);
      } else {
        assert.ok(q.correctAnswers.length >= 2, `Multiple choice must have >=2 answers: ${q.id}`);
      }
      for (const ans of q.correctAnswers) {
        assert.ok(optionKeys.has(ans as 'A'), `Answer ${ans} not in options for ${q.id}`);
      }
    } else {
      assert.ok(isSubjectiveQuestion(q.type));
      assert.equal(q.correctAnswers.length, 0, `Subjective question should have empty correctAnswers: ${q.id}`);
    }

    if (q.sourceImage) {
      slideBackedCount += 1;
      const diskPath = path.resolve(process.cwd(), 'public', q.sourceImage.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Slide asset not found on disk: ${diskPath}`);
    }
  }

  assert.equal(slideBackedCount, 0);
  assert.equal(typeCounts.single, 41);
  assert.equal(typeCounts.multiple, 2);
  assert.equal(typeCounts.term, 12);
  assert.equal(typeCounts.short, 9);
  assert.equal(typeCounts.case, 11);
});

test('gradeQuestion handles single, multiple (order-independent), term, short, and case questions', () => {
  const singleQ = QUESTIONS.find((q) => q.type === 'single')!;
  assert.equal(gradeQuestion(singleQ, singleQ.correctAnswers), true);
  assert.equal(gradeQuestion(singleQ, ['Z']), false);

  const multiQ = QUESTIONS.find((q) => q.type === 'multiple')!;
  const reversed = [...multiQ.correctAnswers].reverse();
  assert.equal(gradeQuestion(multiQ, reversed), true);
  assert.equal(gradeQuestion(multiQ, [multiQ.correctAnswers[0]]), false);
  assert.equal(gradeQuestion(multiQ, [...multiQ.correctAnswers, 'B']), false);

  for (const subjectiveType of ['term', 'short', 'case'] as const) {
    const q = QUESTIONS.find((item) => item.type === subjectiveType)!;
    assert.equal(gradeQuestion(q, [], true), true);
    assert.equal(gradeQuestion(q, [], false), false);
    assert.equal(gradeQuestion(q, []), false);
  }

  assert.equal(getQuestionTypeLabel('term'), '名词解释');
  assert.equal(getQuestionTypeLabel('short'), '简答题');
  assert.equal(getQuestionTypeLabel('case'), '综合计算');
});

test('recordAttempt updates progress, wrong book, and mastery correctly', () => {
  const q1 = QUESTIONS[0];
  const q2 = QUESTIONS[1];

  let state = recordAttempt(EMPTY_STUDY_STATE, q1, ['A'], false, { timestamp: 1000 });
  assert.equal(state.progressById[q1.id].attempts, 1);
  assert.equal(state.progressById[q1.id].wrongCount, 1);
  assert.equal(state.progressById[q1.id].inWrongBook, true);

  // Correct answer in normal mode keeps wrong book flag unless clearWrongOnCorrect is true
  state = recordAttempt(state, q1, q1.correctAnswers, true, { timestamp: 2000 });
  assert.equal(state.progressById[q1.id].attempts, 2);
  assert.equal(state.progressById[q1.id].correctCount, 1);
  assert.equal(state.progressById[q1.id].inWrongBook, true);

  // Answering correctly in wrong-book drill clears inWrongBook
  state = recordAttempt(state, q1, q1.correctAnswers, true, {
    clearWrongOnCorrect: true,
    timestamp: 3000,
  });
  assert.equal(state.progressById[q1.id].inWrongBook, false);

  // Explicit removal from wrong book
  state = recordAttempt(state, q2, ['A'], false, { timestamp: 4000 });
  assert.equal(state.progressById[q2.id].inWrongBook, true);
  state = removeFromWrongBook(state, q2.id);
  assert.equal(state.progressById[q2.id].inWrongBook, false);
});

test('computeOverallStats and computeChapterStats aggregate accurately', () => {
  const q1 = QUESTIONS[0]; // ch1
  const q2 = QUESTIONS[1]; // ch1
  let state = recordAttempt(EMPTY_STUDY_STATE, q1, q1.correctAnswers, true);
  state = recordAttempt(state, q2, ['A'], false);
  state = toggleBookmark(state, q1.id);

  const overall = computeOverallStats(QUESTIONS, state);
  assert.equal(overall.totalQuestions, 75);
  assert.equal(overall.practicedCount, 2);
  assert.equal(overall.masteredCount, 1);
  assert.equal(overall.wrongActiveCount, 1);
  assert.equal(overall.bookmarkCount, 1);
  assert.equal(overall.accuracy, 50);

  const chStats = computeChapterStats(CHAPTERS, QUESTIONS, state);
  const ch1 = chStats.find((s) => s.chapter.id === 'ch1')!;
  assert.equal(ch1.total, 11); // 8 PPT + 3 名词解释
  assert.equal(ch1.practiced, 2);
  assert.equal(ch1.wrongActive, 1);
  assert.equal(ch1.accuracy, 50);

  const ch9 = chStats.find((s) => s.chapter.id === 'ch9')!;
  assert.equal(ch9.total, 4); // 1 简答 + 3 卡方综合计算
});

test('filterQuestions and selectMockExamQuestions work properly across all question types', () => {
  let state = recordAttempt(EMPTY_STUDY_STATE, QUESTIONS[0], ['A'], false);
  state = toggleBookmark(state, QUESTIONS[0].id);

  const onlyWrong = filterQuestions(QUESTIONS, state, { onlyWrong: true });
  assert.equal(onlyWrong.length, 1);
  assert.equal(onlyWrong[0].id, QUESTIONS[0].id);

  const termQs = filterQuestions(QUESTIONS, state, { type: 'term' });
  assert.equal(termQs.length, 12);

  const shortQs = filterQuestions(QUESTIONS, state, { type: 'short' });
  assert.equal(shortQs.length, 9);

  const searchRes = filterQuestions(QUESTIONS, state, { query: '配对' });
  assert.ok(searchRes.length >= 3);

  const examQs = selectMockExamQuestions(QUESTIONS, 15, 'all');
  assert.equal(examQs.length, 15);
  assert.ok(examQs.every((q) => isObjectiveQuestion(q.type)));

  assert.equal(formatDuration(125), '02:05');
});

test('shuffleQuestions preserves all items without mutation and resolveSwipeDirection filters gestures', () => {
  const originalIds = QUESTIONS.map((q) => q.id);
  const s1 = shuffleQuestions(QUESTIONS, 12345);
  const s2 = shuffleQuestions(QUESTIONS, 12345);
  const s3 = shuffleQuestions(QUESTIONS, 67890);

  // Original not mutated
  assert.deepEqual(
    QUESTIONS.map((q) => q.id),
    originalIds
  );
  // Same length and exact same ID set
  assert.equal(s1.length, QUESTIONS.length);
  assert.deepEqual(
    [...s1.map((q) => q.id)].sort(),
    [...originalIds].sort()
  );
  // Deterministic for same seed, different order across seeds
  assert.deepEqual(
    s1.map((q) => q.id),
    s2.map((q) => q.id)
  );
  assert.notDeepEqual(
    s1.map((q) => q.id),
    originalIds
  );
  assert.notDeepEqual(
    s1.map((q) => q.id),
    s3.map((q) => q.id)
  );

  // Touch swipe direction resolution
  assert.equal(resolveSwipeDirection(-80, 10), 'next');
  assert.equal(resolveSwipeDirection(80, -15), 'prev');
  assert.equal(resolveSwipeDirection(-30, 0), null); // too short
  assert.equal(resolveSwipeDirection(-70, 65), null); // mostly diagonal / vertical scroll
  assert.equal(resolveSwipeDirection(10, -120), null); // vertical scroll
});

test('getInitialQuestionViewState restores saved answers and resetAnswerMarks clears progress while keeping bookmarks', () => {
  const singleQ = QUESTIONS.find((q) => q.type === 'single')!;
  const termQ = QUESTIONS.find((q) => q.type === 'term')!;

  // Unanswered question starts clean
  const cleanView = getInitialQuestionViewState(singleQ, undefined);
  assert.deepEqual(cleanView, {
    selectedKeys: [],
    submitted: false,
    lastResult: null,
    caseAnswerRevealed: false,
    caseNote: '',
  });

  // Record a correct single-choice attempt and a wrong subjective attempt with note
  let state = recordAttempt(EMPTY_STUDY_STATE, singleQ, singleQ.correctAnswers, true);
  state = recordAttempt(state, termQ, [], false, { userNote: '总体是全部研究对象' });
  state = toggleBookmark(state, singleQ.id);

  // Returning to answered objective question restores selection and reveals explanation
  const restoredObj = getInitialQuestionViewState(singleQ, state.progressById[singleQ.id]);
  assert.deepEqual(restoredObj.selectedKeys, singleQ.correctAnswers);
  assert.equal(restoredObj.submitted, true);
  assert.equal(restoredObj.lastResult, true);

  // Returning to answered subjective question restores note, status, and reveals answer
  const restoredSubj = getInitialQuestionViewState(termQ, state.progressById[termQ.id]);
  assert.equal(restoredSubj.submitted, true);
  assert.equal(restoredSubj.lastResult, false);
  assert.equal(restoredSubj.caseAnswerRevealed, true);
  assert.equal(restoredSubj.caseNote, '总体是全部研究对象');

  // Wrong-drill fresh entry opts out of immediate restoration
  const drillView = getInitialQuestionViewState(singleQ, state.progressById[singleQ.id], {
    restoreSavedAnswer: false,
  });
  assert.equal(drillView.submitted, false);
  assert.deepEqual(drillView.selectedKeys, []);

  // Resetting answer marks clears current-round attempt marks while preserving wrong-book records & bookmarks
  const cleared = resetAnswerMarks(state);
  assert.equal(cleared.progressById[singleQ.id], undefined);
  assert.ok(cleared.progressById[termQ.id]);
  assert.equal(cleared.progressById[termQ.id].inWrongBook, true);
  assert.equal(cleared.progressById[termQ.id].attempts, 0);
  assert.deepEqual(cleared.progressById[termQ.id].lastSelected, []);
  assert.equal(cleared.progressById[termQ.id].userNote, '总体是全部研究对象');
  assert.equal(cleared.lastQuestionId, null);
  assert.deepEqual(cleared.bookmarks, [singleQ.id]);
});

test('chatHelpers clamps orb bounds, hides answers in hint mode, and builds study snapshots', () => {
  // Orb clamping stays inside safe desktop and mobile viewports
  const clampedNegative = clampOrbPosition({ x: -120, y: -50 }, 390, 844, 58, 16, 72);
  assert.deepEqual(clampedNegative, { x: 16, y: 72 });
  const clampedOverflow = clampOrbPosition({ x: 9999, y: 9999 }, 390, 844, 58, 16, 72);
  assert.deepEqual(clampedOverflow, { x: 316, y: 770 });
  const defPos = getDefaultOrbPosition(1440, 900, 58, 20);
  assert.ok(defPos.x >= 16 && defPos.x <= 1440 - 58 - 16);
  assert.ok(defPos.y >= 72 && defPos.y <= 900 - 58 - 16);

  // Hint mode strips answerSummary and explanation to prevent spoilers
  const q1 = QUESTIONS[0];
  const ctx = { question: q1, submitted: false, selectedKeys: [], lastResult: null };
  const hintPayload = buildQuestionContextPayload(ctx, 'hint')!;
  assert.equal('answerSummary' in hintPayload, false);
  assert.equal('explanation' in hintPayload, false);

  // Analyze mode includes full reference answer and explanation
  const analyzePayload = buildQuestionContextPayload(ctx, 'analyze')!;
  assert.equal(analyzePayload.answerSummary, q1.answerSummary);
  assert.equal(analyzePayload.keyPoint, q1.keyPoint);

  // Study snapshot summarizes real weak chapters and wrong questions
  let state = recordAttempt(EMPTY_STUDY_STATE, QUESTIONS[0], ['A'], false);
  state = recordAttempt(state, QUESTIONS[1], QUESTIONS[1].correctAnswers, true);
  const snap = buildStudySnapshot(CHAPTERS, QUESTIONS, state);
  assert.equal(snap.practicedCount, 2);
  assert.equal(snap.wrongActiveCount, 1);
  assert.equal(snap.wrongSamples.length, 1);
  assert.equal(snap.wrongSamples[0].order, QUESTIONS[0].order);

  // Quick actions integrity
  assert.ok(CHAT_QUICK_ACTIONS.length >= 5);
});

test('B1 matching questions support repeated shared option keys, strict order grading, filtering, and mini-game exclusion', () => {
  const matchingQ = {
    id: 'm-1',
    order: 1,
    chapterId: 'ch1',
    chapterLabel: '药理学',
    type: 'matching' as const,
    stem: '共用备选答案：请选择最符合各药物特征的选项',
    options: [
      { key: 'A' as const, text: '青霉素G' },
      { key: 'B' as const, text: '万古霉素' },
      { key: 'C' as const, text: '阿奇霉素' },
      { key: 'D' as const, text: '多西环素' },
      { key: 'E' as const, text: '头孢曲松' },
    ],
    subQuestions: [
      { id: 'sub-1', stem: 'MRSA 严重感染首选', answer: 'B' },
      { id: 'sub-2', stem: '可引起红人综合征的糖肽类', answer: 'B' },
      { id: 'sub-3', stem: '支原体肺炎常用大环内酯类', answer: 'C' },
    ],
    correctAnswers: ['B', 'B', 'C'],
    answerSummary: '1.B 2.B 3.C',
    explanation: '万古霉素对 MRSA 有效且静滴过快可致红人综合征；阿奇霉素属大环内酯类。',
    keyPoint: '抗菌药物配伍',
    sourceSlide: '',
  };

  assert.equal(getQuestionTypeLabel('matching'), '配伍题');
  assert.equal(isMatchingQuestion('matching'), true);
  assert.equal(isObjectiveQuestion('matching'), false);
  assert.equal(isAutoGradableQuestion('matching'), true);

  // Ordered matching with repeated key B
  assert.equal(gradeQuestion(matchingQ, ['B', 'B', 'C']), true);
  assert.equal(gradeQuestion(matchingQ, ['B', 'C', 'B']), false);
  assert.equal(gradeQuestion(matchingQ, ['B', 'B']), false);

  const detail = gradeMatchingQuestion(matchingQ, ['B', 'A', 'C']);
  assert.equal(detail.allCorrect, false);
  assert.deepEqual(detail.perSub, [true, false, true]);
  assert.deepEqual(detail.expected, ['B', 'B', 'C']);

  // Filtering by type and searching inside subQuestions
  const filteredByType = filterQuestions([matchingQ], EMPTY_STUDY_STATE, { type: 'matching' });
  assert.equal(filteredByType.length, 1);
  const filteredBySubStem = filterQuestions([matchingQ], EMPTY_STUDY_STATE, { query: '红人综合征' });
  assert.equal(filteredBySubStem.length, 1);

  // Fresh and restored view state
  const freshView = getInitialQuestionViewState(matchingQ, undefined);
  assert.deepEqual(freshView.selectedKeys, ['', '', '']);
  assert.equal(freshView.submitted, false);

  const afterAttempt = recordAttempt(EMPTY_STUDY_STATE, matchingQ, ['B', 'B', 'C'], true);
  const restoredView = getInitialQuestionViewState(matchingQ, afterAttempt.progressById[matchingQ.id]);
  assert.deepEqual(restoredView.selectedKeys, ['B', 'B', 'C']);
  assert.equal(restoredView.submitted, true);
  assert.equal(restoredView.lastResult, true);

  // AI Tutor payload embeds subQuestions cleanly
  const payload = buildQuestionContextPayload(
    { question: matchingQ, submitted: false, selectedKeys: [], lastResult: null },
    'hint'
  )!;
  assert.ok(payload.stem.includes('红人综合征'));
  assert.equal('answerSummary' in payload, false);
});

test('formatStemForDisplay collapses stray single newlines while preserving paragraphs and structured markers', () => {
  // Stray single newline in CJK stem is collapsed without injecting spaces
  assert.equal(
    formatStemForDisplay(
      '患者，男，65岁，既往高血压病史10年，\n近日出现活动后胸闷气短，首选检查是（ ）。',
      'single'
    ),
    '患者，男，65岁，既往高血压病史10年，近日出现活动后胸闷气短，首选检查是（ ）。'
  );

  // Intentional double newline paragraph break is preserved
  assert.equal(
    formatStemForDisplay('第一段病史描述。\n\n第二段临床检查结果。', 'case'),
    '第一段病史描述。\n\n第二段临床检查结果。'
  );

  // Numbered sub-items keep their line break
  assert.equal(
    formatStemForDisplay('请回答下列问题：\n1. 初步诊断是什么？\n2. 首选治疗方案？', 'short'),
    '请回答下列问题：\n1. 初步诊断是什么？\n2. 首选治疗方案？'
  );

  // ASCII words wrapped by stray newline get a single space
  assert.equal(
    formatStemForDisplay('Normal systolic blood\npressure is below 120 mmHg.', 'single'),
    'Normal systolic blood pressure is below 120 mmHg.'
  );
});

test('resetAnswerMarks preserves wrong book (active & archived) and stats while clearing round attempts', () => {
  const q1 = QUESTIONS[0];
  const q2 = QUESTIONS[1];
  const q3 = QUESTIONS[2];
  const ts = 1700000000000;

  let state = recordAttempt(EMPTY_STUDY_STATE, q1, ['Z'], false, { timestamp: ts });
  state = recordAttempt(state, q2, ['Z'], false, { timestamp: ts + 1000 });
  state = setWrongQuestionArchived(state, q2.id, true, ts + 2000);
  state = recordAttempt(state, q3, q3.correctAnswers, true, { timestamp: ts + 3000 });
  state = toggleBookmark(state, q3.id);

  const cleared = resetAnswerMarks(state);

  // q1 active wrong preserved, round attempt cleared
  assert.equal(cleared.progressById[q1.id]?.inWrongBook, true);
  assert.equal(cleared.progressById[q1.id]?.archived, false);
  assert.equal(cleared.progressById[q1.id]?.wrongCount, 1);
  assert.equal(cleared.progressById[q1.id]?.lastWrongAt, ts);
  assert.equal(cleared.progressById[q1.id]?.attempts, 0);
  assert.equal(cleared.progressById[q1.id]?.correctCount, 0);
  assert.deepEqual(cleared.progressById[q1.id]?.lastSelected, []);

  // q2 archived wrong preserved, round attempt cleared
  assert.equal(cleared.progressById[q2.id]?.inWrongBook, true);
  assert.equal(cleared.progressById[q2.id]?.archived, true);
  assert.equal(cleared.progressById[q2.id]?.attempts, 0);

  // q3 non-wrong without note removed; bookmark preserved
  assert.equal(cleared.progressById[q3.id], undefined);
  assert.deepEqual(cleared.bookmarks, [q3.id]);

  // Overall & chapter stats still count active wrong questions when attempts === 0
  const overall = computeOverallStats(QUESTIONS, cleared);
  assert.equal(overall.practicedCount, 0);
  assert.equal(overall.wrongActiveCount, 1);

  const chStats = computeChapterStats(CHAPTERS, QUESTIONS, cleared);
  const q1Chapter = chStats.find((c) => c.chapter.id === q1.chapterId)!;
  assert.equal(q1Chapter.practiced, 0);
  assert.equal(q1Chapter.wrongActive, 1);

  // Fresh view state treats reset wrong question as unanswered
  const view = getInitialQuestionViewState(q1, cleared.progressById[q1.id]);
  assert.equal(view.submitted, false);
  assert.deepEqual(view.selectedKeys, []);
});

test('wrongClearThreshold=0 enforces manual-remove-only while threshold>=1 auto-clears after N correct answers', () => {
  const q1 = QUESTIONS[0];
  assert.equal(clampWrongClearThreshold(0), 0);
  assert.equal(clampWrongClearThreshold(-2), 0);
  assert.equal(clampWrongClearThreshold(3), 3);

  // Put q1 in wrong book
  let state = recordAttempt(EMPTY_STUDY_STATE, q1, ['Z'], false, {
    wrongClearThreshold: 0,
  });
  assert.equal(state.progressById[q1.id]?.inWrongBook, true);

  // Answer correctly 5 times under threshold=0 -> must NEVER auto-remove
  for (let i = 0; i < 5; i += 1) {
    state = recordAttempt(state, q1, q1.correctAnswers, true, {
      clearWrongOnCorrect: true,
      wrongClearThreshold: 0,
    });
    assert.equal(state.progressById[q1.id]?.inWrongBook, true);
  }

  // Under threshold=2 -> stays after 1st correct, auto-removes on 2nd correct
  let s2 = recordAttempt(EMPTY_STUDY_STATE, q1, ['Z'], false, {
    wrongClearThreshold: 2,
  });
  s2 = recordAttempt(s2, q1, q1.correctAnswers, true, {
    wrongClearThreshold: 2,
  });
  assert.equal(s2.progressById[q1.id]?.inWrongBook, true);
  assert.equal(s2.progressById[q1.id]?.wrongClearStreak, 1);

  s2 = recordAttempt(s2, q1, q1.correctAnswers, true, {
    wrongClearThreshold: 2,
  });
  assert.equal(s2.progressById[q1.id]?.inWrongBook, false);
  assert.equal(s2.progressById[q1.id]?.wrongClearStreak, 0);
});

test('autoNextDelayMs defaults to 280ms and maps to 3-tier speed presets', () => {
  assert.equal(DEFAULT_AUTO_NEXT_DELAY_MS, 280);
  assert.equal(clampAutoNextDelayMs(undefined), 280);
  assert.equal(clampAutoNextDelayMs(50), 150);
  assert.equal(clampAutoNextDelayMs(3000), 1500);
  assert.equal(getAutoNextPresetIndex(280), 0);
  assert.equal(getAutoNextPresetIndex(250), 0);
  assert.equal(getAutoNextPresetIndex(350), 1);
  assert.equal(getAutoNextPresetIndex(650), 2);
});

test('filterAndSortWrongQuestions filters by archive, timeRange, chapter, tag, notes and sorts cleanly', () => {
  const now = new Date('2026-06-15T12:00:00Z').getTime();
  const q1 = QUESTIONS[0];
  const q2 = QUESTIONS[1];
  const q3 = QUESTIONS[10];

  let state = recordAttempt(EMPTY_STUDY_STATE, q1, ['Z'], false, {
    timestamp: now - 3600_000, // today
  });
  // Make q2 fail twice 3 days ago
  state = recordAttempt(state, q2, ['Z'], false, {
    timestamp: now - 3 * 86400_000,
  });
  state = recordAttempt(state, q2, ['Z'], false, {
    timestamp: now - 3 * 86400_000 + 1000,
  });
  // Make q3 fail 15 days ago and archive it
  state = recordAttempt(state, q3, ['Z'], false, {
    timestamp: now - 15 * 86400_000,
  });
  state = setWrongQuestionArchived(state, q3.id, true, now - 1000);

  // Active earliest-wrong sort ('recent' key): q2 (3d ago) before q1 (today)
  const activeRecent = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'recent',
    now,
  });
  assert.deepEqual(
    activeRecent.map((q) => q.id),
    [q2.id, q1.id]
  );

  // Active wrongCount sort: q2 (2 wrong) before q1 (1 wrong)
  const activeMostWrong = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'wrongCount',
    now,
  });
  assert.deepEqual(
    activeMostWrong.map((q) => q.id),
    [q2.id, q1.id]
  );

  // Order sort (default): ascending question.order
  const activeByOrder = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'order',
    now,
  });
  assert.deepEqual(
    activeByOrder.map((q) => q.id),
    q1.order <= q2.order ? [q1.id, q2.id] : [q2.id, q1.id]
  );

  // Archived tab returns q3
  const archived = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'archived',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'order',
    now,
  });
  assert.deepEqual(
    archived.map((q) => q.id),
    [q3.id]
  );

  // Today filter returns only q1
  const todayOnly = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'today',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'order',
    now,
  });
  assert.deepEqual(
    todayOnly.map((q) => q.id),
    [q1.id]
  );

  // Notes filter + tag filter
  const withNoteAndTag = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: getWrongQuestionTag(q2),
    onlyWithNotes: true,
    questionIdsWithNotes: new Set([q2.id]),
    sortBy: 'order',
    now,
  });
  assert.deepEqual(
    withNoteAndTag.map((q) => q.id),
    [q2.id]
  );
});

test('wrong-book sort defaults, unified labels, legacy migration, and tie-breaking', () => {
  assert.equal(DEFAULT_WRONG_SORT_BY, 'order');
  assert.deepEqual(
    WRONG_BOOK_SORT_OPTIONS.map((o) => o.id),
    ['order', 'wrongCount', 'recent']
  );
  assert.deepEqual(
    WRONG_BOOK_SORT_OPTIONS.map((o) => o.label),
    ['按题号', '出错最多', '最早出错']
  );
  assert.equal(normalizeWrongSortBy('most_wrong'), 'wrongCount');
  assert.equal(normalizeWrongSortBy('wrongCount'), 'wrongCount');
  assert.equal(normalizeWrongSortBy('recent'), 'recent');
  assert.equal(normalizeWrongSortBy('earliest'), 'recent');
  assert.equal(normalizeWrongSortBy('order'), 'order');
  assert.equal(normalizeWrongSortBy('unknown_value'), 'order');
  assert.equal(normalizeWrongSortBy(undefined), 'order');
  assert.equal(normalizeWrongTimeRange('invalid'), 'all');
  assert.equal(normalizeWrongArchiveTab('invalid'), 'active');

  // Equal wrongCount and timestamp tie-break by ascending question.order
  const now = new Date('2026-06-15T12:00:00Z').getTime();
  const qA = QUESTIONS[2];
  const qB = QUESTIONS[0];
  let state = recordAttempt(EMPTY_STUDY_STATE, qA, ['Z'], false, { timestamp: now - 5000 });
  state = recordAttempt(state, qB, ['Z'], false, { timestamp: now - 5000 });
  const expectedIds = qA.order < qB.order ? [qA.id, qB.id] : [qB.id, qA.id];
  const sortedWrongCount = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'wrongCount',
    now,
  });
  assert.deepEqual(sortedWrongCount.map((q) => q.id), expectedIds);
  const sortedRecent = filterAndSortWrongQuestions(QUESTIONS, state, {
    archiveTab: 'active',
    timeRange: 'all',
    chapterId: 'all',
    tag: 'all',
    onlyWithNotes: false,
    sortBy: 'recent',
    now,
  });
  assert.deepEqual(sortedRecent.map((q) => q.id), expectedIds);
});

test('preferences and medstats_ui_filters_v1 helpers persist and safely fall back', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: mockLocalStorage };

  try {
    // Defaults
    const defPrefs = loadPreferences();
    assert.equal(defPrefs.wrongSortBy, 'order');
    assert.equal(defPrefs.wrongTimeFilter, 'all');
    assert.equal(defPrefs.wrongOnlyWithNotes, false);
    assert.equal(defPrefs.wrongArchiveTab, 'active');

    // Legacy most_wrong and invalid value migration
    mockLocalStorage.setItem(
      'medstats_prefs_v1',
      JSON.stringify({ wrongSortBy: 'most_wrong', wrongTimeFilter: 'bogus', wrongArchiveTab: 'bogus' })
    );
    const migrated = loadPreferences();
    assert.equal(migrated.wrongSortBy, 'wrongCount');
    assert.equal(migrated.wrongTimeFilter, 'all');
    assert.equal(migrated.wrongArchiveTab, 'active');

    mockLocalStorage.setItem('medstats_prefs_v1', JSON.stringify({ wrongSortBy: 'nope' }));
    assert.equal(loadPreferences().wrongSortBy, 'order');

    savePreferences({ ...defPrefs, wrongSortBy: 'recent', wrongOnlyWithNotes: true });
    assert.equal(loadPreferences().wrongSortBy, 'recent');
    assert.equal(loadPreferences().wrongOnlyWithNotes, true);

    // QuestionBankView filters per bank + chapter validation
    const validChapters = new Set(['ch1', 'ch2']);
    saveQuestionBankViewFilters('bankA', {
      showAllAnswers: false,
      onlyBookmarked: true,
      typeFilter: 'multiple',
      chapterFilter: 'ch2',
    });
    assert.deepEqual(loadQuestionBankViewFilters('bankA', validChapters), {
      showAllAnswers: false,
      onlyBookmarked: true,
      typeFilter: 'multiple',
      chapterFilter: 'ch2',
    });
    // Removed chapter falls back safely to 'all'
    assert.equal(
      loadQuestionBankViewFilters('bankA', new Set(['ch1'])).chapterFilter,
      'all'
    );
    // Isolated per bank
    assert.equal(
      loadQuestionBankViewFilters('bankB', validChapters).showAllAnswers,
      true
    );

    // Heatmap range
    assert.equal(loadHeatmapWrongRange(), 'today');
    saveHeatmapWrongRange('7d');
    assert.equal(loadHeatmapWrongRange(), '7d');

    // MockExamView prefs + chapter validation
    saveMockExamViewPrefs('bankA', { scope: 'ch2', hubMode: 'rogue' });
    assert.deepEqual(loadMockExamViewPrefs('bankA', validChapters), {
      scope: 'ch2',
      hubMode: 'rogue',
    });
    assert.equal(
      loadMockExamViewPrefs('bankA', new Set(['ch1'])).scope,
      'quick15'
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('firstWrongAt is not overwritten on repeat wrong attempts and skipLastQuestionId preserves normal lastQuestionId', () => {
  const q1 = QUESTIONS[0];
  const q2 = QUESTIONS[1];
  const t1 = 1_700_000_000_000;
  const t2 = t1 + 3_600_000;
  let state = recordAttempt(EMPTY_STUDY_STATE, q1, ['A'], true, { timestamp: t1 - 1000 });
  assert.equal(state.lastQuestionId, q1.id);

  // Wrong attempt inside wrong-book drill with skipLastQuestionId
  state = recordAttempt(state, q2, ['Z'], false, {
    timestamp: t1,
    skipLastQuestionId: true,
  });
  assert.equal(state.lastQuestionId, q1.id);
  assert.equal(state.progressById[q2.id]?.firstWrongAt, t1);

  // Repeat wrong attempt must NOT overwrite firstWrongAt
  state = recordAttempt(state, q2, ['Z'], false, {
    timestamp: t2,
    skipLastQuestionId: true,
  });
  assert.equal(state.progressById[q2.id]?.firstWrongAt, t1);
  assert.equal(state.progressById[q2.id]?.lastWrongAt, t2);
  assert.equal(state.lastQuestionId, q1.id);
});

test('floating orb independent dimensions, horizontal bleed, edge overshoot buffer/hysteresis, and dockedEdge persistence', () => {
  // Independent width/height + horizontal bleed allows hugging left/right edges without false vertical-height padding
  const dims = { width: 120, height: 158 };
  const bleed = getOrbHorizontalBleedPx(dims.width);
  assert.equal(bleed, Math.round(120 * 0.24)); // 29px

  const leftEdge = clampOrbPosition({ x: -200, y: 200 }, 390, 844, dims, ORB_EDGE_MARGIN_PX, 8, bleed, 8);
  assert.equal(leftEdge.x, 4 - bleed); // -25px
  assert.equal(leftEdge.y, 200);

  const rightEdge = clampOrbPosition({ x: 999, y: 999 }, 390, 844, dims, ORB_EDGE_MARGIN_PX, 8, bleed, 8);
  assert.equal(rightEdge.x, 390 - 120 - 4 + bleed); // 295px
  assert.equal(rightEdge.y, 844 - 158 - 8); // 678px

  // Safe interior: no overshoot, no rubber offset, no dock preview
  const safeRes = evaluateOrbEdgeDrag({
    rawX: 120,
    rawY: 200,
    viewportWidth: 390,
    viewportHeight: 844,
    orbWidth: 120,
    orbHeight: 158,
    prevDockPreview: null,
  });
  assert.equal(safeRes.overshootPx, 0);
  assert.equal(safeRes.rubberOffsetX, 0);
  assert.equal(safeRes.nextDockPreview, null);

  // Buffer zone (0 < overshoot <= 38px): gentle rubber-band offset, does NOT trigger dock preview
  const rightMinMax = 390 - 120 - 4 + bleed;
  const bufferRight = evaluateOrbEdgeDrag({
    rawX: rightMinMax + 25,
    rawY: 220,
    viewportWidth: 390,
    viewportHeight: 844,
    orbWidth: 120,
    orbHeight: 158,
    prevDockPreview: null,
  });
  assert.equal(bufferRight.clampedX, rightMinMax);
  assert.equal(bufferRight.overshootEdge, 'right');
  assert.equal(bufferRight.overshootPx, 25);
  assert.equal(bufferRight.rubberOffsetX, Math.round(25 * 0.28));
  assert.equal(bufferRight.nextDockPreview, null);

  // Threshold exceeded (> 38px) on left edge enters dock preview
  const leftMin = 4 - bleed;
  const enterLeft = evaluateOrbEdgeDrag({
    rawX: leftMin - 45,
    rawY: 220,
    viewportWidth: 390,
    viewportHeight: 844,
    orbWidth: 120,
    orbHeight: 158,
    prevDockPreview: null,
  });
  assert.equal(enterLeft.clampedX, leftMin);
  assert.equal(enterLeft.overshootEdge, 'left');
  assert.equal(enterLeft.nextDockPreview, 'left');
  assert.ok(enterLeft.rubberOffsetX < 0);

  // Hysteresis: pulling back to 34px (> 30px) keeps preview; <= 30px cancels preview
  const holdLeft = evaluateOrbEdgeDrag({
    rawX: leftMin - 34,
    rawY: 220,
    viewportWidth: 390,
    viewportHeight: 844,
    orbWidth: 120,
    orbHeight: 158,
    prevDockPreview: 'left',
  });
  assert.equal(holdLeft.nextDockPreview, 'left');

  const cancelLeft = evaluateOrbEdgeDrag({
    rawX: leftMin - 30,
    rawY: 220,
    viewportWidth: 390,
    viewportHeight: 844,
    orbWidth: 120,
    orbHeight: 158,
    prevDockPreview: 'left',
  });
  assert.equal(cancelLeft.nextDockPreview, null);

  // Docked tab Y clamps strictly within [56, vh - 110]
  assert.equal(clampDockedTabY(10, 800), 56);
  assert.equal(clampDockedTabY(790, 800), 690);
  assert.equal(clampDockedTabY(320, 800), 320);

  // Persistence in medstats_orb_pos_v1: legacy saves default dockedEdge to null, new saves round-trip
  const mem = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: mockLocalStorage };
  try {
    mem.set('medstats_orb_pos_v1', JSON.stringify({ x: 88, y: 240 }));
    assert.deepEqual(loadOrbPosition(), { x: 88, y: 240, dockedEdge: null });

    saveOrbPosition({ x: 295, y: 310, dockedEdge: 'right' });
    assert.deepEqual(loadOrbPosition(), { x: 295, y: 310, dockedEdge: 'right' });

    saveOrbPosition({ x: -25, y: 180, dockedEdge: 'left' });
    assert.deepEqual(loadOrbPosition(), { x: -25, y: 180, dockedEdge: 'left' });

    saveOrbPosition({ x: 100, y: 200, dockedEdge: null });
    assert.deepEqual(loadOrbPosition(), { x: 100, y: 200, dockedEdge: null });
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

