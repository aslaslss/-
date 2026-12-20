import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeLimbParameters,
  classifyLimbSide,
  computeEffectiveParamValue,
  createReactionMicroRandomness,
  evaluateLive2dReactionPose,
  getReactionDurationMs,
  resolveLive2dChoreographyProfile,
  type Live2dTemplateId,
} from './live2dChoreography';

test('dynamic persona auto-classification works purely from persona text without hardcoded IDs', () => {
  const coolChar = resolveLive2dChoreographyProfile({
    name: '自定义A',
    title: '高冷严谨教授',
    systemPrompt: '语气冷静克制、逻辑严密，擅长严谨审视医学推导漏洞。',
    greeting: '把题目交上来，我来审视你的思路。',
    wrongReactionStyle: 'auto',
  });
  assert.equal(coolChar.template, 'strict');
  assert.equal(coolChar.tendency, 'cool');
  assert.ok(coolChar.amplitudeScale < 1);

  const gentleChar = resolveLive2dChoreographyProfile({
    name: '自定义B',
    title: '温柔治愈学姐',
    systemPrompt: '温柔体贴、耐心鼓励，用暖心柔和的方式陪伴复习。',
    greeting: '别着急，我一直陪着你慢慢梳理。',
    wrongReactionStyle: 'auto',
  });
  assert.equal(gentleChar.template, 'comfort');
  assert.equal(gentleChar.tendency, 'gentle');

  const tsundereChar = resolveLive2dChoreographyProfile({
    name: '自定义C',
    title: '傲娇嘴硬大小姐',
    systemPrompt: '嘴硬心软，爱哼哼，表面嗔怪其实很关心成绩。',
    greeting: '哼，才不是专门来陪你刷题的！',
    wrongReactionStyle: 'auto',
  });
  assert.equal(tsundereChar.template, 'tsundere');
  assert.equal(tsundereChar.tendency, 'tsundere');

  const energeticChar = resolveLive2dChoreographyProfile({
    name: '自定义D',
    title: '活泼元气乐子搭子',
    systemPrompt: '开朗欢脱爱整活，答错了会捧腹爆笑打趣你。',
    greeting: '哈哈今天也要元气满满冲题库！',
    wrongReactionStyle: 'auto',
  });
  assert.equal(energeticChar.template, 'laugh');
  assert.equal(energeticChar.tendency, 'energetic');
  assert.ok(energeticChar.amplitudeScale > 1);

  // Explicit template override takes precedence over persona text
  const overridden = resolveLive2dChoreographyProfile(
    {
      name: '温柔治愈学姐',
      title: '暖心学姐',
      systemPrompt: '温柔体贴',
      greeting: '你好',
      wrongReactionStyle: 'strict',
    },
    undefined
  );
  assert.equal(overridden.template, 'strict');
  assert.equal(overridden.requestedStyle, 'strict');
});

test('categorizeLimbParameters splits Cubism 4 and Cubism 2 arm, hand, and accessory params accurately', () => {
  assert.equal(classifyLimbSide('ParamArmLA'), 'L');
  assert.equal(classifyLimbSide('ParamArmRA'), 'R');
  assert.equal(classifyLimbSide('PARAM_HAND_L'), 'L');
  assert.equal(classifyLimbSide('PARAM_HAND_R'), 'R');
  assert.equal(classifyLimbSide('ParamShoulderRight'), 'R');
  assert.equal(classifyLimbSide('ParamWristL'), 'L');
  assert.equal(classifyLimbSide('ParamTail'), 'C');

  const categorized = categorizeLimbParameters([
    { id: 'ParamAngleX', min: -30, max: 30, def: 0 },
    { id: 'ParamArmLA', min: -10, max: 10, def: 0 },
    { id: 'ParamArmRA', min: -10, max: 10, def: 0 },
    { id: 'ParamElbowL', min: -30, max: 30, def: 0 },
    { id: 'ParamHandL', min: 0, max: 1, def: 0 },
    { id: 'ParamFistR', min: 0, max: 1, def: 0 },
    { id: 'PARAM_ARM_L', min: -1, max: 1, def: 0 },
    { id: 'PARAM_HAND_R', min: -1, max: 1, def: 0 },
    { id: 'ParamEarL', min: 0, max: 1, def: 0 },
    { id: 'ParamTail', min: -1, max: 1, def: 0 },
  ]);

  assert.equal(categorized.hasArms, true);
  assert.equal(categorized.hasHands, true);
  assert.deepEqual(
    categorized.armL.map((p) => p.id),
    ['ParamArmLA', 'ParamElbowL', 'PARAM_ARM_L']
  );
  assert.deepEqual(
    categorized.armR.map((p) => p.id),
    ['ParamArmRA']
  );
  assert.deepEqual(
    categorized.handL.map((p) => p.id),
    ['ParamHandL']
  );
  assert.deepEqual(
    categorized.handR.map((p) => p.id),
    ['ParamFistR', 'PARAM_HAND_R']
  );
  assert.deepEqual(
    categorized.accessory.map((p) => p.id),
    ['ParamEarL', 'ParamTail']
  );
});

