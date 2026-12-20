export interface SoundSettings {
  enabled: boolean;
  volume: number; // 0 ~ 1
}

export const SOUND_SETTINGS_STORAGE_KEY = 'med_quiz_sound_settings_v1';
export const SOUND_SETTINGS_UPDATED_EVENT = 'med-quiz:sound-settings-updated';

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  enabled: true,
  volume: 0.55,
};

let sharedAudioCtx: AudioContext | null = null;
let unlockListenersInstalled = false;

function clampVolume(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SOUND_SETTINGS.volume;
  return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

export function sanitizeSoundSettings(raw: unknown): SoundSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
  const obj = raw as Partial<SoundSettings>;
  return {
    enabled:
      typeof obj.enabled === 'boolean'
        ? obj.enabled
        : DEFAULT_SOUND_SETTINGS.enabled,
    volume: clampVolume(obj.volume),
  };
}

export function loadSoundSettings(): SoundSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SOUND_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOUND_SETTINGS };
    return sanitizeSoundSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
}

export function saveSoundSettings(next: SoundSettings): SoundSettings {
  const clean = sanitizeSoundSettings(next);
  if (typeof window === 'undefined' || !window.localStorage) {
    return clean;
  }
  try {
    window.localStorage.setItem(
      SOUND_SETTINGS_STORAGE_KEY,
      JSON.stringify(clean)
    );
  } catch {
    // Ignore storage quota / privacy mode failures
  }
  try {
    window.dispatchEvent(
      new CustomEvent(SOUND_SETTINGS_UPDATED_EVENT, { detail: clean })
    );
  } catch {
    // Ignore event errors in restricted environments
  }
  return clean;
}

export function updateSoundSettings(
  patch: Partial<SoundSettings>
): SoundSettings {
  const current = loadSoundSettings();
  return saveSoundSettings({ ...current, ...patch });
}

export function toggleSoundMuted(): SoundSettings {
  const current = loadSoundSettings();
  return saveSoundSettings({ ...current, enabled: !current.enabled });
}

export function subscribeSoundSettings(
  listener: (settings: SoundSettings) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleCustom = (ev: Event) => {
    const ce = ev as CustomEvent<SoundSettings>;
    listener(ce.detail ? sanitizeSoundSettings(ce.detail) : loadSoundSettings());
  };
  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === SOUND_SETTINGS_STORAGE_KEY || ev.key === null) {
      listener(loadSoundSettings());
    }
  };
  window.addEventListener(SOUND_SETTINGS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(SOUND_SETTINGS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

function getAudioContextConstructor():
  | (new () => AudioContext)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  try {
    if (sharedAudioCtx) {
      if (sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = null;
      } else {
        return sharedAudioCtx;
      }
    }
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAudioContext(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    }
  } catch {
    // Silent fallback
  }
}

export function installSoundEngineUnlock(): () => void {
  if (typeof window === 'undefined' || unlockListenersInstalled) {
    return () => {};
  }
  unlockListenersInstalled = true;
  const handler = () => {
    unlockAudioContext();
  };
  window.addEventListener('pointerdown', handler, {
    capture: true,
    passive: true,
  });
  window.addEventListener('touchstart', handler, {
    capture: true,
    passive: true,
  });
  window.addEventListener('keydown', handler, {
    capture: true,
    passive: true,
  });
  return () => {
    unlockListenersInstalled = false;
    window.removeEventListener('pointerdown', handler, { capture: true });
    window.removeEventListener('touchstart', handler, { capture: true });
    window.removeEventListener('keydown', handler, { capture: true });
  };
}

function getEffectivePlaybackContext(
  overrideEnabled = true
): { ctx: AudioContext; gainScale: number } | null {
  if (!overrideEnabled) return null;
  const settings = loadSoundSettings();
  if (!settings.enabled || settings.volume <= 0.001) return null;
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  try {
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    }
  } catch {
    return null;
  }
  // Cap master gain gently so chimes stay warm & never clip
  return { ctx, gainScale: Math.min(1, Math.max(0, settings.volume)) * 0.24 };
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    startOffset: number;
    duration: number;
    gain: number;
    attack?: number;
  }
): void {
  const now = ctx.currentTime + Math.max(0, options.startOffset);
  const attack = Math.max(0.006, Math.min(options.attack ?? 0.012, options.duration * 0.4));
  const peak = Math.max(0.0008, options.gain);
  const end = now + Math.max(0.04, options.duration);

  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  osc.type = options.type;
  osc.frequency.setValueAtTime(Math.max(40, options.freqStart), now);
  if (typeof options.freqEnd === 'number' && options.freqEnd !== options.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.freqEnd),
      end
    );
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.linearRampToValueAtTime(peak, now + attack);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(now);
  osc.stop(end + 0.03);
}

