import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  bindAnswerKeysToDrafts,
  buildBankFromDrafts,
  cleanImportedText,
  deduplicateDraftsByStem,
  extractTextFromHtmlString,
  extractTextFromJsonString,
  extractTextFromPptxBuffer,
  extractTextFromRtfString,
  extractTrailingAnswerKeySection,
  parseAiQuestionsResponse,
  parseAnswerKeyMap,
  splitTextIntoChunks,
  tryParseJsonArray,
} from './importUtils.ts';
import {
  decodeCsvBufferWithFallback,
  EXCEL_TEMPLATE_HEADERS,
  parsePastedSpreadsheetText,
  revalidateExcelRow,
  validateAndNormalizeImportedRows,
} from './excelImportUtils.ts';

test('tryParseJsonArray strips <think> blocks, parses fenced JSON and wrapper objects', () => {
  const withThink =
    '<think>正在思考第1题...</think>\n```json\n[{"type":"single","stem":"测试题干","options":[{"key":"A","text":"A. 对"},{"key":"B","text":"错"}],"correctAnswers":["A"]}]\n```';
  const parsed = tryParseJsonArray(withThink);
  assert.equal(parsed.length, 1);

  const wrapped = '{"questions":[{"type":"short","stem":"简述血压调节机制","answerSummary":"神经与体液调节"}]}';
  const parsedWrapped = tryParseJsonArray(wrapped);
  assert.equal(parsedWrapped.length, 1);
});

test('tryParseJsonArray salvages complete objects from truncated JSON output', () => {
  const truncated =
    '[{"type":"single","stem":"第1题完整题干","options":[{"key":"A","text":"甲"},{"key":"B","text":"乙"}],"correctAnswers":["A"]},' +
    '{"type":"multiple","stem":"第2题完整题干","options":[{"key":"A","text":"1"},{"key":"B","text":"2"}],"correctAnswers":["A","B"]},' +
    '{"type":"single","stem":"第3题被截断了","options":[{"key":"A","te';

  const drafts = parseAiQuestionsResponse(truncated, '第1章');
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].sourceNumber, 1);
  assert.equal(drafts[0].stem, '完整题干');
  assert.equal(drafts[0].chapterLabel, '第1章');
  assert.equal(drafts[1].type, 'multiple');
});

test('parseAiQuestionsResponse strips redundant option prefixes and does not inject placeholders', () => {
  const raw = JSON.stringify([
    {
      sourceNumber: 7,
      type: 'single',
      stem: '7. 下列属于计量资料的是',
      options: [
        { key: 'A', text: 'A. 身高（cm）' },
        { key: 'B', text: 'B、血型' },
      ],
      correctAnswers: [],
      answerSummary: '',
      explanation: '',
    },
  ]);

  const drafts = parseAiQuestionsResponse(raw);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].sourceNumber, 7);
  assert.equal(drafts[0].options[0].text, '身高（cm）');
  assert.equal(drafts[0].options[1].text, '血型');
  assert.deepEqual(drafts[0].correctAnswers, []);
  assert.equal(drafts[0].answerSummary, '');
});

test('cleanImportedText strips page footer noise and splitTextIntoChunks keeps stem+options together', () => {
  const longPadding = '临床医学统计学经典例题与题干补充说明内容用于测试长文档按题号边界分段。'.repeat(4);
  const items = Array.from({ length: 12 }, (_, idx) => {
    const n = idx + 1;
    return [
      `${n}. 第${n}题题干：${longPadding}`,
      `A. 第${n}题选项A，描述内容`,
      `B. 第${n}题选项B，描述内容`,
      `C. 第${n}题选项C，描述内容`,
      `D. 第${n}题选项D，描述内容`,
    ].join('\n');
  });

  const messy = ['第 1 页 / 共 12 页', ...items, 'Page 2 of 12'].join('\n\n');
  const cleaned = cleanImportedText(messy);
  assert.equal(cleaned.includes('第 1 页'), false);
  assert.equal(cleaned.includes('Page 2 of 12'), false);

  const chunks = splitTextIntoChunks(cleaned, 1800);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks[0].includes('1. 第1题题干'));
  assert.ok(chunks[0].includes('D. 第1题选项D'));
});

