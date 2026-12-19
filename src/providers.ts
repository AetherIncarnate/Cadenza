import { db, safe, dataURL } from "./media";
import { depth, normalize, parse, levels } from "./lyrics";
export const sources = [
  "LyricsPlus",
  "BetterLyrics",
  "PaxSenix · Apple Music",
  "LRCLIB · exact",
  "LRCLIB · search",
  "LRCLIB · title-only",
  "LRCLIB · native-script",
  "Unison · catalog",
  "LRC.red",
  "Music-utils",
  "BiniLyrics",
  "Unison · direct",
  "BetterLyrics · QQ",
  "BetterLyrics · KuGou",
  "LyricsPlus · Musixmatch",
  "LyricsPlus · Spotify",
  "LyricsPlus · backup (unverified)",
  "NetEase · experimental",
  "KuGou · experimental",
  "Genius · text",
  "Lyrics.ovh · text",
];
export const covers = [
  "LRC.red",
  "Music-utils",
  "TheAudioDB",
  "Apple / iTunes",
  "Deezer",
  "MusicBrainz / CAA",
];
const clean = (s: any) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const adb = "www.theaudiodb.com/api/v1/json/123/",
  utils = "music.gru0.dev/api/",
  uni = "unison.boidu.dev/lyrics",
  dee = "api.deezer.com/",
  recco = "api.reccobeats.com/v1/track/",
  enc = encodeURIComponent;
const dur = (x: any) =>
  +(
    x.durationMs / 1000 ||
    x.trackTimeMillis / 1000 ||
    x.intDuration / 1000 ||
    x.length / 1000 ||
    x.duration ||
    x.Duration ||
    0
  );
const name = (x: any) =>
  x.track_name ||
  x.trackName ||
  x.trackTitle ||
  x.song ||
  x.strTrack ||
  x.title ||
  x.SongName ||
  x.name;
const artist = (x: any) =>
  x.artistName ||
  x.artist_name ||
  x.artist?.name ||
  x.artist ||
  x.strArtist ||
  x.artists?.[0]?.name ||
  x["artist-credit"]?.[0]?.name ||
  x.SingerName;
const album = (x: any) =>
  x.collectionName ||
  x.albumName ||
  x.album?.title ||
  x.strAlbum ||
  x.album_name ||
  x.releases?.[0]?.title ||
  (typeof x.album === "string" ? x.album : "");
