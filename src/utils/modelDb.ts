/**
 * Native IndexedDB storage for user-uploaded .glb / .gltf 3D companion models
 * and offline Live2D .zip model packages.
 * Strictly avoids localStorage quota exhaustion by storing binary Blobs keyed by characterId.
 */

import {
  PAPER_SPRITE_STATE_LIST,
  type PaperSpriteState,
} from '../types/companion';

const DB_NAME = 'medstats_companion_3d_models_v1';
const DB_VERSION = 4;
const GLB_STORE_NAME = 'glb_models';
const LIVE2D_ZIP_STORE_NAME = 'live2d_zips';
const PAPER_SPRITE_STORE_NAME = 'paper_sprites';
const AVATAR_GALLERY_STORE_NAME = 'avatar_gallery';

export const PAPER_SPRITE_UPDATED_EVENT = 'medstats:paper-sprite-updated';

export interface StoredGlbModelRecord {
  characterId: string;
  blob: Blob;
  fileName: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface StoredLive2dZipRecord {
  characterId: string;
  blob: Blob;
  fileName: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface StoredPaperSpriteRecord {
  /** Composite key: `${characterId}_${variant}` for idle (backward compatible) or `${characterId}_${variant}_${state}` */
  spriteKey: string;
  characterId: string;
  variant: 'normal' | 'chibi';
  /** Differential emotion or micro-animation state slot (defaults to 'idle') */
  state?: PaperSpriteState;
  /** Final transparent PNG/GIF/APNG/WebP Blob after 4-edge BFS matting (or raw animated passthrough) */
  processedBlob: Blob;
  /** Original un-matted Blob retained so tolerance slider can re-matte losslessly */
  sourceBlob: Blob;
  tolerance: number;
  skipMatting?: boolean;
  /** True when uploaded image is an animated GIF / APNG / animated WebP that skips Canvas flattening */
  isAnimated?: boolean;
  sourceType: 'genai' | 'upload';
  modelUsed?: string;
  fileName?: string;
  sizeBytes: number;
  updatedAt: number;
}

export function getPaperSpriteKey(
  characterId: string,
  variant: 'normal' | 'chibi',
  state: PaperSpriteState = 'idle'
): string {
  return state === 'idle'
    ? `${characterId}_${variant}`
    : `${characterId}_${variant}_${state}`;
}

export function notifyPaperSpriteUpdated(
  characterId: string,
  variant?: 'normal' | 'chibi',
  state?: PaperSpriteState
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PAPER_SPRITE_UPDATED_EVENT, {
      detail: { characterId, variant, state },
    })
  );
}

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB，无法保存本地模型与立绘。'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(GLB_STORE_NAME)) {
        db.createObjectStore(GLB_STORE_NAME, { keyPath: 'characterId' });
      }
      if (!db.objectStoreNames.contains(LIVE2D_ZIP_STORE_NAME)) {
        db.createObjectStore(LIVE2D_ZIP_STORE_NAME, { keyPath: 'characterId' });
      }
      if (!db.objectStoreNames.contains(PAPER_SPRITE_STORE_NAME)) {
        db.createObjectStore(PAPER_SPRITE_STORE_NAME, { keyPath: 'spriteKey' });
      }
      if (!db.objectStoreNames.contains(AVATAR_GALLERY_STORE_NAME)) {
        db.createObjectStore(AVATAR_GALLERY_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('打开本地模型库失败。'));
  });
}

