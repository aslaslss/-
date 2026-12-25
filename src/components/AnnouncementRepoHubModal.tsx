import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Package,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type { QuestionBank } from '../types/quiz';
import type { CharacterCard } from '../types/companion';
import {
  formatFileSize,
  getOrCreateChatClientId,
  loadStudyChatProfile,
} from '../utils/chatRoomClient';
import { parseImportedBankJson } from '../utils/importUtils';
import { parseSillyTavernOrNativeJson } from '../utils/tavernStore';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  HUB_BADGE_OPTIONS,
  clearHubAdminSessionPassword,
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  deletePublicRepoItem,
  fetchAdminAnnouncements,
  fetchHubFileBytes,
  fetchHubFileText,
  fetchPublicAnnouncements,
  fetchPublicRepoItems,
  formatHubDateTime,
  formatHubRelativeTime,
  formatTypeBreakdownSummary,
  getQuestionTypeShortLabel,
  loadHubAdminSessionPassword,
  patchAdminRepoItem,
  prepareFileForHubUpload,
  prepareLocalBankForHubUpload,
  saveHubAdminSessionPassword,
  toDatetimeLocalValue,
  togglePublicRepoUpvote,
  triggerBrowserFileDownload,
  updateAdminAnnouncement,
  updateAdminRepoSettings,
  uploadAnnouncementAttachment,
  uploadPublicRepoItem,
  verifyHubAdminPassword,
  type AnnouncementAttachment,
  type AnnouncementBadge,
  type AnnouncementDisplayMode,
  type AnnouncementItem,
  type HubFileKind,
  type HubStorageMode,
  type PublicRepoItem,
} from '../utils/hubClient';
import {
  fetchAdminPublicGeminiStats,
  toggleAdminPublicGeminiEnabled,
  type PublicGeminiStatusInfo,
} from '../utils/geminiClient';

export type HubActiveTab = 'announcements' | 'repo';

function isPreviewableTextFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.txt') || lower.endsWith('.md');
}

function getBadgeClassName(badge: AnnouncementBadge): string {
  switch (badge) {
    case '新题库':
      return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
    case '考前资料':
      return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25';
    case '版本更新':
      return 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25';
    default:
      return 'bg-brand-soft text-brand-text border-brand-border';
  }
}

function getFileKindIcon(kind: HubFileKind) {
  switch (kind) {
    case 'quiz_bank':
      return BookOpen;
    case 'character_card':
      return Sparkles;
    case 'image':
      return ImageIcon;
    case 'spreadsheet':
      return FileSpreadsheet;
    default:
      return FileText;
  }
}

function getFileKindLabel(kind: HubFileKind): string {
  switch (kind) {
    case 'quiz_bank':
      return '题库';
    case 'character_card':
      return '角色卡';
    case 'image':
      return '图片导图';
    case 'spreadsheet':
      return '表格';
    default:
      return '笔记文档';
  }
}

interface PreviewModalState {
  kind: 'image' | 'text';
  title: string;
  imageUrl?: string;
  textContent?: string;
}

