import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Loader2,
  Maximize2,
  Save,
  Search,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type ComfyApiWorkflow,
  type ComfyNodeInputFieldSpec,
  type ComfyNodePayload,
  fetchComfyNodeObjectInfo,
  isComfyConnectionInput,
  validateComfyWorkflowFormat,
} from '../services/comfyuiImageService';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

export interface ComfyWorkflowVisualizerModalProps {
  isOpen: boolean;
  apiUrl: string;
  presetName: string;
  initialWorkflowJson: string;
  onSaveWorkflowJson: (nextJson: string) => void;
  onClose: () => void;
}

type NodeCategory =
  | 'vae'
  | 'clip'
  | 'unet'
  | 'lora'
  | 'latent'
  | 'sampler'
  | 'prompt'
  | 'output'
  | 'other';

interface CategoryVisualStyle {
  category: NodeCategory;
  badgeText: string;
  borderColor: string;
  glowColor: string;
  headerBg: string;
  strokeHex: string;
}

interface LayoutNode {
  id: string;
  node: ComfyNodePayload;
  title: string;
  style: CategoryVisualStyle;
  inputCount: number;
  scalarKeys: string[];
  summaryTag: string;
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  inputKey: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  strokeHex: string;
}

const NODE_WIDTH = 176;
const NODE_HEIGHT = 76;
const LAYER_GAP_X = 236;
const ROW_GAP_Y = 104;
const CANVAS_PAD_X = 64;
const CANVAS_PAD_Y = 68;

const CLASS_CHINESE_NAMES: Record<string, string> = {
  VAELoader: '加载VAE',
  VAEDecode: 'VAE解码',
  VAEEncode: 'VAE编码',
  CLIPLoader: '加载CLIP',
  DualCLIPLoader: '双CLIP加载器',
  CLIPTextEncode: 'CLIP文本编码',
  UNETLoader: 'UNet加载器',
  CheckpointLoaderSimple: 'Checkpoint加载器',
  LoraLoader: 'LoRA加载器',
  LoraLoaderModelOnly: 'LoRA加载器(仅模型)',
  EmptyLatentImage: '空Latent图像',
  EmptySD3LatentImage: '空Latent图像(SD3)',
  EmptyFlux2LatentImage: '空Latent图像（Flux2）',
  SkipLayerGuidanceDiTSimple: 'SkipLayerGuidanceDiTSimple',
  ModelSamplingAuraFlow: '采样算法(AuraFlow)',
  ModelSamplingFlux: '采样算法(Flux)',
  KSampler: 'K采样器',
  KSamplerAdvanced: '高级K采样器',
  SamplerCustom: '自定义采样器',
  SaveImage: '保存图像',
  PreviewImage: '预览图像',
};

const FIELD_CHINESE_LABELS: Record<string, string> = {
  lora_name: 'LoRA 模型文件 (lora_name)',
  strength_model: '模型权重 (strength_model)',
  strength_clip: 'CLIP 权重 (strength_clip)',
  unet_name: 'UNet 模型 (unet_name)',
  ckpt_name: '大模型 Checkpoint (ckpt_name)',
  vae_name: 'VAE 模型 (vae_name)',
  clip_name: 'CLIP 模型 (clip_name)',
  sampler_name: '采样器 (sampler_name)',
  scheduler: '调度器 (scheduler)',
  steps: '采样步数 (steps)',
  cfg: 'CFG 提示词相关性 (cfg)',
  denoise: '降噪幅度 (denoise)',
  seed: '随机种子 (seed)',
  noise_seed: '随机种子 (noise_seed)',
  width: '图像宽度 (width)',
  height: '图像高度 (height)',
  batch_size: '批次数量 (batch_size)',
  shift: '采样偏移 (shift)',
  double_layers: '双层跳层 (double_layers)',
  single_layers: '单层跳层 (single_layers)',
  start_percent: '起始比例 (start_percent)',
  end_percent: '结束比例 (end_percent)',
  text: '提示词文本 (text)',
  filename_prefix: '保存文件名前缀 (filename_prefix)',
};

const FALLBACK_ENUM_OPTIONS: Record<string, string[]> = {
  sampler_name: [
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_2m_sde',
    'dpmpp_sde',
    'uni_pc',
    'heun',
    'ddim',
  ],
  scheduler: [
    'simple',
    'normal',
    'karras',
    'exponential',
    'sgm_uniform',
    'beta',
    'ddim_uniform',
  ],
  weight_dtype: ['default', 'fp8_e4m3fn', 'fp8_e4m3fn_fast', 'fp8_e5m2'],
};

