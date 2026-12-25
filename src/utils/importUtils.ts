import { unzipSync, strFromU8 } from 'fflate';
import JSZip from 'jszip';
import type {
  ChapterInfo,
  ImageAttachment,
  MatchingSubQuestion,
  ParsedDraftQuestion,
  Question,
  QuestionBank,
  QuestionOption,
  QuestionType,
} from '../types/quiz';

const VALID_TYPES: QuestionType[] = [
  'single',
  'multiple',
  'matching',
  'fill_blank',
  'term',
  'short',
  'case',
];

export const TYPE_ALIASES: Record<string, QuestionType> = {
  single: 'single',
  single_choice: 'single',
  choice: 'single',
  mcq: 'single',
  单选: 'single',
  单选题: 'single',
  单项选择题: 'single',
  选择: 'single',
  选择题: 'single',
  判断: 'single',
  判断题: 'single',
  multiple: 'multiple',
  multi: 'multiple',
  multiple_choice: 'multiple',
  多选: 'multiple',
  多选题: 'multiple',
  多项选择题: 'multiple',
  matching: 'matching',
  match: 'matching',
  b1: 'matching',
  b1型: 'matching',
  b1型题: 'matching',
  配伍: 'matching',
  配伍题: 'matching',
  配伍选择题: 'matching',
  共用备选答案: 'matching',
  共用备选答案题: 'matching',
  fill_blank: 'fill_blank',
  fillblank: 'fill_blank',
  fill: 'fill_blank',
  blank: 'fill_blank',
  cloze: 'fill_blank',
  填空: 'fill_blank',
  填空题: 'fill_blank',
  term: 'term',
  terminology: 'term',
  definition: 'term',
  名词解释: 'term',
  名词: 'term',
  概念解释: 'term',
  short: 'short',
  short_answer: 'short',
  qa: 'short',
  简答: 'short',
  简答题: 'short',
  问答: 'short',
  问答题: 'short',
  论述: 'short',
  论述题: 'short',
  case: 'case',
  calculation: 'case',
  compute: 'case',
  综合: 'case',
  综合题: 'case',
  综合计算: 'case',
  综合计算题: 'case',
  计算: 'case',
  计算题: 'case',
  案例: 'case',
  案例分析: 'case',
  案例分析题: 'case',
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

/**
 * Compresses an uploaded or pasted image in-browser via HTML5 Canvas.
 * Protects tall mobile scrolling screenshots from losing horizontal readability while keeping payload < ~1.3MB.
 */
export async function compressImageFile(
  file: File | Blob,
  fallbackName = 'clipboard-image.jpg'
): Promise<ImageAttachment> {
  const name = file instanceof File && file.name ? file.name : fallbackName;
  const fileType = (file.type || '').toLowerCase();
  if (
    fileType === 'image/heic' ||
    fileType === 'image/heif' ||
    /\.(heic|heif)$/i.test(name)
  ) {
    throw new Error(
      `「${name}」为苹果 HEIC/HEIF 格式，浏览器无法直接解码，请先在相册截屏或转为 JPG/PNG 后再上传。`
    );
  }
  if (fileType && !fileType.startsWith('image/')) {
    throw new Error(`「${name}」不是有效的图片文件，请上传 JPG、PNG 或 WebP 截图。`);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`无法读取图片「${name}」`));
      }
    };
    reader.onerror = () => reject(new Error(`读取图片「${name}」失败`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(
        new Error(
          `图片「${name}」格式不受当前浏览器支持或已损坏，请重新截图为 JPG/PNG 后重试。`
        )
      );
    el.src = dataUrl;
  });

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error(`图片「${name}」尺寸无效，请更换图片后重试。`);
  }

  // Allow tall screenshots (up to 3600px tall) and ~3.2MP total pixels so text stays legible
  const maxWidth = 1440;
  const maxHeight = 3600;
  const maxPixels = 3_200_000;
  const pixelScale = Math.sqrt(maxPixels / (naturalWidth * naturalHeight));
  const initialScale = Math.min(
    1,
    maxWidth / naturalWidth,
    maxHeight / naturalHeight,
    pixelScale
  );

  let width = Math.max(1, Math.round(naturalWidth * initialScale));
  let height = Math.max(1, Math.round(naturalHeight * initialScale));

  const renderCanvas = (targetW: number, targetH: number, quality: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器画布初始化失败');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  };

  let outputDataUrl = renderCanvas(width, height, 0.84);
  let mimeType: ImageAttachment['mimeType'] = 'image/jpeg';

  if (outputDataUrl.length > 1_450_000) {
    outputDataUrl = renderCanvas(width, height, 0.72);
  }
  if (outputDataUrl.length > 1_450_000) {
    outputDataUrl = renderCanvas(width, height, 0.6);
  }
  if (outputDataUrl.length > 1_650_000) {
    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
    outputDataUrl = renderCanvas(width, height, 0.62);
  }

  if (!outputDataUrl.startsWith('data:image/jpeg;base64,')) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器画布初始化失败');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    mimeType = 'image/png';
    outputDataUrl = canvas.toDataURL('image/png');
  }

  const commaIdx = outputDataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? outputDataUrl.slice(commaIdx + 1) : '';
  if (!base64) {
    throw new Error(`图片「${name}」编码结果为空，请更换截图后重试。`);
  }
  const sizeKB = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

  return {
    id: makeId('img'),
    name,
    mimeType,
    base64,
    previewUrl: outputDataUrl,
    sizeKB,
  };
}

function decodeBasicXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10))
    );
}

/**
 * Pure client-side text extraction for .pptx slide archives using jszip.
 * Numerically sorts slides (slide1..slide10+) and prefixes each slide with 【PPT第 X 页】.
 */
export async function extractTextFromPptxBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries: { pageNum: number; path: string }[] = [];

  zip.forEach((relativePath) => {
    const match = relativePath.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (match) {
      slideEntries.push({
        pageNum: Number(match[1]),
        path: relativePath,
      });
    }
  });

  slideEntries.sort((a, b) => a.pageNum - b.pageNum);
  if (slideEntries.length === 0) {
    throw new Error('该 .pptx 文件中未找到幻灯片正文（ppt/slides/slide*.xml）。');
  }

  const slideTexts: string[] = [];
  for (const entry of slideEntries) {
    const fileObj = zip.file(entry.path);
    if (!fileObj) continue;
    const xmlStr = await fileObj.async('string');

    const lines: string[] = [];
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
      const paragraphs = Array.from(xmlDoc.getElementsByTagName('a:p'));
      for (const p of paragraphs) {
        const textNodes = Array.from(p.getElementsByTagName('a:t'));
        const line = textNodes
          .map((n) => n.textContent ?? '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) lines.push(line);
      }
    } else {
      // Fallback XML parser (e.g. Node unit tests)
      const pMatches = xmlStr.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) ?? [];
      for (const pBlock of pMatches) {
        const tMatches = pBlock.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g) ?? [];
        const line = tMatches
          .map((tTag) =>
            decodeBasicXmlEntities(tTag.replace(/<\/?a:t\b[^>]*>/g, ''))
          )
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) lines.push(line);
      }
    }

    if (lines.length > 0) {
      slideTexts.push(`【PPT第 ${entry.pageNum} 页】\n${lines.join('\n')}`);
    }
  }

  const combined = slideTexts.join('\n\n').trim();
  if (!combined) {
    throw new Error('未能从该 .pptx 幻灯片中提取到有效文字（若幻灯片为纯图片请改用「识图导题」）。');
  }
  return combined;
}

/**
 * Strips scripts/styles and HTML tags cleanly into readable plain text.
 */
