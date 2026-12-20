import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUILTIN_WORKFLOW_OBJECT,
  normalizeComfyApiUrl,
  prepareWorkflowForExecution,
  validateComfyWorkflowFormat,
} from './comfyuiImageService';

test('normalizeComfyApiUrl strips trailing slashes and adds http:// if missing', () => {
  assert.equal(normalizeComfyApiUrl('http://127.0.0.1:8188/'), 'http://127.0.0.1:8188');
  assert.equal(normalizeComfyApiUrl('10.174.162.177:8188///'), 'http://10.174.162.177:8188');
  assert.equal(normalizeComfyApiUrl(''), 'http://127.0.0.1:8188');
});

test('validateComfyWorkflowFormat accepts MOSS API format and rejects UI graph format with nodes/links', () => {
  const apiCheck = validateComfyWorkflowFormat(DEFAULT_BUILTIN_WORKFLOW_OBJECT);
  assert.equal(apiCheck.ok, true);
  assert.ok(apiCheck.workflow?.['78']);
  assert.ok(apiCheck.workflow?.['82']);
  assert.ok(apiCheck.workflow?.['83']);
  assert.equal(apiCheck.workflow?.['78'].class_type, 'LoraLoaderModelOnly');

  const uiCheck = validateComfyWorkflowFormat({
    last_node_id: 12,
    nodes: [{ id: 1, type: 'KSampler' }],
    links: [[1, 1, 0, 2, 0, 'MODEL']],
  });
  assert.equal(uiCheck.ok, false);
  assert.equal(uiCheck.isUiFormat, true);
  assert.ok(uiCheck.error?.includes('导出 (API)'));
});

test('prepareWorkflowForExecution auto-detects CLIPTextEncode (nodes 6 & 7) and refreshes numeric seed on MOSS built-in workflow', () => {
  const workflowJson = JSON.stringify(DEFAULT_BUILTIN_WORKFLOW_OBJECT);
  const prepared = prepareWorkflowForExecution({
    workflowJson,
    positivePrompt: 'anime doctor girl, white lab coat, pure white background',
    negativePrompt: 'lowres, bad hands, dark background',
    seed: 123456789012345,
  });

  assert.equal(
    prepared['6'].inputs.text,
    'anime doctor girl, white lab coat, pure white background'
  );
  assert.equal(
    prepared['7'].inputs.text,
    'lowres, bad hands, dark background'
  );
  assert.equal(prepared['2'].inputs.seed, 123456789012345);
});

test('prepareWorkflowForExecution temporarily overrides Empty*LatentImage size without mutating original preset', () => {
  const workflowJson = JSON.stringify(DEFAULT_BUILTIN_WORKFLOW_OBJECT);
  const origW = DEFAULT_BUILTIN_WORKFLOW_OBJECT['9'].inputs.width;
  const origH = DEFAULT_BUILTIN_WORKFLOW_OBJECT['9'].inputs.height;

  const prepared = prepareWorkflowForExecution({
    workflowJson,
    positivePrompt: '3x2 sheet',
    negativePrompt: 'bad',
    seed: 999,
    overrideLatentSize: { width: 1536, height: 1024 },
  });

  assert.equal(prepared['9'].inputs.width, 1536);
  assert.equal(prepared['9'].inputs.height, 1024);
  assert.equal(DEFAULT_BUILTIN_WORKFLOW_OBJECT['9'].inputs.width, origW);
  assert.equal(DEFAULT_BUILTIN_WORKFLOW_OBJECT['9'].inputs.height, origH);
});