test('extractTrailingAnswerKeySection and bindAnswerKeysToDrafts backfill missing answers', () => {
  const doc = [
    '1. 关于方差分析的说法正确的是（ ）',
    'A. 只能比较两组均数',
    'B. 总变异可分解为组间和组内变异',
    '',
    '2. 多选题：正态分布由哪两个参数决定（ ）',
    'A. 均数',
    'B. 标准差',
    'C. 中位数',
    '',
    '参考答案',
    '1. B',
    '解析：方差分析将总变异分解为组间与组内两部分。',
    '2. AB',
  ].join('\n');

  const { mainText, answerMap, detectedCount } =
    extractTrailingAnswerKeySection(doc);
  assert.equal(mainText.includes('参考答案'), false);
  assert.equal(detectedCount, 2);
  assert.equal(answerMap[1]?.answer, 'B');
  assert.ok(answerMap[1]?.explanation?.includes('方差分析'));
  assert.equal(answerMap[2]?.answer, 'AB');

  const drafts = parseAiQuestionsResponse(
    JSON.stringify([
      {
        sourceNumber: 1,
        type: 'single',
        stem: '关于方差分析的说法正确的是',
        options: [
          { key: 'A', text: '只能比较两组均数' },
          { key: 'B', text: '总变异可分解为组间和组内变异' },
        ],
        correctAnswers: [],
        answerSummary: '',
        explanation: '',
      },
      {
        sourceNumber: 2,
        type: 'multiple',
        stem: '正态分布由哪两个参数决定',
        options: [
          { key: 'A', text: '均数' },
          { key: 'B', text: '标准差' },
          { key: 'C', text: '中位数' },
        ],
        correctAnswers: [],
        answerSummary: '',
        explanation: '',
      },
    ])
  );

  const { drafts: bound, matchedCount } = bindAnswerKeysToDrafts(
    drafts,
    answerMap
  );
  assert.equal(matchedCount, 2);
  assert.deepEqual(bound[0].correctAnswers, ['B']);
  assert.equal(bound[0].answerSummary, 'B. 总变异可分解为组间和组内变异');
  assert.ok(bound[0].explanation.includes('方差分析'));
  assert.deepEqual(bound[1].correctAnswers, ['A', 'B']);
});

test('parseAnswerKeyMap supports compact group keys like 1-5 ABCDA', () => {
  const map = parseAnswerKeyMap('1-5 ABCDA\n6. BD');
  assert.equal(map[1]?.answer, 'A');
  assert.equal(map[3]?.answer, 'C');
  assert.equal(map[5]?.answer, 'A');
  assert.equal(map[6]?.answer, 'BD');
});

test('deduplicateDraftsByStem removes exact duplicate stems within batch and against existing bank', () => {
  const drafts = parseAiQuestionsResponse(
    JSON.stringify([
      { type: 'short', stem: '简述医学统计学的研究对象', answerSummary: '答案1' },
      { type: 'short', stem: '简述医学统计学的研究对象', answerSummary: '答案1' },
      { type: 'short', stem: '另一道全新题目', answerSummary: '答案2' },
    ])
  );

  const res = deduplicateDraftsByStem(drafts, ['另一道全新题目']);
  assert.equal(res.unique.length, 1);
  assert.equal(res.duplicateCount, 2);
});

