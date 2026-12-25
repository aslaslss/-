import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderKanban,
  GitMerge,
  Package,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { QuestionBank } from '../types/quiz';
import { computeOverallStats } from '../utils/quizLogic';
import { loadBankStudyState } from '../utils/storage';
import {
  exportBankToJson,
  mergeQuestionBanks,
  parseImportedBankJson,
} from '../utils/importUtils';
import { useTimeCapsuleStatus } from '../utils/timeCapsuleBackup';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

export interface BankMergeApplyPayload {
  mergedBank: QuestionBank;
  targetMode: 'new' | 'existing';
  sourceBankIds: string[];
  retainSources: boolean;
}

interface BankManagerModalProps {
  open: boolean;
  banks: QuestionBank[];
  activeBankId: string | null;
  builtinDeleted: boolean;
  onClose: () => void;
  onSelectBank: (bankId: string) => void;
  onRenameBank: (bankId: string, newName: string) => void;
  onDeleteBank: (bankId: string) => void;
  onRestoreBuiltin: () => void;
  onImportJsonBank: (bank: QuestionBank) => void;
  onMergeBanks: (payload: BankMergeApplyPayload) => void;
  onOpenAiImport: () => void;
  onOpenExcelImport: () => void;
  onOpenTimeCapsule: () => void;
  onShareBankToChat?: (bank: QuestionBank) => void;
  onOpenPublicRepo?: () => void;
}