test('prepareWorkflowForExecution converts MOSS Flux2 txt2img workflow into Img2Img cleanly without mutating original', () => {
  const workflowJson = JSON.stringify(DEFAULT_BUILTIN_WORKFLOW_OBJECT);
  const prepared = prepareWorkflowForExecution({
    workflowJson,
    positivePrompt: 'avatar portrait',
    negativePrompt: 'bad hands',
    seed: 111222333444555,
    img2img: { imageFilename: 'avatar_ref_test.png', denoise: 0.62 },
  });

  // Node 9001 LoadImage + Node 9002 VAEEncode wired to VAELoader ("3")
  assert.equal(prepared['9001']?.class_type, 'LoadImage');
  assert.equal(prepared['9001']?.inputs.image, 'avatar_ref_test.png');
  assert.equal(prepared['9002']?.class_type, 'VAEEncode');
  assert.deepEqual(prepared['9002']?.inputs.pixels, ['9001', 0]);
  assert.deepEqual(prepared['9002']?.inputs.vae, ['3', 0]);

  // KSampler ("2") rewired to VAEEncode and denoise set to 0.62
  assert.deepEqual(prepared['2'].inputs.latent_image, ['9002', 0]);
  assert.equal(prepared['2'].inputs.denoise, 0.62);
  // 12 steps unchanged when > 10
  assert.equal(prepared['2'].inputs.steps, 12);

  // Orphaned EmptyFlux2LatentImage ("9") removed from prepared execution graph
  assert.equal(prepared['9'], undefined);
  // Built-in default preset remains untouched
  assert.ok(DEFAULT_BUILTIN_WORKFLOW_OBJECT['9']);
  assert.deepEqual(DEFAULT_BUILTIN_WORKFLOW_OBJECT['2'].inputs.latent_image, ['9', 0]);
});

test('prepareWorkflowForExecution supports SamplerCustomAdvanced + BasicScheduler and compensates 8-step accelerated LoRA denoise', () => {
  const fluxCustomWorkflow = {
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 0] } },
    '9': { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '10': { class_type: 'BasicScheduler', inputs: { scheduler: 'simple', steps: 8, denoise: 1.0 } },
    '11': { class_type: 'SamplerCustomAdvanced', inputs: { latent_image: ['9', 0], sigmas: ['10', 0] } },
  };

  const prepared = prepareWorkflowForExecution({
    workflowJson: JSON.stringify(fluxCustomWorkflow),
    positivePrompt: '1:1 portrait',
    negativePrompt: '',
    img2img: { imageFilename: 'ref_1024.png', denoise: 0.5 },
  });

  assert.equal(prepared['9'], undefined);
  assert.deepEqual(prepared['11'].inputs.latent_image, ['9002', 0]);
  assert.equal(prepared['10'].inputs.denoise, 0.5);
  // 8 steps at denoise 0.50 yields 4 effective steps -> compensated to 10 (10 * 0.5 = 5 >= 5)
  assert.equal(prepared['10'].inputs.steps, 10);
});

test('prepareWorkflowForExecution Img2Img falls back to CheckpointLoaderSimple [id, 2] VAE and leaves secondary Hires/Refiner sampler untouched', () => {
  const hiresWorkflow = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'anime.safetensors' } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: 768, height: 768, batch_size: 1 } },
    '6': { class_type: 'KSampler', inputs: { model: ['1', 0], latent_image: ['5', 0], steps: 20, denoise: 1.0 } },
    '7': { class_type: 'LatentUpscale', inputs: { samples: ['6', 0], width: 1536, height: 1536 } },
    '8': { class_type: 'KSampler', inputs: { model: ['1', 0], latent_image: ['7', 0], steps: 12, denoise: 0.45 } },
  };

  const prepared = prepareWorkflowForExecution({
    workflowJson: JSON.stringify(hiresWorkflow),
    positivePrompt: 'avatar closeup',
    negativePrompt: '',
    img2img: { imageFilename: 'ref_ckpt.png', denoise: 0.6 },
  });

  // VAEEncode uses CheckpointLoaderSimple output slot 2
  assert.deepEqual(prepared['9002']?.inputs.vae, ['1', 2]);
  // Primary KSampler ("6") wired to EmptyLatentImage ("5") is rewired & updated
  assert.deepEqual(prepared['6'].inputs.latent_image, ['9002', 0]);
  assert.equal(prepared['6'].inputs.denoise, 0.6);
  // Secondary Hires KSampler ("8") wired to LatentUpscale ("7") keeps its latent & denoise intact
  assert.deepEqual(prepared['8'].inputs.latent_image, ['7', 0]);
  assert.equal(prepared['8'].inputs.denoise, 0.45);
});

