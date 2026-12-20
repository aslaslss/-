import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ImageAttachment } from '../types/quiz';
import { compressImageFile } from './importUtils';

// Configure local bundled worker (strictly zero external CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
  totalChars: number;
  avgCharsPerPage: number;
  isLikelyScanned: boolean;
}

const SCANNED_AVG_CHAR_THRESHOLD = 15;
export const MAX_PDF_RENDER_PAGES_PER_BATCH = 10;

/**
 * Pure client-side text extraction for .pdf files via pdfjs-dist.
 * Detects likely scanned PDFs when average non-whitespace chars per page < 15.
 */
export async function extractTextFromPdfFile(
  file: File
): Promise<PdfExtractionResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });

  const pdf = await loadingTask.promise;
  try {
    const pageCount = pdf.numPages;
    const pageChunks: string[] = [];
    let totalChars = 0;

    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';

      for (const rawItem of textContent.items) {
        if (!rawItem || typeof rawItem !== 'object' || !('str' in rawItem)) {
          continue;
        }
        const item = rawItem as { str: string; hasEOL?: boolean };
        const str = item.str ?? '';
        if (str) {
          currentLine += currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ')
            ? ` ${str}`
            : str;
        }
        if (item.hasEOL) {
          const trimmed = currentLine.trim();
          if (trimmed) lines.push(trimmed);
          currentLine = '';
        }
      }
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }

      const pageText = lines.join('\n').trim();
      const nonWhitespaceCount = pageText.replace(/\s+/g, '').length;
      totalChars += nonWhitespaceCount;

      if (pageText) {
        pageChunks.push(`【第 ${pageNum} 页】\n${pageText}`);
      }
    }

    const avgCharsPerPage = pageCount > 0 ? totalChars / pageCount : 0;
    const isLikelyScanned =
      pageCount > 0 && avgCharsPerPage < SCANNED_AVG_CHAR_THRESHOLD;

    return {
      text: pageChunks.join('\n\n').trim(),
      pageCount,
      totalChars,
      avgCharsPerPage,
      isLikelyScanned,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Renders chosen PDF page range onto an offscreen canvas and compresses each page
 * through compressImageFile so Vision Import receives standard ImageAttachment items.
 */
export async function renderPdfPagesToImages(
  file: File,
  startPage: number,
  endPage: number,
  onProgress?: (done: number, total: number) => void
): Promise<ImageAttachment[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });

  const pdf = await loadingTask.promise;
  try {
    const safeStart = Math.max(1, Math.min(pdf.numPages, Math.floor(startPage)));
    const safeEnd = Math.max(safeStart, Math.min(pdf.numPages, Math.floor(endPage)));
    const cappedEnd = Math.min(
      safeEnd,
      safeStart + MAX_PDF_RENDER_PAGES_PER_BATCH - 1
    );

    const total = cappedEnd - safeStart + 1;
    const attachments: ImageAttachment[] = [];
    const baseName = file.name.replace(/\.pdf$/i, '').trim() || 'PDF页面';

    for (let pageNum = safeStart; pageNum <= cappedEnd; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
      // Render crisp text around ~1600-1800px while preventing oversized canvases
      const scale = Math.min(2.2, Math.max(1.2, 1650 / maxDim));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('浏览器画布初始化失败，无法渲染 PDF 页面。');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error(`PDF 第 ${pageNum} 页导出图片失败。`));
          },
          'image/jpeg',
          0.9
        );
      });

      const imgFile = new File([blob], `${baseName}-第${pageNum}页.jpg`, {
        type: 'image/jpeg',
      });
      const compressed = await compressImageFile(
        imgFile,
        `${baseName}-第${pageNum}页.jpg`
      );
      attachments.push(compressed);
      onProgress?.(pageNum - safeStart + 1, total);

      // Release canvas backing memory promptly
      canvas.width = 0;
      canvas.height = 0;
    }

    return attachments;
  } finally {
    await loadingTask.destroy();
  }
}
