import { extractTextFromFile } from './importUtils';

export interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Raw base64 payload without data:... prefix, sent to /api/chat */
  base64: string;
  /** Medium-resolution preview URL for composer before sending */
  previewUrl: string;
  /** Tiny thumbnail data URL (~4-8 KB) for lightweight chat history persistence */
  thumbUrl: string;
  sizeKB: number;
}

export interface ChatFileAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  content: string;
  originalChars: number;
  truncated: boolean;
}

export const MAX_CHAT_IMAGES = 3;
export const MAX_CHAT_FILES = 3;
export const MAX_CHAT_FILE_CHARS_EACH = 8000;
export const MAX_CHAT_FILE_CHARS_TOTAL = 12000;
export const MAX_CHAT_FILE_BYTES = 8 * 1024 * 1024; // 8 MB

function makeAttachmentId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Compresses an uploaded or clipboard-pasted image via Canvas (long edge <= 1280px, JPEG 0.80)
 * and generates a tiny 160px thumbnail so chat history stays lightweight in localStorage.
 */
export async function compressChatImage(
  file: File | Blob,
  fallbackName = 'pasted-image.jpg'
): Promise<ChatImageAttachment> {
  const name =
    file instanceof File && file.name ? file.name : fallbackName;

  if (file.type && !file.type.startsWith('image/')) {
    throw new Error(`「${name}」不是有效的图片文件，请选择 JPG / PNG / WebP 图片。`);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('无法读取图片文件'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`图片「${name}」格式不受支持或已损坏`));
    el.src = dataUrl;
  });

  const maxEdge = 1280;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxEdge || height > maxEdge) {
    const ratio = Math.min(maxEdge / width, maxEdge / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器画布初始化失败');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let outputDataUrl = canvas.toDataURL('image/jpeg', 0.8);
  let mimeType: ChatImageAttachment['mimeType'] = 'image/jpeg';
  if (outputDataUrl.length > 1_400_000) {
    outputDataUrl = canvas.toDataURL('image/jpeg', 0.68);
  }
  if (!outputDataUrl.startsWith('data:image/jpeg;base64,')) {
    mimeType = 'image/png';
    outputDataUrl = canvas.toDataURL('image/png');
  }

  // Generate tiny thumbnail (max edge 160px, JPEG 0.65) for chat message persistence
  const thumbMax = 160;
  let tw = width;
  let th = height;
  if (tw > thumbMax || th > thumbMax) {
    const tr = Math.min(thumbMax / tw, thumbMax / th);
    tw = Math.max(1, Math.round(tw * tr));
    th = Math.max(1, Math.round(th * tr));
  }
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  const thumbCtx = thumbCanvas.getContext('2d');
  let thumbUrl = outputDataUrl;
  if (thumbCtx) {
    thumbCtx.fillStyle = '#ffffff';
    thumbCtx.fillRect(0, 0, tw, th);
    thumbCtx.drawImage(img, 0, 0, tw, th);
    thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);
  }

  const commaIdx = outputDataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? outputDataUrl.slice(commaIdx + 1) : '';
  const sizeKB = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

  return {
    id: makeAttachmentId('cimg'),
    name,
    mimeType,
    base64,
    previewUrl: outputDataUrl,
    thumbUrl,
    sizeKB,
  };
}

/**
 * Extracts text client-side from .txt, .md, .json, .csv, or .docx files for AI Q&A.
 */
export async function readChatTextFile(
  file: File,
  maxChars = MAX_CHAT_FILE_CHARS_EACH
): Promise<ChatFileAttachment> {
  const lower = file.name.toLowerCase();
  if (file.size > MAX_CHAT_FILE_BYTES) {
    throw new Error(`文件「${file.name}」超过 8 MB 限制，请拆分或复制核心段落后上传。`);
  }

  let rawText = '';
  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.json')
  ) {
    rawText = (await file.text()).replace(/\r\n/g, '\n').trim();
  } else if (lower.endsWith('.docx')) {
    rawText = await extractTextFromFile(file);
  } else {
    throw new Error(
      `暂不支持「${file.name}」的格式。当前支持 .txt、.md、.json、.csv、.docx 文档（图片/题目截图请选「上传图片」）。`
    );
  }

  if (!rawText) {
    throw new Error(`文件「${file.name}」中未读取到有效文本内容。`);
  }

  const originalChars = rawText.length;
  const truncated = originalChars > maxChars;
  const content = truncated ? rawText.slice(0, maxChars) : rawText;

  return {
    id: makeAttachmentId('cfile'),
    name: file.name,
    sizeBytes: file.size,
    content,
    originalChars,
    truncated,
  };
}

/**
 * Builds a structured text prompt combining user input and extracted file contents,
 * respecting a total character budget across all attached files.
 */
export function buildPromptWithFileAttachments(
  userQuestion: string,
  files: ChatFileAttachment[],
  hasImages: boolean
): {
  modelText: string;
  displayText: string;
  anyTruncated: boolean;
  sentFileChars: number;
} {
  const cleanQuestion = userQuestion.trim();
  const defaultQuestion =
    hasImages && files.length > 0
      ? '请结合我上传的图片与文档资料，为我梳理核心考点并解答其中问题。'
      : hasImages
      ? '请帮我识别并解析附图中的医学题目、图表或知识点，给出清晰思路与关键结论。'
      : '请阅读我上传的资料文件，帮我梳理核心医学知识点、易错点或解答其中题目。';

  const displayText = cleanQuestion || defaultQuestion;

  if (files.length === 0) {
    return {
      modelText: displayText,
      displayText,
      anyTruncated: false,
      sentFileChars: 0,
    };
  }

  let remainingBudget = MAX_CHAT_FILE_CHARS_TOTAL;
  let anyTruncated = false;
  let sentFileChars = 0;
  const sections: string[] = [];

  for (const f of files) {
    if (remainingBudget <= 200) {
      anyTruncated = true;
      sections.push(`【附件文件：${f.name}】（因总字数超限已省略）`);
      continue;
    }
    const snippet = f.content.slice(0, remainingBudget);
    const wasCut = f.truncated || snippet.length < f.content.length;
    if (wasCut) anyTruncated = true;
    remainingBudget -= snippet.length;
    sentFileChars += snippet.length;

    sections.push(
      `【附件文件：${f.name}${wasCut ? '（已截取前段）' : ''}】\n\`\`\`\n${snippet}\n\`\`\``
    );
  }

  const modelText = `${displayText}\n\n以下是用户附加的本地参考资料内容，请结合资料作答：\n\n${sections.join(
    '\n\n'
  )}`;

  return {
    modelText,
    displayText,
    anyTruncated,
    sentFileChars,
  };
}
