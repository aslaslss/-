import type {
  MatchingSubQuestion,
  Question,
  QuestionOption,
  QuestionType,
} from '../types/quiz';

export type QuestionIssueSeverity = 'error' | 'warning';

export type QuestionIssueCode =
  | 'placeholder_option'
  | 'insufficient_options'
  | 'blank_option'
  | 'duplicate_option'
  | 'missing_answer'
  | 'answer_out_of_bounds'
  | 'multiple_single_answer'
  | 'matching_invalid_subquestions'
  | 'fill_blank_mismatch'
  | 'short_or_garbled_stem'
  | 'missing_explanation';

export interface QuestionQualityIssue {
  code: QuestionIssueCode;
  severity: QuestionIssueSeverity;
  label: string;
  message: string;
}

export interface QuestionQualityReport {
  id: string;
  hasError: boolean;
  hasWarning: boolean;
  isHealthy: boolean;
  issues: QuestionQualityIssue[];
}

export interface BankQualityAuditSummary {
  totalCount: number;
  passedCount: number;
  errorCount: number;
  warningOnlyCount: number;
  perfectCount: number;
  errorIds: string[];
  warningIds: string[];
  reportsById: Record<string, QuestionQualityReport>;
}

export type QuestionLike = {
  id: string;
  type: QuestionType;
  stem: string;
  options?: QuestionOption[];
  subQuestions?: MatchingSubQuestion[];
  correctAnswers?: string[];
  answers?: string[][];
  answerSummary?: string;
  explanation?: string;
};

const PLACEHOLDER_TEXT_PATTERNS: RegExp[] = [
  /^选项\s*[A-Za-z0-9]?$/i,
  /^option\s*[A-Za-z0-9]?$/i,
  /^(?:待补充|待完善|待定|暂缺|暂无|暂无选项|暂无答案|待补充参考答案|空缺|略|同上|见解析|todo|tbd|placeholder|xxx|n\/a|\?+|？+|…+|\.{3,})$/i,
  /^(?:选项\s*[A-Za-z]\s*[（(]?\s*(?:待补充|略|空)|待补充选项|请补充)/i,
];

const DEFAULT_FALLBACK_EXPLANATIONS = new Set([
  '暂未提供详细解析，可点击右下角 AI 助教生成详解。',
  '暂无解析',
  '待补充',
  '略',
  '无',
]);

export function isPlaceholderText(text: string): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return false;
  return PLACEHOLDER_TEXT_PATTERNS.some((re) => re.test(trimmed));
}