export function extractTextFromHtmlString(html: string): string {
  const withoutHeavy = (html ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<!--[\s\S]*?-->/g, '');

  const withBreaks = withoutHeavy
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote|pre|dt|dd)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '  ');

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(withBreaks, 'text/html');
    const text = doc.body?.textContent ?? '';
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return decodeBasicXmlEntities(
    withBreaks
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts readable plain text from RTF markup, handling \uN Unicode escapes,
 * \'hh multi-byte hex sequences (GBK / Windows-1252), and skipping font/color metadata groups.
 */
export function extractTextFromRtfString(rtf: string): string {
  const src = rtf ?? '';
  const skipDestinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'headerf',
    'footerl',
    'footerr',
    'footerf',
    'footnote',
    'latentstyles',
    'datastore',
    'themedata',
    'colorschememapping',
  ]);

  let out = '';
  const ucStack: number[] = [1];
  const skipStack: boolean[] = [false];
  let hexBytes: number[] = [];

  const flushHexBytes = () => {
    if (hexBytes.length === 0) return;
    const arr = new Uint8Array(hexBytes);
    hexBytes = [];
    try {
      const gbk = new TextDecoder('gbk', { fatal: false }).decode(arr);
      out += gbk;
    } catch {
      out += new TextDecoder('utf-8', { fatal: false }).decode(arr);
    }
  };

  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    if (ch === '{') {
      flushHexBytes();
      ucStack.push(ucStack[ucStack.length - 1] ?? 1);
      skipStack.push(skipStack[skipStack.length - 1] ?? false);
      i += 1;
      continue;
    }

    if (ch === '}') {
      flushHexBytes();
      if (ucStack.length > 1) ucStack.pop();
      if (skipStack.length > 1) skipStack.pop();
      i += 1;
      continue;
    }

    const isSkipping = skipStack[skipStack.length - 1];

    if (ch === '\\') {
      const next = src[i + 1] ?? '';
      if (next === '*' && !isSkipping) {
        flushHexBytes();
        skipStack[skipStack.length - 1] = true;
        i += 2;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        flushHexBytes();
        if (!isSkipping) out += next;
        i += 2;
        continue;
      }
      if (next === '~') {
        flushHexBytes();
        if (!isSkipping) out += ' ';
        i += 2;
        continue;
      }
      if (next === "'") {
        const hex = src.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (!isSkipping) {
            hexBytes.push(parseInt(hex, 16));
          }
          i += 4;
          continue;
        }
      }

      // Parse RTF control word: \word[optional signed int][optional single space]
      const ctrlMatch = src.slice(i + 1).match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (ctrlMatch) {
        const word = ctrlMatch[1];
        const param = ctrlMatch[2] !== undefined ? Number(ctrlMatch[2]) : undefined;
        i += 1 + ctrlMatch[0].length;

        if (skipDestinations.has(word)) {
          flushHexBytes();
          skipStack[skipStack.length - 1] = true;
          continue;
        }
        if (isSkipping) continue;

        if (word === 'uc' && param !== undefined) {
          ucStack[ucStack.length - 1] = Math.max(0, param);
        } else if (word === 'u' && param !== undefined) {
          flushHexBytes();
          const codePoint = param < 0 ? 65536 + param : param;
          out += String.fromCharCode(codePoint);
          // Skip fallback ANSI chars (or \'hh single token) after \uN
          let toSkip = ucStack[ucStack.length - 1] ?? 1;
          while (toSkip > 0 && i < src.length) {
            if (src.slice(i, i + 2) === "\\'" && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) {
              i += 4;
            } else if (src[i] === '\\' || src[i] === '{' || src[i] === '}') {
              break;
            } else {
              i += 1;
            }
            toSkip -= 1;
          }
        } else if (word === 'par' || word === 'line') {
          flushHexBytes();
          out += '\n';
        } else if (word === 'tab') {
          flushHexBytes();
          out += '\t';
        }
        continue;
      }

      i += 2;
      continue;
    }

    flushHexBytes();
    if (!isSkipping && ch !== '\r' && ch !== '\n') {
      out += ch;
    }
    i += 1;
  }

  flushHexBytes();
  return out
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Formats .json text cleanly for AI parsing (pretty-prints valid JSON while keeping raw fallback).
 */
export function extractTextFromJsonString(jsonStr: string): string {
  const cleaned = (jsonStr ?? '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return '';
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return cleaned;
  }
}

/**
 * Pure client-side extraction of text from documents:
 * .txt, .md, .docx, .pdf, .pptx, .xlsx, .xls, .csv, .html, .htm, .rtf, .json
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    const text = await file.text();
    return text.replace(/\r\n/g, '\n').trim();
  }

  if (lower.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    const entries = unzipSync(new Uint8Array(buffer));
    const docEntry = entries['word/document.xml'];
    if (!docEntry) {
      throw new Error('该 .docx 文件缺少正文结构（word/document.xml），可能已损坏或受密码保护。');
    }
    const xmlStr = strFromU8(docEntry);
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      throw new Error('解析 .docx XML 结构失败，请尝试另存为 .docx 或复制文本粘贴。');
    }

    const lines: string[] = [];
    const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));
    for (const p of paragraphs) {
      const textNodes = Array.from(p.getElementsByTagName('w:t'));
      let line = '';
      for (const node of textNodes) {
        line += node.textContent ?? '';
      }
      const trimmed = line.replace(/\s+/g, ' ').trim();
      if (trimmed) {
        lines.push(trimmed);
      }
    }
    const combined = lines.join('\n').trim();
    if (!combined) {
      throw new Error('未能从该 .docx 文档中提取到有效文字内容（若为纯图片文档请改用「识图导题」）。');
    }
    return combined;
  }

  if (lower.endsWith('.pptx')) {
    const buffer = await file.arrayBuffer();
    return extractTextFromPptxBuffer(buffer);
  }

  if (lower.endsWith('.pdf')) {
    const { extractTextFromPdfFile } = await import('./pdfImportUtils');
    const res = await extractTextFromPdfFile(file);
    return res.text;
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const { flattenSpreadsheetToPlainText } = await import('./excelImportUtils');
    const res = await flattenSpreadsheetToPlainText(file);
    return res.text;
  }

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    const raw = await file.text();
    const extracted = extractTextFromHtmlString(raw);
    if (!extracted) {
      throw new Error('未能从该 HTML 网页文件中提取到有效文字内容。');
    }
    return extracted;
  }

  if (lower.endsWith('.rtf')) {
    const buffer = await file.arrayBuffer();
    const asciiRaw = new TextDecoder('latin1').decode(new Uint8Array(buffer));
    const extracted = extractTextFromRtfString(asciiRaw);
    if (!extracted) {
      throw new Error('未能从该 .rtf 文档中提取到有效文字内容。');
    }
    return extracted;
  }

  if (lower.endsWith('.json')) {
    const raw = await file.text();
    const extracted = extractTextFromJsonString(raw);
    if (!extracted) {
      throw new Error('该 JSON 文件内容为空。');
    }
    return extracted;
  }

  throw new Error(
    '不支持该文件格式。支持：.txt、.md、.docx、.pdf、.pptx、.xlsx、.xls、.csv、.html、.rtf、.json。'
  );
}

/**
 * Removes page-number noise, form feeds, and excessive blank lines before chunking.
 */
