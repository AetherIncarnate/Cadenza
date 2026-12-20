// Word animation for Metro mode: a port of Braccato's word animation —
// better-lyrics/braccato (MIT, packages/core/src/engine), which Metrolist's
// Braccato.kt also replicates (GPL-3.0, credited there to the same MIT origin).
//
// Per word: a karaoke highlight copy masked by a sweeping gradient (edge runs
// from -0.2 to1.4 word widths over1.6x the word duration with a0.1 lead), a
// drop-shadow glow that sharpens from0.8rem to0, a horizontal wobble on the
// base word, and a per-letter float wave timed to the swipe. Everything runs
// as WAAPI animations anchored to song time — no per-frame style writes.

const SWIPE_LEAD_RATIO = 0.1;
const SWIPE_DURATION_RATIO = 1.6;
// The swipe's two stops in word widths (the original's variables.css): the
// solid edge runs startFrom → startTo over the swipe, the soft edge trails it
// by the fade width (endFrom/endTo).
const SWIPE_START_FROM = -0.2;
const SWIPE_START_TO = 1.4;
const SWIPE_END_FROM = -0.1;
const SWIPE_END_TO = 1.5;
// The mask box is MASK_WIDTHS word-widths wide with MASK_SOLID_WIDTHS of it
// opaque, so box-left = edge − MASK_SOLID_WIDTHS and the box always reaches a
// word-width left of the word (nothing clips at rest or mid-swipe).
const MASK_WIDTHS = 3.1;
const MASK_SOLID_WIDTHS = 2.5;

const GLOW_RADIUS_REM = 0.8;
const GLOW_DURATION_RATIO = 1.2;
const GLOW_MIN_MS = 1200;
const GLOW_COLOR = "rgba(255, 255, 255, 0.5)";

const WOBBLE_MS = 1000;
const WOBBLE_PEAK_OFFSET = 0.125;
const WOBBLE_SETTLE_OFFSET = 0.75;

const WAVE_MS = 900;
const WAVE_CREST_OFFSET = 0.4;
const WAVE_CREST_EM = -0.05;
const WAVE_SETTLE_EM = -0.02;
const WAVE_EMPHASIS_SCALE = 1.11;
const LONG_WORD_MS = 1500;

const prefersReducedMotion = () =>
  typeof matchMedia !== "undefined" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

interface LetterWave {
  delayMs: number;
  durationMs: number;
}

/**
 * planLetterWave from braccato's letterPlans.ts: each letter's float starts
 * when the linear swipe's trailing edge touches it and is stretched so the
 * crest lands when the leading edge passes.
 */
function planLetterWave(
  letterCount: number,
  wordDurationMs: number,
  swipeDurationMs: number,
  swipeLeadMs: number,
): LetterWave[] {
  if (letterCount <= 0) return [];
  if (swipeDurationMs <= 0) {
    return Array.from({ length: letterCount }, (_, index) => ({
      delayMs: (wordDurationMs * index) / letterCount,
      durationMs: WAVE_MS,
    }));
  }
  const startFrom = SWIPE_START_FROM;
  const startTo = SWIPE_START_TO;
  const endFrom = SWIPE_END_FROM;
  const endTo = SWIPE_END_TO;
  const timeWhenEndReaches = (v: number) =>
    (swipeDurationMs * (v - endFrom)) / (endTo - endFrom);
  const timeWhenStartReaches = (v: number) =>
    (swipeDurationMs * (v - startFrom)) / (startTo - startFrom);
  const riseMs = WAVE_MS * WAVE_CREST_OFFSET;
  const windows: LetterWave[] = [];
  for (let index = 0; index < letterCount; index++) {
    const beginMs = Math.min(
      Math.max(timeWhenEndReaches(index / letterCount), 0),
      swipeDurationMs,
    );
    const finishMs = Math.min(
      Math.max(timeWhenStartReaches((index + 1) / letterCount), 0),
      swipeDurationMs,
    );
    const touchedMs = beginMs - swipeLeadMs;
    const lightingMs = Math.max(finishMs - beginMs, 1);
    if (lightingMs > riseMs)
      windows.push({
        delayMs: touchedMs,
        durationMs: lightingMs / WAVE_CREST_OFFSET,
      });
    else
      windows.push({
        delayMs: touchedMs + lightingMs - riseMs,
        durationMs: WAVE_MS,
      });
  }
  return windows;
}

