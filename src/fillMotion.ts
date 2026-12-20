// Karaoke line-fill for Fill mode: a port of music-lyric-player's
// MaskAnimation (github.com/music-lyric/music-lyric-player-web, MIT).
//
// Each word carries a normal-coloured copy and an active-coloured copy. The
// active copy wears a mask whose feathered edge sweeps left to right across
// the word exactly while the line's wipe front crosses it — pausing in the
// gaps between words and advancing as they sing — so the line fills like a
// classic karaoke display. The keyframe envelope (pause/move progress,
// per-word cursor with boundary splits) follows the original's generate().

const FEATHER_NORMAL = 0.5;
const FEATHER_FIRST = 1.5;
const FEATHER_LAST = 0.5;

interface FillState {
  anims: Animation[];
  /** Expected currentTime at build time, to detect drift/seeks. */
  built: number;
}

const clamp = (v: number, lo: number, hi: number) =>
  v < lo ? lo : v > hi ? hi : v;

export class FillMotionController {
  private words = new Map<HTMLElement, FillState>();
  private root: HTMLElement | null = null;
  private layoutKey = "";
  private held = false;

  /** Called after every Verse render while Fill mode is active. */
  sync(root: HTMLElement, timeMs: number, layoutKey: string): void {
    if (this.root !== root || this.layoutKey !== layoutKey) {
      for (const state of this.words.values()) this.cancel(state);
      this.words.clear();
      this.root = root;
      this.layoutKey = layoutKey;
    }
    const els = root.querySelectorAll<HTMLElement>(".fw");
    for (const el of [...this.words.keys()])
      if (!el.isConnected) {
        this.cancel(this.words.get(el)!);
        this.words.delete(el);
      }

    for (const el of els) {
      let state = this.words.get(el);
      if (!state) {
        state = { anims: [], built: NaN };
        this.words.set(el, state);
      }
      const line = el.closest<HTMLElement>(".line");
      const lineT = Number(line?.dataset.lt ?? el.dataset.t) * 1000;
      const lineE = Number(line?.dataset.le ?? el.dataset.e) * 1000;
      const elapsed = timeMs - lineT;
      // The animation fills past its end, so reads clamp at lineDur: expect the
      // same clamp or the drift check would rebuild forever (Braccato bug).
      const expected = Math.min(elapsed, Math.max(1, lineE - lineT));
      const actual = state.anims[0]?.currentTime;
      if (
        !state.anims.length ||
        (typeof actual === "number" && Math.abs(actual - expected) > 150) ||
        (typeof actual !== "number" && !Number.isNaN(state.built))
      )
        this.build(state, el, timeMs);
      if (this.held) this.pause(state);
    }
  }

  /**
   * Builds one word's mask animation from its line's wipe envelope: word
   * widths, prefix sums and the pause/move progress table come from the whole
   * line, exactly as the original's MaskAnimationHost.generate() computes
   * them.
   */
  private build(state: FillState, el: HTMLElement, timeMs: number): void {
    this.cancel(state);
    const line = el.closest<HTMLElement>(".line");
    const lineT = Number(line?.dataset.lt ?? el.dataset.t) * 1000;
    const lineE = Number(line?.dataset.le ?? el.dataset.e) * 1000;
    const lineDur = Math.max(1, lineE - lineT);
    const words = Array.from(
      line?.querySelectorAll<HTMLElement>(".fw") ?? [el],
    );
    const n = words.length;
    const starts = new Float64Array(n);
    const durs = new Float64Array(n);
    const widths = new Float64Array(n);
    const heights = new Float64Array(n);
    const front = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const w = words[i];
      starts[i] = Number(w.dataset.t) * 1000 - lineT;
      durs[i] = Math.max(0, (Number(w.dataset.e) - Number(w.dataset.t)) * 1000);
      widths[i] = w.offsetWidth;
      heights[i] = w.offsetHeight;
      front[i + 1] = front[i] + widths[i];
    }

    // Timing-only progress: for each word, the normalized offsets at which its
    // leading pause ends and at which it finishes singing (the original's
    // precompute block).
    const pauseP = new Float64Array(n);
    const moveP = new Float64Array(n);
    const hasPause = new Uint8Array(n);
    const hasMove = new Uint8Array(n);
    {
      let progress = 0;
      let offset = 0;
      const inv = 1 / lineDur;
      for (let i = 0; i < n; i++) {
        const gap = starts[i] - offset;
        if (gap > 0) {
          progress += gap * inv;
          pauseP[i] = clamp(progress, 0, 1);
          hasPause[i] = 1;
        } else hasPause[i] = 0;
        offset = starts[i];
        if (durs[i] > 0) {
          progress += durs[i] * inv;
          moveP[i] = clamp(progress, 0, 1);
          hasMove[i] = 1;
        } else hasMove[i] = 0;
        offset += durs[i];
      }
    }

