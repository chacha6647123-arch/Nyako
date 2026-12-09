/**
 * Background music for the dance routines.
 *
 * Four short original loops, synthesised live with WebAudio (no audio files, no samples of existing
 * songs). 120 BPM, which is the two-beats-a-second clock the choreography in danceMoves.ts uses.
 * Everything is routed through the app's master output, so the volume slider and mute apply.
 */

const STEP_SEC = 0.125; // one sixteenth note at 120 BPM
const STEPS_PER_BAR = 16;
const BARS = 4;
const LOOP_STEPS = STEPS_PER_BAR * BARS;
const LOOKAHEAD_SEC = 0.35;
const TICK_MS = 90;
const MUSIC_LEVEL = 0.55;

type Wave = 'square' | 'triangle' | 'sawtooth';
/** [step within the bar, MIDI note, length in steps] */
type Note = readonly [number, number, number];

interface Track {
  /** Bass root (MIDI) for each of the four bars. */
  roots: readonly number[];
  /** Chord tones above the root, played as short stabs. */
  chord: readonly (readonly number[])[];
  kick: readonly number[];
  snare: readonly number[];
  hat: readonly number[];
  /** Steps on which the bass plays, and which of them jump up an octave. */
  bass: readonly number[];
  bassUp: readonly number[];
  stab: readonly number[];
  lead: readonly (readonly Note[])[];
  leadWave: Wave;
  leadLevel: number;
  bassWave: Wave;
}

const MINOR = [0, 3, 7];
const MAJOR = [0, 4, 7];

const TRACKS: readonly Track[] = [
  // 0 — disco: four on the floor, octave bass, off-beat hats
  {
    roots: [45, 41, 48, 43],
    chord: [MINOR, MAJOR, MAJOR, MAJOR],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: [2, 6, 10, 14],
    bass: [0, 2, 4, 6, 8, 10, 12, 14],
    bassUp: [2, 6, 10, 14],
    stab: [3, 6, 11, 14],
    lead: [
      [[0, 69, 2], [3, 72, 2], [6, 76, 2], [8, 74, 2], [10, 72, 2], [12, 69, 2], [14, 72, 2]],
      [[0, 69, 2], [3, 72, 2], [6, 77, 2], [8, 76, 2], [10, 72, 2], [12, 69, 3]],
      [[0, 67, 2], [3, 72, 2], [6, 76, 2], [8, 79, 2], [10, 76, 2], [12, 72, 2], [14, 76, 2]],
      [[0, 74, 2], [3, 71, 2], [6, 67, 2], [8, 71, 2], [10, 74, 2], [12, 79, 2], [14, 74, 2]],
    ],
    leadWave: 'triangle',
    leadLevel: 0.2,
    bassWave: 'sawtooth',
  },
  // 1 — basketball: bouncy hip-hop beat with a stabbing square lead
  {
    roots: [40, 40, 48, 50],
    chord: [MINOR, MINOR, MAJOR, MAJOR],
    kick: [0, 6, 10],
    snare: [4, 12],
    hat: [0, 2, 4, 6, 8, 10, 12, 14],
    bass: [0, 3, 6, 10, 11],
    bassUp: [11],
    stab: [],
    lead: [
      [[0, 76, 1], [2, 76, 1], [4, 79, 2], [6, 76, 2], [10, 74, 2], [12, 71, 3]],
      [[0, 76, 1], [2, 76, 1], [4, 79, 2], [6, 81, 2], [10, 79, 2], [12, 76, 3]],
      [[0, 72, 1], [2, 76, 1], [4, 79, 2], [6, 76, 2], [10, 72, 2], [12, 76, 3]],
      [[0, 74, 1], [2, 78, 1], [4, 81, 2], [6, 78, 2], [8, 74, 2], [12, 71, 2], [14, 74, 2]],
    ],
    leadWave: 'square',
    leadLevel: 0.11,
    bassWave: 'triangle',
  },
  // 2 — seaweed: bright major-key bounce with a plucked arpeggio
  {
    roots: [48, 43, 45, 41],
    chord: [MAJOR, MAJOR, MINOR, MAJOR],
    kick: [0, 8],
    snare: [4, 12],
    hat: [2, 6, 10, 14],
    bass: [0, 4, 6, 8, 12, 14],
    bassUp: [4, 12],
    stab: [2, 10],
    lead: [
      [[0, 76, 2], [2, 79, 2], [4, 84, 2], [6, 79, 2], [8, 76, 2], [10, 79, 2], [12, 84, 2], [14, 79, 2]],
      [[0, 74, 2], [2, 79, 2], [4, 83, 2], [6, 79, 2], [8, 74, 2], [10, 79, 2], [12, 83, 3]],
      [[0, 72, 2], [2, 76, 2], [4, 81, 2], [6, 76, 2], [8, 72, 2], [10, 76, 2], [12, 81, 2], [14, 83, 2]],
      [[0, 84, 3], [4, 81, 2], [6, 77, 2], [8, 81, 3], [12, 79, 4]],
    ],
    leadWave: 'triangle',
    leadLevel: 0.22,
    bassWave: 'triangle',
  },
  // 3 — shuffle: driving pentatonic lead over an off-beat bass
  {
    roots: [38, 38, 46, 48],
    chord: [MINOR, MINOR, MAJOR, MAJOR],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    hat: [2, 3, 6, 7, 10, 11, 14, 15],
    bass: [2, 6, 10, 14],
    bassUp: [],
    stab: [0, 8],
    lead: [
      [[0, 74, 2], [2, 77, 1], [3, 79, 1], [4, 81, 3], [8, 79, 2], [10, 77, 2], [12, 74, 2], [14, 72, 2]],
      [[0, 74, 3], [4, 69, 2], [6, 72, 2], [8, 74, 3], [12, 77, 2], [14, 79, 2]],
      [[0, 77, 2], [2, 79, 1], [3, 81, 1], [4, 84, 3], [8, 81, 2], [10, 79, 2], [12, 77, 2], [14, 74, 2]],
      [[0, 72, 2], [2, 74, 2], [4, 76, 2], [6, 79, 2], [8, 76, 2], [10, 72, 2], [12, 74, 4]],
    ],
    leadWave: 'sawtooth',
    leadLevel: 0.09,
    bassWave: 'sawtooth',
  },
];