function classifyNodeStyle(node: ComfyNodePayload): CategoryVisualStyle {
  const ct = node.class_type;
  const title = (node._meta?.title || '').toLowerCase();

  if (ct.includes('Lora') || ct.includes('LoRA')) {
    return {
      category: 'lora',
      badgeText: 'LoRA',
      borderColor: 'border-cyan-400',
      glowColor: 'shadow-cyan-500/25',
      headerBg: 'bg-cyan-500/20 text-cyan-200',
      strokeHex: '#22d3ee',
    };
  }
  if (ct.includes('VAE')) {
    return {
      category: 'vae',
      badgeText: 'VAE',
      borderColor: 'border-amber-400',
      glowColor: 'shadow-amber-500/25',
      headerBg: 'bg-amber-500/20 text-amber-200',
      strokeHex: '#fbbf24',
    };
  }
  if (ct.includes('CLIPTextEncode') || ct.includes('Prompt') || title.includes('prompt')) {
    return {
      category: 'prompt',
      badgeText: 'Prompt',
      borderColor: 'border-sky-400',
      glowColor: 'shadow-sky-500/25',
      headerBg: 'bg-sky-500/20 text-sky-200',
      strokeHex: '#38bdf8',
    };
  }
  if (ct.includes('CLIP')) {
    return {
      category: 'clip',
      badgeText: 'CLIP',
      borderColor: 'border-rose-400',
      glowColor: 'shadow-rose-500/25',
      headerBg: 'bg-rose-500/20 text-rose-200',
      strokeHex: '#fb7185',
    };
  }
  if (
    ct.includes('UNET') ||
    ct.includes('Checkpoint') ||
    ct.includes('ModelSampling') ||
    ct.includes('SkipLayerGuidance')
  ) {
    return {
      category: 'unet',
      badgeText: 'Model',
      borderColor: 'border-purple-400',
      glowColor: 'shadow-purple-500/25',
      headerBg: 'bg-purple-500/20 text-purple-200',
      strokeHex: '#c084fc',
    };
  }
  if (ct.includes('Latent')) {
    return {
      category: 'latent',
      badgeText: 'Latent',
      borderColor: 'border-lime-400',
      glowColor: 'shadow-lime-500/25',
      headerBg: 'bg-lime-500/20 text-lime-200',
      strokeHex: '#a3e635',
    };
  }
  if (ct.includes('Sampler') || ct.includes('KSampler')) {
    return {
      category: 'sampler',
      badgeText: 'Sampler',
      borderColor: 'border-emerald-400',
      glowColor: 'shadow-emerald-500/25',
      headerBg: 'bg-emerald-500/20 text-emerald-200',
      strokeHex: '#34d399',
    };
  }
  if (ct.includes('SaveImage') || ct.includes('PreviewImage')) {
    return {
      category: 'output',
      badgeText: 'Output',
      borderColor: 'border-indigo-400',
      glowColor: 'shadow-indigo-500/25',
      headerBg: 'bg-indigo-500/20 text-indigo-200',
      strokeHex: '#818cf8',
    };
  }
  return {
    category: 'other',
    badgeText: 'Node',
    borderColor: 'border-slate-400',
    glowColor: 'shadow-slate-500/20',
    headerBg: 'bg-slate-500/20 text-slate-200',
    strokeHex: '#94a3b8',
  };
}

function getNodeDisplayTitle(node: ComfyNodePayload): string {
  const metaTitle = node._meta?.title?.trim();
  if (metaTitle) return metaTitle;
  return CLASS_CHINESE_NAMES[node.class_type] || node.class_type;
}

function getNodeShortSummary(node: ComfyNodePayload): string {
  const inp = node.inputs;
  if (typeof inp.lora_name === 'string') {
    const shortName = inp.lora_name.split(/[\\/]/).pop() || inp.lora_name;
    const w =
      typeof inp.strength_model === 'number' ? ` (${inp.strength_model})` : '';
    return `${shortName}${w}`;
  }
  if (typeof inp.unet_name === 'string') {
    return inp.unet_name.split(/[\\/]/).pop() || inp.unet_name;
  }
  if (typeof inp.ckpt_name === 'string') {
    return inp.ckpt_name.split(/[\\/]/).pop() || inp.ckpt_name;
  }
  if (typeof inp.vae_name === 'string') {
    return inp.vae_name.split(/[\\/]/).pop() || inp.vae_name;
  }
  if (typeof inp.clip_name === 'string') {
    return inp.clip_name.split(/[\\/]/).pop() || inp.clip_name;
  }
  if (typeof inp.width === 'number' && typeof inp.height === 'number') {
    return `${inp.width} × ${inp.height}`;
  }
  if (typeof inp.steps === 'number' && typeof inp.cfg === 'number') {
    return `${inp.steps}步 · CFG ${inp.cfg} · ${inp.sampler_name || 'sampler'}`;
  }
  if (typeof inp.text === 'string') {
    return inp.text.length > 22 ? `${inp.text.slice(0, 22)}…` : inp.text;
  }
  return `${Object.keys(inp).length} 个输入`;
}

