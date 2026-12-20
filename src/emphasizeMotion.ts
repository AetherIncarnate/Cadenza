// Emphasize mode: a port of music-lyric-player's EmphasizeAnimation
// (github.com/music-lyric/music-lyric-player-web, MIT) — the Apple-Music-style
// per-character effect. Every character of a singing word gets three layered
// animations timed from the word's own start:
//
//   main    scale pop + fan-out from the word's centre + upward lift,
//           peak at the halfway mark (rise/fall cubic-bezier pair)
//   glow    a text-shadow halo that pulses with the same envelope
//   float   a gentle sine-wave lift stacked on top (composite: add)
//
// Intensity derives from the word's duration (cube below the reference
// duration, sqrt above), so short syllables stay subtle and long words pop —
// the original's stand-in for stress, which TTML doesn't carry.
//
// Glow defaults to off in the library (repaint cost); we enable it in white
// because Cadenza's dark theme would make the default black halo invisible.

const MIN_DURATION = 1000;
const RISE = "cubic-bezier(0.2, 0.4, 0.58, 1)";
const FALL = "cubic-bezier(0.3, 0, 0.58, 1)";
const FLOAT_EASE = "cubic-bezier(0.45, 0, 0.55, 1)";
const FLOAT_LEAD = 400;
const FLOAT_DURATION_SCALE = 1.4;
const GLOW_MAX_RADIUS = 9;

const clamp = (v: number, lo: number, hi: number) =>
  v < lo ? lo : v > hi ? hi : v;

/** The original's intensity curve: cube below the reference, sqrt above. */
const intensity = (raw: number, reference: number, gain: number, cap: number) => {
  const x = raw / reference;
  const shaped = x > 1 ? Math.sqrt(x) : x ** 3;
  return clamp(shaped * gain, 0, cap);
};

interface EmphasisState {
  anims: Animation[];
}

export class EmphasizeMotionController {
  private words = new Map<HTMLElement, EmphasisState>();
  private root: HTMLElement | null = null;
  private layoutKey = "";
  private held = false;
  private readonly reduced =
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Called after every Verse render while Emphasize mode is active. */
  sync(root: HTMLElement, timeMs: number, layoutKey: string): void {
    if (this.root !== root || this.layoutKey !== layoutKey) {
      for (const state of this.words.values()) this.cancel(state);
      this.words.clear();
      this.root = root;
      this.layoutKey = layoutKey;
    }
    const els = root.querySelectorAll<HTMLElement>(".ew");
    for (const el of [...this.words.keys()])
      if (!el.isConnected) {
        this.cancel(this.words.get(el)!);
        this.words.delete(el);
      }

    for (const el of els) {
      let state = this.words.get(el);
      if (!state) {
        state = { anims: [] };
        this.words.set(el, state);
      }
      const line = el.closest<HTMLElement>(".line");
      const lineT = Number(line?.dataset.lt ?? el.dataset.t) * 1000;
      const elapsed = timeMs - lineT;
      // anims[0] is char 0's main layer: its effect ends at delay + raw, and
      // reads clamp there, so expect the same clamp in the drift check.
      const raw = Math.max(
        MIN_DURATION,
        Math.max(1, (Number(el.dataset.e) - Number(el.dataset.t)) * 1000),
      );
      const mainEnd = Number(el.dataset.t) * 1000 - lineT + raw;
      const actual = state.anims[0]?.currentTime;
      if (
        !state.anims.length ||
        (typeof actual === "number" &&
          Math.abs(actual - Math.min(elapsed, mainEnd)) > 150)
      )
        this.build(state, el, timeMs);
      if (this.held) this.pause(state);
    }
  }

  private build(state: EmphasisState, el: HTMLElement, timeMs: number): void {
    this.cancel(state);
    if (this.reduced) return; // Static: anims stay empty, sync retries are no-ops.
    const line = el.closest<HTMLElement>(".line");
    const lineT = Number(line?.dataset.lt ?? el.dataset.t) * 1000;
    const wordDur = Math.max(1, (Number(el.dataset.e) - Number(el.dataset.t)) * 1000);
    const raw = Math.max(MIN_DURATION, wordDur);
    const mainI = intensity(raw, 2000, 0.6, 1.2);
    const glowI = intensity(raw, 3000, 0.5, 0.8);
    const delay = Number(el.dataset.t) * 1000 - lineT;
    const chars = Array.from(el.querySelectorAll<HTMLElement>(".ec"));
    const count = chars.length;
    if (!count) return;
    const stagger = raw / 2.5 / count;

    const peakScale = 1 + 0.1 * mainI;
    const offX = 1 * mainI;
    const offY = -1 * mainI;
    const glowRadius = Math.min(GLOW_MAX_RADIUS, glowI * GLOW_MAX_RADIUS);
    const glowAlpha = glowI;
    const glowReset = `0 0 0px rgba(255, 255, 255, 0)`;
    const glowPeak = `0 0 ${glowRadius}px rgba(255, 255, 255, ${glowAlpha})`;

    const anims: Animation[] = [];
    for (let i = 0; i < count; i++) {
      const d = delay + stagger * i;
      const offset = count / 2 - i;
      anims.push(
        chars[i].animate(
          [
            {
              offset: 0,
              transform: "scale3d(1, 1, 1) translate3d(0, 0, 0)",
              easing: RISE,
            },
            {
              offset: 0.5,
              transform: `scale3d(${peakScale}, ${peakScale}, 1) translate3d(${
                -offX * offset
              }px, ${offY}px, 0)`,
              easing: FALL,
            },
            { offset: 1, transform: "scale3d(1, 1, 1) translate3d(0, 0, 0)" },
          ],
          { duration: raw, delay: d, fill: "both", composite: "replace" },
        ),
        chars[i].animate(
          [
            { offset: 0, textShadow: glowReset, easing: RISE },
            { offset: 0.5, textShadow: glowPeak, easing: FALL },
            { offset: 1, textShadow: glowReset },
          ],
          { duration: raw, delay: d, fill: "both", composite: "replace" },
        ),
        chars[i].animate(
          [
            { offset: 0, transform: "translateY(0px)", easing: FLOAT_EASE },
            {
              offset: 0.5,
              transform: "translateY(-2px)",
              easing: FLOAT_EASE,
            },
            { offset: 1, transform: "translateY(0px)" },
          ],
          {
            duration: raw * FLOAT_DURATION_SCALE,
            delay: d - FLOAT_LEAD,
            fill: "both",
            composite: "add",
          },
        ),
      );
    }
    for (const a of anims) a.currentTime = timeMs - lineT;
    state.anims = anims;
  }

  private cancel(state: EmphasisState) {
    for (const a of state.anims) a.cancel();
    state.anims = [];
  }

  private pause(state: EmphasisState) {
    for (const a of state.anims)
      if (a.playState === "running") a.pause();
  }

  hold() {
    this.held = true;
    for (const s of this.words.values()) this.pause(s);
  }

  release() {
    this.held = false;
    for (const s of this.words.values())
      for (const a of s.anims)
        if (a.playState === "paused") a.play();
  }

  destroy() {
    for (const s of this.words.values()) this.cancel(s);
    this.words.clear();
    this.root = null;
    this.layoutKey = "";
    this.held = false;
  }
}