/**
 * Pentatonic wind-chime ascending by combo (C5 -> D5 -> E5 -> G5 -> A5).
 * When combo >= 5 (Fever), plays a bright major triad sparkle arpeggio.
 */
export function playCorrect(combo = 1): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    const c = Math.max(1, Math.floor(combo));

    if (c >= 5) {
      // Fever bright ascending major triad sparkle arpeggio
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        scheduleTone(ctx, {
          type: 'sine',
          freqStart: freq,
          startOffset: idx * 0.055,
          duration: 0.34,
          gain: gainScale * (idx === notes.length - 1 ? 0.92 : 0.72),
          attack: 0.008,
        });
        scheduleTone(ctx, {
          type: 'triangle',
          freqStart: freq * 2,
          startOffset: idx * 0.055 + 0.008,
          duration: 0.16,
          gain: gainScale * 0.14,
          attack: 0.008,
        });
      });
      return;
    }

    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0];
    const baseFreq = pentatonic[Math.min(pentatonic.length - 1, c - 1)];
    const upperFreq = baseFreq * 1.25;

    scheduleTone(ctx, {
      type: 'sine',
      freqStart: baseFreq,
      startOffset: 0,
      duration: 0.24,
      gain: gainScale * 0.85,
      attack: 0.009,
    });
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: upperFreq,
      startOffset: 0.05,
      duration: 0.28,
      gain: gainScale * 0.38,
      attack: 0.01,
    });
  } catch {
    // Never throw from SFX
  }
}

/** Gentle low triangle double-tone — soft and non-harsh. */
export function playWrong(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 311.13,
      freqEnd: 293.66,
      startOffset: 0,
      duration: 0.16,
      gain: gainScale * 0.62,
      attack: 0.01,
    });
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 246.94,
      freqEnd: 220.0,
      startOffset: 0.11,
      duration: 0.22,
      gain: gainScale * 0.56,
      attack: 0.01,
    });
  } catch {
    // Silent fallback
  }
}

/** Soft filtered paper/air brush for flashcard flipping. */
export function playCardFlip(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    const now = ctx.currentTime;
    const duration = 0.068;
    const frameCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + duration);
    filter.Q.setValueAtTime(1.15, now);

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(gainScale * 0.42, now + 0.012);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctx.destination);
    source.start(now);
    source.stop(now + duration + 0.02);
  } catch {
    // Silent fallback
  }
}

/** Playful upward pitch-bend pop/boop for double-clicking head-pat. */
export function playPatHead(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 460,
      freqEnd: 880,
      startOffset: 0,
      duration: 0.115,
      gain: gainScale * 0.72,
      attack: 0.008,
    });
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 690,
      freqEnd: 1040,
      startOffset: 0.075,
      duration: 0.1,
      gain: gainScale * 0.4,
      attack: 0.008,
    });
  } catch {
    // Silent fallback
  }
}