export function client(
  signal: AbortSignal,
  log: (msg: string) => void,
  force = false,
) {
  async function get(host: string, params: any = {}, key = ""): Promise<any> {
    let url = new URL("https://" + host);
    for (let [k, v] of Object.entries(params))
      if (v != null && v !== "") url.searchParams.set(k, String(v));
    const id = url.href,
      d = await db;
    signal.throwIfAborted();
    if (!key && !force) {
      let hit = await d.get("cache", id);
      if (hit?.until <= Date.now()) d.delete("cache", id).catch(() => {});
      if (hit?.until > Date.now()) {
        if (hit.miss) throw Error("Cached miss");
        return hit.value;
      }
    }
    const store = (value: any, miss = false) => {
      if (!key && !signal.aborted)
        d.put("cache", {
          id,
          value,
          miss,
          until: Date.now() + (miss ? 1800000 : 604800000),
        }).catch(() => {});
    };
    let res = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5600)]),
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: key ? { "X-API-KEY": key } : {},
    });
    if (!res.ok) {
      if (res.status === 404) store(null, true);
      throw Error(
        "HTTP " +
          res.status +
          ({
            401: " · key required",
            403: " · restricted",
            404: " · not found",
            429: " · rate limited",
            503: " · unavailable",
          }[res.status as 401] || ""),
      );
    }
    if (Number(res.headers.get("content-length")) > 5000000)
      throw Error("Response too large");
    let text = await res.text();
    if (
      !text ||
      /^\s*(<!doctype html|<html)/i.test(text) ||
      text.length > 5000000
    )
      throw Error("Invalid response");
    let value: any = text;
    try {
      value = JSON.parse(text);
    } catch {}
    signal.throwIfAborted();
    store(
      value,
      !value ||
        value.success === false ||
        (Array.isArray(value) && !value.length) ||
        value.results?.length === 0 ||
        value.data?.length === 0 ||
        value.hits?.length === 0 ||
        value.content?.length === 0,
    );
    return value;
  }
  const apple = async (term: string, id?: string) =>
    (
      await get(
        "itunes.apple.com/" + (id ? "lookup" : "search"),
        id ? { id } : { term, entity: "song", limit: 25 },
      )
    ).results || [];
  async function previews(term: string, profile = false) {
    let rows: any[] = [],
      bio = "",
      image = "";
    await Promise.all(
      ["Apple", "Deezer", ...(profile ? ["TheAudioDB"] : [])].map(async (s) => {
        try {
          let all;
          if (s === "Apple") all = await apple(term);
          else if (s === "Deezer") {
            if (profile) {
              let a = (await get(dee + "search/artist", { q: term })).data.find(
                (x: any) => clean(x.name) === clean(term),
              );
              if (!a) throw Error("No match");
              image = a.picture_big;
              all = (
                await get(dee + "artist/" + Number(a.id) + "/top", {
                  limit: 12,
                })
              ).data;
            } else all = (await get(dee + "search", { q: term })).data;
          } else {
            let a = (await get(adb + "search.php", { s: term })).artists?.find(
              (a: any) => clean(a.strArtist) === clean(term),
            );
            if (a) {
              bio = a.strBiographyEN;
              image = image || a.strArtistThumb;
            }
            return;
          }
          for (let x of all || []) {
            let url = x.previewUrl || x.preview;
            if (!safe(url) || (profile && clean(artist(x)) !== clean(term)))
              continue;
            rows.push({
              title: name(x),
              artist: artist(x),
              album: album(x),
              url,
              preview: s,
              cover: x.artworkUrl100 || x.album?.cover_medium,
            });
          }
          log(s + ": searched");
        } catch (e: any) {
          log(s + ": " + e.message);
        }
      }),
    );
    return { rows, bio, image };
  }
  function recording(track: any) {
    let { title, artist: a, album: al } = track,
      duration = track.preview ? 0 : Math.round(track.duration || 0),
      q = title + " " + a,
      params = { title, artist: a, album: al, duration: duration || undefined },
      lr = { track_name: title, artist_name: a },
      full = { ...lr, album_name: al, duration: duration || undefined };
    const match = (x: any, loose = false) =>
      !!x &&
      !!clean(title) &&
      clean(name(x)) === clean(title) &&
      (loose
        ? !!duration && !!dur(x) && Math.abs(dur(x) - duration) < 2
        : !!clean(a) && clean(artist(x)) === clean(a)) &&
      (!duration ||
        !dur(x) ||
        Math.abs(dur(x) - duration) <=
          Math.max(4, Math.min(8, duration * 0.03)));
    const ranked = (arr: any[] = [], loose = false) =>
      arr
        .filter((x) => match(x, loose))
        .sort((x, y) => {
          let rank = (z: any) =>
            ({ word: 4, syllable: 3, line: 2 })[z.timing_type as "word"] ||
            (z.syncedLyrics ? 2 : z.plainLyrics ? 1 : 0);
          return (
            rank(y) - rank(x) ||
            Math.abs(dur(x) - duration) - Math.abs(dur(y) - duration)
          );
        });
    const red = async () =>
      ranked((await get("lrc.red/search.json", { q })).hits).find((x) =>
        /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i.test(x.isrc),
      );
    const audioDB = async () =>
      ranked(
        (await get(adb + "searchtrack.php", { s: a, t: title })).track || [],
      )[0];
    const dz = async () => ranked((await get(dee + "search", { q })).data)[0];
    const mb = async () =>
      ranked(
        (
          await get("musicbrainz.org/ws/2/recording", {
            query: `recording:"${title}" AND artist:"${a}"`,
            fmt: "json",
            limit: 15,
          })
        ).recordings,
      )[0];
    async function lookup(i: number, id: string) {
      let r: any;
      const better = "lyrics-api.boidu.dev/",
        lrc = "lrclib.net/api/";
      if ([0, 14, 15, 16].includes(i)) {
        r = await get(
          (i === 16
            ? "lyricsplus-seven.vercel.app"
            : "lyricsplus.binimum.org") + "/v2/lyrics/get",
          {
            ...params,
            source:
              i === 14
                ? "musixmatch-word,musixmatch"
                : i === 15
                  ? "spotify"
                  : undefined,
          },
        );
        if (Array.isArray(r.lyrics) && ["Word", "Line"].includes(r.type)) {
          if (
            (r.metadata?.duration &&
              duration &&
              Math.abs(
                (r.metadata.duration > duration * 10
                  ? r.metadata.duration / 1000
                  : r.metadata.duration) - duration,
              ) > 8) ||
            (r.metadata?.title && clean(r.metadata.title) !== clean(title)) ||
            (r.metadata?.artist && clean(r.metadata.artist) !== clean(a))
          )
            throw Error("Recording mismatch");
          return normalize(
            r.lyrics.flatMap((l: any) => {
              let syll = l.syllabus || [],
                groups = [false, true].map((bg) => {
                  let words = syll
                    .filter((w: any) => !!w.isBackground === bg)
                    .map((w: any) => ({
                      t: w.time / 1000,
                      e: (w.time + w.duration) / 1000,
                      text: w.text,
                    }));
                  return {
                    t: words[0]?.t ?? l.time / 1000,
                    e: (l.time + l.duration) / 1000,
                    words,
                    text: words.length
                      ? words.map((w: any) => w.text).join("")
                      : bg
                        ? ""
                        : l.text,
                    bg: bg || l.element?.isBackground,
                    agent: l.element?.agent || l.element?.voice,
                  };
                });
              return groups;
            }),
            duration,
          );
        }
      } else if ([1, 12, 13].includes(i))
        r = await get(
          better + (i === 12 ? "qq/" : i === 13 ? "kugou/" : "") + "getLyrics",
          { s: title, a, al, d: duration || undefined },
        );
      else if (i === 2) {
        if (id && !/^\d+$/.test(id)) throw Error("Enter a numeric Apple ID");
        let x = ranked(await apple(q, id))[0];
        if (!x?.trackId) throw Error("No matching Apple recording");
        r = await get("lyrics.paxsenix.org/apple-music/lyrics", {
          id: x.trackId,
          ttml: true,
          v: 2,
        });
      } else if (i === 3) {
        r = await get(lrc + "get", full);
        if (!match(r)) throw Error("Recording mismatch");
      } else if (i <= 6) {
        r = ranked(
          await get(
            lrc + "search",
            i === 4 ? lr : i === 5 ? { track_name: title } : { q },
          ),
          i === 5,
        )[0];
      } else if (i === 7 || i === 11) {
        let x =
          i === 7 ? ranked((await get(uni + "/search", { q })).data)[0] : null;
        if (i === 7 && !x) throw Error("No exact entry");
        r = (
          await get(
            i === 7 ? uni + "/" + Number(x.id) : uni,
            i === 7
              ? {}
              : {
                  song: title,
                  artist: a,
                  album: al,
                  duration: duration || undefined,
                },
          )
        ).data;
        if (!match(r)) throw Error("Recording mismatch");
      } else if (i === 8) {
        let x = await red();
        if (x) r = await get("lrc.red/s/" + x.isrc + ".ttml");
      } else if (i === 9) {
        r = await get(utils + "lyrics/get", {
          ...full,
          include_rich_sync: true,
        });
        if (!match(r)) throw Error("Recording mismatch");
        let rich = r.richSync?.content;
        if (Array.isArray(rich?.lines) && (!rich.title || match(rich))) {
          return normalize(
            rich.lines.map(([t, e, text, parts]: any[]) => {
              let pos = 0,
                words = (parts || []).map(([t, e, s]: any[]) => {
                  let index = text.indexOf(s, pos);
                  let word = {
                    t,
                    e,
                    text: index < 0 ? s : text.slice(pos, index + s.length),
                  };
                  pos = index + s.length;
                  return word;
                });
              return { t, e, text, words };
            }),
            duration,
          );
        }
        if (typeof r.richSync === "string") r = r.richSync;
      } else if (i === 10) {
        let list = ranked(
          (
            await get("lyrics-api.binimum.org/", {
              track: title,
              artist: a,
              album: al,
              duration: duration || undefined,
            })
          ).results,
        );
        for (let x of list.slice(0, 3)) {
          if (!/^https:\/\/lrc\.red\/s\/[\w-]+\.ttml$/.test(x.lyricsUrl))
            continue;
          try {
            return parse(await get(x.lyricsUrl.slice(8)), duration);
          } catch {
            signal.throwIfAborted();
          }
        }
      } else if (i === 17) {
        let arr = (
          await get("music.163.com/api/search/get/web", {
            s: q,
            type: 1,
            limit: 15,
            offset: 0,
          })
        ).result.songs;
        let x = ranked(
          arr.map((x: any) => ({ ...x, duration: x.duration / 1000 })),
        )[0];
        if (x)
          r = (
            await get("music.163.com/api/song/lyric", {
              id: x.id,
              lv: -1,
              kv: -1,
              tv: -1,
            })
          ).lrc?.lyric;
      } else if (i === 18) {
        let x = ranked(
          (
            await get("songsearch.kugou.com/song_search_v2", {
              keyword: q,
              page: 1,
              pagesize: 20,
              platform: "WebFilter",
              format: "json",
            })
          ).data.lists,
        )[0];
        if (x)
          r = (
            await get("www.kugou.com/yy/index.php", {
              r: "play/getdata",
              hash: x.FileHash,
            })
          ).data?.lyrics;
      } else if (i === 19)
        r = await get("fetch-genius.samidy.workers.dev/", { title, artist: a });
      else r = await get("api.lyrics.ovh/v1/" + enc(a) + "/" + enc(title));
      if (!r) throw Error("No match");
      if (r.error) throw Error(String(r.message || r.error).slice(0, 120));
      if (
        i !== 5 &&
        typeof r === "object" &&
        ((name(r) && clean(name(r)) !== clean(title)) ||
          (artist(r) && clean(artist(r)) !== clean(a)) ||
          (dur(r) && duration && Math.abs(dur(r) - duration) > 8))
      )
        throw Error("Recording mismatch");
      if (r.instrumental) return [];
      let raw =
        typeof r === "string"
          ? r
          : r.ttml ||
            r.qrc ||
            r.lrc ||
            r.syncedLyrics ||
            r.plainLyrics ||
            r.lyrics?.ttml ||
            r.lyrics ||
            r.data?.ttml ||
            r.data?.lyrics;
      if (
        typeof raw !== "string" ||
        raw.trim().length < (i === 19 ? 80 : 3) ||
        /^\s*(error|not found|no lyrics|access denied)/i.test(raw)
      )
        throw Error("No usable lyrics");
      let lines = parse(raw, duration);
      if (i >= 19) lines = lines.map((l) => ({ ...l, t: null, words: [] }));
      return lines;
    }
    async function lyrics(selected: string, disabled: number[], id: string) {
      if (track.preview)
        throw Error("Previews are excerpts; full-track timing is unavailable.");
      let best: any;
      for (let [i, s] of sources.entries()) {
        if (
          disabled.includes(i) ||
          (selected !== "Automatic" && selected !== s)
        )
          continue;
        if (best && depth(best.lines) >= 2 && i >= 19) break;
        signal.throwIfAborted();
        log(s + " …");
        try {
          let lines = await lookup(i, id);
          signal.throwIfAborted();
          log(s + ": " + levels[depth(lines)]);
          if (!best || depth(lines) > depth(best.lines))
            best = { lines, source: s };
          if (depth(lines) === 3) break;
        } catch (e: any) {
          signal.throwIfAborted();
          log(s + ": " + e.message);
        }
      }
      if (!best)
        throw Error(
          "No verified match. Check title, artist and duration, or import lyrics.",
        );
      return best;
    }
    async function artwork(source: string, brainz: boolean) {
      let best: any = {},
        size = 0;
      let info: any = {};
      await Promise.all(
        covers.map(async (s, i) => {
          if (
            (source !== "Automatic" && source !== s) ||
            (i === 5 && !brainz && source !== s)
          )
            return;
          try {
            let x = [
              red,
              () => get(utils + "metadata/get", full),
              audioDB,
              async () => ranked(await apple(q))[0],
              dz,
              mb,
            ][i];
            let r = await x();
            if (!match(r)) throw Error("No match");
            let url =
              r.cover ||
              r.coverUrl ||
              r.strTrackThumb ||
              r.artworkUrl100?.replace("100x100", "1600x1600") ||
              r.album?.cover_xl;
            if (i === 2 && r.strAlbum) {
              let al = (
                await get(adb + "searchalbum.php", { s: a, a: r.strAlbum })
              ).album?.find(
                (y: any) =>
                  clean(y.strAlbum) === clean(r.strAlbum) &&
                  clean(y.strArtist) === clean(a),
              );
              url = al?.strAlbumThumb || url;
            }
            if (i === 5 && r.releases?.[0])
              url =
                "https://coverartarchive.org/release/" +
                r.releases[0].id +
                "/front";
            info.album ||= album(r);
            info.year ||=
              r.year ||
              r.intYearReleased ||
              r.releaseDate?.slice(0, 4) ||
              r["first-release-date"]?.slice(0, 4);
            info.genre ||= r.genre || r.strGenre || r.primaryGenreName;
            if (!safe(url)) throw Error("No cover");
            let resp = await fetch(url, {
              signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
              credentials: "omit",
              cache: force ? "reload" : "default",
              referrerPolicy: "no-referrer",
            });
            if (!resp.ok || !safe(resp.url)) throw Error("Image unavailable");
            let b = await resp.blob();
            if (!b.type.startsWith("image/") || b.size > 16000000)
              throw Error("Invalid image");
            let img = new Image();
            img.src = await dataURL(b);
            await img.decode();
            let area = img.naturalWidth * img.naturalHeight;
            if (area > size) {
              size = area;
              best = { art: img.src, palette: null, coverSource: s };
            }
            log(s + ": " + img.naturalWidth + " × " + img.naturalHeight);
          } catch (e: any) {
            log(s + ": " + e.message);
          }
        }),
      );
      signal.throwIfAborted();
      for (let k of Object.keys(info))
        if (!track[k] && info[k]) best[k] = info[k];
      if (!Object.keys(best).length)
        throw Error("No usable artwork or metadata found");
      return best;
    }
    async function features(key: string) {
      let results: any[] = [],
        explicit;
      let names = [
        "ReccoBeats",
        "GetSongBPM",
        "TheAudioDB",
        "Deezer",
        "AcousticBrainz · archive",
      ];
      await Promise.all(
        names.map(async (s, i) => {
          try {
            let x, bpm, k;
            if (!i) {
              x = ranked(
                (await get(recco + "search", { searchText: title })).content,
              )[0];
              if (x) {
                let f = await get(recco + enc(x.id) + "/audio-features");
                bpm = f.tempo;
                let note = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ")[f.key];
                if (note) k = note + (f.mode ? " major" : " minor");
              }
            }
            if (i === 1) {
              if (!key) return;
              x = ranked(
                (
                  await get(
                    "api.getsong.co/search/",
                    { type: "both", lookup: `song:${title} artist:${a}` },
                    key,
                  )
                ).search,
              )[0];
              if (x) {
                let f = (await get("api.getsong.co/song/", { id: x.id }, key))
                  .song;
                if (
                  ((f.title || f.name) && clean(name(f)) !== clean(title)) ||
                  (artist(f) && clean(artist(f)) !== clean(a))
                )
                  throw Error("Recording mismatch");
                bpm = f.tempo;
                k = f.key_of;
              }
            }
            if (i === 2) {
              x = await audioDB();
              bpm = x?.intBPM || x?.intTempo;
              k = x?.strKey || x?.strOpenKey;
            }
            if (i === 3) {
              x = await dz();
              if (x) {
                let f = await get(dee + "track/" + Number(x.id));
                bpm = f.bpm;
                explicit = f.explicit_lyrics;
              }
            }
            if (i === 4) {
              x = await mb();
              if (x) {
                let f = await get(
                  "acousticbrainz.org/api/v1/" + enc(x.id) + "/low-level",
                );
                if (
                  duration &&
                  Math.abs(f.metadata?.audio_properties?.length - duration) > 7
                )
                  throw Error("Different duration");
                bpm = f.rhythm?.bpm;
                if (f.tonal?.key_key)
                  k = f.tonal.key_key + " " + f.tonal.key_scale;
              }
            }
            if (!k && !(bpm > 0 && bpm < 500))
              throw Error("No matching features");
            results.push({
              origin: s,
              bpm: Math.round(bpm) || undefined,
              key: k,
            });
            log(s + ": candidate");
          } catch (e: any) {
            log(s + ": " + e.message);
          }
        }),
      );
      signal.throwIfAborted();
      return {
        candidates: results.sort(
          (x, y) => names.indexOf(x.origin) - names.indexOf(y.origin),
        ),
        explicit,
      };
    }
    return { lyrics, artwork, features };
  }
  return { recording, previews };
}
