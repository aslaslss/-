import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CHAPTERS, QUESTIONS } from '../data/questions';
import {
  EMPTY_STUDY_STATE,
  computeChapterStats,
  computeOverallStats,
  filterQuestions,
  formatDuration,
  getInitialQuestionViewState,
  getQuestionTypeLabel,
  gradeQuestion,
  isObjectiveQuestion,
  isSubjectiveQuestion,
  recordAttempt,
  removeFromWrongBook,
  resetAnswerMarks,
  resolveSwipeDirection,
  selectMockExamQuestions,
  shuffleQuestions,
  toggleBookmark,
} from './quizLogic';
import {
  CHAT_QUICK_ACTIONS,
  buildQuestionContextPayload,
  buildStudySnapshot,
  clampOrbPosition,
  getDefaultOrbPosition,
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

  // Resetting answer marks wipes progressById & lastQuestionId while keeping bookmarks & examHistory
  const cleared = resetAnswerMarks(state);
  assert.deepEqual(cleared.progressById, {});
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
