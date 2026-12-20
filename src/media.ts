import { openDB } from "idb";
import { parseBlob } from "music-metadata";
import { zip, unzip, strToU8, strFromU8 } from "fflate";
export const db = openDB("Cadenza", 53, {
  upgrade(d) {
    for (const s of ["tracks", "media", "cache"])
      if (!d.objectStoreNames.contains(s))
        d.createObjectStore(s, { keyPath: "id" });
  },
});
export const extensions =
  "mp3 wav wave flac aac alac m4a m4b mp4 ogg oga opus aif aiff aifc wma ape wv tta tak dsf dff ac3 eac3 dts amr 3gp 3g2 midi mid webm mka caf au pcm mpc m4p mp2 mpeg mpga m4r ogv mov mkv"
    .split(" ")
    .map((x) => "." + x)
    .join(",");
export function safe(url: string) {
  try {
    let u = new URL(url);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.hostname.includes(".") &&
      !/(\.local$|\.localhost$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^0\.)/i.test(
        u.hostname,
      ) &&
      !/(^|\.)(youtube\.com|youtu\.be|spotify\.com|soundcloud\.com)$/.test(
        u.hostname,
      ) &&
      !/\.html?$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}
export async function save(track: any, media = false, artChanged = false) {
  let { file, art, sample, ...meta } = track;
  const d = await db,
    tx = d.transaction(["tracks", "media"], "readwrite");
  tx.objectStore("tracks").put(meta);
  if (media && file) tx.objectStore("media").put({ id: track.id, file });
  if (
    (media || artChanged) &&
    art &&
    (track.id !== "sample" || meta.coverSource)
  )
    tx.objectStore("media").put({ id: "art:" + track.id, art });
  await tx.done;
}
export async function load() {
  let d = await db;
  let rows = await d.getAll("tracks");
  return Promise.all(
    rows.map(async (r) => {
      let inline = r.file || r.blob || r.audioBlob || r.audio,
        oldArt = r.art;
      r.file =
        inline instanceof Blob ? inline : (await d.get("media", r.id))?.file;
      r.art = oldArt || (await d.get("media", "art:" + r.id))?.art;
      delete r.sample;
      // Legacy advanced-LRC saves stored the v1–v4 verse tag as a speaker
      // agent; it is alignment (v1/v3 left, v2/v4 right), never a label.
      for (let l of r.lines || []) {
        if (l.agent && /^v[1-4]$/i.test(l.agent)) {
          l.align = /^v[24]$/i.test(l.agent) ? "right" : "left";
          delete l.agent;
        }
      }
      if (inline instanceof Blob || oldArt) {
        delete r.blob;
        delete r.audio;
        delete r.audioBlob;
        await save(r, true);
      }
      return r;
    }),
  );
}
export function download(b: Blob, name: string) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = name.replace(/[^\p{L}\p{N} ._-]/gu, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
export async function backup(tracks: any[], settings: any) {
  let files: any = {},
    rows = [];
  for (let { file, ...t } of tracks) {
    if (t.id === "sample") {
      delete t.sample;
      if (!t.coverSource) delete t.art;
    }
    if (file) {
      t.media = "media/" + rows.length;
      t.mime = file.type;
      files[t.media] = new Uint8Array(await file.arrayBuffer());
    }
    rows.push(t);
  }
  files["library.json"] = strToU8(JSON.stringify({ rows, settings }));
  return new Promise<void>((ok, bad) =>
    zip(files, { level: 0 }, (err, data) => {
      if (err) return bad(err);
      download(new Blob([data as BlobPart]), "Cadenza.zip");
      ok();
    }),
  );
}
export async function restore(b: File) {
  let data: any = await new Promise(async (ok, bad) => {
    try {
      unzip(
        new Uint8Array(await b.arrayBuffer()),
        {
          filter: (f) =>
            f.name === "library.json" || /^media\/\d+$/.test(f.name),
        },
        (e, r) => (e ? bad(e) : ok(r)),
      );
    } catch (e) {
      bad(e);
    }
  });
  let { rows, settings } = JSON.parse(strFromU8(data["library.json"]));
  if (
    !Array.isArray(rows) ||
    !settings ||
    !Array.isArray(settings.lists) ||
    !Array.isArray(settings.queue) ||
    !Array.isArray(settings.disabled) ||
    !settings.lists.every(
      (l: any) => typeof l.name === "string" && Array.isArray(l.ids),
    )
  )
    throw Error("Invalid backup");
  for (let r of rows) {
    if (
      typeof r.id !== "string" ||
      !r.id ||
      r.id.includes(":") ||
      (r.lines &&
        (!Array.isArray(r.lines) ||
          r.lines.some(
            (l: any) => typeof l.text !== "string" || !Array.isArray(l.words),
          ))) ||
      typeof r.title !== "string" ||
      (r.url && !safe(r.url)) ||
      (r.media && !data[r.media]) ||
      (r.art && !/^data:image\//.test(r.art))
    )
      throw Error("Invalid track in backup");
    delete r.sample;
    delete r.file;
    if (r.media) r.file = new Blob([data[r.media]], { type: r.mime });
    delete r.media;
    delete r.mime;
  }
  return { rows, settings };
}
export async function restoreRecords(rows: any[]) {
  let d = await db;
  let tx = d.transaction(["tracks", "media"], "readwrite");
  for (let { file, art, ...meta } of rows) {
    tx.objectStore("tracks").put(meta);
    if (file) tx.objectStore("media").put({ id: meta.id, file });
    if (art) tx.objectStore("media").put({ id: "art:" + meta.id, art });
    else tx.objectStore("media").delete("art:" + meta.id);
  }
  await tx.done;
}
export function dataURL(b: Blob) {
  return new Promise<string>((ok, bad) => {
    let f = new FileReader();
    f.onload = () => ok(String(f.result));
    f.onerror = bad;
    f.readAsDataURL(b);
  });
}
async function fingerprint(file: File) {
  if (!crypto.subtle) return file.name + ":" + file.size;
  let sample =
    file.size < 30000000
      ? file
      : new Blob([
          file.slice(0, 65536),
          file.slice(file.size / 2, file.size / 2 + 65536),
          file.slice(-65536),
        ]);
  let digest = await crypto.subtle.digest(
    "SHA-256",
    await sample.arrayBuffer(),
  );
  return file.size + ":" + [...new Uint8Array(digest)].join("-");
}
export async function read(file: File) {
  let [first, ...rest] = file.name.replace(/\.[^.]+$/, "").split(" - ");
  // Fast phase: identity only, so the row can appear and play immediately.
  // Tags and artwork are filled in later by enrich().
  return {
    id: crypto.randomUUID(),
    file,
    title: rest.length ? rest.join(" - ") : first,
    artist: rest.length ? first : "",
    added: Date.now(),
    fingerprint: await fingerprint(file),
  };
}
/** Background phase: parse tags + artwork into a track built by read(). */
export async function enrich(t: any) {
  try {
    let { common: c, format } = await parseBlob(t.file);
    Object.assign(t, {
      title: c.title || t.title,
      artist: c.artist || t.artist,
      album: c.album,
      year: c.year,
      genre: c.genres?.join(", "),
      duration: format.duration,
      bpm: c.bpm,
      key: c.key,
      origin: c.bpm || c.key ? "Embedded tags" : "",
      codec: format.codec,
    });
    let p = c.picture?.[0];
    if (p)
      t.art = await dataURL(new Blob([p.data as BlobPart], { type: p.format }));
  } catch {
    t.warning = "Metadata unavailable";
  }
}
export function wav(b: AudioBuffer) {
  let n = b.numberOfChannels,
    len = b.length * n * 2,
    buf = new ArrayBuffer(44 + len),
    v = new DataView(buf);
  function str(p: number, s: string) {
    for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i));
  }
  function u(p: number, x: number) {
    v.setUint32(p, x, true);
  }
  str(0, "RIFF");
  u(4, 36 + len);
  str(8, "WAVEfmt ");
  u(16, 16);
  u(20, 1 + n * 65536);
  u(24, b.sampleRate);
  u(28, b.sampleRate * n * 2);
  u(32, n * 2 + 16 * 65536);
  str(36, "data");
  u(40, len);
  let pcm = new Int16Array(buf, 44);
  for (let k = 0; k < n; k++) {
    let a = b.getChannelData(k);
    for (let i = 0; i < a.length; i++)
      pcm[i * n + k] = Math.min(1, Math.max(-1, a[i])) * 32767;
  }
  return new Blob([buf], { type: "audio/wav" });
}
export async function decode(file: Blob, short = false) {
  let ctx = new OfflineAudioContext(2, 1, short ? 16000 : 44100);
  let input = short ? file.slice(0, 6000000) : file;
  try {
    return await ctx.decodeAudioData(await input.arrayBuffer());
  } catch {
    let decoder = (await import("@audio/decode")).default;
    let { channelData, sampleRate } = await decoder(input);
    let b = ctx.createBuffer(
      channelData.length,
      channelData[0].length,
      sampleRate,
    );
    channelData.forEach((data, i) => b.getChannelData(i).set(data));
    return b;
  }
}
export async function tempo(file: Blob) {
  let b = await decode(file, true),
    x = b.getChannelData(0),
    env = [],
    last = 0;
  for (let i = 0; i < Math.min(x.length - 160, 16000 * 45); i += 160) {
    let val = 0;
    for (let j = i; j < i + 160; j++) val += x[j] * x[j];
    env.push(Math.max(0, val - last));
    last = val;
  }
  let best = 0,
    bpm = 0;
  for (let lag = 32; lag <= 90; lag++) {
    let score = 0;
    for (let i = lag; i < env.length; i++) score += env[i] * env[i - lag];
    if (score > best) {
      best = score;
      bpm = Math.round(6000 / lag);
    }
  }
  if (!bpm) throw Error("No clear beat");
  return bpm;
}