export async function saveCharacterGlbModel(
  characterId: string,
  file: File
): Promise<StoredGlbModelRecord> {
  const lower = file.name.toLowerCase();
  if (
    !lower.endsWith('.vrm') &&
    !lower.endsWith('.glb') &&
    !lower.endsWith('.gltf')
  ) {
    throw new Error('仅支持上传 .vrm、.glb 或 .gltf 格式的 3D 模型文件。');
  }
  const MAX_BYTES = 60 * 1024 * 1024; // 60 MB safety cap
  if (file.size > MAX_BYTES) {
    throw new Error('模型文件超过 60MB 上限，请压缩后再上传。');
  }

  const db = await openModelDb();
  const record: StoredGlbModelRecord = {
    characterId,
    blob: file.slice(0, file.size, file.type || 'model/gltf-binary'),
    fileName: file.name.slice(0, 80),
    sizeBytes: file.size,
    updatedAt: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(GLB_STORE_NAME, 'readwrite');
    tx.objectStore(GLB_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('写入 IndexedDB 失败，请检查浏览器存储空间。'));
    };
  });
}

export async function loadCharacterGlbModel(
  characterId: string
): Promise<StoredGlbModelRecord | null> {
  try {
    const db = await openModelDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(GLB_STORE_NAME, 'readonly');
      const req = tx.objectStore(GLB_STORE_NAME).get(characterId);
      req.onsuccess = () => {
        db.close();
        const result = req.result as StoredGlbModelRecord | undefined;
        resolve(result && result.blob ? result : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteCharacterGlbModel(
  characterId: string
): Promise<void> {
  try {
    const db = await openModelDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(GLB_STORE_NAME, 'readwrite');
      tx.objectStore(GLB_STORE_NAME).delete(characterId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveCharacterLive2dZip(
  characterId: string,
  file: File
): Promise<StoredLive2dZipRecord> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.zip')) {
    throw new Error('仅支持上传包含 .model.json 或 .model3.json 的 .zip 压缩包。');
  }
  const MAX_BYTES = 60 * 1024 * 1024; // 60 MB safety cap
  if (file.size > MAX_BYTES) {
    throw new Error('Live2D 模型包超过 60MB 上限，请精简贴图后重试。');
  }

  const db = await openModelDb();
  const record: StoredLive2dZipRecord = {
    characterId,
    blob: file.slice(0, file.size, file.type || 'application/zip'),
    fileName: file.name.slice(0, 80),
    sizeBytes: file.size,
    updatedAt: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(LIVE2D_ZIP_STORE_NAME, 'readwrite');
    tx.objectStore(LIVE2D_ZIP_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('写入 IndexedDB 失败，请检查浏览器存储空间。'));
    };
  });
}

export async function loadCharacterLive2dZip(
  characterId: string
): Promise<StoredLive2dZipRecord | null> {
  try {
    const db = await openModelDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(LIVE2D_ZIP_STORE_NAME, 'readonly');
      const req = tx.objectStore(LIVE2D_ZIP_STORE_NAME).get(characterId);
      req.onsuccess = () => {
        db.close();
        const result = req.result as StoredLive2dZipRecord | undefined;
        resolve(result && result.blob ? result : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteCharacterLive2dZip(
  characterId: string
): Promise<void> {
  try {
    const db = await openModelDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(LIVE2D_ZIP_STORE_NAME, 'readwrite');
      tx.objectStore(LIVE2D_ZIP_STORE_NAME).delete(characterId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export function getSlotLive2dZipKey(slotId: string): string {
  return `slot:${slotId}`;
}

export async function saveSlotLive2dZip(
  slotId: string,
  file: File
): Promise<StoredLive2dZipRecord> {
  return saveCharacterLive2dZip(getSlotLive2dZipKey(slotId), file);
}

export async function loadSlotLive2dZip(
  slotId: string
): Promise<StoredLive2dZipRecord | null> {
  return loadCharacterLive2dZip(getSlotLive2dZipKey(slotId));
}

export async function deleteSlotLive2dZip(slotId: string): Promise<void> {
  return deleteCharacterLive2dZip(getSlotLive2dZipKey(slotId));
}

export async function savePaperSprite(input: {
  characterId: string;
  variant: 'normal' | 'chibi';
  state?: PaperSpriteState;
  processedBlob: Blob;
  sourceBlob: Blob;
  tolerance: number;
  skipMatting?: boolean;
  isAnimated?: boolean;
  sourceType: 'genai' | 'upload';
  modelUsed?: string;
  fileName?: string;
}): Promise<StoredPaperSpriteRecord> {
  const state: PaperSpriteState = input.state ?? 'idle';
  const spriteKey = getPaperSpriteKey(input.characterId, input.variant, state);
  const db = await openModelDb();
  const record: StoredPaperSpriteRecord = {
    spriteKey,
    characterId: input.characterId,
    variant: input.variant,
    state,
    processedBlob: input.processedBlob,
    sourceBlob: input.sourceBlob,
    tolerance: input.tolerance,
    skipMatting: Boolean(input.skipMatting),
    isAnimated: Boolean(input.isAnimated),
    sourceType: input.sourceType,
    modelUsed: input.modelUsed,
    fileName: input.fileName?.slice(0, 80),
    sizeBytes: input.processedBlob.size,
    updatedAt: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(PAPER_SPRITE_STORE_NAME, 'readwrite');
    tx.objectStore(PAPER_SPRITE_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      notifyPaperSpriteUpdated(record.characterId, record.variant, state);
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(
        tx.error ?? new Error('立绘写入 IndexedDB 失败，请检查浏览器存储空间。')
      );
    };
  });
}

export async function loadPaperSprite(
  characterId: string,
  variant: 'normal' | 'chibi',
  state: PaperSpriteState = 'idle'
): Promise<StoredPaperSpriteRecord | null> {
  try {
    const spriteKey = getPaperSpriteKey(characterId, variant, state);
    const db = await openModelDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PAPER_SPRITE_STORE_NAME, 'readonly');
      const req = tx.objectStore(PAPER_SPRITE_STORE_NAME).get(spriteKey);
      req.onsuccess = () => {
        db.close();
        const result = req.result as StoredPaperSpriteRecord | undefined;
        if (result && result.processedBlob) {
          resolve({ ...result, state: result.state ?? state });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function loadAllVariantPaperSprites(
  characterId: string,
  variant: 'normal' | 'chibi'
): Promise<Partial<Record<PaperSpriteState, StoredPaperSpriteRecord>>> {
  const entries = await Promise.all(
    PAPER_SPRITE_STATE_LIST.map(async (st) => {
      const rec = await loadPaperSprite(characterId, variant, st);
      return [st, rec] as const;
    })
  );
  const map: Partial<Record<PaperSpriteState, StoredPaperSpriteRecord>> = {};
  for (const [st, rec] of entries) {
    if (rec) {
      map[st] = rec;
    }
  }
  return map;
}

export async function deletePaperSprite(
  characterId: string,
  variant: 'normal' | 'chibi',
  state: PaperSpriteState = 'idle'
): Promise<void> {
  try {
    const spriteKey = getPaperSpriteKey(characterId, variant, state);
    const db = await openModelDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PAPER_SPRITE_STORE_NAME, 'readwrite');
      tx.objectStore(PAPER_SPRITE_STORE_NAME).delete(spriteKey);
      tx.oncomplete = () => {
        db.close();
        notifyPaperSpriteUpdated(characterId, variant, state);
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function deleteAllVariantPaperSprites(
  characterId: string,
  variant: 'normal' | 'chibi'
): Promise<void> {
  await Promise.all(
    PAPER_SPRITE_STATE_LIST.map((st) =>
      deletePaperSprite(characterId, variant, st)
    )
  );
}

export async function deleteAllCharacterPaperSprites(
  characterId: string
): Promise<void> {
  await Promise.all([
    deleteAllVariantPaperSprites(characterId, 'normal'),
    deleteAllVariantPaperSprites(characterId, 'chibi'),
  ]);
}

export interface StoredAvatarGalleryItem {
  id: string;
  category: 'ai_generated' | 'custom_upload' | 'portrait';
  title: string;
  dataUrl: string;
  prompt?: string;
  engine?: 'comfyui' | 'gemini' | 'upload' | 'sprite_crop';
  createdAt: number;
}

export async function listAvatarGalleryItems(): Promise<
  StoredAvatarGalleryItem[]
> {
  try {
    const db = await openModelDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(AVATAR_GALLERY_STORE_NAME, 'readonly');
      const req = tx.objectStore(AVATAR_GALLERY_STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const raw = Array.isArray(req.result)
          ? (req.result as StoredAvatarGalleryItem[])
          : [];
        const valid = raw.filter(
          (it) =>
            it &&
            typeof it.id === 'string' &&
            typeof it.dataUrl === 'string' &&
            it.dataUrl.length > 0
        );
        valid.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(valid);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function saveAvatarGalleryItem(
  item: StoredAvatarGalleryItem
): Promise<StoredAvatarGalleryItem> {
  const db = await openModelDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AVATAR_GALLERY_STORE_NAME, 'readwrite');
    tx.objectStore(AVATAR_GALLERY_STORE_NAME).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve(item);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('保存头像到图库失败，请检查浏览器存储空间。'));
    };
  });
}

export async function deleteAvatarGalleryItem(id: string): Promise<void> {
  try {
    const db = await openModelDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(AVATAR_GALLERY_STORE_NAME, 'readwrite');
      tx.objectStore(AVATAR_GALLERY_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export function formatModelBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface IndexedDbMediaSnapshot {
  glbModels: StoredGlbModelRecord[];
  live2dZips: StoredLive2dZipRecord[];
  paperSprites: StoredPaperSpriteRecord[];
  avatarGallery: StoredAvatarGalleryItem[];
}

function readAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function replaceStoreContents<T>(
  db: IDBDatabase,
  storeName: string,
  records: T[]
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve();
      return;
    }
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error(`写入 IndexedDB 存储 ${storeName} 失败`));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export async function exportAllIndexedDbMedia(): Promise<IndexedDbMediaSnapshot> {
  const empty: IndexedDbMediaSnapshot = {
    glbModels: [],
    live2dZips: [],
    paperSprites: [],
    avatarGallery: [],
  };
  try {
    const db = await openModelDb();
    try {
      const [glbModels, live2dZips, paperSprites, avatarGallery] =
        await Promise.all([
          readAllFromStore<StoredGlbModelRecord>(db, GLB_STORE_NAME),
          readAllFromStore<StoredLive2dZipRecord>(db, LIVE2D_ZIP_STORE_NAME),
          readAllFromStore<StoredPaperSpriteRecord>(db, PAPER_SPRITE_STORE_NAME),
          readAllFromStore<StoredAvatarGalleryItem>(db, AVATAR_GALLERY_STORE_NAME),
        ]);
      return {
        glbModels: glbModels.filter((r) => Boolean(r?.characterId && r?.blob)),
        live2dZips: live2dZips.filter((r) => Boolean(r?.characterId && r?.blob)),
        paperSprites: paperSprites.filter((r) =>
          Boolean(r?.spriteKey && r?.processedBlob)
        ),
        avatarGallery: avatarGallery.filter((r) =>
          Boolean(r?.id && r?.dataUrl)
        ),
      };
    } finally {
      db.close();
    }
  } catch {
    return empty;
  }
}

export async function replaceAllIndexedDbMedia(
  snapshot: IndexedDbMediaSnapshot
): Promise<void> {
  const db = await openModelDb();
  try {
    await replaceStoreContents(db, GLB_STORE_NAME, snapshot.glbModels);
    await replaceStoreContents(db, LIVE2D_ZIP_STORE_NAME, snapshot.live2dZips);
    await replaceStoreContents(db, PAPER_SPRITE_STORE_NAME, snapshot.paperSprites);
    await replaceStoreContents(
      db,
      AVATAR_GALLERY_STORE_NAME,
      snapshot.avatarGallery
    );
  } finally {
    db.close();
  }
  notifyPaperSpriteUpdated('*', undefined, undefined);
}

