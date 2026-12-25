import { useState } from 'react';
import { Award, Check, Download, Sparkles } from 'lucide-react';
import type { BattleReportSnapshot, UiTheme } from '../types/quiz';
import { parseBattleReportText } from '../utils/chatHelpers';

interface BattleReportCardProps {
  rawText: string;
  snapshot: BattleReportSnapshot;
  theme: UiTheme;
  isStreaming: boolean;
}

const CANVAS_PALETTES: Record<
  UiTheme,
  {
    bgStart: string;
    bgEnd: string;
    cardBg: string;
    subtleBg: string;
    border: string;
    ink: string;
    ink2: string;
    ink3: string;
    brand: string;
    brandSoft: string;
    brandText: string;
  }
> = {
  academic: {
    bgStart: '#F0FDFA',
    bgEnd: '#F8FAFC',
    cardBg: '#FFFFFF',
    subtleBg: '#F1F5F9',
    border: '#CBD5E1',
    ink: '#0F172A',
    ink2: '#334155',
    ink3: '#64748B',
    brand: '#0F766E',
    brandSoft: '#CCFBF1',
    brandText: '#115E59',
  },
  sakura: {
    bgStart: '#FDF2F8',
    bgEnd: '#FFF7FA',
    cardBg: '#FFFFFF',
    subtleBg: '#FCEBF2',
    border: '#F4CCE0',
    ink: '#2D1826',
    ink2: '#59354D',
    ink3: '#875B78',
    brand: '#DB2777',
    brandSoft: '#FCE7F3',
    brandText: '#BE185D',
  },
  kuromi: {
    bgStart: '#14101F',
    bgEnd: '#251E38',
    cardBg: '#1E182E',
    subtleBg: '#2A2140',
    border: '#4C3D70',
    ink: '#F5F1FF',
    ink2: '#D8CEF0',
    ink3: '#A597C4',
    brand: '#9333EA',
    brandSoft: '#311F4D',
    brandText: '#F472B6',
  },
  midnight: {
    bgStart: '#121214',
    bgEnd: '#191A20',
    cardBg: '#1A1A1E',
    subtleBg: '#222228',
    border: '#2E2E36',
    ink: '#E5E6EB',
    ink2: '#B0B2BC',
    ink3: '#747785',
    brand: '#5B82F6',
    brandSoft: '#1C2333',
    brandText: '#8FB2FF',
  },
  butter: {
    bgStart: '#FFFBEA',
    bgEnd: '#FEF3C7',
    cardBg: '#FFFDF7',
    subtleBg: '#FEF3C7',
    border: '#F3D68A',
    ink: '#291D0E',
    ink2: '#5B4527',
    ink3: '#876B45',
    brand: '#CA8A04',
    brandSoft: '#FEF08A',
    brandText: '#92400E',
  },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const ch of trimmed) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function renderBattleReportPng(
  parsed: { title: string; commentary: string; signoff: string },
  snapshot: BattleReportSnapshot,
  theme: UiTheme
): Promise<string> {
  const palette = CANVAS_PALETTES[theme];
  const width = 760;
  const padding = 40;
  const contentWidth = width - padding * 2;

  // Pre-measure commentary height
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('画布初始化失败');
  mCtx.font = '24px "Plus Jakarta Sans", "Noto Sans SC", "PingFang SC", sans-serif';
  const bodyLines = wrapCanvasText(mCtx, parsed.commentary, contentWidth - 56);
  const bodyHeight = Math.max(120, bodyLines.length * 38 + 44);
  const height = 490 + bodyHeight;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布初始化失败');
  ctx.scale(scale, scale);

  // Outer background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bgStart);
  grad.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Main Card
  drawRoundedRect(ctx, 24, 24, width - 48, height - 48, 24);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Header kicker
  ctx.fillStyle = palette.brandText;
  ctx.font = '600 18px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  ctx.fillText(`医考精练 · 今日锐评战报`, padding + 8, 72);

  ctx.fillStyle = palette.ink3;
  ctx.font = '500 16px "IBM Plex Mono", monospace';
  const rightMeta = `${snapshot.dateLabel} · ${snapshot.bankName}`;
  const rightWidth = ctx.measureText(rightMeta).width;
  ctx.fillText(rightMeta, width - padding - 8 - rightWidth, 72);

  // Title banner
  drawRoundedRect(ctx, padding + 4, 96, contentWidth - 8, 92, 16);
  ctx.fillStyle = palette.brandSoft;
  ctx.fill();

  ctx.fillStyle = palette.brandText;
  ctx.font = '600 15px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  const subHeader = [
    snapshot.nickname ? `赐予「${snapshot.nickname}」的专属称号` : '今日专属战报称号',
    snapshot.equippedTitle ? `佩戴荣誉：「${snapshot.equippedTitle}」` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  ctx.fillText(subHeader, padding + 26, 126);

  ctx.fillStyle = palette.ink;
  ctx.font = '700 30px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  ctx.fillText(parsed.title, padding + 26, 166);

  // 4-metric strip
  const stats = [
    {
      label: '已练题数',
      value: `${snapshot.practicedCount}/${snapshot.totalQuestions}`,
    },
    { label: '总正确率', value: `${snapshot.accuracy}%` },
    { label: '活跃错题', value: `${snapshot.wrongActiveCount}` },
    { label: '当前连击', value: `${snapshot.streak}` },
  ];
  const gap = 12;
  const colW = (contentWidth - 8 - gap * 3) / 4;
  stats.forEach((st, idx) => {
    const x = padding + 4 + idx * (colW + gap);
    drawRoundedRect(ctx, x, 206, colW, 82, 14);
    ctx.fillStyle = palette.subtleBg;
    ctx.fill();

    ctx.fillStyle = idx === 1 ? palette.brandText : palette.ink;
    ctx.font = '700 24px "IBM Plex Mono", monospace';
    const valW = ctx.measureText(st.value).width;
    ctx.fillText(st.value, x + (colW - valW) / 2, 244);

    ctx.fillStyle = palette.ink3;
    ctx.font = '500 14px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
    const lblW = ctx.measureText(st.label).width;
    ctx.fillText(st.label, x + (colW - lblW) / 2, 272);
  });

  // Character attribution row
  const charRowY = 312;
  const avatarX = padding + 8;
  const avatarSize = 54;

  // Attempt to draw avatar safely (data URL or same-origin asset); fallback to initial circle
  let drewAvatar = false;
  if (snapshot.characterAvatar) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('avatar load error'));
        el.src = snapshot.characterAvatar;
      });
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        avatarX + avatarSize / 2,
        charRowY + avatarSize / 2,
        avatarSize / 2,
        0,
        Math.PI * 2
      );
      ctx.clip();
      ctx.drawImage(img, avatarX, charRowY, avatarSize, avatarSize);
      ctx.restore();
      drewAvatar = true;
    } catch {
      drewAvatar = false;
    }
  }

  if (!drewAvatar) {
    ctx.beginPath();
    ctx.arc(
      avatarX + avatarSize / 2,
      charRowY + avatarSize / 2,
      avatarSize / 2,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = palette.brand;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
    const initial = snapshot.characterName.slice(0, 1) || '伴';
    ctx.fillText(initial, avatarX + 16, charRowY + 35);
  }

  ctx.fillStyle = palette.ink;
  ctx.font = '700 20px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  ctx.fillText(
    `${snapshot.characterName} · ${snapshot.characterTitle}`,
    avatarX + avatarSize + 14,
    charRowY + 25
  );
  ctx.fillStyle = palette.brandText;
  ctx.font = '500 15px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  ctx.fillText(
    `♥ 亲密度 Lv.${snapshot.intimacyLevel} ${snapshot.intimacyTitle}`,
    avatarX + avatarSize + 14,
    charRowY + 49
  );

  // Commentary box
  const boxY = 382;
  drawRoundedRect(ctx, padding + 4, boxY, contentWidth - 8, bodyHeight, 16);
  ctx.fillStyle = palette.subtleBg;
  ctx.fill();

  ctx.fillStyle = palette.ink2;
  ctx.font = '24px "Plus Jakarta Sans", "Noto Sans SC", "PingFang SC", sans-serif';
  bodyLines.forEach((line, i) => {
    ctx.fillText(line, padding + 28, boxY + 40 + i * 38);
  });

  // Footer signoff
  const footY = boxY + bodyHeight + 36;
  ctx.fillStyle = palette.brandText;
  ctx.font = '600 18px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
  ctx.fillText(`“ ${parsed.signoff} ”`, padding + 8, footY);

  return canvas.toDataURL('image/png');
}

