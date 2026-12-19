/*
 * AM lyric animation engine, ported 1:1 from am-lyrics
 * (https://github.com/binimum/am-lyrics), licensed under the Mozilla Public
 * License 2.0 (MPL-2.0). See public/NOTICES.txt for attribution.
 *
 * The wipe, word-rise and scheduling logic below mirrors AmLyrics.ts
 * (startWordWipe / linkContinuousWordWipes / updateNormalWordMotion /
 * updateSyllablesForLine) adapted to Cadenza's line/word data model:
 * one syllable per word, LTR only, no virtual words or transliterations.
 */
import {
  getMotionMetrics,
  getNormalWordFrames,
  NORMAL_WORD_SPRING_DURATION_MS,
} from "./LyricMotion";

const BASE_WIPE_GRADIENT_EM = 0.75;
const CJK_WIPE_GRADIENT_EM = 0.3;
const LONG_WORD_WIPE_EXTRA_EM = 0.45;
const WORD_WIPE_LOOKAHEAD_MS = 500;
const CONTINUOUS_WIPE_MAX_GAP_MS = 50;
const SEEK_THRESHOLD_MS = 500;
const SEEK_BACK_THRESHOLD_MS = 32;

const supportsMaskedWipes =
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("mask-image", "linear-gradient(#000, transparent)") &&
  typeof KeyframeEffect !== "undefined" &&
  "pseudoElement" in KeyframeEffect.prototype;

const prefersReducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getAnimationAnchorTime(): number | null {
  const timelineTime = document.timeline?.currentTime;
  if (typeof timelineTime !== "number") return null;
  const now = performance.now();
  return now > timelineTime && now - timelineTime < 10000
    ? now
    : timelineTime;
}

interface GraphemeSegmenterLike {
  segment(text: string): Iterable<{ segment: string }>;
}
type SegmenterCtor = new (
  locales?: string | string[],
  options?: { granularity?: string },
) => GraphemeSegmenterLike;

let graphemeSegmenter: GraphemeSegmenterLike | null = null;
try {
  const Ctor = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  graphemeSegmenter = Ctor
    ? new Ctor(undefined, { granularity: "grapheme" })
    : null;
} catch {
  graphemeSegmenter = null;
}

function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(
      graphemeSegmenter.segment(text),
      (item: { segment: string }) => item.segment,
    );
  }
  const segments: string[] = [];
  const codePoints = Array.from(text);
  for (let i = 0; i < codePoints.length; i += 1) {
    const ch = codePoints[i];
    const prev = segments[segments.length - 1];
    if (
      prev &&
      (/^\p{M}$/u.test(ch) ||
        ch === "\u200C" ||
        ch === "\u200D" ||
        (ch >= "\uFE00" && ch <= "\uFE0F") ||
        prev.endsWith("\u200D"))
    ) {
      segments[segments.length - 1] += ch;
    } else {
      segments.push(ch);
    }
  }
  return segments;
}

function getWipeGradientEm(charCount: number, cjk = false): number {
  if (cjk) return CJK_WIPE_GRADIENT_EM;
  const extra =
    clamp((charCount - 6) / 10, 0, 1) * LONG_WORD_WIPE_EXTRA_EM;
  return BASE_WIPE_GRADIENT_EM + extra;
}

function applyWipeShape(
  element: HTMLElement,
  charCount: number,
  cjk = false,
): void {
  const width = getWipeGradientEm(charCount, cjk);
  element.style.setProperty("--wipe-gradient-width", `${width.toFixed(3)}em`);
  element.style.setProperty(
    "--wipe-gradient-half",
    `${(width / 2).toFixed(3)}em`,
  );
}

function setWordWipePosition(element: HTMLElement, position: string): void {
  if (!supportsMaskedWipes) element.style.setProperty("background-position", position);
  element.style.setProperty("--word-wipe-position", position);
}

interface WipeFragment {
  element: HTMLElement;
  width: number;
  offset: number;
  fontSize: number;
  padding: number;
}

interface WipeSegment {
  start: number;
  end: number;
  width: number;
}

