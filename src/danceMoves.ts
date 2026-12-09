/**
 * Dance routines shared by the 3D and 2D engines.
 *
 * Everything is expressed in the 3D cat's local units (x to the cat's right-hand side of the screen,
 * y up from the hips, z towards the viewer). The 2D engine scales the same numbers to pixels, so both
 * engines dance the same choreography.
 *
 * Time is counted in beats (two beats a second); a routine is a loop of eight-beat moves.
 */

export const DANCE_STYLE_COUNT = 4;
/** 0 disco medley, 1 basketball, 2 seaweed, 3 wrist-roll shuffle. */
export type DanceStyle = 0 | 1 | 2 | 3;

const MOVES_PER_STYLE = [3, 3, 2, 1] as const;
const BALL_STYLE = 1;
export const DANCE_BALL_RADIUS = 0.2;

export interface DanceVec {
  x: number;
  y: number;
  z: number;
}

export interface DanceBody {
  /** Sideways lean of the whole body, roughly -1..1 (scaled per routine). */
  lean: number;
  /** How high each foot lifts on its beat, 0..2. */
  step: number;
  /** Twirl progress, 0..1 of a full turn. */
  spin: number;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

export function normalizeDanceStyle(style: unknown): DanceStyle {
  const n = typeof style === 'number' && Number.isFinite(style) ? Math.floor(style) : 0;
  return (((n % DANCE_STYLE_COUNT) + DANCE_STYLE_COUNT) % DANCE_STYLE_COUNT) as DanceStyle;
}

export function danceMoveIndex(style: DanceStyle, beat: number, offset = 0): number {
  return (Math.floor(beat / 8) + offset) % MOVES_PER_STYLE[style];
}

/** Twirl in the middle of an eight-beat move. */
function midSpin(beat: number): number {
  const segBeat = beat - Math.floor(beat / 8) * 8;
  return smooth((segBeat - 1.5) / 4);
}

export function danceBody(style: DanceStyle, move: number, beat: number): DanceBody {
  const sway = Math.sin(Math.PI * beat);
  if (style === 1) return { lean: 0.7 * sway, step: move === 2 ? 1 : 0.6, spin: move === 2 ? midSpin(beat) : 0 };
  if (style === 2) return { lean: 1.7 * Math.sin(Math.PI * beat * 0.5), step: 0.5, spin: 0 };
  if (style === 3) return { lean: 1.35 * sway, step: 1.9, spin: 0 };
  return { lean: sway, step: 1, spin: move === 2 ? midSpin(beat) : 0 };
}

/** Where a front paw should be. `sd` is -1 for the left paw and 1 for the right paw. */
export function dancePaw(style: DanceStyle, move: number, beat: number, sd: number, out: DanceVec): DanceVec {
  const sway = Math.sin(Math.PI * beat);
  const pulse = Math.abs(sway);
  if (style === 1) {
    if (move === 0) {
      // Dribble with the right paw, left paw out for balance
      if (sd > 0) return set(out, 0.86, 0.98 + 0.16 * pulse, 0.56);
      return set(out, -0.98, 1.22 + 0.06 * sway, 0.2);
    }
    if (move === 1) {
      // Crossover: both paws low, the ball swings from one to the other
      const near = clamp01(0.5 + 0.5 * sway * sd);
      return set(out, sd * 0.78, mix(1.1, 0.9, near), 0.56);
    }
    // Ball held high on the right paw, left paw on the hip, with a twirl
    if (sd > 0) return set(out, 0.98, 2.02 + 0.05 * sway, 0.34);
    return set(out, -0.66, 0.98, 0.5);
  }
  if (style === 2) {
    const slow = Math.sin(Math.PI * beat * 0.5 - 0.5);
    if (move === 0) {
      // Seaweed: both arms overhead, drifting together like weed in a current
      // (each paw stays on its own side so the arms never sweep across the head or a headset)
      return set(out, sd * 1.02 + 0.24 * slow, 2.1 - 0.1 * Math.abs(slow), 0.34);
    }
    // A wave rippling from one outstretched paw to the other
    return set(out, sd * 1.05, 1.36 + 0.34 * Math.sin(Math.PI * beat - sd * 0.9), 0.24);
  }
  if (style === 3) {
    const bar = beat - Math.floor(beat / 4) * 4;
    if (bar < 2) {
      // Paws roll around each other in front of the chest
      const a = Math.PI * 2 * beat + (sd > 0 ? Math.PI : 0);
      return set(out, sd * 0.24 + 0.16 * Math.cos(a), 1.14 + 0.16 * Math.sin(a), 0.72);
    }
    // ...then both flick out to one side, alternating sides every bar
    const dir = Math.floor(beat / 4) % 2 === 0 ? 1 : -1;
    return set(out, dir * 0.92 + sd * 0.2, 1.3 + sd * dir * 0.22 + 0.08 * Math.sin(Math.PI * 2 * beat), 0.42);
  }
  if (move === 0) {
    // Both paws overhead, waving side to side together
    return set(out, sd * 1.0 + 0.16 * sway, 2.08 + 0.07 * Math.cos(Math.PI * 2 * beat), 0.34);
  }
  if (move === 1) {
    // Disco: one paw points up while the other swings down, swapping every beat
    const up = 0.5 + 0.5 * Math.tanh(2.6 * sway) * sd;
    return set(out, sd * mix(0.82, 1.02, up), mix(0.92, 2.08, up), mix(0.44, 0.34, up));
  }
  // Twirl with both paws stretched out
  return set(out, sd * 0.96, 1.36 + 0.06 * sway * sd, 0.14);
}

/** Basketball position for the routines that use one. Returns false when there is no ball. */
export function danceBall(style: DanceStyle, move: number, beat: number, floorY: number, out: DanceVec): boolean {
  if (style !== BALL_STYLE) return false;
  const sway = Math.sin(Math.PI * beat);
  const pulse = Math.abs(sway);
  const low = floorY + DANCE_BALL_RADIUS;
  if (move === 0) {
    // Bounces between the floor and the dribbling paw
    set(out, 0.88, mix(low, 0.98 + 0.16 * pulse - 0.26, pulse), 0.62);
  } else if (move === 1) {
    // V-shaped crossover: at a paw on the beat, on the floor in between
    set(out, 0.72 * sway, mix(low, 0.68, pulse), 0.62);
  } else {
    // Balanced on the raised paw
    set(out, 0.98, 2.02 + 0.05 * sway + 0.27, 0.34);
  }
  return true;
}

function set(out: DanceVec, x: number, y: number, z: number): DanceVec {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}