export function cleanImportedText(raw: string): string {
  const normalized = (raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');

  const cleanedLines = normalized.split('\n').filter((line) => {
    const t = line.trim();
    if (!t) return true;
    if (/^第\s*\d+\s*页(?:\s*[/／共]\s*(?:共\s*)?\d+\s*页)?$/i.test(t)) {
      return false;
    }
    if (/^Page\s+\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(t)) {
      return false;
    }
    if (/^[-—–=_]{2,}\s*\d+\s*[-—–=_]{2,}$/.test(t)) {
      return false;
    }
    if (/^\d{1,3}\s*\/\s*\d{1,3}$/.test(t)) {
      return false;
    }
    return true;
  });

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface AnswerKeyEntry {
  answer: string;
  explanation?: string;
}

export interface TrailingAnswerExtractionResult {
  mainText: string;
  answerSectionText: string;
  answerMap: Record<number, AnswerKeyEntry>;
  detectedCount: number;
}

function isOptionStartLine(line: string): boolean {
  return /^[（(]?[A-Ha-h][)）.、．:\s]\s*\S/.test(line.trim());
}

/**
 * Parses concentrated reference-answer text (e.g. `1.A 2.BC 3-5 BDA` or numbered answers with explanations)
 * into a `questionNumber -> { answer, explanation }` lookup map.
 */
export function parseAnswerKeyMap(
  rawAnswerText: string
): Record<number, AnswerKeyEntry> {
  const cleaned = cleanImportedText(rawAnswerText);
  if (!cleaned) return {};

  const map: Record<number, AnswerKeyEntry> = {};
  const lines = cleaned.split('\n');

  let currentNum: number | null = null;
  let currentAnswerLines: string[] = [];
  let currentExpLines: string[] = [];
  let inExplanation = false;

  const commitCurrent = () => {
    if (currentNum === null || !Number.isFinite(currentNum)) return;
    const ans = currentAnswerLines.join(' ').replace(/\s+/g, ' ').trim();
    const exp = currentExpLines.join('\n').trim();
    if (ans) {
      map[currentNum] = {
        answer: ans,
        ...(exp ? { explanation: exp } : {}),
      };
    }
    currentNum = null;
    currentAnswerLines = [];
    currentExpLines = [];
    inExplanation = false;
  };

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;

    // Skip top heading lines inside manually pasted answer blocks
    if (
      /^(?:#+\s*)?(?:【\s*)?(?:参考答案(?:与解析|及解析|汇总)?|答案(?:汇总|与解析|及解析)?|标准答案(?:与解析|汇总)?|Answers?|Answer\s*Key)(?:\s*】)?[:：]?$/i.test(
        line
      )
    ) {
      continue;
    }
    line = line.replace(
      /^(?:【?\s*(?:参考答案|标准答案|答案汇总|答案)\s*】?\s*[:：]\s*)/i,
      ''
    );

    // Match range notation like `1-5 ABCDA`, `1~5：AABCC`, `6—10: B D A C E`
    const rangeRegex =
      /(?:^|\s)(\d{1,4})\s*[-~—–至到]\s*(\d{1,4})\s*[.、:：)）]?\s*([A-Ha-h](?:[\s,，、]*[A-Ha-h])*)/g;
    let rangeHandled = false;
    let remainingLine = line;
    const rangeMatches = Array.from(line.matchAll(rangeRegex));
    if (rangeMatches.length > 0 && !/[\u4e00-\u9fa5]{4,}/.test(line)) {
      for (const m of rangeMatches) {
        const start = Number(m[1]);
        const end = Number(m[2]);
        const lettersStr = m[3].replace(/[^A-Za-z]/g, '').toUpperCase();
        const span = end - start + 1;
        if (
          start >= 1 &&
          end >= start &&
          span <= 50 &&
          lettersStr.length === span
        ) {
          commitCurrent();
          for (let offset = 0; offset < span; offset += 1) {
            map[start + offset] = { answer: lettersStr[offset] };
          }
          rangeHandled = true;
          remainingLine = remainingLine.replace(m[0], ' ').trim();
        }
      }
      if (rangeHandled && !remainingLine) continue;
      line = remainingLine;
    }

    // Match dense single-line objective keys like `1.A 2.BC 3、D (4) A`
    const densePairRegex =
      /(?:^|[\s;；,，])(?:[（(]?(\d{1,4})[)）.、．:：])\s*([A-Ha-h]{1,6})(?=$|[\s;；,，]|[（(]?\d{1,4}[)）.、．:：])/g;
    const denseMatches = Array.from(line.matchAll(densePairRegex));
    if (
      denseMatches.length >= 2 &&
      denseMatches.every((m) => Number(m[1]) >= 1 && Number(m[1]) <= 9999)
    ) {
      commitCurrent();
      for (const m of denseMatches) {
        const num = Number(m[1]);
        const ans = m[2].toUpperCase();
        map[num] = { answer: ans };
      }
      continue;
    }

    // Match numbered item start `1. B` / `1、答案：B 解析：...` / `第1题 ...`
    const itemMatch = line.match(
      /^(?:第\s*(\d{1,4})\s*题|[（(]?(\d{1,4})[)）.、．:：])\s*(.+)$/
    );
    if (itemMatch) {
      const num = Number(itemMatch[1] ?? itemMatch[2]);
      if (Number.isFinite(num) && num >= 1 && num <= 9999) {
        commitCurrent();
        currentNum = num;
        let rest = itemMatch[3].trim();
        rest = rest.replace(/^(?:参考答案|标准答案|答案)\s*[:：]\s*/i, '');
        const expSplit = rest.match(
          /^([\s\S]*?)\s*(?:【?\s*(?:解析|答案解析|考点解析|详解)\s*】?\s*[:：])\s*([\s\S]*)$/
        );
        if (expSplit) {
          currentAnswerLines.push(expSplit[1].trim());
          if (expSplit[2].trim()) {
            currentExpLines.push(expSplit[2].trim());
          }
          inExplanation = true;
        } else {
          currentAnswerLines.push(rest);
          inExplanation = false;
        }
        continue;
      }
    }

    // Explanation marker inside current numbered answer block
    if (currentNum !== null) {
      const expLineMatch = line.match(
        /^(?:【?\s*(?:解析|答案解析|考点解析|详解)\s*】?\s*[:：])\s*(.*)$/
      );
      if (expLineMatch) {
        inExplanation = true;
        if (expLineMatch[1].trim()) {
          currentExpLines.push(expLineMatch[1].trim());
        }
      } else if (inExplanation) {
        currentExpLines.push(line);
      } else {
        currentAnswerLines.push(line);
      }
    }
  }

  commitCurrent();
  return map;
}

/**
 * Automatically detects whether the end of an imported document contains a summary answer key section,
 * splits it from the question body, and parses it into a structured answer map.
 */
export function extractTrailingAnswerKeySection(
  rawText: string
): TrailingAnswerExtractionResult {
  const cleaned = cleanImportedText(rawText);
  if (!cleaned) {
    return {
      mainText: '',
      answerSectionText: '',
      answerMap: {},
      detectedCount: 0,
    };
  }

  const lines = cleaned.split('\n');
  const headingRegex =
    /^(?:#+\s*)?(?:【\s*)?(?:参考答案(?:与解析|及解析|汇总)?|答案汇总|标准答案(?:与解析|汇总)?|答案与解析|答案及解析|Answer\s*Key)(?:\s*】)?(?:\s*[:：].*)?$/i;

  let splitLineIdx = -1;
  // Prefer the last explicit answer-section heading that appears after some question content
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!headingRegex.test(trimmed)) continue;
    const candidateTail = lines.slice(i).join('\n');
    const optionLinesInTail = lines
      .slice(i + 1)
      .filter((l) => isOptionStartLine(l)).length;
    if (optionLinesInTail >= 4) continue;
    const candidateMap = parseAnswerKeyMap(candidateTail);
    if (Object.keys(candidateMap).length >= 2) {
      splitLineIdx = i;
    }
  }

  // Fallback: detect compact unheaded trailing answer line(s) like `1.A 2.B 3.C 4.D`
  if (splitLineIdx === -1 && lines.length >= 4) {
    const minTailStart = Math.max(2, lines.length - 8);
    for (let i = minTailStart; i < lines.length; i += 1) {
      const tailSlice = lines.slice(i);
      if (tailSlice.some((l) => isOptionStartLine(l))) continue;
      const tailText = tailSlice.join('\n');
      const candidateMap = parseAnswerKeyMap(tailText);
      const count = Object.keys(candidateMap).length;
      const hasCompactObjectiveKeys =
        count >= 3 &&
        Object.values(candidateMap).every((e) => /^[A-H]{1,6}$/i.test(e.answer));
      if (hasCompactObjectiveKeys) {
        splitLineIdx = i;
        break;
      }
    }
  }

  if (splitLineIdx === -1) {
    return {
      mainText: cleaned,
      answerSectionText: '',
      answerMap: {},
      detectedCount: 0,
    };
  }

  const mainText = lines.slice(0, splitLineIdx).join('\n').trim();
  const answerSectionText = lines.slice(splitLineIdx).join('\n').trim();
  const answerMap = parseAnswerKeyMap(answerSectionText);
  return {
    mainText,
    answerSectionText,
    answerMap,
    detectedCount: Object.keys(answerMap).length,
  };
}

/**
 * Binds a parsed question-number -> answer/explanation map onto extracted drafts.
 */