interface WordWipe {
  words: HTMLElement[];
  syllables: HTMLElement[];
  fragments: WipeFragment[];
  segments: WipeSegment[];
  width: number;
  count: number;
  cjk: boolean;
  fontSize: number;
  feather: number;
  start: number;
  end: number;
  visualEnd: number;
  animations: Animation[];
  epoch: number;
  prepared: boolean;
  settled: boolean;
  startTip?: number;
  endTip?: number;
  preTipStart?: number;
  preTipEnd?: number;
  tailStart?: number;
}

interface WordState {
  el: HTMLElement;
  start: number;
  end: number;
  wipe: WordWipe | null;
  riseAnim: Animation | null;
  riseSettled: boolean;
  rise: number;
  started: boolean;
}

interface LineState {
  words: WordState[];
  signature: string;
}

function buildWordWipe(
  element: HTMLElement,
  startMs: number,
  endMs: number,
): WordWipe | null {
  const style = getComputedStyle(element);
  const fontSize = Number.parseFloat(style.fontSize);
  const width = Number.parseFloat(style.width);
  if (!Number.isFinite(fontSize) || fontSize <= 0) return null;
  if (!Number.isFinite(width) || width <= 0) return null;
  const padding = Math.max(
    Number.parseFloat(style.paddingLeft) || 0,
    Number.parseFloat(style.paddingRight) || 0,
  );
  const text = element.textContent || "";
  const count = segmentGraphemes(text.replace(/\s/g, "")).length;
  const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(
    text,
  );
  const feather = fontSize * getWipeGradientEm(count, cjk);
  const wipe: WordWipe = {
    words: [element],
    syllables: [element],
    fragments: [{ element, width, offset: 0, fontSize, padding }],
    segments: [{ start: startMs, end: endMs, width }],
    width,
    count,
    cjk,
    fontSize,
    feather,
    start: startMs,
    end: endMs,
    visualEnd: endMs,
    animations: [],
    epoch: startMs,
    prepared: false,
    settled: false,
  };
  return wipe;
}

// Port of AmLyrics.linkContinuousWordWipes: keep one moving edge across
// adjacent words of the same line so the light does not reset at word gaps.
function linkContinuousWordWipes(wipes: WordWipe[]): void {
  const n = wipes.length;
  if (n < 2) return;

  const geom = wipes.map((wipe) => {
    const firstEl = wipe.words[0];
    const lastEl = wipe.words[wipe.words.length - 1];
    return {
      firstRect: firstEl.getBoundingClientRect(),
      lastRect: lastEl.getBoundingClientRect(),
    };
  });

  const chainedNext = new Array<boolean>(n).fill(false);
  const spaceGapNext = new Array<number>(n).fill(0);
  const factor = new Array<number>(n).fill(1);

  for (let i = 0; i < n - 1; i += 1) {
    const a = wipes[i];
    const b = wipes[i + 1];
    const ga = geom[i];
    const gb = geom[i + 1];
    const gapMs = b.start - a.end;
    if (
      ga.lastRect.width > 0 &&
      gb.firstRect.width > 0 &&
      gapMs >= 0 &&
      gapMs <= CONTINUOUS_WIPE_MAX_GAP_MS
    ) {
      const lineTol = Math.max(a.fontSize, b.fontSize) * 0.6;
      if (Math.abs(gb.firstRect.top - ga.lastRect.top) <= lineTol) {
        const spaceGap = gb.firstRect.left - ga.lastRect.right;
        if (
          spaceGap >= -2 &&
          spaceGap <= Math.max(a.fontSize, b.fontSize) * 1.5
        ) {
          chainedNext[i] = true;
          spaceGapNext[i] = spaceGap;
          if (a.count <= 2) factor[i] = 0.5;
          else if (segmentGraphemes((b.syllables[0].textContent || "").replace(/\s/g, "")).length < 3)
            factor[i] = 0.25;
          else factor[i] = 0.12;
        }
      }
    }
  }

  const startTip = new Array<number>(n);
  const endTip = new Array<number>(n);
  const speed = new Array<number>(n);

  for (let i = 0; i < n; i += 1) {
    const w = wipes[i];
    const pad = w.fragments[0]?.padding ?? 0;
    endTip[i] = chainedNext[i]
      ? w.width + w.feather * factor[i]
      : w.width + w.feather;
    if (i > 0 && chainedNext[i - 1]) {
      const prev = wipes[i - 1];
      const rawStart = prev.feather * factor[i - 1] - spaceGapNext[i - 1];
      startTip[i] = Math.max(
        -w.feather - pad,
        Math.min(rawStart, w.feather * 0.18, endTip[i] - 1),
      );
    } else {
      startTip[i] = -pad;
    }
    speed[i] = Math.max(
      0.02,
      (endTip[i] - startTip[i]) / Math.max(1, w.end - w.start),
    );
  }

  for (let i = 0; i < n; i += 1) {
    const wipe = wipes[i];
    const pad = wipe.fragments[0]?.padding ?? 0;
    wipe.startTip = startTip[i];
    wipe.endTip = endTip[i];
    if (i > 0 && chainedNext[i - 1] && startTip[i] > -pad) {
      const prev = wipes[i - 1];
      const leadMs = Math.min(
        prev.end - prev.start,
        (startTip[i] + pad) / speed[i - 1],
      );
      wipe.preTipStart = prev.end - leadMs;
      wipe.preTipEnd = prev.end;
      wipe.epoch = wipe.preTipStart;
    } else {
      wipe.preTipStart = undefined;
      wipe.preTipEnd = undefined;
      wipe.epoch = wipe.start;
    }
    if (chainedNext[i]) {
      const next = wipes[i + 1];
      const tailDist = Math.max(0, wipe.width + wipe.feather - endTip[i]);
      const tailDur = Math.min(
        250,
        Math.max(16, tailDist / Math.max(0.05, speed[i + 1])),
      );
      wipe.tailStart = next.start;
      wipe.visualEnd = next.start + tailDur;
    } else {
      wipe.tailStart = undefined;
      wipe.visualEnd = wipe.end;
    }
  }
}