function waveKeyframes(longWord: boolean): Keyframe[] {
  const emphasisPeak = longWord ? ` scale(${WAVE_EMPHASIS_SCALE})` : "";
  const emphasisRest = longWord ? " scale(1)" : "";
  return [
    { transform: `translateY(0)${emphasisRest}`, easing: "ease-in-out" },
    {
      transform: `translateY(${WAVE_CREST_EM}em)${emphasisPeak}`,
      offset: WAVE_CREST_OFFSET,
      easing: "ease-out",
    },
    { transform: `translateY(${WAVE_SETTLE_EM}em)${emphasisRest}` },
  ];
}

const WOBBLE_KEYFRAMES: Keyframe[] = [
  { transform: "scaleX(1)", easing: "ease" },
  {
    transform: "translateX(0.05em) scaleX(1.025)",
    offset: WOBBLE_PEAK_OFFSET,
    easing: "ease-in-out",
  },
  {
    transform: "translateX(0) scaleX(1)",
    offset: WOBBLE_SETTLE_OFFSET,
    easing: "ease-out",
  },
  { transform: "scaleX(1)", offset: 1 },
];

interface WordEntry {
  el: HTMLElement;
  anims: Animation[];
}

export class BraccatoMotionController {
  private words = new Map<HTMLElement, WordEntry>();
  private held = false;
  private root: HTMLElement | null = null;
  private layoutKey = "";

  /** Called after every Verse render while Metro mode is active. */
  sync(root: HTMLElement, timeMs: number, layoutKey: string): void {
    if (this.root !== root) {
      for (const entry of this.words.values()) this.cancel(entry);
      this.words.clear();
      this.root = root;
      this.layoutKey = layoutKey;
    } else if (this.layoutKey !== layoutKey) {
      for (const entry of this.words.values()) this.cancel(entry);
      this.words.clear();
      this.layoutKey = layoutKey;
    }
    const els = root.querySelectorAll<HTMLElement>(".bw");
    // Drop words whose line left the DOM (they take their animations with them).
    for (const [el, entry] of [...this.words])
      if (!el.isConnected) {
        this.cancel(entry);
        this.words.delete(el);
      }
    for (const el of els) {
      let entry = this.words.get(el);
      if (!entry) {
        entry = { el, anims: [] };
        this.words.set(el, entry);
      }
      if (this.needsRebuild(entry, timeMs)) this.build(entry, timeMs);
    }
    if (this.held) for (const entry of this.words.values()) this.pause(entry);
  }

  /** Rebuild when a word has no animations yet, or song time drifted/jumped. */
  private needsRebuild(entry: WordEntry, timeMs: number): boolean {
    if (!entry.anims.length) return true;
    const start = Number(entry.el.dataset.t) * 1000;
    const end = Number(entry.el.dataset.e || entry.el.dataset.t) * 1000;
    const swipe = entry.anims[0];
    const lead = Math.max(0, end - start) * SWIPE_LEAD_RATIO;
    const actual = Number(swipe.currentTime);
    if (!Number.isFinite(actual)) return true;
    // The swipe clamps at its duration once the word is sung; compare against
    // the same clamped expectation or every later sync would see "drift" and
    // rebuild forever (rebuilding every render is what blinked).
    const swipeDurationMs = Math.max(0, end - start) * SWIPE_DURATION_RATIO;
    const expected = Math.min(timeMs - start + lead, swipeDurationMs);
    return Math.abs(actual - expected) > 150;
  }

