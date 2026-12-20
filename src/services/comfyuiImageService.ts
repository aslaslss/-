import {
  type PaperSpriteState,
  type SpriteGenPhase,
  type SpriteVariant,
} from '../types/companion';
import {
  savePaperSprite,
  type StoredPaperSpriteRecord,
} from '../utils/modelDb';
import {
  DEFAULT_MATTING_TOLERANCE,
  matteAndTrimWhiteBackground,
} from './genaiImageService';

export const DEFAULT_COMFYUI_API_URL = 'http://127.0.0.1:8188';
export const DEFAULT_NEGATIVE_PROMPT =
  'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, complex background, dark background, drop shadow, cast shadow, multiple characters';

const COMFYUI_URL_STORAGE_KEY = 'medstats_comfyui_api_url_v1';
const COMFYUI_NEG_STORAGE_KEY = 'medstats_comfyui_negative_prompt_v1';
const COMFYUI_PRESETS_STORAGE_KEY = 'medstats_comfyui_workflow_presets_v2';
const COMFYUI_ACTIVE_PRESET_KEY = 'medstats_comfyui_active_preset_id_v2';

export type ComfyNodePayload = {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: {
    title?: string;
    [key: string]: unknown;
  };
};

export type ComfyApiWorkflow = Record<string, ComfyNodePayload>;

export interface ComfyWorkflowPreset {
  id: string;
  name: string;
  workflowJson: string;
  updatedAt: number;
  isBuiltin?: boolean;
}

export interface ComfyConnectionStatus {
  ok: boolean;
  apiUrl: string;
  deviceSummary: string;
  vramSummary?: string;
  comfyVersion?: string;
  error?: string;
}

export interface ComfyNodeInputFieldSpec {
  name: string;
  kind: 'enum' | 'float' | 'int' | 'string' | 'boolean';
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  multiline?: boolean;
}

export interface ComfyGenerateSpriteParams {
  characterId: string;
  variant: SpriteVariant;
  state?: PaperSpriteState;
  seed?: number;
  apiUrl?: string;
  workflowJson: string;
  positivePrompt: string;
  negativePrompt?: string;
  tolerance?: number;
  presetName?: string;
  onPhaseChange?: (phase: SpriteGenPhase) => void;
  onProgressNote?: (note: string) => void;
  signal?: AbortSignal;
}

export interface ComfyGenerateSpriteResult {
  record: StoredPaperSpriteRecord;
  promptId: string;
  usedPresetName: string;
}

// In-memory cache for GET {apiUrl}/object_info/{class_type}
const objectInfoCache = new Map<string, Record<string, ComfyNodeInputFieldSpec>>();

/**
 * Default built-in MOSS Image ComfyUI API Workflow Preset (from MOSS_00021___1__57f0ba95.json)
 */
