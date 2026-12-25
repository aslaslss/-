import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditQuestionList,
  isPlaceholderText,
  validateQuestionQuality,
} from './questionQualityValidator.ts';

test('isPlaceholderText detects placeholder options and lazy defaults', () => {
  assert.equal(isPlaceholderText('选项 A'), true);
  assert.equal(isPlaceholderText('Option B'), true);
  assert.equal(isPlaceholderText('待补充'), true);
  assert.equal(isPlaceholderText('略'), true);
  assert.equal(isPlaceholderText('压力感受性反射'), false);
});

test('validateQuestionQuality flags placeholder options, out-of-bounds answers, and insufficient options', () => {
  const broken = validateQuestionQuality({
    id: 'q1',
    type: 'single',
    stem: '关于正态分布特征的描述，下列哪项正确？',
    options: [
      { key: 'A', text: '选项 A' },
      { key: 'B', text: '均数等于中位数' },
    ],
    correctAnswers: ['D'],
    answerSummary: 'D',
    explanation: '',
  });

  const codes = broken.issues.map((i) => i.code);
  assert.equal(broken.hasError, true);
  assert.equal(broken.isHealthy, false);
  assert.ok(codes.includes('placeholder_option'));
  assert.ok(codes.includes('answer_out_of_bounds'));
  assert.ok(codes.includes('missing_explanation'));
});

test('validateQuestionQuality flags duplicate options and short/garbled stems', () => {
  const dup = validateQuestionQuality({
    id: 'q2',
    type: 'single',
    stem: '短\uFFFD',
    options: [
      { key: 'A', text: '卡方检验' },
      { key: 'B', text: '卡方检验' },
    ],
    correctAnswers: ['A'],
    explanation: '详解',
  });

  const codes = dup.issues.map((i) => i.code);
  assert.equal(dup.hasError, true);
  assert.ok(codes.includes('short_or_garbled_stem'));
  assert.ok(codes.includes('duplicate_option'));
});

test('validateQuestionQuality treats missing explanation strictly as non-blocking warning', () => {
  const noExp = validateQuestionQuality({
    id: 'q3',
    type: 'single',
    stem: '计量资料两样本均数比较，若方差齐且正态分布，可选用哪种检验？',
    options: [
      { key: 'A', text: '成组 t 检验' },
      { key: 'B', text: '卡方检验' },
      { key: 'C', text: '秩和检验' },
    ],
    correctAnswers: ['A'],
    answerSummary: 'A. 成组 t 检验',
    explanation: '',
  });

  assert.equal(noExp.hasError, false);
  assert.equal(noExp.hasWarning, true);
  assert.equal(noExp.isHealthy, true);
  assert.equal(noExp.issues.length, 1);
  assert.equal(noExp.issues[0].code, 'missing_explanation');
  assert.equal(noExp.issues[0].severity, 'warning');
});

test('auditQuestionList summarizes healthy vs error vs warningOnly counts accurately', () => {
  const summary = auditQuestionList([
    {
      id: 'ok',
      type: 'short',
      stem: '简述随机抽样的基本原则及其统计学意义。',
      correctAnswers: [],
      answerSummary: '保证每个个体有同等概率被抽中，降低选择偏倚。',
      explanation: '随机化是统计推断的基础。',
    },
    {
      id: 'warnOnly',
      type: 'term',
      stem: 'Ⅰ型错误',
      correctAnswers: [],
      answerSummary: '拒绝了实际上成立的无效假设 H0，概率记为 α。',
      explanation: '暂未提供详细解析，可点击右下角 AI 助教生成详解。',
    },
    {
      id: 'err',
      type: 'single',
      stem: '标准误与标准差的关系说法正确的是',
      options: [{ key: 'A', text: '仅1个选项' }],
      correctAnswers: [],
      explanation: '',
    },
  ]);

  assert.equal(summary.totalCount, 3);
  assert.equal(summary.passedCount, 2);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.warningOnlyCount, 1);
  assert.equal(summary.perfectCount, 1);
  assert.deepEqual(summary.errorIds, ['err']);
  assert.deepEqual(summary.warningIds, ['warnOnly']);
});

test('validateQuestionQuality validates B1 matching shared options and subQuestions properly', () => {
  const validMatching = validateQuestionQuality({
    id: 'm-ok',
    type: 'matching',
    stem: '共用备选答案：选择对应药物',
    options: [
      { key: 'A', text: '阿托品' },
      { key: 'B', text: '新斯的明' },
      { key: 'C', text: '肾上腺素' },
      { key: 'D', text: '普萘洛尔' },
      { key: 'E', text: '酚妥拉明' },
    ],
    subQuestions: [
      { id: 'sub-1', stem: '重症肌无力首选', answer: 'B' },
      { id: 'sub-2', stem: '有机磷中毒解救药', answer: 'A' },
    ],
    correctAnswers: ['B', 'A'],
    answerSummary: '1.B 2.A',
    explanation: '新斯的明用于重症肌无力，阿托品对抗M样症状。',
  });
  assert.equal(validMatching.hasError, false);
  assert.equal(validMatching.isHealthy, true);

  const brokenMatching = validateQuestionQuality({
    id: 'm-bad',
    type: 'matching',
    stem: '共用备选答案：选择对应药物',
    options: [
      { key: 'A', text: '阿托品' },
      { key: 'B', text: '新斯的明' },
    ],
    subQuestions: [{ id: 'sub-1', stem: '仅一道小题', answer: 'E' }],
    correctAnswers: ['E'],
    answerSummary: '1.E',
    explanation: '解析',
  });
  assert.equal(brokenMatching.hasError, true);
  assert.ok(
    brokenMatching.issues.some((i) => i.code === 'matching_invalid_subquestions')
  );
});

