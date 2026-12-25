import * as XLSX from 'xlsx';
import type {
  MatchingSubQuestion,
  ParsedDraftQuestion,
  QuestionOption,
  QuestionType,
} from '../types/quiz';
import {
  formatFillBlankSummary,
  formatMatchingAnswerSummary,
  normalizeFillBlankAnswersRaw,
  stripRedundantOptionPrefix,
  TYPE_ALIASES,
} from './importUtils';

export const EXCEL_TEMPLATE_HEADERS = [
  '题型',
  '章节',
  '题干',
  '选项A',
  '选项B',
  '选项C',
  '选项D',
  '选项E',
  '正确答案',
  '解析',
  '核心考点',
  '原PPT出处',
] as const;

export type ExcelColumnKey =
  | 'type'
  | 'chapter'
  | 'stem'
  | 'optA'
  | 'optB'
  | 'optC'
  | 'optD'
  | 'optE'
  | 'answer'
  | 'explanation'
  | 'keyPoint'
  | 'sourceSlide';

export interface ExcelDraftRow {
  id: string;
  rowNumber: number;
  rawTypeText: string;
  rawAnswerText: string;
  draft: ParsedDraftQuestion;
  errors: string[];
  hasError: boolean;
}

export interface ExcelBatchParseResult {
  items: ExcelDraftRow[];
  validCount: number;
  errorCount: number;
  skippedBlankOrHeaderCount: number;
  typeCounts: Record<QuestionType, number>;
  detectedEncoding?: 'utf-8' | 'gbk';
}

