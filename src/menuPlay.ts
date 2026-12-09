import './playMenu.css';
import { onLocaleLoaded, t } from './i18n';
import {
  AFFINITY_LEVELS,
  affinityLevel,
  affinityProgress,
  loadPlaySettings,
  loadPlayState,
  normalizePlayState,
  openPlayChannel,
  savePlaySettings,
  type PlayAction,
  type PlayMessage,
  type PlaySettings,
  type PlayState,
} from './playShared';
import { DANCE_STYLE_COUNT } from './danceMoves';
import {
  DANCE_TRACK_MAX_BYTES,
  clearDanceTrack,
  listDanceTrackNames,
  saveDanceTrack,
} from './danceMusicStore';

/**
 * Menu card for the play scenes: starts mini-games, edits the scene settings and shows the affinity
 * and sticker collection. The pet window owns the play state; this window only mirrors it.
 */

type ToggleKey = 'combo' | 'sedentary' | 'slack' | 'night' | 'grass' | 'checkin' | 'water';
type MinuteKey = 'sedentary' | 'water';

const COLLAPSE_KEY = 'nyako-play-card-collapsed-v1';

let settings: PlaySettings = loadPlaySettings();
let state: PlayState = loadPlayState();
let channel: BroadcastChannel | null = null;
let photoDataUrl: string | null = null;

function post(msg: PlayMessage): void {
  try {
    channel?.postMessage(msg);
  } catch {
    // ignore closed channel
  }
}

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function showPhotoStatus(text: string, kind: 'ok' | 'err'): void {
  const el = byId<HTMLDivElement>('play-photo-status');
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind;
  el.classList.remove('hidden');
}

// ---------------------------------------------------------------- dance music (the user's own songs)

let danceTrackNames: (string | null)[] = [];
let dancePickStyle = 0;
let danceMusicNote = '';

function renderDanceMusic(): void {
  const host = byId<HTMLDivElement>('dance-music');
  if (!host) return;
  host.textContent = '';
  for (let i = 0; i < DANCE_STYLE_COUNT; i++) {
    const row = document.createElement('div');
    row.className = 'dance-music-row';
    const label = document.createElement('span');
    label.className = 'dance-music-name';
    label.textContent = t(`play.dance_name_${i}`);
    const file = document.createElement('span');
    file.className = 'dance-music-file';
    const name = danceTrackNames[i] ?? null;
    file.textContent = name ?? t('play.dance_music_builtin');
    file.title = name ?? '';
    if (name) file.dataset.own = '1';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'seg-btn';
    pick.dataset.dancePick = String(i);
    pick.textContent = t('play.dance_music_pick');
    row.append(label, file, pick);
    if (name) {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'seg-btn';
      clear.dataset.danceClear = String(i);
      clear.textContent = t('play.dance_music_clear');
      row.append(clear);
    }
    host.append(row);
  }
  if (danceMusicNote) {
    const note = document.createElement('div');
    note.className = 'dance-music-note';
    note.textContent = danceMusicNote;
    host.append(note);
  }
}

function refreshDanceMusic(): void {
  void listDanceTrackNames().then((names) => {
    danceTrackNames = names;
    renderDanceMusic();
  });
}

function initDanceMusic(): void {
  const host = byId<HTMLDivElement>('dance-music');
  const input = byId<HTMLInputElement>('dance-music-file');
  if (!host || !input) return;
  host.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const pick = target.closest<HTMLButtonElement>('[data-dance-pick]');
    if (pick) {
      dancePickStyle = Number(pick.dataset.dancePick) || 0;
      input.value = '';
      input.click();
      return;
    }
    const clear = target.closest<HTMLButtonElement>('[data-dance-clear]');
    if (clear) {
      danceMusicNote = '';
      void clearDanceTrack(Number(clear.dataset.danceClear) || 0).then(refreshDanceMusic, refreshDanceMusic);
    }
  });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > DANCE_TRACK_MAX_BYTES) {
      danceMusicNote = t('play.dance_music_too_big');
      renderDanceMusic();
      return;
    }
    danceMusicNote = '';
    void saveDanceTrack(dancePickStyle, file).then(refreshDanceMusic, () => {
      danceMusicNote = t('play.dance_music_failed');
      renderDanceMusic();
    });
  });
  renderDanceMusic();
  refreshDanceMusic();
}