export function BankManagerModal({
  open,
  banks,
  activeBankId,
  builtinDeleted,
  onClose,
  onSelectBank,
  onRenameBank,
  onDeleteBank,
  onRestoreBuiltin,
  onImportJsonBank,
  onMergeBanks,
  onOpenAiImport,
  onOpenExcelImport,
  onOpenTimeCapsule,
  onShareBankToChat,
  onOpenPublicRepo,
}: BankManagerModalProps) {
  useBodyScrollLock(open);
  const { isOverdue: isBackupOverdue } = useTimeCapsuleStatus();
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Merge banks mode state
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [mergeTargetMode, setMergeTargetMode] = useState<'new' | 'existing'>(
    'new'
  );
  const [mergeNewName, setMergeNewName] = useState('');
  const [mergeTargetBankId, setMergeTargetBankId] = useState('');
  const [retainSources, setRetainSources] = useState(true);
  const [deduplicateQuestions, setDeduplicateQuestions] = useState(true);

  const customBanks = useMemo(
    () => banks.filter((b) => !b.isBuiltin),
    [banks]
  );

  useEffect(() => {
    if (!open) {
      setEditingBankId(null);
      setConfirmDeleteId(null);
      setFeedback(null);
      setMergeMode(false);
      setSelectedMergeIds((prev) => (prev.length === 0 ? prev : []));
      setMergeNewName('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (
      customBanks.length > 0 &&
      !customBanks.some((b) => b.id === mergeTargetBankId)
    ) {
      setMergeTargetBankId(customBanks[0].id);
    }
    if (customBanks.length === 0 && mergeTargetMode === 'existing') {
      setMergeTargetMode('new');
    }
  }, [customBanks, mergeTargetBankId, mergeTargetMode]);

  if (!open) return null;

  const handleStartRename = (bank: QuestionBank) => {
    setEditingBankId(bank.id);
    setEditingName(bank.name);
    setConfirmDeleteId(null);
  };

  const handleCommitRename = () => {
    if (!editingBankId) return;
    const trimmed = editingName.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: '题库名称不能为空。' });
      return;
    }
    onRenameBank(editingBankId, trimmed.slice(0, 60));
    setEditingBankId(null);
    setFeedback({ type: 'ok', text: `已重命名为「${trimmed.slice(0, 60)}」。` });
  };

  const handleJsonFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const imported = parseImportedBankJson(raw);
      onImportJsonBank(imported);
      setFeedback({
        type: 'ok',
        text: `已导入备份题库「${imported.name}」（共 ${imported.questions.length} 题）并自动切换。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '导入 JSON 题库失败。',
      });
    }
  };

  const toggleMergeSelection = (bankId: string) => {
    setSelectedMergeIds((prev) =>
      prev.includes(bankId)
        ? prev.filter((id) => id !== bankId)
        : [...prev, bankId]
    );
  };

  const handleOpenMergeMode = () => {
    setFeedback(null);
    setEditingBankId(null);
    setConfirmDeleteId(null);
    if (banks.length < 2) {
      setFeedback({
        type: 'err',
        text: '至少需要 2 个题库才能进行合并，请先通过 AI 导题或 JSON 导入新增题库。',
      });
      return;
    }
    setMergeMode((v) => {
      const next = !v;
      if (next) {
        setSelectedMergeIds(banks.slice(0, 2).map((b) => b.id));
        setMergeTargetMode('new');
        setMergeNewName('');
        setRetainSources(true);
        setDeduplicateQuestions(true);
      }
      return next;
    });
  };

  const selectedSourceBanks = banks.filter((b) =>
    selectedMergeIds.includes(b.id)
  );
  const selectedRawCount = selectedSourceBanks.reduce(
    (sum, b) => sum + b.questions.length,
    0
  );

  const handleConfirmMerge = () => {
    try {
      const targetBank =
        mergeTargetMode === 'existing'
          ? customBanks.find((b) => b.id === mergeTargetBankId) ?? null
          : null;

      if (mergeTargetMode === 'existing' && !targetBank) {
        setFeedback({ type: 'err', text: '请选择一个有效的目标自定义题库。' });
        return;
      }

      const result = mergeQuestionBanks({
        sourceBanks: selectedSourceBanks,
        targetMode: mergeTargetMode,
        newBankName: mergeNewName,
        targetBank,
        deduplicate: deduplicateQuestions,
      });

      onMergeBanks({
        mergedBank: result.mergedBank,
        targetMode: mergeTargetMode,
        sourceBankIds: selectedSourceBanks.map((b) => b.id),
        retainSources,
      });

      setMergeMode(false);
      setSelectedMergeIds([]);
      setMergeNewName('');
      const dedupeNote =
        result.removedDuplicateCount > 0
          ? `，已自动去重 ${result.removedDuplicateCount} 题`
          : '';
      const cleanupNote = retainSources ? '（已保留原题库）' : '（已清理被合并的源题库）';
      setFeedback({
        type: 'ok',
        text: `已合并生成「${result.mergedBank.name}」（共 ${result.mergedBank.questions.length} 题${dedupeNote}）并自动切换${cleanupNote}。`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '合并题库失败，请重试。',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="多题库管理与切换"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-4 border-b border-line flex items-center justify-between gap-3 bg-surface shrink-0 touch-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
              <FolderKanban
                className="w-4 h-4 text-brand-text"
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-ink truncate">
                {mergeMode ? '合并多个题库' : '题库切换与管理'}
              </h2>
              <p className="text-xs text-ink-3 truncate">
                {mergeMode
                  ? '多选 2 个及以上题库合并为一个题库，自动去重与解决 ID 冲突'
                  : '各题库做题记录、错题本、收藏与答题卡完全独立保存'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭题库管理弹窗"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        {/* Quick Actions Toolbar */}
        <div className="px-4 sm:px-6 py-3 border-b border-line-soft bg-elevated flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAiImport();
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              AI 智能导题
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenExcelImport();
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium text-ink hover:text-ink bg-surface border border-line hover:border-brand-border hover:bg-brand-soft/50 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
              📊 Excel/CSV 模板导题
            </button>

            {onOpenPublicRepo && (
              <button
                type="button"
                data-testid="bank-manager-public-repo-btn"
                onClick={() => {
                  onClose();
                  onOpenPublicRepo();
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium text-brand-text bg-brand-soft/80 border border-brand-border hover:bg-brand-soft rounded-lg transition-colors cursor-pointer"
              >
                <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                📦 共享题库仓
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              导入 JSON 备份
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleJsonFileChange(e)}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleOpenMergeMode}
              className={`inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                mergeMode
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'text-ink-2 hover:text-ink bg-surface border-line hover:bg-subtle'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
              {mergeMode ? '返回题库列表' : '合并题库'}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTimeCapsule();
              }}
              title={
                isBackupOverdue
                  ? '全站时光胶囊：距上次备份已超过 14 天，建议导出一次全站备份'
                  : '全站时光胶囊：导出轻量 JSON / 含图 ZIP 或从备份恢复'
              }
              className="relative inline-flex items-center gap-1.5 h-9 px-3 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:border-brand-border hover:bg-subtle rounded-lg transition-colors cursor-pointer"
            >
              <span>📦 全站备份与恢复</span>
              {isBackupOverdue && (
                <span
                  aria-label="超过14天未备份提醒"
                  className="w-2 h-2 rounded-full bg-brand shrink-0"
                />
              )}
            </button>
          </div>

          {builtinDeleted && !mergeMode && (
            <button
              type="button"
              onClick={() => {
                onRestoreBuiltin();
                setFeedback({
                  type: 'ok',
                  text: '已恢复内置题库（临床医学概论、临床药物治疗、ppt题）。',
                });
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              恢复内置题库
            </button>
          )}
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed flex items-center justify-between gap-2 ${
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
              className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Body: Either Merge Panel or Bank List */}
        {mergeMode ? (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4">
            {/* Step 1: Select Source Banks */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-semibold text-ink">
                  1. 选择要合并的源题库（至少选 2 个）
                </h3>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedMergeIds(banks.map((b) => b.id))}
                    className="text-brand-text hover:underline cursor-pointer"
                  >
                    全选
                  </button>
                  <span className="text-line">/</span>
                  <button
                    type="button"
                    onClick={() => setSelectedMergeIds([])}
                    className="text-ink-3 hover:text-ink cursor-pointer"
                  >
                    清空
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {banks.map((bank) => {
                  const checked = selectedMergeIds.includes(bank.id);
                  return (
                    <label
                      key={bank.id}
                      className={`flex items-center gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-brand-soft/65 border-brand-border'
                          : 'bg-elevated border-line hover:border-brand-border/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMergeSelection(bank.id)}
                        className="w-4 h-4 accent-[var(--color-brand)] rounded cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {bank.name}
                          </span>
                          {bank.isBuiltin && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium text-ink-3 bg-surface border border-line rounded">
                              内置
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ink-3 tabular-nums">
                          {bank.questions.length} 题 · {bank.chapters.length} 个章节
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Target Bank Mode */}
            <div className="space-y-2.5 pt-2 border-t border-line-soft">
              <h3 className="text-xs sm:text-sm font-semibold text-ink">
                2. 选择合并输出方式
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMergeTargetMode('new')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-0.5 ${
                    mergeTargetMode === 'new'
                      ? 'bg-brand-soft border-brand-border'
                      : 'bg-elevated border-line hover:border-brand-border/60'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-semibold text-ink">
                    生成全新题库
                  </p>
                  <p className="text-[11px] text-ink-3">
                    创建独立新题库并整合所选题目
                  </p>
                </button>

                <button
                  type="button"
                  disabled={customBanks.length === 0}
                  onClick={() => setMergeTargetMode('existing')}
                  className={`p-3 rounded-xl border text-left transition-colors space-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                    mergeTargetMode === 'existing'
                      ? 'bg-brand-soft border-brand-border'
                      : 'bg-elevated border-line hover:border-brand-border/60'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-semibold text-ink">
                    合并到已有自定义题库
                  </p>
                  <p className="text-[11px] text-ink-3">
                    {customBanks.length > 0
                      ? '保留目标题库原有题目与做题记录'
                      : '暂无自定义题库，请先选择生成新题库'}
                  </p>
                </button>
              </div>

              {mergeTargetMode === 'new' ? (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-2">
                    新题库名称
                  </span>
                  <input
                    type="text"
                    maxLength={60}
                    value={mergeNewName}
                    onChange={(e) => setMergeNewName(e.target.value)}
                    placeholder={`例如：期末总复习合集（默认：合并题库）`}
                    className="w-full h-9 px-3 text-xs sm:text-sm text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                  />
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-ink-2">
                    选择目标自定义题库
                  </span>
                  <select
                    value={mergeTargetBankId}
                    onChange={(e) => setMergeTargetBankId(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs sm:text-sm text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                  >
                    {customBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}（现有 {b.questions.length} 题）
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* Step 3: Options */}
            <div className="p-3.5 rounded-xl bg-elevated border border-line-soft space-y-2.5 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deduplicateQuestions}
                  onChange={(e) => setDeduplicateQuestions(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[var(--color-brand)] cursor-pointer shrink-0"
                />
                <span>
                  <strong className="text-ink block">去除完全重复题目</strong>
                  <span className="text-ink-3">
                    自动按题型、题干、选项与标准答案比对，避免合并后出现重复题
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={retainSources}
                  onChange={(e) => setRetainSources(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[var(--color-brand)] cursor-pointer shrink-0"
                />
                <span>
                  <strong className="text-ink block">保留原题库（推荐）</strong>
                  <span className="text-ink-3">
                    取消勾选将在合并成功后自动移除被合并的源题库（目标题库本身保留）
                  </span>
                </span>
              </label>
            </div>

            {/* Footer Action inside Merge Mode */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft">
              <p className="text-xs text-ink-2 tabular-nums">
                已选 <strong className="text-ink">{selectedSourceBanks.length}</strong>{' '}
                个题库 · 共 <strong className="text-ink">{selectedRawCount}</strong> 道原始题
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMergeMode(false)}
                  className="h-9 px-3.5 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={selectedSourceBanks.length < 2}
                  onClick={handleConfirmMerge}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                  确认合并
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-3">
            {banks.length === 0 ? (
              <div className="bg-elevated border border-line rounded-xl p-8 text-center space-y-3">
                <p className="text-sm font-medium text-ink">当前暂无可用题库</p>
                <p className="text-xs text-ink-3">
                  你可以使用「AI 智能导题」新建题库、导入 JSON 备份，或一键恢复内置题库。
                </p>
              </div>
            ) : (
              banks.map((bank) => {
                const isActive = bank.id === activeBankId;
                const bankStudy = loadBankStudyState(bank.id);
                const stats = computeOverallStats(bank.questions, bankStudy);
                const isEditing = editingBankId === bank.id;
                const isConfirmingDelete = confirmDeleteId === bank.id;

                return (
                  <article
                    key={bank.id}
                    className={`rounded-xl border p-4 transition-colors space-y-3 ${
                      isActive
                        ? 'bg-brand-soft/60 border-brand-border'
                        : 'bg-elevated border-line hover:border-brand-border/70'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCommitRename();
                                if (e.key === 'Escape') setEditingBankId(null);
                              }}
                              maxLength={60}
                              autoFocus
                              className="flex-1 min-w-0 h-8 px-2.5 text-sm font-medium text-ink bg-surface border border-brand rounded-lg focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleCommitRename}
                              className="h-8 px-2.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer shrink-0"
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBankId(null)}
                              className="h-8 px-2 text-xs text-ink-3 hover:text-ink cursor-pointer shrink-0"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-semibold text-ink break-words">
                              {bank.name}
                            </h3>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-brand-text bg-surface border border-brand-border rounded-md">
                                <Check className="w-3 h-3" aria-hidden="true" />
                                当前使用
                              </span>
                            )}
                            {bank.isBuiltin && (
                              <span className="px-1.5 py-0.5 text-[11px] font-medium text-ink-3 bg-surface border border-line rounded-md">
                                内置
                              </span>
                            )}
                          </div>
                        )}

                        <p className="text-xs text-ink-3 tabular-nums">
                          共 {bank.questions.length} 题 · {bank.chapters.length}{' '}
                          个章节 · 已练 {stats.practicedCount} 题 · 错题本{' '}
                          {stats.wrongActiveCount} 题
                        </p>
                      </div>

                      {/* Row Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectBank(bank.id);
                              onClose();
                            }}
                            className="h-8 px-3 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                          >
                            切换使用
                          </button>
                        )}

                        {!bank.isBuiltin && !isEditing && (
                          <button
                            type="button"
                            onClick={() => handleStartRename(bank)}
                            title="重命名题库"
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            重命名
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            exportBankToJson(bank);
                            setFeedback({
                              type: 'ok',
                              text: `已导出「${bank.name}」JSON 备份文件。`,
                            });
                          }}
                          title="导出 JSON 备份"
                          className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          导出
                        </button>

                        {onShareBankToChat && (
                          <button
                            type="button"
                            data-testid={`bank-share-chat-${bank.id}`}
                            onClick={() => onShareBankToChat(bank)}
                            title="一键压缩脱敏并发送到线上自习聊天室"
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            发到自习室
                          </button>
                        )}

                        {!isConfirmingDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(bank.id);
                              setEditingBankId(null);
                            }}
                            title="删除该题库"
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-err-text bg-surface border border-line hover:bg-err-bg hover:border-err-border rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            删除
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline 2-step delete confirmation */}
                    {isConfirmingDelete && (
                      <div className="pt-2.5 border-t border-line-soft flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="text-err-text font-medium">
                          {bank.isBuiltin
                            ? '确认删除内置题库？（删除后可随时在此弹窗点击「恢复内置题库」）'
                            : '确认删除该题库及其专属做题进度与错题记录？此操作不可撤销。'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2.5 text-xs text-ink-2 bg-surface border border-line hover:bg-subtle rounded-md cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteBank(bank.id);
                              setConfirmDeleteId(null);
                              setFeedback({
                                type: 'ok',
                                text: `已删除题库「${bank.name}」。`,
                              });
                            }}
                            className="h-7 px-3 text-xs font-medium text-white bg-err-solid hover:opacity-90 rounded-md cursor-pointer"
                          >
                            确认删除
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
