/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  LibraryBig,
  ListMusic,
  Plus,
  Settings,
  Heart,
  Ellipsis,
  Volume2,
  VolumeX,
  Shuffle,
  Rewind,
  FastForward,
  Play,
  Pause,
  Repeat,
  Repeat1,
  Timer,
  ListEnd,
  Maximize,
  Search,
  Music2,
  LoaderCircle,
  X,
  Minimize,
  FileAudio,
  Airplay,
  MessageSquareQuote,
} from "lucide-react";
import { db, save, load, read, enrich, extensions } from "./media";
import { client } from "./providers";
import { usePlayer, clock } from "./player";
import { Verse } from "./Verse";
import { Glass } from "@samasante/liquid-glass";
import Backdrop, { defaults } from "./Backdrop";
import Dialogs from "./Dialogs";
import art from "./afterglow.jpg";
import song from "./afterglow.mp3";
const verse = `The evening falls in violet\nStreetlights flicker into view\nI hear the city breathing\nEvery road leads back to you\nThe air is getting colder\nBut your hand is warm in mine\nWe leave the world behind us\nSomewhere on the other side\nA little closer to the sky\nWhere the night moves slow\nThe colors fade into the dark\nBut I still feel you here\nWe're chasing the afterglow\nWhere the light meets the sea\nAnd everything we used to know\nIs drifting back to me\nHold on to this feeling\nDon't let the silence in\nWe watch the stars awaken\nAs the world begins to spin\nI know the night won't last\nBut we can take it slow\nA little closer to the sky\nWhere the night moves slow\nThe colors fade into the dark\nBut I still feel you here\nWe're chasing the afterglow\nWhere the light meets the sea\nAnd everything we used to know\nIs drifting back to me\nThe morning finds us here\nWith nothing left to say\nI keep a little sunlight\nFor another rainy day\nWe're chasing the afterglow\nTill the last light fades away`;
const sample = {
  id: "sample",
  title: "Afterglow",
  artist: "Luna Vale",
  album: "Violet Hour",
  duration: 216,
  bpm: 80,
  key: "C major",
  origin: "Composition",
  added: 1,
  art,
  sample: song,
  lines: verse
    .split("\n")
    .map((text, i) => ({ t: i * 6, e: i * 6 + 6, text, words: [] })),
  source: "Cadenza · instrumental demo with timed verse",
};
const empty = {
  id: "",
  artist: "Import music to start",
  title: "No track selected",
};
const base = {
  ...defaults,
  id: "sample",
  volume: 0.72,
  speed: 1,
  repeat: 0,
  shuffle: false,
  queue: [],
  lists: [],
  preset: "Flat",
  size: 32,
  align: "left",
  mode: "Metro",
  roman: "Off",
  backing: true,
  voices: true,
  source: "Automatic",
  disabled: [16, 17, 18],
  cover: "Automatic",
  hide: true,
  sort: "Newest",
};
export default function App() {
  const [rows, set] = useState<any>();
  useEffect(() => {
    let active = true;
    load()
      .then((r) => {
        if (active) set(r);
      })
      .catch(() => {
        if (active) set([]);
      });
    return () => {
      active = false;
    };
  }, []);
  return rows ? (
    <Player rows={rows} />
  ) : (
    <div className="loading">
      <AudioLines />
    </div>
  );
}
function Player({ rows }: any) {
  let [tracks, setTracks] = useState<any[]>(() => [
    ...rows.filter((r: any) => r.id !== "sample"),
    ...(!localStorage.getItem("noSample")
      ? [
          {
            ...sample,
            ...rows.find((r: any) => r.id === "sample"),
            art: rows.find((r: any) => r.id === "sample")?.art || art,
            sample: song,
          },
        ]
      : []),
  ]);
  let [p, setP] = useState<any>(() => ({
      ...base,
      ...JSON.parse(localStorage.getItem("cadenza") || "{}"),
    })),
    [page, go] = useState("Now Playing"),
    [modal, open] = useState(""),
    [subject, choose] = useState(""),
    [message, msg] = useState(""),
    [only, music] = useState(false),
    [hidden, hide] = useState(false),
    [expanded, expand] = useState(false),
    [query, search] = useState(""),
    [filter, select] = useState("All tracks"),
    [list, setList] = useState(""),
    [ready, setReady] = useState(false);
  let current = tracks.find((r) => r.id === p.id) || tracks[0] || empty,
    target = tracks.find((r) => r.id === subject) || current;
  const latest = useRef(tracks),
    settings = useRef(p),
    timer = useRef<any>(0),
    hideTimer = useRef<any>(0),
    files = useRef<HTMLInputElement>(null),
    lastVol = useRef(0.72),
    history = useRef<string[]>([]);
  let pl = p.lists.find((l: any) => l.id === list);
  const coverJob = useRef<AbortController | null>(null),
    [finding, setFinding] = useState("");
  useEffect(() => {
    if (
      !p.autoCover ||
      !current.id ||
      !current.artist ||
      current.art ||
      modal ||
      Date.now() < (current.coverRetry || 0)
    )
      return;
    let c = new AbortController();
    coverJob.current = c;
    let id = current.id;
    let timer = setTimeout(async () => {
      setFinding("Finding artwork");
      try {
        let result = await client(c.signal, (s) => setFinding(s))
          .recording(current)
          .artwork(p.cover, p.brainz);
        if (!c.signal.aborted) {
          update(id, { ...result, coverRetry: Date.now() + 1800000 });
          notify(
            result.art
              ? "Artwork from " + result.coverSource
              : "Updated metadata",
          );
        }
      } catch {
        if (!c.signal.aborted) {
          update(id, { coverRetry: Date.now() + 1800000 });
          notify("No matching artwork. Retry from Track details.");
        }
      } finally {
        if (!c.signal.aborted) setFinding("");
      }
    }, 600);
    return () => {
      c.abort();
      setFinding("");
      clearTimeout(timer);
    };
  }, [
    current.id,
    current.duration,
    current.title,
    current.artist,
    current.art,
    modal,
    p.autoCover,
    p.cover,
    p.brainz,
  ]);
  function notify(s: string) {
    msg(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => msg(""), 5000);
  }
  function change(data: any) {
    let next = { ...settings.current, ...data };
    settings.current = next;
    setP(next);
    localStorage.setItem("cadenza", JSON.stringify(next));
  }
  function replace(a: any[]) {
    latest.current = a;
    setTracks(a);
  }
  function update(id: string, patch: any) {
    let r = latest.current.find((r) => r.id === id);
    if (!r) return;
    let next = { ...r, ...patch };
    replace(latest.current.map((x) => (x.id === id ? next : x)));
    save(next, false, patch.art !== undefined).catch(() =>
      notify("Storage full. Changes may not persist."),
    );
  }
  async function add(t: any) {
    if (
      latest.current.some(
        (x) =>
          x.id === t.id ||
          (t.fingerprint && x.fingerprint === t.fingerprint) ||
          (t.url && x.url === t.url),
      )
    )
      return false;
    replace([t, ...latest.current]);
    return true;
  }
  async function importFiles(input: FileList) {
    let all = [...input];
    if (!all.length) return;
    open("");
    go("Library");
    select("All tracks");
    search("");
    let count = 0,
      failed = 0,
      dup = 0,
      first = "";
    const pending: Promise<unknown>[] = [];
    let next = 0;
    // The visible part of an import is just the fingerprint: the row appears
    // and plays right away. Tag parsing, artwork and the IndexedDB file write
    // run in the background (a few files at a time for multi-file drops) so a
    // slow format or a big file never holds up the Library.
    const worker = async () => {
      while (next < all.length) {
        const file = all[next++];
        notify(`Reading ${file.name}…`);
        try {
          if (
            !file.size ||
            (!p.all &&
              !file.type.startsWith("audio/") &&
              !extensions
                .split(",")
                .some((ext) => file.name.toLowerCase().endsWith(ext)))
          )
            throw Error();
          let r = await read(file);
          if (!(await add(r))) {
            dup++;
            continue;
          }
          first ||= r.id;
          count++;
          pending.push(save(r, true));
          pending.push(
            (async () => {
              await enrich(r);
              // The row may have been removed while tags were parsing.
              if (!latest.current.some((x) => x.id === r.id)) return;
              await save(r, false, true);
              replace(latest.current.map((x) => (x.id === r.id ? { ...r } : x)));
            })(),
          );
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(4, all.length) }, () => worker()),
    );
    if (first && !player.playing) {
      player.auto.current = false;
      change({ id: first });
    }
    await Promise.allSettled(pending);
    notify(
      `${count} imported${dup ? " · " + dup + " duplicates skipped" : ""}${failed ? " · " + failed + " failed — check files and storage" : ""}`,
    );
  }
  function remove(id: string) {
    let next = latest.current.filter((x) => x.id !== id);
    if (id === "sample") localStorage.setItem("noSample", "1");
    replace(next);
    db.then(async (d) => {
      let tx = d.transaction(["tracks", "media"], "readwrite");
      tx.objectStore("tracks").delete(id);
      tx.objectStore("media").delete(id);
      tx.objectStore("media").delete("art:" + id);
      await tx.done;
    });
    if (id === current.id) player.auto.current = false;
    change({
      id: id === current.id ? next[0]?.id : id === p.id ? current.id : p.id,
      queue: p.queue.filter((x: string) => x !== id),
      lists: p.lists.map((l: any) => ({
        ...l,
        ids: l.ids.filter((x: string) => x !== id),
      })),
    });
    open("");
  }
  let ordered = tracks
    .filter(
      (x) =>
        (filter === "All tracks" ||
          (filter === "Favorites" && x.favorite) ||
          (filter === "Recently played" && x.recent)) &&
        `${x.title} ${x.artist}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      filter === "Recently played"
        ? b.recent - a.recent
        : p.sort === "Newest"
          ? b.added - a.added
          : String(a[p.sort.toLowerCase()] || "").localeCompare(
              b[p.sort.toLowerCase()] || "",
            ),
    );
  let ids = (a: string[]) =>
    a.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
  let visible = page === "Playlists" ? ids(pl?.ids || []) : ordered;
  function start(id: string, show = true) {
    if (!id) return;
    if (id === current.id) {
      if (player.audio.current?.paused) player.play();
    } else {
      history.current.push(current.id);
      player.auto.current = true;
      localStorage.setItem("position", "0");
      change({ id });
    }
    if (show) {
      go("Now Playing");
      open("");
    }
  }
  function next(dir = 1, ended = false) {
    if (!current.id) return;
    if (ended && p.repeat === 2) {
      player.seek(0);
      player.play();
      return;
    }
    let q = ids(p.queue);
    let order = ids(p.order || []);
    if (!order.some((x) => x.id === current.id)) order = tracks;
    let i = order.indexOf(current) + dir,
      id;
    if (dir > 0 && q.length) {
      id = q[0].id;
      change({ queue: p.queue.slice(1) });
    } else if (p.shuffle && tracks.length > 1) {
      let a = tracks.filter((x) => x !== current);
      id =
        dir < 0 && history.current.length
          ? history.current.pop()
          : a[Math.floor(Math.random() * a.length)].id;
    } else if (ended && i >= order.length && !p.repeat) {
      player.auto.current = false;
      player.seek(0);
      return;
    } else id = order[(i + order.length) % order.length]?.id;
    if (id === current.id) {
      player.seek(0);
      player.play();
    } else start(id, false);
  }
  const player = usePlayer(current, p, change, update, notify, next);
  let { preview, now, playing, waiting, seek, toggle } = player;
  function dialog(s: string, t = current) {
    msg("");
    choose(t.id);
    open(s);
  }
  function wake() {
    hide(false);
    clearTimeout(hideTimer.current);
    if (only && p.hide) hideTimer.current = setTimeout(() => hide(true), 3200);
  }
  useEffect(() => {
    wake();
    return () => clearTimeout(hideTimer.current);
  }, [only, p.hide]);
  useEffect(() => {
    setReady(true);
  }, []);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (modal) open("");
        else if (only) music(false);
        else expand(false);
      }
      if (
        modal ||
        /INPUT|BUTTON|SELECT|TEXTAREA/.test((e.target as Element).tagName)
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "ArrowRight") seek(now + 5);
      if (e.key === "ArrowLeft") seek(now - 5);
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const favorite = (t: any) => (
    <button
      className={t.favorite ? "liked" : ""}
      title={t.favorite ? "Remove from favorites" : "Add to favorites"}
      onClick={() => update(t.id, { favorite: !t.favorite })}
    >
      <Heart fill={t.favorite ? "currentColor" : "none"} />
    </button>
  );
  function row(t: any, queue = false) {
    return (
      <div
        className={"row " + (current.id === t.id ? "chosen" : "")}
        key={t.id}
      >
        <button
          className="rowmain"
          onClick={() => {
            if (!queue) change({ order: visible.map((x) => x.id) });
            else change({ queue: p.queue.filter((x: string) => x !== t.id) });
            start(t.id);
          }}
        >
          {t.art ? (
            <img src={t.art} />
          ) : (
            <span className="thumb">
              <Music2 />
            </span>
          )}
          <span>
            <b>{t.title}</b>
            <small>
              {t.artist || "Unknown artist"}
              {t.preview ? " · Preview" : ""}
            </small>
          </span>
        </button>
        <small>{clock(t.duration)}</small>
        {favorite(t)}
        {queue ? (
          <button
            title="Remove from queue"
            onClick={() =>
              change({ queue: p.queue.filter((x: string) => x !== t.id) })
            }
          >
            <X />
          </button>
        ) : (
          <button
            title="Track options"
            onClick={() => dialog("Track options", t)}
          >
            <Ellipsis />
          </button>
        )}
      </div>
    );
  }
  const nav = ["Now Playing", "Library", "Playlists"];
  let duration = current.duration || 0;
  const showUtility = page === nav[0] && !!current.id,
    deckOn = showUtility && !expanded;
  const seekBar = (
    <input
      type="range"
      aria-label="Seek"
      min={0}
      step="0.01"
      max={duration || 1}
      value={Math.min(now, duration)}
      style={{ "--pct": `${(100 * now) / (duration || 1)}%` } as any}
      onChange={(e) => seek(+e.target.value)}
    />
  );
  const volBar = (
    <input
      aria-label="Volume"
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={p.volume}
      style={{ "--pct": p.volume * 100 + "%" } as any}
      onChange={(e) => change({ volume: +e.target.value })}
    />
  );
  const mute = (
    <button
      title={p.volume ? "Mute" : "Unmute"}
      onClick={() => {
        if (p.volume) lastVol.current = p.volume;
        change({ volume: p.volume ? 0 : lastVol.current });
      }}
    >
      {p.volume ? <Volume2 /> : <VolumeX />}
    </button>
  );
  const transport = (
    <div className="transport">
      <button
        className={p.shuffle ? "on" : ""}
        title="Shuffle"
        onClick={() => change({ shuffle: !p.shuffle })}
      >
        <Shuffle />
      </button>
      <div className="skip">
        <button title="Previous" onClick={() => next(-1)}>
          <Rewind fill="currentColor" />
        </button>
        <button
          className="play"
          title={playing ? "Pause" : "Play"}
          onClick={(e) => {
            if (e.detail < 2) current.id ? toggle() : dialog("Import music");
          }}
        >
          {waiting ? (
            <LoaderCircle className="animate-spin" />
          ) : playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <button title="Next" onClick={() => next()}>
          <FastForward fill="currentColor" />
        </button>
      </div>
      <button
        title={"Repeat: " + ["off", "all", "one"][p.repeat]}
        className={p.repeat ? "on" : ""}
        onClick={() => change({ repeat: (p.repeat + 1) % 3 })}
      >
        {p.repeat === 2 ? <Repeat1 /> : <Repeat />}
      </button>
    </div>
  );
  const deck = (
    <Glass
      className="glasspanel"
      style={{
        background: "rgba(255, 255, 255, 0.055)",
        borderRadius: 26,
        padding: "2px 14px 16px",
      }}
    >
      <div className="deck">
        <div className="progress">
          {seekBar}
          <div className="times">
            <time>{clock(now)}</time>
            <span className="lossless" aria-hidden="true">
              <AudioLines />
              Lossless
            </span>
            <time>{duration ? "-" + clock(duration - now) : "--:--"}</time>
          </div>
        </div>
        {transport}
        <div className="volume">
          {mute}
          {volBar}
          <span className="volhint" aria-hidden="true">
            <Volume2 />
          </span>
        </div>
      </div>
    </Glass>
  );
  return (
    <main
      className={`${only ? "only" : ""} ${hidden ? "hiddenbar" : ""} ${expanded ? "expanded" : ""}`}
      onMouseMove={only ? wake : undefined}
      onTouchStart={only ? wake : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        importFiles(e.dataTransfer.files);
      }}
    >
      <Backdrop track={current} options={p} update={update} />
      <audio ref={player.local} preload="metadata" />
      <audio ref={player.remote} preload="none" />
      <audio ref={preview} />
      <input
        hidden
        ref={files}
        multiple
        type="file"
        accept={p.all ? "" : "audio/*," + extensions}
        onChange={(e) => {
          importFiles(e.target.files!);
          e.target.value = "";
        }}
      />
      {!only ? (
        <header>
          <button className="brand" onClick={() => go(nav[0])}>
            <span className="mark">
              {[13, 26, 36, 21, 30, 15].map((h, i) => (
                <i key={i} style={{ height: h }} />
              ))}
            </span>
            Cadenza
          </button>
          <nav>
            {nav.map((label, i) => {
              let Icon = [AudioLines, LibraryBig, ListMusic][i];
              return (
                <button
                  key={label}
                  className={page === label ? "selected" : ""}
                  onClick={() => {
                    go(label);
                    if (i === 2) setList("");
                  }}
                >
                  <Icon />
                  {label}
                </button>
              );
            })}
          </nav>
          <Glass
            className="glasspill"
            style={{
              background: "rgba(255, 255, 255, 0.06)",
              borderRadius: 100,
              padding: "5px 7px",
            }}
          >
            <div className="headeractions">
              <button className="import" onClick={() => dialog("Import music")}>
                <Plus />
                <span>Import</span>
              </button>
              <button title="Settings" onClick={() => dialog("Settings")}>
                <Settings />
              </button>
            </div>
          </Glass>
        </header>
      ) : (
        <button
          className="exit"
          title="Exit music-only"
          onClick={() => music(false)}
        >
          <Minimize />
        </button>
      )}
      {page === nav[0] ? (
        <div className="stage">
          <section className="record">
            {current.art ? (
              <img
                className="cover"
                src={current.art}
                alt={current.title + " cover"}
              />
            ) : (
              <button
                className="cover placeholder"
                onClick={() =>
                  dialog(current.id ? "Track details" : "Import music")
                }
              >
                <span className="phtext">
                  <b>{current.title}</b>
                  <small>{current.artist || "Unknown artist"}</small>
                </span>
              </button>
            )}
            <div className="credit">
              <div>
                <h1>{current.title}</h1>
                <button
                  disabled={!current.id}
                  onClick={() => dialog("Artist profile")}
                >
                  {current.artist || "Unknown artist"}
                  {current.preview ? " · Preview" : ""}
                </button>
              </div>
              {current.id && (
                <>
                  {favorite(current)}
                  <button
                    title="Track options"
                    onClick={() => dialog("Track options")}
                  >
                    <Ellipsis />
                  </button>
                </>
              )}
            </div>
          {!!current.id && !expanded && deck}
        </section>
          {current.id ? (
            <Verse
              track={current}
              options={p}
              now={now}
              seek={seek}
              playing={playing}
              open={dialog}
              expanded={expanded}
              expand={() => expand(!expanded)}
            />
          ) : (
            <div className="empty">
              <button
                className="primary"
                onClick={() => dialog("Import music")}
              >
                Import music
              </button>
            </div>
          )}
        </div>
      ) : (
        <section className="library">
          <div className="flex items-center justify-between gap-3">
            <h1>{pl && page === "Playlists" ? pl.name : page}</h1>
            {page === "Library" ? (
              <button
                className="primary"
                onClick={() => dialog("Import music")}
              >
                <Plus />
                Import music
              </button>
            ) : (
              <button
                className="primary"
                onClick={() => dialog(pl ? "Manage playlist" : "New playlist")}
              >
                <Plus />
                {pl ? "Manage playlist" : "New playlist"}
              </button>
            )}
          </div>
          {page === "Library" ? (
            <div className="tools">
              <label className="search">
                <Search />
                <input
                  placeholder="Search title or artist"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => select(e.target.value)}
              >
                {["All tracks", "Favorites", "Recently played"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                aria-label="Sort"
                value={p.sort}
                onChange={(e) => change({ sort: e.target.value })}
              >
                {["Newest", "Title", "Artist"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
          ) : pl ? (
            <button className="textbtn" onClick={() => setList("")}>
              ← All playlists
            </button>
          ) : null}
          <div className="rows">
            {page === "Playlists" && !pl ? (
              p.lists.length ? (
                p.lists.map((l: any) => (
                  <button
                    key={l.id}
                    className="row w-full"
                    onClick={() => setList(l.id)}
                  >
                    <ListMusic />
                    {l.name}
                    <small>{l.ids.length} tracks</small>
                  </button>
                ))
              ) : (
                <div className="empty">
                  <ListMusic />
                  <h3>No playlists yet</h3>
                  <button onClick={() => dialog("New playlist")}>
                    Create a playlist
                  </button>
                </div>
              )
            ) : visible.length ? (
              visible.map((t) => row(t))
            ) : (
              <div className="empty">
                <FileAudio />
                No tracks here
              </div>
            )}
          </div>
        </section>
      )}
      <footer className={deckOn ? "slim" : ""}>
        {showUtility && (
          <Glass
            className="glassfoot"
            style={{
              background: "rgba(255, 255, 255, 0.05)",
              borderRadius: 18,
              padding: "4px 8px",
            }}
          >
          <div className="deckfoot">
            <button title="Playback options" onClick={() => dialog("Playback")}>
              <Airplay />
            </button>
            <div>
              <button
                title={expanded ? "Exit full lyrics" : "Expand lyrics"}
                className="on"
                onClick={() => expand(!expanded)}
              >
                <MessageSquareQuote />
              </button>
              <button title="Queue" onClick={() => dialog("Queue")}>
                <ListEnd />
                {p.queue.length > 0 && <sup>{p.queue.length}</sup>}
              </button>
            </div>
          </div>
          </Glass>
        )}
        {!deckOn && (
          <>
            <div className="progress">
              <time>{clock(now)}</time>
              {seekBar}
              <time>{clock(duration)}</time>
            </div>
            <div className="bar">
              <div className="volume">
                {mute}
                {volBar}
              </div>
              {transport}
              <div className="extras">
                <button
                  title="Playback options"
                  className={player.loop.length ? "on" : ""}
                  onClick={() => dialog("Playback")}
                >
                  {p.speed}×
                </button>
                <button
                  className={player.sleep ? "on" : ""}
                  title="Sleep timer"
                  onClick={() => dialog("Sleep timer")}
                >
                  <Timer />
                </button>
                <button title="Queue" onClick={() => dialog("Queue")}>
                  <ListEnd />
                  {p.queue.length > 0 && <sup>{p.queue.length}</sup>}
                </button>
                <button
                  title={only ? "Exit music-only" : "Music-only mode"}
                  onClick={() => {
                    go(nav[0]);
                    music(!only);
                  }}
                >
                  {only ? <Minimize /> : <Maximize />}
                </button>
              </div>
            </div>
          </>
        )}
      </footer>
      {modal && ready && (
        <Dialogs
          key={modal + target.id}
          {...{
            modal,
            open,
            dialog,
            t: target,
            p,
            change,
            current,
            tracks,
            player,
            files,
            update,
            remove,
            add,
            notify,
            pl,
            row,
            start,
            setList,
            go,
            music,
            message,
          }}
        />
      )}
      {finding && !modal && (
        <button
          className="toast"
          onClick={() => {
            coverJob.current?.abort();
            setFinding("");
            update(current.id, { coverRetry: Date.now() + 1800000 });
          }}
        >
          {finding} · Cancel <X />
        </button>
      )}
      {message && !modal && (
        <button className="toast" role="status" onClick={() => msg("")}>
          {message}
          <X />
        </button>
      )}
    </main>
  );
}