/**
 * Computes left-to-right topological layering and smooth SVG Bezier edges for any ComfyUI API workflow.
 */
function buildWorkflowTopologyLayout(workflow: ComfyApiWorkflow): {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  totalWidth: number;
  totalHeight: number;
} {
  const nodeIds = Object.keys(workflow);
  const incomingMap = new Map<string, Array<{ fromId: string; inputKey: string }>>();

  for (const id of nodeIds) {
    const node = workflow[id];
    const incoming: Array<{ fromId: string; inputKey: string }> = [];
    for (const [k, v] of Object.entries(node.inputs || {})) {
      if (isComfyConnectionInput(v)) {
        const srcId = String(v[0]);
        if (workflow[srcId]) {
          incoming.push({ fromId: srcId, inputKey: k });
        }
      }
    }
    incomingMap.set(id, incoming);
  }

  // Compute longest path depth (layer) with cycle guard
  const memoLayer = new Map<string, number>();
  const visiting = new Set<string>();

  const getLayer = (id: string): number => {
    if (memoLayer.has(id)) return memoLayer.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = incomingMap.get(id) ?? [];
    let maxParentLayer = -1;
    for (const p of parents) {
      maxParentLayer = Math.max(maxParentLayer, getLayer(p.fromId));
    }
    visiting.delete(id);
    const layer = maxParentLayer + 1;
    memoLayer.set(id, layer);
    return layer;
  };

  for (const id of nodeIds) {
    getLayer(id);
  }

  // Group nodes by layer
  const layersMap = new Map<number, string[]>();
  let maxLayer = 0;
  for (const id of nodeIds) {
    const l = memoLayer.get(id) ?? 0;
    maxLayer = Math.max(maxLayer, l);
    const list = layersMap.get(l) ?? [];
    list.push(id);
    layersMap.set(l, list);
  }

  // Sort nodes inside each layer deterministically by numeric ID
  for (const list of layersMap.values()) {
    list.sort((a, b) => Number(a) - Number(b));
  }

  let maxRowsInAnyLayer = 1;
  for (const list of layersMap.values()) {
    maxRowsInAnyLayer = Math.max(maxRowsInAnyLayer, list.length);
  }

  const totalWidth =
    CANVAS_PAD_X * 2 + (maxLayer + 1) * NODE_WIDTH + maxLayer * (LAYER_GAP_X - NODE_WIDTH);
  const totalHeight =
    CANVAS_PAD_Y * 2 +
    maxRowsInAnyLayer * NODE_HEIGHT +
    Math.max(0, maxRowsInAnyLayer - 1) * (ROW_GAP_Y - NODE_HEIGHT);

  const layoutNodesMap = new Map<string, LayoutNode>();

  for (let l = 0; l <= maxLayer; l++) {
    const list = layersMap.get(l) ?? [];
    const columnHeight =
      list.length * NODE_HEIGHT + Math.max(0, list.length - 1) * (ROW_GAP_Y - NODE_HEIGHT);
    const startY = Math.max(CANVAS_PAD_Y, (totalHeight - columnHeight) / 2);

    list.forEach((id, rowIdx) => {
      const node = workflow[id];
      const style = classifyNodeStyle(node);
      const scalarKeys = Object.entries(node.inputs || {})
        .filter(([, val]) => !isComfyConnectionInput(val))
        .map(([k]) => k);
      const x = CANVAS_PAD_X + l * LAYER_GAP_X;
      const y = startY + rowIdx * ROW_GAP_Y;

      layoutNodesMap.set(id, {
        id,
        node,
        title: getNodeDisplayTitle(node),
        style,
        inputCount: Object.keys(node.inputs || {}).length,
        scalarKeys,
        summaryTag: getNodeShortSummary(node),
        layer: l,
        x,
        y,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      });
    });
  }

  const edges: LayoutEdge[] = [];
  for (const [toId, incoming] of incomingMap.entries()) {
    const targetNode = layoutNodesMap.get(toId);
    if (!targetNode) continue;

    incoming.forEach((conn, idx) => {
      const sourceNode = layoutNodesMap.get(conn.fromId);
      if (!sourceNode) return;
      const offsetRatio =
        incoming.length > 1 ? (idx / (incoming.length - 1) - 0.5) * 26 : 0;

      edges.push({
        id: `${conn.fromId}->${toId}:${conn.inputKey}`,
        fromId: conn.fromId,
        toId,
        inputKey: conn.inputKey,
        fromX: sourceNode.x + sourceNode.width,
        fromY: sourceNode.y + sourceNode.height / 2,
        toX: targetNode.x,
        toY: targetNode.y + targetNode.height / 2 + offsetRatio,
        strokeHex: sourceNode.style.strokeHex,
      });
    });
  }

  return {
    nodes: Array.from(layoutNodesMap.values()),
    edges,
    totalWidth: Math.max(640, totalWidth),
    totalHeight: Math.max(420, totalHeight),
  };
}