function render(): void {
  const level = affinityLevel(state.affinity);
  const levelEl = byId('play-affinity-level');
  if (levelEl) {
    const next = level < AFFINITY_LEVELS.length - 1 ? ` / ${AFFINITY_LEVELS[level + 1]}` : '';
    levelEl.textContent = `Lv.${level} ${t(`play.level_${level}`)} · ${state.affinity}${next}`;
  }
  const fillEl = byId('play-affinity-fill');
  if (fillEl) fillEl.style.width = `${Math.round(affinityProgress(state.affinity) * 100)}%`;
  const pillEl = byId('play-summary-pill');
  if (pillEl) pillEl.textContent = `💛 Lv.${level}`;
  const recordsEl = byId('play-records');
  if (recordsEl) {
    recordsEl.textContent = t('play.menu_records', {
      combo: state.bestCombo,
      teaser: state.teaserBest,
      yarn: state.yarnBest,
      rhythm: state.rhythmBest,
    });
  }

  document.querySelectorAll<HTMLButtonElement>('[data-play-toggle]').forEach((btn) => {
    const key = btn.dataset.playToggle as ToggleKey;
    const on = Boolean(settings[key]);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });

  (['sedentary', 'water'] as MinuteKey[]).forEach((key) => {
    const seg = document.querySelector<HTMLElement>(`[data-play-seg="${key}"]`);
    if (!seg) return;
    seg.classList.toggle('is-disabled', !settings[key]);
    const current = key === 'water' ? settings.waterMin : settings.sedentaryMin;
    seg.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      const minutes = Number(key === 'water' ? btn.dataset.playWater : btn.dataset.playSedentary);
      btn.classList.toggle('active', minutes === current);
      btn.textContent = t('play.menu_minutes', { n: minutes });
    });
  });
  byId('btn-play-water-test')?.classList.toggle('is-disabled', !settings.water);

  const stickersEl = byId('play-stickers');
  if (stickersEl) {
    const empty = state.stickers.length === 0;
    stickersEl.classList.toggle('is-empty', empty);
    stickersEl.textContent = empty ? t('play.menu_stickers_empty') : state.stickers.join(' ');
  }
}

/** Full-body festive outfit currently chosen in the gear card (null = none). */
export function getFestiveOutfitSetting(): string | null {
  return settings.outfit;
}

/** Wear (or, when it is already on, take off) a full-body festive outfit. */
export function toggleFestiveOutfitSetting(id: string): void {
  settings = { ...settings, outfit: settings.outfit === id ? null : id };
  commitSettings();
}

function commitSettings(): void {
  savePlaySettings(settings);
  post({ type: 'settings', settings });
  render();
}

function showPhoto(dataUrl: string | null): void {
  const wrap = byId('play-photo');
  const img = byId<HTMLImageElement>('play-photo-img');
  const save = byId<HTMLAnchorElement>('btn-play-photo-save');
  if (!wrap || !img || !save) return;
  photoDataUrl = dataUrl;
  wrap.classList.remove('hidden');
  byId('play-photo-status')?.classList.add('hidden');
  if (!dataUrl) {
    img.removeAttribute('src');
    showPhotoStatus(t('play.menu_photo_empty'), 'err');
    return;
  }
  img.src = dataUrl;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  save.href = dataUrl;
  save.download = `nyako-${stamp}.png`;
}

async function copyPhoto(): Promise<void> {
  if (!photoDataUrl) return;
  try {
    const blob = await (await fetch(photoDataUrl)).blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showPhotoStatus(t('play.menu_photo_copied'), 'ok');
  } catch {
    showPhotoStatus(t('play.menu_photo_copy_fail'), 'err');
  }
}

export function initPlayMenu(): void {
  const card = byId('play-card');
  if (!card) return;

  channel = openPlayChannel();
  if (channel) {
    channel.onmessage = (ev: MessageEvent<PlayMessage>) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'state') {
        state = normalizePlayState(msg.state);
        render();
      } else if (msg.type === 'photo-result') {
        showPhoto(msg.dataUrl);
      }
    };
  }
  post({ type: 'request-state' });

  const collapseBtn = byId<HTMLButtonElement>('btn-play-collapse');
  const setCollapsed = (collapsed: boolean): void => {
    card.classList.toggle('is-collapsed', collapsed);
    collapseBtn?.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    collapseBtn?.classList.toggle('is-open', !collapsed);
  };
  let collapsed = true;
  try {
    collapsed = window.localStorage.getItem(COLLAPSE_KEY) !== '0';
  } catch {
    // ignore
  }
  setCollapsed(collapsed);
  collapseBtn?.addEventListener('click', () => {
    collapsed = !collapsed;
    setCollapsed(collapsed);
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  });

  card.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;

    const actionBtn = target.closest<HTMLButtonElement>('[data-play-action]');
    if (actionBtn) {
      post({ type: 'cmd', action: actionBtn.dataset.playAction as PlayAction });
      return;
    }

    const toggleBtn = target.closest<HTMLButtonElement>('[data-play-toggle]');
    if (toggleBtn) {
      const key = toggleBtn.dataset.playToggle as ToggleKey;
      settings = { ...settings, [key]: !settings[key] };
      commitSettings();
      return;
    }

    const waterBtn = target.closest<HTMLButtonElement>('[data-play-water]');
    if (waterBtn) {
      settings = { ...settings, waterMin: Number(waterBtn.dataset.playWater) };
      commitSettings();
      return;
    }

    const sedentaryBtn = target.closest<HTMLButtonElement>('[data-play-sedentary]');
    if (sedentaryBtn) {
      settings = { ...settings, sedentaryMin: Number(sedentaryBtn.dataset.playSedentary) };
      commitSettings();
    }
  });

  byId('btn-play-water-test')?.addEventListener('click', (e) => {
    e.stopPropagation();
    post({ type: 'cmd', action: 'water-test' });
  });
  byId('btn-play-photo-copy')?.addEventListener('click', (e) => {
    e.stopPropagation();
    void copyPhoto();
  });

  // The pet window may have changed the state while this window was hidden
  window.addEventListener('focus', () => {
    state = loadPlayState();
    render();
  });
  onLocaleLoaded(() => {
    render();
    renderDanceMusic();
  });
  render();
  initDanceMusic();
}
