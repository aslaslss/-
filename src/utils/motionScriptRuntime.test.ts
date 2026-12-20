import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_MOTION_SCRIPTS,
  BUILTIN_MOTION_STAGES,
  DEFAULT_MANUAL_POSE,
  DEFAULT_MOTION_DURATION_SEC,
  MOTION_LAZY_REFINE_TAGS,
  MOTION_MACRO_SNIPPETS,
  compileAndValidateMotionScript,
  compileStagesToCtxCode,
  convertMotionFrameToLive2dPose,
  evaluateMotionScriptFrame,
  findStageIndexAtProgress,
  formatPosePickerCode,
  getStagePreviewProgress,
  normalizeStoryboardStages,
  toggleRefinePromptTag,
} from './motionScriptRuntime';

test('all 6 smoothed macro snippets compile cleanly and produce motion', () => {
  assert.equal(MOTION_MACRO_SNIPPETS.length, 6);
  for (const macro of MOTION_MACRO_SNIPPETS) {
    assert.ok(
      macro.snippet.includes('ctx.easeInOut') || macro.snippet.includes('ctx.easeOutBack'),
      `Macro ${macro.id} should use smooth easing`
    );
    const compiled = compileAndValidateMotionScript(macro.snippet);
    assert.equal(compiled.ok, true, `Macro ${macro.id} failed validation: ${!compiled.ok ? compiled.error : ''}`);
    if (compiled.ok) {
      const mid = evaluateMotionScriptFrame(
        compiled.fn,
        0.5 * DEFAULT_MOTION_DURATION_SEC,
        DEFAULT_MOTION_DURATION_SEC,
        0.5
      );
      assert.equal(mid.ok, true);
      if (mid.ok) {
        const hasMotion =
          mid.frame.head.x !== 0 ||
          mid.frame.head.y !== 0 ||
          mid.frame.head.z !== 0 ||
          mid.frame.hasHandCommand ||
          mid.frame.symbol !== null;
        assert.equal(hasMotion, true, `Macro ${macro.id} should produce non-trivial pose at progress=0.5`);
      }
    }
  }
});

test('inserting two macro snippets sequentially compiles without identifier collision', () => {
  const combined = MOTION_MACRO_SNIPPETS.map((m) => m.snippet).join('\n\n');
  const compiled = compileAndValidateMotionScript(combined);
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.error : '');
});

test('formatPosePickerCode formats head, body, and eyeBall cleanly and passes dry-run', () => {
  const neutralCode = formatPosePickerCode(DEFAULT_MANUAL_POSE);
  assert.equal(neutralCode, 'ctx.setHead({ x: 0, y: 0, z: 0 });');

  const richCode = formatPosePickerCode({
    active: true,
    headX: 12.4,
    headY: -6.2,
    headZ: 10.1,
    bodyX: -5,
    bodyZ: 7,
    eyeBallX: 0.456,
    eyeBallY: -0.123,
  });
  assert.equal(
    richCode,
    [
      'ctx.setHead({ x: 12, y: -6, z: 10 });',
      'ctx.setBody({ x: -5, z: 7 });',
      'ctx.setEyeBall(0.46, -0.12);',
    ].join('\n')
  );

  const compiled = compileAndValidateMotionScript(richCode);
  assert.equal(compiled.ok, true);
});

test('toggleRefinePromptTag appends without duplicating and toggles off cleanly', () => {
  assert.equal(MOTION_LAZY_REFINE_TAGS.length, 4);
  const tag = MOTION_LAZY_REFINE_TAGS[0];
  const step1 = toggleRefinePromptTag('先歪头微笑', tag.appendText);
  assert.equal(step1.added, true);
  assert.equal(step1.nextPrompt, `先歪头微笑\n- ${tag.appendText}`);

  const step2 = toggleRefinePromptTag(step1.nextPrompt, tag.appendText);
  assert.equal(step2.added, false);
  assert.equal(step2.nextPrompt, '先歪头微笑');
});