export function bindAnswerKeysToDrafts(
  drafts: ParsedDraftQuestion[],
  answerMap: Record<number, AnswerKeyEntry>
): { drafts: ParsedDraftQuestion[]; matchedCount: number } {
  const keys = Object.keys(answerMap);
  if (keys.length === 0 || drafts.length === 0) {
    return { drafts, matchedCount: 0 };
  }

  const numberedCount = drafts.filter(
    (d) => typeof d.sourceNumber === 'number' && d.sourceNumber > 0
  ).length;
  const useSequentialFallback = numberedCount === 0;

  let matchedCount = 0;
  const bound = drafts.map((draft, idx) => {
    const lookupNum =
      typeof draft.sourceNumber === 'number' && draft.sourceNumber > 0
        ? draft.sourceNumber
        : useSequentialFallback
        ? idx + 1
        : null;
    if (lookupNum === null) return draft;

    const entry = answerMap[lookupNum];
    if (!entry) return draft;

    matchedCount += 1;
    let next = { ...draft };

    if (next.type === 'single' || next.type === 'multiple') {
      const validKeys = new Set(next.options.map((o) => o.key.toUpperCase()));
      const leadingToken = entry.answer.match(/^([A-Ha-h](?:[\s、,，/]*[A-Ha-h])*)/);
      const rawLetters = leadingToken
        ? leadingToken[1].toUpperCase().match(/[A-H]/g) ?? []
        : entry.answer.toUpperCase().match(/[A-H]/g) ?? [];
      const filteredLetters = Array.from(
        new Set(
          rawLetters.filter((l) => validKeys.size === 0 || validKeys.has(l))
        )
      ).sort();

      if (filteredLetters.length > 0) {
        const nextType: QuestionType =
          filteredLetters.length > 1 ? 'multiple' : next.type;
        const summary =
          filteredLetters.length === 1
            ? (() => {
                const opt = next.options.find(
                  (o) => o.key === filteredLetters[0]
                );
                return opt ? `${opt.key}. ${opt.text}` : filteredLetters[0];
              })()
            : filteredLetters.join('、');
        next = {
          ...next,
          type: nextType,
          correctAnswers: filteredLetters,
          answerSummary: summary,
        };
      }
    } else if (next.type === 'fill_blank') {
      const parsedFill = normalizeFillBlankAnswersRaw(
        undefined,
        next.stem,
        entry.answer
      );
      if (parsedFill.length > 0) {
        next = {
          ...next,
          answers: parsedFill,
          answerSummary: formatFillBlankSummary(parsedFill),
        };
      }
    } else {
      if (
        entry.answer.trim() &&
        (!next.answerSummary || next.answerSummary === '待补充参考答案')
      ) {
        next = {
          ...next,
          answerSummary: entry.answer.trim(),
        };
      }
    }

    if (entry.explanation?.trim() && !next.explanation.trim()) {
      next = {
        ...next,
        explanation: entry.explanation.trim(),
      };
    }

    return next;
  });

  return { drafts: bound, matchedCount };
}

/**
 * Splits long pasted/extracted text into question-aligned chunks (~1600-2400 chars, ~8-12 questions)
 * without ever slicing mid-question or separating a stem from its options.
 */
export function splitTextIntoChunks(text: string, maxChars = 2200): string[] {
  const normalized = cleanImportedText(text);
  if (!normalized) return [];
  const safeMaxChars = Math.max(800, maxChars);
  if (normalized.length <= safeMaxChars) return [normalized];

  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let currentBlock: string[] = [];

  const isChapterHeading = (line: string): boolean => {
    const t = line.trim();
    if (!t) return false;
    return (
      /^(?:第\s*[0-9一二三四五六七八九十百]+\s*[章单元节篇])/.test(t) ||
      /^#{1,4}\s+\S/.test(t) ||
      /^[一二三四五六七八九十]+[、.．]\s*[^\d]/.test(t)
    );
  };

  const isQuestionBoundary = (line: string): boolean => {
    const t = line.trim();
    if (!t) return false;
    if (isOptionStartLine(t)) return false;
    return (
      /^(?:第\s*[0-9一二三四五六七八九十百]+\s*题)/.test(t) ||
      /^(?:[（(]?[0-9]{1,4}[)）.、．])\s*\S/.test(t) ||
      /^(?:Q|Question)\s*\d+[.:：\s]/i.test(t)
    );
  };

  const isContinuationLine = (line: string): boolean => {
    const t = line.trim();
    if (!t) return true;
    return (
      isOptionStartLine(t) ||
      /^(?:【?\s*(?:答案|参考答案|标准答案|解析|答案解析|考点|核心考点|易错|提示)\s*】?[:：]?)/i.test(
        t
      )
    );
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      // Keep blank lines inside the same question if the next non-empty line is options/answer/continuation
      let nextNonEmpty = '';
      for (let j = i + 1; j < lines.length; j += 1) {
        if (lines[j].trim()) {
          nextNonEmpty = lines[j].trim();
          break;
        }
      }
      if (
        currentBlock.length > 0 &&
        nextNonEmpty &&
        !isQuestionBoundary(nextNonEmpty) &&
        !isChapterHeading(nextNonEmpty) &&
        isContinuationLine(nextNonEmpty)
      ) {
        currentBlock.push(line);
        continue;
      }
      if (currentBlock.length > 0 && isQuestionBoundary(nextNonEmpty)) {
        const joined = currentBlock.join('\n').trim();
        if (joined) blocks.push(joined);
        currentBlock = [];
      } else if (currentBlock.length > 0) {
        currentBlock.push(line);
      }
      continue;
    }

    if (
      currentBlock.length > 0 &&
      (isQuestionBoundary(line) || isChapterHeading(line))
    ) {
      const joined = currentBlock.join('\n').trim();
      if (joined) blocks.push(joined);
      currentBlock = [line];
    } else {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    const joined = currentBlock.join('\n').trim();
    if (joined) blocks.push(joined);
  }

  const chunks: string[] = [];
  let buffer = '';

  for (const block of blocks) {
    if (block.length > safeMaxChars) {
      if (buffer.trim()) {
        chunks.push(buffer.trim());
        buffer = '';
      }
      // Split an oversized single block safely along line boundaries where possible
      const subLines = block.split('\n');
      let subBuf = '';
      for (const sl of subLines) {
        const nextSub = subBuf ? `${subBuf}\n${sl}` : sl;
        if (nextSub.length > safeMaxChars && subBuf.trim()) {
          chunks.push(subBuf.trim());
          subBuf = sl;
        } else {
          subBuf = nextSub;
        }
      }
      if (subBuf.trim()) {
        if (subBuf.length > safeMaxChars) {
          let start = 0;
          while (start < subBuf.length) {
            chunks.push(subBuf.slice(start, start + safeMaxChars).trim());
            start += safeMaxChars;
          }
        } else {
          chunks.push(subBuf.trim());
        }
      }
      continue;
    }

    const candidate = buffer ? `${buffer}\n\n${block}` : block;
    // Target ~1600 - 2400 chars per chunk (allowing slight overflow up to safeMaxChars + 200 if buffer < 1600)
    const effectiveLimit =
      buffer.length > 0 && buffer.length < 1600
        ? Math.min(2400, safeMaxChars + 200)
        : safeMaxChars;
    if (candidate.length > effectiveLimit && buffer.trim()) {
      chunks.push(buffer.trim());
      buffer = block;
    } else {
      buffer = candidate;
    }
  }
  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }

  return chunks;
}

