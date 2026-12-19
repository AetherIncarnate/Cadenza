import { useState, useEffect, useRef, useMemo } from "react";
import {
  AudioLines,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  FilePenLine,
  MicVocal,
} from "lucide-react";
import { romanize, type Line } from "./lyrics";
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
  let lines = useMemo<Line[]>(
    () => track.lines?.filter((l: Line) => o.backing || !l.bg) || [],
    [track.lines, o.backing],
  );
  let time = now + (track.offset || 0),
    active = -1;
  for (let i = 0; i < lines.length; i++)
    if (lines[i].t !== null && lines[i].t! <= time) active = i;
  let timed = lines[0]?.t != null;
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
  useEffect(() => {
    let el = box.current;
    if (!el || free || !timed) return;
    const follow = () => {
      let target = el.children[Math.max(0, active)] as HTMLElement;
      if (target)
        el.scrollTo({
          top:
            target.offsetTop +
            target.offsetHeight / 2 -
            el.clientHeight * 0.455,
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        });
    };
    follow();
    let ro = new ResizeObserver(follow);
    ro.observe(el);
    return () => ro.disconnect();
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
        <h2>
          <MicVocal size={20} />
          Lyrics
        </h2>
        <div className="flex items-center gap-2">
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
            let on =
                timed &&
                (i === active ||
                  l.t === lines[active]?.t ||
                  ((l.bg ||
                    lines[active]?.bg ||
                    (l.agent && l.agent !== lines[active]?.agent)) &&
                    l.t! <= time &&
                    time < l.e!)),
              fade =
                o.mode === "AM" &&
                i === active - 1 &&
                time - lines[active].t! < 0.65;
            let align =
              o.voices && ["v2", "v4"].includes(l.agent || "")
                ? "right"
                : o.align;
            let style: any = {
              textAlign: align,
              transformOrigin: align,
              transform: `scale(${on ? beat : 1})`,
              opacity: !timed
                ? 1
                : on
                  ? 1
                  : fade
                    ? 0.42 + 0.56 * (1 - (time - lines[active].t!) / 0.65)
                    : undefined,
            };
            return (
              <button
                className={
                  "line " + (on ? "active " : "") + (l.bg ? "backing" : "")
                }
                style={style}
                key={i}
                disabled={!timed}
                onClick={() => {
                  manual(false);
                  seek(l.t! - (track.offset || 0));
                }}
              >
                {o.voices && l.agent && <small>{l.agent} </small>}
                {on && l.words.length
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
                      let chars = Array.from(w.text);
                      return (
                        <span
                          key={j}
                          style={{
                            filter: soft ? "blur(.65px)" : undefined,
                            textDecoration:
                              o.underline && explicit.test(w.text)
                                ? "underline"
                                : undefined,
                          }}
                        >
                          {o.mode === "AM" ? (
                            chars.map((ch, k) => {
                              let p = Math.min(
                                1,
                                Math.max(
                                  0,
                                  Math.pow(frac, 0.86) * chars.length - k,
                                ),
                              );
                              return (
                                <span
                                  key={k}
                                  style={{
                                    backgroundImage: `linear-gradient(90deg, white ${p * 100}%, #ffffff65 ${p * 100}%)`,
                                    backgroundClip: "text",
                                    color: "transparent",
                                  }}
                                >
                                  {ch}
                                </span>
                              );
                            })
                          ) : (
                            <span
                              className={frac > 0 && frac < 1 ? "current" : ""}
                              style={{ opacity: time >= w.t ? 1 : 0.45 }}
                            >
                              {w.text}
                            </span>
                          )}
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