const EXCEL_TEMPLATE_SAMPLE_ROWS: string[][] = [
  [
    '单选题',
    '第1章 绪论与资料类型',
    '下列指标中，属于计量资料（定量资料）的是（  ）',
    '血型（A/B/O/AB）',
    '身高（cm）',
    '临床疗效（治愈/好转/无效）',
    '疾病结局（存活/死亡）',
    '职业类别',
    'B',
    '身高是通过测量仪器得到的连续性数值变量，带有明确度量单位，属于计量资料；血型与职业属于无序分类资料，疗效属于有序等级资料。',
    '资料类型判断（计量/计数/等级）',
    '第1章 第12页',
  ],
  [
    '多选题',
    '第3章 正态分布与参考值范围',
    '关于标准正态分布 N(0, 1)，下列描述正确的有（  ）',
    '均数 μ = 0',
    '标准差 σ = 1',
    '曲线关于纵轴 u = 0 左右对称',
    '曲线下面积 95% 对应的 u 界值为 ±2.58',
    '总面积恒等于 100%',
    'ABCE',
    '标准正态分布的均数为 0、标准差为 1，呈左右对称，总面积为 1；95% 面积对应界值为 ±1.96，99% 面积对应界值为 ±2.58。',
    '标准正态分布特征与常见界值',
    '第3章 第35页',
  ],
  [
    '配伍题',
    '第2章 抗菌药物临床应用',
    '【共用备选答案】请为下列感染选择最适宜的首选药物：\n(1) 支原体肺炎首选药物\n(2) 军团菌肺炎首选药物\n(3) 耐青霉素金葡菌感染首选药物',
    '青霉素 G',
    '阿奇霉素（大环内酯类）',
    '头孢曲松',
    '苯唑西林 / 万古霉素',
    '阿米卡星',
    'B,B,D',
    '支原体与军团菌均属于非典型病原体，首选大环内酯类（如阿奇霉素，可重复选 B）；产青霉素酶金葡菌应选耐酶青霉素（如苯唑西林）或 MRSA 选用万古霉素（D）。',
    '非典型病原体与耐药金葡菌首选抗菌药',
    '',
  ],
  [
    '填空题',
    '第4章 药物代谢动力学',
    '药物的体内过程主要包括吸收、____、生物转化（代谢）和____四个基本环节。',
    '',
    '',
    '',
    '',
    '',
    '分布；排泄/消除',
    '药物进入血液循环后首先发生分布，随后经肝脏代谢与肾脏等途径排泄（代谢与排泄合称消除）。',
    'ADME 体内过程四环节',
    '',
  ],
  [
    '名词解释',
    '第6章 假设检验基础',
    '可信区间（Confidence Interval, CI）',
    '',
    '',
    '',
    '',
    '',
    '按预先给定的概率（1-α，如 95%）估计未知总体参数可能所在的一个数值范围，该范围称为总体参数的可信区间。',
    '可信区间既反映样本估计值的精度（区间宽度），又提供统计推断信息（是否包含无效值）。',
    '可信区间的统计含义',
    '',
  ],
  [
    '简答题',
    '第6章 假设检验基础',
    '简述Ⅰ型错误与Ⅱ型错误的定义，以及样本量不变时二者的变化关系。',
    '',
    '',
    '',
    '',
    '',
    '1. Ⅰ型错误（α错误）：拒绝了实际上成立的无效假设（H0），即“假阳性”，其概率最大值即为检验水准 α。\n2. Ⅱ型错误（β错误）：没有拒绝实际上不成立的 H0，即“假阴性”，其概率记为 β（1-β 为检验效能）。\n3. 关系：当样本量 n 固定时，α 与 β 呈此消彼长关系，减小 α 会使 β 增大；唯一同时降低 α 和 β 的有效途径是增大样本量。',
    '答题要点应包含定义、概率符号（α/β）及样本量固定下的此消彼长规律。',
    '假设检验的两类错误及关系',
    '',
  ],
  [
    '综合计算',
    '第7章 t 检验与方差分析',
    '某研究者测定 16 名高血压患者服用降压药前后的舒张压差值，求得均数差 d̄ = 8.4 mmHg，差值标准差 Sd = 6.0 mmHg。试计算配对 t 检验的 t 统计量并作出推断（双侧 t₀.₀₅,₁₅ = 2.131）。',
    '',
    '',
    '',
    '',
    '',
    '1. 建立假设：H0：μd = 0；H1：μd ≠ 0（α = 0.05）。\n2. 计算标准误：Sd̄ = Sd / √n = 6.0 / √16 = 1.5 mmHg。\n3. 计算 t 值：t = d̄ / Sd̄ = 8.4 / 1.5 = 5.60，自由度 ν = 16 - 1 = 15。\n4. 结论：|t| = 5.60 > t₀.₀₅,₁₅ = 2.131，P < 0.05，按 α = 0.05 水准拒绝 H0，认为该降压药前后舒张压差值具有统计学意义。',
    '配对设计 t 检验关键在于先计算差值标准误 Sd/√n，再求 t = d̄ / Sd̄，自由度为配对数减 1。',
    '配对 t 检验计算与统计推断',
    '',
  ],
];

const INSTRUCTION_SHEET_ROWS: string[][] = [
  ['栏目', '说明与填写规范', '是否必填'],
  ['题型', '支持以下 7 种标准题型（也兼容常见简写）：单选题（单选/选择）、多选题（多选）、配伍题（B1型题/配伍）、填空题（填空）、名词解释（名解）、简答题（简答）、综合计算（计算/综合）。', '必填'],
  ['章节', '填写所属章节或模块名称（如：第1章 绪论）。留空时默认归入「综合练习」。', '选填'],
  ['题干', '题目正文内容。填空题建议用 4 个下划线 ____ 标出空位；配伍题第一行可写共用题干，下方用换行或 || 分隔各小题（如：(1) 小题1\\n(2) 小题2）。', '必填'],
  ['选项A ~ 选项E', '单选题、多选题与配伍题（共用备选答案）填写；系统会自动清理多余的「A.」「B、」等前缀；非选择题请留空。至少填 2 个有效选项。', '选择/配伍必填'],
  ['正确答案', '• 单选题：填单个大写字母（如 B）\n• 多选题：填字母组合（如 ABCE 或 A,B,C,E，系统自动去重排序）\n• 配伍题：按小题顺序填字母（可重复选用，如 B,B,D 或 BBD）\n• 填空题：多空用 ；（分号）或换行分隔，同义答案用 / 分隔（如：分布；排泄/消除）\n• 主观题（名词解释/简答/综合计算）：直接填写完整参考答案文本。', '必填'],
  ['解析', '详细解题思路或答题要点，留空时将提示可在刷题时用 AI 生成详解。', '选填'],
  ['核心考点', '一句话归纳本题核心考点，留空默认使用章节名称。', '选填'],
  ['原PPT出处', '如有需要可填写课件页码（如：第3章 第35页）；若留空，题库卡片中不会显示多余出处标签。', '选填'],
  ['快捷粘贴提示', '除了上传 .xlsx / .xls / .csv 文件外，您还可以直接在 Excel 或 WPS 中选中多行（可带或不带表头）Ctrl+C 复制，在本弹窗「复制粘贴导题」标签中 Ctrl+V 秒导！', '提示'],
];

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;