function startWordWipe(
  wipe: WordWipe,
  time: number,
  epoch = wipe.epoch,
  restore = false,
  launchQueue?: Array<() => void>,
): void {
  if (wipe.animations.length) {
    if (restore) {
      for (const animation of wipe.animations) {
        if (animation.playState !== "idle") continue;
        const effect = animation.effect as KeyframeEffect | null;
        const target = effect?.target;
        const fragment = wipe.fragments.find((item) => item.element === target);
        if (target instanceof HTMLElement && fragment) {
          target.classList.remove("wipe-complete");
          const feather =
            fragment.fontSize *
            Number.parseFloat(
              target.style.getPropertyValue("--wipe-gradient-width"),
            );
          setWordWipePosition(
            target,
            `${(-wipe.width - feather - fragment.padding) / fragment.fontSize}em 50%`,
          );
        }
        animation.play();
        animation.currentTime = Math.min(
          time - wipe.epoch,
          Number(animation.effect?.getComputedTiming().endTime),
        );
      }
      wipe.settled = false;
    }
    return;
  }
  if (wipe.prepared && !restore) return;
  if (wipe.settled && !restore) return;
  const startEpoch = Math.min(epoch, wipe.start);
  const totalEnd = Math.max(wipe.visualEnd, wipe.end);
  const duration = Math.max(1, totalEnd - startEpoch);
  const pad = wipe.fragments[0]?.padding ?? 0;
  const resolvedStartTip = wipe.startTip ?? -pad;
  const resolvedEndTip = wipe.endTip ?? wipe.width + wipe.feather;
  const fullEndTip = wipe.width + wipe.feather;
  const tipStops: Array<{ offset: number; tip: number }> = [];
  if (wipe.preTipStart !== undefined && startEpoch < wipe.start) {
    tipStops.push({ offset: 0, tip: -pad });
    if (wipe.preTipEnd !== undefined && wipe.preTipEnd < wipe.start) {
      tipStops.push({
        offset: (wipe.preTipEnd - startEpoch) / duration,
        tip: resolvedStartTip,
      });
    }
  }
  tipStops.push({
    offset: (wipe.start - startEpoch) / duration,
    tip: resolvedStartTip,
  });
  let previousEnd = wipe.start;
  let progress = 0;
  for (const segment of wipe.segments) {
    const start = clamp(segment.start, previousEnd, wipe.end);
    const end = clamp(segment.end, start, wipe.end);
    if (start > previousEnd) {
      tipStops.push({
        offset: (start - startEpoch) / duration,
        tip:
          resolvedStartTip +
          (resolvedEndTip - resolvedStartTip) * (progress / wipe.width),
      });
    }
    progress += segment.width;
    tipStops.push({
      offset: (end - startEpoch) / duration,
      tip:
        resolvedStartTip +
        (resolvedEndTip - resolvedStartTip) * (progress / wipe.width),
    });
    previousEnd = end;
  }
  if (totalEnd > wipe.end) {
    if (wipe.tailStart !== undefined && wipe.tailStart > wipe.end) {
      tipStops.push({
        offset: (wipe.tailStart - startEpoch) / duration,
        tip: resolvedEndTip,
      });
    }
    tipStops.push({ offset: 1, tip: fullEndTip });
  } else {
    tipStops.push({ offset: 1, tip: fullEndTip });
  }
  wipe.epoch = startEpoch;
  wipe.prepared = true;
  wipe.settled = false;
  wipe.words.forEach((wordElement) => wordElement.classList.add("word-wiping"));
  wipe.syllables.forEach((target) => {
    target.style.animation = "none";
  });

  // Phase 1: batch every DOM/class/style mutation before animate().
  const toAnimate: Array<{
    element: HTMLElement;
    paintFrames: Array<Record<string, string | number>>;
    options: Record<string, unknown>;
    elapsed: number;
    finalPosition: string;
  }> = [];
  for (const { element, width, offset, fontSize, padding } of wipe.fragments) {
    applyWipeShape(element, wipe.count, wipe.cjk);
    const wordWidthEm = wipe.width / fontSize;
    element.style.setProperty("--word-wipe-width", `${wordWidthEm}em`);
    if (!supportsMaskedWipes) {
      element.style.backgroundColor =
        "var(--word-inactive-color, #ffffff65)";
      element.style.backgroundSize = `calc(${wordWidthEm}em + var(--wipe-gradient-width, 0.75em)) 100%`;
    }
    element.style.animation = "none";
    element.classList.remove("wipe-complete");
    element.classList.add("shared-word-wipe");
    element.classList.toggle("masked-word-wipe", supportsMaskedWipes);
    if (supportsMaskedWipes)
      element.setAttribute("data-wipe-text", element.textContent || "");
    const feather =
      fontSize *
      Number.parseFloat(
        element.style.getPropertyValue("--wipe-gradient-width"),
      );
    const lower = offset - feather - padding;
    const upper = offset + width + padding;
    const positions = tipStops.map((stop) => ({
      offset: stop.offset,
      edge: stop.tip - feather,
    }));
    const samples: typeof positions = [];
    positions.forEach((stop, index) => {
      const previous = positions[index - 1];
      if (previous && stop.edge > previous.edge) {
        for (const edge of [lower, upper]) {
          if (edge > previous.edge && edge < stop.edge)
            samples.push({
              offset:
                previous.offset +
                ((edge - previous.edge) / (stop.edge - previous.edge)) *
                  (stop.offset - previous.offset),
              edge,
            });
        }
      }
      samples.push(stop);
    });
    const frames = samples.map((stop) => {
      const edge = clamp(stop.edge, lower, upper);
      const x = -offset - wipe.width + edge;
      return {
        offset: stop.offset,
        backgroundPosition: `${x / fontSize}em 50%`,
      };
    });
    const finalPosition = frames[frames.length - 1].backgroundPosition;
    const unlitPosition = `${(-wipe.width - feather - padding) / fontSize}em 50%`;
    setWordWipePosition(element, unlitPosition);
    if (time >= totalEnd && !restore) {
      setWordWipePosition(element, finalPosition);
      element.classList.add("wipe-complete");
      // eslint-disable-next-line no-continue
      continue;
    }
    let first = 0;
    let last = frames.length - 1;
    while (
      first < last &&
      frames[first].backgroundPosition === frames[first + 1].backgroundPosition
    )
      first += 1;
    while (
      last > first &&
      frames[last].backgroundPosition === frames[last - 1].backgroundPosition
    )
      last -= 1;
    if (first === last) {
      setWordWipePosition(element, finalPosition);
      element.classList.add("wipe-complete");
      // eslint-disable-next-line no-continue
      continue;
    }
    const from = frames[first].offset;
    const range = frames[last].offset - from;
    const localFrames =
      range > 0
        ? frames.slice(first, last + 1).map((frame) => ({
            ...frame,
            offset: (frame.offset - from) / range,
          }))
        : frames;
    const paintFrames: Array<Record<string, string | number>> =
      supportsMaskedWipes
        ? localFrames.map((frame) => ({
            offset: frame.offset,
            maskPosition: frame.backgroundPosition,
            webkitMaskPosition: frame.backgroundPosition,
          }))
        : localFrames;
    const options: Record<string, unknown> = {
      delay: range > 0 ? from * duration : 0,
      duration: range > 0 ? range * duration : duration,
      easing: "linear",
      fill: "forwards",
      ...(supportsMaskedWipes ? { pseudoElement: "::before" } : {}),
    };
    const elapsed = Math.min(
      time - startEpoch,
      range > 0 ? frames[last].offset * duration : duration,
    );
    toAnimate.push({
      element,
      paintFrames,
      options,
      elapsed,
      finalPosition,
    });
  }

  if (!toAnimate.length) {
    wipe.settled = true;
    return;
  }

  // Phase 2: launch every fragment animation together.
  const launch = () => {
    if (!wipe.prepared || wipe.animations.length) return;
    const timelineTime = getAnimationAnchorTime();
    const hasTimeline = typeof timelineTime === "number";
    for (const {
      element,
      paintFrames,
      options,
      elapsed,
      finalPosition,
    } of toAnimate) {
      const animation = element.animate(paintFrames, options);
      animation.currentTime = elapsed;
      if (hasTimeline) animation.startTime = timelineTime - elapsed;
      wipe.animations.push(animation);
      animation.onfinish = () => {
        if (
          !wipe.prepared ||
          !wipe.animations.includes(animation) ||
          animation.playState !== "finished"
        )
          return;
        setWordWipePosition(element, finalPosition);
        element.classList.add("wipe-complete");
        animation.cancel();
        wipe.settled = wipe.animations.every(
          (effect) => effect.playState === "idle",
        );
      };
    }
  };
  if (launchQueue) launchQueue.push(launch);
  else launch();
}

