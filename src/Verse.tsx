import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import {
  AudioLines,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  FilePenLine,
} from "lucide-react";
import { romanize, type Line } from "./lyrics";
import { AmMotionController } from "./amMotion";
import { SpicyMotionController } from "./spicyMotion";
import { BraccatoMotionController } from "./braccatoMotion";
import { FillMotionController } from "./fillMotion";
import { EmphasizeMotionController } from "./emphasizeMotion";
import { Glass } from "@samasante/liquid-glass";
const explicit = /\b(fuck\w*|shit\w*|bitch\w*|asshole|cunt|bastard|dick)\b/i;
export function Verse({
  track,
  options: o,
  now,
  seek,
  open,
  expanded,
  expand,
  playing,
}: any) {
  let [free, manual] = useState(false),
    [roman, setRoman] = useState<string[]>([]),
    [warning, warn] = useState("");
  let box = useRef<HTMLDivElement>(null);
  let am = useRef<AmMotionController | null>(null);
  let sp = useRef<SpicyMotionController | null>(null);
  let bc = useRef<BraccatoMotionController | null>(null);
  let fl = useRef<FillMotionController | null>(null);
  let ez = useRef<EmphasizeMotionController | null>(null);
  let lines = useMemo<Line[]>(
    () => track.lines?.filter((l: Line) => o.backing || !l.bg) || [],
    [track.lines, o.backing],
  );
  let time = now + (track.offset || 0),
    active = -1;
  for (let i = 0; i < lines.length; i++)
    if (lines[i].t !== null && lines[i].t! <= time) active = i;
  let timed = lines[0]?.t != null;
  let onArr = lines.map((l, i) =>
    timed &&
    (i === active ||
      l.t === lines[active]?.t ||
      ((l.bg ||
        lines[active]?.bg ||
        (l.agent && l.agent !== lines[active]?.agent)) &&
        l.t! <= time &&
        time < l.e!)),
  );
  useEffect(() => {
    setRoman([]);
    warn("");
    if (o.roman === "Off" || !lines.length) return;
    let live = true;
    romanize(lines, o.roman)
      .then((r) => {
        if (live) setRoman(r);
      })
      .catch(() => {
        if (live) warn("Dictionary unavailable");
      });
    return () => {
      live = false;
    };
  }, [lines, o.roman]);
  useEffect(() => {
    manual(false);
    if (box.current) box.current.scrollTop = 0;
  }, [lines]);
  // AM lyric animation engine (ported from am-lyrics): sync after every
  // render so word wipes/springs track playback time and seeks. Layout effect
  // so freshly mounted words are posed before the browser paints (a passive
  // effect would flash the default styles for a frame).
  useLayoutEffect(() => {
    if (o.mode !== "AM" || !timed || !box.current) {
      am.current?.destroy();
      return;
    }
    if (!am.current) am.current = new AmMotionController();
    let onIdx: number[] = [];
    onArr.forEach((v, i) => {
      if (v) onIdx.push(i);
    });
    am.current.sync(
      box.current,
      onIdx,
      time * 1000,
      `${o.size}|${expanded}|${o.align}|${o.voices}`,
    );
    if (playing) am.current.release();
    else am.current.hold();
  });
  // Spicy word animation (ported from beautiful-lyrics): springs + gradient.
  useLayoutEffect(() => {
    if (o.mode !== "Spicy" || !timed || !box.current) {
      sp.current?.destroy();
      return;
    }
    if (!sp.current) sp.current = new SpicyMotionController();
    sp.current.sync(box.current, time * 1000);
    if (playing) sp.current.release();
    else sp.current.hold();
  });
  // Metro word animation (Braccato): masked swipe, glow, wobble, letter wave.
  useLayoutEffect(() => {
    if (o.mode !== "Metro" || !timed || !box.current) {
      bc.current?.destroy();
      return;
    }
    if (!bc.current) bc.current = new BraccatoMotionController();
    bc.current.sync(
      box.current,
      time * 1000,
      `${o.size}|${expanded}|${o.align}|${o.voices}`,
    );
    if (playing) bc.current.release();
    else bc.current.hold();
  });
  // Fill karaoke wipe (music-lyric-player port).
  useLayoutEffect(() => {
    if (o.mode !== "Fill" || !timed || !box.current) {
      fl.current?.destroy();
      return;
    }
    if (!fl.current) fl.current = new FillMotionController();
    fl.current.sync(
      box.current,
      time * 1000,
      `${o.size}|${expanded}|${o.align}|${o.voices}`,
    );
    if (playing) fl.current.release();
    else fl.current.hold();
  });
  // Emphasize per-character pop (music-lyric-player port).
  useLayoutEffect(() => {
    if (o.mode !== "Emphasize" || !timed || !box.current) {
      ez.current?.destroy();
      return;
    }
    if (!ez.current) ez.current = new EmphasizeMotionController();
    ez.current.sync(
      box.current,
      time * 1000,
      `${o.size}|${expanded}|${o.align}|${o.voices}`,
    );
    if (playing) ez.current.release();
    else ez.current.hold();
  });
  useEffect(
    () => () => {
      am.current?.destroy();
      am.current = null;
      sp.current?.destroy();
      sp.current = null;
      bc.current?.destroy();
      bc.current = null;
      fl.current?.destroy();
      fl.current = null;
      ez.current?.destroy();
      ez.current = null;
    },
    [],
  );
  useEffect(() => {
    let el = box.current;
    if (!el || free || !timed) return;
    let place = () => {
      let target = el.children[Math.max(0, active)] as HTMLElement;
      return target
        ? target.offsetTop +
            target.offsetHeight / 2 -
            el.clientHeight * 0.35
        : null;
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      let still = place();
      if (still != null) el.scrollTop = Math.max(0, still);
      return;
    }
    let raf = 0,
      alive = true,
      cur = el.scrollTop,
      vel = 0;
    const step = () => {
      if (!alive) return;
      let goal = place();
      if (goal == null) return;
      let d = goal - cur;
      if (Math.abs(d) < 0.4 && Math.abs(vel) < 0.4) {
        el.scrollTop = goal;
        return;
      }
      vel = (vel + d * 0.115) * 0.76;
      cur += vel;
      el.scrollTop = cur;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    let ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      cur = el.scrollTop;
      vel = 0;
      raf = requestAnimationFrame(step);
    });
    ro.observe(el);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [active, free, timed, o.size, expanded, roman]);
  const beat =
    playing && o.pulse && track.bpm
      ? 1 +
        0.027 *
          Math.exp(
            -7 *
              (((Math.max(0, now - (track.beat || 0)) * track.bpm) / 60) % 1),
          )
      : 1;
  return (
    <section className={"verse " + o.mode}>
      <div className="versehead">
        <h2 className="sr-only">Lyrics</h2>
        <span className="grabber" aria-hidden="true" />
        <Glass
          className="glassverse"
          style={{
            background: "rgba(255, 255, 255, 0.06)",
            borderRadius: 12,
            padding: "3px 4px",
          }}
        >
        <div className="verseactions">
          <button
            title="Find, edit or import lyrics"
            onClick={() => open("Lyrics")}
          >
            <FilePenLine />
          </button>
          <button
            title="Lyrics settings"
            onClick={() => open("Lyrics settings")}
          >
            <SlidersHorizontal />
          </button>
          <button
            title={expanded ? "Exit full lyrics" : "Expand lyrics"}
            onClick={expand}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
        </Glass>
      </div>
      {!lines.length ? (
        <div className="empty">
          <AudioLines size={36} />
          <h3>
            {track.source
              ? "Instrumental"
              : track.preview
                ? "Preview clip"
                : "No lyrics yet"}
          </h3>
          <p>
            {track.preview
              ? "Full-track sync is unavailable for excerpts."
              : "Find lyrics online, paste text or import a file."}
          </p>
          {!track.preview && (
            <button className="primary" onClick={() => open("Lyrics")}>
              Add lyrics
            </button>
          )}
        </div>
      ) : (
        <div
          className={"scroll " + (!timed ? "plain" : "")}
          ref={box}
          onWheel={() => manual(true)}
          onTouchMove={() => manual(true)}
          onKeyDown={(e) => {
            if (["PageDown", "PageUp", "ArrowUp", "ArrowDown"].includes(e.key))
              manual(true);
          }}
          style={{ "--text": o.size / 32 } as any}
        >
          {lines.map((l, i) => {
            let on = onArr[i];
            let dist = Math.abs(i - active),
              lit = !timed || on,
              op = lit ? 1 : dist <= 1 ? 0.52 : dist === 2 ? 0.38 : 0.28,
              blur = lit || dist === 0 ? 0 : dist === 1 ? 2.5 : dist === 2 ? 4.5 : 6.5;
            let align = l.align || o.align;
            let style: any = {
              textAlign: align,
              transformOrigin: align,
              transform: on && beat !== 1 ? `scale(${beat})` : undefined,
              opacity: op,
            };
            return (
              <button
                className={
                  "line " + (on ? "active " : "") + (l.bg ? "backing" : "")
                }
                style={style}
                key={i}
                data-lt={l.t ?? ""}
                data-le={l.e ?? ""}
                disabled={!timed}
                onClick={() => {
                  manual(false);
                  seek(l.t! - (track.offset || 0));
                }}
              >
                <span
                  className="lbody"
                  style={{
                    filter: blur
                      ? `blur(calc(var(--text) * ${blur}px))`
                      : undefined,
                  }}
                >
                    {o.voices && l.agent && <small>{l.agent} </small>}
                    {o.mode === "AM" && l.words.length
                      ? l.words.map((w, j) => {
                          let frac = Math.min(
                              1,
                              Math.max(
                                0,
                                (time - w.t) / Math.max(0.02, w.e! - w.t),
                              ),
                            ),
                            soft =
                              o.soften && w.e! - w.t > 1 && frac > 0 && frac < 1;
                          return (
                            <span
                              key={j}
                              className="amword"
                              data-t={w.t}
                              data-e={w.e ?? ""}
                              style={{
                                filter: soft ? "blur(.65px)" : undefined,
                                textDecoration:
                                  o.underline && explicit.test(w.text)
                                    ? "underline"
                                    : undefined,
                              }}
                            >
                              {w.text}
                            </span>
                          );
                        })
                      : o.mode === "Spicy" && on && l.words.length
                        ? l.words.map((w, j) => {
                            let frac = Math.min(
                                1,
                                Math.max(
                                  0,
                                  (time - w.t) / Math.max(0.02, w.e! - w.t),
                                ),
                              ),
                              soft =
                                o.soften && w.e! - w.t > 1 && frac > 0 && frac < 1;
                            return (
                              <span
                                key={j}
                                className="blw"
                                data-t={w.t}
                                data-e={w.e ?? ""}
                                style={{
                                  filter: soft ? "blur(.65px)" : undefined,
                                  textDecoration:
                                    o.underline && explicit.test(w.text)
                                      ? "underline"
                                      : undefined,
                                }}
                              >
                                {w.text}
                              </span>
                            );
                          })
                        : o.mode === "Metro" && on && l.words.length
                          ? l.words.map((w, j) => {
                              let frac = Math.min(
                                  1,
                                  Math.max(
                                    0,
                                    (time - w.t) / Math.max(0.02, w.e! - w.t),
                                  ),
                                ),
                                soft =
                                  o.soften &&
                                  w.e! - w.t > 1 &&
                                  frac > 0 &&
                                  frac < 1;
                              let letters = Array.from(w.text);
                              return (
                                <span
                                  key={j}
                                  className="bw"
                                  data-t={w.t}
                                  data-e={w.e ?? ""}
                                  style={{
                                    filter: soft ? "blur(.65px)" : undefined,
                                    textDecoration:
                                      o.underline && explicit.test(w.text)
                                        ? "underline"
                                        : undefined,
                                  }}
                                >
                                  <span className="bwt">
                                    {letters.map((c, i) => (
                                      <span className="bl" key={i}>
                                        {c}
                                      </span>
                                    ))}
                                  </span>
                                  <span className="bwo" aria-hidden="true">
                                    <span className="bwh">
                                      {letters.map((c, i) => (
                                        <span className="bl" key={i}>
                                          {c}
                                        </span>
                                      ))}
                                    </span>
                                  </span>
                                </span>
                              );
                            })
                          : o.mode === "Fill" && on && l.words.length
                            ? l.words.map((w, j) => {
                                let frac = Math.min(
                                    1,
                                    Math.max(
                                      0,
                                      (time - w.t) / Math.max(0.02, w.e! - w.t),
                                    ),
                                  ),
                                  soft =
                                    o.soften &&
                                    w.e! - w.t > 1 &&
                                    frac > 0 &&
                                    frac < 1;
                                return (
                                  <span
                                    key={j}
                                    className="fw"
                                    data-t={w.t}
                                    data-e={w.e ?? ""}
                                    style={{
                                      filter: soft ? "blur(.65px)" : undefined,
                                      textDecoration:
                                        o.underline && explicit.test(w.text)
                                          ? "underline"
                                          : undefined,
                                    }}
                                  >
                                    <span className="fwt">{w.text}</span>
                                    <span className="fwa" aria-hidden="true">
                                      {w.text}
                                    </span>
                                  </span>
                                );
                              })
                          : o.mode === "Emphasize" && on && l.words.length
                            ? l.words.map((w, j) => {
                                let frac = Math.min(
                                    1,
                                    Math.max(
                                      0,
                                      (time - w.t) / Math.max(0.02, w.e! - w.t),
                                    ),
                                  ),
                                  soft =
                                    o.soften &&
                                    w.e! - w.t > 1 &&
                                    frac > 0 &&
                                    frac < 1;
                                let letters = Array.from(w.text);
                                return (
                                  <span
                                    key={j}
                                    className="ew"
                                    data-t={w.t}
                                    data-e={w.e ?? ""}
                                    style={{
                                      filter: soft ? "blur(.65px)" : undefined,
                                      textDecoration:
                                        o.underline && explicit.test(w.text)
                                          ? "underline"
                                          : undefined,
                                    }}
                                  >
                                    {letters.map((c, i) => (
                                      <span className="ec" key={i}>
                                        {c}
                                      </span>
                                    ))}
                                  </span>
                                );
                              })
                          : o.underline
                            ? l.text
                                .split(/(\s+)/)
                                .map((w, j) =>
                                  explicit.test(w) ? <u key={j}>{w}</u> : w,
                                )
                            : l.text}
                    {roman[i] && <small className="block">{roman[i]}</small>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {free && timed ? (
        <button className="follow primary" onClick={() => manual(false)}>
          Resume follow
        </button>
      ) : warning || (lines.length > 0 && !timed) ? (
        <small>{warning || "Unsynchronized"}</small>
      ) : null}
    </section>
  );
}