test('validateAndNormalizeImportedRows handles all 6 types, aliases, answer normalization, and blank sourceSlide', () => {
  const rows: string[][] = [
    [...EXCEL_TEMPLATE_HEADERS],
    ['', '', '', '', '', '', '', '', '', '', '', ''], // blank row skipped
    ['选择', '第1章', '单选测试题干', 'A. 血型', 'B、身高', 'C：年龄', '', '', 'b', '解析文本', '资料类型', ''],
    ['多选', '第2章', '多选测试题干', 'A. 甲', 'B. 乙', 'C. 丙', 'D. 丁', '', 'c, a, b, a', '', '', '第2章第5页'],
    ['填空', '第3章', '药物过程包括____和____。', '误填选项忽略', '', '', '', '', '分布；排泄/消除', '', '', ''],
    ['名解', '第4章', '可信区间', '', '', '', '', '', '按一定概率估计总体参数的范围', '', '', ''],
    ['简答', '第5章', '简述两类错误', '', '', '', '', '', '第一类与第二类错误要点', '', '', ''],
    ['综合', '第6章', '计算 t 值', '', '', '', '', '', 't = 5.60, P < 0.05', '', '', ''],
    ['单选', '第7章', '', '选项1', '选项2', '', '', '', 'A', '', '', ''], // error: missing stem
    ['单选', '第7章', '选项不足题', '唯一选项', '', '', '', '', 'A', '', '', ''], // error: <2 options
  ];

  const result = validateAndNormalizeImportedRows(rows);
  assert.equal(result.validCount, 6);
  assert.equal(result.errorCount, 2);
  assert.equal(result.skippedBlankOrHeaderCount, 2);

  const validItems = result.items.filter((it) => !it.hasError);
  assert.equal(validItems[0].draft.type, 'single');
  assert.equal(validItems[0].draft.options[0].text, '血型');
  assert.equal(validItems[0].draft.options[1].text, '身高');
  assert.equal(validItems[0].draft.options[2].text, '年龄');
  assert.deepEqual(validItems[0].draft.correctAnswers, ['B']);
  assert.equal(validItems[0].draft.sourceSlide, '');

  assert.equal(validItems[1].draft.type, 'multiple');
  assert.deepEqual(validItems[1].draft.correctAnswers, ['A', 'B', 'C']);
  assert.equal(validItems[1].draft.answerSummary, 'ABC');
  assert.equal(validItems[1].draft.sourceSlide, '第2章第5页');

  assert.equal(validItems[2].draft.type, 'fill_blank');
  assert.equal(validItems[2].draft.options.length, 0);
  assert.deepEqual(validItems[2].draft.answers, [['分布'], ['排泄', '消除']]);

  assert.equal(validItems[3].draft.type, 'term');
  assert.equal(validItems[4].draft.type, 'short');
  assert.equal(validItems[5].draft.type, 'case');

  // Verify empty sourceSlide stays empty in built QuestionBank
  const bank = buildBankFromDrafts('测试导入题库', validItems.map((v) => v.draft), '离线导入', '');
  assert.equal(bank.questions[0].sourceSlide, '');
  assert.equal(bank.questions[1].sourceSlide, '第2章第5页');

  // Verify inline revalidation fixes flagged row
  const badStemRow = result.items.find((it) => it.rowNumber === 9);
  assert.ok(badStemRow && badStemRow.hasError);
  const fixedRow = revalidateExcelRow({
    ...badStemRow,
    draft: { ...badStemRow.draft, stem: '补全后的正常题干' },
  });
  assert.equal(fixedRow.hasError, false);
});

test('parsePastedSpreadsheetText parses headerless Excel TSV with quoted multi-line cells', () => {
  const tsv =
    '简答\t第1章\t简述血压调节\t\t\t\t\t\t"1. 神经调节\n2. 体液调节"\t\t血压\t\n' +
    '单选\t第1章\t下列正确的是\t选项A\t选项B\t\t\t\tA\t\t考点\t';

  const matrix = parsePastedSpreadsheetText(tsv);
  assert.equal(matrix.length, 2);
  const parsed = validateAndNormalizeImportedRows(matrix);
  assert.equal(parsed.validCount, 2);
  assert.equal(parsed.items[0].draft.answerSummary, '1. 神经调节\n2. 体液调节');
  assert.deepEqual(parsed.items[1].draft.correctAnswers, ['A']);
});

