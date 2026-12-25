import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRACTICE_TYPE_ORDER,
  SWIPE_CLICK_LOCK_MS,
  SWIPE_MOVE_CANCEL_THRESHOLD_PX,
  SWIPE_NAV_THROTTLE_MS,
  SWIPE_VISUAL_DRAG_THRESHOLD_PX,
  TOUCH_TAP_MAX_DURATION_MS,
  TOUCH_TAP_MAX_MOVE_PX,
  TOUCH_TAP_MAX_SCROLL_PX,
  buildPracticeCardTransitionKey,
  classifyPracticeTouchEnd,
  getPracticeCardMotionSpec,
  resolveIndexTransition,
  resolveTypeSwitchTransition,
  shouldRevealQuestionAnswer,
  shouldSuppressSwipeClick,
} from './practiceTransition';

test('resolveTypeSwitchTransition resolves directional slide based on tab order', () => {
  assert.equal(resolveTypeSwitchTransition('all', 'single'), 'type-next');
  assert.equal(resolveTypeSwitchTransition('single', 'case'), 'type-next');
  assert.equal(resolveTypeSwitchTransition('case', 'term'), 'type-prev');
  assert.equal(resolveTypeSwitchTransition('term', 'all'), 'type-prev');
  assert.equal(resolveTypeSwitchTransition('single', 'single'), 'jump');
  assert.equal(resolveTypeSwitchTransition('multiple', 'matching'), 'type-next');
  assert.equal(PRACTICE_TYPE_ORDER.length, 8);
});

test('resolveIndexTransition resolves forward, backward, and unchanged indices', () => {
  assert.equal(resolveIndexTransition(0, 1), 'next');
  assert.equal(resolveIndexTransition(2, 10), 'next');
  assert.equal(resolveIndexTransition(5, 4), 'prev');
  assert.equal(resolveIndexTransition(5, 0), 'prev');
  assert.equal(resolveIndexTransition(3, 3), 'jump');
});

test('getPracticeCardMotionSpec produces mirrored horizontal vectors and bounded subtle durations', () => {
  const nextSpec = getPracticeCardMotionSpec('next');
  const prevSpec = getPracticeCardMotionSpec('prev');
  assert.equal(nextSpec.enterX, -prevSpec.enterX);
  assert.equal(nextSpec.exitX, -prevSpec.exitX);
  assert.ok(nextSpec.enterX > 0 && nextSpec.enterX <= 28);
  assert.ok(nextSpec.exitX < 0);

  const typeNext = getPracticeCardMotionSpec('type-next');
  const typePrev = getPracticeCardMotionSpec('type-prev');
  assert.equal(typeNext.enterX, -typePrev.enterX);
  assert.equal(typeNext.enterY, typePrev.enterY);
  assert.ok(typeNext.enterY > 0);

  const chapterSpec = getPracticeCardMotionSpec('chapter');
  assert.equal(chapterSpec.enterX, 0);
  assert.ok(chapterSpec.enterY > 0 && chapterSpec.enterY <= 20);
  assert.ok(chapterSpec.exitY < 0);
  assert.ok(chapterSpec.enterDuration <= 0.28);
  assert.ok(chapterSpec.exitDuration <= 0.14);
});

test('buildPracticeCardTransitionKey changes when chapter, type, shuffle, or question changes even with same questionId', () => {
  const base = {
    questionId: 'q1',
    chapterFilter: 'all',
    typeFilter: 'all' as const,
    drillWrongOnly: false,
    customSessionId: null,
    shuffleMode: false,
    shuffleSeed: 101,
  };

  const kAll = buildPracticeCardTransitionKey(base);
  const kSingle = buildPracticeCardTransitionKey({
    ...base,
    typeFilter: 'single',
  });
  const kCh1 = buildPracticeCardTransitionKey({
    ...base,
    chapterFilter: 'ch1',
  });
  const kQ2 = buildPracticeCardTransitionKey({
    ...base,
    questionId: 'q2',
  });
  const kShuf1 = buildPracticeCardTransitionKey({
    ...base,
    shuffleMode: true,
    shuffleSeed: 101,
  });
  const kShuf2 = buildPracticeCardTransitionKey({
    ...base,
    shuffleMode: true,
    shuffleSeed: 245,
  });
  const kEmpty = buildPracticeCardTransitionKey({
    ...base,
    questionId: null,
  });

  // Same questionId under different chapter or type filter still produces distinct keys
  assert.notEqual(kAll, kSingle);
  assert.notEqual(kAll, kCh1);
  assert.notEqual(kAll, kQ2);
  assert.notEqual(kAll, kShuf1);
  assert.notEqual(kShuf1, kShuf2);
  assert.notEqual(kAll, kEmpty);

  // Identical state stays stable so answering/bookmarking never re-triggers card entrance
  assert.equal(kAll, buildPracticeCardTransitionKey({ ...base }));
});

