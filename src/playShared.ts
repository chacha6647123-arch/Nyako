/**
 * Shared types and storage for the "play scenes" (fun interactions) feature.
 *
 * The pet window owns the play state (affinity, cat grass, check-in...) and the menu window owns the
 * settings. Both live in localStorage, and a BroadcastChannel carries live updates and commands
 * between the two windows, the same way the knitting state is shared.
 */
import { getFestiveOutfit } from './festiveOutfits';

export const PLAY_CHANNEL = 'nyako-play-v1';
export const PLAY_SETTINGS_KEY = 'nyako-play-settings-v1';
export const PLAY_STATE_KEY = 'nyako-play-state-v1';

export interface PlaySettings {
  combo: boolean;
  sedentary: boolean;
  sedentaryMin: number;
  slack: boolean;
  night: boolean;
  grass: boolean;
  /** Wander around the screen on all fours when nothing is going on. */
  stroll: boolean;
  checkin: boolean;
  water: boolean;
  waterMin: number;
  /** Full-body festive outfit id (see festiveOutfits.ts), or null for none. */
  outfit: string | null;
}

export const DEFAULT_PLAY_SETTINGS: PlaySettings = {
  combo: true,
  sedentary: true,
  sedentaryMin: 60,
  slack: true,
  night: true,
  grass: true,
  stroll: true,
  checkin: true,
  water: true,
  waterMin: 45,
  outfit: null,
};

export const SEDENTARY_CHOICES = [30, 45, 60, 90] as const;
export const WATER_CHOICES = [30, 45, 60, 90] as const;

export interface PlayState {
  affinity: number;
  /** Last time the user petted, fed or played with the cat (epoch ms). 0 = never. */
  lastInteractAt: number;
  /** Local day (YYYY-MM-DD) of the last opened daily gift. */
  lastCheckinDay: string;
  checkinStreak: number;
  /** Cat grass growth, 0..100. */
  grass: number;
  grassEaten: number;
  stickers: string[];
  bestCombo: number;
  teaserBest: number;
  yarnBest: number;
  rhythmBest: number;
  rpsWins: number;
  rpsLosses: number;
  /** Local day and points already earned from petting, to cap the daily gain. */
  tapDay: string;
  tapPoints: number;
}

export const DEFAULT_PLAY_STATE: PlayState = {
  affinity: 0,
  lastInteractAt: 0,
  lastCheckinDay: '',
  checkinStreak: 0,
  grass: 0,
  grassEaten: 0,
  stickers: [],
  bestCombo: 0,
  teaserBest: 0,
  yarnBest: 0,
  rhythmBest: 0,
  rpsWins: 0,
  rpsLosses: 0,
  tapDay: '',
  tapPoints: 0,
};

export type PlayAction = 'teaser' | 'yarn' | 'rps' | 'rhythm' | 'watch' | 'dance' | 'photo' | 'stop' | 'water-test' | 'stroll-test';

export type PlayMessage =
  | { type: 'cmd'; action: PlayAction }
  | { type: 'settings'; settings: PlaySettings }
  | { type: 'state'; state: PlayState }
  | { type: 'request-state' }
  | { type: 'photo-result'; dataUrl: string | null };

/** Affinity needed to reach each level (index = level). */
export const AFFINITY_LEVELS = [0, 40, 120, 300, 700] as const;

export const STICKER_POOL = [
  '🐟', '🍣', '🥛', '🧶', '🎀', '🔔', '🌙', '⭐', '🍀', '🌸', '🍙', '🧁',
  '🍓', '🎈', '🪴', '🦋', '🐚', '🍡', '☁️', '🌈', '🫧', '🪶', '🍪', '👑',
] as const;

export function affinityLevel(points: number): number {
  let level = 0;
  for (let i = 0; i < AFFINITY_LEVELS.length; i++) {
    if (points >= AFFINITY_LEVELS[i]) level = i;
  }
  return level;
}

/** Progress within the current level, 0..1 (1 at the top level). */
export function affinityProgress(points: number): number {
  const level = affinityLevel(points);
  if (level >= AFFINITY_LEVELS.length - 1) return 1;
  const lo = AFFINITY_LEVELS[level];
  const hi = AFFINITY_LEVELS[level + 1];
  return Math.max(0, Math.min(1, (points - lo) / (hi - lo)));
}

export function localDayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function readJson(key: string): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function pickChoice(value: unknown, choices: readonly number[], fallback: number): number {
  return typeof value === 'number' && choices.includes(value) ? value : fallback;
}

export function normalizePlaySettings(raw: unknown): PlaySettings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const bool = (k: keyof PlaySettings): boolean =>
    typeof o[k] === 'boolean' ? (o[k] as boolean) : (DEFAULT_PLAY_SETTINGS[k] as boolean);
  return {
    combo: bool('combo'),
    sedentary: bool('sedentary'),
    sedentaryMin: pickChoice(o.sedentaryMin, SEDENTARY_CHOICES, DEFAULT_PLAY_SETTINGS.sedentaryMin),
    slack: bool('slack'),
    night: bool('night'),
    grass: bool('grass'),
    stroll: bool('stroll'),
    checkin: bool('checkin'),
    water: bool('water'),
    waterMin: pickChoice(o.waterMin, WATER_CHOICES, DEFAULT_PLAY_SETTINGS.waterMin),
    outfit: getFestiveOutfit(typeof o.outfit === 'string' ? o.outfit : null)?.id ?? null,
  };
}

export function normalizePlayState(raw: unknown): PlayState {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const num = (k: keyof PlayState, max = Number.MAX_SAFE_INTEGER): number => {
    const v = o[k];
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0;
  };
  const str = (k: keyof PlayState): string => (typeof o[k] === 'string' ? (o[k] as string) : '');
  return {
    affinity: Math.round(num('affinity', 99_999)),
    lastInteractAt: num('lastInteractAt'),
    lastCheckinDay: str('lastCheckinDay'),
    checkinStreak: Math.round(num('checkinStreak', 9999)),
    grass: num('grass', 100),
    grassEaten: Math.round(num('grassEaten')),
    stickers: Array.isArray(o.stickers)
      ? o.stickers.filter((s): s is string => typeof s === 'string').slice(0, 200)
      : [],
    bestCombo: Math.round(num('bestCombo')),
    teaserBest: Math.round(num('teaserBest')),
    yarnBest: Math.round(num('yarnBest')),
    rhythmBest: Math.round(num('rhythmBest')),
    rpsWins: Math.round(num('rpsWins')),
    rpsLosses: Math.round(num('rpsLosses')),
    tapDay: str('tapDay'),
    tapPoints: Math.round(num('tapPoints')),
  };
}

export function loadPlaySettings(): PlaySettings {
  return normalizePlaySettings(readJson(PLAY_SETTINGS_KEY));
}

export function savePlaySettings(settings: PlaySettings): void {
  try {
    window.localStorage.setItem(PLAY_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode / quota); settings then last for this session only
  }
}

export function loadPlayState(): PlayState {
  return normalizePlayState(readJson(PLAY_STATE_KEY));
}

export function savePlayState(state: PlayState): void {
  try {
    window.localStorage.setItem(PLAY_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function openPlayChannel(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(PLAY_CHANNEL) : null;
  } catch {
    return null;
  }
}