function hasUnbalancedOrGarbledStem(stem: string): boolean {
  if (/[\uFFFD]/.test(stem) || /□□/.test(stem)) return true;
  const openFull = (stem.match(/（/g) ?? []).length;
  const closeFull = (stem.match(/）/g) ?? []).length;
  const openHalf = (stem.match(/\(/g) ?? []).length;
  const closeHalf = (stem.match(/\)/g) ?? []).length;
  if (openFull > closeFull && /[（(]\s*$/.test(stem)) return true;
  if (openHalf > closeHalf && /\(\s*$/.test(stem)) return true;
  return false;
}

export function validateQuestionQuality(q: QuestionLike): QuestionQualityReport {
  const issues: QuestionQualityIssue[] = [];
  const stem = (q.stem ?? '').trim();
  const options = Array.isArray(q.options) ? q.options : [];
  const correctAnswers = Array.isArray(q.correctAnswers)
    ? q.correctAnswers.map((k) => String(k ?? '').trim().toUpperCase()).filter(Boolean)
    : [];
  const explanation = (q.explanation ?? '').trim();
  const answerSummary = (q.answerSummary ?? '').trim();

  // 1. Stem integrity checks
  const compactStemLen = stem.replace(/\s+/g, '').length;
  if (/[\uFFFD]/.test(stem) || /□□/.test(stem)) {
    issues.push({
      code: 'short_or_garbled_stem',
      severity: 'error',
      label: '题干乱码',
      message: '题干包含无法识别的乱码或损坏字符，建议检查或修复',
    });
  } else if (
    (q.type === 'term' && compactStemLen < 2) ||
    (q.type !== 'term' && compactStemLen < 6)
  ) {
    issues.push({
      code: 'short_or_garbled_stem',
      severity: 'error',
      label: '题干过短/截断',
      message: `题干仅 ${compactStemLen} 字，疑似不完整或被截断`,
    });
  } else if (hasUnbalancedOrGarbledStem(stem)) {
    issues.push({
      code: 'short_or_garbled_stem',
      severity: 'error',
      label: '题干疑似截断',
      message: '题干末尾括号未闭合，疑似在导出或切分时被截断',
    });
  }

  // 2. Objective question options & answer checks
  if (q.type === 'single' || q.type === 'multiple') {
    const hasBlank = options.some((opt) => !(opt.text ?? '').trim());
    if (hasBlank) {
      issues.push({
        code: 'blank_option',
        severity: 'error',
        label: '存在空白选项',
        message: '存在内容为空的选项，请补全或删除该空选项',
      });
    }

    const hasPlaceholderOpt = options.some((opt) =>
      isPlaceholderText(opt.text ?? '')
    );
    if (hasPlaceholderOpt) {
      issues.push({
        code: 'placeholder_option',
        severity: 'error',
        label: '占位符选项',
        message: '选项包含「选项 A / 待补充 / 略」等占位文本，需替换为真实选项',
      });
    }

    const nonEmptyOptions = options.filter((opt) => (opt.text ?? '').trim().length > 0);
    if (nonEmptyOptions.length < 2) {
      issues.push({
        code: 'insufficient_options',
        severity: 'error',
        label: '选项不足2项',
        message: `选择题有效选项仅 ${nonEmptyOptions.length} 项，至少需要 2 个有效选项`,
      });
    }

    const seenTexts = new Set<string>();
    let hasDuplicateOption = false;
    for (const opt of nonEmptyOptions) {
      const normalized = opt.text.replace(/\s+/g, ' ').trim().toLowerCase();
      if (seenTexts.has(normalized)) {
        hasDuplicateOption = true;
        break;
      }
      seenTexts.add(normalized);
    }
    if (hasDuplicateOption) {
      issues.push({
        code: 'duplicate_option',
        severity: 'error',
        label: '选项重复',
        message: '存在内容完全相同的重复选项',
      });
    }

    const validKeys = new Set(
      options.map((o) => String(o.key ?? '').trim().toUpperCase()).filter(Boolean)
    );

    if (correctAnswers.length === 0) {
      issues.push({
        code: 'missing_answer',
        severity: 'error',
        label: '缺少标准答案',
        message: '未标注正确选项字母，请补充标准答案',
      });
    } else {
      const outOfBounds = correctAnswers.filter((ans) => !validKeys.has(ans));
      if (outOfBounds.length > 0) {
        issues.push({
          code: 'answer_out_of_bounds',
          severity: 'error',
          label: '答案越界',
          message: `标准答案「${outOfBounds.join('、')}」超出当前选项范围（现有 ${
            Array.from(validKeys).join('/') || '无选项'
          }）`,
        });
      } else if (q.type === 'single' && correctAnswers.length > 1) {
        issues.push({
          code: 'answer_out_of_bounds',
          severity: 'error',
          label: '单选多答案',
          message: '单选题标注了多个答案，请改为多选题或保留唯一正确项',
        });
      } else if (q.type === 'multiple' && correctAnswers.length === 1) {
        issues.push({
          code: 'multiple_single_answer',
          severity: 'warning',
          label: '多选仅1项答案',
          message: '多选题目前仅标注了 1 个正确选项，建议核对是否漏选',
        });
      }
    }
  } else if (q.type === 'matching') {
    const hasBlank = options.some((opt) => !(opt.text ?? '').trim());
    if (hasBlank) {
      issues.push({
        code: 'blank_option',
        severity: 'error',
        label: '存在空白共用选项',
        message: '配伍题共用备选答案存在空白项，请补全或删除',
      });
    }
    const hasPlaceholderOpt = options.some((opt) =>
      isPlaceholderText(opt.text ?? '')
    );
    if (hasPlaceholderOpt) {
      issues.push({
        code: 'placeholder_option',
        severity: 'error',
        label: '占位符选项',
        message: '配伍题共用备选答案包含占位文本，需替换为真实选项',
      });
    }
    const nonEmptyOptions = options.filter(
      (opt) => (opt.text ?? '').trim().length > 0
    );
    if (nonEmptyOptions.length < 2) {
      issues.push({
        code: 'insufficient_options',
        severity: 'error',
        label: '共用选项不足2项',
        message: `配伍题共用备选答案仅 ${nonEmptyOptions.length} 项，至少需要 2 个有效选项`,
      });
    }
    const seenTexts = new Set<string>();
    let hasDuplicateOption = false;
    for (const opt of nonEmptyOptions) {
      const normalized = opt.text.replace(/\s+/g, ' ').trim().toLowerCase();
      if (seenTexts.has(normalized)) {
        hasDuplicateOption = true;
        break;
      }
      seenTexts.add(normalized);
    }
    if (hasDuplicateOption) {
      issues.push({
        code: 'duplicate_option',
        severity: 'error',
        label: '共用选项重复',
        message: '配伍题共用备选答案中存在重复选项',
      });
    }

    const validKeys = new Set(
      options
        .map((o) => String(o.key ?? '').trim().toUpperCase())
        .filter(Boolean)
    );
    const subs = Array.isArray(q.subQuestions) ? q.subQuestions : [];
    if (subs.length < 2) {
      issues.push({
        code: 'matching_invalid_subquestions',
        severity: 'error',
        label: '配伍小题不足2题',
        message: `B1 配伍题目前仅 ${subs.length} 道小题，至少需要 2 道连续小题`,
      });
    } else {
      const hasBlankSubStem = subs.some((sq) => !(sq.stem ?? '').trim());
      if (hasBlankSubStem) {
        issues.push({
          code: 'matching_invalid_subquestions',
          severity: 'error',
          label: '配伍小题题干空白',
          message: '存在空白的配伍小题题干，请补充完整',
        });
      }
      const missingSubAnswers = subs
        .map((sq, idx) => (!(sq.answer ?? '').trim() ? idx + 1 : 0))
        .filter(Boolean);
      if (missingSubAnswers.length > 0) {
        issues.push({
          code: 'missing_answer',
          severity: 'error',
          label: '配伍小题缺答案',
          message: `第 ${missingSubAnswers.join('、')} 小题缺少标准答案字母`,
        });
      }
      const outOfBoundsSubs = subs
        .map((sq, idx) => {
          const ans = (sq.answer ?? '').trim().toUpperCase();
          return ans && !validKeys.has(ans) ? `${idx + 1}(${ans})` : '';
        })
        .filter(Boolean);
      if (outOfBoundsSubs.length > 0) {
        issues.push({
          code: 'answer_out_of_bounds',
          severity: 'error',
          label: '配伍答案越界',
          message: `小题答案「${outOfBoundsSubs.join('、')}」超出共用选项范围（现有 ${
            Array.from(validKeys).join('/') || '无选项'
          }）`,
        });
      }
    }
  } else if (q.type === 'fill_blank') {
    const blanksCount = (stem.match(/_{3,}/g) ?? []).length;
    const answersArr = Array.isArray(q.answers) ? q.answers : [];
    const flattenedValid = answersArr.filter((syns) =>
      Array.isArray(syns) &&
      syns.some((s) => s.trim() && !isPlaceholderText(s))
    );
    const hasPlaceholderInBlank = answersArr.some(
      (syns) => Array.isArray(syns) && syns.some((s) => isPlaceholderText(s))
    );

    if (
      flattenedValid.length === 0 ||
      hasPlaceholderInBlank ||
      (!answerSummary && flattenedValid.length === 0) ||
      isPlaceholderText(answerSummary)
    ) {
      issues.push({
        code: 'missing_answer',
        severity: 'error',
        label: '缺少填空答案',
        message: '填空题标准答案缺失或包含「待补充」占位文本',
      });
    } else if (blanksCount > 0 && flattenedValid.length !== blanksCount) {
      issues.push({
        code: 'fill_blank_mismatch',
        severity: 'warning',
        label: '空位数量不一致',
        message: `题干检测到 ${blanksCount} 处空位，但答案配置了 ${flattenedValid.length} 组`,
      });
    }
  } else {
    // term / short / case
    if (!answerSummary || isPlaceholderText(answerSummary)) {
      issues.push({
        code: 'missing_answer',
        severity: 'error',
        label: '缺少参考答案',
        message: '主观题/计算题缺少有效标准答案摘要',
      });
    }
  }

  // 3. Explanation mild check (non-blocking warning)
  if (
    !explanation ||
    DEFAULT_FALLBACK_EXPLANATIONS.has(explanation) ||
    isPlaceholderText(explanation)
  ) {
    issues.push({
      code: 'missing_explanation',
      severity: 'warning',
      label: '缺少解析',
      message: '缺少详细答案解析（轻度提示，不阻断入库）',
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = issues.some((i) => i.severity === 'warning');
  return {
    id: q.id,
    hasError,
    hasWarning,
    isHealthy: !hasError,
    issues,
  };
}

export function auditQuestionList<T extends QuestionLike>(
  items: T[]
): BankQualityAuditSummary {
  const reportsById: Record<string, QuestionQualityReport> = {};
  const errorIds: string[] = [];
  const warningIds: string[] = [];
  let warningOnlyCount = 0;
  let perfectCount = 0;

  for (const item of items) {
    const report = validateQuestionQuality(item);
    reportsById[item.id] = report;
    if (report.hasError) {
      errorIds.push(item.id);
    } else if (report.hasWarning) {
      warningIds.push(item.id);
      warningOnlyCount += 1;
    } else {
      perfectCount += 1;
    }
  }

  const errorCount = errorIds.length;
  return {
    totalCount: items.length,
    passedCount: items.length - errorCount,
    errorCount,
    warningOnlyCount,
    perfectCount,
    errorIds,
    warningIds,
    reportsById,
  };
}

export function formatQuestionIssuesCompact(report?: QuestionQualityReport): string {
  if (!report || report.issues.length === 0) return '';
  return report.issues.map((i) => i.label).join(' · ');
}

export function toQuestionLike(q: Question): QuestionLike {
  return q;
}