function HubFilePreviewOverlay({
  preview,
  onClose,
}: {
  preview: PreviewModalState | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview, onClose]);

  if (!preview || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`预览 ${preview.title}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-sm font-semibold truncate">{preview.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭预览"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1 bg-elevated">
          {preview.kind === 'image' && preview.imageUrl ? (
            <div className="flex items-center justify-center">
              <img
                src={preview.imageUrl}
                alt={preview.title}
                className="max-w-full max-h-[72dvh] rounded-lg object-contain border border-line"
              />
            </div>
          ) : (
            <pre className="text-xs sm:text-sm leading-relaxed text-ink whitespace-pre-wrap break-words font-sans bg-surface border border-line-soft rounded-xl p-4">
              {preview.textContent ?? ''}
            </pre>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

interface AttachmentCardProps {
  att: AnnouncementAttachment;
  busyKey: string | null;
  onImportBank: (source: 'announcement' | 'repo', fileId: string, compressed: boolean, fileName: string) => void;
  onAdoptCharacter: (source: 'announcement' | 'repo', fileId: string, compressed: boolean, fileName: string) => void;
  onPreviewFile: (source: 'announcement' | 'repo', fileId: string, compressed: boolean, fileName: string, fileKind: HubFileKind, mimeType: string) => void;
  onDownloadFile: (source: 'announcement' | 'repo', fileId: string, compressed: boolean, fileName: string, mimeType: string) => void;
}

function AnnouncementAttachmentRow({
  att,
  busyKey,
  onImportBank,
  onAdoptCharacter,
  onPreviewFile,
  onDownloadFile,
}: AttachmentCardProps) {
  const Icon = getFileKindIcon(att.fileKind);
  const keyPrefix = `${att.source}:${att.fileId}`;
  const isBusy = busyKey !== null && busyKey.startsWith(keyPrefix);
  const bankSummary = formatTypeBreakdownSummary(att.summaryMeta);

  return (
    <div className="p-2.5 sm:p-3 rounded-xl bg-elevated border border-line-soft flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-brand-soft border border-brand-border flex items-center justify-center shrink-0 mt-0.5">
          <Icon className="w-4 h-4 text-brand-text" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-ink truncate">
            {att.summaryMeta?.bankName || att.summaryMeta?.characterName || att.fileName}
          </p>
          <p className="text-[11px] text-ink-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
            <span>{getFileKindLabel(att.fileKind)}</span>
            {bankSummary && <span className="text-brand-text font-medium">{bankSummary}</span>}
            {att.summaryMeta?.characterTitle && <span>{att.summaryMeta.characterTitle}</span>}
            <span>{formatFileSize(att.rawBytes)}</span>
            {att.source === 'repo' && <span className="text-ink-3">· 来自共享仓</span>}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {att.fileKind === 'quiz_bank' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onImportBank(att.source, att.fileId, att.compressed, att.fileName)}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            一键导入练习本
          </button>
        )}
        {att.fileKind === 'character_card' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onAdoptCharacter(att.source, att.fileId, att.compressed, att.fileName)}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
            一键领养学伴
          </button>
        )}
        {(att.fileKind === 'image' || isPreviewableTextFile(att.fileName)) && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              onPreviewFile(
                att.source,
                att.fileId,
                att.compressed,
                att.fileName,
                att.fileKind,
                att.mimeType
              )
            }
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink bg-surface border border-line hover:bg-subtle disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            {att.fileKind === 'image' ? '查看大图' : '预览'}
          </button>
        )}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onDownloadFile(att.source, att.fileId, att.compressed, att.fileName, att.mimeType)}
          className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          {att.fileKind === 'quiz_bank' ? '下载 .json' : '下载'}
        </button>
      </div>
    </div>
  );
}

// === 1. Top compact single-line notice bar for unread `banner` announcements ===
export interface AnnouncementBannerBarProps {
  announcement: AnnouncementItem | null;
  onOpenHub: () => void;
  onDismiss: (item: AnnouncementItem) => void;
}

export function AnnouncementBannerBar({
  announcement,
  onOpenHub,
  onDismiss,
}: AnnouncementBannerBarProps) {
  if (!announcement) return null;

  return (
    <div
      data-testid="hub-announcement-banner"
      className="mb-3 px-3 py-2 rounded-xl bg-surface border border-brand-border/80 shadow-xs flex items-center justify-between gap-2 text-xs sm:text-sm"
    >
      <button
        type="button"
        onClick={onOpenHub}
        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
      >
        <Megaphone className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
        <span
          className={`px-1.5 py-0.5 text-[11px] font-semibold rounded border shrink-0 ${getBadgeClassName(
            announcement.badge
          )}`}
        >
          {announcement.badge}
        </span>
        <span className="font-medium text-ink group-hover:text-brand-text truncate transition-colors">
          {announcement.title}
        </span>
        {announcement.attachments.length > 0 && (
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium rounded bg-elevated border border-line text-ink-2 shrink-0">
            <Paperclip className="w-2.5 h-2.5" aria-hidden="true" />
            {announcement.attachments.length}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => onDismiss(announcement)}
        aria-label={`收起公告：${announcement.title}`}
        title="本地收起（不影响他人，点顶栏小喇叭可随时重看）"
        className="w-6 h-6 flex items-center justify-center rounded-md text-ink-3 hover:text-ink hover:bg-subtle shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// === 2. Auto-popup modal for unread `modal` announcements ===
export interface AnnouncementAutoPopupModalProps {
  announcements: AnnouncementItem[];
  onDismiss: (item: AnnouncementItem) => void;
  onOpenFullHub: () => void;
  onImportJsonBank: (bank: QuestionBank) => void;
  onAdoptCharacter: (card: CharacterCard) => void;
}

export function AnnouncementAutoPopupModal({
  announcements,
  onDismiss,
  onOpenFullHub,
  onImportJsonBank,
  onAdoptCharacter,
}: AnnouncementAutoPopupModalProps) {
  const open = announcements.length > 0;
  useBodyScrollLock(open);

  const [pageIdx, setPageIdx] = useState(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [preview, setPreview] = useState<PreviewModalState | null>(null);

  const safeIdx = announcements.length > 0 ? Math.min(pageIdx, announcements.length - 1) : 0;
  const current = announcements[safeIdx] ?? null;

  const closePreview = useCallback(() => {
    setPreview((prev) => {
      if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setPageIdx(0);
      setFeedback(null);
      closePreview();
    }
  }, [open, closePreview]);

  useEffect(() => {
    if (!open || !current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !preview) {
        onDismiss(current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, current, preview, onDismiss]);

  if (!open || !current || typeof document === 'undefined') return null;

  const handleImportBank = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean
  ) => {
    const k = `${source}:${fileId}:import`;
    setBusyKey(k);
    setFeedback(null);
    try {
      const jsonText = await fetchHubFileText(source, fileId, compressed);
      const bank = parseImportedBankJson(jsonText);
      onImportJsonBank(bank);
      setFeedback({
        type: 'ok',
        text: `已一键导入题库「${bank.name}」（共 ${bank.questions.length} 题）并自动切换！`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '导入题库失败，请稍后重试。',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdoptChar = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean
  ) => {
    const k = `${source}:${fileId}:adopt`;
    setBusyKey(k);
    setFeedback(null);
    try {
      const jsonText = await fetchHubFileText(source, fileId, compressed);
      const bundle = parseSillyTavernOrNativeJson(jsonText);
      onAdoptCharacter(bundle.card);
      setFeedback({
        type: 'ok',
        text: `已领养学伴「${bundle.card.name}」并切换陪伴！`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '领养角色卡失败，请稍后重试。',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handlePreview = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean,
    fileName: string,
    fileKind: HubFileKind,
    mimeType: string
  ) => {
    const k = `${source}:${fileId}:preview`;
    setBusyKey(k);
    setFeedback(null);
    try {
      if (fileKind === 'image') {
        const bytes = await fetchHubFileBytes(source, fileId, compressed);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy.buffer], { type: mimeType || 'image/webp' });
        const url = URL.createObjectURL(blob);
        setPreview({ kind: 'image', title: fileName, imageUrl: url });
      } else {
        const text = await fetchHubFileText(source, fileId, compressed);
        setPreview({ kind: 'text', title: fileName, textContent: text });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '预览文件失败。',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownload = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean,
    fileName: string,
    mimeType: string
  ) => {
    const k = `${source}:${fileId}:dl`;
    setBusyKey(k);
    setFeedback(null);
    try {
      const bytes = await fetchHubFileBytes(source, fileId, compressed);
      triggerBrowserFileDownload(bytes, fileName, mimeType);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '下载文件失败。',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return createPortal(
    <>
      <div
        data-testid="hub-announcement-auto-modal"
        className="fixed inset-0 z-[68] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
        role="dialog"
        aria-modal="true"
        aria-label={`站长公告：${current.title}`}
        onClick={() => onDismiss(current)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-[86dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
        >
          <header className="px-4 sm:px-5 py-3.5 border-b border-line flex items-center justify-between gap-2 bg-surface shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4 text-brand-text" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-1.5 py-0.5 text-[11px] font-semibold rounded border ${getBadgeClassName(
                      current.badge
                    )}`}
                  >
                    {current.badge}
                  </span>
                  {current.pinned && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      <Pin className="w-3 h-3" /> 置顶
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {announcements.length > 1 && (
                <div className="inline-flex items-center gap-1 mr-1 text-xs text-ink-3 tabular-nums">
                  <button
                    type="button"
                    disabled={safeIdx === 0}
                    onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                    aria-label="上一条公告"
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-subtle disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span>
                    {safeIdx + 1}/{announcements.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeIdx >= announcements.length - 1}
                    onClick={() =>
                      setPageIdx((i) => Math.min(announcements.length - 1, i + 1))
                    }
                    aria-label="下一条公告"
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-subtle disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onDismiss(current)}
                aria-label="关闭此公告"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 flex-1">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-ink leading-snug">
                {current.title}
              </h2>
              <p className="text-[11px] text-ink-3 mt-1">
                更新于 {formatHubDateTime(current.updatedAtMs)} ·{' '}
                {current.endAtMs === null
                  ? '长期有效'
                  : `有效期至 ${formatHubDateTime(current.endAtMs)}`}
              </p>
            </div>

            <div className="text-sm text-ink-2 leading-relaxed whitespace-pre-wrap break-words bg-elevated/70 border border-line-soft rounded-xl p-3.5">
              {current.content}
            </div>

            {feedback && (
              <div
                className={`px-3 py-2 rounded-xl text-xs border ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {current.attachments.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink-3">附带资料与题库</p>
                {current.attachments.map((att) => (
                  <AnnouncementAttachmentRow
                    key={`${att.source}-${att.fileId}`}
                    att={att}
                    busyKey={busyKey}
                    onImportBank={(s, id, c) => void handleImportBank(s, id, c)}
                    onAdoptCharacter={(s, id, c) => void handleAdoptChar(s, id, c)}
                    onPreviewFile={(s, id, c, n, k, m) =>
                      void handlePreview(s, id, c, n, k, m)
                    }
                    onDownloadFile={(s, id, c, n, m) =>
                      void handleDownload(s, id, c, n, m)
                    }
                  />
                ))}
              </div>
            )}
          </div>

          <footer className="px-4 sm:px-5 py-3 border-t border-line bg-elevated/60 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onDismiss(current);
                onOpenFullHub();
              }}
              className="text-xs font-medium text-brand-text hover:underline cursor-pointer"
            >
              前往公告与共享仓库
            </button>
            <button
              type="button"
              onClick={() => onDismiss(current)}
              className="h-9 px-4 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
            >
              我知道了
            </button>
          </footer>
        </div>
      </div>
      <HubFilePreviewOverlay preview={preview} onClose={closePreview} />
    </>,
    document.body
  );
}

// === 3. Main Dual-Tab Hub Modal: 📢 站长公告 | 📦 共享仓库 ===
export interface AnnouncementRepoHubModalProps {
  open: boolean;
  initialTab?: HubActiveTab;
  localBanks: QuestionBank[];
  onClose: () => void;
  onGoPractice?: () => void;
  onImportJsonBank: (bank: QuestionBank) => void;
  onAdoptCharacter: (card: CharacterCard) => void;
  onAnnouncementsChanged?: () => void;
}

type EndPreset = 'permanent' | '24h' | '3d' | '7d' | '30d' | 'custom';
type RepoTypeFilter = 'all' | 'quiz_bank' | 'character_card' | 'doc' | 'image';
type RepoSortMode = 'featured' | 'newest' | 'downloads';
type AdminStatusFilter = 'all' | 'active' | 'scheduled' | 'expired';

export function AnnouncementRepoHubModal({
  open,
  initialTab = 'announcements',
  localBanks,
  onClose,
  onGoPractice,
  onImportJsonBank,
  onAdoptCharacter,
  onAnnouncementsChanged,
}: AnnouncementRepoHubModalProps) {
  useBodyScrollLock(open);

  const [clientId] = useState<string>(() => getOrCreateChatClientId());
  const [activeTab, setActiveTab] = useState<HubActiveTab>(initialTab);
  const [storageMode, setStorageMode] = useState<HubStorageMode>('memory');
  const [allowPublicUpload, setAllowPublicUpload] = useState<boolean>(true);

  // Admin state (sessionStorage only)
  const [adminPassword, setAdminPassword] = useState<string>(() =>
    loadHubAdminSessionPassword()
  );
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);
  const [adminPwdInput, setAdminPwdInput] = useState('');
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState('');

  // Announcements state
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annLoading, setAnnLoading] = useState(false);
  const [annError, setAnnError] = useState('');
  const [adminStatusFilter, setAdminStatusFilter] = useState<AdminStatusFilter>('all');

  // Announcement editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annBadge, setAnnBadge] = useState<AnnouncementBadge>('置顶通知');
  const [annDisplayMode, setAnnDisplayMode] = useState<AnnouncementDisplayMode>('modal');
  const [annPinned, setAnnPinned] = useState(true);
  const [annStartNow, setAnnStartNow] = useState(true);
  const [annStartLocal, setAnnStartLocal] = useState(() =>
    toDatetimeLocalValue(Date.now())
  );
  const [annEndPreset, setAnnEndPreset] = useState<EndPreset>('permanent');
  const [annEndLocal, setAnnEndLocal] = useState(() =>
    toDatetimeLocalValue(Date.now() + 7 * 86_400_000)
  );
  const [annAttachments, setAnnAttachments] = useState<AnnouncementAttachment[]>([]);
  const [annUploadingFile, setAnnUploadingFile] = useState(false);
  const [annSaving, setAnnSaving] = useState(false);
  const [confirmDeleteAnnId, setConfirmDeleteAnnId] = useState<string | null>(null);
  const annFileInputRef = useRef<HTMLInputElement | null>(null);

  // Shared Repo state
  const [repoItems, setRepoItems] = useState<PublicRepoItem[]>([]);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoError, setRepoError] = useState('');
  const [repoSearch, setRepoSearch] = useState('');
  const [repoTypeFilter, setRepoTypeFilter] = useState<RepoTypeFilter>('all');
  const [repoSort, setRepoSort] = useState<RepoSortMode>('featured');
  const [expandedSampleIds, setExpandedSampleIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteRepoId, setConfirmDeleteRepoId] = useState<string | null>(null);

  // Admin inline repo item edit
  const [editingRepoId, setEditingRepoId] = useState<string | null>(null);
  const [editRepoTitle, setEditRepoTitle] = useState('');
  const [editRepoDesc, setEditRepoDesc] = useState('');

  // Public Repo upload form state
  const [uploadFormOpen, setUploadFormOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'local_bank' | 'local_file'>('local_bank');
  const [selectedBankId, setSelectedBankId] = useState<string>(
    () => localBanks[0]?.id ?? ''
  );
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadNickname, setUploadNickname] = useState<string>(() => {
    const profile = loadStudyChatProfile();
    return profile.nickname || '';
  });
  const [uploadingRepo, setUploadingRepo] = useState(false);
  const [repoDragActive, setRepoDragActive] = useState(false);
  const repoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Shared action state
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: 'ok' | 'err';
    text: string;
    showGoPractice?: boolean;
  } | null>(null);
  const [preview, setPreview] = useState<PreviewModalState | null>(null);
  const prevOpenRef = useRef<boolean>(false);

  // Admin-only discreet public Gemini pool controls
  const [publicPoolStats, setPublicPoolStats] =
    useState<PublicGeminiStatusInfo | null>(null);
  const [publicPoolLoading, setPublicPoolLoading] = useState(false);
  const [publicPoolToggling, setPublicPoolToggling] = useState(false);
  const [publicPoolPanelOpen, setPublicPoolPanelOpen] = useState(false);

  const showToast = useCallback(
    (type: 'ok' | 'err', text: string, options?: { showGoPractice?: boolean }) => {
      setToast({ type, text, showGoPractice: options?.showGoPractice });
    },
    []
  );

  const closePreview = useCallback(() => {
    setPreview((prev) => {
      if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl);
      return null;
    });
  }, []);

  // Only initialize tab & clear transient state when modal transitions closed -> open
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (open && !wasOpen) {
      setActiveTab(initialTab);
      setToast(null);
    } else if (!open && wasOpen) {
      closePreview();
      setAdminLoginOpen(false);
      setPublicPoolPanelOpen(false);
      setConfirmDeleteAnnId(null);
      setConfirmDeleteRepoId(null);
      setEditingRepoId(null);
    }
  }, [open, initialTab, closePreview]);

  // Keep selectedBankId pointing to a valid local bank without ever touching activeTab
  useEffect(() => {
    if (localBanks.length > 0 && !localBanks.some((b) => b.id === selectedBankId)) {
      setSelectedBankId(localBanks[0].id);
    }
  }, [localBanks, selectedBankId]);

  const loadAnnouncements = useCallback(
    async (adminUnlocked: boolean, pwd: string) => {
      setAnnLoading(true);
      setAnnError('');
      try {
        if (adminUnlocked && pwd) {
          const data = await fetchAdminAnnouncements(pwd);
          setAnnouncements(data.items);
          setStorageMode(data.storageMode);
        } else {
          const data = await fetchPublicAnnouncements();
          setAnnouncements(data.items);
          setStorageMode(data.storageMode);
        }
      } catch (err) {
        setAnnError(err instanceof Error ? err.message : '加载公告失败');
      } finally {
        setAnnLoading(false);
      }
    },
    []
  );

  const loadRepo = useCallback(async () => {
    setRepoLoading(true);
    setRepoError('');
    try {
      const data = await fetchPublicRepoItems();
      setRepoItems(data.items);
      setAllowPublicUpload(data.allowPublicUpload);
      setStorageMode(data.storageMode);
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : '加载共享仓库失败');
    } finally {
      setRepoLoading(false);
    }
  }, []);

  // Re-verify stored sessionStorage admin password on modal open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const boot = async () => {
      let unlocked = false;
      const savedPwd = loadHubAdminSessionPassword();
      if (savedPwd) {
        try {
          const res = await verifyHubAdminPassword(savedPwd);
          if (!cancelled && res.ok) {
            unlocked = true;
            setIsAdmin(true);
            setAdminPassword(savedPwd);
            setStorageMode(res.storageMode);
            setAllowPublicUpload(res.allowPublicUpload);
          }
        } catch {
          clearHubAdminSessionPassword();
          if (!cancelled) {
            setIsAdmin(false);
            setAdminPassword('');
          }
        }
      } else if (!cancelled) {
        setIsAdmin(false);
      }
      if (!cancelled) {
        const tasks: Array<Promise<unknown>> = [
          loadAnnouncements(unlocked, savedPwd),
          loadRepo(),
        ];
        if (unlocked && savedPwd) {
          tasks.push(
            fetchAdminPublicGeminiStats(savedPwd)
              .then((stats) => {
                if (!cancelled) setPublicPoolStats(stats);
              })
              .catch(() => {
                // Keep quiet if stats endpoint is transiently unavailable
              })
          );
        } else {
          setPublicPoolStats(null);
        }
        await Promise.all(tasks);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [open, loadAnnouncements, loadRepo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !preview) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, preview, onClose]);

  const filteredAnnouncements = useMemo(() => {
    if (!isAdmin || adminStatusFilter === 'all') return announcements;
    return announcements.filter((a) => (a.status ?? 'active') === adminStatusFilter);
  }, [announcements, isAdmin, adminStatusFilter]);

  const filteredRepoItems = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    const list = repoItems.filter((item) => {
      if (repoTypeFilter === 'quiz_bank' && item.fileKind !== 'quiz_bank') return false;
      if (repoTypeFilter === 'character_card' && item.fileKind !== 'character_card')
        return false;
      if (repoTypeFilter === 'image' && item.fileKind !== 'image') return false;
      if (
        repoTypeFilter === 'doc' &&
        !['document', 'spreadsheet', 'text_file'].includes(item.fileKind)
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.description} ${item.fileName} ${item.uploaderName} ${item.summaryMeta?.bankName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (repoSort === 'featured') {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      }
      if (repoSort === 'downloads') {
        if (b.downloadCount !== a.downloadCount) return b.downloadCount - a.downloadCount;
        return b.createdAtMs - a.createdAtMs;
      }
      return b.createdAtMs - a.createdAtMs;
    });
  }, [repoItems, repoSearch, repoTypeFilter, repoSort]);

  if (!open || typeof document === 'undefined') return null;

  // === Admin auth handlers ===
  const handleAdminLogin = async () => {
    const trimmed = adminPwdInput.trim();
    if (!trimmed) {
      setAdminLoginError('请输入站长密码。');
      return;
    }
    setAdminLoginLoading(true);
    setAdminLoginError('');
    try {
      const res = await verifyHubAdminPassword(trimmed);
      saveHubAdminSessionPassword(trimmed);
      setAdminPassword(trimmed);
      setIsAdmin(true);
      setStorageMode(res.storageMode);
      setAllowPublicUpload(res.allowPublicUpload);
      setAdminLoginOpen(false);
      setAdminPwdInput('');
      showToast('ok', '已解锁站长模式，当前会话有效。');
      await Promise.all([
        loadAnnouncements(true, trimmed),
        loadRepo(),
        fetchAdminPublicGeminiStats(trimmed)
          .then((stats) => setPublicPoolStats(stats))
          .catch(() => {}),
      ]);
    } catch (err) {
      setAdminLoginError(err instanceof Error ? err.message : '验证失败');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleRefreshPublicPoolStats = async () => {
    if (!isAdmin || !adminPassword) return;
    setPublicPoolLoading(true);
    try {
      const stats = await fetchAdminPublicGeminiStats(adminPassword);
      setPublicPoolStats(stats);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : '刷新公共池统计失败。'
      );
    } finally {
      setPublicPoolLoading(false);
    }
  };

  const handleTogglePublicPool = async () => {
    if (!isAdmin || !adminPassword || publicPoolToggling) return;
    const nextEnabled = !(publicPoolStats?.enabled ?? true);
    setPublicPoolToggling(true);
    try {
      const updated = await toggleAdminPublicGeminiEnabled(
        adminPassword,
        nextEnabled
      );
      setPublicPoolStats(updated);
      showToast(
        'ok',
        updated.enabled
          ? '免Key公共池已开启，全站用户可立即直连使用。'
          : '免Key公共池已暂停，将引导用户切换至「Gemini Key」。'
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : '切换免Key公共池状态失败。'
      );
    } finally {
      setPublicPoolToggling(false);
    }
  };

  const handleAdminLogout = async () => {
    clearHubAdminSessionPassword();
    setIsAdmin(false);
    setAdminPassword('');
    setPublicPoolStats(null);
    setPublicPoolPanelOpen(false);
    setEditorOpen(false);
    setEditingRepoId(null);
    showToast('ok', '已退出站长模式。');
    await loadAnnouncements(false, '');
  };

  // === File import / adopt / preview / download ===
  const handleImportBank = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean
  ) => {
    const key = `${source}:${fileId}:import`;
    setBusyKey(key);
    setToast(null);
    try {
      const jsonText = await fetchHubFileText(source, fileId, compressed);
      const bank = parseImportedBankJson(jsonText);
      onImportJsonBank(bank);
      if (source === 'repo') {
        setRepoItems((prev) =>
          prev.map((it) =>
            it.fileId === fileId ? { ...it, downloadCount: it.downloadCount + 1 } : it
          )
        );
      }
      showToast(
        'ok',
        `已成功导入题库「${bank.name}」（共 ${bank.questions.length} 题）并自动切换至该题库！`,
        { showGoPractice: true }
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : '导入题库失败，请确认文件内容有效。'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdoptChar = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean
  ) => {
    const key = `${source}:${fileId}:adopt`;
    setBusyKey(key);
    setToast(null);
    try {
      const jsonText = await fetchHubFileText(source, fileId, compressed);
      const bundle = parseSillyTavernOrNativeJson(jsonText);
      onAdoptCharacter(bundle.card);
      if (source === 'repo') {
        setRepoItems((prev) =>
          prev.map((it) =>
            it.fileId === fileId ? { ...it, downloadCount: it.downloadCount + 1 } : it
          )
        );
      }
      showToast('ok', `已成功领养学伴「${bundle.card.name}」并切换陪伴！`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : '领养角色卡失败，请稍后重试。'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handlePreviewFile = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean,
    fileName: string,
    fileKind: HubFileKind,
    mimeType: string
  ) => {
    const key = `${source}:${fileId}:preview`;
    setBusyKey(key);
    try {
      if (fileKind === 'image') {
        const bytes = await fetchHubFileBytes(source, fileId, compressed);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy.buffer], { type: mimeType || 'image/webp' });
        const url = URL.createObjectURL(blob);
        setPreview({ kind: 'image', title: fileName, imageUrl: url });
      } else {
        const text = await fetchHubFileText(source, fileId, compressed);
        setPreview({ kind: 'text', title: fileName, textContent: text });
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '预览文件失败。');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadFile = async (
    source: 'announcement' | 'repo',
    fileId: string,
    compressed: boolean,
    fileName: string,
    mimeType: string
  ) => {
    const key = `${source}:${fileId}:dl`;
    setBusyKey(key);
    try {
      const bytes = await fetchHubFileBytes(source, fileId, compressed);
      triggerBrowserFileDownload(bytes, fileName, mimeType);
      if (source === 'repo') {
        setRepoItems((prev) =>
          prev.map((it) =>
            it.fileId === fileId ? { ...it, downloadCount: it.downloadCount + 1 } : it
          )
        );
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '下载文件失败。');
    } finally {
      setBusyKey(null);
    }
  };

  // === Admin Announcement CRUD ===
  const openCreateAnnouncement = () => {
    setEditingAnnId(null);
    setAnnTitle('');
    setAnnContent('');
    setAnnBadge('置顶通知');
    setAnnDisplayMode('modal');
    setAnnPinned(true);
    setAnnStartNow(true);
    setAnnStartLocal(toDatetimeLocalValue(Date.now()));
    setAnnEndPreset('permanent');
    setAnnEndLocal(toDatetimeLocalValue(Date.now() + 7 * 86_400_000));
    setAnnAttachments([]);
    setEditorOpen(true);
  };

  const openEditAnnouncement = (item: AnnouncementItem) => {
    setEditingAnnId(item.id);
    setAnnTitle(item.title);
    setAnnContent(item.content);
    setAnnBadge(item.badge);
    setAnnDisplayMode(item.displayMode);
    setAnnPinned(item.pinned);
    setAnnStartNow(false);
    setAnnStartLocal(toDatetimeLocalValue(item.startAtMs));
    if (item.endAtMs === null) {
      setAnnEndPreset('permanent');
      setAnnEndLocal(toDatetimeLocalValue(Date.now() + 7 * 86_400_000));
    } else {
      setAnnEndPreset('custom');
      setAnnEndLocal(toDatetimeLocalValue(item.endAtMs));
    }
    setAnnAttachments(item.attachments);
    setEditorOpen(true);
  };

  const handleUploadAnnouncementFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !adminPassword) return;
    setAnnUploadingFile(true);
    setToast(null);
    try {
      const added: AnnouncementAttachment[] = [];
      for (const f of files.slice(0, 6)) {
        const prepared = await prepareFileForHubUpload(f);
        const res = await uploadAnnouncementAttachment(adminPassword, prepared);
        added.push(res.attachment);
      }
      setAnnAttachments((prev) => [...prev, ...added]);
      showToast('ok', `已上传 ${added.length} 个公告附件。`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '上传公告附件失败。');
    } finally {
      setAnnUploadingFile(false);
    }
  };

  const toggleLinkRepoFile = (repoItem: PublicRepoItem) => {
    setAnnAttachments((prev) => {
      const exists = prev.some(
        (a) => a.source === 'repo' && a.fileId === repoItem.fileId
      );
      if (exists) {
        return prev.filter(
          (a) => !(a.source === 'repo' && a.fileId === repoItem.fileId)
        );
      }
      return [
        ...prev,
        {
          fileId: repoItem.fileId,
          source: 'repo',
          repoItemId: repoItem.id,
          fileName: repoItem.fileName,
          fileKind: repoItem.fileKind,
          mimeType: repoItem.mimeType,
          compressed: repoItem.compressed,
          rawBytes: repoItem.rawBytes,
          storedBytes: repoItem.storedBytes,
          sha256: repoItem.sha256,
          summaryMeta: repoItem.summaryMeta,
        },
      ];
    });
  };

  const handleSaveAnnouncement = async () => {
    if (!adminPassword) return;
    const title = annTitle.trim();
    const content = annContent.trim();
    if (!title || !content) {
      showToast('err', '请填写公告标题与正文内容。');
      return;
    }

    const startAtMs = annStartNow
      ? Date.now()
      : new Date(annStartLocal).getTime();
    if (!Number.isFinite(startAtMs)) {
      showToast('err', '生效时间格式无效。');
      return;
    }

    let endAtMs: number | null = null;
    if (annEndPreset === '24h') endAtMs = startAtMs + 24 * 3_600_000;
    else if (annEndPreset === '3d') endAtMs = startAtMs + 3 * 86_400_000;
    else if (annEndPreset === '7d') endAtMs = startAtMs + 7 * 86_400_000;
    else if (annEndPreset === '30d') endAtMs = startAtMs + 30 * 86_400_000;
    else if (annEndPreset === 'custom') {
      const parsed = new Date(annEndLocal).getTime();
      if (!Number.isFinite(parsed) || parsed <= startAtMs) {
        showToast('err', '自定义截止时间必须晚于生效时间。');
        return;
      }
      endAtMs = parsed;
    }

    const payload = {
      title,
      content,
      badge: annBadge,
      displayMode: annDisplayMode,
      pinned: annPinned,
      startAtMs,
      endAtMs,
      attachments: annAttachments.map((a) => ({
        fileId: a.fileId,
        source: a.source,
      })),
    };

    setAnnSaving(true);
    setToast(null);
    try {
      if (editingAnnId) {
        await updateAdminAnnouncement(adminPassword, editingAnnId, payload);
        showToast('ok', '公告已更新，全站生效。');
      } else {
        await createAdminAnnouncement(adminPassword, payload);
        showToast('ok', '新公告已发布，全站生效。');
      }
      setEditorOpen(false);
      await loadAnnouncements(true, adminPassword);
      onAnnouncementsChanged?.();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '保存公告失败。');
    } finally {
      setAnnSaving(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    if (!adminPassword) return;
    setBusyKey(`del-ann:${id}`);
    try {
      await deleteAdminAnnouncement(adminPassword, id);
      setConfirmDeleteAnnId(null);
      showToast('ok', '公告已删除并清理关联孤立附件。');
      await loadAnnouncements(true, adminPassword);
      onAnnouncementsChanged?.();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '删除公告失败。');
    } finally {
      setBusyKey(null);
    }
  };

  // === Public Repo Upload / Upvote / Delete / Admin Controls ===
  const handleSubmitRepoUpload = async () => {
    if (!allowPublicUpload && !isAdmin) {
      showToast('err', '站长已暂时关闭游客上传。');
      return;
    }
    setUploadingRepo(true);
    setToast(null);
    try {
      let prepared;
      let fallbackTitle = '';
      if (uploadMode === 'local_bank') {
        const bank = localBanks.find((b) => b.id === selectedBankId);
        if (!bank) {
          throw new Error('请先选择要分享的本地题库。');
        }
        prepared = prepareLocalBankForHubUpload(bank);
        fallbackTitle = bank.name;
      } else {
        if (!uploadFile) {
          throw new Error('请先选择或拖拽要上传的本地文件。');
        }
        prepared = await prepareFileForHubUpload(uploadFile);
        fallbackTitle =
          prepared.summaryMeta?.bankName ||
          prepared.summaryMeta?.characterName ||
          uploadFile.name.replace(/\.[^.]+$/, '');
      }

      const finalTitle = (uploadTitle.trim() || fallbackTitle).slice(0, 80);
      const res = await uploadPublicRepoItem(
        {
          ...prepared,
          title: finalTitle,
          description: uploadDesc.trim().slice(0, 400),
          uploaderName: uploadNickname.trim().slice(0, 32) || '匿名医学生',
          uploaderClientId: clientId,
        },
        isAdmin ? adminPassword : undefined
      );

      setRepoItems((prev) => [res.item, ...prev]);
      setUploadFormOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      setUploadDesc('');
      showToast('ok', `「${res.item.title}」已成功上传至公共共享仓库！`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '上传分享失败，请重试。');
    } finally {
      setUploadingRepo(false);
    }
  };

  const handleToggleUpvote = async (item: PublicRepoItem) => {
    try {
      const res = await togglePublicRepoUpvote(item.id, clientId);
      setRepoItems((prev) =>
        prev.map((it) => {
          if (it.id !== item.id) return it;
          const set = new Set(it.upvoterClientIds);
          if (res.upvoted) set.add(clientId);
          else set.delete(clientId);
          return { ...it, upvoterClientIds: Array.from(set) };
        })
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '点赞失败');
    }
  };

  const handleDeleteRepo = async (item: PublicRepoItem) => {
    setBusyKey(`del-repo:${item.id}`);
    try {
      await deletePublicRepoItem(
        item.id,
        clientId,
        isAdmin ? adminPassword : undefined
      );
      setRepoItems((prev) => prev.filter((it) => it.id !== item.id));
      setConfirmDeleteRepoId(null);
      showToast('ok', `已删除共享条目「${item.title}」。`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleFeatured = async (item: PublicRepoItem) => {
    if (!isAdmin || !adminPassword) return;
    try {
      const res = await patchAdminRepoItem(adminPassword, item.id, {
        featured: !item.featured,
      });
      setRepoItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      showToast('ok', res.item.featured ? '已设为站长精选置顶。' : '已取消精选置顶。');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleSaveRepoEdit = async (itemId: string) => {
    if (!isAdmin || !adminPassword) return;
    try {
      const res = await patchAdminRepoItem(adminPassword, itemId, {
        title: editRepoTitle.trim(),
        description: editRepoDesc.trim(),
      });
      setRepoItems((prev) => prev.map((it) => (it.id === itemId ? res.item : it)));
      setEditingRepoId(null);
      showToast('ok', '已更新条目信息。');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '更新失败');
    }
  };

  const handleToggleAllowPublicUpload = async () => {
    if (!isAdmin || !adminPassword) return;
    const next = !allowPublicUpload;
    try {
      const res = await updateAdminRepoSettings(adminPassword, next);
      setAllowPublicUpload(res.allowPublicUpload);
      showToast(
        'ok',
        res.allowPublicUpload ? '已恢复全员游客上传。' : '已暂停普通用户上传（站长仍可上传）。'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '切换开关失败');
    }
  };

  const handleDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setRepoDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) {
      setUploadFile(f);
      if (!uploadTitle.trim()) {
        setUploadTitle(f.name.replace(/\.[^.]+$/, ''));
      }
    }
  };

  const canUploadNow = allowPublicUpload || isAdmin;

  return createPortal(
    <>
      <div
        data-testid="hub-modal"
        className="fixed inset-0 z-[68] flex items-center justify-center p-2 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
        role="dialog"
        aria-modal="true"
        aria-label="站长公告与全员共享仓库"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-4xl max-h-[90dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
        >
          {/* Top Header + Clean Segmented Tab Switcher */}
          <header className="px-4 sm:px-6 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2.5 bg-surface shrink-0">
            <div className="inline-flex items-center p-1 rounded-xl bg-elevated border border-line">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'announcements'}
                data-testid="hub-tab-announcements"
                onClick={() => setActiveTab('announcements')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeTab === 'announcements'
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                站长公告
                {announcements.length > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      activeTab === 'announcements'
                        ? 'bg-white/20 text-white'
                        : 'bg-subtle text-ink-3'
                    }`}
                  >
                    {announcements.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'repo'}
                data-testid="hub-tab-repo"
                onClick={() => setActiveTab('repo')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeTab === 'repo'
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Package className="w-3.5 h-3.5" aria-hidden="true" />
                共享仓库
                {repoItems.length > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      activeTab === 'repo'
                        ? 'bg-white/20 text-white'
                        : 'bg-subtle text-ink-3'
                    }`}
                  >
                    {repoItems.length}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void loadAnnouncements(isAdmin, adminPassword);
                  void loadRepo();
                }}
                aria-label="刷新公告与共享仓库"
                title="刷新数据"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${annLoading || repoLoading ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭公告与共享仓库"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Global Toast / Admin Memory Storage Notice */}
          {(toast || (isAdmin && storageMode === 'memory')) && (
            <div className="px-4 sm:px-6 pt-3 space-y-2 shrink-0">
              {isAdmin && storageMode === 'memory' && (
                <div className="px-3 py-2 rounded-xl text-xs bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    当前为内存预览模式：配置 <strong>HUB_ADMIN_PASSWORD</strong>、
                    <strong>HUB_GITHUB_TOKEN</strong>、<strong>HUB_GITHUB_REPO</strong> 三个 Secrets 后自动升级为休眠重启永不丢失。
                  </span>
                </div>
              )}
              {toast && (
                <div
                  data-testid="hub-toast"
                  className={`px-3 py-2 rounded-xl text-xs border flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 ${
                    toast.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <span className="min-w-0 flex-1">{toast.text}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {toast.type === 'ok' && toast.showGoPractice && (
                      <button
                        type="button"
                        data-testid="hub-toast-go-practice-btn"
                        onClick={() => {
                          if (onGoPractice) onGoPractice();
                          else onClose();
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-semibold text-white bg-brand hover:bg-brand-hover transition-colors whitespace-nowrap cursor-pointer"
                      >
                        去刷这套题 →
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setToast(null)}
                      aria-label="关闭提示"
                      className="p-0.5 hover:opacity-75 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Main Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
            {/* ==================== TAB 1: ANNOUNCEMENTS ==================== */}
            {activeTab === 'announcements' && (
              <>
                {isAdmin && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: '全部' },
                          { id: 'active', label: '生效中' },
                          { id: 'scheduled', label: '未到时间' },
                          { id: 'expired', label: '已过期' },
                        ] as Array<{ id: AdminStatusFilter; label: string }>
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAdminStatusFilter(tab.id)}
                          className={`h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            adminStatusFilter === tab.id
                              ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                              : 'bg-elevated border-line text-ink-2 hover:text-ink'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={openCreateAnnouncement}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-white bg-brand hover:bg-brand-hover transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      发布新公告
                    </button>
                  </div>
                )}

                {/* Admin Announcement Create / Edit Form */}
                {isAdmin && editorOpen && (
                  <div className="p-4 rounded-2xl bg-elevated border border-brand-border space-y-3.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-ink">
                        {editingAnnId ? '编辑公告 / 延长时间' : '发布全站新公告'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEditorOpen(false)}
                        className="text-xs text-ink-3 hover:text-ink cursor-pointer"
                      >
                        取消
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-ink-2">公告标题</span>
                        <input
                          type="text"
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          maxLength={80}
                          placeholder="例如：2026 医学统计学冲刺新题库上线"
                          className="w-full h-9 px-3 text-sm bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                        />
                      </label>

                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-ink-2">公告正文</span>
                        <textarea
                          rows={4}
                          value={annContent}
                          onChange={(e) => setAnnContent(e.target.value)}
                          maxLength={4000}
                          placeholder="支持换行排版，可搭配下方附件让同学一键导入题库或领养学伴"
                          className="w-full p-3 text-sm bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand resize-y"
                        />
                      </label>

                      <div className="space-y-1">
                        <span className="text-xs font-medium text-ink-2 block">徽章标签</span>
                        <div className="flex flex-wrap gap-1.5">
                          {HUB_BADGE_OPTIONS.map((b) => (
                            <button
                              key={b}
                              type="button"
                              onClick={() => setAnnBadge(b)}
                              className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer ${
                                annBadge === b
                                  ? 'bg-brand text-white border-brand'
                                  : 'bg-surface border-line text-ink-2 hover:text-ink'
                              }`}
                            >
                              {b}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-xs font-medium text-ink-2 block">展示方式</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setAnnDisplayMode('modal')}
                            className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer ${
                              annDisplayMode === 'modal'
                                ? 'bg-brand text-white border-brand'
                                : 'bg-surface border-line text-ink-2'
                            }`}
                          >
                            重要弹窗
                          </button>
                          <button
                            type="button"
                            onClick={() => setAnnDisplayMode('banner')}
                            className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer ${
                              annDisplayMode === 'banner'
                                ? 'bg-brand text-white border-brand'
                                : 'bg-surface border-line text-ink-2'
                            }`}
                          >
                            顶部轻横幅
                          </button>
                          <label className="inline-flex items-center gap-1.5 text-xs text-ink-2 ml-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={annPinned}
                              onChange={(e) => setAnnPinned(e.target.checked)}
                              className="rounded border-line"
                            />
                            置顶
                          </label>
                        </div>
                      </div>

                      {/* Start time */}
                      <div className="space-y-1">
                        <span className="text-xs font-medium text-ink-2 block">生效时间</span>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs text-ink-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={annStartNow}
                              onChange={(e) => setAnnStartNow(e.target.checked)}
                            />
                            立即生效
                          </label>
                          {!annStartNow && (
                            <input
                              type="datetime-local"
                              value={annStartLocal}
                              onChange={(e) => setAnnStartLocal(e.target.value)}
                              className="h-8 px-2 text-xs bg-surface border border-line rounded-lg text-ink"
                            />
                          )}
                        </div>
                      </div>

                      {/* End time */}
                      <div className="space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-ink-2 block">截止时间</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'permanent', label: '永久有效（手动删才消失）' },
                              { id: '24h', label: '24小时' },
                              { id: '3d', label: '3天' },
                              { id: '7d', label: '7天' },
                              { id: '30d', label: '30天' },
                              { id: 'custom', label: '自定义截止' },
                            ] as Array<{ id: EndPreset; label: string }>
                          ).map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setAnnEndPreset(preset.id)}
                              className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer ${
                                annEndPreset === preset.id
                                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                  : 'bg-surface border-line text-ink-2 hover:text-ink'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                          {annEndPreset === 'custom' && (
                            <input
                              type="datetime-local"
                              value={annEndLocal}
                              onChange={(e) => setAnnEndLocal(e.target.value)}
                              className="h-8 px-2 text-xs bg-surface border border-line rounded-lg text-ink"
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Attachments: direct upload + link from shared repo */}
                    <div className="space-y-2 pt-2 border-t border-line-soft">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-2">
                          公告附件（支持题库/角色卡 JSON 自动脱敏压缩、图片压 WebP、文档）
                        </span>
                        <button
                          type="button"
                          disabled={annUploadingFile}
                          onClick={() => annFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                        >
                          {annUploadingFile ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          上传本地附件
                        </button>
                        <input
                          ref={annFileInputRef}
                          type="file"
                          multiple
                          accept=".json,.xlsx,.csv,.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => void handleUploadAnnouncementFile(e)}
                          className="hidden"
                        />
                      </div>

                      {annAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {annAttachments.map((att) => (
                            <span
                              key={`${att.source}-${att.fileId}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface border border-line text-xs"
                            >
                              <Paperclip className="w-3 h-3 text-brand-text" />
                              <span className="max-w-[180px] truncate">{att.fileName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setAnnAttachments((prev) =>
                                    prev.filter(
                                      (a) =>
                                        !(a.source === att.source && a.fileId === att.fileId)
                                    )
                                  )
                                }
                                aria-label={`移除附件 ${att.fileName}`}
                                className="text-ink-3 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {repoItems.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[11px] text-ink-3 inline-flex items-center gap-1">
                            <Link2 className="w-3 h-3" />
                            或快捷关联共享仓库里的现成文件：
                          </span>
                          <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded-lg bg-surface border border-line-soft">
                            {repoItems.slice(0, 20).map((r) => {
                              const linked = annAttachments.some(
                                (a) => a.source === 'repo' && a.fileId === r.fileId
                              );
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => toggleLinkRepoFile(r)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors ${
                                    linked
                                      ? 'bg-brand-soft border-brand-border text-brand-text font-medium'
                                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                  }`}
                                >
                                  {linked && <Check className="w-3 h-3" />}
                                  <span className="max-w-[160px] truncate">{r.title}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditorOpen(false)}
                        className="h-9 px-3.5 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg hover:bg-subtle cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={annSaving}
                        onClick={() => void handleSaveAnnouncement()}
                        className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {annSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {editingAnnId ? '保存修改' : '立即发布'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Announcements List */}
                {annLoading ? (
                  <div className="py-12 text-center text-sm text-ink-3 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在加载站长公告…
                  </div>
                ) : annError ? (
                  <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
                    {annError}
                  </div>
                ) : filteredAnnouncements.length === 0 ? (
                  <div className="py-12 text-center space-y-2 bg-elevated/50 border border-line-soft rounded-2xl">
                    <Megaphone className="w-8 h-8 text-ink-3 mx-auto opacity-60" />
                    <p className="text-sm font-medium text-ink-2">当前暂无生效中的公告</p>
                    <p className="text-xs text-ink-3">
                      可以切到「📦 共享仓库」浏览全站同学分享的题库与复习资料
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredAnnouncements.map((item) => (
                      <article
                        key={item.id}
                        className="p-4 rounded-2xl bg-surface border border-line space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${getBadgeClassName(
                                  item.badge
                                )}`}
                              >
                                {item.badge}
                              </span>
                              {item.pinned && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded bg-amber-500/12 text-amber-700 dark:text-amber-300">
                                  <Pin className="w-3 h-3" /> 置顶
                                </span>
                              )}
                              {isAdmin && item.status && (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${
                                    item.status === 'active'
                                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                      : item.status === 'scheduled'
                                      ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                                      : 'bg-subtle text-ink-3'
                                  }`}
                                >
                                  {item.status === 'active'
                                    ? '生效中'
                                    : item.status === 'scheduled'
                                    ? '定时未开始'
                                    : '已过期'}
                                </span>
                              )}
                              {isAdmin && (
                                <span className="text-[10px] text-ink-3">
                                  {item.displayMode === 'modal' ? '弹窗提醒' : '顶部横幅'}
                                </span>
                              )}
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-ink">
                              {item.title}
                            </h3>
                            <p className="text-[11px] text-ink-3 flex flex-wrap items-center gap-x-2">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatHubDateTime(item.updatedAtMs)}
                              </span>
                              <span>
                                ·{' '}
                                {item.endAtMs === null
                                  ? '永久有效'
                                  : `截止 ${formatHubDateTime(item.endAtMs)}`}
                              </span>
                            </p>
                          </div>

                          {isAdmin && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditAnnouncement(item)}
                                className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-xs text-ink-2 hover:text-ink bg-elevated border border-line cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                编辑
                              </button>
                              {confirmDeleteAnnId === item.id ? (
                                <button
                                  type="button"
                                  disabled={busyKey === `del-ann:${item.id}`}
                                  onClick={() => void handleDeleteAnnouncement(item.id)}
                                  className="h-7 px-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
                                >
                                  确认删除
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAnnId(item.id)}
                                  aria-label={`删除公告 ${item.title}`}
                                  className="h-7 w-7 flex items-center justify-center rounded-lg text-ink-3 hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm text-ink-2 leading-relaxed whitespace-pre-wrap break-words">
                          {item.content}
                        </p>

                        {item.attachments.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {item.attachments.map((att) => (
                              <AnnouncementAttachmentRow
                                key={`${att.source}-${att.fileId}`}
                                att={att}
                                busyKey={busyKey}
                                onImportBank={(s, id, c) =>
                                  void handleImportBank(s, id, c)
                                }
                                onAdoptCharacter={(s, id, c) =>
                                  void handleAdoptChar(s, id, c)
                                }
                                onPreviewFile={(s, id, c, n, k, m) =>
                                  void handlePreviewFile(s, id, c, n, k, m)
                                }
                                onDownloadFile={(s, id, c, n, m) =>
                                  void handleDownloadFile(s, id, c, n, m)
                                }
                              />
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* ==================== TAB 2: PUBLIC SHARED REPOSITORY ==================== */}
            {activeTab === 'repo' && (
              <>
                {/* Top Search + Upload CTA + Admin Public Upload Toggle */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="w-4 h-4 text-ink-3 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="搜索题库名称、简介或分享者昵称…"
                      aria-label="搜索共享仓库资源"
                      className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm bg-elevated border border-line rounded-xl text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleToggleAllowPublicUpload()}
                        className={`h-9 px-3 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                          allowPublicUpload
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        游客上传：{allowPublicUpload ? '已开启' : '已暂停'}
                      </button>
                    )}

                    {canUploadNow ? (
                      <button
                        type="button"
                        data-testid="hub-repo-upload-toggle-btn"
                        onClick={() => setUploadFormOpen((v) => !v)}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        {uploadFormOpen ? '收起上传表单' : '上传分享'}
                      </button>
                    ) : (
                      <span className="inline-flex items-center h-9 px-3 rounded-xl text-xs font-medium bg-elevated border border-line text-ink-3">
                        站长已暂时关闭游客上传
                      </span>
                    )}
                  </div>
                </div>

                {/* Dual-Mode Upload Form */}
                {uploadFormOpen && canUploadNow && (
                  <div
                    data-testid="hub-repo-upload-form"
                    className="p-4 rounded-2xl bg-elevated border border-brand-border space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex p-0.5 rounded-lg bg-surface border border-line">
                        <button
                          type="button"
                          onClick={() => setUploadMode('local_bank')}
                          className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            uploadMode === 'local_bank'
                              ? 'bg-brand text-white'
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          📚 一键投递我的题库
                        </button>
                        <button
                          type="button"
                          onClick={() => setUploadMode('local_file')}
                          className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            uploadMode === 'local_file'
                              ? 'bg-brand text-white'
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          📎 上传本地文件
                        </button>
                      </div>
                      <span className="text-[11px] text-ink-3">
                        单文件 ≤ 5 MB · 自动脱敏个人进度与 API Key
                      </span>
                    </div>

                    {uploadMode === 'local_bank' ? (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-ink-2">选择要投递的本地题库</span>
                        {localBanks.length === 0 ? (
                          <p className="text-xs text-ink-3">当前暂无本地题库，可切换「上传本地文件」。</p>
                        ) : (
                          <select
                            value={selectedBankId}
                            onChange={(e) => {
                              setSelectedBankId(e.target.value);
                              const picked = localBanks.find((b) => b.id === e.target.value);
                              if (picked && !uploadTitle.trim()) {
                                setUploadTitle(picked.name);
                              }
                            }}
                            className="w-full h-9 px-3 text-xs sm:text-sm bg-surface border border-line rounded-lg text-ink"
                          >
                            {localBanks.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}（共 {b.questions.length} 题）
                              </option>
                            ))}
                          </select>
                        )}
                      </label>
                    ) : (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setRepoDragActive(true);
                        }}
                        onDragLeave={() => setRepoDragActive(false)}
                        onDrop={handleDropFile}
                        onClick={() => repoFileInputRef.current?.click()}
                        className={`p-4 rounded-xl border-2 border-dashed text-center cursor-pointer transition-colors ${
                          repoDragActive
                            ? 'border-brand bg-brand-soft/40'
                            : 'border-line bg-surface hover:border-brand-border'
                        }`}
                      >
                        <Upload className="w-5 h-5 text-brand-text mx-auto mb-1" />
                        <p className="text-xs sm:text-sm font-medium text-ink">
                          {uploadFile
                            ? `已选择：${uploadFile.name}（${formatFileSize(uploadFile.size)}）`
                            : '点击或拖拽文件到这里上传'}
                        </p>
                        <p className="text-[11px] text-ink-3 mt-0.5">
                          支持 .json（题库/角色卡自动识别）、.xlsx/.csv、.pdf/.docx/.txt/.md 及图片（自动压 WebP）
                        </p>
                        <input
                          ref={repoFileInputRef}
                          type="file"
                          accept=".json,.xlsx,.csv,.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            setUploadFile(f);
                            if (f && !uploadTitle.trim()) {
                              setUploadTitle(f.name.replace(/\.[^.]+$/, ''));
                            }
                          }}
                          className="hidden"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-ink-2">资源标题（可选，留空自动用题库/文件名）</span>
                        <input
                          type="text"
                          value={uploadTitle}
                          onChange={(e) => setUploadTitle(e.target.value)}
                          maxLength={80}
                          placeholder="例如：内科学呼吸系统高频真题 120 题"
                          className="w-full h-9 px-3 text-xs sm:text-sm bg-surface border border-line rounded-lg text-ink"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-ink-2">分享者昵称</span>
                        <input
                          type="text"
                          value={uploadNickname}
                          onChange={(e) => setUploadNickname(e.target.value)}
                          maxLength={32}
                          placeholder="例如：临床22级小陈"
                          className="w-full h-9 px-3 text-xs sm:text-sm bg-surface border border-line rounded-lg text-ink"
                        />
                      </label>
                      <label className="block space-y-1 sm:col-span-3">
                        <span className="text-xs font-medium text-ink-2">一句话简介（选填）</span>
                        <input
                          type="text"
                          value={uploadDesc}
                          onChange={(e) => setUploadDesc(e.target.value)}
                          maxLength={400}
                          placeholder="适合期末复习/考研一轮，已人工核校答案与解析"
                          className="w-full h-9 px-3 text-xs sm:text-sm bg-surface border border-line rounded-lg text-ink"
                        />
                      </label>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setUploadFormOpen(false)}
                        className="h-9 px-3.5 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg hover:bg-subtle cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={
                          uploadingRepo ||
                          (uploadMode === 'local_bank' && localBanks.length === 0)
                        }
                        onClick={() => void handleSubmitRepoUpload()}
                        className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {uploadingRepo ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Upload className="w-4 h-4" />
                        )}
                        {uploadingRepo ? '正在压缩并上传…' : '确认上传分享'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Compact single-row type filter pills + sort dropdown */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: '全部类型' },
                        { id: 'quiz_bank', label: '题库' },
                        { id: 'character_card', label: '角色卡' },
                        { id: 'doc', label: '笔记文档' },
                        { id: 'image', label: '图片导图' },
                      ] as Array<{ id: RepoTypeFilter; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setRepoTypeFilter(t.id)}
                        className={`h-7 px-2.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                          repoTypeFilter === t.id
                            ? 'bg-brand text-white border-brand'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-1 text-xs shrink-0 ml-auto">
                    <span className="text-ink-3">排序：</span>
                    <select
                      value={repoSort}
                      onChange={(e) => setRepoSort(e.target.value as RepoSortMode)}
                      aria-label="共享仓库排序方式"
                      className="h-7 px-2 text-xs bg-elevated border border-line rounded-lg text-ink"
                    >
                      <option value="featured">站长精选</option>
                      <option value="newest">最新上传</option>
                      <option value="downloads">最多导入</option>
                    </select>
                  </div>
                </div>

                {/* Shared Repo List */}
                {repoLoading ? (
                  <div className="py-12 text-center text-sm text-ink-3 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在加载共享仓库…
                  </div>
                ) : repoError ? (
                  <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
                    {repoError}
                  </div>
                ) : filteredRepoItems.length === 0 ? (
                  <div className="py-12 text-center space-y-2 bg-elevated/50 border border-line-soft rounded-2xl">
                    <Package className="w-8 h-8 text-ink-3 mx-auto opacity-60" />
                    <p className="text-sm font-medium text-ink-2">
                      {repoItems.length === 0
                        ? '共享仓库还是空的，快来投递第一份题库或笔记吧！'
                        : '当前筛选条件下暂无匹配的共享资源'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredRepoItems.map((item) => {
                      const Icon = getFileKindIcon(item.fileKind);
                      const isOwner =
                        Boolean(clientId) &&
                        Boolean(item.uploaderClientId) &&
                        item.uploaderClientId === clientId;
                      const upvoted = item.upvoterClientIds.includes(clientId);
                      const bankSummary = formatTypeBreakdownSummary(item.summaryMeta);
                      const samples = item.summaryMeta?.sampleQuestions ?? [];
                      const samplesOpen = Boolean(expandedSampleIds[item.id]);
                      const busyPrefix = `repo:${item.fileId}`;
                      const isBusy = busyKey !== null && busyKey.startsWith(busyPrefix);

                      return (
                        <article
                          key={item.id}
                          className={`p-3.5 sm:p-4 rounded-2xl bg-surface border transition-colors space-y-2.5 ${
                            item.featured ? 'border-amber-400/60' : 'border-line'
                          }`}
                        >
                          {editingRepoId === item.id ? (
                            <div className="space-y-2.5 p-2 rounded-xl bg-elevated border border-brand-border">
                              <input
                                type="text"
                                value={editRepoTitle}
                                onChange={(e) => setEditRepoTitle(e.target.value)}
                                maxLength={80}
                                placeholder="资源标题"
                                className="w-full h-8 px-2.5 text-xs bg-surface border border-line rounded-lg text-ink"
                              />
                              <input
                                type="text"
                                value={editRepoDesc}
                                onChange={(e) => setEditRepoDesc(e.target.value)}
                                maxLength={400}
                                placeholder="简介"
                                className="w-full h-8 px-2.5 text-xs bg-surface border border-line rounded-lg text-ink"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingRepoId(null)}
                                  className="h-7 px-2.5 text-xs bg-surface border border-line rounded-lg cursor-pointer"
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveRepoEdit(item.id)}
                                  className="h-7 px-3 text-xs font-semibold text-white bg-brand rounded-lg cursor-pointer"
                                >
                                  保存
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0 mt-0.5">
                                    <Icon
                                      className="w-4 h-4 text-brand-text"
                                      aria-hidden="true"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <h3 className="text-sm sm:text-base font-bold text-ink break-words">
                                        {item.title}
                                      </h3>
                                      {item.featured && (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                          <Award className="w-3 h-3" /> 站长精选
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-ink-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                      <span>{item.uploaderName}</span>
                                      <span>· {formatHubRelativeTime(item.createdAtMs)}</span>
                                      <span>· {formatFileSize(item.rawBytes)}</span>
                                      <span className="tabular-nums">
                                        · {item.downloadCount} 次导入/下载
                                      </span>
                                    </p>
                                  </div>
                                </div>

                                {/* Top-right owner / admin actions */}
                                <div className="flex items-center gap-1 shrink-0">
                                  {isAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleFeatured(item)}
                                        title={item.featured ? '取消精选置顶' : '设为站长精选置顶'}
                                        className={`h-7 px-2 rounded-lg text-[11px] font-medium border cursor-pointer ${
                                          item.featured
                                            ? 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                                            : 'bg-elevated border-line text-ink-3 hover:text-ink'
                                        }`}
                                      >
                                        🏅 精选
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingRepoId(item.id);
                                          setEditRepoTitle(item.title);
                                          setEditRepoDesc(item.description);
                                        }}
                                        aria-label={`编辑 ${item.title}`}
                                        className="h-7 w-7 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  {(isOwner || isAdmin) &&
                                    (confirmDeleteRepoId === item.id ? (
                                      <button
                                        type="button"
                                        disabled={busyKey === `del-repo:${item.id}`}
                                        onClick={() => void handleDeleteRepo(item)}
                                        className="h-7 px-2 rounded-lg text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
                                      >
                                        确认删
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteRepoId(item.id)}
                                        aria-label={`删除 ${item.title}`}
                                        className="h-7 px-2 rounded-lg text-[11px] text-ink-3 hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                                      >
                                        删除
                                      </button>
                                    ))}
                                </div>
                              </div>

                              {item.description && (
                                <p className="text-xs text-ink-2 leading-relaxed">
                                  {item.description}
                                </p>
                              )}

                              {/* Quiz Bank Breakdown + 3-sample preview toggle */}
                              {item.fileKind === 'quiz_bank' && bankSummary && (
                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-elevated/80 border border-line-soft text-xs">
                                  <span className="font-medium text-brand-text">
                                    {bankSummary}
                                  </span>
                                  {samples.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedSampleIds((prev) => ({
                                          ...prev,
                                          [item.id]: !prev[item.id],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-brand-text cursor-pointer"
                                    >
                                      👀 预览 {samples.length} 道样题
                                      {samplesOpen ? (
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}

                              {samplesOpen && samples.length > 0 && (
                                <div className="p-3 rounded-xl bg-elevated border border-line-soft space-y-2 text-xs">
                                  {samples.map((sq, idx) => (
                                    <div
                                      key={idx}
                                      className="pb-2 last:pb-0 border-b last:border-b-0 border-line-soft"
                                    >
                                      <span className="inline-block px-1.5 py-0.5 mr-1.5 text-[10px] font-semibold rounded bg-brand-soft text-brand-text">
                                        {getQuestionTypeShortLabel(sq.type)}
                                      </span>
                                      <span className="text-ink-2 leading-relaxed">
                                        {sq.stem}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Bottom Action Row */}
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleUpvote(item)}
                                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                    upvoted
                                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                  }`}
                                >
                                  <ThumbsUp className="w-3.5 h-3.5" />
                                  好用
                                  <span className="tabular-nums">
                                    {item.upvoterClientIds.length}
                                  </span>
                                </button>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {item.fileKind === 'quiz_bank' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleImportBank(
                                          'repo',
                                          item.fileId,
                                          item.compressed
                                        )
                                      }
                                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Sparkles className="w-3.5 h-3.5" />
                                      )}
                                      一键导入练习本
                                    </button>
                                  )}
                                  {item.fileKind === 'character_card' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleAdoptChar(
                                          'repo',
                                          item.fileId,
                                          item.compressed
                                        )
                                      }
                                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <UserCheck className="w-3.5 h-3.5" />
                                      )}
                                      一键领养学伴
                                    </button>
                                  )}
                                  {(item.fileKind === 'image' ||
                                    isPreviewableTextFile(item.fileName)) && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handlePreviewFile(
                                          'repo',
                                          item.fileId,
                                          item.compressed,
                                          item.fileName,
                                          item.fileKind,
                                          item.mimeType
                                        )
                                      }
                                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-ink bg-elevated border border-line hover:bg-subtle cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      {item.fileKind === 'image' ? '查看大图' : '在线预览'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleDownloadFile(
                                        'repo',
                                        item.fileId,
                                        item.compressed,
                                        item.fileName,
                                        item.mimeType
                                      )
                                    }
                                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-ink-2 hover:text-ink bg-elevated border border-line hover:bg-subtle cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    {item.fileKind === 'quiz_bank' ? '下载 .json' : '下载'}
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Discreet Collapsible Admin-Only Public Pool Control Panel */}
          {isAdmin && publicPoolPanelOpen && (
            <div
              data-testid="hub-admin-public-pool-panel"
              className="px-4 sm:px-6 py-2.5 border-t border-line bg-elevated flex flex-wrap items-center justify-between gap-3 text-xs shrink-0"
            >
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      (publicPoolStats?.enabled ?? true)
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-ink">
                    免Key公共池：
                    <span
                      className={
                        (publicPoolStats?.enabled ?? true)
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-300'
                      }
                    >
                      {(publicPoolStats?.enabled ?? true) ? '已开启' : '已暂停'}
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid="hub-admin-public-pool-toggle"
                    disabled={publicPoolToggling}
                    onClick={() => void handleTogglePublicPool()}
                    className="h-6 px-2 rounded-md text-[11px] font-medium bg-surface border border-line hover:border-brand-border hover:text-brand-text text-ink-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {publicPoolToggling
                      ? '切换中…'
                      : (publicPoolStats?.enabled ?? true)
                      ? '暂停公共池'
                      : '恢复开启'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-ink-2 tabular-nums">
                  {(() => {
                    const m35 = publicPoolStats?.models.find(
                      (m) => m.id === 'gemini-3.5-flash-lite'
                    );
                    const m31 = publicPoolStats?.models.find(
                      (m) => m.id === 'gemini-3.1-flash-lite'
                    );
                    return (
                      <>
                        <span>
                          3.5 FL：已用{' '}
                          <strong className="font-semibold text-ink">
                            {m35?.used ?? 0}
                          </strong>{' '}
                          / {m35?.limit ?? 500}
                        </span>
                        <span className="text-ink-3" aria-hidden="true">
                          ·
                        </span>
                        <span>
                          3.1 FL：已用{' '}
                          <strong className="font-semibold text-ink">
                            {m31?.used ?? 0}
                          </strong>{' '}
                          / {m31?.limit ?? 500}
                        </span>
                      </>
                    );
                  })()}
                </div>
              </div>

              <button
                type="button"
                data-testid="hub-admin-public-pool-refresh"
                disabled={publicPoolLoading}
                onClick={() => void handleRefreshPublicPoolStats()}
                title="刷新今日公共池消耗"
                aria-label="刷新今日公共池消耗"
                className="inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] text-ink-3 hover:text-ink hover:bg-subtle disabled:opacity-50 cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-3 h-3 ${publicPoolLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                刷新
              </button>
            </div>
          )}

          {/* Subtle Bottom Footer with 🔐 Admin Mode Unlock */}
          <footer className="px-4 sm:px-6 py-2.5 border-t border-line bg-elevated/70 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <span className="text-[11px] text-ink-3">
              同源免代理直连 · 所有题库分享自动脱敏个人进度与 API Key
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin ? (
                <div className="inline-flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="hub-admin-public-pool-pill"
                    onClick={() => {
                      const nextOpen = !publicPoolPanelOpen;
                      setPublicPoolPanelOpen(nextOpen);
                      if (nextOpen && !publicPoolStats) {
                        void handleRefreshPublicPoolStats();
                      }
                    }}
                    aria-expanded={publicPoolPanelOpen}
                    className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11px] font-medium border transition-colors tabular-nums cursor-pointer ${
                      publicPoolPanelOpen
                        ? 'bg-surface border-brand-border text-brand-text'
                        : 'bg-elevated border-line text-ink-2 hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        (publicPoolStats?.enabled ?? true)
                          ? 'bg-emerald-500'
                          : 'bg-amber-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {(publicPoolStats?.enabled ?? true) ? '公共池' : '公共池已暂停'} · 今日{' '}
                      {publicPoolStats?.totalUsed ?? 0}/{publicPoolStats?.totalLimit ?? 1000}
                    </span>
                    {publicPoolPanelOpen ? (
                      <ChevronUp className="w-3 h-3 opacity-70" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
                    )}
                  </button>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    站长模式已解锁（{storageMode === 'github' ? 'GitHub 永久存储' : '内存预览'}）
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAdminLogout()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-ink-2 hover:text-ink hover:bg-subtle cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    退出
                  </button>
                </div>
              ) : adminLoginOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAdminLogin();
                  }}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <input
                    type="password"
                    value={adminPwdInput}
                    onChange={(e) => setAdminPwdInput(e.target.value)}
                    placeholder="输入站长密码"
                    aria-label="输入站长密码"
                    autoFocus
                    className="h-7 w-36 px-2.5 text-xs bg-surface border border-line rounded-md text-ink focus:outline-none focus:border-brand"
                  />
                  <button
                    type="submit"
                    disabled={adminLoginLoading}
                    className="h-7 px-2.5 rounded-md text-xs font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                  >
                    {adminLoginLoading ? '验证中…' : '解锁'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminLoginOpen(false);
                      setAdminLoginError('');
                    }}
                    className="h-7 px-2 text-xs text-ink-3 hover:text-ink cursor-pointer"
                  >
                    取消
                  </button>
                  {adminLoginError && (
                    <span className="text-[11px] text-rose-600 dark:text-rose-400">
                      {adminLoginError}
                    </span>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  data-testid="hub-admin-unlock-btn"
                  onClick={() => {
                    setAdminLoginOpen(true);
                    setAdminLoginError('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink transition-colors cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  站长模式
                </button>
              )}
            </div>
          </footer>
        </div>
      </div>

      <HubFilePreviewOverlay preview={preview} onClose={closePreview} />
    </>,
    document.body
  );
}