    const index = words.indexOf(el);
    const wordW = widths[index];
    if (wordW <= 0) return; // Not laid out yet; a later sync retries.
    const lastIndex = n - 1;
    const widthFade = heights[index] * FEATHER_NORMAL;
    const widthFront = front[index] + widthFade;

    // Mask geometry in ratios of the word box: the mask is wider than the
    // word so sliding never exposes the gradient's hard edge.
    const widthRatio = widthFade / wordW;
    const widthSize = 2 + widthRatio;
    const widthInTotal = widthRatio / widthSize;
    const leftPos = (1 - widthInTotal) / 2;
    const maskImage = `linear-gradient(to right, rgba(0,0,0,1) ${
      leftPos * 100
    }%, rgba(0,0,0,0) ${(leftPos + widthInTotal) * 100}%)`;
    const maskSize = `${widthSize * 100}% 100%`;

    const positionMin = -(wordW + widthFade);
    const positionMinPx = `${positionMin}px 0`;
    let cursor = -widthFront - wordW - widthFade;
    let prevCursor = cursor;
    let prevProgress = 0;
    const initial = clamp(cursor, positionMin, 0);
    const frames: Keyframe[] = [
      { maskPosition: `${initial}px 0`, webkitMaskPosition: `${initial}px 0` },
    ];
    for (let i = 0; i < n; i++) {
      if (hasPause[i]) {
        prevProgress = pauseP[i];
        const at = `${clamp(cursor, positionMin, 0)}px 0`;
        frames.push({
          offset: prevProgress,
          maskPosition: at,
          webkitMaskPosition: at,
        });
      }
      cursor += widths[i];
      if (i === 0) cursor += widthFade * FEATHER_FIRST;
      if (i === lastIndex) cursor += widthFade * FEATHER_LAST;
      if (hasMove[i]) {
        const target = moveP[i];
        const dt = target - prevProgress;
        const dx = cursor - prevCursor;
        // Split the segment where the cursor crosses the visible range so the
        // clamp never forms a timing kink.
        if (dx !== 0 && dt > 0) {
          const rate = dt / dx;
          if (prevCursor < positionMin && cursor > positionMin) {
            const at = positionMinPx;
            const off = prevProgress + (positionMin - prevCursor) * rate;
            frames.push({ offset: off, maskPosition: at, webkitMaskPosition: at });
          }
          if (prevCursor < 0 && cursor > 0) {
            const at = "0px 0";
            const off = prevProgress - prevCursor * rate;
            frames.push({ offset: off, maskPosition: at, webkitMaskPosition: at });
          }
        }
        prevCursor = cursor;
        prevProgress = target;
        const at = `${clamp(cursor, positionMin, 0)}px 0`;
        frames.push({
          offset: target,
          maskPosition: at,
          webkitMaskPosition: at,
        });
      } else prevCursor = cursor;
    }

    // The mask belongs on the active-coloured overlay only — masking the
    // whole .fw would swallow the dim base copy too. Static mask chrome
    // rides on the overlay; only the position keyframes animate. No-repeat
    // keeps the feathered edge exact at both ends.
    const overlay = el.querySelector<HTMLElement>(".fwa");
    if (!overlay) return;
    overlay.style.maskImage = maskImage;
    overlay.style.webkitMaskImage = maskImage;
    overlay.style.maskSize = maskSize;
    overlay.style.webkitMaskSize = maskSize;
    overlay.style.maskRepeat = "no-repeat";
    overlay.style.webkitMaskRepeat = "no-repeat";

    const anim = overlay.animate(frames, {
      duration: lineDur,
      easing: "linear",
      fill: "both",
    });
    anim.currentTime = timeMs - lineT;
    state.anims = [anim];
    state.built = timeMs - lineT;
  }

  // (state.built records the build-time elapsed for NaN-actual fallbacks.)

  private cancel(state: FillState) {
    for (const a of state.anims) a.cancel();
    state.anims = [];
  }

  private pause(state: FillState) {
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
