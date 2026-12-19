// Word animation for Spicy mode, ported from sobrycen/beautiful-lyrics
// (Extension/Source/Modules/LyricsRenderer/Components/SyllableVocals.ts,
// Universal/Modules/LegacySpring.ts and Stylings/Lyrics.scss).
//
// beautiful-lyrics animates each syllable with three damped springs (scale,
// vertical offset, glow) chasing cubic-spline targets over the syllable's own
// progress, plus a background-clip:text gradient whose bright band sweeps the
// word as it is sung. Upstream carries no license file; this port reproduces
// its published behaviour with attribution in public/NOTICES.txt.

/** Natural cubic spline through the control points (standard tri-diagonal solve). */
function makeSpline(xs: number[], ys: number[]): (t: number) => number {
  const n = xs.length;
  const h: number[] = [];
  for (let i = 0; i < n - 1; i++) h.push(xs[i + 1] - xs[i]);
  // Second derivatives M0..M(n-1), natural boundary M0 = Mn-1 = 0.
  const M = new Array<number>(n).fill(0);
  if (n > 2) {
    const m = n - 2; // interior unknowns M1..M(n-2)
    const lower = new Array<number>(m).fill(0);
    const diag = new Array<number>(m).fill(0);
    const upper = new Array<number>(m).fill(0);
    const rhs = new Array<number>(m).fill(0);
    for (let i = 1; i <= m; i++) {
      const k = i - 1;
      diag[k] = 2 * (h[i - 1] + h[i]);
      if (i > 1) lower[k] = h[i - 1];
      if (i < m) upper[k] = h[i];
      rhs[k] =
        6 *
        ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1]);
    }
    // Thomas algorithm.
    for (let i = 1; i < m; i++) {
      const w = lower[i] / diag[i - 1];
      diag[i] -= w * upper[i - 1];
      rhs[i] -= w * rhs[i - 1];
    }
    const sol = new Array<number>(m).fill(0);
    sol[m - 1] = rhs[m - 1] / diag[m - 1];
    for (let i = m - 2; i >= 0; i--)
      sol[i] = (rhs[i] - upper[i] * sol[i + 1]) / diag[i];
    for (let i = 1; i <= m; i++) M[i] = sol[i - 1];
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = n - 2;
    for (let k = 0; k < n - 1; k++)
      if (x < xs[k + 1]) {
        i = k;
        break;
      }
    const hh = h[i];
    const a = (xs[i + 1] - x) / hh;
    const b = (x - xs[i]) / hh;
    return (
      a * ys[i] +
      b * ys[i + 1] +
      ((a * a * a - a) * M[i] + (b * b * b - b) * M[i + 1]) * (hh * hh) / 6
    );
  };
}

/**
 * Damped harmonic oscillator, integrated with the closed-form solution
 * (under/critical/over-damped) used by beautiful-lyrics' LegacySpring.
 */
class Spring {
  private velocity = 0;
  private sleeping = true;
  private position: number;
  private final: number;
  constructor(
    initial: number,
    private dampingRatio: number,
    private frequency: number,
  ) {
    this.position = initial;
    this.final = initial;
  }
  /** Aim the spring at a new target without snapping the current pose. */
  chase(value: number) {
    this.final = value;
  }
  /** Snap position and target together (seeks, reduced motion, first pose). */
  set(value: number) {
    this.position = value;
    this.final = value;
    this.velocity = 0;
    this.sleeping = true;
  }
  update(deltaTime: number): number {
    const radialFrequency = this.frequency * Math.PI * 2;
    const offset = this.position - this.final;
    const decay = Math.exp(-this.dampingRatio * radialFrequency * deltaTime);
    let newPosition: number;
    let newVelocity: number;
    if (this.dampingRatio === 1) {
      newPosition =
        ((offset * (1 + radialFrequency * deltaTime) +
          this.velocity * deltaTime) *
          decay) +
        this.final;
      newVelocity =
        (this.velocity * (1 - radialFrequency * deltaTime) -
          offset * (radialFrequency * radialFrequency * deltaTime)) *
        decay;
    } else if (this.dampingRatio < 1) {
      const c = Math.sqrt(1 - this.dampingRatio * this.dampingRatio);
      const i = Math.cos(radialFrequency * c * deltaTime);
      const j = Math.sin(radialFrequency * c * deltaTime);
      const z = j / c;
      const y = j / (radialFrequency * c);
      newPosition =
        (offset * (i + this.dampingRatio * z) + this.velocity * y) * decay +
        this.final;
      newVelocity =
        (this.velocity * (i - z * this.dampingRatio) -
          offset * (z * radialFrequency)) *
        decay;
    } else {
      const c = Math.sqrt(this.dampingRatio * this.dampingRatio - 1);
      const r1 = -radialFrequency * (this.dampingRatio - c);
      const r2 = -radialFrequency * (this.dampingRatio + c);
      const co2 = (this.velocity - offset * r1) / (2 * radialFrequency * c);
      const co1 = offset - co2;
      const e1 = co1 * Math.exp(r1 * deltaTime);
      const e2 = co2 * Math.exp(r2 * deltaTime);
      newPosition = e1 + e2 + this.final;
      newVelocity = e1 * r1 + e2 * r2;
    }
    this.position = newPosition;
    this.velocity = newVelocity;
    this.sleeping = Math.abs(this.final - newPosition) <= 0.1;
    return newPosition;
  }
  get pos() {
    return this.position;
  }
  isSleeping() {
    return this.sleeping;
  }
}