test('decodeCsvBufferWithFallback decodes UTF-8 and automatically falls back to GBK when U+FFFD appears', () => {
  const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('题型,题干', 'utf8')]);
  const utf8Res = decodeCsvBufferWithFallback(utf8Bom);
  assert.equal(utf8Res.encoding, 'utf-8');
  assert.equal(utf8Res.text, '题型,题干');

  // Raw GBK bytes for "题型" (CC E2 D0 CD) trigger U+FFFD under UTF-8 and cleanly decode under GBK
  const gbkBytes = new Uint8Array([0xcc, 0xe2, 0xd0, 0xcd]);
  const gbkRes = decodeCsvBufferWithFallback(gbkBytes);
  assert.equal(gbkRes.encoding, 'gbk');
  assert.equal(gbkRes.text, '题型');
});

test('PPTX, HTML, RTF, and JSON client-side extractors parse cleanly', async () => {
  // PPTX via JSZip (slide10 should sort after slide2!)
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide10.xml',
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:t>第十页内容</a:t></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
  );
  zip.file(
    'ppt/slides/slide2.xml',
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:t>第二页题干</a:t></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
  );
  const pptxBuf = await zip.generateAsync({ type: 'uint8array' });
  const pptxText = await extractTextFromPptxBuffer(pptxBuf);
  assert.ok(pptxText.indexOf('【PPT第 2 页】') < pptxText.indexOf('【PPT第 10 页】'));
  assert.ok(pptxText.includes('第二页题干'));
  assert.ok(pptxText.includes('第十页内容'));

  // HTML
  const html = '<html><head><style>body{color:red}</style><script>alert(1)</script></head><body><h1>第1题</h1><p>血浆胶体渗透压主要取决于 &amp; 白蛋白</p></body></html>';
  const htmlText = extractTextFromHtmlString(html);
  assert.equal(htmlText.includes('alert(1)'), false);
  assert.ok(htmlText.includes('第1题'));
  assert.ok(htmlText.includes('白蛋白'));

  // RTF
  const rtf = '{\\rtf1\\ansi{\\fonttbl{\\f0 SimSun;}}\\uc1\\u39064?\\u24178?\\par A. \\\'d1\\\'a1\\\'cf\\\'ee}';
  const rtfText = extractTextFromRtfString(rtf);
  assert.ok(rtfText.includes('题干'));
  assert.ok(rtfText.includes('A. 选项'));

  // JSON
  const jsonText = extractTextFromJsonString('{"items":[{"stem":"测试题"}]}');
  assert.ok(jsonText.includes('"stem": "测试题"'));
});

test('B1 matching questions parse cleanly from AI JSON and Excel rows with repeatable ordered answers', () => {
  const aiRaw = JSON.stringify([
    {
      type: 'B1配伍题',
      chapterLabel: '抗菌药物',
      stem: '共用备选答案：根据药理特点选出最匹配药物',
      options: [
        { key: 'A', text: '青霉素G' },
        { key: 'B', text: '万古霉素' },
        { key: 'C', text: '阿奇霉素' },
        { key: 'D', text: '左氧氟沙星' },
        { key: 'E', text: '多西环素' },
      ],
      subQuestions: [
        { id: 'sub-1', stem: '耐甲氧西林金葡菌首选', answer: 'B' },
        { id: 'sub-2', stem: '可致红人综合征', answer: 'B' },
        { id: 'sub-3', stem: '大环内酯类代表药', answer: 'C' },
      ],
      explanation: '万古霉素对MRSA有效；阿奇霉素属大环内酯类。',
    },
  ]);

  const drafts = parseAiQuestionsResponse(aiRaw);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].type, 'matching');
  assert.equal(drafts[0].subQuestions?.length, 3);
  assert.deepEqual(drafts[0].correctAnswers, ['B', 'B', 'C']);
  assert.equal(drafts[0].answerSummary, '1.B  2.B  3.C');

  const bank = buildBankFromDrafts('配伍测试库', drafts);
  assert.equal(bank.questions[0].type, 'matching');
  assert.deepEqual(bank.questions[0].correctAnswers, ['B', 'B', 'C']);
  assert.equal(bank.questions[0].subQuestions?.length, 3);

  // Excel row validation for matching
  const excelRows: string[][] = [
    [...EXCEL_TEMPLATE_HEADERS],
    [
      '配伍题',
      '第2章 抗菌药',
      '共用备选答案\n(1) MRSA 首选药物\n(2) 易致红人综合征\n(3) 支原体肺炎常用药',
      '青霉素G',
      '万古霉素',
      '阿奇霉素',
      '阿米卡星',
      '头孢曲松',
      'B,B,C',
      '万古霉素覆盖MRSA；阿奇霉素用于支原体。',
      '抗菌药配伍',
      '',
    ],
  ];
  const parsedExcel = validateAndNormalizeImportedRows(excelRows);
  assert.equal(parsedExcel.validCount, 1);
  assert.equal(parsedExcel.errorCount, 0);
  const matchingDraft = parsedExcel.items[0].draft;
  assert.equal(matchingDraft.type, 'matching');
  assert.equal(matchingDraft.options.length, 5);
  assert.equal(matchingDraft.subQuestions?.length, 3);
  assert.deepEqual(matchingDraft.correctAnswers, ['B', 'B', 'C']);
});