function clearWordWipe(wipe: WordWipe): void {
  if (!wipe.prepared) return;
  wipe.animations.forEach((animation) => animation.cancel());
  wipe.animations = [];
  wipe.prepared = false;
  wipe.settled = false;
  wipe.words.forEach((wordElement) =>
    wordElement.classList.remove("word-wiping"),
  );
  wipe.fragments.forEach(({ element }) => {
    element.classList.remove(
      "shared-word-wipe",
      "masked-word-wipe",
      "wipe-complete",
    );
    element.removeAttribute("data-wipe-text");
    element.style.removeProperty("--word-wipe-position");
    element.style.removeProperty("--wipe-gradient-width");
    element.style.removeProperty("--wipe-gradient-half");
    element.style.removeProperty("--word-wipe-width");
    element.style.removeProperty("background-color");
    element.style.removeProperty("background-size");
    element.style.removeProperty("background-position");
    element.style.removeProperty("animation");
  });
}

function seekWordWipe(wipe: WordWipe, timeMs: number): void {
  if (!wipe.prepared) return;
  if (timeMs >= wipe.visualEnd) {
    // Jump every fragment to its final lit pose (onfinish installs the pose).
    for (const animation of wipe.animations) {
      const end = Number(animation.effect?.getComputedTiming().endTime);
      if (animation.playState === "idle") animation.play();
      if (Number.isFinite(end)) animation.currentTime = end;
    }
    return;
  }
  if (timeMs < wipe.start) {
    clearWordWipe(wipe);
    return;
  }
  if (!wipe.animations.length) {
    // Parked by the terminal branch (past-end prep creates no animation), so
    // there is nothing to revive here: un-park and let the regular prep pass
    // rebuild the sweep at the current time. Without this, a backward seek
    // into [start, visualEnd) leaves wipe-complete stuck on an unsung word.
    wipe.prepared = false;
    wipe.settled = false;
    return;
  }
  for (const animation of wipe.animations) {
    const end = Number(animation.effect?.getComputedTiming().endTime);
    const elapsed = clamp(timeMs - wipe.epoch, 0, end);
    if (animation.playState === "idle") {
      // Revive a finished+cancelled fragment: back to unlit, then jump.
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target instanceof HTMLElement) {
        target.classList.remove("wipe-complete");
        const fontSize =
          Number.parseFloat(getComputedStyle(target).fontSize) || 16;
        setWordWipePosition(
          target,
          `${(-wipe.width - wipe.feather) / fontSize}em 50%`,
        );
      }
      animation.play();
    } else if (animation.playState === "finished") {
      animation.play();
    }
    animation.currentTime = elapsed;
  }
  wipe.settled = false;
}