// Visual constants from SyllableVocals.ts (spline control points + spring params).
const scaleSpline = makeSpline([0, 0.7, 1], [0.95, 1.025, 1]);
const yOffSpline = makeSpline([0, 0.9, 1], [1 / 100, -(1 / 60), 0]);
const glowSpline = makeSpline([0, 0.15, 0.6, 1], [0, 1, 1, 0]);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const prefersReducedMotion = () =>
  typeof matchMedia !== "undefined" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

interface BlwState {
  el: HTMLElement;
  start: number;
  end: number;
  scale: Spring;
  yOff: Spring;
  glow: Spring;
  lastGp: number;
  lastTy: number;
  lastScale: number;
  lastGb: number;
  lastGo: number;
  lastTScale: number;
  lastTY: number;
  lastTGlow: number;
  created: boolean;
}

function writePose(
  state: BlwState,
  gp: number,
  ty: number,
  sc: number,
  gb: number,
  go: number,
) {
  const el = state.el;
  if (gp !== state.lastGp) {
    el.style.setProperty("--gp", `${gp}%`);
    state.lastGp = gp;
  }
  if (ty !== state.lastTy) {
    el.style.transform = `translateY(${ty}em)`;
    state.lastTy = ty;
  }
  if (sc !== state.lastScale) {
    el.style.scale = `${sc}`;
    state.lastScale = sc;
  }
  if (gb !== state.lastGb) {
    el.style.setProperty("--gb", `${gb}px`);
    state.lastGb = gb;
  }
  if (go !== state.lastGo) {
    el.style.setProperty("--go", `${go}%`);
    state.lastGo = go;
  }
}

export class SpicyMotionController {
  private words = new Map<HTMLElement, BlwState>();
  private lastTime = 0;
  private snapNext = false;
  private root: HTMLElement | null = null;

  /** Called after every Verse render while Spicy mode is active. */
  sync(root: HTMLElement, timeMs: number): void {
    if (this.root !== root) {
      this.words.clear();
      this.root = root;
      this.snapNext = true;
      this.lastTime = timeMs;
    }
    const els = root.querySelectorAll<HTMLElement>(".blw");
    for (const el of [...this.words.keys()])
      if (!el.isConnected) this.words.delete(el);
    for (const el of els) if (!this.words.has(el)) this.words.set(el, this.make(el));

    // Note: writes are never gated on `hold()` — a paused player still needs
    // poses on seek (hold only exists so release() can re-anchor on resume).
    const dt = timeMs - this.lastTime;
    const seek = dt < -32 || dt > 500;
    this.lastTime = timeMs;
    if (seek) this.snapNext = true;
    const step = this.snapNext ? 0 : Math.max(0, Math.min(dt, 64));
    this.snapNext = false;
    const reduced = prefersReducedMotion();

    for (const state of this.words.values()) {
      if (!state.el.isConnected) continue;
      const span = Math.max(0.02, state.end - state.start);
      const p = clamp01((timeMs - state.start) / span);
      const gp = -20 + 120 * p;
      const targetScale = scaleSpline(p);
      const targetY = yOffSpline(p);
      const targetGlow = glowSpline(p);

      const targetsStatic =
        targetScale === state.lastTScale &&
        targetY === state.lastTY &&
        targetGlow === state.lastTGlow;
      const settled =
        targetsStatic &&
        state.scale.isSleeping() &&
        state.yOff.isSleeping() &&
        state.glow.isSleeping();
      if (settled) continue;
      state.lastTScale = targetScale;
      state.lastTY = targetY;
      state.lastTGlow = targetGlow;
      if (!state.created || step === 0 || reduced) {
        // Fresh word, a seek, or reduced motion: pose directly at the target.
        state.scale.set(targetScale);
        state.yOff.set(targetY);
        state.glow.set(targetGlow);
        state.created = true;
      } else {
        state.scale.chase(targetScale);
        state.yOff.chase(targetY);
        state.glow.chase(targetGlow);
        state.scale.update(step / 1000);
        state.yOff.update(step / 1000);
        state.glow.update(step / 1000);
      }
      const glow = state.glow.pos;
      writePose(
        state,
        Math.round(gp * 100) / 100,
        Math.round(state.yOff.pos * 10000) / 10000,
        Math.round(state.scale.pos * 10000) / 10000,
        Math.round((4 + 2 * glow) * 100) / 100,
        Math.round(glow * 35 * 100) / 100,
      );
    }
  }

  private make(el: HTMLElement): BlwState {
    const start = Number(el.dataset.t) * 1000;
    const end = Number(el.dataset.e || el.dataset.t) * 1000;
    return {
      el,
      start,
      end,
      scale: new Spring(0.95, 0.6, 0.7),
      yOff: new Spring(1 / 100, 0.4, 1.25),
      glow: new Spring(0, 0.5, 1),
      lastGp: NaN,
      lastTy: NaN,
      lastScale: NaN,
      lastGb: NaN,
      lastGo: NaN,
      lastTScale: NaN,
      lastTY: NaN,
      lastTGlow: NaN,
      created: false,
    };
  }

  hold() {
    // No wall-clock animations to freeze; paused poses come from sync().
  }
  release() {
    this.snapNext = true;
  }
  destroy() {
    this.words.clear();
    this.root = null;
    this.snapNext = false;
  }
}