export function BattleReportCard({
  rawText,
  snapshot,
  theme,
  isStreaming,
}: BattleReportCardProps) {
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const parsed = parseBattleReportText(rawText);

  const handleExportPng = async () => {
    if (exporting || isStreaming) return;
    setExporting(true);
    try {
      const dataUrl = await renderBattleReportPng(parsed, snapshot, theme);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `医考精练战报-${snapshot.dateLabel}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setExported(true);
      window.setTimeout(() => setExported(false), 2500);
    } catch {
      // Ignore rare canvas errors
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="rounded-xl bg-surface border border-brand-border overflow-hidden shadow-xs space-y-3 p-3.5">
      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-3">
        <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
          <Award className="w-3.5 h-3.5" aria-hidden="true" />
          今日锐评战报
        </span>
        <span className="font-mono tabular-nums truncate">
          {snapshot.dateLabel} · {snapshot.bankName}
        </span>
      </div>

      {/* Title Banner */}
      <div className="px-3 py-2.5 rounded-lg bg-brand-soft border border-brand-border/60 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="text-[10px] font-medium text-brand-text">
            {snapshot.nickname ? `赐予「${snapshot.nickname}」的专属称号` : '今日专属战报称号'}
          </p>
          {snapshot.equippedTitle && (
            snapshot.isGoldTitle ? (
              <span className="gold-title-frame inline-flex">
                <span className="gold-title-inner px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                  ★ {snapshot.equippedTitle}
                </span>
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-star-text bg-star-bg border border-star-border px-2 py-0.5 rounded-full whitespace-nowrap">
                {snapshot.equippedTitle}
              </span>
            )
          )}
        </div>
        <p className="text-sm sm:text-base font-bold text-ink leading-snug">
          {parsed.title}
        </p>
      </div>

      {/* 4 Numeric Stats */}
      <div className="grid grid-cols-4 gap-1.5 text-center">
        <div className="py-1.5 px-1 rounded-lg bg-elevated border border-line-soft">
          <div className="text-xs font-bold font-mono text-ink tabular-nums">
            {snapshot.practicedCount}/{snapshot.totalQuestions}
          </div>
          <div className="text-[10px] text-ink-3">已练</div>
        </div>
        <div className="py-1.5 px-1 rounded-lg bg-elevated border border-line-soft">
          <div className="text-xs font-bold font-mono text-brand-text tabular-nums">
            {snapshot.accuracy}%
          </div>
          <div className="text-[10px] text-ink-3">正确率</div>
        </div>
        <div className="py-1.5 px-1 rounded-lg bg-elevated border border-line-soft">
          <div className="text-xs font-bold font-mono text-err-text tabular-nums">
            {snapshot.wrongActiveCount}
          </div>
          <div className="text-[10px] text-ink-3">错题</div>
        </div>
        <div className="py-1.5 px-1 rounded-lg bg-elevated border border-line-soft">
          <div className="text-xs font-bold font-mono text-ink tabular-nums">
            {snapshot.streak}
          </div>
          <div className="text-[10px] text-ink-3">连击</div>
        </div>
      </div>

      {/* Roast / Praise Body */}
      <div className="p-3 rounded-lg bg-elevated text-xs sm:text-[13px] text-ink-2 leading-6 whitespace-pre-line">
        {parsed.commentary}
      </div>

      {/* Signoff + Export PNG CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-line-soft">
        <span className="text-[11px] font-medium text-brand-text flex items-center gap-1 min-w-0 flex-1">
          <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{parsed.signoff}</span>
        </span>

        {!isStreaming && (
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportPng()}
            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {exported ? (
              <>
                <Check className="w-3 h-3" aria-hidden="true" />
                已保存 PNG
              </>
            ) : (
              <>
                <Download className="w-3 h-3" aria-hidden="true" />
                {exporting ? '生成中…' : '保存战报 PNG'}
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