export class AmMotionController {
  private root: HTMLElement | null = null;
  private lines = new Map<HTMLElement, LineState>();
  private lastTimeMs = Number.NEGATIVE_INFINITY;
  private layoutKey = "";

  destroy(): void {
    for (const [, state] of this.lines) this.teardownLine(state);
    this.lines.clear();
    this.root = null;
    this.lastTimeMs = Number.NEGATIVE_INFINITY;
    this.layoutKey = "";
  }

  /** Freeze every tracked animation while playback is paused. */
  hold(): void {
    for (const [, state] of this.lines)
      for (const word of state.words) {
        for (const animation of word.wipe?.animations || [])
          if (animation.playState === "running") animation.pause();
        if (word.riseAnim?.playState === "running") word.riseAnim.pause();
      }
  }

  /** Resume animations frozen by hold(); sync() re-anchors on the next tick. */
  release(): void {
    for (const [, state] of this.lines)
      for (const word of state.words) {
        for (const animation of word.wipe?.animations || [])
          if (animation.playState === "paused") animation.play();
        if (word.riseAnim?.playState === "paused") word.riseAnim.play();
      }
  }

  sync(
    root: HTMLElement,
    onIndices: number[],
    timeMs: number,
    layoutKey: string,
  ): void {
    if (this.root !== root) {
      this.destroy();
      this.root = root;
    }
    if (layoutKey !== this.layoutKey) {
      for (const [, state] of this.lines) this.teardownLine(state);
      this.lines.clear();
      this.layoutKey = layoutKey;
    }
    const previous = this.lastTimeMs;
    const isSeek =
      previous !== Number.NEGATIVE_INFINITY &&
      (timeMs < previous - SEEK_BACK_THRESHOLD_MS ||
        timeMs - previous > SEEK_THRESHOLD_MS);
    this.lastTimeMs = timeMs;

    const onSet = new Set(onIndices);
    // Retire lines that left the active set.
    for (const [lineEl, state] of this.lines) {
      if (!onSet.has(this.indexOf(lineEl, root)) || !lineEl.isConnected) {
        this.teardownLine(state);
        this.lines.delete(lineEl);
      }
    }

    const launchQueue: Array<() => void> = [];
    for (const index of onSet) {
      const lineEl = root.children[index] as HTMLElement | undefined;
      if (!lineEl || !(lineEl instanceof HTMLElement)) continue;
      let state = this.lines.get(lineEl);
      const signature = this.lineSignature(lineEl);
      if (state && state.signature !== signature) {
        this.teardownLine(state);
        this.lines.delete(lineEl);
        state = undefined;
      }
      if (!state) {
        state = this.buildLineState(lineEl, signature);
        this.lines.set(lineEl, state);
      }
      this.syncLine(state, timeMs, isSeek, launchQueue);
    }
    for (const launch of launchQueue) launch();
  }