test('computeEffectiveParamValue drives arms/hands into 75%~95% of real min/max range and returns to default at weight 0', () => {
  const symmetric = { min: -30, max: 30, def: 0 };
  assert.equal(computeEffectiveParamValue(symmetric, 0.9, 1), 27);
  assert.equal(computeEffectiveParamValue(symmetric, -0.85, 1), -25.5);
  assert.equal(computeEffectiveParamValue(symmetric, 0.9, 0), 0);

  // Zero-based [0, 1] hand/arm param should still move visibly for negative normalized targets
  const zeroBased = { min: 0, max: 1, def: 0 };
  assert.equal(computeEffectiveParamValue(zeroBased, 0.88, 1), 0.88);
  assert.equal(computeEffectiveParamValue(zeroBased, -0.84, 1), 0.84);
});

test('all 5 templates respect zero-jump, zero-pan, 2.3s~2.6s duration, 75%~95% hand drive, and clean idle return', () => {
  const templates: Live2dTemplateId[] = ['laugh', 'comfort', 'tsundere', 'strict'];
  const kinds = ['correct', 'wrong'] as const;

  for (const template of templates) {
    for (const kind of kinds) {
      const randLow = createReactionMicroRandomness(() => 0);
      const randHigh = createReactionMicroRandomness(() => 1);
      assert.equal(randLow.headTiltScale, 0.9);
      assert.equal(randLow.holdDeltaMs, -100);
      assert.equal(randHigh.headTiltScale, 1.1);
      assert.equal(randHigh.holdDeltaMs, 100);

      const dur = getReactionDurationMs(kind, template, { headTiltScale: 1, holdDeltaMs: 0 });
      assert.ok(dur >= 2300 && dur <= 2600, `${template}-${kind} duration ${dur} out of [2300, 2600]`);

      let maxLimbPeak = 0;

      for (let step = 0; step <= 40; step += 1) {
        const p = step / 40;
        const pose = evaluateLive2dReactionPose({
          kind,
          template,
          progress: p,
          hasArms: true,
          hasEyeSmile: true,
        });

        // Hard global constraints
        assert.equal(pose.container.offsetX, 0, `${template}-${kind} offsetX must be 0`);
        assert.ok(
          pose.container.offsetYFrac >= 0,
          `${template}-${kind} p=${p} offsetYFrac must never jump upward (<0)`
        );
        assert.ok(
          pose.container.scaleX >= 0.98 && pose.container.scaleX <= 1.02,
          `${template}-${kind} scaleX out of restrained bounds`
        );
        assert.ok(
          pose.container.scaleY >= 0.98 && pose.container.scaleY <= 1.02,
          `${template}-${kind} scaleY out of restrained bounds`
        );

        const limbPeak = Math.max(
          Math.abs(pose.limbs.armL),
          Math.abs(pose.limbs.armR),
          Math.abs(pose.limbs.handL),
          Math.abs(pose.limbs.handR)
        );
        if (limbPeak > maxLimbPeak) maxLimbPeak = limbPeak;
      }

      // Every template must push real arm/hand parameters into at least 75%~95% effective range
      assert.ok(
        maxLimbPeak >= 0.75 && maxLimbPeak <= 0.96,
        `${template}-${kind} limb peak ${maxLimbPeak} should be in [0.75, 0.96]`
      );

      // Start (p=0) and End (p=1) return cleanly to idle (zero residual stuck expression/pose)
      const startPose = evaluateLive2dReactionPose({
        kind,
        template,
        progress: 0,
        hasArms: true,
        hasEyeSmile: true,
      });
      const endPose = evaluateLive2dReactionPose({
        kind,
        template,
        progress: 1,
        hasArms: true,
        hasEyeSmile: true,
      });
      assert.equal(startPose.expression.weight, 0);
      assert.equal(endPose.expression.weight, 0);
      assert.equal(endPose.limbs.weight, 0);
      assert.equal(endPose.headBody.weight, 0);
      assert.equal(endPose.container.offsetYFrac, 0);
    }
  }
});