  private build(entry: WordEntry, timeMs: number): void {
    this.cancel(entry);
    const el = entry.el;
    const start = Number(el.dataset.t) * 1000;
    const end = Number(el.dataset.e || el.dataset.t) * 1000;
    const durationMs = Math.max(0, end - start);
    const elapsedMs = timeMs - start;
    const anims: Animation[] = [];
    const reduced = prefersReducedMotion();

    const hl = el.querySelector<HTMLElement>(".bwh");
    const width = el.offsetWidth;
    if (hl && width > 0) {
      // The glow rides the unmasked wrapper so the sweep mask can't slice it.
      const glowTarget = el.querySelector<HTMLElement>(".bwo") || hl;
      const swipeLeadMs = durationMs * SWIPE_LEAD_RATIO;
      const swipeDurationMs = durationMs * SWIPE_DURATION_RATIO;
      // Box-left tracks the solid edge (edge − MASK_SOLID_WIDTHS): from just
      // left of the word at swipe start to a half-width past its end at swipe
      // end, matching the original's sweepPlans rest (SWEEP_REST). The
      // highlight box carries padding for the glow, so positions add it back
      // (mask-position resolves from the padded border box).
      const room = parseFloat(getComputedStyle(hl).paddingLeft) || 0;
      hl.style.width = `${width}px`;
      hl.style.maskSize = `${MASK_WIDTHS * width}px 100%`;
      (hl.style as any).webkitMaskSize = `${MASK_WIDTHS * width}px 100%`;
      const from = `${(SWIPE_START_FROM - MASK_SOLID_WIDTHS) * width + room}px 0`;
      const to = `${(SWIPE_START_TO - MASK_SOLID_WIDTHS) * width + room}px 0`;
      const swipe = hl.animate(
        [
          { maskPosition: from, webkitMaskPosition: from },
          { maskPosition: to, webkitMaskPosition: to },
        ],
        {
          duration: swipeDurationMs,
          easing: "linear",
          fill: "both",
        },
      );
      swipe.currentTime = elapsedMs + swipeLeadMs;
      anims.push(swipe);

      const glowDurationMs = Math.max(
        durationMs * GLOW_DURATION_RATIO,
        GLOW_MIN_MS,
      );
      const glow = glowTarget.animate(
        [
          { filter: `drop-shadow(0 0 ${GLOW_RADIUS_REM}rem ${GLOW_COLOR})` },
          { filter: `drop-shadow(0 0 0rem ${GLOW_COLOR})` },
        ],
        { duration: glowDurationMs, easing: "ease", fill: "none" },
      );
      glow.currentTime = elapsedMs;
      anims.push(glow);
    } else if (!hl) {
      // Word without a highlight copy (shouldn't happen): nothing to sweep.
    } else {
      // Zero-width (not laid out): retry on a later sync.
      return;
    }

    if (!reduced) {
      const wobble = el.animate(WOBBLE_KEYFRAMES, {
        duration: WOBBLE_MS,
        fill: "forwards",
      });
      wobble.currentTime = elapsedMs;
      anims.push(wobble);
    }

    const baseLetters = el.querySelectorAll<HTMLElement>(".bwt .bl");
    const hlLetters = el.querySelectorAll<HTMLElement>(".bwh .bl");
    const letterCount = baseLetters.length;
    if (letterCount > 0) {
      const swipeLeadMs = durationMs * SWIPE_LEAD_RATIO;
      const swipeDurationMs = durationMs * SWIPE_DURATION_RATIO;
      const waves = planLetterWave(
        letterCount,
        durationMs,
        swipeDurationMs,
        swipeLeadMs,
      );
      const keyframes = waveKeyframes(durationMs > LONG_WORD_MS);
      baseLetters.forEach((letter, index) => {
        const wave = waves[index];
        const float = letter.animate(keyframes, {
          duration: wave.durationMs,
          delay: wave.delayMs,
          fill: "forwards",
        });
        float.currentTime = elapsedMs;
        anims.push(float);
      });
      hlLetters.forEach((letter, index) => {
        const wave = waves[index];
        if (!wave) return;
        const float = letter.animate(keyframes, {
          duration: wave.durationMs,
          delay: wave.delayMs,
          fill: "forwards",
        });
        float.currentTime = elapsedMs;
        anims.push(float);
      });
    }

    entry.anims = anims;
    if (this.held) this.pause(entry);
  }

  private cancel(entry: WordEntry) {
    for (const animation of entry.anims) animation.cancel();
    entry.anims = [];
  }

  private pause(entry: WordEntry) {
    for (const animation of entry.anims)
      if (animation.playState === "running") animation.pause();
  }

  hold() {
    this.held = true;
    for (const entry of this.words.values()) this.pause(entry);
  }

  release() {
    this.held = false;
    for (const entry of this.words.values())
      for (const animation of entry.anims)
        if (animation.playState === "paused") animation.play();
  }

  destroy() {
    for (const entry of this.words.values()) this.cancel(entry);
    this.words.clear();
    this.root = null;
    this.layoutKey = "";
    this.held = false;
  }
}