test('splitTextIntoChunks supports split-half down to 800 chars along question boundaries', () => {
  // Build ~1900 chars of 12 complete questions so halving to ~950 chars produces 2 clean chunks
  const questions = Array.from({ length: 12 }, (_, idx) => {
    const n = idx + 1;
    return [
      `${n}. 某研究对第${n}组临床样本开展均数比较分析，关于统计量分布与检验效能的说法，下列哪项最为准确？`,
      'A. 样本量增大时标准误随之缩小且检验效能提升',
      'B. 显著性水平固定不变时第一类错误概率必然为零',
      'C. 偏态分布资料始终必须采用参数检验方法处理',
      'D. 组间方差齐性检验无需在方差分析前进行评估',
      `答案：A`,
    ].join('\n');
  }).join('\n\n');

  assert.ok(questions.length > 1700 && questions.length < 2400);
  const halfTarget = Math.max(800, Math.floor(questions.length / 2));
  const split = splitTextIntoChunks(questions, halfTarget);

  assert.ok(split.length >= 2, `Expected >=2 chunks after split-half, got ${split.length}`);
  // Every chunk should keep question stem together with its options (no orphan option block at start)
  for (const chunk of split) {
    assert.ok(!/^[A-E][.、）)]/.test(chunk.trim()), `Chunk started with orphan option: ${chunk.slice(0, 40)}`);
  }
  // All 12 questions are preserved without loss
  const merged = split.join('\n');
  for (let i = 1; i <= 12; i++) {
    assert.ok(merged.includes(`${i}. 某研究对第${i}组`), `Missing question ${i}`);
  }
});

test('parseAiQuestionsResponse cleanly parses compact JSON omitting optional fields', () => {
  const compactJson =
    '[{"type":"single","chapterLabel":"第1章 绪论","stem":"以下哪项属于定量变量？","options":[{"key":"A","text":"血型"},{"key":"B","text":"身高(cm)"},{"key":"C","text":"性别"},{"key":"D","text":"职业"}],"correctAnswers":["B"],"explanation":"身高具有数值大小和度量单位，属于定量变量。","knowledgePoint":"变量类型"}]';

  const drafts = parseAiQuestionsResponse(compactJson);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].type, 'single');
  assert.deepEqual(drafts[0].correctAnswers, ['B']);
  assert.equal(drafts[0].pitfall, undefined);
  assert.equal(Boolean(drafts[0].aiCompleted), false);
  assert.equal(drafts[0].subQuestions, undefined);

  const bank = buildBankFromDrafts('紧凑JSON测试', drafts);
  assert.equal(bank.questions.length, 1);
  assert.equal(bank.questions[0].correctAnswers[0], 'B');
});