export function normalizeFillBlankAnswersRaw(
  rawAnswers: unknown,
  stem: string,
  fallbackText = ''
): string[][] {
  const result: string[][] = [];
  if (Array.isArray(rawAnswers)) {
    for (const item of rawAnswers) {
      if (Array.isArray(item)) {
        const syns = item
          .map((s) => (typeof s === 'string' ? s.trim() : String(s ?? '').trim()))
          .filter((s) => Boolean(s) && s !== '待补充');
        if (syns.length > 0) {
          result.push(Array.from(new Set(syns)));
        }
      } else if (typeof item === 'string' && item.trim() && item.trim() !== '待补充') {
        const syns = item
          .split(/[/|｜]/)
          .map((s) => s.trim())
          .filter(Boolean);
        result.push(syns.length > 0 ? Array.from(new Set(syns)) : [item.trim()]);
      }
    }
  } else if (typeof rawAnswers === 'string' && rawAnswers.trim()) {
    const parts = rawAnswers
      .split(/[；;\n]+/)
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && s !== '待补充');
    for (const p of parts) {
      const syns = p
        .split(/[/|｜]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (syns.length > 0) result.push(Array.from(new Set(syns)));
    }
  }

  if (result.length > 0) {
    return result;
  }

  const cleanFallback = fallbackText.trim();
  if (
    cleanFallback &&
    cleanFallback !== '待补充参考答案' &&
    cleanFallback !== '待补充'
  ) {
    const blankCount = (stem.match(/_{3,}/g) ?? []).length;
    const splitter = blankCount > 1 ? /[；;、，,\n]+/ : /[；;\n]+/;
    const parts = cleanFallback
      .split(splitter)
      .map((s) => s.replace(/^(?:第?\s*\d+\s*空[:：]?\s*)/, '').trim())
      .filter((s) => Boolean(s) && s !== '待补充');
    if (parts.length > 0) {
      return parts.map((p) => {
        const syns = p
          .split(/[/|｜]/)
          .map((s) => s.trim())
          .filter(Boolean);
        return syns.length > 0 ? Array.from(new Set(syns)) : [p];
      });
    }
  }

  return [];
}

export function formatFillBlankSummary(answers: string[][]): string {
  if (answers.length === 0) return '';
  return answers
    .map((syns, idx) =>
      answers.length > 1 ? `(${idx + 1}) ${syns.join(' / ')}` : syns.join(' / ')
    )
    .join('；');
}

export function normalizeMatchingSubQuestionsRaw(
  rawSubQuestions: unknown,
  options: QuestionOption[],
  fallbackAnswers?: string[]
): MatchingSubQuestion[] {
  if (!Array.isArray(rawSubQuestions)) return [];
  const validKeys = new Set(options.map((o) => o.key.trim().toUpperCase()));
  const result: MatchingSubQuestion[] = [];
  rawSubQuestions.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const stemRaw =
      typeof rec.stem === 'string'
        ? rec.stem.trim()
        : typeof rec.question === 'string'
        ? rec.question.trim()
        : '';
    const stem = stemRaw
      .replace(/^[（(]?\d{1,3}[)）.、．]\s*/, '')
      .trim() || stemRaw;
    if (!stem) return;
    const rawAns =
      typeof rec.answer === 'string'
        ? rec.answer.trim()
        : Array.isArray(rec.correctAnswers) && typeof rec.correctAnswers[0] === 'string'
        ? rec.correctAnswers[0].trim()
        : fallbackAnswers?.[idx] ?? '';
    const letterMatch = rawAns.toUpperCase().match(/[A-Z]/);
    const letter = letterMatch ? letterMatch[0] : '';
    const answer =
      letter && (validKeys.size === 0 || validKeys.has(letter))
        ? letter
        : letter;
    const explanation =
      typeof rec.explanation === 'string' && rec.explanation.trim()
        ? rec.explanation.trim()
        : undefined;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `sub-${idx + 1}`;
    result.push({
      id,
      stem,
      answer,
      ...(explanation ? { explanation } : {}),
    });
  });
  return result;
}

export function formatMatchingAnswerSummary(
  subQuestions: MatchingSubQuestion[]
): string {
  if (!Array.isArray(subQuestions) || subQuestions.length === 0) return '';
  return subQuestions
    .map((sq, idx) => `${idx + 1}.${sq.answer || '?'}`)
    .join('  ');
}

export function normalizeType(
  rawType: unknown,
  options: QuestionOption[],
  correctAnswers: string[],
  hasFillAnswers = false,
  hasSubQuestions = false
): QuestionType {
  if (typeof rawType === 'string') {
    const key = rawType.replace(/[\s（）()]/g, '').trim().toLowerCase();
    if (TYPE_ALIASES[key]) {
      const mapped = TYPE_ALIASES[key];
      if (mapped === 'single' && correctAnswers.length > 1) return 'multiple';
      return mapped;
    }
  }
  if (hasSubQuestions && options.length >= 2) {
    return 'matching';
  }
  if (hasFillAnswers && options.length === 0) {
    return 'fill_blank';
  }
  if (options.length >= 2) {
    return correctAnswers.length > 1 ? 'multiple' : 'single';
  }
  return 'short';
}

export function stripRedundantOptionPrefix(key: string, text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefixRegex = new RegExp(
    `^[（(]?${escapedKey}[)）.、．:：]\\s*`,
    'i'
  );
  return trimmed.replace(prefixRegex, '').trim();
}

export function normalizeOptions(raw: unknown): QuestionOption[] {
  if (!Array.isArray(raw)) return [];
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const result: QuestionOption[] = [];
  const seenKeys = new Set<string>();

  raw.forEach((item, idx) => {
    let key = '';
    let text = '';
    if (typeof item === 'string') {
      const match = item.trim().match(/^[（(]?([A-Za-z])[)）.、．:：\s]+([\s\S]+)$/);
      if (match) {
        key = match[1].toUpperCase();
        text = match[2].trim();
      } else {
        key = letters[idx] ?? String(idx + 1);
        text = item.trim();
      }
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const rawKey = typeof rec.key === 'string' ? rec.key.trim().toUpperCase() : '';
      key = rawKey.replace(/[^A-Z0-9]/g, '').slice(0, 2) || (letters[idx] ?? String(idx + 1));
      text =
        typeof rec.text === 'string'
          ? rec.text.trim()
          : typeof rec.label === 'string'
          ? rec.label.trim()
          : '';
    }
    text = stripRedundantOptionPrefix(key, text);
    if (text && !seenKeys.has(key)) {
      seenKeys.add(key);
      result.push({ key, text });
    }
  });

  return result;
}

export function normalizeCorrectAnswers(
  raw: unknown,
  options: QuestionOption[],
  type: QuestionType
): string[] {
  if (
    type === 'fill_blank' ||
    type === 'term' ||
    type === 'short' ||
    type === 'case'
  ) {
    return [];
  }
  const validKeys = new Set(options.map((o) => o.key.toUpperCase()));
  const extracted: string[] = [];

  const pushToken = (str: string) => {
    const upper = str.trim().toUpperCase();
    if (!upper) return;
    const matches = upper.match(/[A-Z]/g);
    if (matches) {
      for (const m of matches) {
        if (validKeys.size === 0 || validKeys.has(m)) {
          if (!extracted.includes(m)) extracted.push(m);
        }
      }
    }
  };

  if (type === 'matching') {
    // Preserve exact order and allow repeated shared option keys (e.g. ['C', 'B', 'C'])
    const ordered: string[] = [];
    const pushOrdered = (str: string) => {
      const upper = str.trim().toUpperCase();
      if (!upper) return;
      const matches = upper.match(/[A-Z]/g);
      if (matches) {
        for (const m of matches) {
          if (validKeys.size === 0 || validKeys.has(m)) {
            ordered.push(m);
          }
        }
      }
    };
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string') pushOrdered(item);
      }
    } else if (typeof raw === 'string') {
      pushOrdered(raw);
    }
    return ordered;
  }

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') pushToken(item);
    }
  } else if (typeof raw === 'string') {
    pushToken(raw);
  }

  if (type === 'single' && extracted.length > 1) {
    return [extracted[0]];
  }
  return extracted.sort();
}