  private indexOf(lineEl: HTMLElement, root: HTMLElement): number {
    return Array.prototype.indexOf.call(root.children, lineEl);
  }

  private lineSignature(lineEl: HTMLElement): string {
    const parts: string[] = [];
    const words = lineEl.querySelectorAll<HTMLElement>(".amword");
    for (const word of words)
      parts.push(word.dataset.t || "", word.dataset.e || "");
    return parts.join(",");
  }

  private buildLineState(lineEl: HTMLElement, signature: string): LineState {
    const wordEls = Array.from(lineEl.querySelectorAll<HTMLElement>(".amword"));
    const words: WordState[] = [];
    const wipes: WordWipe[] = [];
    for (const el of wordEls) {
      const start = Number.parseFloat(el.dataset.t || "");
      const end = Number.parseFloat(el.dataset.e || "");
      const rise = getMotionMetrics(el).rise;
      const state: WordState = {
        el,
        start: Number.isFinite(start) ? start * 1000 : Number.NaN,
        end: Number.isFinite(end) ? end * 1000 : Number.NaN,
        wipe: null,
        riseAnim: null,
        riseSettled: false,
        rise,
        started: false,
      };
      if (
        Number.isFinite(state.start) &&
        Number.isFinite(state.end) &&
        state.end > state.start
      ) {
        state.wipe = buildWordWipe(el, state.start, state.end);
        if (state.wipe) wipes.push(state.wipe);
      }
      words.push(state);
    }
    // Measure + link every wipe of the line in one layout pass.
    linkContinuousWordWipes(wipes);
    return { words, signature };
  }