function getNumericRangeDefaults(key: string, currentVal: number): {
  min: number;
  max: number;
  step: number;
  isInt: boolean;
} {
  const lower = key.toLowerCase();
  if (lower.includes('strength')) {
    return { min: -2, max: 2, step: 0.05, isInt: false };
  }
  if (lower === 'denoise') {
    return { min: 0, max: 1, step: 0.01, isInt: false };
  }
  if (lower === 'cfg') {
    return { min: 1, max: 20, step: 0.5, isInt: false };
  }
  if (lower === 'steps') {
    return { min: 1, max: 60, step: 1, isInt: true };
  }
  if (lower === 'width' || lower === 'height') {
    return { min: 256, max: 2048, step: 64, isInt: true };
  }
  if (lower === 'batch_size') {
    return { min: 1, max: 8, step: 1, isInt: true };
  }
  if (lower === 'shift') {
    return { min: 0, max: 12, step: 0.25, isInt: false };
  }
  const isInt = Number.isInteger(currentVal);
  return {
    min: isInt ? 0 : -5,
    max: Math.max(isInt ? 100 : 10, Math.abs(currentVal) * 2),
    step: isInt ? 1 : 0.05,
    isInt,
  };
}

export const ComfyWorkflowVisualizerModal: React.FC<
  ComfyWorkflowVisualizerModalProps