const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export interface DanceMusicOutput {
  ctx: AudioContext;
  out: AudioNode;
}

export class DanceMusic {
  private timer: number | null = null;
  private bus: GainNode | null = null;
  private busCtx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private track: Track = TRACKS[0];
  private step = 0;
  private nextTime = 0;
  private scheduled = 0;

  /** `getOutput` returns null whenever sound is off, muted or unavailable. */
  constructor(private readonly getOutput: () => DanceMusicOutput | null) {}

  public start(style: number): void {
    this.stop(0.05);
    const io = this.getOutput();
    if (!io) return;
    try {
      const { ctx, out } = io;
      this.track = TRACKS[((Math.floor(style) % TRACKS.length) + TRACKS.length) % TRACKS.length];
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0.0001, ctx.currentTime);
      bus.gain.linearRampToValueAtTime(MUSIC_LEVEL, ctx.currentTime + 0.12);
      bus.connect(out);
      this.bus = bus;
      this.busCtx = ctx;
      this.step = 0;
      this.nextTime = ctx.currentTime + 0.08;
      this.tick();
      this.timer = window.setInterval(() => this.tick(), TICK_MS);
    } catch {
      this.stop(0);
    }
  }

  public stop(fadeSec = 0.3): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    const bus = this.bus;
    const ctx = this.busCtx;
    this.bus = null;
    this.busCtx = null;
    if (!bus || !ctx) return;
    try {
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
      bus.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.02, fadeSec));
      window.setTimeout(() => {
        try {
          bus.disconnect();
        } catch {
          // ignore
        }
      }, (Math.max(0.02, fadeSec) + 0.6) * 1000);
    } catch {
      // ignore
    }
  }

  public isPlaying(): boolean {
    return this.timer !== null;
  }

  /** Notes scheduled since the page loaded (diagnostics). */
  public scheduledCount(): number {
    return this.scheduled;
  }

  private tick(): void {
    const bus = this.bus;
    const ctx = this.busCtx;
    if (!bus || !ctx) return;
    // Sound switched off or the context was replaced mid-song: bow out quietly
    const io = this.getOutput();
    if (!io || io.ctx !== ctx) {
      this.stop(0.1);
      return;
    }
    try {
      // A throttled timer (hidden window) must not unleash a burst of stale notes
      if (this.nextTime < ctx.currentTime - 0.05) {
        const behind = Math.ceil((ctx.currentTime - this.nextTime) / STEP_SEC);
        this.step = (this.step + behind) % LOOP_STEPS;
        this.nextTime += behind * STEP_SEC;
      }
      while (this.nextTime < ctx.currentTime + LOOKAHEAD_SEC) {
        this.scheduleStep(ctx, bus, this.step, this.nextTime);
        this.step = (this.step + 1) % LOOP_STEPS;
        this.nextTime += STEP_SEC;
      }
    } catch {
      this.stop(0);
    }
  }

  private scheduleStep(ctx: AudioContext, bus: AudioNode, step: number, at: number): void {
    const tr = this.track;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const s = step % STEPS_PER_BAR;
    const root = tr.roots[bar];
    if (tr.kick.includes(s)) this.kick(ctx, bus, at);
    if (tr.snare.includes(s)) this.noiseHit(ctx, bus, at, 1900, 0.13, 0.2, 'bandpass');
    if (tr.hat.includes(s)) this.noiseHit(ctx, bus, at, 7500, 0.035, 0.07, 'highpass');
    if (tr.bass.includes(s)) {
      const note = root + (tr.bassUp.includes(s) ? 12 : 0);
      this.tone(ctx, bus, at, midiHz(note), STEP_SEC * 1.6, 0.26, tr.bassWave, 520);
    }
    if (tr.stab.includes(s)) {
      for (const iv of tr.chord[bar]) {
        this.tone(ctx, bus, at, midiHz(root + 24 + iv), STEP_SEC * 1.2, 0.045, 'sawtooth', 2400);
      }
    }
    for (const [ls, midi, len] of tr.lead[bar]) {
      if (ls === s) this.tone(ctx, bus, at, midiHz(midi), STEP_SEC * len * 0.92, tr.leadLevel, tr.leadWave, 3600);
    }
  }

  private tone(
    ctx: AudioContext,
    bus: AudioNode,
    at: number,
    hz: number,
    dur: number,
    level: number,
    wave: Wave,
    cutoff: number,
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + 0.008);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.45), at + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + dur + 0.03);
    osc.onended = () => release(osc, filter, g);
    this.scheduled += 1;
  }

  private kick(ctx: AudioContext, bus: AudioNode, at: number): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, at);
    osc.frequency.exponentialRampToValueAtTime(46, at + 0.11);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.5, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    osc.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + 0.23);
    osc.onended = () => release(osc, g);
    this.scheduled += 1;
  }

  private noiseHit(
    ctx: AudioContext,
    bus: AudioNode,
    at: number,
    hz: number,
    dur: number,
    level: number,
    type: BiquadFilterType,
  ): void {
    if (!this.noise || this.noise.sampleRate !== ctx.sampleRate) {
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = this.noise;
    filter.type = type;
    filter.frequency.setValueAtTime(hz, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(bus);
    src.start(at);
    src.stop(at + dur + 0.02);
    src.onended = () => release(src, filter, g);
    this.scheduled += 1;
  }
}

function release(...nodes: AudioNode[]): void {
  for (const n of nodes) {
    try {
      n.disconnect();
    } catch {
      // ignore
    }
  }
}

/**
 * Plays the music for a dance: the user's own file when they picked one for that routine (see
 * danceMusicStore.ts), otherwise the built-in synthesised tune.
 */
export class DanceMusicPlayer {
  private readonly synth: DanceMusic;
  private audio: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private fadeTimer: number | null = null;
  private token = 0;

  constructor(
    getOutput: () => DanceMusicOutput | null,
    /** 0..1; 0 while sound is off or muted. */
    private readonly getVolume: () => number,
    private readonly loadTrack: (style: number) => Promise<{ name: string; blob: Blob } | null>,
  ) {
    this.synth = new DanceMusic(getOutput);
  }

  /** `onDuration` reports the length (seconds) of a user-supplied song once it is known. */
  public start(style: number, onDuration?: (seconds: number) => void): void {
    this.stop(0.05);
    const token = ++this.token;
    void this.loadTrack(style)
      .catch(() => null)
      .then((track) => {
        if (token !== this.token) return;
        if (!track || this.getVolume() <= 0 || !this.playFile(track.blob, token, style, onDuration)) {
          this.synth.start(style);
        }
      });
  }

  public stop(fadeSec = 0.3): void {
    this.token += 1;
    this.synth.stop(fadeSec);
    const audio = this.audio;
    const url = this.audioUrl;
    this.audio = null;
    this.audioUrl = null;
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (!audio) return;
    const from = audio.volume;
    const steps = Math.max(1, Math.round((fadeSec * 1000) / 40));
    let n = 0;
    const timer = window.setInterval(() => {
      n += 1;
      try {
        audio.volume = Math.max(0, from * (1 - n / steps));
      } catch {
        // ignore
      }
      if (n >= steps) {
        window.clearInterval(timer);
        try {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
        } catch {
          // ignore
        }
        if (url) URL.revokeObjectURL(url);
      }
    }, 40);
  }

  public isPlaying(): boolean {
    return this.synth.isPlaying() || Boolean(this.audio && !this.audio.paused);
  }

  /** 'file' while a user-supplied song is playing, 'synth' for the built-in tune. */
  public source(): 'file' | 'synth' | null {
    if (this.audio && !this.audio.paused) return 'file';
    return this.synth.isPlaying() ? 'synth' : null;
  }

  private playFile(blob: Blob, token: number, style: number, onDuration?: (seconds: number) => void): boolean {
    try {
      const url = URL.createObjectURL(blob);
      const audio = new Audio();
      audio.loop = true;
      audio.volume = Math.max(0, Math.min(1, this.getVolume()));
      audio.src = url;
      this.audio = audio;
      this.audioUrl = url;
      const fallBack = (): void => {
        if (token !== this.token || this.audio !== audio) return;
        // Unplayable file: drop it and use the built-in tune rather than dancing in silence
        this.audio = null;
        this.audioUrl = null;
        if (this.fadeTimer !== null) {
          window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
        URL.revokeObjectURL(url);
        this.synth.start(style);
      };
      audio.addEventListener('loadedmetadata', () => {
        if (token === this.token && Number.isFinite(audio.duration) && audio.duration > 0) {
          onDuration?.(audio.duration);
        }
      });
      audio.addEventListener('error', fallBack);
      // Keep following the app volume / mute while the song plays
      this.fadeTimer = window.setInterval(() => {
        if (this.audio !== audio) return;
        const v = Math.max(0, Math.min(1, this.getVolume()));
        if (Math.abs(audio.volume - v) > 0.01) audio.volume = v;
      }, 500);
      void audio.play().catch(fallBack);
      return true;
    } catch {
      return false;
    }
  }
}
