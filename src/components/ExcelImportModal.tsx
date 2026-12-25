import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  QuestionBank,
  QuestionType,
} from '../types/quiz';
import { getQuestionTypeLabel } from '../utils/quizLogic';
import {
  appendDraftsToBank,
  buildBankFromDrafts,
  deduplicateDraftsByStem,
  formatMatchingAnswerSummary,
} from '../utils/importUtils';
import {
  downloadExcelTemplate,
  EXCEL_TEMPLATE_HEADERS,
  parsePastedSpreadsheetText,
  parseTabularRowsFromFile,
  revalidateExcelRow,
  validateAndNormalizeImportedRows,
  type ExcelDraftRow,
} from '../utils/excelImportUtils';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface ExcelImportModalProps {
  open: boolean;
  banks: QuestionBank[];
  onClose: () => void;
  onSaveNewBank: (bank: QuestionBank, switchImmediately: boolean) => void;
  onAppendToBank: (
    bankId: string,
    updatedBank: QuestionBank,
    switchImmediately: boolean
  ) => void;
}

type InputTab = 'file' | 'paste';

export function ExcelImportModal({
  open,
  banks,
  onClose,
  onSaveNewBank,
  onAppendToBank,
}: ExcelImportModalProps) {
  useBodyScrollLock(open);
  const [inputTab, setInputTab] = useState<InputTab>('file');
  const [showSpec, setShowSpec] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fileName, setFileName] = useState('');
  const [detectedEncoding, setDetectedEncoding] = useState<
    'utf-8' | 'gbk' | undefined
  >(undefined);
  const [pasteText, setPasteText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [rows, setRows] = useState<ExcelDraftRow[]>([]);
  const [skippedMetaCount, setSkippedMetaCount] = useState(0);
  const [filterMode, setFilterMode] = useState<'all' | 'errors'>('all');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const customBanks = useMemo(
    () => banks.filter((b) => !b.isBuiltin),
    [banks]
  );
  const [saveMode, setSaveMode] = useState<'new' | 'append'>('new');
  const [newBankName, setNewBankName] = useState('');
  const [appendTargetId, setAppendTargetId] = useState('');
  const [savedSummary, setSavedSummary] = useState<{
    bankName: string;
    addedCount: number;
    duplicateSkipped: number;
    errorSkipped: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
      !customBanks.some((b) => b.id === appendTargetId)
    ) {
      setAppendTargetId(customBanks[0].id);
    }
    if (customBanks.length === 0 && saveMode === 'append') {
      setSaveMode('new');
    }
  }, [customBanks, appendTargetId, saveMode]);

  const stats = useMemo(() => {
    const typeCounts: Record<QuestionType, number> = {
      single: 0,
      multiple: 0,
      matching: 0,
      fill_blank: 0,
      term: 0,
      short: 0,
      case: 0,
    };
    let validCount = 0;
    let errorCount = 0;
    for (const r of rows) {
      if (r.hasError) {
        errorCount += 1;
      } else {
        validCount += 1;
        typeCounts[r.draft.type] += 1;
      }
    }
    return { validCount, errorCount, typeCounts };
  }, [rows]);

  if (!open) return null;

  const applyParsedMatrix = (
    matrix: string[][],
    sourceLabel: string,
    encoding?: 'utf-8' | 'gbk'
  ) => {
    const parsed = validateAndNormalizeImportedRows(matrix, encoding);
    if (parsed.items.length === 0) {
      setErrorMsg(
        '未识别到任何有效题目数据行，请确认表格中包含题干或严格按照 12 列模板填写。'
      );
      return;
    }
    setRows(parsed.items);
    setSkippedMetaCount(parsed.skippedBlankOrHeaderCount);
    setDetectedEncoding(encoding);
    setSavedSummary(null);
    setFilterMode('all');
    setExpandedRowId(
      parsed.items.find((it) => it.hasError)?.id ?? null
    );
    if (!newBankName.trim() && sourceLabel) {
      setNewBankName(sourceLabel.slice(0, 48));
    }
  };

  const handleSpreadsheetFile = async (file: File) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const { rows: matrix, detectedEncoding: enc } =
        await parseTabularRowsFromFile(file);
      const baseName = file.name.replace(/\.(xlsx|xls|csv)$/i, '').trim();
      setFileName(file.name);
      applyParsedMatrix(matrix, baseName, enc);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '读取表格文件失败，请检查文件格式。'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void handleSpreadsheetFile(file);
    }
  };

  const handleFileDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void handleSpreadsheetFile(file);
    }
  };

  const handleParsePaste = () => {
    setErrorMsg(null);
    if (!pasteText.trim()) {
      setErrorMsg('请先从 Excel 或 WPS 中复制题目行并粘贴到下方文本框。');
      return;
    }
    const matrix = parsePastedSpreadsheetText(pasteText);
    applyParsedMatrix(matrix, `表格粘贴题库 ${new Date().toLocaleDateString()}`);
  };

  const updateRowDraft = (
    rowId: string,
    updater: (prev: ExcelDraftRow['draft']) => ExcelDraftRow['draft']
  ) => {
    setRows((prev) =>
      prev.map((item) => {
        if (item.id !== rowId) return item;
        return revalidateExcelRow({
          ...item,
          draft: updater(item.draft),
        });
      })
    );
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((item) => item.id !== rowId));
    if (expandedRowId === rowId) setExpandedRowId(null);
  };

  const handleConfirmSave = (switchImmediately: boolean) => {
    setErrorMsg(null);
    const validDrafts = rows.filter((r) => !r.hasError).map((r) => r.draft);
    if (validDrafts.length === 0) {
      setErrorMsg('当前没有可通过校验的题目，请先修正异常行或重新导入。');
      return;
    }

    const errorSkipped = rows.length - validDrafts.length;

    if (saveMode === 'append') {
      const target = customBanks.find((b) => b.id === appendTargetId);
      if (!target) {
        setErrorMsg('请选择要追加的目标自定义题库。');
        return;
      }
      const deduped = deduplicateDraftsByStem(
        validDrafts,
        target.questions.map((q) => q.stem)
      );
      if (deduped.unique.length === 0) {
        setErrorMsg('所有有效题目均与目标题库现有题干完全重复，已全部自动跳过。');
        return;
      }
      const updated = appendDraftsToBank(target, deduped.unique, '');
      onAppendToBank(target.id, updated, switchImmediately);
      setSavedSummary({
        bankName: target.name,
        addedCount: deduped.unique.length,
        duplicateSkipped: deduped.duplicateCount,
        errorSkipped,
      });
      if (switchImmediately) onClose();
      return;
    }

    const deduped = deduplicateDraftsByStem(validDrafts, []);
    const finalName =
      newBankName.trim() ||
      fileName.replace(/\.(xlsx|xls|csv)$/i, '').trim() ||
      `Excel 批量导题 ${new Date().toLocaleDateString()}`;
    const created = buildBankFromDrafts(
      finalName,
      deduped.unique,
      `Excel / CSV 离线批量导入（共 ${deduped.unique.length} 题）`,
      ''
    );
    onSaveNewBank(created, switchImmediately);
    setSavedSummary({
      bankName: created.name,
      addedCount: created.questions.length,
      duplicateSkipped: deduped.duplicateCount,
      errorSkipped,
    });
    if (switchImmediately) onClose();
  };

  const handleReset = () => {
    setFileName('');
    setDetectedEncoding(undefined);
    setPasteText('');
    setRows([]);
    setSkippedMetaCount(0);
    setErrorMsg(null);
    setExpandedRowId(null);
    setSavedSummary(null);
    setFilterMode('all');
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-2.5 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="Excel / CSV 离线批量导题"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line bg-surface shrink-0 touch-none space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
                <FileSpreadsheet
                  className="w-4 h-4 text-brand-text"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-ink truncate">
                  Excel / CSV 离线批量导题
                </h2>
                <p className="text-xs text-ink-3 truncate">
                  纯前端本地解析 · 零 AI 消耗断网可用 · 支持 GBK/UTF-8 编码自适应与查重
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭 Excel / CSV 批量导题弹窗"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Template Download & 12-Col Spec Toolbar */}
          <div className="px-3 py-2 rounded-xl bg-elevated border border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadExcelTemplate}
                className="inline-flex items-center gap-1.5 h-8 px-3 font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                下载标准 Excel 模板 (.xlsx)
              </button>

              <button
                type="button"
                onClick={() => setShowSpec((v) => !v)}
                className="inline-flex items-center gap-1 h-8 px-2.5 font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
              >
                <Info className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
                12 列格式说明
                {showSpec ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <span className="text-[11px] text-ink-3">
              模板内含 7 种标准题型示例与填写说明
            </span>
          </div>

          {showSpec && (
            <div className="p-3 rounded-xl bg-elevated border border-line-soft text-[11px] sm:text-xs text-ink-2 space-y-1.5 leading-relaxed">
              <p>
                <strong className="text-ink">12 列标准表头顺序：</strong>
                {EXCEL_TEMPLATE_HEADERS.join(' · ')}
              </p>
              <p>
                <strong className="text-ink">支持题型（兼容简写）：</strong>
                单选题（单选/选择）、多选题（多选）、配伍题（配伍/B1）、填空题（填空）、名词解释（名解）、简答题（简答）、综合计算（计算/综合）。
              </p>
              <p>
                <strong className="text-ink">答案规范：</strong>
                单选填单个字母（如 B）；多选会自动去隔符排序（如 b,a,c → ABC）；配伍题题干中用换行或 || 分隔各小题干、答案按顺序填字母（如 B,B,D，允许重复）；填空多空用 ； 分隔、同义词用 / 分隔；主观题保留全文。
              </p>
            </div>
          )}
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4">
          {savedSummary ? (
            <div className="p-6 rounded-xl bg-ok-bg border border-ok-border text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-ok-solid text-white mx-auto flex items-center justify-center">
                <Check className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-ink">
                已成功离线入库 {savedSummary.addedCount} 道题目
              </h3>
              <p className="text-xs sm:text-sm text-ink-2 leading-relaxed">
                目标题库：「{savedSummary.bankName}」
                {savedSummary.duplicateSkipped > 0
                  ? ` · 已自动查重跳过 ${savedSummary.duplicateSkipped} 道重复题干`
                  : ''}
                {savedSummary.errorSkipped > 0
                  ? ` · 已跳过 ${savedSummary.errorSkipped} 道异常行`
                  : ''}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  继续导入下一批
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                >
                  完成关闭
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Dual-Mode Input Tabs */}
              <div
                role="tablist"
                aria-label="选择离线表格导入方式"
                className="grid grid-cols-2 gap-1.5 p-1 bg-subtle rounded-xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputTab === 'file'}
                  onClick={() => {
                    setInputTab('file');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2.5 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    inputTab === 'file'
                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">上传 .xlsx / .xls / .csv</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputTab === 'paste'}
                  onClick={() => {
                    setInputTab('paste');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2.5 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    inputTab === 'paste'
                      ? 'bg-surface text-brand-text font-semibold shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <ClipboardPaste
                    className="w-3.5 h-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">Excel / WPS 复制粘贴</span>
                </button>
              </div>

              {inputTab === 'file' ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleFileDrop}
                  className={`p-5 sm:p-6 rounded-xl border-2 border-dashed transition-colors text-center space-y-2 cursor-pointer ${
                    dragActive
                      ? 'border-brand bg-brand-soft/45'
                      : 'border-line hover:border-brand bg-elevated'
                  }`}
                >
                  {loading ? (
                    <Loader2
                      className="w-7 h-7 mx-auto text-brand-text animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileSpreadsheet
                      className="w-7 h-7 mx-auto text-brand-text"
                      aria-hidden="true"
                    />
                  )}
                  <p className="text-sm font-medium text-ink break-words">
                    {fileName
                      ? `已解析：${fileName}${
                          detectedEncoding === 'gbk'
                            ? '（已自动 GBK 解码防乱码）'
                            : detectedEncoding === 'utf-8'
                            ? '（UTF-8）'
                            : ''
                        } — 点击或拖入替换`
                      : '点击或拖拽 .xlsx / .xls / .csv 表格文件至此'}
                  </p>
                  <p className="text-xs text-ink-3 leading-relaxed">
                    自动跳过空白行与表头行，遇到缺失或格式异常行将标红提示而不中断其余正常题目解析
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                    <span>
                      直接在 Excel 或 WPS 选中题目行（可带或不带首行表头）按 Ctrl+C 复制后粘入下方：
                    </span>
                  </div>
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={6}
                    placeholder={
                      '提示：粘贴后自动按制表符（Tab）切分 12 列，支持不含表头的纯数据行直接粘贴。\n例如：\n单选题\t第1章\t下列属于计量资料的是\t血型\t身高(cm)\t疗效\t\t\tB\t身高为连续数值变量\t资料类型'
                    }
                    className="w-full p-3 text-xs sm:text-sm font-mono text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand leading-relaxed resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleParsePaste}
                      className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                      解析粘贴的表格行
                    </button>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-err-bg border border-err-border text-xs text-err-text flex items-start gap-2 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Preview & Validation List */}
              {rows.length > 0 && (
                <div className="space-y-4 pt-2 border-t border-line-soft">
                  {/* Summary Strip */}
                  <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                        <span className="font-semibold text-ok-text">
                          ✓ 成功识别 {stats.validCount} 题
                        </span>
                        {stats.errorCount > 0 ? (
                          <span className="font-semibold text-err-text">
                            ✕ 异常排查 {stats.errorCount} 题
                          </span>
                        ) : (
                          <span className="text-ink-3">0 题异常</span>
                        )}
                        {skippedMetaCount > 0 && (
                          <span className="text-ink-3">
                            （已自动跳过 {skippedMetaCount} 行表头/空白行）
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleReset}
                        className="text-ink-3 hover:text-ink cursor-pointer"
                      >
                        清空列表
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-soft">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setFilterMode('all')}
                          className={`h-7 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                            filterMode === 'all'
                              ? 'bg-brand-soft border-brand-border text-brand-text'
                              : 'bg-surface border-line text-ink-2 hover:bg-subtle'
                          }`}
                        >
                          全部 ({rows.length})
                        </button>
                        {stats.errorCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setFilterMode('errors')}
                            className={`h-7 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                              filterMode === 'errors'
                                ? 'bg-err-bg border-err-border text-err-text'
                                : 'bg-surface border-line text-err-text hover:bg-err-bg/60'
                            }`}
                          >
                            只看异常行 ({stats.errorCount})
                          </button>
                        )}
                      </div>

                      <span className="text-ink-3 tabular-nums">
                        单选 {stats.typeCounts.single} · 多选{' '}
                        {stats.typeCounts.multiple} · 配伍{' '}
                        {stats.typeCounts.matching} · 填空{' '}
                        {stats.typeCounts.fill_blank} · 名解{' '}
                        {stats.typeCounts.term} · 简答 {stats.typeCounts.short}{' '}
                        · 计算 {stats.typeCounts.case}
                      </span>
                    </div>
                  </div>

                  {/* Row Cards */}
                  <div className="space-y-2.5 max-h-[340px] min-h-0 overflow-y-auto overscroll-y-contain pr-1">
                    {rows.map((row) => {
                      if (filterMode === 'errors' && !row.hasError) return null;
                      const isExpanded = expandedRowId === row.id;
                      const { draft } = row;
                      const isObj =
                        draft.type === 'single' || draft.type === 'multiple';
                      const isMatching = draft.type === 'matching';

                      return (
                        <article
                          key={row.id}
                          className={`rounded-xl border overflow-hidden transition-colors ${
                            row.hasError
                              ? 'bg-err-bg/25 border-err-border'
                              : 'bg-elevated border-line'
                          }`}
                        >
                          <div className="p-3 flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3 tabular-nums">
                                <span
                                  className={`font-mono font-semibold ${
                                    row.hasError ? 'text-err-text' : 'text-ink-2'
                                  }`}
                                >
                                  第 {row.rowNumber} 行
                                </span>
                                <span className="font-medium text-brand-text">
                                  {getQuestionTypeLabel(draft.type)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-ink-2">
                                  {draft.chapterLabel}
                                </span>
                                {draft.sourceSlide && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{draft.sourceSlide}</span>
                                  </>
                                )}
                              </div>

                              <p className="text-xs sm:text-sm font-medium text-ink leading-relaxed whitespace-pre-line break-words">
                                {draft.stem || '（题干为空）'}
                              </p>

                              {row.hasError && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {row.errors.map((err, eIdx) => (
                                    <span
                                      key={eIdx}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-err-bg border border-err-border text-err-text"
                                    >
                                      ✕ {err}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {!isExpanded && !row.hasError && (
                                <p className="text-xs text-ink-3 truncate">
                                  标准答案：{draft.answerSummary}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedRowId(isExpanded ? null : row.id)
                                }
                                className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                              >
                                {isExpanded ? '收起' : '编辑'}
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(row.id)}
                                aria-label={`删除第 ${row.rowNumber} 行`}
                                className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text hover:bg-surface rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {/* Inline Row Editor */}
                          {isExpanded && (
                            <div className="px-3 pb-3.5 pt-2.5 border-t border-line-soft bg-surface space-y-2.5 text-xs">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <label className="space-y-1">
                                  <span className="font-medium text-ink-2">题型</span>
                                  <select
                                    value={draft.type}
                                    onChange={(e) => {
                                      const nextType = e.target.value as QuestionType;
                                      updateRowDraft(row.id, (prev) => {
                                        const nextObj =
                                          nextType === 'single' ||
                                          nextType === 'multiple';
                                        const nextMatch = nextType === 'matching';
                                        const nextOptions =
                                          (nextObj || nextMatch) &&
                                          prev.options.length === 0
                                            ? [
                                                { key: 'A', text: '' },
                                                { key: 'B', text: '' },
                                                { key: 'C', text: '' },
                                                { key: 'D', text: '' },
                                                ...(nextMatch
                                                  ? [{ key: 'E', text: '' }]
                                                  : []),
                                              ]
                                            : nextObj || nextMatch
                                            ? prev.options
                                            : [];
                                        const nextSubs = nextMatch
                                          ? prev.subQuestions &&
                                            prev.subQuestions.length >= 2
                                            ? prev.subQuestions
                                            : [
                                                { id: 'sub-1', stem: '', answer: 'A' },
                                                { id: 'sub-2', stem: '', answer: 'B' },
                                              ]
                                          : undefined;
                                        return {
                                          ...prev,
                                          type: nextType,
                                          options: nextOptions,
                                          subQuestions: nextSubs,
                                          correctAnswers: nextMatch
                                            ? (nextSubs ?? []).map((s) => s.answer)
                                            : nextObj
                                            ? nextType === 'single'
                                              ? prev.correctAnswers.slice(0, 1)
                                              : prev.correctAnswers
                                            : [],
                                          answerSummary: nextMatch
                                            ? formatMatchingAnswerSummary(
                                                nextSubs ?? []
                                              )
                                            : prev.answerSummary,
                                        };
                                      });
                                    }}
                                    className="w-full h-8 px-2 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                                  >
                                    <option value="single">单选题</option>
                                    <option value="multiple">多选题</option>
                                    <option value="matching">配伍题</option>
                                    <option value="fill_blank">填空题</option>
                                    <option value="term">名词解释</option>
                                    <option value="short">简答题</option>
                                    <option value="case">综合计算</option>
                                  </select>
                                </label>

                                <label className="space-y-1">
                                  <span className="font-medium text-ink-2">章节</span>
                                  <input
                                    type="text"
                                    value={draft.chapterLabel}
                                    onChange={(e) =>
                                      updateRowDraft(row.id, (prev) => ({
                                        ...prev,
                                        chapterLabel: e.target.value,
                                      }))
                                    }
                                    className="w-full h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                  />
                                </label>

                                <label className="space-y-1">
                                  <span className="font-medium text-ink-2">
                                    原PPT出处（选填）
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.sourceSlide ?? ''}
                                    onChange={(e) =>
                                      updateRowDraft(row.id, (prev) => ({
                                        ...prev,
                                        sourceSlide: e.target.value,
                                      }))
                                    }
                                    placeholder="留空则不显示"
                                    className="w-full h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                  />
                                </label>
                              </div>

                              <label className="block space-y-1">
                                <span className="font-medium text-ink-2">题干</span>
                                <textarea
                                  rows={2}
                                  value={draft.stem}
                                  onChange={(e) =>
                                    updateRowDraft(row.id, (prev) => ({
                                      ...prev,
                                      stem: e.target.value,
                                    }))
                                  }
                                  className="w-full p-2 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                />
                              </label>

                              {isObj ? (
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-ink-2">
                                      选项（点击左侧字母标为正确答案）
                                    </span>
                                    {draft.options.length < 5 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateRowDraft(row.id, (prev) => {
                                            const keys = ['A', 'B', 'C', 'D', 'E'];
                                            const nextKey =
                                              keys.find(
                                                (k) =>
                                                  !prev.options.some(
                                                    (o) => o.key === k
                                                  )
                                              ) ?? 'E';
                                            return {
                                              ...prev,
                                              options: [
                                                ...prev.options,
                                                { key: nextKey, text: '' },
                                              ],
                                            };
                                          })
                                        }
                                        className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" aria-hidden="true" />
                                        添加选项
                                      </button>
                                    )}
                                  </div>
                                  {draft.options.map((opt, optIdx) => {
                                    const active = draft.correctAnswers.includes(
                                      opt.key
                                    );
                                    return (
                                      <div
                                        key={`${opt.key}-${optIdx}`}
                                        className="flex items-center gap-2"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateRowDraft(row.id, (prev) => {
                                              const nextCorrect =
                                                prev.type === 'single'
                                                  ? [opt.key]
                                                  : prev.correctAnswers.includes(
                                                      opt.key
                                                    )
                                                  ? prev.correctAnswers.filter(
                                                      (k) => k !== opt.key
                                                    )
                                                  : [
                                                      ...prev.correctAnswers,
                                                      opt.key,
                                                    ].sort();
                                              return {
                                                ...prev,
                                                correctAnswers: nextCorrect,
                                                answerSummary:
                                                  nextCorrect.join(''),
                                              };
                                            })
                                          }
                                          className={`w-7 h-7 rounded-lg border text-xs font-mono font-semibold shrink-0 cursor-pointer ${
                                            active
                                              ? 'bg-ok-solid border-ok-solid text-white'
                                              : 'bg-elevated border-line text-ink-2 hover:border-brand'
                                          }`}
                                        >
                                          {opt.key}
                                        </button>
                                        <input
                                          type="text"
                                          value={opt.text}
                                          onChange={(e) =>
                                            updateRowDraft(row.id, (prev) => ({
                                              ...prev,
                                              options: prev.options.map((o, j) =>
                                                j === optIdx
                                                  ? { ...o, text: e.target.value }
                                                  : o
                                              ),
                                            }))
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : isMatching ? (
                                <div className="space-y-2.5">
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-medium text-ink-2">
                                        共用备选答案（A–E）
                                      </span>
                                      {draft.options.length < 6 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateRowDraft(row.id, (prev) => {
                                              const keys = ['A', 'B', 'C', 'D', 'E', 'F'];
                                              const nextKey =
                                                keys.find(
                                                  (k) =>
                                                    !prev.options.some(
                                                      (o) => o.key === k
                                                    )
                                                ) ?? 'F';
                                              return {
                                                ...prev,
                                                options: [
                                                  ...prev.options,
                                                  { key: nextKey, text: '' },
                                                ],
                                              };
                                            })
                                          }
                                          className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                        >
                                          <Plus className="w-3 h-3" aria-hidden="true" />
                                          添加备选项
                                        </button>
                                      )}
                                    </div>
                                    {draft.options.map((opt, optIdx) => (
                                      <div
                                        key={`${opt.key}-${optIdx}`}
                                        className="flex items-center gap-2"
                                      >
                                        <span className="w-7 h-7 rounded-lg border border-line bg-elevated text-ink-2 text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                                          {opt.key}
                                        </span>
                                        <input
                                          type="text"
                                          value={opt.text}
                                          onChange={(e) =>
                                            updateRowDraft(row.id, (prev) => ({
                                              ...prev,
                                              options: prev.options.map((o, j) =>
                                                j === optIdx
                                                  ? { ...o, text: e.target.value }
                                                  : o
                                              ),
                                            }))
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-medium text-ink-2">
                                        配伍小题列表（允许重复选用同一字母）
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateRowDraft(row.id, (prev) => {
                                            const curr = prev.subQuestions ?? [];
                                            const nextSubs = [
                                              ...curr,
                                              {
                                                id: `sub-${curr.length + 1}`,
                                                stem: '',
                                                answer: prev.options[0]?.key ?? 'A',
                                              },
                                            ];
                                            return {
                                              ...prev,
                                              subQuestions: nextSubs,
                                              correctAnswers: nextSubs.map((s) => s.answer),
                                              answerSummary:
                                                formatMatchingAnswerSummary(nextSubs),
                                            };
                                          })
                                        }
                                        className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" aria-hidden="true" />
                                        添加小题
                                      </button>
                                    </div>
                                    {(draft.subQuestions ?? []).map((sq, sqIdx) => (
                                      <div
                                        key={sq.id || sqIdx}
                                        className="flex items-center gap-2"
                                      >
                                        <span className="text-[11px] font-mono font-semibold text-brand-text shrink-0">
                                          ({sqIdx + 1})
                                        </span>
                                        <input
                                          type="text"
                                          value={sq.stem}
                                          placeholder="输入配伍小题干"
                                          onChange={(e) =>
                                            updateRowDraft(row.id, (prev) => {
                                              const nextSubs = (
                                                prev.subQuestions ?? []
                                              ).map((s, j) =>
                                                j === sqIdx
                                                  ? { ...s, stem: e.target.value }
                                                  : s
                                              );
                                              return {
                                                ...prev,
                                                subQuestions: nextSubs,
                                              };
                                            })
                                          }
                                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                        />
                                        <select
                                          value={sq.answer}
                                          onChange={(e) =>
                                            updateRowDraft(row.id, (prev) => {
                                              const nextSubs = (
                                                prev.subQuestions ?? []
                                              ).map((s, j) =>
                                                j === sqIdx
                                                  ? { ...s, answer: e.target.value }
                                                  : s
                                              );
                                              return {
                                                ...prev,
                                                subQuestions: nextSubs,
                                                correctAnswers: nextSubs.map(
                                                  (s) => s.answer
                                                ),
                                                answerSummary:
                                                  formatMatchingAnswerSummary(nextSubs),
                                              };
                                            })
                                          }
                                          className="w-16 h-8 px-1.5 text-xs font-mono font-semibold text-ink bg-elevated border border-line rounded-lg cursor-pointer"
                                        >
                                          {draft.options.map((o) => (
                                            <option key={o.key} value={o.key}>
                                              {o.key}
                                            </option>
                                          ))}
                                        </select>
                                        {(draft.subQuestions?.length ?? 0) > 2 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateRowDraft(row.id, (prev) => {
                                                const nextSubs = (
                                                  prev.subQuestions ?? []
                                                ).filter((_, j) => j !== sqIdx);
                                                return {
                                                  ...prev,
                                                  subQuestions: nextSubs,
                                                  correctAnswers: nextSubs.map(
                                                    (s) => s.answer
                                                  ),
                                                  answerSummary:
                                                    formatMatchingAnswerSummary(
                                                      nextSubs
                                                    ),
                                                };
                                              })
                                            }
                                            aria-label={`删除第 ${sqIdx + 1} 小题`}
                                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <label className="block space-y-1">
                                  <span className="font-medium text-ink-2">
                                    正确答案
                                  </span>
                                  <textarea
                                    rows={2}
                                    value={draft.answerSummary}
                                    onChange={(e) =>
                                      updateRowDraft(row.id, (prev) => ({
                                        ...prev,
                                        answerSummary: e.target.value,
                                      }))
                                    }
                                    className="w-full p-2 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                  />
                                </label>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <label className="space-y-1">
                                  <span className="font-medium text-ink-2">
                                    解析（选填）
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.explanation}
                                    onChange={(e) =>
                                      updateRowDraft(row.id, (prev) => ({
                                        ...prev,
                                        explanation: e.target.value,
                                      }))
                                    }
                                    className="w-full h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="font-medium text-ink-2">
                                    核心考点（选填）
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.keyPoint}
                                    onChange={(e) =>
                                      updateRowDraft(row.id, (prev) => ({
                                        ...prev,
                                        keyPoint: e.target.value,
                                      }))
                                    }
                                    className="w-full h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                                  />
                                </label>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  {/* Save Target Bank Configuration */}
                  <div className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setSaveMode('new')}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-0.5 ${
                          saveMode === 'new'
                            ? 'bg-brand-soft border-brand-border'
                            : 'bg-surface border-line hover:border-brand-border'
                        }`}
                      >
                        <p className="text-xs sm:text-sm font-semibold text-ink">
                          新建独立题库
                        </p>
                        <p className="text-[11px] text-ink-3">
                          创建全新题库并独立记录刷题进度与错题本
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={customBanks.length === 0}
                        onClick={() => setSaveMode('append')}
                        className={`p-3 rounded-xl border text-left transition-colors space-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                          saveMode === 'append'
                            ? 'bg-brand-soft border-brand-border'
                            : 'bg-surface border-line hover:border-brand-border'
                        }`}
                      >
                        <p className="text-xs sm:text-sm font-semibold text-ink">
                          追加至已有自定义题库
                        </p>
                        <p className="text-[11px] text-ink-3">
                          {customBanks.length > 0
                            ? `自动与目标题库按题干查重（可选 ${customBanks.length} 个题库）`
                            : '暂无自定义题库，请先新建一个'}
                        </p>
                      </button>
                    </div>

                    {saveMode === 'new' ? (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-ink-2">
                          新题库名称
                        </span>
                        <input
                          type="text"
                          value={newBankName}
                          onChange={(e) => setNewBankName(e.target.value)}
                          maxLength={60}
                          placeholder="例如：生理学课堂习题集"
                          className="w-full h-9 px-3 text-xs sm:text-sm text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                        />
                      </label>
                    ) : (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-ink-2">
                          选择目标自定义题库
                        </span>
                        <select
                          value={appendTargetId}
                          onChange={(e) => setAppendTargetId(e.target.value)}
                          className="w-full h-9 px-3 text-xs sm:text-sm text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                        >
                          {customBanks.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}（现有 {b.questions.length} 题）
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {stats.errorCount > 0 && stats.validCount > 0 && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        提示：当前仍有 {stats.errorCount} 道格式异常题，可直接点上方「编辑」修复，或直接入库仅保存通过校验的 {stats.validCount} 道正常题。
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-6 py-3.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
          >
            {savedSummary ? '关闭' : '取消'}
          </button>

          {!savedSummary && rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={stats.validCount === 0}
                onClick={() => handleConfirmSave(false)}
                className="h-9 px-3.5 text-xs sm:text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
              >
                仅保存（{stats.validCount} 题）
              </button>
              <button
                type="button"
                disabled={stats.validCount === 0}
                onClick={() => handleConfirmSave(true)}
                className="h-9 px-4 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
              >
                保存并立即切换刷题
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