const HEADER_ALIAS_MAP: Record<string, ExcelColumnKey> = {
  题型: 'type',
  题目类型: 'type',
  类型: 'type',
  type: 'type',
  章节: 'chapter',
  所属章节: 'chapter',
  章: 'chapter',
  chapter: 'chapter',
  题干: 'stem',
  题目: 'stem',
  问题: 'stem',
  试题内容: 'stem',
  stem: 'stem',
  选项a: 'optA',
  a: 'optA',
  选项b: 'optB',
  b: 'optB',
  选项c: 'optC',
  c: 'optC',
  选项d: 'optD',
  d: 'optD',
  选项e: 'optE',
  e: 'optE',
  正确答案: 'answer',
  答案: 'answer',
  参考答案: 'answer',
  标准答案: 'answer',
  answer: 'answer',
  解析: 'explanation',
  题目解析: 'explanation',
  答案解析: 'explanation',
  详解: 'explanation',
  explanation: 'explanation',
  核心考点: 'keyPoint',
  考点: 'keyPoint',
  知识点: 'keyPoint',
  keypoint: 'keyPoint',
  原ppt出处: 'sourceSlide',
  ppt出处: 'sourceSlide',
  出处: 'sourceSlide',
  来源: 'sourceSlide',
  sourceslide: 'sourceSlide',
};

const EXTENDED_TYPE_ALIASES: Record<string, QuestionType> = {
  ...TYPE_ALIASES,
  选择: 'single',
  选择题: 'single',
  单选: 'single',
  单选题: 'single',
  多选: 'multiple',
  多选题: 'multiple',
  配伍: 'matching',
  配伍题: 'matching',
  配伍选择题: 'matching',
  b1: 'matching',
  b1型: 'matching',
  b1型题: 'matching',
  填空: 'fill_blank',
  填空题: 'fill_blank',
  名解: 'term',
  名词解释: 'term',
  简答: 'short',
  简答题: 'short',
  计算: 'case',
  综合: 'case',
  综合计算: 'case',
};