function escapeRawControlCharsInJsonStrings(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function recoverTruncatedJsonArray(text: string): unknown[] | null {
  const startIdx = text.indexOf('[');
  if (startIdx === -1) return null;

  let inString = false;
  let escaped = false;
  let objectDepth = 0;
  let lastCompleteObjectEnd = -1;

  for (let i = startIdx + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      objectDepth += 1;
    } else if (ch === '}') {
      if (objectDepth > 0) {
        objectDepth -= 1;
        if (objectDepth === 0) {
          lastCompleteObjectEnd = i;
        }
      }
    }
  }

  if (lastCompleteObjectEnd === -1) return null;
  const candidate = `${text.slice(startIdx, lastCompleteObjectEnd + 1)}]`.replace(
    /,\s*([}\]])/g,
    '$1'
  );
  try {
    const parsed = JSON.parse(candidate) as unknown;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function tryParseJsonArray(rawText: string): unknown[] {
  // Strip <think>...</think> reasoning blocks before JSON extraction
  let cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  // Extract fenced ```json ... ``` content anywhere in the response if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  const tryLoad = (candidate: string): unknown[] | null => {
    const attempts = [
      candidate,
      candidate.replace(/,\s*([}\]])/g, '$1'),
      escapeRawControlCharsInJsonStrings(candidate).replace(/,\s*([}\]])/g, '$1'),
    ];
    for (const attempt of attempts) {
      try {
        const parsed = JSON.parse(attempt) as unknown;
        if (Array.isArray(parsed)) return parsed;
        if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          if (Array.isArray(obj.questions)) return obj.questions;
          if (Array.isArray(obj.items)) return obj.items;
          if (Array.isArray(obj.data)) return obj.data;
          if (Array.isArray(obj.list)) return obj.list;
          if (Array.isArray(obj.results)) return obj.results;
        }
      } catch {
        // Continue to next normalization attempt
      }
    }
    return null;
  };

  const direct = tryLoad(cleaned);
  if (direct) return direct;

  // Locate outermost [ ... ] array segment
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const slice = cleaned.slice(firstBracket, lastBracket + 1);
    const parsedSlice = tryLoad(slice);
    if (parsedSlice) return parsedSlice;
  }

  // Salvage complete objects if model output was truncated mid-way
  const salvaged =
    recoverTruncatedJsonArray(cleaned) ??
    recoverTruncatedJsonArray(escapeRawControlCharsInJsonStrings(cleaned));
  if (salvaged) return salvaged;

  throw new Error(
    'AI 返回内容未能解析为有效题目 JSON（可能图片文字过小或输出被截断），请重试该分段或更换清晰截图。'
  );
}

/**
 * Cleans and normalizes raw AI output into strictly typed ParsedDraftQuestion items.
 * Never injects placeholder options like "选项 A / 选项 B" when options are missing.
 */
export function parseAiQuestionsResponse(
  rawText: string,
  fixedChapter = ''
): ParsedDraftQuestion[] {
  const arr = tryParseJsonArray(rawText);
  const drafts: ParsedDraftQuestion[] = [];
  const cleanFixedChapter = fixedChapter.trim();

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawStem =
      typeof rec.stem === 'string'
        ? rec.stem.trim()
        : typeof rec.question === 'string'
        ? rec.question.trim()
        : '';
    if (!rawStem) continue;

    // Extract optional original question number for trailing answer-key binding
    let sourceNumber: number | undefined;
    if (typeof rec.sourceNumber === 'number' && Number.isFinite(rec.sourceNumber)) {
      const n = Math.floor(rec.sourceNumber);
      if (n >= 1 && n <= 9999) sourceNumber = n;
    } else if (typeof rec.sourceNumber === 'string' && /^\d{1,4}$/.test(rec.sourceNumber.trim())) {
      sourceNumber = Number(rec.sourceNumber.trim());
    } else {
      const leadNumMatch = rawStem.match(/^(?:第\s*(\d{1,4})\s*题|[（(]?(\d{1,4})[)）.、．])\s*/);
      if (leadNumMatch) {
        const parsedLead = Number(leadNumMatch[1] ?? leadNumMatch[2]);
        if (parsedLead >= 1 && parsedLead <= 9999) sourceNumber = parsedLead;
      }
    }

    const stem = rawStem
      .replace(/^(?:第\s*\d{1,4}\s*题\s*[:：]?|[（(]?\d{1,4}[)）.、．]\s*)/, '')
      .trim() || rawStem;

    const options = normalizeOptions(rec.options);
    const prelimSubQuestions = normalizeMatchingSubQuestionsRaw(
      rec.subQuestions,
      options
    );
    const prelimCorrect = normalizeCorrectAnswers(
      rec.correctAnswers ?? rec.answer,
      options,
      prelimSubQuestions.length > 0 ? 'matching' : 'multiple'
    );
    const hasRawFillAnswers =
      Array.isArray(rec.answers) && rec.answers.length > 0;
    const type = normalizeType(
      rec.type,
      options,
      prelimCorrect,
      hasRawFillAnswers,
      prelimSubQuestions.length > 0
    );
    const isObjective = type === 'single' || type === 'multiple';
    const isMatching = type === 'matching';
    const isFillBlank = type === 'fill_blank';
    const finalOptions = isObjective || isMatching ? options : [];
    const fallbackMatchingAnswers = isMatching
      ? normalizeCorrectAnswers(
          rec.correctAnswers ?? rec.answer,
          finalOptions,
          'matching'
        )
      : [];
    const subQuestions = isMatching
      ? normalizeMatchingSubQuestionsRaw(
          rec.subQuestions,
          finalOptions,
          fallbackMatchingAnswers
        )
      : undefined;
    const correctAnswers = isMatching
      ? subQuestions && subQuestions.length > 0
        ? subQuestions.map((sq) => sq.answer)
        : fallbackMatchingAnswers
      : normalizeCorrectAnswers(
          rec.correctAnswers ?? rec.answer,
          finalOptions,
          type
        );
    const fillAnswers = isFillBlank
      ? normalizeFillBlankAnswersRaw(
          rec.answers ?? rec.blanks,
          stem,
          typeof rec.answerSummary === 'string'
            ? rec.answerSummary
            : typeof rec.answer === 'string'
            ? rec.answer
            : ''
        )
      : undefined;

    const chapterLabel =
      cleanFixedChapter ||
      (typeof rec.chapterLabel === 'string' && rec.chapterLabel.trim()
        ? rec.chapterLabel.trim().slice(0, 48)
        : typeof rec.chapter === 'string' && rec.chapter.trim()
        ? rec.chapter.trim().slice(0, 48)
        : '综合练习');

    let answerSummary =
      typeof rec.answerSummary === 'string' ? rec.answerSummary.trim() : '';
    if (answerSummary === '待补充参考答案') answerSummary = '';
    if (!answerSummary) {
      if (isMatching && subQuestions && subQuestions.length > 0) {
        answerSummary = formatMatchingAnswerSummary(subQuestions);
      } else if (isObjective && correctAnswers.length > 0) {
        if (correctAnswers.length === 1) {
          const matched = finalOptions.find((o) => o.key === correctAnswers[0]);
          answerSummary = matched
            ? `${matched.key}. ${matched.text}`
            : correctAnswers[0];
        } else {
          answerSummary = correctAnswers.join('、');
        }
      } else if (isFillBlank && fillAnswers && fillAnswers.length > 0) {
        answerSummary = formatFillBlankSummary(fillAnswers);
      } else if (typeof rec.answer === 'string' && rec.answer.trim()) {
        answerSummary = rec.answer.trim();
      }
    }

    const explanation =
      typeof rec.explanation === 'string' ? rec.explanation.trim() : '';
    const keyPoint =
      typeof rec.keyPoint === 'string' && rec.keyPoint.trim()
        ? rec.keyPoint.trim()
        : chapterLabel;
    const pitfall =
      typeof rec.pitfall === 'string' && rec.pitfall.trim()
        ? rec.pitfall.trim()
        : undefined;
    const aiCompleted = Boolean(rec.aiCompleted);

    drafts.push({
      id: makeId('draft'),
      type,
      chapterLabel,
      stem,
      options: finalOptions,
      ...(subQuestions ? { subQuestions } : {}),
      correctAnswers,
      answers: fillAnswers,
      answerSummary,
      explanation,
      keyPoint,
      pitfall,
      ...(aiCompleted ? { aiCompleted: true } : {}),
      ...(sourceNumber ? { sourceNumber } : {}),
    });
  }

  return drafts;
}