test('scrubbing built-in scripts at exact progress produces deterministic pose and symbol', () => {
  const compiled = compileAndValidateMotionScript(BUILTIN_MOTION_SCRIPTS.tsundere_wrong);
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;

  const at020 = evaluateMotionScriptFrame(
    compiled.fn,
    0.2 * DEFAULT_MOTION_DURATION_SEC,
    DEFAULT_MOTION_DURATION_SEC,
    0.2
  );
  assert.equal(at020.ok, true);
  if (!at020.ok) return;

  assert.equal(at020.frame.emotion, 'angry');
  assert.equal(at020.frame.symbol?.type, 'anger');
  assert.equal(at020.frame.symbol?.pos, 'forehead');

  const live2dPose = convertMotionFrameToLive2dPose(at020.frame, {
    hasArms: true,
    hasEyeSmile: true,
    progress: 0.2,
  });
  assert.ok(live2dPose.pose.headBody.angleX < -10);
  assert.equal(live2dPose.symbol?.type, 'anger');
});

test('all 10 BUILTIN_MOTION_STAGES compile via compileStagesToCtxCode and interpolate smoothly without jumps', () => {
  const slotKeys = Object.keys(BUILTIN_MOTION_STAGES) as Array<keyof typeof BUILTIN_MOTION_STAGES>;
  assert.equal(slotKeys.length, 10);

  for (const key of slotKeys) {
    const stages = BUILTIN_MOTION_STAGES[key];
    assert.equal(stages.length, 3);
    assert.equal(stages[0].startPct, 0);
    assert.equal(stages[0].endPct, 35);
    assert.equal(stages[1].startPct, 35);
    assert.equal(stages[1].endPct, 75);
    assert.equal(stages[2].startPct, 75);
    assert.equal(stages[2].endPct, 100);

    const code = compileStagesToCtxCode(stages);
    assert.ok(code.includes('ctx.lerp'), `Compiled code for ${key} should use ctx.lerp`);
    const compiled = compileAndValidateMotionScript(code);
    assert.equal(compiled.ok, true, `Slot ${key} compiled stages failed validation`);
    if (!compiled.ok) continue;

    // Verify each stage reaches its target pose at getStagePreviewProgress(stage)
    stages.forEach((stage, idx) => {
      const p = getStagePreviewProgress(stage);
      assert.equal(findStageIndexAtProgress(stages, p), idx);
      const res = evaluateMotionScriptFrame(
        compiled.fn,
        p * DEFAULT_MOTION_DURATION_SEC,
        DEFAULT_MOTION_DURATION_SEC,
        p
      );
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.frame.emotion, stage.emotion);
        assert.ok(Math.abs(res.frame.head.x - stage.headX) < 0.01);
        assert.ok(Math.abs(res.frame.head.y - stage.headY) < 0.01);
        assert.ok(Math.abs(res.frame.head.z - stage.headZ) < 0.01);
      }
    });

    // Verify C0 continuity across the 35% boundary between Stage 1 and Stage 2
    const beforeBoundary = evaluateMotionScriptFrame(
      compiled.fn,
      0.349 * DEFAULT_MOTION_DURATION_SEC,
      DEFAULT_MOTION_DURATION_SEC,
      0.349
    );
    const afterBoundary = evaluateMotionScriptFrame(
      compiled.fn,
      0.351 * DEFAULT_MOTION_DURATION_SEC,
      DEFAULT_MOTION_DURATION_SEC,
      0.351
    );
    assert.equal(beforeBoundary.ok && afterBoundary.ok, true);
    if (beforeBoundary.ok && afterBoundary.ok) {
      assert.ok(
        Math.abs(beforeBoundary.frame.head.x - afterBoundary.frame.head.x) < 1.5,
        `Stage boundary at 35% for ${key} should transition smoothly without sudden head.x jump`
      );
    }
  }
});

test('normalizeStoryboardStages keeps 2..4 stages contiguous from 0% to 100%', () => {
  const base = BUILTIN_MOTION_STAGES.auto_correct;
  const twoStages = normalizeStoryboardStages(base.slice(0, 2));
  assert.equal(twoStages.length, 2);
  assert.equal(twoStages[0].startPct, 0);
  assert.equal(twoStages[1].startPct, twoStages[0].endPct);
  assert.equal(twoStages[1].endPct, 100);

  const fourStages = normalizeStoryboardStages([
    ...base,
    { ...base[2], id: 'stage-4', label: '余韵', startPct: 85, endPct: 100 },
  ]);
  assert.equal(fourStages.length, 4);
  assert.equal(fourStages[0].startPct, 0);
  for (let i = 1; i < fourStages.length; i++) {
    assert.equal(fourStages[i].startPct, fourStages[i - 1].endPct);
    assert.ok(fourStages[i].endPct - fourStages[i].startPct >= 10);
  }
  assert.equal(fourStages[3].endPct, 100);
});