/** Warm 4-note ascending healing arpeggio for intimacy level-up & achievement unlock. */
export function playLevelUp(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const delay = idx * 0.085;
      scheduleTone(ctx, {
        type: 'sine',
        freqStart: freq,
        startOffset: delay,
        duration: 0.46,
        gain: gainScale * (idx === 3 ? 0.95 : 0.72),
        attack: 0.014,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        freqStart: freq * 1.5,
        startOffset: delay + 0.015,
        duration: 0.24,
        gain: gainScale * 0.18,
        attack: 0.012,
      });
    });
  } catch {
    // Silent fallback
  }
}

/** Gentle Pomodoro completion chime respecting both Pomodoro local toggle and global SFX toggle. */
export function playPomodoroChime(
  kind: 'focusDone' | 'breakDone',
  pomodoroSoundEnabled = true
): void {
  try {
    const pb = getEffectivePlaybackContext(pomodoroSoundEnabled);
    if (!pb) return;
    const { ctx, gainScale } = pb;
    const notes =
      kind === 'focusDone' ? [523.25, 659.25, 783.99] : [659.25, 587.33];
    notes.forEach((freq, idx) => {
      scheduleTone(ctx, {
        type: 'sine',
        freqStart: freq,
        startOffset: idx * 0.18,
        duration: 0.56,
        gain: gainScale * 0.75,
        attack: 0.02,
      });
    });
  } catch {
    // Silent fallback
  }
}

/** Crisp dual-harmonic shimmer for Roguelike fate card reveal / draw. */
export function playDrawCard(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 587.33,
      startOffset: 0,
      duration: 0.22,
      gain: gainScale * 0.62,
      attack: 0.01,
    });
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 880.0,
      startOffset: 0.075,
      duration: 0.28,
      gain: gainScale * 0.45,
      attack: 0.01,
    });
  } catch {
    // Silent fallback
  }
}

/** Bright sparkling ping for eliminate / shield / reroll / buff activation. */
export function playSkill(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 739.99,
      freqEnd: 987.77,
      startOffset: 0,
      duration: 0.15,
      gain: gainScale * 0.66,
      attack: 0.008,
    });
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 1108.73,
      startOffset: 0.055,
      duration: 0.22,
      gain: gainScale * 0.32,
      attack: 0.008,
    });
  } catch {
    // Silent fallback
  }
}

/** Soft low muted thud when losing a heart or Reviewer #2 patience. */
export function playHeartDamage(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 165,
      freqEnd: 88,
      startOffset: 0,
      duration: 0.16,
      gain: gainScale * 0.9,
      attack: 0.008,
    });
  } catch {
    // Silent fallback
  }
}

/** Crisp paper stamp impact when ACCEPTED / SCI Q1 / CNS seal slams down. */
export function playStamp(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    // Punchy low-mid body
    scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 155,
      freqEnd: 58,
      startOffset: 0,
      duration: 0.14,
      gain: gainScale * 1.0,
      attack: 0.006,
    });
    // Subtle crisp paper slap
    const now = ctx.currentTime;
    const dur = 0.045;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1900, now);
    hp.Q.setValueAtTime(0.9, now);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, now);
    gn.gain.linearRampToValueAtTime(gainScale * 0.52, now + 0.006);
    gn.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(hp);
    hp.connect(gn);
    gn.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Quick triumphant ping
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 783.99,
      startOffset: 0.06,
      duration: 0.24,
      gain: gainScale * 0.42,
      attack: 0.01,
    });
  } catch {
    // Silent fallback
  }
}

/** Restrained heartbeat lub-dub tick once per second in Heartbeat Ranked final 10s. */
export function playTickUrgent(): void {
  try {
    const pb = getEffectivePlaybackContext();
    if (!pb) return;
    const { ctx, gainScale } = pb;
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 132,
      freqEnd: 78,
      startOffset: 0,
      duration: 0.09,
      gain: gainScale * 0.58,
      attack: 0.008,
    });
    scheduleTone(ctx, {
      type: 'sine',
      freqStart: 102,
      freqEnd: 68,
      startOffset: 0.115,
      duration: 0.08,
      gain: gainScale * 0.36,
      attack: 0.008,
    });
  } catch {
    // Silent fallback
  }
}