export const DEFAULT_BUILTIN_WORKFLOW_OBJECT: ComfyApiWorkflow = {
  '1': {
    inputs: {
      samples: ['2', 0],
      vae: ['3', 0],
    },
    class_type: 'VAEDecode',
    _meta: {
      title: 'VAE解码',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '2': {
    inputs: {
      seed: 84545231896280,
      steps: 12,
      cfg: 1,
      sampler_name: 'euler',
      scheduler: 'sgm_uniform',
      denoise: 1,
      model: ['83', 0],
      positive: ['6', 0],
      negative: ['7', 0],
      latent_image: ['9', 0],
    },
    class_type: 'KSampler',
    _meta: {
      title: 'K采样器',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '3': {
    inputs: {
      vae_name: 'flux2-vae.safetensors',
    },
    class_type: 'VAELoader',
    _meta: {
      title: '加载VAE',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '4': {
    inputs: {
      clip_name: 'qwen3.5_9b_int8_convrot.safetensors',
      type: 'moss_image',
      device: 'default',
    },
    class_type: 'CLIPLoader',
    _meta: {
      title: '加载CLIP',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '5': {
    inputs: {
      unet_name: 'moss_image_sft_int8_convrot.safetensors',
      weight_dtype: 'default',
    },
    class_type: 'UNETLoader',
    _meta: {
      title: 'UNet加载器',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '6': {
    inputs: {
      text: 's2msun9, early teen girl, modern casual style, wearing a dark, buttoned-up coat, plaid scarf covering her mouth and neck, light brown bob hairstyle with subtle waves and hair covered with snow, neutral makeup with noticeable eyeliner,  winter outdoor setting, in forest, trees covered with snow, dutch angle, selfie.\n',
      clip: ['4', 0],
    },
    class_type: 'CLIPTextEncode',
    _meta: {
      title: 'Positive Prompt',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '7': {
    inputs: {
      text: 'worst quality, low quality, bad anatomy, watermark, jpeg artifact, blurry, sepia, sketch, ',
      clip: ['4', 0],
    },
    class_type: 'CLIPTextEncode',
    _meta: {
      title: 'Negative Prompt (empty = reference default)',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '8': {
    inputs: {
      double_layers: '',
      single_layers: '22',
      start_percent: 0,
      end_percent: 0.5,
      model: ['5', 0],
    },
    class_type: 'SkipLayerGuidanceDiTSimple',
    _meta: {
      title: 'SkipLayerGuidanceDiTSimple (uncond skips block 22)',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '9': {
    inputs: {
      width: 1024,
      height: 1536,
      batch_size: 1,
    },
    class_type: 'EmptyFlux2LatentImage',
    _meta: {
      title: '空Latent图像（Flux2）',
      cnr_id: 'comfy-core',
      ver: '0.39.0',
    },
  },
  '77': {
    inputs: {
      filename_prefix: 'MOSS',
      images: ['1', 0],
    },
    class_type: 'SaveImage',
    _meta: {
      title: '保存图像',
      cnr_id: 'comfy-core',
      ver: '0.40.0',
    },
  },
  '78': {
    inputs: {
      lora_name: '3moss\\samsung_moss.safetensors',
      strength_model: 0.7,
      model: ['8', 0],
    },
    class_type: 'LoraLoaderModelOnly',
    _meta: {
      title: 'LoRA加载器（仅模型）',
      cnr_id: 'comfy-core',
      ver: '0.40.0',
    },
  },
  '82': {
    inputs: {
      lora_name: '3moss\\nicegirls_v2_moss.safetensors',
      strength_model: 0.6,
      model: ['78', 0],
    },
    class_type: 'LoraLoaderModelOnly',
    _meta: {
      title: 'LoRA加载器（仅模型）',
      cnr_id: 'comfy-core',
      ver: '0.45.2',
    },
  },
  '83': {
    inputs: {
      lora_name:
        '3moss\\moss_image_sft_4_steps_lora_v2_600_avg_rank_72_bf16.safetensors',
      strength_model: 1,
      model: ['82', 0],
    },
    class_type: 'LoraLoaderModelOnly',
    _meta: {
      title: 'LoRA加载器（仅模型）',
      cnr_id: 'comfy-core',
      ver: '0.45.2',
    },
  },
};

export const BUILTIN_COMFY_PRESETS: ComfyWorkflowPreset[] = [
  {
    id: 'builtin_moss_lora',
    name: 'MOSS 默认立绘工作流 (Qwen3.5 + 3×LoRA + Flux2 VAE)',
    workflowJson: JSON.stringify(DEFAULT_BUILTIN_WORKFLOW_OBJECT, null, 2),
    updatedAt: 1733000000000,
    isBuiltin: true,
  },
];

export function normalizeComfyApiUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return DEFAULT_COMFYUI_API_URL;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withProto.replace(/\/+$/, '');
}

export function loadComfyApiUrl(): string {
  try {
    const saved = window.localStorage.getItem(COMFYUI_URL_STORAGE_KEY);
    return saved ? normalizeComfyApiUrl(saved) : DEFAULT_COMFYUI_API_URL;
  } catch {
    return DEFAULT_COMFYUI_API_URL;
  }
}

export function saveComfyApiUrl(rawUrl: string): string {
  const normalized = normalizeComfyApiUrl(rawUrl);
  try {
    window.localStorage.setItem(COMFYUI_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function loadComfyNegativePrompt(): string {
  try {
    const saved = window.localStorage.getItem(COMFYUI_NEG_STORAGE_KEY);
    return saved !== null ? saved : DEFAULT_NEGATIVE_PROMPT;
  } catch {
    return DEFAULT_NEGATIVE_PROMPT;
  }
}

export function saveComfyNegativePrompt(text: string): void {
  try {
    window.localStorage.setItem(COMFYUI_NEG_STORAGE_KEY, text);
  } catch {
    // ignore
  }
}

export function loadComfyWorkflowPresets(): ComfyWorkflowPreset[] {
  try {
    const raw = window.localStorage.getItem(COMFYUI_PRESETS_STORAGE_KEY);
    if (!raw) return [...BUILTIN_COMFY_PRESETS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...BUILTIN_COMFY_PRESETS];
    }
    const valid: ComfyWorkflowPreset[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.workflowJson === 'string'
      ) {
        valid.push({
          id: item.id,
          name: item.name,
          workflowJson: item.workflowJson,
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
          isBuiltin: Boolean(item.isBuiltin),
        });
      }
    }
    return valid.length > 0 ? valid : [...BUILTIN_COMFY_PRESETS];
  } catch {
    return [...BUILTIN_COMFY_PRESETS];
  }
}

export function saveComfyWorkflowPresets(presets: ComfyWorkflowPreset[]): void {
  try {
    window.localStorage.setItem(COMFYUI_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore
  }
}

export function loadActiveComfyPresetId(presets: ComfyWorkflowPreset[]): string {
  try {
    const saved = window.localStorage.getItem(COMFYUI_ACTIVE_PRESET_KEY);
    if (saved && presets.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore
  }
  return presets[0]?.id ?? BUILTIN_COMFY_PRESETS[0].id;
}

export function saveActiveComfyPresetId(id: string): void {
  try {
    window.localStorage.setItem(COMFYUI_ACTIVE_PRESET_KEY, id);
  } catch {
    // ignore
  }
}

/**
 * Validates whether a parsed JSON object is a valid ComfyUI API format workflow
 * vs. a UI graph format (containing `nodes` and `links` arrays).
 */
export function validateComfyWorkflowFormat(parsed: unknown): {
  ok: boolean;
  isUiFormat?: boolean;
  workflow?: ComfyApiWorkflow;
  error?: string;
} {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: '工作流 JSON 必须是有效的键值对对象。',
    };
  }
  const obj = parsed as Record<string, unknown>;

  if (Array.isArray(obj.nodes) && Array.isArray(obj.links)) {
    return {
      ok: false,
      isUiFormat: true,
      error:
        '检测到这是 ComfyUI 网页画布格式（含 nodes/links 数组），无法直接用于 API 调用。请在 ComfyUI 设置中开启 Dev Mode，然后点击「导出 (API) / Save (API Format)」再导入。',
    };
  }

  const entries = Object.entries(obj);
  if (entries.length === 0) {
    return {
      ok: false,
      error: '工作流 JSON 为空，请添加至少一个 ComfyUI 节点。',
    };
  }

  const workflow: ComfyApiWorkflow = {};
  let validNodeCount = 0;

  for (const [nodeId, rawNode] of entries) {
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) {
      continue;
    }
    const n = rawNode as Record<string, unknown>;
    if (typeof n.class_type === 'string' && n.inputs && typeof n.inputs === 'object') {
      workflow[nodeId] = {
        class_type: n.class_type,
        inputs: { ...(n.inputs as Record<string, unknown>) },
        _meta:
          n._meta && typeof n._meta === 'object'
            ? { ...(n._meta as Record<string, unknown>) }
            : undefined,
      };
      validNodeCount += 1;
    }
  }

  if (validNodeCount === 0) {
    return {
      ok: false,
      error:
        '未识别到包含 class_type 与 inputs 的有效 API 节点。请确认导入的是 ComfyUI「导出 (API)」格式 JSON。',
    };
  }

  return { ok: true, workflow };
}

/**
 * Diagnoses browser network / Mixed Content / CORS errors when talking to local or LAN ComfyUI.
 */
export function formatComfyNetworkError(rawErr: unknown, apiUrl: string): string {
  const errMsg = rawErr instanceof Error ? rawErr.message : String(rawErr || '');
  const isHttpsPage =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const isHttpTarget = /^http:\/\//i.test(apiUrl);

  if (
    errMsg.includes('Failed to fetch') ||
    errMsg.includes('NetworkError') ||
    errMsg.includes('Load failed')
  ) {
    if (isHttpsPage && isHttpTarget) {
      return `无法连接 ${apiUrl}：① 当前页面为 HTTPS，浏览器默认拦截 HTTP 局域网/本地请求（Mixed Content），请在浏览器地址栏右侧/网站设置中允许「不安全内容 (Insecure content)」或为 ComfyUI 配置 HTTPS 隧道；② 请确认 ComfyUI 启动参数包含 --listen 0.0.0.0 --enable-cors-header "*"。`;
    }
    return `无法连接 ComfyUI (${apiUrl})：请检查 ① ComfyUI 是否已启动；② 跨域或局域网访问请在启动脚本加入 --listen 0.0.0.0 --enable-cors-header "*"。`;
  }

  if (errMsg.includes('timed out') || errMsg.includes('Timeout') || errMsg.includes('aborted')) {
    return `连接 ComfyUI (${apiUrl}) 超时（5秒未响应），请确认 IP 端口正确且防火墙已放行 8188 端口。`;
  }

  return errMsg || `请求 ComfyUI (${apiUrl}) 失败。`;
}

/**
 * Tests connection to ComfyUI via GET {apiUrl}/system_stats (5 second timeout).
 */
export async function testComfyUiConnection(
  rawApiUrl: string
): Promise<ComfyConnectionStatus> {
  const apiUrl = normalizeComfyApiUrl(rawApiUrl);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${apiUrl}/system_stats`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        apiUrl,
        deviceSummary: `HTTP ${res.status}`,
        error: `ComfyUI 返回 HTTP ${res.status}，请确认地址是否为 ComfyUI 根路径。`,
      };
    }

    const data = (await res.json()) as {
      system?: { comfyui_version?: string; os?: string };
      devices?: Array<{
        name?: string;
        type?: string;
        vram_total?: number;
        vram_free?: number;
      }>;
    };

    const dev = data.devices?.[0];
    const devName = dev?.name
      ? dev.name.replace(/^cuda:\d+\s*/i, '').trim()
      : dev?.type || '在线设备';
    let vramSummary: string | undefined;
    if (typeof dev?.vram_total === 'number' && dev.vram_total > 0) {
      const totalGb = (dev.vram_total / (1024 * 1024 * 1024)).toFixed(1);
      const freeGb =
        typeof dev.vram_free === 'number'
          ? (dev.vram_free / (1024 * 1024 * 1024)).toFixed(1)
          : null;
      vramSummary = freeGb ? `显存 ${freeGb}/${totalGb} GB 可用` : `显存 ${totalGb} GB`;
    }

    return {
      ok: true,
      apiUrl,
      deviceSummary: devName,
      vramSummary,
      comfyVersion: data.system?.comfyui_version,
    };
  } catch (err) {
    return {
      ok: false,
      apiUrl,
      deviceSummary: '未连接',
      error: formatComfyNetworkError(err, apiUrl),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * On-demand fetches node metadata via GET {apiUrl}/object_info/{class_type} with in-memory cache.
 * Extracts enum lists (e.g. installed LoRAs, checkpoints, UNets, VAEs, CLIPs, samplers, schedulers)
 * and numeric constraints (min, max, step) for mobile-friendly node drawer editing.
 */
export async function fetchComfyNodeObjectInfo(
  rawApiUrl: string,
  classType: string
): Promise<Record<string, ComfyNodeInputFieldSpec> | null> {
  const apiUrl = normalizeComfyApiUrl(rawApiUrl);
  const cacheKey = `${apiUrl}::${classType}`;
  const cached = objectInfoCache.get(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);

  try {
    const res = await fetch(
      `${apiUrl}/object_info/${encodeURIComponent(classType)}`,
      {
        method: 'GET',
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as Record<
      string,
      {
        input?: {
          required?: Record<string, unknown>;
          optional?: Record<string, unknown>;
        };
      }
    >;

    const nodeDef = payload?.[classType];
    if (!nodeDef?.input) return null;

    const mergedInputs: Record<string, unknown> = {
      ...(nodeDef.input.optional ?? {}),
      ...(nodeDef.input.required ?? {}),
    };

    const specs: Record<string, ComfyNodeInputFieldSpec> = {};

    for (const [fieldName, rawSpec] of Object.entries(mergedInputs)) {
      if (!Array.isArray(rawSpec) || rawSpec.length === 0) continue;
      const first = rawSpec[0];
      const meta =
        rawSpec.length > 1 && rawSpec[1] && typeof rawSpec[1] === 'object'
          ? (rawSpec[1] as Record<string, unknown>)
          : {};

      // Case 1: Enum array of strings, e.g. [["lora1.safetensors", "lora2.safetensors"], {}]
      if (Array.isArray(first)) {
        const options = first
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 600);
        specs[fieldName] = {
          name: fieldName,
          kind: 'enum',
          options,
        };
        continue;
      }

      // Case 2: COMBO type in newer ComfyUI schemas
      if (first === 'COMBO' && Array.isArray(meta.options)) {
        const options = meta.options
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 600);
        specs[fieldName] = {
          name: fieldName,
          kind: 'enum',
          options,
        };
        continue;
      }

      if (first === 'FLOAT') {
        specs[fieldName] = {
          name: fieldName,
          kind: 'float',
          min: typeof meta.min === 'number' ? meta.min : undefined,
          max: typeof meta.max === 'number' ? meta.max : undefined,
          step: typeof meta.step === 'number' ? meta.step : 0.05,
        };
      } else if (first === 'INT') {
        specs[fieldName] = {
          name: fieldName,
          kind: 'int',
          min: typeof meta.min === 'number' ? meta.min : undefined,
          max: typeof meta.max === 'number' ? meta.max : undefined,
          step: typeof meta.step === 'number' ? meta.step : 1,
        };
      } else if (first === 'BOOLEAN') {
        specs[fieldName] = {
          name: fieldName,
          kind: 'boolean',
        };
      } else if (first === 'STRING') {
        specs[fieldName] = {
          name: fieldName,
          kind: 'string',
          multiline: Boolean(meta.multiline),
        };
      }
    }

    objectInfoCache.set(cacheKey, specs);
    return specs;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function generateRandom15DigitSeed(): number {
  return Math.floor(100000000000000 + Math.random() * 899999999999999);
}

/**
 * Checks if a node input value is a connection link `[sourceNodeId, outputSlotIndex]`.
 */
export function isComfyConnectionInput(val: unknown): val is [string, number] {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    (typeof val[0] === 'string' || typeof val[0] === 'number') &&
    typeof val[1] === 'number'
  );
}

export interface ComfyImg2ImgOption {
  imageFilename: string;
  denoise: number;
}

function isEmptyLatentClassType(classType: string): boolean {
  return (
    classType === 'EmptyLatentImage' ||
    classType === 'EmptySD3LatentImage' ||
    classType === 'EmptyFlux2LatentImage' ||
    /^Empty.*LatentImage$/i.test(classType)
  );
}

function isNodeIdReferenced(
  workflow: ComfyApiWorkflow,
  targetNodeId: string,
  ignoreNodeIds: Set<string> = new Set()
): boolean {
  for (const [id, node] of Object.entries(workflow)) {
    if (ignoreNodeIds.has(id)) continue;
    for (const val of Object.values(node.inputs)) {
      if (isComfyConnectionInput(val) && String(val[0]) === targetNodeId) {
        return true;
      }
    }
  }
  return false;
}

function allocateUniqueNodeId(workflow: ComfyApiWorkflow, preferredStart: number): string {
  let candidate = preferredStart;
  while (Object.prototype.hasOwnProperty.call(workflow, String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

/**
 * Uploads a Blob (e.g. 1024x1024 reference portrait PNG) to ComfyUI's /upload/image endpoint
 * and returns the filename reference usable by LoadImage nodes.
 */
export async function uploadImageToComfyUI(
  rawApiUrl: string,
  blob: Blob,
  filename = `avatar_ref_${Date.now()}.png`,
  signal?: AbortSignal
): Promise<string> {
  const apiUrl = normalizeComfyApiUrl(rawApiUrl);
  const formData = new FormData();
  formData.append('image', blob, filename);
  formData.append('overwrite', 'true');
  formData.append('type', 'input');

  try {
    const res = await fetch(`${apiUrl}/upload/image`, {
      method: 'POST',
      body: formData,
      signal,
    });
    if (!res.ok) {
      throw new Error(`上传参考图到 ComfyUI 失败（HTTP ${res.status}）`);
    }
    const payload = (await res.json()) as {
      name?: string;
      subfolder?: string;
      type?: string;
    };
    const name = typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : filename;
    const subfolder =
      typeof payload.subfolder === 'string' && payload.subfolder.trim()
        ? payload.subfolder.trim().replace(/^\/+|\/+$/g, '')
        : '';
    return subfolder ? `${subfolder}/${name}` : name;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error(formatComfyNetworkError(err, apiUrl));
  }
}

/**
 * Injects `%prompt%`, `%negative%`, `%seed%` placeholders safely AND falls back to smart
 * node inspection (`Positive/正面`, `Negative/负面`, `CLIPTextEncode`, and sampler `seed` / `noise_seed`)
 * when placeholders are absent. Always refreshes seed to a new 15-digit integer so ComfyUI never serves stale cache.
 * Also supports automatic Img2Img (`LoadImage` + `VAEEncode` + `Empty*LatentImage` cleanup + 8-step LoRA compensation).
 */
export function prepareWorkflowForExecution(params: {
  workflowJson: string;
  positivePrompt: string;
  negativePrompt: string;
  seed?: number;
  overrideLatentSize?: { width: number; height: number } | null;
  img2img?: ComfyImg2ImgOption | null;
}): ComfyApiWorkflow {
  const {
    workflowJson,
    positivePrompt,
    negativePrompt,
    overrideLatentSize,
    img2img,
  } = params;
  const seed = params.seed ?? generateRandom15DigitSeed();

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(workflowJson);
  } catch (err) {
    throw new Error(
      `工作流 JSON 语法解析失败：${err instanceof Error ? err.message : '请检查括号或引号'}`
    );
  }

  const validation = validateComfyWorkflowFormat(parsedRaw);
  if (!validation.ok || !validation.workflow) {
    throw new Error(validation.error || '工作流格式无效。');
  }

  const workflow = validation.workflow;
  let injectedPositive = false;
  let injectedNegative = false;
  let injectedSeed = false;

  // Step 1: Recursive placeholder substitution on string values inside inputs
  for (const node of Object.values(workflow)) {
    for (const [key, val] of Object.entries(node.inputs)) {
      if (typeof val === 'string') {
        if (val.trim() === '%seed%') {
          node.inputs[key] = seed;
          injectedSeed = true;
          continue;
        }
        let nextStr = val;
        if (nextStr.includes('%prompt%')) {
          nextStr = nextStr.split('%prompt%').join(positivePrompt);
          injectedPositive = true;
        }
        if (nextStr.includes('%negative%')) {
          nextStr = nextStr.split('%negative%').join(negativePrompt);
          injectedNegative = true;
        }
        if (nextStr.includes('%seed%')) {
          nextStr = nextStr.split('%seed%').join(String(seed));
          injectedSeed = true;
        }
        if (img2img && nextStr.includes('%input_image%')) {
          nextStr = nextStr.split('%input_image%').join(img2img.imageFilename);
        }
        node.inputs[key] = nextStr;
      }
    }
  }

  // Step 2: Trace KSampler / SamplerCustom positive & negative links if placeholders weren't used
  const positiveTargetIds = new Set<string>();
  const negativeTargetIds = new Set<string>();

  for (const node of Object.values(workflow)) {
    if (isComfyConnectionInput(node.inputs.positive)) {
      positiveTargetIds.add(String(node.inputs.positive[0]));
    }
    if (isComfyConnectionInput(node.inputs.negative)) {
      negativeTargetIds.add(String(node.inputs.negative[0]));
    }
  }

  if (!injectedPositive || !injectedNegative) {
    const clipTextNodes = Object.entries(workflow).filter(
      ([, node]) =>
        node.class_type.includes('CLIPTextEncode') ||
        node.class_type.includes('TextEncode') ||
        node.class_type.includes('Prompt')
    );

    for (const [nodeId, node] of clipTextNodes) {
      const title = (node._meta?.title || '').toLowerCase();
      const textKey =
        'text' in node.inputs
          ? 'text'
          : 'prompt' in node.inputs
          ? 'prompt'
          : 'string' in node.inputs
          ? 'string'
          : null;
      if (!textKey || isComfyConnectionInput(node.inputs[textKey])) continue;

      const isNegByLink = negativeTargetIds.has(nodeId);
      const isPosByLink = positiveTargetIds.has(nodeId);
      const isNegByTitle =
        title.includes('negative') ||
        title.includes('负面') ||
        title.includes('反向');
      const isPosByTitle =
        title.includes('positive') ||
        title.includes('正面') ||
        title.includes('正向');

      if (!injectedNegative && (isNegByLink || isNegByTitle)) {
        node.inputs[textKey] = negativePrompt;
        injectedNegative = true;
      } else if (!injectedPositive && (isPosByLink || isPosByTitle)) {
        node.inputs[textKey] = positivePrompt;
        injectedPositive = true;
      }
    }

    // Fallback: if still not injected and there is a CLIPTextEncode node not linked to negative
    if (!injectedPositive && clipTextNodes.length > 0) {
      const fallbackPos =
        clipTextNodes.find(([id]) => !negativeTargetIds.has(id)) ??
        clipTextNodes[0];
      if (fallbackPos) {
        const [, node] = fallbackPos;
        if ('text' in node.inputs && !isComfyConnectionInput(node.inputs.text)) {
          node.inputs.text = positivePrompt;
          injectedPositive = true;
        }
      }
    }
  }

  // Step 3: Always refresh numeric seed / noise_seed on sampler or seed nodes to prevent cache hits
  if (!injectedSeed) {
    for (const node of Object.values(workflow)) {
      if (
        typeof node.inputs.seed === 'number' ||
        typeof node.inputs.seed === 'string'
      ) {
        node.inputs.seed = seed;
      }
      if (
        typeof node.inputs.noise_seed === 'number' ||
        typeof node.inputs.noise_seed === 'string'
      ) {
        node.inputs.noise_seed = seed;
      }
    }
  }

  // Step 4: Optionally override Empty*LatentImage width/height in-memory (never mutating saved presets)
  if (
    overrideLatentSize &&
    overrideLatentSize.width > 0 &&
    overrideLatentSize.height > 0
  ) {
    const latentTargetIds = new Set<string>();
    for (const node of Object.values(workflow)) {
      if (isComfyConnectionInput(node.inputs.latent_image)) {
        latentTargetIds.add(String(node.inputs.latent_image[0]));
      }
    }

    for (const [nodeId, node] of Object.entries(workflow)) {
      if (
        (isEmptyLatentClassType(node.class_type) || latentTargetIds.has(nodeId)) &&
        typeof node.inputs.width === 'number' &&
        typeof node.inputs.height === 'number'
      ) {
        node.inputs.width = Math.round(overrideLatentSize.width);
        node.inputs.height = Math.round(overrideLatentSize.height);
      }
    }
  }

  // Step 5: Img2Img Injection (supports existing LoadImage or auto-wiring LoadImage -> VAEEncode -> Sampler)
  if (img2img && img2img.imageFilename.trim()) {
    const clampedDenoise =
      Math.round(Math.max(0.05, Math.min(1.0, img2img.denoise)) * 100) / 100;

    const existingLoadImageNodes = Object.entries(workflow).filter(
      ([, node]) => node.class_type === 'LoadImage'
    );

    const samplerNodes = Object.entries(workflow).filter(
      ([, node]) =>
        node.class_type === 'KSampler' ||
        node.class_type === 'KSamplerAdvanced' ||
        node.class_type === 'SamplerCustomAdvanced' ||
        node.class_type === 'SamplerCustom'
    );

    const schedulerNodes = Object.entries(workflow).filter(
      ([, node]) =>
        node.class_type === 'BasicScheduler' ||
        /Scheduler$/i.test(node.class_type)
    );

    const primaryLatentSamplers = samplerNodes.filter(([, samplerNode]) => {
      if (!isComfyConnectionInput(samplerNode.inputs.latent_image)) {
        return false;
      }
      const prevNode = workflow[String(samplerNode.inputs.latent_image[0])];
      return Boolean(prevNode && isEmptyLatentClassType(prevNode.class_type));
    });
    const targetSamplers =
      primaryLatentSamplers.length > 0 ? primaryLatentSamplers : samplerNodes;

    // Collect schedulers explicitly wired to target samplers when multiple samplers exist
    const linkedSchedulerIds = new Set<string>();
    for (const [, samplerNode] of targetSamplers) {
      for (const inpVal of Object.values(samplerNode.inputs)) {
        if (isComfyConnectionInput(inpVal)) {
          linkedSchedulerIds.add(String(inpVal[0]));
        }
      }
    }
    const targetSchedulers =
      primaryLatentSamplers.length > 0 &&
      samplerNodes.length > primaryLatentSamplers.length
        ? schedulerNodes.filter(([id]) => linkedSchedulerIds.has(id))
        : schedulerNodes;

    if (existingLoadImageNodes.length > 0) {
      for (const [, node] of existingLoadImageNodes) {
        node.inputs.image = img2img.imageFilename;
      }
    } else {
      // Find VAE source link: VAELoader [id, 0] -> VAEDecode.inputs.vae -> CheckpointLoaderSimple [id, 2]
      let vaeConnection: [string, number] | null = null;
      const vaeLoaderEntry = Object.entries(workflow).find(
        ([, node]) => node.class_type === 'VAELoader'
      );
      if (vaeLoaderEntry) {
        vaeConnection = [vaeLoaderEntry[0], 0];
      } else {
        const vaeDecodeNode = Object.values(workflow).find(
          (node) =>
            node.class_type === 'VAEDecode' &&
            isComfyConnectionInput(node.inputs.vae)
        );
        if (vaeDecodeNode && isComfyConnectionInput(vaeDecodeNode.inputs.vae)) {
          const linkedVaeId = String(vaeDecodeNode.inputs.vae[0]);
          const linkedVaeSlot = Number(vaeDecodeNode.inputs.vae[1]) || 0;
          if (workflow[linkedVaeId]) {
            vaeConnection = [linkedVaeId, linkedVaeSlot];
          }
        }
      }
      if (!vaeConnection) {
        const ckptEntry = Object.entries(workflow).find(
          ([, node]) =>
            node.class_type === 'CheckpointLoaderSimple' ||
            node.class_type === 'CheckpointLoader'
        );
        if (ckptEntry) {
          vaeConnection = [ckptEntry[0], 2];
        }
      }

      if (!vaeConnection || targetSamplers.length === 0) {
        throw new Error(
          '当前 ComfyUI 工作流未找到可自动替换的 KSampler / VAELoader（或 CheckpointLoaderSimple）节点，无法执行参考立绘重绘；请改用内置 MOSS 工作流，或在工作流中加入 LoadImage 节点并填入 %input_image% 占位符。'
        );
      }

      const loadImageId = allocateUniqueNodeId(workflow, 9001);
      workflow[loadImageId] = {
        class_type: 'LoadImage',
        inputs: {
          image: img2img.imageFilename,
          upload: 'image',
        },
        _meta: {
          title: '加载参考立绘 (Img2Img)',
        },
      };

      const vaeEncodeId = allocateUniqueNodeId(workflow, 9002);
      workflow[vaeEncodeId] = {
        class_type: 'VAEEncode',
        inputs: {
          pixels: [loadImageId, 0],
          vae: vaeConnection,
        },
        _meta: {
          title: '参考图 VAE 编码 (Img2Img)',
        },
      };

      const replacedEmptyLatentIds = new Set<string>();
      for (const [, samplerNode] of targetSamplers) {
        if (isComfyConnectionInput(samplerNode.inputs.latent_image)) {
          const prevLatentId = String(samplerNode.inputs.latent_image[0]);
          const prevNode = workflow[prevLatentId];
          if (prevNode && isEmptyLatentClassType(prevNode.class_type)) {
            replacedEmptyLatentIds.add(prevLatentId);
          }
        }
        samplerNode.inputs.latent_image = [vaeEncodeId, 0];
      }

      // Clean up orphaned Empty*LatentImage nodes so ComfyUI does not compute unused empty latents
      for (const emptyId of replacedEmptyLatentIds) {
        if (!isNodeIdReferenced(workflow, emptyId)) {
          delete workflow[emptyId];
        }
      }
    }

    // Apply denoise across primary target samplers & their schedulers
    for (const [, samplerNode] of targetSamplers) {
      if (
        samplerNode.class_type === 'KSampler' ||
        samplerNode.class_type === 'KSamplerAdvanced' ||
        'denoise' in samplerNode.inputs
      ) {
        samplerNode.inputs.denoise = clampedDenoise;
      }
    }
    for (const [, schedNode] of targetSchedulers) {
      if ('denoise' in schedNode.inputs || schedNode.class_type === 'BasicScheduler') {
        schedNode.inputs.denoise = clampedDenoise;
      }
    }

    // 8-step accelerated DMD LoRA compensation: keep effective denoising steps >= 5
    if (clampedDenoise < 0.65) {
      const stepTargets = [...targetSamplers, ...targetSchedulers];
      for (const [, node] of stepTargets) {
        if (typeof node.inputs.steps === 'number' && node.inputs.steps <= 10) {
          let adjusted = Math.max(
            node.inputs.steps,
            Math.ceil(5 / clampedDenoise)
          );
          while (
            Math.floor(adjusted * clampedDenoise + 1e-6) < 5 &&
            adjusted < 24
          ) {
            adjusted += 1;
          }
          node.inputs.steps = adjusted;
        }
      }
    }
  }

  return workflow;
}

interface ComfyOutputImageRef {
  filename: string;
  subfolder: string;
  type: string;
}

function extractOutputImageFromHistory(
  historyRecord: Record<string, unknown>
): ComfyOutputImageRef | null {
  const outputs = historyRecord.outputs;
  if (!outputs || typeof outputs !== 'object') return null;

  const candidates: Array<{ ref: ComfyOutputImageRef; isSave: boolean }> = [];

  for (const rawNodeOut of Object.values(outputs as Record<string, unknown>)) {
    if (!rawNodeOut || typeof rawNodeOut !== 'object') continue;
    const images = (rawNodeOut as { images?: unknown }).images;
    if (!Array.isArray(images)) continue;
    for (const img of images) {
      if (img && typeof img === 'object' && typeof (img as { filename?: unknown }).filename === 'string') {
        const typed = img as {
          filename: string;
          subfolder?: string;
          type?: string;
        };
        const imgType = typed.type || 'output';
        candidates.push({
          ref: {
            filename: typed.filename,
            subfolder: typed.subfolder || '',
            type: imgType,
          },
          isSave: imgType === 'output',
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  // Prefer SaveImage ('output') over PreviewImage ('temp') when both exist
  const saved = candidates.find((c) => c.isSave);
  return (saved ?? candidates[candidates.length - 1]).ref;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('已取消生成');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      const abortErr = new Error('已取消生成');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executes a ComfyUI workflow and returns the raw output image Blob before matting.
 * Used by both single/queue state generation, 3x2 Grid Sheet generator, and Img2Img avatar generator.
 */
export async function generateRawComfyImageBlob(params: {
  apiUrl?: string;
  workflowJson: string;
  positivePrompt: string;
  negativePrompt?: string;
  seed?: number;
  overrideLatentSize?: { width: number; height: number } | null;
  img2img?: ComfyImg2ImgOption | null;
  onPhaseChange?: (phase: SpriteGenPhase) => void;
  onProgressNote?: (note: string) => void;
  signal?: AbortSignal;
}): Promise<{
  sourceBlob: Blob;
  promptId: string;
  filename: string;
  usedSeed: number;
}> {
  const {
    workflowJson,
    positivePrompt,
    negativePrompt = DEFAULT_NEGATIVE_PROMPT,
    overrideLatentSize,
    img2img,
    onPhaseChange,
    onProgressNote,
    signal,
  } = params;

  const usedSeed = params.seed ?? generateRandom15DigitSeed();
  const apiUrl = normalizeComfyApiUrl(params.apiUrl || loadComfyApiUrl());
  onPhaseChange?.('generating');
  onProgressNote?.(
    img2img
      ? '正在装配垫图工作流并提交至 ComfyUI 队列…'
      : '正在校验工作流并提交至 ComfyUI 队列…'
  );

  const preparedWorkflow = prepareWorkflowForExecution({
    workflowJson,
    positivePrompt,
    negativePrompt,
    seed: usedSeed,
    overrideLatentSize,
    img2img,
  });

  const clientId = `med_companion_${Date.now().toString(36)}`;
  let promptId = '';

  try {
    const promptRes = await fetch(`${apiUrl}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        prompt: preparedWorkflow,
      }),
      signal,
    });

    let promptPayload: {
      prompt_id?: string;
      error?: { message?: string; type?: string } | string;
      node_errors?: Record<
        string,
        {
          class_type?: string;
          errors?: Array<{ message?: string; details?: string }>;
        }
      >;
    } = {};

    try {
      promptPayload = (await promptRes.json()) as typeof promptPayload;
    } catch {
      // non-json
    }

    if (!promptRes.ok || !promptPayload.prompt_id) {
      let detail = '';
      if (typeof promptPayload.error === 'string') {
        detail = promptPayload.error;
      } else if (promptPayload.error?.message) {
        detail = promptPayload.error.message;
      }
      if (promptPayload.node_errors) {
        const nodeErrList: string[] = [];
        for (const [nId, nErr] of Object.entries(promptPayload.node_errors)) {
          const msg =
            nErr.errors?.[0]?.details ||
            nErr.errors?.[0]?.message ||
            '参数异常';
          nodeErrList.push(`#${nId}(${nErr.class_type || '节点'}): ${msg}`);
        }
        if (nodeErrList.length > 0) {
          detail = `${detail ? `${detail} — ` : ''}${nodeErrList.join('；')}`;
        }
      }
      throw new Error(
        detail
          ? `ComfyUI 拒绝执行工作流：${detail}（可点击「工作流可视化」检查对应节点的模型或 LoRA 文件名是否存在）`
          : `ComfyUI 提交任务失败 (HTTP ${promptRes.status})。`
      );
    }

    promptId = promptPayload.prompt_id;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    onPhaseChange?.('error');
    const msg =
      err instanceof Error && err.message.startsWith('ComfyUI ')
        ? err.message
        : formatComfyNetworkError(err, apiUrl);
    throw new Error(msg);
  }

  // Step 2: Poll GET /history/{prompt_id} every 1200ms up to 300s
  const startTime = Date.now();
  const timeoutMs = 300_000;
  let outputImageRef: ComfyOutputImageRef | null = null;
  let pollCount = 0;

  while (Date.now() - startTime < timeoutMs) {
    await sleepWithAbort(1200, signal);
    pollCount += 1;
    const elapsedSec = Math.round((Date.now() - startTime) / 1000);
    onProgressNote?.(`ComfyUI 采样渲染中… 已耗时 ${elapsedSec}s`);

    let histRes: Response;
    try {
      histRes = await fetch(
        `${apiUrl}/history/${encodeURIComponent(promptId)}`,
        {
          method: 'GET',
          signal,
        }
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      if (pollCount > 4) {
        onPhaseChange?.('error');
        throw new Error(formatComfyNetworkError(err, apiUrl));
      }
      continue;
    }

    if (!histRes.ok) continue;

    let histData: Record<string, unknown> = {};
    try {
      histData = (await histRes.json()) as Record<string, unknown>;
    } catch {
      continue;
    }

    const entry = histData[promptId] as Record<string, unknown> | undefined;
    if (!entry) continue;

    const status = entry.status as
      | {
          status_str?: string;
          messages?: Array<[string, Record<string, unknown>]>;
        }
      | undefined;
    if (status?.status_str === 'error') {
      const errMsgEntry = status.messages?.find(
        (m) => Array.isArray(m) && m[0] === 'execution_error'
      );
      const errDetails = errMsgEntry?.[1];
      const exceptionMsg =
        typeof errDetails?.exception_message === 'string'
          ? errDetails.exception_message
          : '节点运行时异常';
      const nodeType =
        typeof errDetails?.node_type === 'string' ? errDetails.node_type : '';
      onPhaseChange?.('error');
      throw new Error(
        `ComfyUI 渲染出错${nodeType ? ` (${nodeType})` : ''}：${exceptionMsg}`
      );
    }

    const foundImg = extractOutputImageFromHistory(entry);
    if (foundImg) {
      outputImageRef = foundImg;
      break;
    }
  }

  if (!outputImageRef) {
    onPhaseChange?.('error');
    throw new Error(
      'ComfyUI 生成超时（超过 300 秒）或工作流中缺少 SaveImage / PreviewImage 节点。'
    );
  }

  // Step 3: Fetch output image via GET /view
  onProgressNote?.('正在从 ComfyUI 拉取原始立绘图像…');
  let sourceBlob: Blob;
  try {
    const viewParams = new URLSearchParams({
      filename: outputImageRef.filename,
      subfolder: outputImageRef.subfolder,
      type: outputImageRef.type,
    });
    const viewRes = await fetch(`${apiUrl}/view?${viewParams.toString()}`, {
      method: 'GET',
      signal,
    });
    if (!viewRes.ok) {
      throw new Error(`拉取生成图片失败 (HTTP ${viewRes.status})`);
    }
    sourceBlob = await viewRes.blob();
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    onPhaseChange?.('error');
    throw new Error(formatComfyNetworkError(err, apiUrl));
  }

  return {
    sourceBlob,
    promptId,
    filename: outputImageRef.filename,
    usedSeed,
  };
}

/**
 * Full Local ComfyUI Sprite Generation Pipeline:
 * 1. Injects positive/negative prompts & 15-digit seed into the API workflow JSON
 * 2. POST {apiUrl}/prompt -> retrieves prompt_id
 * 3. Polls GET {apiUrl}/history/{prompt_id} every 1.2s (supports cancellation, 300s timeout)
 * 4. Extracts SaveImage / PreviewImage output -> GET {apiUrl}/view -> Blob
 * 5. Runs 4-edge BFS Flood-Fill White Background Removal + 1px Feathering + Auto-Trim
 * 6. Saves transparent PNG into IndexedDB under the target differential state slot
 */
export async function generateAndStoreComfyPaperSprite(
  params: ComfyGenerateSpriteParams
): Promise<ComfyGenerateSpriteResult> {
  const {
    characterId,
    variant,
    state = 'idle',
    seed,
    workflowJson,
    positivePrompt,
    negativePrompt = DEFAULT_NEGATIVE_PROMPT,
    tolerance = DEFAULT_MATTING_TOLERANCE,
    presetName = 'ComfyUI 工作流',
    onPhaseChange,
    onProgressNote,
    signal,
  } = params;

  const { sourceBlob, promptId, filename } = await generateRawComfyImageBlob({
    apiUrl: params.apiUrl,
    workflowJson,
    positivePrompt,
    negativePrompt,
    seed,
    onPhaseChange,
    onProgressNote,
    signal,
  });

  // Step 4: Run 4-edge BFS Flood-Fill White Background Removal + 1px Feathering + Auto-Trim
  onPhaseChange?.('matting');
  onProgressNote?.('正在执行四边连通 BFS 去背、1px 羽化与自动裁切…');
  const processedBlob = await matteAndTrimWhiteBackground(sourceBlob, {
    tolerance,
    maxDimension: 1024,
  });

  // Step 5: Persist in IndexedDB under target state slot
  const record = await savePaperSprite({
    characterId,
    variant,
    state,
    processedBlob,
    sourceBlob,
    tolerance,
    skipMatting: false,
    isAnimated: false,
    sourceType: 'genai',
    modelUsed: `ComfyUI · ${presetName}`,
    fileName: filename,
  });

  onPhaseChange?.('ready');
  onProgressNote?.('');
  return {
    record,
    promptId,
    usedPresetName: presetName,
  };
}
