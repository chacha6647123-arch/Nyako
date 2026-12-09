import { CHASE_STYLE, DANCE_STYLE_COUNT, setChaseGait, setChaseHeading } from './danceMoves';
import './play.css';
import { t } from './i18n';
import {
  STICKER_POOL,
  affinityLevel,
  loadPlaySettings,
  loadPlayState,
  localDayKey,
  normalizePlaySettings,
  openPlayChannel,
  savePlayState,
  type PlayAction,
  type PlayMessage,
  type PlaySettings,
  type PlayState,
} from './playShared';

/**
 * Fun interaction scenes layered on top of the desktop pet.
 *
 * Every scene drives the cat only through the engines' existing demo triggers, synthetic key taps
 * and speech bubbles, and draws its props on a DOM overlay inside the pet stage. That keeps the
 * scenes independent of the renderer, so they work for the 2D and 3D engines and every character.
 *
 * The pet window is click-through outside the cat's silhouette, so the mini-games are played with
 * the global cursor / global key stream, and anything that must be clicked sits on the cat's body
 * (tapping the cat itself is always accepted as an alternative).
 */

/** One dance: every routine loops its eight-beat (four-second) moves. */
const DANCE_MS = 24_000;
const CHASE_MS = 20_000;

/** Where the pet window is and how far it may roam, in physical screen pixels. */
export interface WindowRoam {
  x: number;
  y: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Physical pixels per logical pixel. */
  scale: number;
}

export interface PlayTarget {
  triggerCuriousDemo(duration?: number): void;
  triggerCrossDemo(): void;
  triggerSleepDemo(): void;
  triggerHappyDemo?(duration?: number): void;
  triggerTailPatDemo?(): void;
  triggerDozeDemo?(): void;
  triggerYawnDemo?(): void;
  triggerStretchDemo?(): void;
  triggerKneadDemo?(): void;
  triggerBoopDemo?(): void;
  /** Put the desk away and let the cat lift a TV overhead with both paws. */
  setWatchTvActive?(active: boolean): void;
  /** Put the desk away and let the cat stand up and dance. */
  setDanceActive?(active: boolean, style?: number): void;
  setGazeOverride?(x: number | null, y?: number): void;
  /** Skip to the next dance move. */
  nextDanceMove?(): void;
  /** Paint a full-body festive outfit onto the cat (null takes it off). */
  setFestiveOutfit?(id: string | null): void;
  onKeyDown(vk: number, repeat?: boolean, fromDirectClick?: boolean, synthetic?: boolean): void;
  onKeyUp(vk: number): void;
}

export interface PlayHost {
  stageEl: HTMLElement;
  getTarget(): PlayTarget | null;
  is3D(): boolean;
  getCanvas(): HTMLCanvasElement;
  /** Pure hit test of the cat silhouette at a client point. */
  hitZone(clientX: number, clientY: number): string | null;
  say(text: string, ttlMs?: number): void;
  /** True while another mode owns the cat (privacy, fishing, treats, tail picker, games...). */
  isBusy(): boolean;
  /** False only while a health reminder really must wait (a game, treats, fishing, display asleep). */
  canAlert?(): boolean;
  /** Moves the whole pet window around the screen (desktop app only; absent in the browser preview). */
  windowMover?: {
    begin(): Promise<WindowRoam | null>;
    moveTo(x: number, y: number): void;
  };
  meow(kind: 'call' | 'chirp', delaySec?: number): void;
  sfx(kind: 'swat' | 'win' | 'notice' | 'shutter' | 'drops'): void;
  capturePhoto(): string | null;
  /** Attach DOM keyboard / pointer listeners (browser preview, where no global input hook exists). */
  domInputFallback: boolean;
}

type MiniGame = 'teaser' | 'yarn' | 'rps' | 'rhythm';
type RpsPick = 'rock' | 'scissors' | 'paper';

interface Anchors {
  /** Stage-local pixels. */
  headCx: number;
  headTop: number;
  headBottom: number;
  headW: number;
  bodyCx: number;
  bodyCy: number;
  found: boolean;
}

interface RhythmNote {
  vk: number;
  el: HTMLElement;
  lane: number;
  hitAt: number;
  done: boolean;
}

const VK_LEFT_PAW = 0x46; // F
const VK_RIGHT_PAW = 0x4a; // J
const COMBO_GAP_MS = 1400;
const COMBO_SHOW_FROM = 10;
const IDLE_ACTIVE_WINDOW_MS = 60_000;
const SEDENTARY_BREAK_MS = 5 * 60_000;
const SLACK_AFTER_MS = 150_000;
const SLACK_COOLDOWN_MS = 10 * 60_000;
const WATER_IDLE_DEFER_MS = 10 * 60_000;
/** Reminder timers survive restarts (wall-clock), so relaunching the app does not start them over. */
const TIMERS_KEY = 'nyako-play-timers-v1';
const WATER_NAG_EVERY_MS = 60_000;
const TEASER_SECONDS = 40;
const YARN_SECONDS = 45;
const RHYTHM_SECONDS = 30;
const RPS_ROUNDS = 5;
const TAP_POINTS_PER_DAY = 15;
const RPS_EMOJI: Record<RpsPick, string> = { rock: '✊', scissors: '✌️', paper: '✋' };
const RPS_PICKS: RpsPick[] = ['rock', 'scissors', 'paper'];