function makeExcelRowId(rowNumber: number): string {
  return `xl-${rowNumber}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/**
 * Generates and downloads a 2-sheet standard Excel import template (.xlsx) locally in browser.
 */
export function downloadExcelTemplate(): void {
  const wb = XLSX.utils.book_new();

  const sheetData: string[][] = [
    [...EXCEL_TEMPLATE_HEADERS],
    ...EXCEL_TEMPLATE_SAMPLE_ROWS,
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 12 }, // 题型
    { wch: 20 }, // 章节
    { wch: 46 }, // 题干
    { wch: 22 }, // 选项A
    { wch: 22 }, // 选项B
    { wch: 22 }, // 选项C
    { wch: 22 }, // 选项D
    { wch: 18 }, // 选项E
    { wch: 22 }, // 正确答案
    { wch: 42 }, // 解析
    { wch: 24 }, // 核心考点
    { wch: 18 }, // 原PPT出处
  ];

  // Freeze header row (Row 1) & configure question-type dropdown metadata
  const wsMeta = ws as Record<string, unknown>;
  wsMeta['!freeze'] = {
    xSplit: '0',
    ySplit: '1',
    topLeftCell: 'A2',
    activePane: 'bottomLeft',
    state: 'frozen',
  };
  wsMeta['!views'] = [{ state: 'frozen', ySplit: 1 }];
  wsMeta['!dataValidation'] = [
    {
      sqref: 'A2:A2000',
      type: 'list',
      allowBlank: false,
      formula1: '"单选题,多选题,配伍题,填空题,名词解释,简答题,综合计算"',
    },
  ];

  XLSX.utils.book_append_sheet(wb, ws, '题目导入模板');

  const guideWs = XLSX.utils.aoa_to_sheet(INSTRUCTION_SHEET_ROWS);
  guideWs['!cols'] = [{ wch: 16 }, { wch: 76 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, guideWs, '填写说明');

  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '题库批量导入标准模板.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Decodes a CSV byte buffer as UTF-8 first; if any replacement character (U+FFFD)
 * is encountered, automatically re-decodes using GBK (fixes WPS/Excel GBK CSV exports).
 */
export function decodeCsvBufferWithFallback(
  buffer: ArrayBuffer | Uint8Array
): { text: string; encoding: 'utf-8' | 'gbk' } {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (utf8Text.includes('\uFFFD')) {
    try {
      const gbkText = new TextDecoder('gbk', { fatal: false }).decode(bytes);
      return {
        text: gbkText.replace(/^\uFEFF/, ''),
        encoding: 'gbk',
      };
    } catch {
      // Fallback safely if GBK decoder is unavailable
    }
  }
  return {
    text: utf8Text.replace(/^\uFEFF/, ''),
    encoding: 'utf-8',
  };
}

/**
 * Reads an uploaded .xlsx / .xls / .csv file completely locally into a raw 2D string matrix,
 * preserving exact spreadsheet row indices (for accurate row-number error reporting).
 */
export async function parseTabularRowsFromFile(file: File): Promise<{
  rows: string[][];
  sheetName: string;
  detectedEncoding?: 'utf-8' | 'gbk';
}> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (lower.endsWith('.csv')) {
    const { text, encoding } = decodeCsvBufferWithFallback(buffer);
    const wb = XLSX.read(text, { type: 'string', raw: false });
    const sheetName = wb.SheetNames[0] || 'CSV';
    const ws = wb.Sheets[sheetName];
    if (!ws) {
      throw new Error('未能读取到 CSV 表格内容，请检查文件是否为空。');
    }
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    return {
      rows: rawRows.map((row) =>
        Array.isArray(row) ? row.map((c) => String(c ?? '').trim()) : []
      ),
      sheetName,
      detectedEncoding: encoding,
    };
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const wb = XLSX.read(buffer, { type: 'array' });
    const preferredSheet =
      wb.SheetNames.find((n) => n === '题目导入模板') ??
      wb.SheetNames.find((n) => n !== '填写说明') ??
      wb.SheetNames[0];
    if (!preferredSheet || !wb.Sheets[preferredSheet]) {
      throw new Error('该 Excel 文件中未找到可读取的工作表。');
    }
    const ws = wb.Sheets[preferredSheet];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    return {
      rows: rawRows.map((row) =>
        Array.isArray(row) ? row.map((c) => String(c ?? '').trim()) : []
      ),
      sheetName: preferredSheet,
    };
  }

  throw new Error('仅支持上传 .xlsx、.xls 或 .csv 表格文件。');
}

/**
 * Parses Excel / WPS clipboard TSV text (tab-delimited columns, newline-delimited rows,
 * including Excel double-quoted multi-line cells).
 */
export function parsePastedSpreadsheetText(rawText: string): string[][] {
  const normalized = (rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"' && currentCell.length === 0) {
      inQuotes = true;
      continue;
    }

    if (ch === '\t') {
      currentRow.push(currentCell.trim());
      currentCell = '';
      continue;
    }

    if (ch === '\n') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += ch;
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeHeaderCell(cell: string): string {
  return (cell ?? '')
    .replace(/[\s*()（）【】:：]/g, '')
    .trim()
    .toLowerCase();
}

function detectHeaderColumnMap(
  row: string[]
): Record<ExcelColumnKey, number> | null {
  const mapped: Partial<Record<ExcelColumnKey, number>> = {};
  let matchCount = 0;

  row.forEach((cell, colIdx) => {
    const norm = normalizeHeaderCell(cell);
    const key = HEADER_ALIAS_MAP[norm];
    if (key && mapped[key] === undefined) {
      mapped[key] = colIdx;
      matchCount += 1;
    }
  });

  // Require at least 2 recognized headers (e.g. 题干 + 题型/正确答案)
  if (matchCount >= 2 && (mapped.stem !== undefined || mapped.type !== undefined)) {
    return {
      type: mapped.type ?? 0,
      chapter: mapped.chapter ?? 1,
      stem: mapped.stem ?? 2,
      optA: mapped.optA ?? 3,
      optB: mapped.optB ?? 4,
      optC: mapped.optC ?? 5,
      optD: mapped.optD ?? 6,
      optE: mapped.optE ?? 7,
      answer: mapped.answer ?? 8,
      explanation: mapped.explanation ?? 9,
      keyPoint: mapped.keyPoint ?? 10,
      sourceSlide: mapped.sourceSlide ?? 11,
    };
  }
  return null;
}

function resolveExcelType(rawTypeText: string): {
  type: QuestionType;
  recognized: boolean;
} {
  const key = rawTypeText.replace(/[\s（）()]/g, '').trim().toLowerCase();
  if (!key) {
    return { type: 'single', recognized: false };
  }
  const mapped = EXTENDED_TYPE_ALIASES[key];
  if (mapped) {
    return { type: mapped, recognized: true };
  }
  return { type: 'single', recognized: false };
}

function cleanOptionCellText(key: string, rawCell: string): string {
  const stripped = stripRedundantOptionPrefix(key, rawCell);
  if (stripped !== rawCell.trim()) return stripped;
  // Also strip mismatched prefix if someone copied option with slightly different letter/dot format
  return rawCell
    .trim()
    .replace(/^[（(]?[A-Ea-e][)）.、．:：]\s*/, '')
    .trim();
}

function normalizeChoiceAnswerTokens(
  rawAnswer: string,
  type: 'single' | 'multiple'
): string[] {
  const upper = (rawAnswer ?? '').toUpperCase();
  const letters = upper.match(/[A-Z]/g);
  if (!letters || letters.length === 0) return [];
  if (type === 'single') {
    const first = letters[0];
    return first ? [first] : [];
  }
  return Array.from(new Set(letters)).sort();
}

function parseExcelMatchingStemAndSubs(
  rawStem: string,
  rawAnswer: string
): {
  headerStem: string;
  subQuestions: MatchingSubQuestion[];
  orderedAnswers: string[];
} {
  const orderedAnswers = (rawAnswer ?? '').toUpperCase().match(/[A-Z]/g) ?? [];
  const rawParts = (rawStem ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n|\|\|/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (rawParts.length === 0) {
    return { headerStem: '', subQuestions: [], orderedAnswers };
  }

  let headerStem = '请为下列各小题选择最匹配的共用备选答案：';
  let subLines: string[] = [];

  if (rawParts.length >= 3) {
    const first = rawParts[0];
    const looksLikeNumberedSub = /^[（(]?\d+[)）.、．]/.test(first);
    if (!looksLikeNumberedSub) {
      headerStem = first;
      subLines = rawParts.slice(1);
    } else {
      subLines = rawParts;
    }
  } else if (rawParts.length === 2) {
    subLines = rawParts;
  } else {
    headerStem = rawParts[0];
    subLines = [];
  }

  const subQuestions: MatchingSubQuestion[] = subLines.map((line, idx) => ({
    id: `sub-${idx + 1}`,
    stem: line.replace(/^[（(]?\d{1,3}[)）.、．]\s*/, '').trim() || line,
    answer: orderedAnswers[idx] ?? '',
  }));

  return { headerStem, subQuestions, orderedAnswers };
}

function validateExcelRowCore(
  draft: ParsedDraftQuestion,
  rawTypeText: string,
  rawAnswerText: string,
  typeRecognized: boolean
): string[] {
  const errors: string[] = [];

  if (!typeRecognized) {
    errors.push(
      rawTypeText.trim()
        ? `无法识别题型「${rawTypeText.trim()}」`
        : '缺少题型（请填写单选题/多选题/配伍题/填空题/名词解释/简答题/综合计算）'
    );
  }

  if (!draft.stem.trim()) {
    errors.push('缺少题干内容');
  }

  const isObjective = draft.type === 'single' || draft.type === 'multiple';
  if (isObjective) {
    if (draft.options.length < 2) {
      errors.push(`选择题有效选项不足 2 项（当前仅 ${draft.options.length} 项）`);
    }
    if (draft.correctAnswers.length === 0) {
      errors.push(
        rawAnswerText.trim()
          ? `未从答案「${rawAnswerText.trim()}」中识别到有效选项字母`
          : '缺少正确答案'
      );
    } else {
      const validKeys = new Set(draft.options.map((o) => o.key.toUpperCase()));
      const invalidKeys = draft.correctAnswers.filter((k) => !validKeys.has(k));
      if (invalidKeys.length > 0 && draft.options.length >= 2) {
        errors.push(
          `答案「${invalidKeys.join('')}」超出已填选项（当前仅有 ${Array.from(
            validKeys
          ).join('/')}）`
        );
      }
    }
  } else if (draft.type === 'matching') {
    if (draft.options.length < 2) {
      errors.push(`配伍题共用备选答案不足 2 项（当前仅 ${draft.options.length} 项）`);
    }
    const subs = draft.subQuestions ?? [];
    if (subs.length < 2) {
      errors.push('配伍题需至少包含 2 道小题（题干中请用换行或 || 分隔各小题）');
    } else {
      const validKeys = new Set(draft.options.map((o) => o.key.toUpperCase()));
      subs.forEach((sq, idx) => {
        if (!sq.stem.trim()) {
          errors.push(`第 ${idx + 1} 道配伍小题缺少题干`);
        }
        if (!sq.answer) {
          errors.push(`第 ${idx + 1} 道配伍小题缺少答案字母（请按顺序填写如 B,B,D）`);
        } else if (draft.options.length >= 2 && !validKeys.has(sq.answer.toUpperCase())) {
          errors.push(`第 ${idx + 1} 道配伍小题答案「${sq.answer}」超出共用选项范围`);
        }
      });
    }
  } else if (draft.type === 'fill_blank') {
    const validBlanks = (draft.answers ?? []).filter(
      (syns) => Array.isArray(syns) && syns.some((s) => s.trim().length > 0)
    );
    if (!draft.answerSummary.trim() || validBlanks.length === 0) {
      errors.push('缺少填空题正确答案');
    }
  } else {
    if (!draft.answerSummary.trim()) {
      errors.push('缺少参考答案');
    }
  }

  return errors;
}

/**
 * Validates and cleans a 2D spreadsheet matrix (uploaded or pasted) into structured draft rows.
 * Never aborts on bad rows; highlights offending rows with explicit row numbers and reasons.
 */
export function validateAndNormalizeImportedRows(
  rows: string[][],
  detectedEncoding?: 'utf-8' | 'gbk'
): ExcelBatchParseResult {
  const defaultMap: Record<ExcelColumnKey, number> = {
    type: 0,
    chapter: 1,
    stem: 2,
    optA: 3,
    optB: 4,
    optC: 5,
    optD: 6,
    optE: 7,
    answer: 8,
    explanation: 9,
    keyPoint: 10,
    sourceSlide: 11,
  };

  let colMap = defaultMap;
  let headerRowIdx = -1;
  let skippedBlankOrHeaderCount = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    if (row.every((c) => !(c ?? '').trim())) continue;
    const detected = detectHeaderColumnMap(row);
    if (detected) {
      colMap = detected;
      headerRowIdx = i;
    }
    break;
  }

  const items: ExcelDraftRow[] = [];
  const typeCounts: Record<QuestionType, number> = {
    single: 0,
    multiple: 0,
    matching: 0,
    fill_blank: 0,
    term: 0,
    short: 0,
    case: 0,
  };

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    const isBlankRow = row.every((c) => !(c ?? '').trim());
    if (isBlankRow || i === headerRowIdx) {
      skippedBlankOrHeaderCount += 1;
      continue;
    }

    const rowNumber = i + 1;
    const readCol = (key: ExcelColumnKey): string =>
      (row[colMap[key]] ?? '').trim();

    const rawTypeText = readCol('type');
    const chapterLabel = readCol('chapter') || '综合练习';
    let stem = readCol('stem');
    const rawAnswerText = readCol('answer');
    const explanation = readCol('explanation');
    const keyPoint = readCol('keyPoint') || chapterLabel;
    const sourceSlide = readCol('sourceSlide');

    const { type, recognized } = resolveExcelType(rawTypeText);
    const isObjective = type === 'single' || type === 'multiple';
    const isMatching = type === 'matching';

    let options: QuestionOption[] = [];
    if (isObjective || isMatching) {
      const optCols: readonly [ExcelColumnKey, string][] = [
        ['optA', 'A'],
        ['optB', 'B'],
        ['optC', 'C'],
        ['optD', 'D'],
        ['optE', 'E'],
      ];
      for (const [colKey, key] of optCols) {
        const rawOpt = readCol(colKey);
        if (!rawOpt) continue;
        const cleaned = cleanOptionCellText(key, rawOpt);
        if (cleaned) {
          options.push({ key, text: cleaned });
        }
      }
    } else {
      options = [];
    }

    let correctAnswers: string[] = [];
    let subQuestions: MatchingSubQuestion[] | undefined;
    let fillAnswers: string[][] | undefined;
    let answerSummary = '';

    if (isObjective) {
      correctAnswers = normalizeChoiceAnswerTokens(rawAnswerText, type);
      answerSummary = correctAnswers.join('');
    } else if (isMatching) {
      const parsedMatching = parseExcelMatchingStemAndSubs(stem, rawAnswerText);
      stem = parsedMatching.headerStem || stem;
      subQuestions = parsedMatching.subQuestions;
      correctAnswers = subQuestions.map((sq) => sq.answer);
      answerSummary =
        subQuestions.length > 0
          ? formatMatchingAnswerSummary(subQuestions)
          : parsedMatching.orderedAnswers.join(',');
    } else if (type === 'fill_blank') {
      answerSummary = rawAnswerText;
      fillAnswers = normalizeFillBlankAnswersRaw(undefined, stem, rawAnswerText);
      if (!answerSummary && fillAnswers.length > 0) {
        answerSummary = formatFillBlankSummary(fillAnswers);
      }
    } else {
      answerSummary = rawAnswerText;
    }

    const draft: ParsedDraftQuestion = {
      id: makeExcelRowId(rowNumber),
      type,
      chapterLabel: chapterLabel.slice(0, 48),
      stem,
      options,
      ...(subQuestions ? { subQuestions } : {}),
      correctAnswers,
      answers: fillAnswers,
      answerSummary,
      explanation,
      keyPoint,
      sourceSlide,
    };

    const errors = validateExcelRowCore(draft, rawTypeText, rawAnswerText, recognized);
    const hasError = errors.length > 0;

    if (!hasError) {
      typeCounts[draft.type] += 1;
    }

    items.push({
      id: draft.id,
      rowNumber,
      rawTypeText,
      rawAnswerText,
      draft,
      errors,
      hasError,
    });
  }

  const errorCount = items.filter((it) => it.hasError).length;
  const validCount = items.length - errorCount;

  return {
    items,
    validCount,
    errorCount,
    skippedBlankOrHeaderCount,
    typeCounts,
    detectedEncoding,
  };
}

/**
 * Re-runs field validation on an edited ExcelDraftRow inside the preview editor.
 */
export function revalidateExcelRow(row: ExcelDraftRow): ExcelDraftRow {
  const { draft } = row;
  const isObjective = draft.type === 'single' || draft.type === 'multiple';
  const isMatching = draft.type === 'matching';
  const cleanedOptions =
    isObjective || isMatching
      ? draft.options
          .map((opt) => ({
            key: opt.key,
            text: cleanOptionCellText(opt.key, opt.text),
          }))
          .filter((opt) => opt.text.length > 0)
      : [];

  let nextCorrectAnswers = isObjective ? draft.correctAnswers : [];
  let nextAnswerSummary = draft.answerSummary;
  let nextFillAnswers = draft.answers;
  let nextSubQuestions = isMatching ? draft.subQuestions : undefined;

  if (isObjective) {
    nextCorrectAnswers = Array.from(
      new Set(
        nextCorrectAnswers.map((k) => k.trim().toUpperCase()).filter(Boolean)
      )
    ).sort();
    if (draft.type === 'single' && nextCorrectAnswers.length > 1) {
      nextCorrectAnswers = [nextCorrectAnswers[0]];
    }
    nextAnswerSummary = nextCorrectAnswers.join('');
  } else if (isMatching) {
    nextSubQuestions = (draft.subQuestions ?? []).map((sq, idx) => ({
      id: sq.id || `sub-${idx + 1}`,
      stem: sq.stem.trim(),
      answer: (sq.answer ?? '').trim().toUpperCase().slice(0, 1),
      ...(sq.explanation?.trim() ? { explanation: sq.explanation.trim() } : {}),
    }));
    nextCorrectAnswers = nextSubQuestions.map((sq) => sq.answer);
    nextAnswerSummary = formatMatchingAnswerSummary(nextSubQuestions);
    nextFillAnswers = undefined;
  } else if (draft.type === 'fill_blank') {
    nextFillAnswers = normalizeFillBlankAnswersRaw(
      undefined,
      draft.stem,
      draft.answerSummary
    );
  } else {
    nextFillAnswers = undefined;
  }

  const nextDraft: ParsedDraftQuestion = {
    ...draft,
    options: cleanedOptions,
    subQuestions: nextSubQuestions,
    correctAnswers: nextCorrectAnswers,
    answers: nextFillAnswers,
    answerSummary: nextAnswerSummary,
  };

  const errors = validateExcelRowCore(
    nextDraft,
    draft.type,
    nextAnswerSummary,
    true
  );

  return {
    ...row,
    rawTypeText: draft.type,
    rawAnswerText: nextAnswerSummary,
    draft: nextDraft,
    errors,
    hasError: errors.length > 0,
  };
}

/**
 * Flattens irregular / non-standard .xlsx, .xls, or .csv files into readable plain text
 * for the AI Smart Import pipeline.
 */
export async function flattenSpreadsheetToPlainText(file: File): Promise<{
  text: string;
  sheetCount: number;
  rowCount: number;
}> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  const sections: string[] = [];
  let totalRows = 0;
  let sheetCount = 0;

  if (lower.endsWith('.csv')) {
    const { text } = decodeCsvBufferWithFallback(buffer);
    const wb = XLSX.read(text, { type: 'string', raw: false });
    const name = wb.SheetNames[0] || 'CSV';
    const ws = wb.Sheets[name];
    if (ws) {
      sheetCount = 1;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      const lines = rows
        .map((r) =>
          (Array.isArray(r) ? r : [])
            .map((c) => String(c ?? '').trim())
            .filter(Boolean)
            .join(' | ')
        )
        .filter(Boolean);
      totalRows += lines.length;
      if (lines.length > 0) {
        sections.push(`【工作表：${name}】\n${lines.join('\n')}`);
      }
    }
  } else {
    const wb = XLSX.read(buffer, { type: 'array' });
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      const lines = rows
        .map((r) =>
          (Array.isArray(r) ? r : [])
            .map((c) => String(c ?? '').trim())
            .filter(Boolean)
            .join(' | ')
        )
        .filter(Boolean);
      if (lines.length > 0) {
        sheetCount += 1;
        totalRows += lines.length;
        sections.push(`【工作表：${name}】\n${lines.join('\n')}`);
      }
    }
  }

  const combined = sections.join('\n\n').trim();
  if (!combined) {
    throw new Error('未能从该表格文件中读取到有效文字内容。');
  }

  return {
    text: combined,
    sheetCount,
    rowCount: totalRows,
  };
}
