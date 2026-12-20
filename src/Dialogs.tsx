import { useEffect, useState, useRef } from "react";
import {
  X,
  ChevronRight,
  Plus,
  Play,
  Pause,
  Upload,
  FileMusic,
  Link,
  Search,
  ListPlus,
  MicVocal,
  Image,
  SlidersHorizontal,
  AudioLines,
  HardDrive,
  Timer,
  Trash2,
  User,
  Palette,
  Music,
  BookOpen,
  Settings2,
} from "lucide-react";
import {
  db,
  download,
  backup,
  restore,
  restoreRecords,
  tempo,
  safe,
  dataURL,
} from "./media";
import { levels, depth, parse, serialize } from "./lyrics";
import { sources, covers, client } from "./providers";
import { presets, clock } from "./player";
import { defaults } from "./Backdrop";
let apiKey = "";
export default function Dialogs({
  modal,
  open,
  t,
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
  setList,
  go,
  music,
  message,
}: any) {
  const ref = useRef<HTMLDialogElement>(null),
    job = useRef<AbortController | null>(null),
    [busy, run] = useState(false),
    [logs, log] = useState<string[]>([]),
    [draft, edit] = useState<any>({ ...t }),
    [value, input] = useState(
      modal === "Manage playlist"
        ? pl?.name || ""
        : modal === "Sleep timer"
          ? "30"
          : modal === "Artist profile"
            ? t.artist || ""
            : "",
    ),
    [ids, select] = useState<string[]>(
      modal === "Manage playlist" ? pl?.ids || [] : [],
    ),
    [text, type] = useState(() =>
      modal === "Lyrics" ? serialize(t.lines || []) : "",
    ),
    [info, result] = useState<any>(null),
    [clip, playing] = useState(""),
    [apple, id] = useState(""),
    [usage, store] = useState("");
  function cancel() {
    job.current?.abort();
    job.current = null;
    run(false);
  }
  function close() {
    cancel();
    open("");
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      el.close();
      job.current?.abort();
      player.stopPreview();
    };
  }, []);
  useEffect(() => {
    cancel();
  }, [current.id, p.source, p.disabled, p.cover, p.brainz]);
  async function task(fn: any, force = false) {
    cancel();
    log([]);
    let c = new AbortController();
    job.current = c;
    run(true);
    let timer = setTimeout(() => {
      if (!c.signal.aborted) {
        c.abort();
        run(false);
        log((x) => [...x, "Search timed out. Try an individual source."]);
      }
    }, 90000);
    function write(m: string) {
      if (!c.signal.aborted) log((x) => [...x, m]);
    }
    try {
      let api = client(c.signal, write, force);
      await fn(api, write, c.signal);
    } catch (e: any) {
      write(e.message || "Unavailable. Try another source.");
    } finally {
      clearTimeout(timer);
      if (!c.signal.aborted) run(false);
    }
  }
  const patch = (data: any) => update(t.id, data),
    field = (label: string, k: string, kind = "text") => (
      <label>
        {label}
        <input
          type={kind}
          value={draft[k] ?? ""}
          onChange={(e) => {
            cancel();
            edit({ ...draft, [k]: e.target.value });
          }}
        />
      </label>
    );
  const toggle = (label: string, key: string) => (
    <label className="toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={!!p[key]}
        onChange={() => change({ [key]: !p[key] })}
      />
    </label>
  );
  function pick(label: string, key: string, opts: any[]) {
    return (
      <label>
        {label}
        <select
          value={p[key]}
          onChange={(e) =>
            change({
              [key]:
                typeof opts[0] === "number" ? +e.target.value : e.target.value,
            })
          }
        >
          {opts.map((x) => (
            <option key={x} value={x}>
              {x}
              {key === "speed" ? "×" : ""}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function range(
    label: string,
    k: string,
    min: number,
    max: number,
    step: number,
  ) {
    return (
      <label>
        {label} · {p[k]}
        <input
          aria-label={label}
          type="range"
          {...{ min, max, step }}
          value={p[k]}
          onChange={(e) => change({ [k]: +e.target.value })}
        />
      </label>
    );
  }
  function link(s: string, Icon: any = ChevronRight, label = s) {
    return (
      <button className="item" onClick={() => open(s)}>
        <Icon />
        {label}
        <ChevronRight />
      </button>
    );
  }
  const primary = (label: string, fn: any) => (
    <button className="primary" onClick={fn}>
      {label}
    </button>
  );
  const query = (label: string, fn: any) => (
    <div className="actions">
      {primary(label, () => task(fn))}
      <button onClick={() => task(fn, true)}>Refresh</button>
    </div>
  );
  const searching = (
    <>
      {busy && (
        <button
          className="cancel"
          onClick={() => {
            cancel();
            log((x) => [...x, "Cancelled"]);
          }}
        >
          Cancel lookup
        </button>
      )}
      {logs.length > 0 && (
        <div role="status" className="logs">
          {[...logs].reverse().map((s, i) => (
            <div key={i}>{s}</div>
          ))}
        </div>
      )}
    </>
  );
  const source = pick("Lyrics source", "source", [
    "Automatic",
    ...sources.filter((_, i) => !p.disabled.includes(i)),
  ]);
  const privacy = (
    <p>
      Online searches share the title, artist, album and duration or your search
      terms with enabled services. Audio files stay on this device. Providers
      may be unavailable, rate-limited or blocked by browser CORS.
    </p>
  );
  const previewSearch = async (api: any, write: any, signal: AbortSignal) => {
    if (!value.trim()) throw Error("Enter a search term");
    player.stopPreview();
    playing("");
    result(null);
    let r = await api.previews(value, modal === "Artist profile");
    signal.throwIfAborted();
    result(r);
    write(r.rows.length + " playable previews");
  };
  function offset(n: number) {
    patch({ offset: Math.round(n * 100) / 100 });
  }
  const timing = (
    <>
      <h4>Sync offset · {(t.offset || 0).toFixed(2)} s</h4>
      <input
        aria-label="Fine offset"
        type="range"
        min={-5}
        max={5}
        step={0.01}
        value={t.offset || 0}
        onChange={(e) => offset(+e.target.value)}
      />
      <div className="actions">
        {[-0.25, -0.05, 0, 0.05, 0.25].map((n) => (
          <button key={n} onClick={() => offset(n ? (t.offset || 0) + n : 0)}>
            {n ? (n > 0 ? "+" : "") + n : "Reset"}
          </button>
        ))}
      </div>
    </>
  );
  async function storage() {
    let d = await db,
      c = await d.getAll("cache"),
      s = await navigator.storage?.estimate?.();
    store(
      `${c.length} cached responses · ${(JSON.stringify(c).length / 1e6).toFixed(2)} MB estimated. Origin storage: ${((s?.usage || 0) / 1e6).toFixed(1)} MB.`,
    );
  }
  useEffect(() => {
    if (modal === "Storage & privacy") storage();
  }, []);
  const searchBox = (label: string) => (
    <input
      onKeyDown={(e) => {
        if (
          e.key === "Enter" &&
          ["Search previews", "Artist profile"].includes(modal)
        )
          task(previewSearch);
      }}
      placeholder={label}
      aria-label={label}
      value={value}
      onChange={(e) => {
        cancel();
        input(e.target.value);
      }}
    />
  );
  function body() {
    switch (modal) {
      case "Import music":
        return (
          <>
            <button className="drop" onClick={() => files.current.click()}>
              <Upload />
              <b>Choose audio files</b>
              <small>Or drop files anywhere in Cadenza</small>
            </button>
            {toggle("Show all file types", "all")}
            {link("Audio URL", Link, "Add an audio URL")}
            {link("Search previews", Search)}
            {link("Storage & privacy", HardDrive, "Backup or restore library")}
            <p>
              Local files are saved in this browser. Originals are kept even if
              a codec is unsupported.
            </p>
          </>
        );
      case "Audio URL":
        return (
          <>
            {searchBox("Direct HTTPS audio URL")}
            {field("Title", "remoteTitle")}
            {field("Artist", "remoteArtist")}
            {primary("Add to library", async () => {
              if (
                !safe(value) ||
                !/\.(mp3|m4a|mp4|aac|flac|wav|oga|ogg|opus|webm|aiff|alac|wma|m4b|aif|3gp)$/i.test(
                  new URL(value).pathname,
                )
              )
                return notify(
                  "Use a direct HTTPS link ending in an audio extension.",
                );
              try {
                let ok = await add({
                  id: crypto.randomUUID(),
                  url: value,
                  title:
                    draft.remoteTitle ||
                    new URL(value).pathname.split("/").pop(),
                  artist: draft.remoteArtist || "",
                  added: Date.now(),
                });
                notify(ok ? "Added to library" : "Already in library");
                go("Library");
                close();
              } catch {
                notify("Could not save that link.");
              }
            })}
          </>
        );
      case "Search previews":
      case "Artist profile":
        return (
          <>
            {searchBox("Artist or song")}
            {query("Search", previewSearch)}
            <p>
              Apple / iTunes and Deezer clips are excerpts, not full tracks.
              Preview links may expire.
            </p>
            {searching}
            {safe(info?.image) && (
              <img className="portrait" src={info.image} />
            )}{" "}
            {info?.bio && <p className="bio">{info.bio}</p>}
            {info?.rows.map((x: any, i: number) => (
              <div className="row" key={i}>
                <button
                  title={clip === x.url ? "Pause preview" : "Play preview"}
                  onClick={async () => {
                    let a = player.preview.current;
                    a.pause();
                    if (clip === x.url) {
                      playing("");
                      return;
                    }
                    player.audio.current.pause();
                    a.src = x.url;
                    a.onended = () => playing("");
                    try {
                      await a.play();
                      playing(x.url);
                    } catch {
                      notify("Preview unavailable or expired");
                    }
                  }}
                >
                  {clip === x.url ? <Pause /> : <Play />}
                </button>
                <span className="grow min-w-0">
                  <b>{x.title}</b>
                  <small>
                    {x.artist} · {x.preview} preview
                  </small>
                </span>
                <button
                  title="Add preview to library"
                  onClick={async () => {
                    let added = await add({
                      ...x,
                      id: crypto.randomUUID(),
                      added: Date.now(),
                    });
                    notify(added ? "Preview saved" : "Already saved");
                  }}
                >
                  <Plus />
                </button>
              </div>
            ))}
            {privacy}
          </>
        );
      case "Settings":
        return (
          <>
            {link("Playback", AudioLines)}
            {link("Lyrics settings", MicVocal)}
            {link("Background", Palette)}
            {link("Online sources", BookOpen)}
            {link("Storage & privacy", HardDrive)}
            <button
              onClick={() => {
                go("Now Playing");
                music(true);
                close();
              }}
            >
              Music-only mode
            </button>
            {toggle("Auto-hide controls in music-only mode", "hide")}
            <p>
              Cadenza · v53 browser player ·{" "}
              <a href="./NOTICES.txt" target="_blank">
                Open-source notices
              </a>
            </p>
          </>
        );
      case "Background":
        return (
          <>
            {pick("Background engine", "engine", ["Kawarp", "Titanium"])}
            {toggle("Animated background", "motion")}
            {toggle("Extract album artwork colors", "extract")}
            {pick("Accent", "accent", [
              "Artwork",
              "Violet",
              "Rose",
              "Ocean",
              "Forest",
              "Amber",
            ])}
            {range("Intensity", "intensity", 0, 1, 0.05)}
            {range("Speed", "speed", 0, 2, 0.01)}
            <p>
              Animation pauses in hidden tabs and respects reduced motion.
              Without WebGL a static gradient is used.
            </p>
            {primary("Restore defaults", () => change(defaults))}
          </>
        );
      case "Playback":
        return (
          <>
            {pick("Playback speed", "speed", [0.5, 0.75, 1, 1.25, 1.5, 2])}
            {pick("Equalizer · local audio", "preset", Object.keys(presets))}
            <h4>A–B loop</h4>
            <div className="actions">
              <button onClick={() => player.setLoop([player.now])}>
                Set A {player.loop.length ? clock(player.loop[0]) : ""}
              </button>
              <button
                onClick={() =>
                  player.now > player.loop[0] + 0.1
                    ? player.setLoop([player.loop[0], player.now])
                    : notify("Set A first, then choose a later B point.")
                }
              >
                Set B {player.loop.length === 2 ? clock(player.loop[1]) : ""}
              </button>
              <button onClick={() => player.setLoop([])}>Clear</button>
            </div>
            <input
              type="range"
              aria-label="Seek for loop"
              min={0}
              step={0.01}
              max={current.duration || 1}
              value={player.now}
              onChange={(e) => player.seek(+e.target.value)}
            />
            <p>Position · {clock(player.now)}</p>
            {link("Sleep timer", Timer)}
            {current.id && link("Tempo & key", Music)}
            {toggle("Pulse active lyrics to BPM · experimental", "pulse")}
          </>
        );
      case "Sleep timer":
        return (
          <>
            {player.sleep !== 0 && (
              <h4>
                {player.sleep === -1
                  ? "Stopping at end of track"
                  : "Stopping at " +
                    new Date(player.sleep).toLocaleTimeString()}
              </h4>
            )}
            <label>
              Minutes
              <input
                type="number"
                min="1"
                max="1440"
                value={value}
                onChange={(e) => input(e.target.value)}
              />
            </label>
            {primary("Start timer", () => {
              if (+value > 0 && +value <= 1440) {
                player.setSleep(Date.now() + Number(value) * 60000);
                close();
              } else notify("Choose up to 1440 minutes");
            })}
            <button
              onClick={() => {
                player.setSleep(-1);
                close();
              }}
            >
              End of track
            </button>
            <button
              onClick={() => {
                player.setSleep(0);
                close();
              }}
            >
              Cancel timer
            </button>
          </>
        );
      case "Queue":
        return (
          <>
            <h4>Now playing</h4>
            {current.id && row(current)}
            <h4>Up next</h4>
            {p.queue.length ? (
              p.queue.map((id: string) => {
                let x = tracks.find((r: any) => r.id === id);
                return x ? row(x, true) : null;
              })
            ) : (
              <p>Queue is empty. Use track options to add music.</p>
            )}
            {primary("Choose tracks", () => open("Add to queue"))}
          </>
        );
      case "Add to queue":
      case "New playlist":
      case "Manage playlist": {
        let queue = modal === "Add to queue",
          old = modal === "Manage playlist";
        return (
          <>
            {!queue && searchBox("Playlist name")}
            <h4>Select tracks</h4>
            {tracks.map((x: any) => (
              <label className="toggle" key={x.id}>
                {x.title} · {x.artist}
                <input
                  type="checkbox"
                  checked={ids.includes(x.id)}
                  onChange={() =>
                    select(
                      ids.includes(x.id)
                        ? ids.filter((i) => i !== x.id)
                        : [...ids, x.id],
                    )
                  }
                />
              </label>
            ))}
            {primary(queue ? "Add to queue" : "Save playlist", () => {
              if (queue)
                change({ queue: Array.from(new Set([...p.queue, ...ids])) });
              else {
                if (!value.trim()) return notify("Enter a playlist name");
                let x = {
                  id: old ? pl.id : crypto.randomUUID(),
                  name: value.trim(),
                  ids,
                };
                change({
                  lists: old
                    ? p.lists.map((l: any) => (l.id === pl.id ? x : l))
                    : [...p.lists, x],
                });
                setList(x.id);
              }
              close();
            })}
            {old && (
              <button
                onClick={() => {
                  change({ lists: p.lists.filter((l: any) => l.id !== pl.id) });
                  setList("");
                  close();
                }}
              >
                Delete playlist
              </button>
            )}
          </>
        );
      }
      case "Add to playlist":
        return (
          <>
            {p.lists.map((l: any) => (
              <button
                key={l.id}
                className="item"
                onClick={() => {
                  change({
                    lists: p.lists.map((x: any) =>
                      x.id === l.id
                        ? { ...x, ids: [...new Set([...x.ids, t.id])] }
                        : x,
                    ),
                  });
                  close();
                  notify("Saved to " + l.name);
                }}
              >
                {l.name}
                {l.ids.includes(t.id) ? " ✓" : ""}
              </button>
            ))}
            <label>New playlist{searchBox("Playlist name")}</label>
            {primary("Create and add", () => {
              if (!value.trim()) return;
              change({
                lists: [
                  ...p.lists,
                  { id: crypto.randomUUID(), name: value.trim(), ids: [t.id] },
                ],
              });
              close();
            })}
          </>
        );
      case "Track options":
        return (
          <>
            <h3>{t.title}</h3>
            <button
              className="item"
              onClick={() => {
                change({ queue: [...new Set([...p.queue, t.id])] });
                notify("Added to queue");
                close();
              }}
            >
              <ListPlus />
              Add to queue
            </button>
            {link("Add to playlist", Plus)}
            {link("Track details", Image)}
            {!t.preview && link("Lyrics", MicVocal)}
            {link("Tempo & key", AudioLines)}
            {link("Artist profile", User)}
            {link("Remove track", Trash2)}
            {t.id === "sample" && (
              <p>Original instrumental demo with a timed companion verse.</p>
            )}
          </>
        );
      case "Remove track":
        return (
          <>
            <p>
              Remove {t.title} from this browser and all playlists? This won’t
              change the file on your device.
            </p>
            {primary("Remove track", () => remove(t.id))}
          </>
        );
      case "Track details":
        return (
          <>
            {field("Title", "title")}
            {field("Artist", "artist")}
            {field("Album", "album")}
            <div className="grid grid-cols-2 gap-2">
              {field("Year", "year")}
              {field("Genre", "genre")}
            </div>
            {draft.art && <img className="portrait" src={draft.art} />}
            <label>
              Upload cover
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  let file = e.target.files?.[0];
                  if (file) {
                    cancel();
                    let img = new window.Image();
                    img.src = await dataURL(file);
                    try {
                      await img.decode();
                      edit({
                        ...draft,
                        art: img.src,
                        palette: null,
                        coverSource: "Uploaded",
                      });
                    } catch {
                      notify("Cannot read image");
                    }
                  }
                }}
              />
            </label>
            {pick("Cover source", "cover", ["Automatic", ...covers])}
            {query("Find artwork & metadata", async (api: any, write: any) => {
              let patch = await api.recording(draft).artwork(p.cover, p.brainz);
              edit({ ...draft, ...patch });
              write(
                patch.art
                  ? "Best tested image: " +
                      patch.coverSource +
                      ". Save to replace cover."
                  : "Found metadata only.",
              );
            })}
            {searching}
            {primary("Save details", () => {
              if (!draft.title?.trim()) return notify("Title required");
              let {
                title,
                artist,
                album,
                year,
                genre,
                art,
                palette,
                coverSource,
              } = draft;
              patch({
                title,
                artist,
                album,
                year,
                genre,
                art,
                palette,
                coverSource,
              });
              close();
            })}
            {privacy}
            <a href="https://lrc.red" target="_blank">
              LRC.red
            </a>
          </>
        );
      case "Tempo & key":
        return (
          <>
            {field("BPM", "bpm", "number")}
            {field("Key / scale", "key")}
            {field("Beat offset · seconds", "beat", "number")}
            <small>
              {draft.origin || "Manual"}{" "}
              {draft.explicit
                ? "· Deezer flags this recording as explicit"
                : ""}
            </small>
            {primary("Save values", () => {
              patch({
                bpm: +draft.bpm || 0,
                key: draft.key,
                beat: +draft.beat || 0,
                origin:
                  draft.bpm === t.bpm && draft.key === t.key
                    ? t.origin
                    : draft.selected || "Manual",
              });
              close();
            })}
            {t.file && (
              <button
                onClick={() =>
                  task(async (_: any, write: any, signal: any) => {
                    let bpm = await tempo(t.file);
                    signal.throwIfAborted();
                    edit({
                      ...draft,
                      bpm,
                      origin: "Local estimate",
                      selected: "Local estimate",
                    });
                    write("On-device estimate · " + bpm + " BPM");
                  })
                }
              >
                Estimate BPM on device
              </button>
            )}
            {query("Look up candidates", async (api: any, write: any) => {
              let f = await api.recording(t).features(apiKey);
              if (f.explicit === undefined) delete f.explicit;
              if (!f.candidates.length) delete f.candidates;
              patch(f);
              edit({ ...draft, ...f });
              write(
                f.candidates
                  ? "Choose a candidate below."
                  : "No reliable candidates.",
              );
            })}
            {searching}
            {draft.candidates?.map((x: any) => (
              <button
                className="item"
                key={x.origin}
                onClick={() =>
                  edit({
                    ...draft,
                    bpm: x.bpm || draft.bpm,
                    key: x.key || draft.key,
                    origin: x.origin,
                    selected: x.origin,
                  })
                }
              >
                {x.origin} · {x.bpm} {x.key}
              </button>
            ))}
            <p>
              Experimental estimates can disagree. MusicBrainz resolves
              recordings for the AcousticBrainz archive only.
            </p>
            <label>
              GetSongBPM key · session only
              <input
                type="password"
                defaultValue={apiKey}
                onChange={(e) => (apiKey = e.target.value)}
              />
            </label>
            <a href="https://getsongbpm.com/" target="_blank">
              Powered by GetSongBPM
            </a>
            {privacy}
          </>
        );
      case "Lyrics settings":
        return (
          <>
            {t.id && link("Lyrics", FileMusic, "Find, import or edit lyrics")}
            {pick("Lyrics behavior", "mode", ["Metro", "Spicy", "AM", "Fill", "Emphasize"])}
            {range("Text size", "size", 18, 52, 1)}
            {pick("Alignment", "align", ["left", "center", "right"])}
            {t.id && timing}
            {toggle("Background vocals", "backing")}
            {toggle("Singer labels and positioning", "voices")}
            {toggle("Underline possible explicit words", "underline")}
            {toggle("Soften sustained words", "soften")}
            {pick("Romanization · local", "roman", [
              "Off",
              "Auto",
              "Japanese → romaji",
              "Chinese → Mandarin pinyin",
            ])}
            <p>
              WanaKana, Kuromoji / IPADIC and pinyin-pro run on device. Language
              detection and readings can be wrong. Romanization doesn’t add
              timing.
            </p>
          </>
        );
      case "Lyrics":
        return (
          <>
            <small>
              {t.source || "Not imported"}{" "}
              {t.lines && " · " + levels[depth(t.lines)]}
            </small>
            {source}
            {p.source.includes("Pax") && (
              <label>
                Apple song ID · optional
                <input
                  value={apple}
                  onChange={(e) => {
                    cancel();
                    id(e.target.value);
                  }}
                />
              </label>
            )}
            {query("Find lyrics", async (api: any, write: any, signal: any) => {
              if (!t.artist && p.source !== "LRCLIB · title-only")
                throw Error("Add an artist in Track details first.");
              let best = await api
                .recording(t)
                .lyrics(p.source, p.disabled, apple);
              signal.throwIfAborted();
              result(best);
              type(serialize(best.lines));
              write(
                best.source +
                  " · " +
                  levels[depth(best.lines)] +
                  " — review before saving",
              );
            })}
            {searching}
            <label>
              Import LRC, TTML, QRC or TXT
              <input
                type="file"
                accept=".lrc,.ttml,.xml,.qrc,.txt"
                onChange={async (e) => {
                  let f = e.target.files?.[0];
                  if (f) {
                    cancel();
                    type(await f.text());
                    result(null);
                  }
                }}
              />
            </label>
            <textarea
              aria-label="Lyrics editor"
              placeholder="Paste or edit lyrics here"
              value={text}
              onChange={(e) => {
                cancel();
                type(e.target.value);
                result(null);
              }}
            />
            {primary("Save lyrics", () => {
              try {
                let lines = info?.lines || parse(text, t.duration);
                patch({ lines, source: info?.source || "Local" });
                close();
                notify("Saved · " + levels[depth(lines)]);
              } catch (e: any) {
                log([e.message]);
                notify(e.message);
              }
            })}
            {t.lines?.length > 0 && (
              <div className="actions">
                {(depth(t.lines) > 1 ? ["LRC", "TXT"] : ["TXT"]).map((s) => (
                  <button
                    key={s}
                    onClick={() =>
                      download(
                        new Blob([serialize(t.lines, s === "TXT")], {
                          type: "text/plain",
                        }),
                        t.title + "." + s.toLowerCase(),
                      )
                    }
                  >
                    Export {s}
                  </button>
                ))}
              </div>
            )}
            {link("Lyrics settings", SlidersHorizontal)}
            {link("Online sources", Settings2)}
            {privacy}
            <a href="https://lrc.red" target="_blank">
              LRC.red
            </a>
          </>
        );
      case "Online sources":
        return (
          <>
            {privacy}
            {source}
            {sources.map((s, i) => (
              <label className="toggle" key={s}>
                {s}
                <input
                  type="checkbox"
                  checked={!p.disabled.includes(i)}
                  onChange={() => {
                    cancel();
                    change({
                      source: p.source === s ? "Automatic" : p.source,
                      disabled: p.disabled.includes(i)
                        ? p.disabled.filter((n: number) => n !== i)
                        : [...p.disabled, i],
                    });
                  }}
                />
              </label>
            ))}
            {pick("Cover source", "cover", ["Automatic", ...covers])}
            {toggle(
              "Automatically find missing covers for selected tracks",
              "autoCover",
            )}
            {toggle("Include MusicBrainz / CAA in auto cover search", "brainz")}
            <p>
              Providers are best effort. Some endpoints require keys for
              uncached queries. Direct experimental routes and the backup mirror
              can be unavailable. TheAudioDB uses its rate-limited test key.
            </p>
          </>
        );
      case "Storage & privacy":
        return (
          <>
            {privacy}
            <p>
              Remote audio and preview clips are requested only for playback.
              Local analysis and romanization never upload your audio or lyrics.
            </p>
            <h4>Library · {tracks.length} tracks</h4>
            {primary("Export backup", () =>
              task(async (_: any, write: any) => {
                await backup(tracks, p);
                write("Backup ready");
              }),
            )}
            <label>
              Restore backup (.zip)
              <input
                type="file"
                accept=".zip"
                onChange={(e) => {
                  let f = e.target.files?.[0];
                  if (f)
                    task(async (_: any, write: any, signal: any) => {
                      let { rows, settings } = await restore(f);
                      signal.throwIfAborted();
                      await restoreRecords(rows);
                      if (rows.some((r: any) => r.id === "sample"))
                        localStorage.removeItem("noSample");
                      change(settings);
                      write("Restored");
                      location.reload();
                    });
                }}
              />
            </label>
            <p>
              Restore adds missing tracks and replaces matching track records,
              preferences and playlists from the backup.
            </p>
            <h4>Response cache</h4>
            <p>
              {usage} Successful responses expire after seven days; misses after
              30 minutes.
            </p>
            <button
              onClick={async () => {
                await (await db).clear("cache");
                storage();
                notify("Cache cleared. Library preserved.");
              }}
            >
              Clear cache
            </button>
            {searching}
          </>
        );
    }
  }
  return (
    <dialog
      aria-label={modal}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sheet">
        <div className="dialogtitle">
          <h2>{modal}</h2>
          <button title="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="content">
          {body()}
          {message && (
            <div role="status" className="notice">
              {message}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