function isModifierVk(vk: number): boolean {
  return vk === 0x10 || vk === 0x11 || vk === 0x12 || vk === 0x14 || vk === 0x5b || vk === 0x5c || (vk >= 0xa0 && vk <= 0xa5);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class PlayScenesController {
  private readonly host: PlayHost;
  private readonly layer: HTMLElement;
  private readonly channel: BroadcastChannel | null;
  private settings: PlaySettings = loadPlaySettings();
  private state: PlayState = loadPlayState();

  private lastInputAt = performance.now();
  private lastKeyAt = 0;
  private lastSayAt = 0;
  private activeStreakSec = 0;
  private lastTickAt = performance.now();
  private timerSaveIn = 0;
  private companionSec = 0;
  private rafId: number | null = null;
  private lastFrameAt = 0;
  private anchors: Anchors | null = null;
  private anchorsAt = 0;

  // Cursor in stage-local pixels, with a smoothed speed in px/s
  private cursorX = -1;
  private cursorY = -1;
  private cursorSpeed = 0;
  private cursorVX = 0;
  private cursorVY = 0;
  private cursorAt = 0;

  // Combo
  private combo = 0;
  private comboEl: HTMLElement | null = null;

  // Sedentary / water alerts
  private alertKind: 'sedentary' | 'water' | null = null;
  private alertEl: HTMLElement | null = null;
  private alertUntil = 0;
  private nextWaterAt = 0;
  private waterPending = false;
  private nextWaterNagAt = 0;

  // Slacking snack
  private snackEl: HTMLElement | null = null;
  private snackUntil = 0;
  private slackArmed = true;
  private lastSlackAt = -SLACK_COOLDOWN_MS;

  // Late night
  private nightEl: HTMLElement | null = null;
  private nextNightActAt = 0;
  private dozedAt = 0;
  private lastGlareAt = 0;

  // Cat grass
  private grassEl: HTMLElement | null = null;
  private grassBusy = false;

  // Daily gift
  private giftEl: HTMLElement | null = null;

  // Affinity
  private nextAffectionAt = 0;

  // Watching videos together
  private watching = false;
  private nextWatchReactAt = 0;
  // Dancing
  private dancing = false;
  // Fish chase: the pet window itself runs around the screen after a fish
  private chasing = false;
  private chasePhase: 'run' | 'caught' | 'home' = 'run';
  private chaseRaf = 0;
  private chaseRoam: WindowRoam = { x: 0, y: 0, minX: 0, minY: 0, maxX: 0, maxY: 0, scale: 1 };
  private chaseMoves = false;
  private chaseX = 0;
  private chaseY = 0;
  private chaseVX = 0;
  private chaseVY = 0;
  private chaseWayX = 0;
  private chaseWayY = 0;
  private chaseEndAt = 0;
  private chasePhaseAt = 0;
  private chaseLastAt = 0;
  private chaseFishEl: HTMLElement | null = null;
  /** Which side of the cat the fish is flopping on (-1 left, 1 right). */
  private chaseSide = 1;
  /** Where the fish really is, -1 left of the cat .. 1 right; it swings over the top when it doubles back. */
  private chaseFishU = 1;
  private danceEndAt = 0;
  private nextDanceNoteAt = 0;
  /** Which routine is playing; every new dance moves on to the next one. */
  private danceStyle = -1;

  // Mini-games
  private game: MiniGame | null = null;
  private gameEndsAt = 0;
  private gameScore = 0;
  private hudEl: HTMLElement | null = null;
  private wandEl: HTMLElement | null = null;
  private lastPounceAt = 0;
  private yarnEl: HTMLElement | null = null;
  private yarn = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, r: 12 };
  private lastBatAt = 0;
  private rpsEl: HTMLElement | null = null;
  private rpsRound = 0;
  private rpsWins = 0;
  private rpsLosses = 0;
  private rpsLocked = false;
  private notes: RhythmNote[] = [];
  private nextNoteAt = 0;
  private rhythmStreak = 0;
  private timers = new Set<number>();

  constructor(host: PlayHost) {
    this.host = host;
    this.layer = el('div', 'play-layer');
    this.layer.setAttribute('aria-hidden', 'true');
    host.stageEl.appendChild(this.layer);

    this.channel = openPlayChannel();
    if (this.channel) {
      this.channel.onmessage = (ev: MessageEvent<PlayMessage>) => this.onMessage(ev.data);
    }

    this.scheduleWater();
    this.restoreTimers();
    this.nextAffectionAt = performance.now() + (20 + Math.random() * 12) * 60_000;
    window.setInterval(() => this.tickSecond(), 1000);
    this.later(3500, () => this.onStartup());

    if (host.domInputFallback) {
      window.addEventListener('keydown', (e) => {
        const ch = e.key.length === 1 ? e.key.toUpperCase() : '';
        const vk = ch >= 'A' && ch <= 'Z' ? ch.charCodeAt(0) : ch >= '0' && ch <= '9' ? ch.charCodeAt(0) : e.keyCode;
        if (vk) this.onKeyDown(vk, e.repeat);
      });
      window.addEventListener('pointermove', (e) => {
        this.onCursor(e.clientX, e.clientY);
        this.onUserActivity();
      });
      window.addEventListener('pointerdown', () => this.onUserActivity());
    }
  }

  // ---------------------------------------------------------------- input from the pet window

  /** A real (non-synthetic) key press from the global input stream. */
  public onKeyDown(vk: number, repeat: boolean): void {
    if (repeat) return;
    this.onUserActivity();
    if (vk === 0x1b && this.game) {
      this.stopGame(true);
      return;
    }
    if (this.game === 'rhythm') {
      this.rhythmKey(vk);
      return;
    }
    if (this.game === 'rps' && vk >= 0x31 && vk <= 0x33) {
      this.rpsPick(RPS_PICKS[vk - 0x31]);
      return;
    }
    if (isModifierVk(vk)) return;
    if (this.settings.combo && !this.watching && !this.dancing && !this.host.isBusy()) this.comboKey();
    if (this.settings.grass && !this.host.isBusy()) this.grassKey();
    this.nightKey();
  }

  /** Cursor position in client pixels; may lie outside the window. */
  public onCursor(clientX: number, clientY: number): void {
    const rect = this.host.stageEl.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const now = performance.now();
    const dt = (now - this.cursorAt) / 1000;
    if (this.cursorAt > 0 && dt > 0.001 && dt < 0.25) {
      const vx = (x - this.cursorX) / dt;
      const vy = (y - this.cursorY) / dt;
      this.cursorVX += (vx - this.cursorVX) * 0.5;
      this.cursorVY += (vy - this.cursorVY) * 0.5;
      this.cursorSpeed = Math.hypot(this.cursorVX, this.cursorVY);
    } else {
      this.cursorVX = 0;
      this.cursorVY = 0;
      this.cursorSpeed = 0;
    }
    this.cursorX = x;
    this.cursorY = y;
    this.cursorAt = now;
  }

  /** Any real mouse movement or click anywhere on screen. */
  public onUserActivity(): void {
    const now = performance.now();
    const wasIdleMs = now - this.lastInputAt;
    this.lastInputAt = now;
    if (this.snackEl) this.caughtSnacking();
    if (wasIdleMs > SLACK_AFTER_MS) this.slackArmed = true;
    if (this.waterPending && wasIdleMs > WATER_IDLE_DEFER_MS) {
      this.nextWaterAt = now + 5000;
    }
    // Back at the desk with an unanswered water reminder: say it again right away
    if (this.alertKind === 'water' && wasIdleMs > WATER_IDLE_DEFER_MS) {
      this.nextWaterNagAt = now + 3000;
    }
  }

  /**
   * The user tapped the cat. Returns true when a scene consumed the tap, in which case the normal
   * petting reaction should be skipped.
   */
  public onCatTap(): boolean {
    this.onUserActivity();
    if (this.giftEl) {
      this.openGift();
      return true;
    }
    if (this.alertKind) {
      this.dismissAlert(true);
      return true;
    }
    if (this.game === 'rps') return true;
    if (this.chasing) {
      // A tap calls the cat back home
      this.endChase(false);
      return true;
    }
    if (this.dancing) {
      // A tap mid-dance switches to the next routine
      this.danceStyle = (this.danceStyle + 1) % DANCE_STYLE_COUNT;
      this.host.meow('chirp');
      this.danceEndAt = performance.now() + DANCE_MS;
      this.burstDanceNotes(4);
      this.say(t(`play.dance_start_${this.danceStyle}`), 4000, true);
      this.syncPassiveProps();
      return true;
    }
    this.state.lastInteractAt = Date.now();
    const today = localDayKey();
    if (this.state.tapDay !== today) {
      this.state.tapDay = today;
      this.state.tapPoints = 0;
    }
    if (this.state.tapPoints < TAP_POINTS_PER_DAY) {
      this.state.tapPoints += 1;
      this.addAffinity(1);
    } else {
      this.persist();
    }
    return false;
  }

  /** Feeding a treat or landing a fish also counts as quality time. */
  public onCareEvent(points: number): void {
    this.state.lastInteractAt = Date.now();
    this.addAffinity(points);
  }

  public isGameActive(): boolean {
    return this.game !== null;
  }

  // ---------------------------------------------------------------- plumbing

  private onMessage(msg: PlayMessage | null | undefined): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'settings') {
      const prevWater = this.settings.waterMin;
      const prevWaterOn = this.settings.water;
      this.settings = normalizePlaySettings(msg.settings);
      if (prevWater !== this.settings.waterMin || prevWaterOn !== this.settings.water) this.scheduleWater();
      this.syncPassiveProps();
    } else if (msg.type === 'request-state') {
      this.broadcastState();
    } else if (msg.type === 'cmd') {
      this.runCommand(msg.action);
    }
  }

  private runCommand(action: PlayAction): void {
    if (action === 'stop') {
      this.stopGame(true);
      if (this.watching) this.toggleWatch();
      if (this.dancing) this.stopDance(false);
      if (this.chasing) this.endChase(false);
      return;
    }
    if (action === 'chase') {
      if (this.chasing) {
        this.endChase(false);
        return;
      }
      if (this.host.isBusy()) {
        this.say(t('play.busy'), 4000, true);
        return;
      }
      this.startChase();
      return;
    }
    if (this.chasing) this.endChase(false);
    if (action === 'watch') {
      if (!this.watching && this.host.isBusy()) {
        this.say(t('play.busy'), 4000, true);
        return;
      }
      if (this.dancing) this.stopDance(false);
      this.toggleWatch();
      return;
    }
    if (action === 'dance') {
      if (this.dancing) {
        this.stopDance(false);
        return;
      }
      if (this.host.isBusy()) {
        this.say(t('play.busy'), 4000, true);
        return;
      }
      this.startDance();
      return;
    }
    if (action === 'photo') {
      this.takePhoto();
      return;
    }
    if (action === 'water-test') {
      this.fireWater();
      return;
    }
    if (this.host.isBusy()) {
      this.say(t('play.busy'), 4000, true);
      return;
    }
    this.startGame(action);
  }

  private later(ms: number, fn: () => void): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  private say(text: string, ttlMs = 5000, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastSayAt < 8000) return;
    this.lastSayAt = now;
    this.host.say(text, ttlMs);
  }

  /** The engines take seconds in 3D and milliseconds in 2D for demo durations. */
  private dur(seconds: number): number {
    return this.host.is3D() ? seconds : seconds * 1000;
  }

  private happy(seconds = 2.6): void {
    const target = this.host.getTarget();
    if (!target) return;
    if (target.triggerHappyDemo) target.triggerHappyDemo(this.dur(seconds));
    else target.triggerCuriousDemo(this.dur(seconds));
  }

  private pawTap(side: -1 | 1): void {
    const target = this.host.getTarget();
    if (!target) return;
    const vk = side < 0 ? VK_LEFT_PAW : VK_RIGHT_PAW;
    target.onKeyDown(vk, false, false, true);
    this.later(110, () => this.host.getTarget()?.onKeyUp(vk));
  }

  private persist(): void {
    savePlayState(this.state);
    this.broadcastState();
  }

  private broadcastState(): void {
    try {
      this.channel?.postMessage({ type: 'state', state: this.state } satisfies PlayMessage);
    } catch {
      // ignore closed channel
    }
  }

  private stageSize(): { w: number; h: number } {
    const rect = this.host.stageEl.getBoundingClientRect();
    return { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
  }

  /** Locates the cat's head and body by probing the engine's hit test over a coarse grid. */
  private getAnchors(): Anchors {
    const now = performance.now();
    if (this.anchors && now - this.anchorsAt < 900) return this.anchors;
    const stage = this.host.stageEl.getBoundingClientRect();
    const rect = this.host.getCanvas().getBoundingClientRect();
    let hx0 = Infinity, hx1 = -Infinity, hy0 = Infinity, hy1 = -Infinity;
    let bx = 0, by = 0, bn = 0;
    const steps = 13;
    if (rect.width >= 8 && rect.height >= 8) {
      for (let iy = 0; iy < steps; iy++) {
        for (let ix = 0; ix < steps; ix++) {
          const cx = rect.left + ((ix + 0.5) / steps) * rect.width;
          const cy = rect.top + ((iy + 0.5) / steps) * rect.height;
          let zone: string | null = null;
          try {
            zone = this.host.hitZone(cx, cy);
          } catch {
            zone = null;
          }
          if (zone === 'head' || zone === 'nose' || zone === 'chin') {
            hx0 = Math.min(hx0, cx);
            hx1 = Math.max(hx1, cx);
            hy0 = Math.min(hy0, cy);
            hy1 = Math.max(hy1, cy);
          } else if (zone === 'body') {
            bx += cx;
            by += cy;
            bn += 1;
          }
        }
      }
    }
    const cell = rect.width / steps;
    const found = Number.isFinite(hx0);
    const headCx = found ? (hx0 + hx1) / 2 : rect.left + rect.width * 0.5;
    const headTop = found ? hy0 - cell * 0.5 : rect.top + rect.height * 0.14;
    const headBottom = found ? hy1 + cell * 0.5 : rect.top + rect.height * 0.44;
    const headW = found ? hx1 - hx0 + cell : rect.width * 0.3;
    this.anchors = {
      headCx: headCx - stage.left,
      headTop: headTop - stage.top,
      headBottom: headBottom - stage.top,
      headW,
      bodyCx: (bn > 0 ? bx / bn : headCx) - stage.left,
      bodyCy: (bn > 0 ? by / bn : rect.top + rect.height * 0.6) - stage.top,
      found,
    };
    this.anchorsAt = now;
    return this.anchors;
  }

  private ensureFrameLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameAt = performance.now();
    const loop = (): void => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.lastFrameAt) / 1000);
      this.lastFrameAt = now;
      if (this.game === 'teaser') this.teaserFrame(now);
      else if (this.game === 'yarn') this.yarnFrame(now, dt);
      else if (this.game === 'rhythm') this.rhythmFrame(now);
      this.rafId = this.game && this.game !== 'rps' ? requestAnimationFrame(loop) : null;
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private burst(x: number, y: number, emojis: string[], count = 6): void {
    for (let i = 0; i < count; i++) {
      const spark = el('span', 'play-spark', emojis[i % emojis.length]);
      const angle = Math.random() * Math.PI * 2;
      const dist = 18 + Math.random() * 34;
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;
      spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      spark.style.setProperty('--dy', `${Math.sin(angle) * dist - 14}px`);
      this.layer.appendChild(spark);
      this.later(800, () => spark.remove());
    }
  }

  // ---------------------------------------------------------------- once-a-second scheduler

  private tickSecond(): void {
    const now = performance.now();
    const idleMs = now - this.lastInputAt;
    const active = idleMs < IDLE_ACTIVE_WINDOW_MS;
    const busy = this.host.isBusy();
    // Count real elapsed time: a throttled or sleeping webview ticks far less than once a second
    const gapSec = (now - this.lastTickAt) / 1000;
    this.lastTickAt = now;
    if (gapSec * 1000 > SEDENTARY_BREAK_MS) this.activeStreakSec = 0;

    if (active) {
      this.activeStreakSec += Math.min(gapSec, 90);
      this.companionSec += 1;
      if (this.companionSec >= 600) {
        this.companionSec = 0;
        this.addAffinity(1);
      }
    } else if (idleMs > SEDENTARY_BREAK_MS) {
      this.activeStreakSec = 0;
    }

    if (this.combo > 0 && now - this.lastKeyAt > COMBO_GAP_MS) this.finishCombo();

    if (this.alertKind && now > this.alertUntil) this.dismissAlert(false);
    if (this.snackEl && now > this.snackUntil) this.endSnack();
    if (this.game && now > this.gameEndsAt && this.game !== 'rps') this.stopGame(false);
    if (this.game) this.updateHud();

    this.syncPassiveProps();
    if (--this.timerSaveIn <= 0) {
      this.timerSaveIn = 20;
      this.saveTimers();
    }
    // Health reminders are not held back by password privacy mode, only by modes that own the cat
    const alertsOk = !this.game && (this.host.canAlert ? this.host.canAlert() : !busy);
    if (alertsOk) {
      if (this.alertKind === 'water' && now >= this.nextWaterNagAt && idleMs < WATER_IDLE_DEFER_MS) {
        this.ringWater();
      }
      if (
        this.settings.sedentary &&
        !this.alertKind &&
        this.activeStreakSec >= this.settings.sedentaryMin * 60
      ) {
        this.fireSedentary();
        return;
      }
      if (this.settings.water && now >= this.nextWaterAt && !this.alertKind) {
        if (idleMs > WATER_IDLE_DEFER_MS) {
          // Nobody is at the desk: hold the reminder until they come back
          this.waterPending = true;
          this.nextWaterAt = Number.POSITIVE_INFINITY;
        } else {
          this.fireWater();
          return;
        }
      }
    }
    if (busy || this.game) return;
    if (
      this.settings.slack &&
      this.slackArmed &&
      !this.snackEl &&
      !this.alertKind &&
      idleMs > SLACK_AFTER_MS &&
      idleMs < SLACK_AFTER_MS + 30_000 &&
      now - this.lastSlackAt > SLACK_COOLDOWN_MS
    ) {
      this.startSnack();
    }

    this.watchTick(now);
    this.danceTick(now);
    this.nightTick(now, idleMs);
    this.affectionTick(now, active);
    this.checkDailyGift();
  }

  private onStartup(): void {
    this.syncPassiveProps();
    const now = Date.now();
    const sinceMs = this.state.lastInteractAt > 0 ? now - this.state.lastInteractAt : 0;
    if (sinceMs > 48 * 3600_000 && this.state.affinity > 0) {
      const lost = Math.min(10, this.state.affinity);
      this.state.affinity -= lost;
      this.state.lastInteractAt = now;
      this.persist();
      this.host.getTarget()?.triggerCrossDemo();
      this.say(t('play.sulk'), 7000, true);
    } else if (affinityLevel(this.state.affinity) >= 1 && !this.giftPending()) {
      this.say(t(`play.greet_${Math.min(4, affinityLevel(this.state.affinity))}`), 5000, true);
    }
    this.checkDailyGift();
  }

  /** Shows or hides the always-on props (cat grass, nightcap) to match settings and time of day. */
  private syncPassiveProps(): void {
    const busy = this.host.isBusy() || this.game !== null;
    const wantGrass = this.settings.grass && !busy;
    if (wantGrass && !this.grassEl) {
      this.grassEl = el('div', 'play-grass');
      this.grassEl.innerHTML =
        '<svg viewBox="0 0 48 56" aria-hidden="true">' +
        '<g class="play-grass-blades" fill="none" stroke-linecap="round" stroke-width="3.4">' +
        '<path d="M24 36 C24 26 22 16 18 6" stroke="#6fcf5a"/>' +
        '<path d="M24 36 C25 27 28 18 33 9" stroke="#8be36f"/>' +
        '<path d="M22 36 C20 29 15 22 9 18" stroke="#57b947"/>' +
        '<path d="M26 36 C28 30 34 24 40 21" stroke="#6fcf5a"/>' +
        '<path d="M24 36 C24 28 24 20 25 12" stroke="#a5ef8c"/>' +
        '</g>' +
        '<path d="M10 36 H38 L34 53 Q33 55 31 55 H17 Q15 55 14 53 Z" fill="#d98a57"/>' +
        '<rect x="8" y="33" width="32" height="6" rx="3" fill="#eda270"/>' +
        '</svg><span class="play-grass-meter"><span></span></span>';
      this.layer.appendChild(this.grassEl);
      this.renderGrass();
    } else if (!wantGrass && this.grassEl && !this.grassBusy) {
      this.grassEl.remove();
      this.grassEl = null;
    }

    // The engine itself draws the TV, hides the keyboard and raises both paws
    this.host.getTarget()?.setWatchTvActive?.(this.watching && !busy);
    this.host.getTarget()?.setDanceActive?.(
      (this.dancing || this.chasing) && !busy,
      this.chasing ? CHASE_STYLE : Math.max(0, this.danceStyle),
    );
    // Speech bubbles drop to the bottom edge so nothing ever covers the TV
    document.documentElement.classList.toggle('play-watching', this.watching && !busy);
    this.host.getTarget()?.setFestiveOutfit?.(this.settings.outfit);

    const wantNight = this.settings.night && !busy && this.isNight();
    if (wantNight && !this.nightEl) {
      this.nightEl = el('div', 'play-nightcap');
      this.nightEl.innerHTML =
        '<svg viewBox="0 0 64 48" aria-hidden="true">' +
        '<path d="M8 40 C10 18 28 6 44 10 C54 13 58 24 60 34 C52 28 46 30 44 40 Z" fill="#5b6ee1"/>' +
        '<path d="M14 30 C22 24 34 22 44 26" stroke="#8ea0ff" stroke-width="3" fill="none" stroke-linecap="round"/>' +
        '<rect x="4" y="36" width="46" height="10" rx="5" fill="#f4f6ff"/>' +
        '<circle cx="60" cy="36" r="5" fill="#f4f6ff"/>' +
        '</svg><span class="play-nightcap-zz">z</span>';
      this.layer.appendChild(this.nightEl);
    } else if (!wantNight && this.nightEl) {
      this.nightEl.remove();
      this.nightEl = null;
    }
    if (this.nightEl) {
      const a = this.getAnchors();
      const w = clamp(a.headW * 0.62, 26, 120);
      this.nightEl.style.width = `${w}px`;
      this.nightEl.style.left = `${a.headCx - w * 0.5}px`;
      this.nightEl.style.top = `${a.headTop - w * 0.42}px`;
      this.nightEl.classList.toggle('is-floating', !a.found);
    }
  }

  // ---------------------------------------------------------------- 1. typing combo

  private comboKey(): void {
    const now = performance.now();
    if (now - this.lastKeyAt > COMBO_GAP_MS && this.combo > 0) this.finishCombo();
    this.lastKeyAt = now;
    this.combo += 1;
    if (this.combo < COMBO_SHOW_FROM) return;
    if (!this.comboEl) {
      this.comboEl = el('div', 'play-combo');
      this.layer.appendChild(this.comboEl);
    }
    const tier = this.combo >= 100 ? 3 : this.combo >= 60 ? 2 : this.combo >= 30 ? 1 : 0;
    this.comboEl.dataset.tier = String(tier);
    this.comboEl.textContent = t('play.combo', { n: this.combo });
    this.comboEl.classList.remove('is-pop');
    void this.comboEl.offsetWidth;
    this.comboEl.classList.add('is-pop');
    if (this.combo === 30 || this.combo === 60 || this.combo % 100 === 0) {
      const { w, h } = this.stageSize();
      this.burst(w * 0.5, h * 0.7, ['✨', '🔥', '⚡'], 5 + tier * 2);
      if (this.combo >= 60) this.happy(1.6);
    }
  }

  private finishCombo(): void {
    const n = this.combo;
    this.combo = 0;
    if (this.comboEl) {
      const node = this.comboEl;
      this.comboEl = null;
      node.classList.add('is-out');
      this.later(450, () => node.remove());
    }
    if (n > this.state.bestCombo) {
      this.state.bestCombo = n;
      this.persist();
    }
    if (n >= 30 && !this.host.isBusy() && !this.game) {
      const target = this.host.getTarget();
      if (n >= 80) target?.triggerStretchDemo?.();
      else target?.triggerYawnDemo?.();
      this.say(t(n >= 80 ? 'play.combo_end_big' : 'play.combo_end', { n }), 4500);
      this.addAffinity(Math.min(4, Math.floor(n / 40)));
    }
  }

  // ---------------------------------------------------------------- 2 + 13. sedentary & water alerts

  private scheduleWater(): void {
    this.waterPending = false;
    this.nextWaterAt = this.settings.water
      ? performance.now() + this.settings.waterMin * 60_000
      : Number.POSITIVE_INFINITY;
  }

  private saveTimers(): void {
    try {
      const left = this.nextWaterAt - performance.now();
      localStorage.setItem(
        TIMERS_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          waterMin: this.settings.waterMin,
          // A reminder that is showing or waiting for the user counts as already due
          waterDueAt: Number.isFinite(left) ? Date.now() + left : Date.now(),
          streakSec: Math.round(this.activeStreakSec),
        }),
      );
    } catch {
      // storage unavailable: timers simply start over next launch
    }
  }

  private restoreTimers(): void {
    try {
      const o = JSON.parse(localStorage.getItem(TIMERS_KEY) ?? 'null') as {
        savedAt?: number;
        waterMin?: number;
        waterDueAt?: number;
        streakSec?: number;
      } | null;
      if (!o || typeof o.savedAt !== 'number') return;
      const away = Date.now() - o.savedAt;
      if (away < 0) return;
      if (this.settings.water && o.waterMin === this.settings.waterMin && typeof o.waterDueAt === 'number') {
        // Overdue reminders wait half a minute so they do not land on top of the startup greeting
        const left = Math.min(Math.max(o.waterDueAt - Date.now(), 30_000), this.settings.waterMin * 60_000);
        this.nextWaterAt = performance.now() + left;
      }
      if (typeof o.streakSec === 'number' && away < SEDENTARY_BREAK_MS) {
        this.activeStreakSec = Math.max(0, o.streakSec);
      }
    } catch {
      // corrupt entry: ignore
    }
  }

  private showAlert(kind: 'sedentary' | 'water', icon: string, ttlMs: number): void {
    this.dismissAlert(false);
    this.alertKind = kind;
    this.alertUntil = performance.now() + ttlMs;
    this.alertEl = el('button', `play-alert play-alert-${kind}`);
    (this.alertEl as HTMLButtonElement).type = 'button';
    this.alertEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.dismissAlert(true);
    });
    this.alertEl.append(el('span', 'play-alert-icon', icon), el('span', 'play-alert-text', t('play.alert_tap')));
    const a = this.getAnchors();
    this.alertEl.style.left = `${a.bodyCx}px`;
    this.alertEl.style.top = `${a.bodyCy}px`;
    this.layer.appendChild(this.alertEl);
  }

  private dismissAlert(byUser: boolean): void {
    const kind = this.alertKind;
    if (!kind) return;
    this.alertKind = null;
    this.alertEl?.remove();
    this.alertEl = null;
    if (kind === 'sedentary') this.activeStreakSec = 0;
    if (kind === 'water') this.scheduleWater();
    this.saveTimers();
    if (!byUser) return;
    this.happy(2.2);
    this.host.meow('chirp');
    this.say(t(kind === 'water' ? 'play.water_done' : 'play.sedentary_done'), 3500, true);
    this.state.lastInteractAt = Date.now();
    this.addAffinity(kind === 'water' ? 1 : 2);
  }

  private fireSedentary(): void {
    this.host.getTarget()?.triggerStretchDemo?.();
    this.host.meow('call');
    this.say(t('play.sedentary', { n: this.settings.sedentaryMin }), 20_000, true);
    this.showAlert('sedentary', '🧘', 180_000);
  }

  private fireWater(): void {
    this.waterPending = false;
    this.showAlert('water', '💧', Number.POSITIVE_INFINITY);
    this.nextWaterAt = Number.POSITIVE_INFINITY;
    this.ringWater();
  }

  /** One soft mew, two water-drop plinks and the bubble; repeated until the badge is tapped. */
  private ringWater(): void {
    this.nextWaterNagAt = performance.now() + WATER_NAG_EVERY_MS;
    this.host.meow('call');
    this.later(560, () => this.host.sfx('drops'));
    this.host.getTarget()?.triggerCuriousDemo(this.dur(3.2));
    this.say(t('play.water'), 20_000, true);
  }

  // ---------------------------------------------------------------- 3. caught slacking

  private startSnack(): void {
    const target = this.host.getTarget();
    if (!target) return;
    this.slackArmed = false;
    this.lastSlackAt = performance.now();
    target.triggerCuriousDemo(this.dur(2.4));
    this.snackUntil = performance.now() + 40_000;
    this.snackEl = el('div', 'play-snack', '🐟');
    const a = this.getAnchors();
    this.snackEl.style.left = `${a.headCx}px`;
    this.snackEl.style.top = `${a.headBottom}px`;
    this.snackEl.style.visibility = 'hidden';
    this.layer.appendChild(this.snackEl);
    this.later(2600, () => {
      if (!this.snackEl) return;
      this.snackEl.style.visibility = '';
      this.host.getTarget()?.triggerKneadDemo?.();
    });
  }

  private endSnack(): void {
    this.snackEl?.remove();
    this.snackEl = null;
  }

  private caughtSnacking(): void {
    const wasVisible = this.snackEl?.style.visibility !== 'hidden';
    this.endSnack();
    if (!wasVisible) return;
    this.host.getTarget()?.triggerCuriousDemo(this.dur(1.4));
    this.say(t('play.slack_caught'), 4000, true);
    // Frantically pretend to type
    for (let i = 0; i < 8; i++) {
      this.later(350 + i * 120, () => this.pawTap(i % 2 === 0 ? -1 : 1));
    }
  }

  // ---------------------------------------------------------------- 4. late night

  private isNight(): boolean {
    const hour = new Date().getHours();
    return hour >= 23 || hour < 5;
  }

  private nightTick(now: number, idleMs: number): void {
    if (!this.settings.night || !this.isNight() || this.alertKind || this.snackEl) return;
    if (this.nextNightActAt === 0) this.nextNightActAt = now + 60_000;
    if (now < this.nextNightActAt) return;
    const hour = new Date().getHours();
    const deep = hour >= 1 && hour < 5;
    this.nextNightActAt = now + (deep ? 5 + Math.random() * 3 : 8 + Math.random() * 4) * 60_000;
    if (idleMs > IDLE_ACTIVE_WINDOW_MS) return;
    const target = this.host.getTarget();
    if (deep && target?.triggerDozeDemo) {
      target.triggerDozeDemo();
      this.dozedAt = now;
      this.say(t('play.night_doze'), 5000);
    } else {
      target?.triggerYawnDemo?.();
      this.say(t(Math.random() < 0.5 ? 'play.night_yawn_a' : 'play.night_yawn_b'), 5000);
    }
  }

  private nightKey(): void {
    const now = performance.now();
    if (this.dozedAt === 0 || now - this.dozedAt > 45_000 || now - this.dozedAt < 1500) return;
    this.dozedAt = 0;
    if (now - this.lastGlareAt < 10 * 60_000 || this.host.isBusy()) return;
    this.lastGlareAt = now;
    this.host.getTarget()?.triggerCrossDemo();
    this.say(t('play.night_woken'), 3500);
  }

  // ---------------------------------------------------------------- 9. affinity

  private addAffinity(points: number): void {
    if (points <= 0) {
      this.persist();
      return;
    }
    const before = affinityLevel(this.state.affinity);
    this.state.affinity = Math.min(99_999, this.state.affinity + points);
    const after = affinityLevel(this.state.affinity);
    this.persist();
    if (after > before) {
      this.later(900, () => {
        this.happy(3);
        this.host.meow('chirp');
        const a = this.getAnchors();
        this.burst(a.headCx, a.headTop, ['💛', '💕', '✨'], 8);
        this.say(t('play.level_up', { name: t(`play.level_${after}`) }), 6000, true);
      });
    }
  }

  private affectionTick(now: number, active: boolean): void {
    if (now < this.nextAffectionAt) return;
    const level = affinityLevel(this.state.affinity);
    this.nextAffectionAt = now + (level >= 3 ? 14 + Math.random() * 10 : 24 + Math.random() * 14) * 60_000;
    if (!active || level < 2 || this.alertKind || this.snackEl) return;
    const target = this.host.getTarget();
    if (level >= 3 && Math.random() < 0.5 && target?.triggerKneadDemo) target.triggerKneadDemo();
    else this.happy(2.4);
    const line = 1 + Math.floor(Math.random() * 3);
    this.say(t(`play.affection_${line}`), 4500);
  }

  // ---------------------------------------------------------------- 10. cat grass

  private renderGrass(): void {
    if (!this.grassEl) return;
    const g = clamp(this.state.grass, 0, 100) / 100;
    this.grassEl.style.setProperty('--grow', String(0.12 + g * 0.88));
    this.grassEl.style.setProperty('--fill', `${Math.round(g * 100)}%`);
    this.grassEl.classList.toggle('is-ready', g >= 1);
  }

  private grassKey(): void {
    if (this.grassBusy || this.state.grass >= 100) return;
    this.state.grass = Math.min(100, this.state.grass + 0.3);
    this.renderGrass();
    if (this.state.grass >= 100) {
      this.persist();
      this.grassBusy = true;
      this.later(1600, () => this.eatGrass());
    } else if (Math.floor(this.state.grass) % 10 === 0 && Math.floor(this.state.grass - 0.3) % 10 !== 0) {
      savePlayState(this.state);
    }
  }

  private eatGrass(): void {
    if (this.host.isBusy() || this.game || !this.grassEl) {
      // Try again once the cat is free; the grass stays fully grown meanwhile
      this.later(8000, () => this.eatGrass());
      return;
    }
    this.say(t('play.grass_eat'), 4000, true);
    this.host.getTarget()?.triggerKneadDemo?.();
    this.grassEl.classList.add('is-eaten');
    this.later(1800, () => {
      this.state.grass = 0;
      this.state.grassEaten += 1;
      this.grassEl?.classList.remove('is-eaten');
      this.renderGrass();
      this.addAffinity(3);
      // Catnip zoomies: a short burst of frantic paw drumming
      this.happy(3.2);
      this.host.meow('chirp');
      const { w, h } = this.stageSize();
      for (let i = 0; i < 18; i++) {
        this.later(i * 140, () => {
          this.pawTap(i % 2 === 0 ? -1 : 1);
          if (i % 4 === 0) this.burst(w * (0.3 + Math.random() * 0.4), h * 0.68, ['🌿', '✨', '💫'], 3);
        });
      }
      this.later(18 * 140 + 400, () => {
        this.grassBusy = false;
        this.say(t('play.grass_after'), 3500, true);
      });
    });
  }

  // ---------------------------------------------------------------- 11. daily gift

  private giftPending(): boolean {
    return this.settings.checkin && this.state.lastCheckinDay !== localDayKey();
  }

  private checkDailyGift(): void {
    if (this.giftEl || !this.giftPending() || this.host.isBusy() || this.game || this.alertKind) return;
    this.giftEl = el('button', 'play-gift', '🎁');
    (this.giftEl as HTMLButtonElement).type = 'button';
    const a = this.getAnchors();
    this.giftEl.style.left = `${a.bodyCx}px`;
    this.giftEl.style.top = `${a.bodyCy}px`;
    this.giftEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.openGift();
    });
    this.layer.appendChild(this.giftEl);
    this.host.meow('chirp');
    this.say(t('play.gift_ready'), 15_000, true);
  }

  private openGift(): void {
    const box = this.giftEl;
    if (!box) return;
    this.giftEl = null;
    const today = localDayKey();
    const yesterday = localDayKey(new Date(Date.now() - 24 * 3600_000));
    this.state.checkinStreak = this.state.lastCheckinDay === yesterday ? this.state.checkinStreak + 1 : 1;
    this.state.lastCheckinDay = today;
    this.state.lastInteractAt = Date.now();
    const unowned = STICKER_POOL.filter((s) => !this.state.stickers.includes(s));
    const pool = unowned.length > 0 ? unowned : [...STICKER_POOL];
    const sticker = pool[Math.floor(Math.random() * pool.length)];
    const isNew = !this.state.stickers.includes(sticker);
    if (isNew) this.state.stickers.push(sticker);
    const points = 3 + Math.min(7, this.state.checkinStreak);

    box.classList.add('is-open');
    this.host.say('');
    this.host.sfx('win');
    const x = parseFloat(box.style.left) || 0;
    const y = parseFloat(box.style.top) || 0;
    this.burst(x, y, ['✨', '🎉', sticker], 9);
    this.later(420, () => {
      box.remove();
      const card = el('div', 'play-card');
      card.append(
        el('span', 'play-card-big', sticker),
        el('span', 'play-card-line', t(isNew ? 'play.gift_sticker_new' : 'play.gift_sticker_dup')),
        el('span', 'play-card-line', t('play.gift_points', { n: points, days: this.state.checkinStreak })),
      );
      card.style.left = `${x}px`;
      card.style.top = `${y}px`;
      this.layer.appendChild(card);
      this.later(4200, () => card.remove());
    });
    this.happy(3);
    this.addAffinity(points);
  }

  // ---------------------------------------------------------------- 14. watching videos together

  private toggleWatch(): void {
    this.watching = !this.watching;
    if (this.watching) {
      // Paws are busy holding the TV: no typing combo while watching
      this.combo = 0;
      this.comboEl?.remove();
      this.comboEl = null;
      this.nextWatchReactAt = performance.now() + (20 + Math.random() * 15) * 1000;
      this.state.lastInteractAt = Date.now();
      this.host.meow('chirp');
      this.host.getTarget()?.triggerCuriousDemo(this.dur(2.2));
      this.say(t('play.watch_start'), 4500, true);
    } else {
      this.say(t('play.watch_stop'), 3500, true);
    }
    this.syncPassiveProps();
  }

  // ---------------------------------------------------------------- 15. dancing

  private startDance(): void {
    if (this.watching) this.toggleWatch();
    if (this.game) this.stopGame(true);
    this.dismissAlert(false);
    this.endSnack();
    this.combo = 0;
    this.comboEl?.remove();
    this.comboEl = null;
    this.dancing = true;
    this.danceStyle = (this.danceStyle + 1) % DANCE_STYLE_COUNT;
    const now = performance.now();
    this.danceEndAt = now + DANCE_MS;
    this.nextDanceNoteAt = now + 700;
    this.state.lastInteractAt = Date.now();
    this.host.meow('chirp');
    this.say(t(`play.dance_start_${this.danceStyle}`), 4000, true);
    this.syncPassiveProps();
  }

  private stopDance(finished: boolean): void {
    if (!this.dancing) return;
    this.dancing = false;
    this.syncPassiveProps();
    if (finished) {
      this.host.sfx('win');
      this.happy(2.6);
      this.say(t('play.dance_done'), 4500, true);
      this.addAffinity(2);
    } else {
      this.say(t('play.dance_stop'), 3000, true);
    }
  }

  private danceTick(now: number): void {
    if (!this.dancing) return;
    if (now >= this.danceEndAt) {
      this.stopDance(true);
      return;
    }
    if (this.host.isBusy()) {
      // Another mode took over the cat: the dance is over
      this.stopDance(false);
      return;
    }
    if (now >= this.nextDanceNoteAt) {
      this.nextDanceNoteAt = now + 520;
      this.burstDanceNotes(1);
    }
  }

  // ---------------------------------------------------------------- 16. fish chase

  private startChase(): void {
    if (this.watching) this.toggleWatch();
    if (this.dancing) this.stopDance(false);
    if (this.game) this.stopGame(true);
    this.dismissAlert(false);
    this.endSnack();
    this.combo = 0;
    this.comboEl?.remove();
    this.comboEl = null;
    this.chasing = true;
    this.chasePhase = 'run';
    this.chaseMoves = false;
    const now = performance.now();
    this.chaseEndAt = now + CHASE_MS;
    this.chaseLastAt = now;
    this.chaseVX = 0;
    this.chaseVY = 0;
    // Until the real window answers (or in the browser preview) run on an imaginary screen
    this.chaseRoam = { x: 600, y: 400, minX: 0, minY: 0, maxX: 1400, maxY: 800, scale: 1 };
    this.chaseX = this.chaseRoam.x;
    this.chaseY = this.chaseRoam.y;
    this.pickChaseWaypoint();
    this.state.lastInteractAt = Date.now();
    this.host.meow('chirp');
    this.say(t('play.chase_start'), 3500, true);
    this.chaseFishEl = el('span', 'play-chase-fish', '🐟');
    this.layer.appendChild(this.chaseFishEl);
    this.syncPassiveProps();
    void this.host.windowMover?.begin().then((roam) => {
      if (!roam || !this.chasing || this.chasePhase !== 'run') return;
      this.chaseRoam = roam;
      this.chaseX = roam.x;
      this.chaseY = roam.y;
      this.chaseMoves = true;
      this.pickChaseWaypoint();
    });
    cancelAnimationFrame(this.chaseRaf);
    const loop = (): void => {
      if (!this.chasing) return;
      this.chaseFrame(performance.now());
      if (this.chasing) this.chaseRaf = requestAnimationFrame(loop);
    };
    this.chaseRaf = requestAnimationFrame(loop);
  }

  /** The fish darts somewhere else on the screen, never just next door. */
  private pickChaseWaypoint(): void {
    const r = this.chaseRoam;
    const minHop = Math.max(260 * r.scale, 0.38 * Math.hypot(r.maxX - r.minX, r.maxY - r.minY));
    for (let i = 0; i < 8; i++) {
      // Anywhere on the whole screen, corners and edges included
      this.chaseWayX = r.minX + Math.random() * Math.max(1, r.maxX - r.minX);
      this.chaseWayY = r.minY + Math.random() * Math.max(1, r.maxY - r.minY);
      if (Math.hypot(this.chaseWayX - this.chaseX, this.chaseWayY - this.chaseY) >= minHop) break;
    }
  }

  /** Caught the fish (finished) or called off: either way the cat trots back to where it started. */
  private endChase(finished: boolean): void {
    if (!this.chasing || this.chasePhase === 'home') return;
    const now = performance.now();
    this.chasePhaseAt = now;
    if (finished) {
      this.chasePhase = 'caught';
      this.chaseFishEl?.classList.add('is-caught');
      this.host.getTarget()?.setGazeOverride?.(0, 0.35);
      this.host.sfx('win');
      this.happy(2.6);
      this.say(t('play.chase_done'), 4500, true);
      this.addAffinity(2);
    } else {
      this.chasePhase = 'home';
      this.chaseFishEl?.remove();
      this.chaseFishEl = null;
      this.host.getTarget()?.setGazeOverride?.(null);
      this.say(t('play.chase_stop'), 3000, true);
    }
  }

  private finishChase(): void {
    this.chasing = false;
    cancelAnimationFrame(this.chaseRaf);
    this.chaseFishEl?.remove();
    this.chaseFishEl = null;
    setChaseHeading(0);
    this.host.getTarget()?.setGazeOverride?.(null);
    if (this.chaseMoves) this.host.windowMover?.moveTo(Math.round(this.chaseRoam.x), Math.round(this.chaseRoam.y));
    this.syncPassiveProps();
  }

  private chaseFrame(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - this.chaseLastAt) / 1000));
    this.chaseLastAt = now;
    const r = this.chaseRoam;
    if (this.host.isBusy() && this.chasePhase !== 'home') this.endChase(false);

    if (this.chasePhase === 'run') {
      if (now >= this.chaseEndAt) {
        this.endChase(true);
        return;
      }
      const dx = this.chaseWayX - this.chaseX;
      const dy = this.chaseWayY - this.chaseY;
      const dist = Math.hypot(dx, dy);
      if (dist < 70 * r.scale) this.pickChaseWaypoint();
      // The fish swims in bursts, so the chase speeds up and eases off
      const speed = (560 + 200 * Math.sin(now / 380)) * r.scale;
      const k = 1 - Math.exp(-4 * dt);
      this.chaseVX += ((dx / Math.max(1, dist)) * speed - this.chaseVX) * k;
      this.chaseVY += ((dy / Math.max(1, dist)) * speed - this.chaseVY) * k;
      this.chaseX = Math.max(r.minX, Math.min(r.maxX, this.chaseX + this.chaseVX * dt));
      this.chaseY = Math.max(r.minY, Math.min(r.maxY, this.chaseY + this.chaseVY * dt));
      this.placeChaseFish(now, dt);
      // Gallop on the long dashes, ease down to a trot as the fish slows
      setChaseGait((Math.hypot(this.chaseVX, this.chaseVY) / r.scale - 330) / 260);
      // Always side-on to the fish, even when the dash is mostly up or down the screen
      setChaseHeading(this.chaseFishU * Math.min(1, Math.hypot(this.chaseVX, this.chaseVY) / (220 * r.scale)));
    } else if (this.chasePhase === 'caught') {
      // A proud pause with the fish before heading back
      this.chaseVX *= Math.exp(-8 * dt);
      this.chaseVY *= Math.exp(-8 * dt);
      setChaseHeading(this.chaseFishU * Math.min(1, Math.hypot(this.chaseVX, this.chaseVY) / (220 * r.scale)));
      if (now - this.chasePhaseAt > 1500) {
        this.chasePhase = 'home';
        this.host.getTarget()?.setGazeOverride?.(null);
        this.chaseFishEl?.remove();
        this.chaseFishEl = null;
      }
    } else {
      const dx = r.x - this.chaseX;
      const dy = r.y - this.chaseY;
      const dist = Math.hypot(dx, dy);
      if (dist < 2 * r.scale || !this.chaseMoves) {
        this.finishChase();
        return;
      }
      const step = Math.min(dist, Math.max(520 * r.scale, dist * 3.5) * dt);
      this.chaseX += (dx / dist) * step;
      this.chaseY += (dy / dist) * step;
      setChaseHeading((dx / dist) * Math.min(1, dist / (160 * r.scale)));
    }
    if (this.chaseMoves) this.host.windowMover?.moveTo(Math.round(this.chaseX), Math.round(this.chaseY));
  }

  /** The fish flops along the ground just ahead of the cat's feet. */
  private placeChaseFish(now: number, dt: number): void {
    const fish = this.chaseFishEl;
    if (!fish) return;
    const sp = Math.hypot(this.chaseVX, this.chaseVY);
    const ux = sp > 1 ? this.chaseVX / sp : 1;
    // Hysteresis so the fish does not flicker from side to side while the cat turns round
    if (ux > 0.2) this.chaseSide = 1;
    else if (ux < -0.2) this.chaseSide = -1;
    // When the fish doubles back it leaps right over the cat's head to the other side
    const du = this.chaseSide - this.chaseFishU;
    this.chaseFishU += Math.sign(du) * Math.min(Math.abs(du), 3.4 * dt);
    const u = this.chaseFishU;
    const over = 1 - u * u;
    // Short flops along the floor, tail flipping over each time it lands, and a taunting high jump now and then
    const phase = now / 150;
    const hop = Math.abs(Math.sin(phase));
    const flip = Math.floor(phase / Math.PI) % 2 === 0 ? 1 : -1;
    const tease = Math.max(0, Math.sin(now / 370)) ** 6;
    // It keeps darting ahead and dropping back, just out of reach
    const reach = 37 + 5 * Math.sin(now / 260) + 3 * Math.sin(now / 97);
    const left = 50 + u * reach;
    const top = 80 - 9 * hop - 17 * tease - 60 * over;
    fish.style.left = `${left.toFixed(2)}%`;
    fish.style.top = `${top.toFixed(2)}%`;
    // The emoji faces left; flip it to face away from the cat
    const tilt = flip * (0.18 + 0.5 * hop) + 1.6 * tease * flip;
    fish.style.transform = `translate(-50%, -50%) scaleX(${u < 0 ? 1 : -1}) rotate(${tilt.toFixed(3)}rad)`;
    // Eyes glued to the fish itself: every hop, every dart, and all the way round when it leaps overhead
    this.host.getTarget()?.setGazeOverride?.((left - 50) / 34, (top - 42) / 40);
  }

  /** Little music notes drifting up on either side of the dancing cat. */
  private burstDanceNotes(count: number): void {
    for (let i = 0; i < count; i++) {
      const note = el('span', 'play-dance-note');
      note.textContent = ['♪', '♫', '♬', '✦'][Math.floor(Math.random() * 4)];
      const left = Math.random() < 0.5;
      note.style.left = `${left ? 12 + Math.random() * 16 : 72 + Math.random() * 16}%`;
      note.style.top = `${34 + Math.random() * 26}%`;
      note.style.color = ['#ffd84a', '#ff8fb3', '#8fd3ff', '#b9f08a'][Math.floor(Math.random() * 4)];
      note.style.setProperty('--drift', `${(left ? -1 : 1) * (8 + Math.random() * 14)}px`);
      this.layer.appendChild(note);
      this.later(1500, () => note.remove());
    }
  }

  private watchTick(now: number): void {
    if (!this.watching || this.host.isBusy() || this.alertKind || this.snackEl || now < this.nextWatchReactAt) return;
    this.nextWatchReactAt = now + (28 + Math.random() * 30) * 1000;
    const target = this.host.getTarget();
    const pick = 1 + Math.floor(Math.random() * 5);
    if (pick === 1 || pick === 3) this.happy(2.4);
    else if (pick === 2) target?.triggerCuriousDemo(this.dur(2.6));
    else if (pick === 4) target?.triggerYawnDemo?.();
    else target?.triggerKneadDemo?.();
    this.say(t(`play.watch_react_${pick}`), 4000);
    // Watching together is quality time too
    this.companionSec += 20;
  }

  // ---------------------------------------------------------------- 12. souvenir photo

  private takePhoto(): void {
    const flash = el('div', 'play-flash');
    this.layer.appendChild(flash);
    this.later(420, () => flash.remove());
    this.host.sfx('shutter');
    // The capture reads the pet canvas only, so the overlay props never end up in the photo
    const dataUrl = this.host.capturePhoto();
    try {
      this.channel?.postMessage({ type: 'photo-result', dataUrl } satisfies PlayMessage);
    } catch {
      // ignore closed channel
    }
    this.say(t(dataUrl ? 'play.photo_done' : 'play.photo_fail'), 3500, true);
  }

  // ---------------------------------------------------------------- mini-games: shared

  private startGame(game: MiniGame): void {
    if (this.game) this.stopGame(true);
    this.dismissAlert(false);
    this.endSnack();
    if (this.combo > 0) this.finishCombo();
    this.game = game;
    this.gameScore = 0;
    this.state.lastInteractAt = Date.now();
    this.syncPassiveProps();
    this.hudEl = el('div', 'play-hud');
    this.layer.appendChild(this.hudEl);
    const now = performance.now();
    if (game === 'teaser') {
      this.gameEndsAt = now + TEASER_SECONDS * 1000;
      this.wandEl = el('div', 'play-wand');
      this.wandEl.innerHTML =
        '<span class="play-wand-stick"></span>' +
        '<svg class="play-wand-feather" viewBox="0 0 40 40" aria-hidden="true">' +
        '<path d="M20 38 C6 30 4 14 20 2 C36 14 34 30 20 38 Z" fill="#ff7eb6" stroke="#fff" stroke-width="2"/>' +
        '<path d="M20 36 V8 M20 28 L12 22 M20 22 L28 16 M20 16 L13 11" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
        '<circle cx="20" cy="38" r="3" fill="#ffd166" stroke="#fff" stroke-width="1.2"/>' +
        '</svg>';
      this.layer.appendChild(this.wandEl);
      this.say(t('play.teaser_start'), 4000, true);
      this.host.getTarget()?.triggerCuriousDemo(this.dur(2));
    } else if (game === 'yarn') {
      this.gameEndsAt = now + YARN_SECONDS * 1000;
      const { w } = this.stageSize();
      this.yarn = { x: w * 0.5, y: 0, vx: (Math.random() - 0.5) * 240, vy: 0, rot: 0, r: clamp(w * 0.045, 9, 26) };
      this.yarnEl = el('div', 'play-yarn', '🧶');
      this.yarnEl.style.fontSize = `${this.yarn.r * 2}px`;
      this.layer.appendChild(this.yarnEl);
      this.say(t('play.yarn_start'), 4000, true);
    } else if (game === 'rps') {
      this.gameEndsAt = Number.POSITIVE_INFINITY;
      this.rpsRound = 0;
      this.rpsWins = 0;
      this.rpsLosses = 0;
      this.rpsLocked = false;
      this.buildRpsPanel();
      this.say(t('play.rps_start'), 5000, true);
    } else {
      this.gameEndsAt = now + RHYTHM_SECONDS * 1000;
      this.notes = [];
      this.rhythmStreak = 0;
      this.nextNoteAt = now + 900;
      const line = el('div', 'play-hitline');
      line.dataset.role = 'hitline';
      this.layer.appendChild(line);
      this.say(t('play.rhythm_start'), 4000, true);
    }
    this.updateHud();
    if (game !== 'rps') this.ensureFrameLoop();
  }

  private updateHud(): void {
    if (!this.hudEl || !this.game) return;
    const left = Math.max(0, Math.ceil((this.gameEndsAt - performance.now()) / 1000));
    const icon = this.game === 'teaser' ? '🪶' : this.game === 'yarn' ? '🧶' : this.game === 'rhythm' ? '🎵' : '✊';
    this.hudEl.textContent =
      this.game === 'rps'
        ? `${icon} ${this.rpsWins} : ${this.rpsLosses} · ${Math.min(RPS_ROUNDS, this.rpsRound + 1)}/${RPS_ROUNDS}`
        : `${icon} ${this.gameScore} · ${left}s`;
  }

  private stopGame(cancelled: boolean): void {
    const game = this.game;
    if (!game) return;
    this.game = null;
    this.hudEl?.remove();
    this.hudEl = null;
    this.wandEl?.remove();
    this.wandEl = null;
    this.yarnEl?.remove();
    this.yarnEl = null;
    this.rpsEl?.remove();
    this.rpsEl = null;
    for (const note of this.notes) note.el.remove();
    this.notes = [];
    this.layer.querySelector('[data-role="hitline"]')?.remove();

    const score = this.gameScore;
    if (game === 'rps') {
      if (this.rpsRound > 0) {
        this.state.rpsWins += this.rpsWins;
        this.state.rpsLosses += this.rpsLosses;
        this.addAffinity(Math.min(5, this.rpsRound));
        if (!cancelled) {
          const key = this.rpsWins > this.rpsLosses ? 'play.rps_final_win' : this.rpsWins < this.rpsLosses ? 'play.rps_final_lose' : 'play.rps_final_draw';
          this.say(t(key, { a: this.rpsWins, b: this.rpsLosses }), 5000, true);
        }
      }
    } else if (score > 0 || !cancelled) {
      const bestKey = game === 'teaser' ? 'teaserBest' : game === 'yarn' ? 'yarnBest' : 'rhythmBest';
      const record = score > this.state[bestKey];
      if (record) this.state[bestKey] = score;
      this.addAffinity(Math.min(6, Math.ceil(score / (game === 'rhythm' ? 8 : 4))));
      this.say(t(`play.${game}_end${record && score > 0 ? '_record' : ''}`, { n: score }), 5000, true);
      if (score > 0) {
        this.happy(2.6);
        this.host.sfx('win');
      }
    }
    this.later(600, () => this.syncPassiveProps());
  }

  // ---------------------------------------------------------------- 5. feather teaser

  private teaserFrame(now: number): void {
    if (!this.wandEl) return;
    const { w, h } = this.stageSize();
    const x = clamp(this.cursorX, 4, w - 4);
    const y = clamp(this.cursorY, 4, h - 4);
    this.wandEl.style.transform = `translate(${x}px, ${y}px) rotate(${clamp(this.cursorVX / 40, -28, 28)}deg)`;
    if (now - this.cursorAt > 250) this.cursorSpeed = 0;

    const a = this.getAnchors();
    const pawY = (a.headBottom + a.bodyCy) / 2;
    const dist = Math.hypot(x - a.headCx, y - pawY);
    const reach = Math.max(42, w * 0.3);
    if (dist < reach && this.cursorSpeed > 260 && now - this.lastPounceAt > 650) {
      this.lastPounceAt = now;
      this.gameScore += 1;
      this.pawTap(x < a.headCx ? -1 : 1);
      this.host.sfx('swat');
      this.burst(x, y, ['💥', '✨'], 3);
      if (this.gameScore % 5 === 0) this.happy(1.4);
      this.updateHud();
    }
  }

  // ---------------------------------------------------------------- 6. yarn ball

  private yarnFrame(now: number, dt: number): void {
    if (!this.yarnEl) return;
    const { w, h } = this.stageSize();
    const b = this.yarn;
    b.vy += 1500 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const floor = h - b.r - 2;
    if (b.y > floor) {
      b.y = floor;
      b.vy = -Math.abs(b.vy) * 0.58;
      b.vx *= 0.86;
      if (Math.abs(b.vy) < 60) b.vy = 0;
    }
    if (b.y < b.r) {
      b.y = b.r;
      b.vy = Math.abs(b.vy) * 0.5;
    }
    if (b.x < b.r) {
      b.x = b.r;
      b.vx = Math.abs(b.vx) * 0.7;
    } else if (b.x > w - b.r) {
      b.x = w - b.r;
      b.vx = -Math.abs(b.vx) * 0.7;
    }

    // The cursor flicks the ball away
    const cdx = b.x - this.cursorX;
    const cdy = b.y - this.cursorY;
    const cdist = Math.hypot(cdx, cdy);
    if (now - this.cursorAt < 200 && cdist < b.r + 16 && cdist > 0.01) {
      const push = clamp(this.cursorSpeed * 0.9, 280, 1100);
      b.vx = (cdx / cdist) * push + this.cursorVX * 0.25;
      b.vy = (cdy / cdist) * push - 220;
    }

    // The cat bats it when it rolls within paw reach
    const a = this.getAnchors();
    const pawY = (a.headBottom + a.bodyCy) / 2;
    const inReach = Math.abs(b.x - a.headCx) < Math.max(40, w * 0.2) && Math.abs(b.y - pawY) < Math.max(40, h * 0.2);
    if (inReach && now - this.lastBatAt > 900) {
      this.lastBatAt = now;
      this.gameScore += 1;
      const side: -1 | 1 = b.x < a.headCx ? -1 : 1;
      this.pawTap(side);
      this.host.sfx('swat');
      b.vx = side * (260 + Math.random() * 320);
      b.vy = -(520 + Math.random() * 260);
      this.updateHud();
    }

    b.rot += (b.vx * dt) / Math.max(4, b.r) * 57.3;
    this.yarnEl.style.transform = `translate(${b.x}px, ${b.y}px) translate(-50%, -50%) rotate(${b.rot}deg)`;
  }

  // ---------------------------------------------------------------- 7. rock paper scissors

  private buildRpsPanel(): void {
    this.rpsEl = el('div', 'play-rps');
    const a = this.getAnchors();
    this.rpsEl.style.left = `${a.bodyCx}px`;
    this.rpsEl.style.top = `${a.bodyCy}px`;
    const result = el('div', 'play-rps-result', t('play.rps_pick'));
    result.dataset.role = 'result';
    const row = el('div', 'play-rps-row');
    RPS_PICKS.forEach((pick, i) => {
      const btn = el('button', 'play-rps-btn') as HTMLButtonElement;
      btn.type = 'button';
      btn.append(el('span', 'play-rps-emoji', RPS_EMOJI[pick]), el('span', 'play-rps-key', String(i + 1)));
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.rpsPick(pick);
      });
      row.appendChild(btn);
    });
    this.rpsEl.append(result, row);
    this.layer.appendChild(this.rpsEl);
  }

  private rpsPick(mine: RpsPick): void {
    if (this.game !== 'rps' || this.rpsLocked || !this.rpsEl) return;
    this.rpsLocked = true;
    const cat = RPS_PICKS[Math.floor(Math.random() * 3)];
    const win = (mine === 'rock' && cat === 'scissors') || (mine === 'scissors' && cat === 'paper') || (mine === 'paper' && cat === 'rock');
    const draw = mine === cat;
    const result = this.rpsEl.querySelector<HTMLElement>('[data-role="result"]');
    if (result) result.textContent = `${RPS_EMOJI[mine]}  vs  ${RPS_EMOJI[cat]}`;
    const target = this.host.getTarget();
    if (draw) {
      target?.triggerCuriousDemo(this.dur(1.6));
      this.say(t('play.rps_draw'), 2500, true);
    } else if (win) {
      this.rpsWins += 1;
      // A sore loser: sulks and slaps the keyboard
      target?.triggerCrossDemo();
      this.later(500, () => this.host.getTarget()?.triggerTailPatDemo?.());
      this.say(t('play.rps_user_win'), 2500, true);
    } else {
      this.rpsLosses += 1;
      this.happy(1.8);
      this.host.meow('chirp');
      this.say(t('play.rps_cat_win'), 2500, true);
    }
    this.rpsRound += 1;
    this.updateHud();
    this.later(1900, () => {
      if (this.game !== 'rps') return;
      if (this.rpsRound >= RPS_ROUNDS) {
        this.stopGame(false);
        return;
      }
      this.rpsLocked = false;
      if (result) result.textContent = t('play.rps_pick');
      this.updateHud();
    });
  }

  // ---------------------------------------------------------------- 8. rhythm typing

  private rhythmFrame(now: number): void {
    const { w, h } = this.stageSize();
    const hitY = h * 0.56;
    const fallMs = 2300;
    if (now >= this.nextNoteAt && now < this.gameEndsAt - fallMs * 0.6) {
      const elapsed = 1 - (this.gameEndsAt - now) / (RHYTHM_SECONDS * 1000);
      this.nextNoteAt = now + 900 - elapsed * 380;
      const vk = 0x41 + Math.floor(Math.random() * 26);
      const lane = Math.floor(Math.random() * 5);
      const noteEl = el('span', 'play-note', String.fromCharCode(vk));
      noteEl.style.left = `${w * (0.14 + lane * 0.18)}px`;
      this.layer.appendChild(noteEl);
      this.notes.push({ vk, el: noteEl, lane, hitAt: now + fallMs, done: false });
    }
    for (const note of this.notes) {
      if (note.done) continue;
      const p = 1 - (note.hitAt - now) / fallMs;
      note.el.style.transform = `translate(-50%, ${p * hitY}px)`;
      if (now - note.hitAt > 300) {
        note.done = true;
        note.el.classList.add('is-miss');
        this.rhythmStreak = 0;
        const node = note.el;
        this.later(300, () => node.remove());
      }
    }
    if (this.notes.length > 40) this.notes = this.notes.filter((n) => !n.done);
  }

  private rhythmKey(vk: number): void {
    const now = performance.now();
    let best: RhythmNote | null = null;
    for (const note of this.notes) {
      if (note.done || note.vk !== vk) continue;
      if (Math.abs(note.hitAt - now) > 300) continue;
      if (!best || Math.abs(note.hitAt - now) < Math.abs(best.hitAt - now)) best = note;
    }
    if (!best) return;
    best.done = true;
    const perfect = Math.abs(best.hitAt - now) < 120;
    this.gameScore += perfect ? 2 : 1;
    this.rhythmStreak += 1;
    best.el.classList.add(perfect ? 'is-perfect' : 'is-good');
    const node = best.el;
    this.later(280, () => node.remove());
    if (this.rhythmStreak % 6 === 0) this.happy(1.2);
    this.updateHud();
  }
}