> = ({
  isOpen,
  apiUrl,
  presetName,
  initialWorkflowJson,
  onSaveWorkflowJson,
  onClose,
}) => {
  useBodyScrollLock(isOpen);
  const [workflow, setWorkflow] = useState<ComfyApiWorkflow>({});
  const [parseError, setParseError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // Viewport Pan & Zoom State
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const dragStateRef = useRef<{
    isDragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    isDragging: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Selected Node for Bottom Drawer Parameter Editor
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [nodeInputDraft, setNodeInputDraft] = useState<Record<string, unknown>>({});
  const [nodeObjectSpecs, setNodeObjectSpecs] = useState<Record<
    string,
    ComfyNodeInputFieldSpec
  > | null>(null);
  const [loadingSpecs, setLoadingSpecs] = useState(false);
  const [activeEnumPickerKey, setActiveEnumPickerKey] = useState<string | null>(null);
  const [enumSearchQuery, setEnumSearchQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedNodeId(null);
    setSaveToast(null);
    try {
      const parsed = JSON.parse(initialWorkflowJson);
      const res = validateComfyWorkflowFormat(parsed);
      if (!res.ok || !res.workflow) {
        setParseError(res.error || '工作流格式无效');
        setWorkflow({});
      } else {
        setParseError(null);
        setWorkflow(res.workflow);
      }
    } catch (err) {
      setParseError(
        `工作流 JSON 解析失败：${err instanceof Error ? err.message : '语法错误'}`
      );
      setWorkflow({});
    }
  }, [isOpen, initialWorkflowJson]);

  const layout = useMemo(() => buildWorkflowTopologyLayout(workflow), [workflow]);

  const fitViewToScreen = () => {
    const el = viewportRef.current;
    if (!el) {
      setScale(0.85);
      setPan({ x: 20, y: 20 });
      return;
    }
    const vw = el.clientWidth || 360;
    const vh = el.clientHeight || 480;
    const scaleX = (vw - 24) / layout.totalWidth;
    const scaleY = (vh - 36) / layout.totalHeight;
    const nextScale = Math.max(0.38, Math.min(1.1, Math.min(scaleX, scaleY)));
    const centeredX = Math.max(12, (vw - layout.totalWidth * nextScale) / 2);
    const centeredY = Math.max(12, (vh - layout.totalHeight * nextScale) / 2);
    setScale(Number(nextScale.toFixed(2)));
    setPan({ x: Math.round(centeredX), y: Math.round(centeredY) });
  };

  useEffect(() => {
    if (!isOpen || layout.nodes.length === 0) return;
    const timer = window.setTimeout(() => {
      fitViewToScreen();
    }, 40);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, layout.nodes.length]);

  // On-demand fetch of /object_info/{class_type} when a node is opened
  useEffect(() => {
    if (!selectedNodeId || !workflow[selectedNodeId]) {
      setNodeObjectSpecs(null);
      setActiveEnumPickerKey(null);
      return;
    }
    const targetNode = workflow[selectedNodeId];
    setNodeInputDraft({ ...targetNode.inputs });
    setActiveEnumPickerKey(null);
    setEnumSearchQuery('');

    let cancelled = false;
    setLoadingSpecs(true);
    fetchComfyNodeObjectInfo(apiUrl, targetNode.class_type)
      .then((specs) => {
        if (!cancelled) {
          setNodeObjectSpecs(specs);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSpecs(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedNodeId, apiUrl, workflow]);

  if (!isOpen) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-node-card="true"]')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      isDragging: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.isDragging) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      st.moved = true;
    }
    setPan({
      x: st.originX + dx,
      y: st.originY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.isDragging) {
      dragStateRef.current.isDragging = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    setScale((prev) =>
      Number(Math.max(0.32, Math.min(1.65, prev + delta)).toFixed(2))
    );
  };

  const handleApplyNodeDraft = () => {
    if (!selectedNodeId || !workflow[selectedNodeId]) return;
    setWorkflow((prev) => ({
      ...prev,
      [selectedNodeId]: {
        ...prev[selectedNodeId],
        inputs: { ...nodeInputDraft },
      },
    }));
    setSelectedNodeId(null);
    setSaveToast(`已更新节点 #${selectedNodeId} 参数，点击右上角「保存修改」正式写入工作流`);
  };

  const handleSaveAllAndClose = () => {
    // Also commit open node drawer changes if any
    let finalWorkflow = workflow;
    if (selectedNodeId && workflow[selectedNodeId]) {
      finalWorkflow = {
        ...workflow,
        [selectedNodeId]: {
          ...workflow[selectedNodeId],
          inputs: { ...nodeInputDraft },
        },
      };
    }
    const formatted = JSON.stringify(finalWorkflow, null, 2);
    onSaveWorkflowJson(formatted);
    onClose();
  };

  const selectedLayoutNode = selectedNodeId
    ? layout.nodes.find((n) => n.id === selectedNodeId) ?? null
    : null;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] bg-slate-950/90 backdrop-blur-md flex flex-col select-none touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="ComfyUI 工作流可视化节点编辑器"
    >
      {/* Top Toolbar */}
      <div className="px-3 sm:px-5 py-2.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 touch-none">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-slate-100 truncate">
              工作流可视化 · {presetName}
            </h3>
            <p className="text-[10.5px] text-slate-400 truncate">
              点击任意节点修改 LoRA 模型、权重、步数或宽高（共 {layout.nodes.length} 个节点）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setScale((s) => Number(Math.min(1.65, s + 0.14).toFixed(2)))
            }
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
            title="放大画布"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">放大</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setScale((s) => Number(Math.max(0.32, s - 0.14).toFixed(2)))
            }
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
            title="缩小画布"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">缩小</span>
          </button>

          <button
            type="button"
            onClick={fitViewToScreen}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
            title="重置居中视图"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>重置</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAllAndClose}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg shadow-sm cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>保存修改</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
            aria-label="关闭可视化画布"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category Color Legend + Toast Bar */}
      <div className="px-3 sm:px-5 py-1.5 bg-slate-900/75 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-300 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> VAE
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-400" /> CLIP
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-purple-400" /> UNet/Model
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
            <span className="w-2 h-2 rounded-full bg-cyan-400" /> LoRA加载器
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-400" /> Prompt
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-lime-400" /> Latent
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400" /> K采样器
          </span>
        </div>

        <div className="flex items-center gap-2">
          {saveToast && (
            <span className="text-emerald-300 font-medium">{saveToast}</span>
          )}
          <span className="text-slate-400 font-mono">
            缩放 {Math.round(scale * 100)}%
          </span>
        </div>
      </div>

      {/* Interactive Pan/Zoom Dark Grid Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing touch-none"
        style={{
          backgroundImage:
            'radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        {parseError ? (
          <div className="h-full flex items-center justify-center p-6">
            <div className="max-w-md p-4 rounded-xl bg-rose-950/80 border border-rose-500/60 text-rose-100 text-xs space-y-2">
              <p className="font-bold text-sm">无法渲染工作流拓扑图</p>
              <p className="leading-relaxed">{parseError}</p>
            </div>
          </div>
        ) : (
          <div
            className="absolute top-0 left-0 origin-top-left transition-transform duration-75"
            style={{
              width: layout.totalWidth,
              height: layout.totalHeight,
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            }}
          >
            {/* SVG Directed Bezier Edges Layer */}
            <svg
              width={layout.totalWidth}
              height={layout.totalHeight}
              className="absolute inset-0 pointer-events-none overflow-visible"
            >
              <defs>
                <marker
                  id="comfy-edge-arrow"
                  viewBox="0 0 10 10"
                  refX="7"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#94a3b8" />
                </marker>
              </defs>

              {layout.edges.map((edge) => {
                const dx = Math.max(54, Math.abs(edge.toX - edge.fromX) * 0.48);
                const c1x = edge.fromX + dx;
                const c1y = edge.fromY;
                const c2x = edge.toX - dx;
                const c2y = edge.toY;
                const pathD = `M ${edge.fromX} ${edge.fromY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${edge.toX} ${edge.toY}`;
                const isHighlighted =
                  selectedNodeId === edge.fromId || selectedNodeId === edge.toId;

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={edge.strokeHex}
                      strokeWidth={isHighlighted ? 2.8 : 1.9}
                      strokeOpacity={isHighlighted ? 0.95 : 0.62}
                      markerEnd="url(#comfy-edge-arrow)"
                    />
                  </g>
                );
              })}
            </svg>

            {/* Node Cards Layer */}
            {layout.nodes.map((item) => {
              const isSelected = selectedNodeId === item.id;
              const isLora = item.style.category === 'lora';
              const isDisabledLora =
                isLora &&
                typeof item.node.inputs.strength_model === 'number' &&
                item.node.inputs.strength_model === 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  data-node-card="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(item.id);
                  }}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    height: item.height,
                  }}
                  className={`absolute text-left rounded-xl bg-slate-900/95 border-2 p-2.5 shadow-lg transition-all cursor-pointer flex flex-col justify-between ${
                    item.style.borderColor
                  } ${item.style.glowColor} ${
                    isSelected
                      ? 'ring-3 ring-white/80 scale-[1.03] z-20'
                      : 'hover:scale-[1.02] z-10'
                  } ${isDisabledLora ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-mono font-bold text-slate-300">
                      #{item.id}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold ${item.style.headerBg}`}
                    >
                      {item.style.badgeText}
                    </span>
                  </div>

                  <div className="text-xs font-bold text-slate-100 truncate">
                    {item.title}
                  </div>

                  <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                    <span className="truncate font-mono text-slate-300/90">
                      {item.summaryTag}
                    </span>
                    <span className="shrink-0 text-[9.5px] text-slate-400">
                      {item.inputCount}输入
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Slide-Up Node Parameter Editing Drawer */}
      {selectedLayoutNode && (
        <div className="bg-slate-900 border-t-2 border-indigo-500/70 shadow-2xl max-h-[64vh] flex flex-col z-30 animate-in slide-in-from-bottom duration-150">
          {/* Drawer Header */}
          <div className="px-4 py-2.5 bg-slate-800/90 border-b border-slate-700/80 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${selectedLayoutNode.style.headerBg}`}
              >
                #{selectedLayoutNode.id}
              </span>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                  {selectedLayoutNode.title}{' '}
                  <span className="text-[11px] font-mono font-normal text-slate-400">
                    ({selectedLayoutNode.node.class_type})
                  </span>
                </h4>
              </div>
              {loadingSpecs && (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-indigo-300">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  拉取本地列表…
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleApplyNodeDraft}
                className="inline-flex items-center gap-1 h-7 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                确认修改该节点
              </button>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="inline-flex items-center justify-center w-7 h-7 text-slate-400 hover:text-white bg-slate-700/70 rounded-lg cursor-pointer"
                aria-label="关闭节点抽屉"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Drawer Body: Editable Non-Link Scalar Parameters */}
          <div className="p-4 flex-1 min-h-0 overflow-y-auto overscroll-y-contain space-y-3.5">
            {selectedLayoutNode.scalarKeys.length === 0 ? (
              <p className="text-xs text-slate-400">
                该节点所有输入均为上游节点连线，无可调标量参数。
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selectedLayoutNode.scalarKeys.map((key) => {
                  const val = nodeInputDraft[key];
                  const spec = nodeObjectSpecs?.[key];
                  const label = FIELD_CHINESE_LABELS[key] || key;

                  // Determine if this field has enum options (from /object_info or fallback list)
                  const enumOptions =
                    spec?.kind === 'enum' && spec.options && spec.options.length > 0
                      ? spec.options
                      : FALLBACK_ENUM_OPTIONS[key] || null;

                  const isModelOrLoraFile =
                    key.endsWith('_name') ||
                    key === 'lora_name' ||
                    key === 'ckpt_name' ||
                    key === 'unet_name' ||
                    key === 'vae_name' ||
                    key === 'clip_name';

                  // 1. Searchable Dropdown / Enum Selector (e.g. lora_name, sampler_name, scheduler)
                  if (enumOptions && typeof val === 'string') {
                    const isPickerOpen = activeEnumPickerKey === key;
                    const filteredOptions = enumSearchQuery.trim()
                      ? enumOptions.filter((opt) =>
                          opt
                            .toLowerCase()
                            .includes(enumSearchQuery.trim().toLowerCase())
                        )
                      : enumOptions;

                    return (
                      <div
                        key={key}
                        className="p-2.5 rounded-xl bg-slate-800/75 border border-slate-700/80 space-y-1.5 sm:col-span-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-slate-200">
                            {label}
                          </label>
                          <span className="text-[10px] text-emerald-400">
                            已同步本地列表 ({enumOptions.length} 项)
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEnumPickerKey(isPickerOpen ? null : key);
                              setEnumSearchQuery('');
                            }}
                            className="flex-1 h-9 px-3 text-xs font-mono text-left text-white bg-slate-900 border border-slate-600 hover:border-indigo-400 rounded-lg flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="truncate">{val || '点击选择…'}</span>
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </button>
                        </div>

                        {isPickerOpen && (
                          <div className="mt-1.5 p-2 rounded-lg bg-slate-950 border border-slate-700 space-y-2">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                              <input
                                type="text"
                                value={enumSearchQuery}
                                onChange={(e) => setEnumSearchQuery(e.target.value)}
                                placeholder="输入关键词搜索 LoRA / 模型 / 采样器…"
                                className="w-full h-8 pl-8 pr-2.5 text-xs text-white bg-slate-900 border border-slate-700 rounded-md focus:outline-none focus:border-indigo-400"
                              />
                            </div>
                            <div className="max-h-40 min-h-0 overflow-y-auto overscroll-y-contain space-y-1 pr-1">
                              {filteredOptions.length === 0 ? (
                                <p className="text-[11px] text-slate-400 py-2 text-center">
                                  未找到匹配项，也可在下方直接手动输入文件名
                                </p>
                              ) : (
                                filteredOptions.map((opt) => {
                                  const active = opt === val;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => {
                                        setNodeInputDraft((prev) => ({
                                          ...prev,
                                          [key]: opt,
                                        }));
                                        setActiveEnumPickerKey(null);
                                      }}
                                      className={`w-full px-2.5 py-1.5 text-left text-xs font-mono rounded-md flex items-center justify-between gap-2 cursor-pointer ${
                                        active
                                          ? 'bg-indigo-600 text-white font-semibold'
                                          : 'text-slate-200 hover:bg-slate-800'
                                      }`}
                                    >
                                      <span className="truncate">{opt}</span>
                                      {active && (
                                        <Check className="w-3.5 h-3.5 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}

                        {/* Manual input fallback so user can always paste a custom filename */}
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            setNodeInputDraft((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          placeholder="或在此手动输入文件名…"
                          className="w-full h-7 px-2.5 text-[11px] font-mono text-slate-300 bg-slate-900/60 border border-slate-700/70 rounded-md focus:outline-none focus:border-indigo-400"
                        />
                      </div>
                    );
                  }

                  // 2. Numeric Parameter (LoRA strength_model, strength_clip, cfg, steps, width, height, denoise)
                  if (typeof val === 'number') {
                    const range = getNumericRangeDefaults(key, val);
                    const min = spec?.min ?? range.min;
                    const max = spec?.max ?? range.max;
                    const step = spec?.step ?? range.step;
                    const isStrength = key.toLowerCase().includes('strength');
                    const isSeed = key === 'seed' || key === 'noise_seed';

                    if (isSeed) {
                      return (
                        <div
                          key={key}
                          className="p-2.5 rounded-xl bg-slate-800/75 border border-slate-700/80 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-semibold text-slate-200">
                              {label}
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setNodeInputDraft((prev) => ({
                                  ...prev,
                                  [key]: '%seed%',
                                }))
                              }
                              className="text-[10.5px] text-indigo-300 hover:underline cursor-pointer"
                            >
                              设为每次随机 (%seed%)
                            </button>
                          </div>
                          <input
                            type="number"
                            value={val}
                            onChange={(e) =>
                              setNodeInputDraft((prev) => ({
                                ...prev,
                                [key]: Number(e.target.value) || 0,
                              }))
                            }
                            className="w-full h-8 px-2.5 text-xs font-mono text-white bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:border-indigo-400"
                          />
                        </div>
                      );
                    }

                    return (
                      <div
                        key={key}
                        className="p-2.5 rounded-xl bg-slate-800/75 border border-slate-700/80 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1">
                            <SlidersHorizontal className="w-3 h-3 text-indigo-400" />
                            {label}
                          </label>
                          <div className="flex items-center gap-1.5">
                            {isStrength && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNodeInputDraft((prev) => ({
                                      ...prev,
                                      [key]: 0,
                                    }))
                                  }
                                  className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-700 hover:bg-slate-600 text-slate-200 cursor-pointer"
                                  title="设为 0 临时禁用该 LoRA"
                                >
                                  0 (禁用)
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNodeInputDraft((prev) => ({
                                      ...prev,
                                      [key]: 0.85,
                                    }))
                                  }
                                  className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-indigo-600/40 hover:bg-indigo-600/60 text-indigo-200 cursor-pointer"
                                >
                                  0.85
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNodeInputDraft((prev) => ({
                                      ...prev,
                                      [key]: 1.0,
                                    }))
                                  }
                                  className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-700 hover:bg-slate-600 text-slate-200 cursor-pointer"
                                >
                                  1.0
                                </button>
                              </>
                            )}
                            <input
                              type="number"
                              step={step}
                              value={val}
                              onChange={(e) =>
                                setNodeInputDraft((prev) => ({
                                  ...prev,
                                  [key]: Number(e.target.value),
                                }))
                              }
                              className="w-20 h-7 px-2 text-xs font-mono text-right text-white bg-slate-900 border border-slate-700 rounded-md focus:outline-none focus:border-indigo-400"
                            />
                          </div>
                        </div>

                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={Math.max(min, Math.min(max, val))}
                          onChange={(e) =>
                            setNodeInputDraft((prev) => ({
                              ...prev,
                              [key]: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-indigo-500 cursor-pointer"
                        />
                      </div>
                    );
                  }

                  // 3. String / Prompt / Offline Model Filename Input
                  return (
                    <div
                      key={key}
                      className={`p-2.5 rounded-xl bg-slate-800/75 border border-slate-700/80 space-y-1.5 ${
                        key === 'text' || isModelOrLoraFile ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-slate-200">
                          {label}
                        </label>
                        {isModelOrLoraFile && (
                          <span className="text-[10px] text-slate-400">
                            连接 ComfyUI 后自动加载本地下拉列表，离线也可直接手填
                          </span>
                        )}
                        {key === 'text' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setNodeInputDraft((prev) => ({
                                  ...prev,
                                  [key]: '%prompt%',
                                }))
                              }
                              className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 cursor-pointer"
                            >
                              绑定正面 %prompt%
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setNodeInputDraft((prev) => ({
                                  ...prev,
                                  [key]: '%negative%',
                                }))
                              }
                              className="px-1.5 py-0.5 text-[10px] rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                            >
                              绑定负面 %negative%
                            </button>
                          </div>
                        )}
                      </div>

                      {key === 'text' || spec?.multiline ? (
                        <textarea
                          rows={2}
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setNodeInputDraft((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          className="w-full p-2 text-xs font-mono text-white bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:border-indigo-400 resize-y"
                        />
                      ) : (
                        <input
                          type="text"
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setNodeInputDraft((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          className="w-full h-8 px-2.5 text-xs font-mono text-white bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:border-indigo-400"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