test('transition durations stay crisp (<= 120ms) and swipe guard constants stay bounded', () => {
  for (const kind of [
    'next',
    'prev',
    'type-next',
    'type-prev',
    'chapter',
    'shuffle',
    'jump',
  ] as const) {
    const spec = getPracticeCardMotionSpec(kind);
    assert.ok(spec.enterDuration <= 0.12, `${kind} enterDuration too slow: ${spec.enterDuration}`);
    assert.ok(spec.exitDuration <= 0.1, `${kind} exitDuration too slow: ${spec.exitDuration}`);
  }
  assert.equal(SWIPE_MOVE_CANCEL_THRESHOLD_PX, 10);
  assert.equal(SWIPE_CLICK_LOCK_MS, 160);
  assert.equal(SWIPE_NAV_THROTTLE_MS, 180);
});

test('shouldRevealQuestionAnswer strictly blocks stale answered state from spoiling next question', () => {
  // Answering q1 MUST NOT reveal q2 on the transition frame
  assert.equal(
    shouldRevealQuestionAnswer({
      studyMode: 'quiz',
      currentQuestionId: 'q2',
      answeredQuestionId: 'q1',
      submitted: true,
      hasRestoredSavedAttempt: false,
    }),
    false
  );

  // Matching ID reveals normally
  assert.equal(
    shouldRevealQuestionAnswer({
      studyMode: 'quiz',
      currentQuestionId: 'q2',
      answeredQuestionId: 'q2',
      submitted: true,
      hasRestoredSavedAttempt: false,
    }),
    true
  );

  // Saved progress for q2 itself restores cleanly
  assert.equal(
    shouldRevealQuestionAnswer({
      studyMode: 'quiz',
      currentQuestionId: 'q2',
      answeredQuestionId: null,
      submitted: false,
      hasRestoredSavedAttempt: true,
    }),
    true
  );

  // Recite mode always reveals; flashcard quiz reveal guard stays false
  assert.equal(
    shouldRevealQuestionAnswer({
      studyMode: 'recite',
      currentQuestionId: 'q2',
      answeredQuestionId: null,
      submitted: false,
      hasRestoredSavedAttempt: false,
    }),
    true
  );
  assert.equal(
    shouldRevealQuestionAnswer({
      studyMode: 'flashcard',
      currentQuestionId: 'q2',
      answeredQuestionId: 'q2',
      submitted: true,
      hasRestoredSavedAttempt: true,
    }),
    false
  );
});

test('shouldSuppressSwipeClick blocks synthetic clicks after movement or during lock window', () => {
  assert.equal(
    shouldSuppressSwipeClick({
      nowMs: 1000,
      lockUntilMs: 0,
      touchMovedPastThreshold: true,
    }),
    true
  );
  assert.equal(
    shouldSuppressSwipeClick({
      nowMs: 1100,
      lockUntilMs: 1160,
      touchMovedPastThreshold: false,
    }),
    true
  );
  assert.equal(
    shouldSuppressSwipeClick({
      nowMs: 1160,
      lockUntilMs: 1160,
      touchMovedPastThreshold: false,
    }),
    false
  );
});

test('classifyPracticeTouchEnd recognizes crisp mobile option taps even with minor thumb micro-jitter', () => {
  assert.equal(SWIPE_VISUAL_DRAG_THRESHOLD_PX, 24);
  assert.equal(TOUCH_TAP_MAX_MOVE_PX, 14);
  assert.equal(TOUCH_TAP_MAX_SCROLL_PX, 6);
  assert.equal(TOUCH_TAP_MAX_DURATION_MS, 500);

  // Tap on option with 8px thumb wobble -> tap
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 8,
      scrollDeltaY: 0,
      elapsedMs: 110,
      verticalScrollDetected: false,
      startedOnOption: true,
      swipeDirection: null,
    }),
    'tap'
  );

  // Non-option tap -> scroll_or_cancel (handled by normal clicks)
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 2,
      scrollDeltaY: 0,
      elapsedMs: 80,
      verticalScrollDetected: false,
      startedOnOption: false,
      swipeDirection: null,
    }),
    'scroll_or_cancel'
  );
});

test('classifyPracticeTouchEnd distinguishes vertical scroll and horizontal swipe from option taps', () => {
  // Horizontal swipe over option area -> swipe
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 95,
      scrollDeltaY: 0,
      elapsedMs: 220,
      verticalScrollDetected: false,
      startedOnOption: true,
      swipeDirection: 'next',
    }),
    'swipe'
  );

  // Vertical scroll over option area -> never triggers false tap
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 80,
      scrollDeltaY: 64,
      elapsedMs: 240,
      verticalScrollDetected: true,
      startedOnOption: true,
      swipeDirection: null,
    }),
    'scroll_or_cancel'
  );

  // Page scrolled even slightly (> 6px) -> never triggers false tap
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 10,
      scrollDeltaY: 12,
      elapsedMs: 140,
      verticalScrollDetected: false,
      startedOnOption: true,
      swipeDirection: null,
    }),
    'scroll_or_cancel'
  );

  // Long press (> 500ms) -> never triggers tap
  assert.equal(
    classifyPracticeTouchEnd({
      maxMovePx: 0,
      scrollDeltaY: 0,
      elapsedMs: 650,
      verticalScrollDetected: false,
      startedOnOption: true,
      swipeDirection: null,
    }),
    'scroll_or_cancel'
  );
});

