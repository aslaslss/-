import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Crown,
  Download,
  Heart,
  Loader2,
  Lock,
  MessageSquareHeart,
  RefreshCw,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  CharacterCard,
  CompanionPromptContext,
  CompanionStoreState,
  SavedTheaterRecord,
} from '../types/companion';
import type { AiProviderConfig, UiTheme } from '../types/quiz';
import {
  FALLBACK_MEDICAL_ASSISTANT,
  buildCompanionPromptContext,
  getCharacterBond,
  getIntimacyLevelInfo,
} from '../utils/companionStore';
import {
  buildDefaultLv5OathMessage,
  buildLv2RecognitionNote,
  generateOathSerialNo,
} from '../utils/achievements';
import { callAiSingleResponse } from '../utils/chatHelpers';

interface BondMemoirPanelProps {
  companionStore: CompanionStoreState;
  activeBankName: string;
  aiConfig: AiProviderConfig;
  theme: UiTheme;
  equippedTitle: string;
  onSelectCharacter: (charId: string) => void;
  onUpdateNicknameForChar: (charId: string, nickname: string) => void;
  onSaveTheaterRecord: (charId: string, record: SavedTheaterRecord) => void;
  onDeleteTheaterRecord: (charId: string, recordId: string) => void;
  onUpdateOathMessage: (charId: string, message: string) => void;
  onOpenCharacterManager: () => void;
}

interface OathPalette {
  bg: string;
  panel: string;
  border: string;
  gold: string;
  goldSoft: string;
  ink: string;
  inkMuted: string;
  accent: string;
}