test('template-specific expressions and fallback behavior match specification', () => {
  // Comfort-correct: gentleSmile with closed mouth (mouthOpenY === 0) and head tilt ~14 deg
  const comfortCorrect = evaluateLive2dReactionPose({
    kind: 'correct',
    template: 'comfort',
    progress: 0.45,
    hasArms: true,
    hasEyeSmile: true,
  });
  assert.equal(comfortCorrect.expression.id, 'gentleSmile');
  assert.equal(comfortCorrect.expression.mouthOpenY, 0);
  assert.ok(Math.abs(comfortCorrect.headBody.angleZ - 14) < 1.5);

  // Strict-wrong: coldHalfLidded with eyeOpen === 0.4 and arms gathered motionless
  const strictWrong = evaluateLive2dReactionPose({
    kind: 'wrong',
    template: 'strict',
    progress: 0.45,
    hasArms: true,
    hasEyeSmile: true,
  });
  assert.equal(strictWrong.expression.id, 'coldHalfLidded');
  assert.equal(strictWrong.expression.eyeOpen, 0.4);
  assert.equal(strictWrong.expression.mouthOpenY, 0);

  // Tsundere-correct: shyBlush transitions from gazing away to peeking back after pause
  const tsunAway = evaluateLive2dReactionPose({
    kind: 'correct',
    template: 'tsundere',
    progress: 0.30,
    hasArms: true,
    hasEyeSmile: true,
  });
  const tsunPeek = evaluateLive2dReactionPose({
    kind: 'correct',
    template: 'tsundere',
    progress: 0.72,
    hasArms: true,
    hasEyeSmile: true,
  });
  assert.equal(tsunAway.expression.id, 'shyBlush');
  assert.equal(tsunAway.expression.cheek, 1.0);
  assert.ok((tsunAway.expression.eyeBallX ?? 0) < 0);
  assert.ok((tsunPeek.expression.eyeBallX ?? 0) > 0);
  assert.ok(tsunPeek.expression.mouthForm > tsunAway.expression.mouthForm);

  // Tsundere-wrong: puffyAngry with clenched fists >= 0.90
  const tsunWrong = evaluateLive2dReactionPose({
    kind: 'wrong',
    template: 'tsundere',
    progress: 0.45,
    hasArms: true,
    hasEyeSmile: true,
  });
  assert.equal(tsunWrong.expression.id, 'puffyAngry');
  assert.equal(tsunWrong.expression.browY, -1.0);
  assert.equal(tsunWrong.expression.mouthOpenY, 0.22);
  assert.ok(tsunWrong.limbs.handL >= 0.9 && tsunWrong.limbs.handR >= 0.9);

  // No-arm fallback smoothly amplifies upper body lean instead of distorting
  const withArms = evaluateLive2dReactionPose({
    kind: 'wrong',
    template: 'laugh',
    progress: 0.45,
    hasArms: true,
    hasEyeSmile: true,
  });
  const withoutArms = evaluateLive2dReactionPose({
    kind: 'wrong',
    template: 'laugh',
    progress: 0.45,
    hasArms: false,
    hasEyeSmile: true,
  });
  assert.ok(Math.abs(withoutArms.headBody.bodyAngleY) > Math.abs(withArms.headBody.bodyAngleY));
});
