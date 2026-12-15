export type QualityLevel = 'auto' | 'high' | 'low';

export interface QualityState {
  level: QualityLevel;
  effective: 'high' | 'low';
  dprCap: number;
  effects: boolean;
  shadows: boolean;
  boil: boolean;
  reducedMotion: boolean;
}

const KEY = 'bwc_quality_v1';

export function loadQuality(): QualityLevel {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'high' || v === 'low' || v === 'auto') return v;
  } catch {
    /* ignore */
  }
  return 'auto';
}

export function saveQuality(q: QualityLevel): void {
  try {
    localStorage.setItem(KEY, q);
  } catch {
    /* ignore */
  }
}

export function createQuality(): QualityState {
  const reduced =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const level = loadQuality();
  const state: QualityState = {
    level,
    effective: level === 'low' ? 'low' : 'high',
    dprCap: 2,
    effects: true,
    shadows: true,
    boil: !reduced,
    reducedMotion: reduced,
  };
  applyQuality(state);
  return state;
}

export function setQualityLevel(state: QualityState, level: QualityLevel): void {
  state.level = level;
  saveQuality(level);
  if (level === 'high') state.effective = 'high';
  if (level === 'low') state.effective = 'low';
  applyQuality(state);
}

function applyQuality(state: QualityState): void {
  const low = state.effective === 'low' || state.reducedMotion;
  // Cap DPR at 1.5 on high — full 2x retina fill is a heavy canvas tax for little gain.
  state.dprCap = low ? 1.25 : 1.5;
  state.effects = !low;
  state.shadows = !low;
  state.boil = !low && !state.reducedMotion;
}

/** Call each second with rolling FPS to auto-adjust. */
export function noteFps(state: QualityState, fps: number): void {
  if (state.level !== 'auto') return;
  if (fps < 45 && state.effective === 'high') {
    state.effective = 'low';
    applyQuality(state);
  } else if (fps > 55 && state.effective === 'low') {
    state.effective = 'high';
    applyQuality(state);
  }
}