const OATH_CANVAS_PALETTES: Record<UiTheme, OathPalette> = {
  academic: {
    bg: '#F8FAFC',
    panel: '#FFFFFF',
    border: '#CBD5E1',
    gold: '#D97706',
    goldSoft: '#FEF3C7',
    ink: '#0F172A',
    inkMuted: '#475569',
    accent: '#0F766E',
  },
  sakura: {
    bg: '#FFF8FA',
    panel: '#FFFFFF',
    border: '#F9D4E1',
    gold: '#D97706',
    goldSoft: '#FEF3C7',
    ink: '#3F2334',
    inkMuted: '#7A5468',
    accent: '#E11D67',
  },
  kuromi: {
    bg: '#110E1A',
    panel: '#1C1729',
    border: '#3E3359',
    gold: '#FBBF24',
    goldSoft: '#352A1B',
    ink: '#F8F5FF',
    inkMuted: '#B8ACC9',
    accent: '#C084FC',
  },
  midnight: {
    bg: '#090B10',
    panel: '#11141C',
    border: '#252C3D',
    gold: '#F59E0B',
    goldSoft: '#252014',
    ink: '#F1F5F9',
    inkMuted: '#94A3B8',
    accent: '#38BDF8',
  },
  butter: {
    bg: '#FFFBEA',
    panel: '#FFFDF7',
    border: '#F3D68A',
    gold: '#CA8A04',
    goldSoft: '#FEF08A',
    ink: '#291D0E',
    inkMuted: '#6B5232',
    accent: '#B45309',
  },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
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
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function BondMemoirPanel({
  companionStore,
  activeBankName,
  aiConfig,
  theme,
  equippedTitle,
  onSelectCharacter,
  onUpdateNicknameForChar,
  onSaveTheaterRecord,
  onDeleteTheaterRecord,
  onUpdateOathMessage,
  onOpenCharacterManager,
}: BondMemoirPanelProps) {
  const [selectedCharId, setSelectedCharId] = useState(
    companionStore.activeCharacterId
  );

  // Keep selectedCharId valid if a character was deleted or switched externally
  useEffect(() => {
    const exists = companionStore.characters.some(
      (c) => c.id === selectedCharId
    );
    if (!exists) {
      setSelectedCharId(companionStore.activeCharacterId);
    }
  }, [companionStore.characters, companionStore.activeCharacterId, selectedCharId]);

  const inspectedChar: CharacterCard = useMemo(
    () =>
      companionStore.characters.find((c) => c.id === selectedCharId) ??
      companionStore.characters[0] ??
      FALLBACK_MEDICAL_ASSISTANT,
    [companionStore.characters, selectedCharId]
  );

  const inspectedBond = useMemo(
    () => getCharacterBond(companionStore, inspectedChar.id),
    [companionStore, inspectedChar.id]
  );

  const levelInfo = useMemo(
    () => getIntimacyLevelInfo(inspectedBond.exp),
    [inspectedBond.exp]
  );

  // Build prompt context strictly for the inspected character
  const inspectedPromptContext: CompanionPromptContext = useMemo(() => {
    const virtualStore: CompanionStoreState = {
      ...companionStore,
      activeCharacterId: inspectedChar.id,
    };
    return buildCompanionPromptContext(virtualStore, 0);
  }, [companionStore, inspectedChar.id]);

  // Lv.3 Nickname state (strictly per-character)
  const [nickDraft, setNickDraft] = useState(inspectedBond.nickname);
  const [nickSaved, setNickSaved] = useState(false);

  useEffect(() => {
    setNickDraft(inspectedBond.nickname);
    setNickSaved(false);
  }, [inspectedChar.id, inspectedBond.nickname]);

  // Lv.4 Secret Bond Theater state
  const [theaterActive, setTheaterActive] = useState(false);
  const [theaterTurns, setTheaterTurns] = useState<
    Array<{ role: 'user' | 'model'; text: string }>
  >([]);
  const [theaterInput, setTheaterInput] = useState('');
  const [theaterLoading, setTheaterLoading] = useState(false);
  const [theaterError, setTheaterError] = useState('');
  const [theaterSavedFlag, setTheaterSavedFlag] = useState(false);
  const theaterAbortRef = useRef<AbortController | null>(null);

  // Reset active theater session when switching inspected character
  useEffect(() => {
    theaterAbortRef.current?.abort();
    setTheaterActive(false);
    setTheaterTurns([]);
    setTheaterInput('');
    setTheaterLoading(false);
    setTheaterError('');
    setTheaterSavedFlag(false);
  }, [inspectedChar.id]);

  // Lv.5 Oath Card AI rewrite & PNG download state
  const [rewritingOath, setRewritingOath] = useState(false);
  const [oathError, setOathError] = useState('');
  const [exportingOath, setExportingOath] = useState(false);

  const lv2NoteText =
    inspectedBond.lv2Note?.text ?? buildLv2RecognitionNote(inspectedChar);
  const oathCard = inspectedBond.oathCard ?? {
    serialNo: generateOathSerialNo(inspectedChar.id),
    unlockedAt: Date.now(),
    message: buildDefaultLv5OathMessage(inspectedChar, inspectedBond.nickname),
  };

  const handleSaveNickname = () => {
    onUpdateNicknameForChar(inspectedChar.id, nickDraft.trim().slice(0, 16));
    setNickSaved(true);
    window.setTimeout(() => setNickSaved(false), 1800);
  };

  const handleStartTheater = async () => {
    if (theaterLoading) return;
    theaterAbortRef.current?.abort();
    const ctrl = new AbortController();
    theaterAbortRef.current = ctrl;

    setTheaterActive(true);
    setTheaterTurns([]);
    setTheaterError('');
    setTheaterSavedFlag(false);
    setTheaterLoading(true);

    try {
      const opening = await callAiSingleResponse({
        aiConfig,
        theme,
        bankName: activeBankName,
        actionMode: 'bond_theater',
        messages: [
          {
            role: 'user',
            text: '（开启 Lv.4 秘密羁绊小剧场）现在是考前安静的深夜或黄昏，请以你的专属人设自然开场，和我展开一段轻松温暖的考前谈心，并向我抛出一个自然的小问题。',
          },
        ],
        companionContext: inspectedPromptContext,
        signal: ctrl.signal,
      });
      setTheaterTurns([{ role: 'model', text: opening }]);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        const fallback = `${
          inspectedBond.nickname ? `${inspectedBond.nickname}，` : ''
        }难得暂时放下题海。说说看，这次医学专业考试里，你心里最想一雪前耻的是哪一块？`;
        setTheaterTurns([{ role: 'model', text: fallback }]);
        setTheaterError('AI 接口暂不可用，已切换本地小剧场开场。');
      }
    } finally {
      setTheaterLoading(false);
    }
  };

  const handleSendTheaterReply = async () => {
    const trimmed = theaterInput.trim();
    if (!trimmed || theaterLoading) return;
    const userCount = theaterTurns.filter((t) => t.role === 'user').length;
    if (userCount >= 3) return;

    const nextTurns: Array<{ role: 'user' | 'model'; text: string }> = [
      ...theaterTurns,
      { role: 'user', text: trimmed },
    ];
    setTheaterTurns(nextTurns);
    setTheaterInput('');
    setTheaterError('');
    setTheaterLoading(true);

    theaterAbortRef.current?.abort();
    const ctrl = new AbortController();
    theaterAbortRef.current = ctrl;

    const isFinalTurn = userCount + 1 >= 3;
    const apiMessages = [
      ...nextTurns.slice(0, -1),
      {
        role: 'user' as const,
        text: isFinalTurn
          ? `${trimmed}\n（这是本次小剧场最后一轮，请给出温柔有力的收尾寄语，不要再追问。）`
          : trimmed,
      },
    ];

    try {
      const reply = await callAiSingleResponse({
        aiConfig,
        theme,
        bankName: activeBankName,
        actionMode: 'bond_theater',
        messages: apiMessages,
        companionContext: inspectedPromptContext,
        signal: ctrl.signal,
      });
      setTheaterTurns((prev) => [...prev, { role: 'model', text: reply }]);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        const fallback = isFinalTurn
          ? '听见你的想法我就放心了。今晚好好休息，接下来的每一场硬仗我都在你这边。'
          : '嗯，我听着呢。还有什么压在心底的顾虑，一并说出来吧。';
        setTheaterTurns((prev) => [...prev, { role: 'model', text: fallback }]);
        setTheaterError('网络波动，已用本地续写完成本轮对话。');
      }
    } finally {
      setTheaterLoading(false);
    }
  };

  const handleArchiveTheater = () => {
    if (theaterTurns.length === 0 || theaterSavedFlag) return;
    const record: SavedTheaterRecord = {
      id: `theater-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      topic: `${inspectedChar.name}的考前秘密谈心 · ${new Date().toLocaleDateString(
        'zh-CN',
        { month: '2-digit', day: '2-digit' }
      )}`,
      savedAt: Date.now(),
      turns: theaterTurns,
    };
    onSaveTheaterRecord(inspectedChar.id, record);
    setTheaterSavedFlag(true);
  };

  const handleRewriteOathMessage = async () => {
    if (rewritingOath) return;
    setRewritingOath(true);
    setOathError('');
    try {
      const text = await callAiSingleResponse({
        aiConfig,
        theme,
        bankName: activeBankName,
        actionMode: 'oath_message',
        messages: [
          {
            role: 'user',
            text: `我们已达成 Lv.5 满绩誓约（编号 ${oathCard.serialNo}）。请结合你的人设、我的专属称呼与佩戴称号，为我亲笔写一段 60~100 字的考前满绩上岸寄语。`,
          },
        ],
        companionContext: inspectedPromptContext,
      });
      onUpdateOathMessage(inspectedChar.id, text);
    } catch {
      setOathError('AI 重写失败，请检查模型配置或稍后再试。');
    } finally {
      setRewritingOath(false);
    }
  };

  const handleDownloadOathPng = async () => {
    if (exportingOath) return;
    setExportingOath(true);
    try {
      const palette = OATH_CANVAS_PALETTES[theme];
      const scale = 2;
      const width = 620;
      const padding = 36;
      const contentWidth = width - padding * 2 - 44;

      const probeCanvas = document.createElement('canvas');
      const probeCtx = probeCanvas.getContext('2d');
      if (!probeCtx) return;
      probeCtx.font = '15px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
      const msgLines = wrapCanvasText(probeCtx, oathCard.message, contentWidth);

      const height = Math.max(460, 290 + msgLines.length * 26 + 86);
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(scale, scale);

      // Background
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, width, height);

      // Outer golden card
      drawRoundedRect(ctx, 18, 18, width - 36, height - 36, 22);
      ctx.fillStyle = palette.panel;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = palette.gold;
      ctx.stroke();

      // Inner delicate frame
      drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 16);
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.border;
      ctx.stroke();

      // Header gold banner
      ctx.fillStyle = palette.gold;
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.fillText('LV.5 FULL-GRADE OATH CERTIFICATE', 48, 62);

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '12px "JetBrains Mono", monospace';
      const serialW = ctx.measureText(oathCard.serialNo).width;
      ctx.fillText(oathCard.serialNo, width - 48 - serialW, 62);

      // Title
      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 24px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText('满绩誓约典藏纪念卡', 48, 98);

      // Avatar circle
      const avatarImg = await loadImageSafe(inspectedChar.avatarUrl);
      const ax = 48;
      const ay = 122;
      const aSize = 72;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ax + aSize / 2, ay + aSize / 2, aSize / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      if (avatarImg) {
        ctx.drawImage(avatarImg, ax, ay, aSize, aSize);
      } else {
        ctx.fillStyle = palette.goldSoft;
        ctx.fillRect(ax, ay, aSize, aSize);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(ax + aSize / 2, ay + aSize / 2, aSize / 2 + 2, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = palette.gold;
      ctx.stroke();

      // Character & Bond Metadata
      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${inspectedChar.name} · ${inspectedChar.title}`, 138, 148);

      ctx.fillStyle = palette.accent;
      ctx.font = '600 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      const holderLine = [
        inspectedBond.nickname ? `缔约对象：${inspectedBond.nickname}` : '缔约对象：医学备考人',
        equippedTitle ? `荣誉称号：「${equippedTitle}」` : '',
      ]
        .filter(Boolean)
        .join('  ·  ');
      ctx.fillText(holderLine, 138, 174);

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '12px "JetBrains Mono", monospace';
      const dateStr = new Date(oathCard.unlockedAt).toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      ctx.fillText(`缔约日期：${dateStr}  ·  亲密度：${inspectedBond.exp} EXP (Lv.5 MAX)`, 138, 196);

      // Blessing box
      const boxY = 224;
      const boxH = Math.max(120, msgLines.length * 26 + 44);
      drawRoundedRect(ctx, 48, boxY, width - 96, boxH, 14);
      ctx.fillStyle = palette.bg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.border;
      ctx.stroke();

      ctx.fillStyle = palette.ink;
      ctx.font = '15px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
      let cursorY = boxY + 32;
      for (const line of msgLines) {
        ctx.fillText(line, 66, cursorY);
        cursorY += 26;
      }

      // Footer
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '11px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`医考精练 · ${activeBankName} · 愿你高分满绩上岸`, 48, height - 46);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `满绩誓约_${inspectedChar.name}_${oathCard.serialNo}.png`;
      a.click();
    } finally {
      setExportingOath(false);
    }
  };

  const theaterUserTurnsCount = theaterTurns.filter((t) => t.role === 'user').length;
  const theaterHistory = inspectedBond.theaterHistory ?? [];

  return (
    <div className="space-y-6">
      {/* Strictly Isolated Per-Character Selector Strip */}
      <section className="bg-surface border border-line rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">选择伴学角色查看独立羁绊档案</h2>
            <p className="text-[11px] text-ink-3 mt-0.5">
              每位角色的亲密度、小纸条、专属称呼、秘密剧场、誓约卡与局内特权均按角色 ID 严格独立隔离。
            </p>
          </div>
          {inspectedChar.id !== companionStore.activeCharacterId && (
            <button
              type="button"
              onClick={() => onSelectCharacter(inspectedChar.id)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
            >
              设为当前出战学伴
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {companionStore.characters.map((char) => {
            const b = getCharacterBond(companionStore, char.id);
            const lv = getIntimacyLevelInfo(b.exp);
            const isSelected = char.id === inspectedChar.id;
            const isActive = char.id === companionStore.activeCharacterId;
            return (
              <button
                key={char.id}
                type="button"
                onClick={() => setSelectedCharId(char.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-brand-soft border-brand text-ink'
                    : 'bg-elevated border-line text-ink-2 hover:border-brand-border'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-full overflow-hidden border border-line bg-surface shrink-0 flex items-center justify-center ${
                    lv.nicknameUnlocked ? 'lv3-avatar-halo' : ''
                  }`}
                >
                  {char.avatarUrl ? (
                    <img
                      src={char.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <span>{char.name}</span>
                    {isActive && (
                      <span className="text-[10px] font-medium text-brand-text">
                        出战中
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-ink-3 font-mono tabular-nums">
                    Lv.{lv.level} · {b.exp} EXP
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Inspected Character Header + 5-Tier Roadmap */}
      <section className="bg-surface border border-line rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-16 h-16 rounded-2xl overflow-hidden border border-brand-border bg-brand-soft shrink-0 flex items-center justify-center ${
                levelInfo.nicknameUnlocked ? 'lv3-avatar-halo' : ''
              }`}
            >
              {inspectedChar.avatarUrl ? (
                <img
                  src={inspectedChar.avatarUrl}
                  alt={`${inspectedChar.name}头像`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <Sparkles className="w-6 h-6 text-brand-text" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-ink">{inspectedChar.name}</h3>
                <span className="text-xs text-ink-3">{inspectedChar.title}</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border rounded-md tabular-nums">
                  <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                  Lv.{levelInfo.level} · {levelInfo.title}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-40 sm:w-56 h-2 bg-subtle rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand rounded-full transition-all duration-300"
                    style={{ width: `${levelInfo.progressPct}%` }}
                  />
                </div>
                <span className="text-xs font-mono text-ink-3 tabular-nums">
                  {levelInfo.isMax
                    ? `${inspectedBond.exp} EXP（满级）`
                    : `${inspectedBond.exp} / ${levelInfo.nextExp} EXP`}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenCharacterManager}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg self-start sm:self-center cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            编辑角色人设
          </button>
        </div>

        {/* 5-Tier Privilege Overview Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          {[
            {
              lv: 2,
              exp: 80,
              name: 'Lv.2 认可纸条 + 排雷',
              desc: '解锁专属小纸条；游戏内每局 2 次排除错误项',
            },
            {
              lv: 3,
              exp: 250,
              name: 'Lv.3 称呼光环 + 护盾',
              desc: '自定义称呼+头像流光环；游戏内 1 次免伤保连击',
            },
            {
              lv: 4,
              exp: 600,
              name: 'Lv.4 秘密剧场 + 重掷 + 费曼×2',
              desc: 'AI 考前谈心剧场；游戏内 2 次重掷；费曼 EXP 翻倍',
            },
            {
              lv: 5,
              exp: 1200,
              name: 'Lv.5 满绩誓约 + 金框 + 自由调教',
              desc: '典藏誓约 PNG 卡；金色流光称号框；语气微调指令',
            },
          ].map((tier) => {
            const reached = levelInfo.level >= tier.lv;
            return (
              <div
                key={tier.lv}
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  reached
                    ? 'bg-brand-soft border-brand-border'
                    : 'bg-elevated border-line opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-1 font-semibold">
                  <span className={reached ? 'text-brand-text' : 'text-ink-2'}>
                    {tier.name}
                  </span>
                  {reached ? (
                    <Check className="w-3.5 h-3.5 text-ok-text shrink-0" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3 h-3 text-ink-3 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <p className="text-[11px] text-ink-3 leading-snug">{tier.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Tier Grid: Lv.2 & Lv.3 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Lv.2 First Recognition Note */}
        <section className="bg-surface border border-line rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <BookmarkCheck className="w-4 h-4 text-brand-text" aria-hidden="true" />
              Lv.2 初次认可小纸条 · 特权技【排雷】
            </h3>
            <span className="text-[11px] font-mono text-ink-3 tabular-nums">
              {levelInfo.level >= 2
                ? '已解锁'
                : `还差 ${Math.max(0, 80 - inspectedBond.exp)} EXP`}
            </span>
          </div>

          {levelInfo.level >= 2 ? (
            <div className="p-4 rounded-xl bg-elevated border border-brand-border/60 space-y-2">
              <p className="text-sm text-ink leading-7 whitespace-pre-line">
                “{lv2NoteText}”
              </p>
              <div className="flex items-center justify-between text-[11px] text-ink-3 pt-1">
                <span>—— {inspectedChar.name}</span>
                <span>
                  {inspectedBond.lv2Note
                    ? `收录于 ${new Date(
                        inspectedBond.lv2Note.unlockedAt
                      ).toLocaleDateString('zh-CN')}`
                    : '永久收录'}
                </span>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-elevated border border-dashed border-line text-center space-y-1.5">
              <Lock className="w-5 h-5 text-ink-3 mx-auto" aria-hidden="true" />
              <p className="text-xs font-medium text-ink-2">
                与 {inspectedChar.name} 的亲密度达到 Lv.2（80 EXP）后解锁
              </p>
              <p className="text-[11px] text-ink-3">
                同时永久开启三大挑战游戏特权技【排雷】（每局 2 次划掉错误干扰项）。
              </p>
            </div>
          )}
        </section>

        {/* Lv.3 Custom Nickname & Halo */}
        <section className="bg-surface border border-line rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-brand-text" aria-hidden="true" />
              Lv.3 专属称呼与光环 · 特权技【替身护盾】
            </h3>
            <span className="text-[11px] font-mono text-ink-3 tabular-nums">
              {levelInfo.level >= 3
                ? '已解锁'
                : `还差 ${Math.max(0, 250 - inspectedBond.exp)} EXP`}
            </span>
          </div>

          {levelInfo.level >= 3 ? (
            <div className="space-y-3">
              <p className="text-xs text-ink-2 leading-relaxed">
                已为 {inspectedChar.name} 激活流光头像环与游戏特权技【替身护盾】（每局 1 次抵消答错惩罚并保住连击）。设置专属于 TA 对你的称呼：
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={16}
                  value={nickDraft}
                  onChange={(e) => setNickDraft(e.target.value)}
                  placeholder={`例如：搭档、小天才、${inspectedChar.name}的头号学生`}
                  className="flex-1 min-w-0 h-9 px-3 text-xs text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={handleSaveNickname}
                  className="h-9 px-3.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {nickSaved ? '已保存' : '保存称呼'}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-elevated border border-dashed border-line text-center space-y-1.5">
              <Lock className="w-5 h-5 text-ink-3 mx-auto" aria-hidden="true" />
              <p className="text-xs font-medium text-ink-2">
                亲密度达到 Lv.3（250 EXP）后解锁专属称呼、流光头像环与【替身护盾】
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Lv.4 Secret Bond Theater + Feynman x2 + Reroll */}
      <section className="bg-surface border border-line rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <MessageSquareHeart
                className="w-4 h-4 text-brand-text"
                aria-hidden="true"
              />
              Lv.4 秘密羁绊剧场 · 费曼亲密度 ×2 · 特权技【命运重掷】
            </h3>
            <p className="text-xs text-ink-3 mt-0.5">
              与 {inspectedChar.name} 开启 2～3 轮由 AI 现场演绎的考前谈心小剧场，可将心动对话永久收藏至回忆录。
            </p>
          </div>
          {levelInfo.level >= 4 ? (
            <button
              type="button"
              disabled={theaterLoading}
              onClick={() => void handleStartTheater()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {theaterLoading && theaterTurns.length === 0 ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {theaterActive ? '重新开启一幕小剧场' : '开启考前谈心小剧场'}
            </button>
          ) : (
            <span className="text-xs font-mono text-ink-3 tabular-nums">
              还差 {Math.max(0, 600 - inspectedBond.exp)} EXP 解锁
            </span>
          )}
        </div>

        {levelInfo.level < 4 ? (
          <div className="p-5 rounded-xl bg-elevated border border-dashed border-line text-center space-y-1.5">
            <Lock className="w-5 h-5 text-ink-3 mx-auto" aria-hidden="true" />
            <p className="text-xs font-medium text-ink-2">
              达到 Lv.4（600 EXP）解锁「秘密羁绊剧场」、【命运重掷】技能与费曼反向拷打 EXP ×2！
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Active Interactive Theater Stage */}
            {theaterActive && (
              <div className="p-4 rounded-xl bg-elevated border border-brand-border space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-brand-text">
                    正在演绎 · 考前秘密谈心（{Math.min(3, theaterUserTurnsCount)}/3 轮）
                  </span>
                  {theaterTurns.length > 0 && (
                    <button
                      type="button"
                      disabled={theaterSavedFlag || theaterLoading}
                      onClick={handleArchiveTheater}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-brand-text bg-brand-soft border border-brand-border rounded-md disabled:opacity-55 cursor-pointer"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      {theaterSavedFlag ? '已收藏至回忆录' : '收藏本次小剧场'}
                    </button>
                  )}
                </div>

                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {theaterTurns.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`flex ${
                        turn.role === 'user' ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <div
                        className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed whitespace-pre-line ${
                          turn.role === 'user'
                            ? 'bg-brand text-white rounded-br-sm'
                            : 'bg-surface border border-line text-ink rounded-bl-sm'
                        }`}
                      >
                        {turn.text}
                      </div>
                    </div>
                  ))}
                  {theaterLoading && (
                    <div className="text-xs text-ink-3 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      {inspectedChar.name} 正在轻声回应…
                    </div>
                  )}
                </div>

                {theaterError && (
                  <p className="text-[11px] text-ink-3">{theaterError}</p>
                )}

                {theaterUserTurnsCount < 3 ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={theaterInput}
                      onChange={(e) => setTheaterInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSendTheaterReply();
                        }
                      }}
                      disabled={theaterLoading}
                      placeholder={`回复 ${inspectedChar.name}（还可对话 ${3 - theaterUserTurnsCount} 轮）…`}
                      className="flex-1 min-w-0 h-9 px-3 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                    />
                    <button
                      type="button"
                      disabled={!theaterInput.trim() || theaterLoading}
                      onClick={() => void handleSendTheaterReply()}
                      className="inline-flex items-center gap-1 h-9 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-45 rounded-lg shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      发送
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-brand-text font-medium">
                    本幕小剧场已落幕，点击上方「收藏本次小剧场」即可永久保存。
                  </p>
                )}
              </div>
            )}

            {/* Archived Theaters */}
            {theaterHistory.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-ink-2">
                  已收藏的剧场回忆（{theaterHistory.length}）
                </p>
                <div className="space-y-2.5">
                  {theaterHistory.map((rec) => (
                    <details
                      key={rec.id}
                      className="bg-elevated border border-line rounded-xl overflow-hidden"
                    >
                      <summary className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-ink cursor-pointer select-none">
                        <span className="truncate">{rec.topic}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-ink-3 tabular-nums">
                            {rec.turns.length} 句对话
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              onDeleteTheaterRecord(inspectedChar.id, rec.id);
                            }}
                            aria-label="删除这条剧场收藏"
                            className="p-1 text-ink-3 hover:text-err-text cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </summary>
                      <div className="px-4 pb-3 pt-1 border-t border-line-soft space-y-2">
                        {rec.turns.map((t, i) => (
                          <p
                            key={i}
                            className={`text-xs leading-relaxed ${
                              t.role === 'user' ? 'text-brand-text' : 'text-ink-2'
                            }`}
                          >
                            <span className="font-semibold">
                              {t.role === 'user' ? '我：' : `${inspectedChar.name}：`}
                            </span>
                            {t.text}
                          </p>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Lv.5 Full-Grade Oath Commemorative Card + Gold Title Frame + Free Tone Tweak */}
      <section className="bg-surface border border-line rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-star-text" aria-hidden="true" />
              Lv.5 满绩誓约纪念卡 · 金色流光称号框 · 自由调教语气微调
            </h3>
            <p className="text-xs text-ink-3 mt-0.5">
              满级缔结专属誓约卡（支持 AI 重写祝福与 PNG 典藏导出），佩戴称号自动升级为金色动态流光框，并可在角色设置中微调专属语气。
            </p>
          </div>
          {levelInfo.level < 5 && (
            <span className="text-xs font-mono text-ink-3 tabular-nums">
              还差 {Math.max(0, 1200 - inspectedBond.exp)} EXP 解锁
            </span>
          )}
        </div>

        {levelInfo.level >= 5 ? (
          <div className="space-y-3">
            {/* Golden Oath Certificate Card */}
            <div className="rounded-2xl p-[2px] bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500 shadow-sm">
              <div className="bg-surface rounded-[14px] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold tracking-wider text-amber-500">
                    LV.5 FULL-GRADE OATH
                  </span>
                  <span className="font-mono text-ink-3 tabular-nums">
                    {oathCard.serialNo}
                  </span>
                </div>

                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-amber-400 bg-brand-soft shrink-0">
                    {inspectedChar.avatarUrl ? (
                      <img
                        src={inspectedChar.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <Crown className="w-6 h-6 text-amber-500 m-auto mt-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-base font-bold text-ink">
                      {inspectedChar.name} ×{' '}
                      {inspectedBond.nickname.trim() || '医学备考冲刺人'}
                    </h4>
                    <p className="text-xs text-ink-3 mt-0.5 tabular-nums">
                      缔约于{' '}
                      {new Date(oathCard.unlockedAt).toLocaleDateString('zh-CN')} ·
                      满级亲密度 {inspectedBond.exp} EXP
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-elevated border border-line text-sm text-ink leading-7 whitespace-pre-line">
                  {oathCard.message}
                </div>

                {oathError && (
                  <p className="text-xs text-err-text">{oathError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={rewritingOath}
                      onClick={() => void handleRewriteOathMessage()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {rewritingOath ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      让 TA 亲笔重写寄语
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCharacterManager}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                      自由调教语气微调
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={exportingOath}
                    onClick={() => void handleDownloadOathPng()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {exportingOath ? '导出中…' : '保存纪念卡 PNG'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-5 rounded-xl bg-elevated border border-dashed border-line text-center space-y-1.5">
            <Lock className="w-5 h-5 text-ink-3 mx-auto" aria-hidden="true" />
            <p className="text-xs font-medium text-ink-2">
              亲密度达到满级 Lv.5（1200 EXP）解锁「满绩誓约纪念卡」、金色动态流光称号框与「自由调教语气微调框」
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