  private syncLine(
    state: LineState,
    timeMs: number,
    isSeek: boolean,
    launchQueue: Array<() => void>,
  ): void {
    // Phase 0: all reads happen before any class/style mutation.
    const toPrep: WordState[] = [];
    for (const word of state.words) {
      if (isSeek && word.wipe) seekWordWipe(word.wipe, timeMs);
      const started = timeMs >= word.start;
      if (word.started !== started) {
        // deferred to write phase below
        toPrep.push(word);
      }
      if (
        word.wipe &&
        !word.wipe.prepared &&
        !word.wipe.settled &&
        timeMs >= word.wipe.epoch - WORD_WIPE_LOOKAHEAD_MS
      ) {
        toPrep.push(word);
      }
    }

    // Phase 1: batched writes.
    for (const word of state.words) {
      const started = timeMs >= word.start;
      if (word.started !== started) {
        word.el.classList.toggle("word-started", started);
        word.started = started;
      }
    }
    for (const word of toPrep) {
      if (
        word.wipe &&
        !word.wipe.prepared &&
        !word.wipe.settled &&
        timeMs >= word.wipe.epoch - WORD_WIPE_LOOKAHEAD_MS
      ) {
        startWordWipe(word.wipe, timeMs, word.wipe.epoch, false, launchQueue);
      }
    }
    // Word rise (spring) for every word of the line.
    for (const word of state.words) {
      this.syncWordRise(word, timeMs, isSeek, launchQueue);
    }
  }

  private syncWordRise(
    word: WordState,
    timeMs: number,
    isSeek: boolean,
    launchQueue: Array<() => void>,
  ): void {
    const elapsed = timeMs - word.start;
    if (elapsed < -WORD_WIPE_LOOKAHEAD_MS || prefersReducedMotion()) {
      this.clearWordRise(word);
      return;
    }
    if (word.riseSettled && elapsed >= NORMAL_WORD_SPRING_DURATION_MS - 200)
      return;
    if (elapsed >= NORMAL_WORD_SPRING_DURATION_MS) {
      word.riseAnim?.cancel();
      word.riseAnim = null;
      word.riseSettled = true;
      return;
    }
    if (!word.riseAnim) {
      const frames = getNormalWordFrames(word.rise);
      const launch = () => {
        if (word.riseAnim) return;
        const timelineTime = getAnimationAnchorTime();
        const hasTimeline = typeof timelineTime === "number";
        const animation = word.el.animate(frames, {
          duration: NORMAL_WORD_SPRING_DURATION_MS,
          easing: "linear",
          fill: "both",
        });
        animation.currentTime = elapsed;
        if (hasTimeline) animation.startTime = timelineTime - elapsed;
        animation.onfinish = () => {
          if (word.riseAnim !== animation) return;
          animation.cancel();
          word.riseAnim = null;
          word.riseSettled = true;
        };
        word.riseAnim = animation;
        word.riseSettled = false;
      };
      launchQueue.push(launch);
    } else {
      const anim = word.riseAnim;
      const current = Number(anim.currentTime || 0);
      if (isSeek || elapsed - current > 200) {
        anim.currentTime = elapsed;
        if (anim.playState === "finished") anim.play();
      }
    }
  }

  private clearWordRise(word: WordState): void {
    word.riseAnim?.cancel();
    word.riseAnim = null;
    word.riseSettled = false;
  }

  private teardownLine(state: LineState): void {
    for (const word of state.words) {
      this.clearWordRise(word);
      if (word.wipe) clearWordWipe(word.wipe);
      word.el.classList.remove("word-started");
      word.started = false;
    }
  }
}