export function normalizeStemForDedupe(stem: string): string {
  return (stem ?? '')
    .replace(/^(?:第\s*\d{1,4}\s*题\s*[:：]?|[（(]?\d{1,4}[)）.、．]\s*)/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function deduplicateDraftsByStem(
  drafts: ParsedDraftQuestion[],
  existingStems: string[] = []
): { unique: ParsedDraftQuestion[]; duplicateCount: number } {
  const seen = new Set(existingStems.map(normalizeStemForDedupe).filter(Boolean));
  const unique: ParsedDraftQuestion[] = [];
  let duplicateCount = 0;

  for (const d of drafts) {
    const key = normalizeStemForDedupe(d.stem);
    if (key && seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    if (key) seen.add(key);
    unique.push(d);
  }

  return { unique, duplicateCount };
}

function buildChaptersAndQuestions(
  drafts: ParsedDraftQuestion[],
  existingChapters: ChapterInfo[] = [],
  startOrder = 1,
  sourceSlideOverride = 'AI 智能导题'
): { chapters: ChapterInfo[]; questions: Question[] } {
  const chapters = existingChapters.map((c) => ({ ...c }));
  const chapterByTitle = new Map<string, ChapterInfo>();
  for (const c of chapters) {
    chapterByTitle.set(c.title.trim(), c);
    chapterByTitle.set(c.shortTitle.trim(), c);
  }

  const getOrCreateChapter = (label: string): ChapterInfo => {
    const clean = label.trim() || '综合练习';
    const found = chapterByTitle.get(clean);
    if (found) return found;

    const idx = chapters.length + 1;
    const shortTitle = clean.length > 12 ? `${clean.slice(0, 12)}…` : clean;
    const ch: ChapterInfo = {
      id: makeId(`ch${idx}`),
      number: `第${idx}节`,
      title: clean,
      shortTitle,
      sourceFile: sourceSlideOverride,
    };
    chapters.push(ch);
    chapterByTitle.set(clean, ch);
    return ch;
  };

  const questions: Question[] = drafts.map((d, index) => {
    const ch = getOrCreateChapter(d.chapterLabel);
    const isObjective = d.type === 'single' || d.type === 'multiple';
    const isMatching = d.type === 'matching';
    const isFillBlank = d.type === 'fill_blank';
    const normalizedFillAnswers = isFillBlank
      ? normalizeFillBlankAnswersRaw(d.answers, d.stem, d.answerSummary)
      : undefined;
    const normalizedSubQuestions = isMatching
      ? normalizeMatchingSubQuestionsRaw(d.subQuestions, d.options, d.correctAnswers)
      : undefined;
    const finalCorrectAnswers = isMatching
      ? (normalizedSubQuestions ?? []).map((sq) => sq.answer)
      : isObjective
      ? d.correctAnswers
      : [];
    return {
      id: makeId(`q${startOrder + index}`),
      order: startOrder + index,
      chapterId: ch.id,
      chapterLabel: ch.title,
      type: d.type,
      stem: d.stem.trim(),
      options: isObjective || isMatching ? d.options : undefined,
      subQuestions:
        isMatching && normalizedSubQuestions && normalizedSubQuestions.length > 0
          ? normalizedSubQuestions
          : undefined,
      correctAnswers: finalCorrectAnswers,
      answers: normalizedFillAnswers,
      answerSummary:
        d.answerSummary.trim() ||
        (isMatching && normalizedSubQuestions && normalizedSubQuestions.length > 0
          ? formatMatchingAnswerSummary(normalizedSubQuestions)
          : normalizedFillAnswers
          ? formatFillBlankSummary(normalizedFillAnswers)
          : '待补充参考答案'),
      explanation: d.explanation.trim() || '暂未提供详细解析，可点击右下角 AI 助教生成详解。',
      keyPoint: d.keyPoint.trim() || ch.title,
      pitfall: d.pitfall?.trim() || undefined,
      sourceSlide:
        d.sourceSlide !== undefined ? d.sourceSlide.trim() : sourceSlideOverride,
    };
  });

  return { chapters, questions };
}

export function buildTempQuestionsFromDrafts(
  drafts: ParsedDraftQuestion[],
  sourceSlide = 'AI生成 · 靶向出题'
): Question[] {
  return buildChaptersAndQuestions(drafts, [], 1, sourceSlide).questions;
}

export function buildBankFromDrafts(
  name: string,
  drafts: ParsedDraftQuestion[],
  description?: string,
  sourceSlideOverride = 'AI 智能导题'
): QuestionBank {
  const now = Date.now();
  const { chapters, questions } = buildChaptersAndQuestions(
    drafts,
    [],
    1,
    sourceSlideOverride
  );
  return {
    id: makeId('bank'),
    name: name.trim() || `自定义题库 ${new Date(now).toLocaleDateString()}`,
    description: description?.trim() || `${sourceSlideOverride}（共 ${questions.length} 题）`,
    isBuiltin: false,
    createdAt: now,
    updatedAt: now,
    chapters,
    questions,
  };
}

export function appendDraftsToBank(
  bank: QuestionBank,
  drafts: ParsedDraftQuestion[],
  sourceSlideOverride = 'AI 智能导题'
): QuestionBank {
  const nextStart = bank.questions.length + 1;
  const { chapters, questions: added } = buildChaptersAndQuestions(
    drafts,
    bank.chapters,
    nextStart,
    sourceSlideOverride
  );
  return {
    ...bank,
    updatedAt: Date.now(),
    chapters,
    questions: [...bank.questions, ...added],
  };
}

/**
 * Triggers a client-side JSON file download for local backup / sharing.
 */
export function exportBankToJson(bank: QuestionBank): void {
  const payload = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    bank: {
      ...bank,
      isBuiltin: false,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFileName = bank.name
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .slice(0, 48);
  a.href = url;
  a.download = `${safeFileName || 'question-bank'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Parses and validates an imported JSON backup file into a safe QuestionBank object.
 */
export function parseImportedBankJson(rawJson: string): QuestionBank {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSON 文件格式错误，请确认选择的是有效的题库备份文件。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('题库备份数据结构无效。');
  }

  const root = parsed as Record<string, unknown>;
  const candidate =
    root.bank && typeof root.bank === 'object'
      ? (root.bank as Record<string, unknown>)
      : root;

  const rawQuestions = Array.isArray(candidate.questions)
    ? candidate.questions
    : null;
  if (!rawQuestions || rawQuestions.length === 0) {
    throw new Error('备份文件中未找到有效的题目列表（questions）。');
  }

  const drafts: ParsedDraftQuestion[] = [];
  for (const item of rawQuestions) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const stem = typeof rec.stem === 'string' ? rec.stem.trim() : '';
    if (!stem) continue;
    const options = normalizeOptions(rec.options);
    const prelimSubs = normalizeMatchingSubQuestionsRaw(rec.subQuestions, options);
    const prelimCorrect = normalizeCorrectAnswers(
      rec.correctAnswers,
      options,
      prelimSubs.length > 0 ? 'matching' : 'multiple'
    );
    const hasRawFillAnswers =
      Array.isArray(rec.answers) && rec.answers.length > 0;
    const type: QuestionType =
      typeof rec.type === 'string' && VALID_TYPES.includes(rec.type as QuestionType)
        ? (rec.type as QuestionType)
        : normalizeType(
            rec.type,
            options,
            prelimCorrect,
            hasRawFillAnswers,
            prelimSubs.length > 0
          );
    const isObjective = type === 'single' || type === 'multiple';
    const isMatching = type === 'matching';
    const isFillBlank = type === 'fill_blank';
    const fallbackMatchingAnswers = isMatching
      ? normalizeCorrectAnswers(rec.correctAnswers, options, 'matching')
      : [];
    const subQuestions = isMatching
      ? normalizeMatchingSubQuestionsRaw(
          rec.subQuestions,
          options,
          fallbackMatchingAnswers
        )
      : undefined;
    const correctAnswers = isMatching
      ? subQuestions && subQuestions.length > 0
        ? subQuestions.map((sq) => sq.answer)
        : fallbackMatchingAnswers
      : normalizeCorrectAnswers(rec.correctAnswers, options, type);
    const fillAnswers = isFillBlank
      ? normalizeFillBlankAnswersRaw(
          rec.answers ?? rec.blanks,
          stem,
          typeof rec.answerSummary === 'string' ? rec.answerSummary : ''
        )
      : undefined;

    drafts.push({
      id: makeId('imp'),
      type,
      chapterLabel:
        typeof rec.chapterLabel === 'string' && rec.chapterLabel.trim()
          ? rec.chapterLabel.trim()
          : '综合练习',
      stem,
      options: isObjective || isMatching ? options : [],
      ...(subQuestions ? { subQuestions } : {}),
      correctAnswers,
      answers: fillAnswers,
      answerSummary:
        typeof rec.answerSummary === 'string' && rec.answerSummary.trim()
          ? rec.answerSummary.trim()
          : isMatching && subQuestions && subQuestions.length > 0
          ? formatMatchingAnswerSummary(subQuestions)
          : isFillBlank && fillAnswers
          ? formatFillBlankSummary(fillAnswers)
          : correctAnswers.join('、') || '待补充参考答案',
      explanation:
        typeof rec.explanation === 'string' ? rec.explanation.trim() : '',
      keyPoint:
        typeof rec.keyPoint === 'string' && rec.keyPoint.trim()
          ? rec.keyPoint.trim()
          : '核心考点',
      pitfall:
        typeof rec.pitfall === 'string' && rec.pitfall.trim()
          ? rec.pitfall.trim()
          : undefined,
    });
  }

  if (drafts.length === 0) {
    throw new Error('备份文件中没有可恢复的有效题目。');
  }

  const name =
    typeof candidate.name === 'string' && candidate.name.trim()
      ? candidate.name.trim().slice(0, 60)
      : '导入的题库';
  const description =
    typeof candidate.description === 'string'
      ? candidate.description.trim()
      : undefined;

  return buildBankFromDrafts(name, drafts, description);
}

function normalizeQuestionDedupeKey(q: Question): string {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const optionsSig = (q.options ?? [])
    .map((o) => `${o.key.trim().toUpperCase()}:${norm(o.text)}`)
    .join('|');
  const subSig = (q.subQuestions ?? [])
    .map((sq) => `${norm(sq.stem)}=${sq.answer.trim().toUpperCase()}`)
    .join('|');
  const correctSig =
    q.type === 'matching'
      ? q.correctAnswers.map((c) => c.trim().toUpperCase()).join(',')
      : [...q.correctAnswers]
          .map((c) => c.trim().toUpperCase())
          .sort()
          .join(',');
  const fillSig = (q.answers ?? [])
    .map((syns) => syns.map(norm).sort().join('/'))
    .join(';');
  const summarySig =
    q.type === 'term' || q.type === 'short' || q.type === 'case'
      ? norm(q.answerSummary)
      : '';
  return `${q.type}::${norm(q.stem)}::${optionsSig}::${subSig}::${correctSig}::${fillSig}::${summarySig}`;
}

export interface MergeBanksOptions {
  sourceBanks: QuestionBank[];
  targetMode: 'new' | 'existing';
  newBankName?: string;
  targetBank?: QuestionBank | null;
  deduplicate?: boolean;
}

export interface MergeBanksResult {
  mergedBank: QuestionBank;
  totalInputCount: number;
  removedDuplicateCount: number;
}

/**
 * Merges 2+ question banks into a brand-new bank or an existing target bank.
 * Resolves question/chapter ID conflicts cleanly and optionally removes exact duplicate questions.
 */
export function mergeQuestionBanks(
  options: MergeBanksOptions
): MergeBanksResult {
  const {
    sourceBanks,
    targetMode,
    newBankName,
    targetBank,
    deduplicate = true,
  } = options;

  const uniqueSources: QuestionBank[] = [];
  const seenBankIds = new Set<string>();

  if (targetMode === 'existing' && targetBank) {
    uniqueSources.push(targetBank);
    seenBankIds.add(targetBank.id);
  }
  for (const bank of sourceBanks) {
    if (!seenBankIds.has(bank.id)) {
      seenBankIds.add(bank.id);
      uniqueSources.push(bank);
    }
  }

  if (uniqueSources.length < 2) {
    throw new Error('请至少选择 2 个不同的题库进行合并。');
  }

  const now = Date.now();
  const chapters: ChapterInfo[] = [];
  const chapterByTitle = new Map<string, ChapterInfo>();
  const usedChapterIds = new Set<string>();
  const usedQuestionIds = new Set<string>();
  const seenSignatures = new Set<string>();

  const registerChapter = (
    preferredTitle: string,
    template?: ChapterInfo,
    preserveId = false
  ): ChapterInfo => {
    const cleanTitle = (preferredTitle || template?.title || '综合练习').trim();
    const existing = chapterByTitle.get(cleanTitle);
    if (existing) return existing;

    const idx = chapters.length + 1;
    let id =
      preserveId && template?.id && !usedChapterIds.has(template.id)
        ? template.id
        : makeId(`mch${idx}`);
    while (usedChapterIds.has(id)) {
      id = makeId(`mch${idx}`);
    }
    usedChapterIds.add(id);

    const shortTitle =
      template?.shortTitle?.trim() ||
      (cleanTitle.length > 12 ? `${cleanTitle.slice(0, 12)}…` : cleanTitle);

    const ch: ChapterInfo = {
      id,
      number: template?.number?.trim() || `第${idx}章`,
      title: cleanTitle,
      shortTitle,
      sourceFile: template?.sourceFile?.trim() || '合并题库',
    };
    chapters.push(ch);
    chapterByTitle.set(cleanTitle, ch);
    return ch;
  };

  const mergedQuestions: Question[] = [];
  let totalInputCount = 0;
  let removedDuplicateCount = 0;

  uniqueSources.forEach((bank, bankIdx) => {
    const preserveIds =
      targetMode === 'existing' && Boolean(targetBank) && bankIdx === 0;
    const bankChapterMap = new Map(bank.chapters.map((c) => [c.id, c]));

    for (const q of bank.questions) {
      totalInputCount += 1;
      const sig = normalizeQuestionDedupeKey(q);
      if (deduplicate && seenSignatures.has(sig)) {
        removedDuplicateCount += 1;
        continue;
      }
      seenSignatures.add(sig);

      const srcCh = bankChapterMap.get(q.chapterId);
      const targetCh = registerChapter(
        q.chapterLabel || srcCh?.title || bank.name,
        srcCh,
        preserveIds
      );

      let nextId =
        preserveIds && !usedQuestionIds.has(q.id)
          ? q.id
          : makeId(`mq${mergedQuestions.length + 1}`);
      while (usedQuestionIds.has(nextId)) {
        nextId = makeId(`mq${mergedQuestions.length + 1}`);
      }
      usedQuestionIds.add(nextId);

      mergedQuestions.push({
        ...q,
        id: nextId,
        order: mergedQuestions.length + 1,
        chapterId: targetCh.id,
        chapterLabel: targetCh.title,
        options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
        subQuestions: q.subQuestions
          ? q.subQuestions.map((sq) => ({ ...sq }))
          : undefined,
        correctAnswers: [...q.correctAnswers],
        answers: q.answers ? q.answers.map((syns) => [...syns]) : undefined,
      });
    }
  });

  if (mergedQuestions.length === 0) {
    throw new Error('所选题库中没有任何可合并的题目。');
  }

  const sourceNames = uniqueSources.map((b) => b.name).join(' + ');
  const isExistingTarget = targetMode === 'existing' && Boolean(targetBank);
  const mergedBank: QuestionBank = {
    id: isExistingTarget && targetBank ? targetBank.id : makeId('bank'),
    name:
      isExistingTarget && targetBank
        ? targetBank.name
        : newBankName?.trim().slice(0, 60) ||
          `合并题库（${uniqueSources.length}合1）`,
    description: `由「${sourceNames}」合并生成（共 ${mergedQuestions.length} 题）`,
    isBuiltin: false,
    createdAt: isExistingTarget && targetBank ? targetBank.createdAt : now,
    updatedAt: now,
    chapters,
    questions: mergedQuestions,
  };

  return {
    mergedBank,
    totalInputCount,
    removedDuplicateCount,
  };
}
