import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  Archive,
  Check,
  Download,
  FileArchive,
  FileJson,
  GitMerge,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import {
  exportFullCapsuleZip,
  exportLightweightCapsuleJson,
  formatLastBackupSummary,
  inspectCapsuleBackupFile,
  restoreCapsuleFullOverwrite,
  restoreCapsuleMergeBanksAndNotes,
  useTimeCapsuleStatus,
  type InspectedCapsuleBackup,
} from '../utils/timeCapsuleBackup';
import { formatModelBytes } from '../utils/modelDb';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface TimeCapsuleModalProps {
  open: boolean;
  onClose: () => void;
  onMergedBanksAndNotes: () => void;
}

export function TimeCapsuleModal({
  open,
  onClose,
  onMergedBanksAndNotes,
}: TimeCapsuleModalProps) {
  useBodyScrollLock(open);
  const { lastBackupAt, isOverdue } = useTimeCapsuleStatus();
  const [includeApiKeys, setIncludeApiKeys] = useState(false);
  const [exportBusy, setExportBusy] = useState<'json' | 'zip' | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState<'overwrite' | 'merge' | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [inspected, setInspected] = useState<InspectedCapsuleBackup | null>(
    null
  );
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setIncludeApiKeys(false);
      setInspected(null);
      setConfirmOverwrite(false);
      setFeedback(null);
      setIsDragging(false);
      setExportBusy(null);
      setInspectBusy(false);
      setRestoreBusy(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportBusy && !restoreBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, exportBusy, restoreBusy]);

  if (!open) return null;

  const handleExportJson = async () => {
    if (exportBusy || restoreBusy) return;
    setExportBusy('json');
    setFeedback(null);
    try {
      const res = await exportLightweightCapsuleJson(includeApiKeys);
      setFeedback({
        type: 'ok',
        text: `已导出轻量全站备份「${res.fileName}」（${
          includeApiKeys ? '含自定义 API 密钥' : '已安全脱敏 API 密钥'
        }）。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '导出轻量备份失败，请重试。',
      });
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportZip = async () => {
    if (exportBusy || restoreBusy) return;
    setExportBusy('zip');
    setFeedback(null);
    try {
      const res = await exportFullCapsuleZip(includeApiKeys);
      const mediaTotal =
        res.capsule.meta.mediaCounts.glbModels +
        res.capsule.meta.mediaCounts.live2dZips +
        res.capsule.meta.mediaCounts.paperSprites +
        res.capsule.meta.mediaCounts.avatarGallery;
      setFeedback({
        type: 'ok',
        text: `已打包导出「${res.fileName}」（含 ${mediaTotal} 项立绘/模型媒体资产${
          includeApiKeys ? '与 API 密钥' : '，API 密钥已脱敏'
        }）。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '打包完整备份失败，请重试。',
      });
    } finally {
      setExportBusy(null);
    }
  };

  const processSelectedFile = async (file: File) => {
    setInspectBusy(true);
    setConfirmOverwrite(false);
    setFeedback(null);
    try {
      const result = await inspectCapsuleBackupFile(file);
      setInspected(result);
    } catch (err) {
      setInspected(null);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '读取备份文件失败，请重试。',
      });
    } finally {
      setInspectBusy(false);
    }
  };

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processSelectedFile(file);
  };

  const handleConfirmOverwriteRestore = async () => {
    if (!inspected || restoreBusy) return;
    setRestoreBusy('overwrite');
    setFeedback(null);
    try {
      await restoreCapsuleFullOverwrite(inspected);
      setConfirmOverwrite(false);
      setFeedback({
        type: 'ok',
        text: '全量恢复完成！正在平滑刷新应用状态…',
      });
      window.setTimeout(() => {
        window.location.reload();
      }, 650);
    } catch (err) {
      setRestoreBusy(null);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : '全量恢复失败，已自动回滚至恢复前状态。',
      });
    }
  };

  const handleMergeRestore = () => {
    if (!inspected || restoreBusy) return;
    setRestoreBusy('merge');
    setFeedback(null);
    try {
      const summary = restoreCapsuleMergeBanksAndNotes(inspected);
      onMergedBanksAndNotes();
      setFeedback({
        type: 'ok',
        text: `安全合并完成：新增 ${summary.addedBanksCount} 套题库（跳过 ${summary.skippedDuplicateBanksCount} 套相同题库），新增 ${summary.addedNotesCount} 条防坑笔记、合并 ${summary.mergedNotesCount} 条笔记；你当前的做题进度与学伴亲密度已完整保留。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '合并恢复失败，请重试。',
      });
    } finally {
      setRestoreBusy(null);
    }
  };

  const mediaTotal = inspected
    ? inspected.capsule.meta.mediaCounts.glbModels +
      inspected.capsule.meta.mediaCounts.live2dZips +
      inspected.capsule.meta.mediaCounts.paperSprites +
      inspected.capsule.meta.mediaCounts.avatarGallery
    : 0;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="全站时光胶囊备份与恢复中心"
      onClick={() => {
        if (!exportBusy && !restoreBusy) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-4 border-b border-line flex items-center justify-between gap-3 bg-surface shrink-0 touch-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
              <Package className="w-4 h-4 text-brand-text" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-ink truncate">
                全站时光胶囊 · 备份与恢复
              </h2>
              <p className="text-xs text-ink-3 truncate">
                上次备份时间：{formatLastBackupSummary(lastBackupAt)}
                {isOverdue ? ' · 建议及时导出一次完整备份防丢失' : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(exportBusy || restoreBusy)}
            onClick={onClose}
            aria-label="关闭全站备份弹窗"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-5">
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed flex items-start justify-between gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-ok-bg border-ok-border text-ok-text'
                  : 'bg-err-bg border-err-border text-err-text'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="关闭提示"
                className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer mt-0.5"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Section 1: One-Click Export */}
          <section className="rounded-xl border border-line bg-elevated p-4 space-y-3.5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Download className="w-4 h-4 text-brand-text" aria-hidden="true" />
                一键打包当前全站学习数据
              </h3>
              <p className="text-xs text-ink-3 leading-relaxed">
                完整收录全部自定义题库、各库做题进度与错题本、题目防坑笔记、学伴角色（含多开场白）/亲密度/回忆录、角色扮演人设与世界书、自由闲聊记录、动作工坊脚本、Live2D 库及个性化偏好。
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-surface border border-line-soft cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeApiKeys}
                onChange={(e) => setIncludeApiKeys(e.target.checked)}
                className="mt-0.5 accent-brand cursor-pointer"
              />
              <span className="text-xs text-ink-2 leading-relaxed">
                <strong className="text-ink inline-flex items-center gap-1">
                  <KeyRound className="w-3 h-3 text-ink-3" aria-hidden="true" />
                  同时备份我的 API 密钥（含 Google Gemini 与自定义渠道）
                </strong>
                <span className="block text-[11px] text-ink-3 mt-0.5">
                  默认不勾选（自动脱敏 Google 与自定义密钥，防止备份文件分享或上传时泄露）；仅本人换新设备迁移时按需勾选。
                </span>
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={Boolean(exportBusy || restoreBusy)}
                onClick={() => void handleExportJson()}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs sm:text-sm font-semibold text-ink bg-surface hover:bg-subtle border border-line hover:border-brand-border rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {exportBusy === 'json' ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileJson className="w-4 h-4 text-brand-text" aria-hidden="true" />
                )}
                <span>导出轻量全站备份 (.json)</span>
              </button>

              <button
                type="button"
                disabled={Boolean(exportBusy || restoreBusy)}
                onClick={() => void handleExportZip()}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {exportBusy === 'zip' ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileArchive className="w-4 h-4" aria-hidden="true" />
                )}
                <span>导出完整含图备份包 (.zip)</span>
              </button>
            </div>
          </section>

          {/* Section 2: Import / Restore */}
          <section className="rounded-xl border border-line bg-elevated p-4 space-y-3.5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-brand-text" aria-hidden="true" />
                从时光胶囊文件恢复数据
              </h3>
              <p className="text-xs text-ink-3 leading-relaxed">
                支持拖入或选择先前导出的 <code className="font-mono">.json</code> 或 <code className="font-mono">.zip</code> 备份包，恢复前会先展示内容概览供核对。
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-brand bg-brand-soft/45'
                  : 'border-line bg-surface hover:border-brand-border hover:bg-brand-soft/20'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.zip,application/json,application/zip"
                onChange={(e) => void handleFileInputChange(e)}
                className="hidden"
              />
              {inspectBusy ? (
                <div className="flex items-center justify-center gap-2 text-xs text-brand-text font-medium">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  正在解析备份包内容…
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-medium text-ink">
                    点击选择或拖拽备份文件到此处（.json / .zip）
                  </p>
                  <p className="text-[11px] text-ink-3">
                    仅读取并预览摘要，点击下方恢复按钮前不会改动任何现有数据
                  </p>
                </div>
              )}
            </div>

            {/* Pre-Restore Inspection Card */}
            {inspected && (
              <div className="rounded-xl border border-brand-border bg-surface p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line-soft">
                  <div className="flex items-center gap-2 min-w-0">
                    <Archive
                      className="w-4 h-4 text-brand-text shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                      备份包内容概览 · {inspected.fileName}
                    </span>
                  </div>
                  <span className="text-[11px] text-ink-3 tabular-nums shrink-0">
                    {formatModelBytes(inspected.fileSizeBytes)} ·{' '}
                    {inspected.isZip ? '完整含图 ZIP' : '轻量 JSON'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">备份时间</div>
                    <div className="font-semibold text-ink mt-0.5 tabular-nums">
                      {new Date(inspected.capsule.exportedAtMs).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">自定义题库 / 题数</div>
                    <div className="font-semibold text-ink mt-0.5 tabular-nums">
                      {inspected.capsule.meta.customBankCount} 套 ·{' '}
                      {inspected.capsule.meta.totalQuestionCount} 题
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">防坑笔记数量</div>
                    <div className="font-semibold text-brand-text mt-0.5 tabular-nums">
                      {inspected.capsule.meta.notesCount} 条
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">学伴与羁绊</div>
                    <div className="font-semibold text-ink mt-0.5 tabular-nums">
                      {inspected.capsule.meta.characterCount} 角色 ·{' '}
                      {inspected.capsule.meta.bondCount} 羁绊
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">角色扮演设定与闲聊</div>
                    <div className="font-semibold text-ink mt-0.5 tabular-nums">
                      {(inspected.capsule.meta.lorebookCount ?? 0)} 词条 ·{' '}
                      {(inspected.capsule.meta.casualChatThreads ?? 0)} 闲聊流
                      {inspected.capsule.meta.tavernPersonaSet ? ' · 含人设' : ''}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">媒体资产（立绘/模型）</div>
                    <div className="font-semibold text-ink mt-0.5 tabular-nums">
                      {inspected.isZip
                        ? `${mediaTotal} 项离线包`
                        : '未含二进制媒体'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-elevated border border-line-soft">
                    <div className="text-ink-3">AI API 密钥</div>
                    <div className="font-semibold text-ink mt-0.5">
                      {inspected.capsule.includesApiKeys
                        ? '已包含密钥'
                        : '已脱敏（未包含）'}
                    </div>
                  </div>
                </div>

                {/* Two Distinct Restore Modes */}
                <div className="space-y-2.5 pt-1">
                  {confirmOverwrite ? (
                    <div className="p-3.5 rounded-xl bg-err-bg border border-err-border space-y-2.5">
                      <div className="flex items-start gap-2 text-xs text-err-text leading-relaxed">
                        <ShieldAlert
                          className="w-4 h-4 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          <strong>二次确认：全量覆盖恢复</strong>
                          <span className="block mt-0.5">
                            此操作将用备份包内的全部题库、做题进度、错题本、笔记、学伴羁绊与主题配置覆盖当前设备数据（已内置失败自动回滚保护）。
                          </span>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={Boolean(restoreBusy)}
                          onClick={() => setConfirmOverwrite(false)}
                          className="px-3 py-1.5 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg hover:bg-subtle cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(restoreBusy)}
                          onClick={() => void handleConfirmOverwriteRestore()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-err-solid hover:opacity-90 rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          {restoreBusy === 'overwrite' ? (
                            <Loader2
                              className="w-3.5 h-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          确认全量覆盖恢复
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={Boolean(restoreBusy)}
                        onClick={() => setConfirmOverwrite(true)}
                        className="flex flex-col items-start gap-1 p-3 text-left rounded-xl border border-line bg-elevated hover:border-err-border hover:bg-err-bg/40 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                          <RefreshCw className="w-3.5 h-3.5 text-err-text" aria-hidden="true" />
                          全量覆盖恢复（换新设备推荐）
                        </span>
                        <span className="text-[11px] text-ink-3 leading-relaxed">
                          完整还原所有题库、进度、错题、笔记、学伴及立绘模型，需二次确认。
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(restoreBusy)}
                        onClick={handleMergeRestore}
                        className="flex flex-col items-start gap-1 p-3 text-left rounded-xl border border-brand-border bg-brand-soft/45 hover:bg-brand-soft/75 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-text">
                          {restoreBusy === 'merge' ? (
                            <Loader2
                              className="w-3.5 h-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          仅安全合并题库与笔记
                        </span>
                        <span className="text-[11px] text-ink-2 leading-relaxed">
                          只把备份中的自定义题库与笔记合入当前浏览器，保留我当前的刷题进度与亲密度。
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
