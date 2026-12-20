import { toRomaji } from "wanakana";
import { pinyin } from "pinyin-pro";
export type Word = { t: number; e?: number; text: string };
export type Line = {
  t: number | null;
  e?: number;
  text: string;
  words: Word[];
  agent?: string;
  /** Advanced/pro LRC verse tags (v1–v4) become layout, never a label:
   * v1/v3 left, v2/v4 right. Overrides the global align when present. */
  align?: "left" | "center" | "right";
  bg?: boolean;
};
function sec(s: string | null) {
  if (!s) return NaN;
  if (s.endsWith("ms")) return parseFloat(s) / 1000;
  return s
    .replace(/s$/, "")
    .replace(",", ".")
    .split(":")
    .reduce((a, x) => a * 60 + Number(x), 0);
}
function flags(text: string) {
  const agent = text.match(/\{agent:([^}]+)\}/);
  // "v1:"–"v4:" verse tags mark left/right voices in advanced LRC files.
  // They are alignment, not speaker names — never render them as text.
  const verse = text.match(/^\s*v([1-4]):/i);
  return {
    agent: agent?.[1],
    align: verse
      ? verse[1] === "2" || verse[1] === "4"
        ? ("right" as const)
        : ("left" as const)
      : undefined,
    bg: /\{bg\}/i.test(text),
    text: text.replace(/\{agent:[^}]+\}|\{bg\}|^\s*v[1-4]:/gi, "").trim(),
  };
}
function ttml(xml: Document) {
  let lines: Line[] = [];
  if (xml.querySelector("parsererror"))
    throw Error(
      "TTML: " + xml.querySelector("parsererror")!.textContent?.slice(0, 170),
    );
  const attr = (p: Element, key: string) =>
    Array.from(p.attributes).find((a) => a.localName === key)?.value;
  for (let p of xml.getElementsByTagNameNS("*", "p")) {
    const parseNode = (el: Element, bg = false) => {
      let words: Word[] = [],
        text = "",
        extra: Element[] = [];
      function walk(node: Element) {
        for (let child of node.childNodes) {
          if (child.nodeType === 3) {
            const txt = child.textContent?.replace(/\s+/g, " ") || "";
            text += txt;
            if (words.length) words[words.length - 1].text += txt;
            continue;
          }
          if (!(child instanceof Element)) continue;
          if (attr(child, "role") === "x-bg") {
            extra.push(child);
            continue;
          }
          let t = sec(child.getAttribute("begin")),
            e =
              sec(child.getAttribute("end")) ||
              t + sec(child.getAttribute("dur"));
          if (!isFinite(t) || child.querySelector("[begin]")) {
            walk(child);
            continue;
          }
          let s = child.textContent || "";
          text += s;
          words.push({ t, e, text: s });
        }
      }
      walk(el);
      let start = sec(el.getAttribute("begin"));
      let t = isFinite(start)
        ? start
        : (words[0]?.t ?? sec(p.getAttribute("begin")));
      if (text.trim() && !isFinite(t))
        throw Error(
          "TTML: missing or invalid begin time on paragraph or words.",
        );
      let e = sec(el.getAttribute("end")) || t + sec(el.getAttribute("dur"));
      if (text.trim())
        lines.push({
          text: text.trim(),
          words,
          t,
          e,
          agent: attr(el, "agent") || attr(p, "agent"),
          bg: bg || attr(el, "role") === "x-bg",
        });
      extra.forEach((x) => parseNode(x, true));
    };
    parseNode(p);
  }
  if (!lines.length)
    throw Error(
      "TTML contains no readable paragraphs. Check <p> tags and timing.",
    );
  return lines;
}
export function normalize(lines: Line[], duration?: number) {
  let seen = new Set();
  let out = lines.filter((l) => {
    let k = [l.t, l.text, l.agent, l.align, !!l.bg].join("|");
    if (!l.text?.trim() || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!out.length) throw Error("No usable lyrics");
  if (out.length > 5000) throw Error("Too many lyric lines");
  out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  let max = duration ? duration + 5 : 86400;
  for (let [i, l] of out.entries()) {
    if (l.t === null) {
      l.words = [];
      continue;
    }
    if (!isFinite(l.t) || l.t < 0 || l.t > max || (l.e && l.e > max))
      throw Error("Lyric timing does not match this recording");
    let next = out[i + 1]?.t;
    let end =
      l.e && l.e > l.t
        ? l.e
        : next && next > l.t
          ? next
          : Math.min(l.t + 4, max);
    l.e = end;
    if (l.words.some((w) => w.t > max || (w.e && w.e > max)))
      throw Error("Word timing exceeds track duration");
    if (
      l.words.some(
        (w, j) => !isFinite(w.t) || w.t < l.t! - 0.1 || w.t < l.words[j - 1]?.t,
      ) ||
      l.words
        .map((w) => w.text)
        .join("")
        .trim() !== l.text.trim()
    )
      l.words = [];
    l.words.forEach((w, j) => {
      if (!w.e || w.e <= w.t)
        w.e = Math.max(w.t + 0.05, l.words[j + 1]?.t || end);
    });
  }
  return out;
}
export function parse(raw: string, duration?: number): Line[] {
  if (raw.length > 2000000) throw Error("Lyrics file too large");
  let lines: Line[] = [];
  raw = raw.trim();
  if (/^<\?xml|^<(?:\w+:)?(?:tt|QrcInfos|Lyric_1)\b/i.test(raw)) {
    let xml = new DOMParser().parseFromString(raw, "application/xml"),
      q = xml.querySelector("Lyric_1");
    if (!q) return normalize(ttml(xml), duration);
    raw = (q.getAttribute("LyricContent") || q.textContent || "").replace(
      /\s*(?=\[\d+,\d+\])/g,
      "\n",
    );
  }
  const blocks = Array.from(
    raw.matchAll(
      /^(?:\[)?((?:\d+:)?\d+:\d+[.,]\d+)(?:\])?\s*(?:-->|–|-)\s*\[?((?:\d+:)?\d+:\d+[.,]\d+)\]?[^\S\n]*\n([\s\S]*?)(?=\r?\n\s*\r?\n|$)/gm,
    ),
  );
  if (blocks.length) {
    for (let b of blocks) {
      let f = flags(b[3]),
        t = sec(b[1]),
        e = sec(b[2]);
      if (e <= t) throw Error("Invalid time block");
      lines.push({ ...f, t, e, words: [] });
    }
    return normalize(lines, duration);
  }
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  let plain: Line[] = [];
  for (let row of raw.split(/\r?\n/)) {
    row = row.trim();
    if (!row || /^\[(ar|ti|au|al|by|length|offset|re|ve|language):/i.test(row))
      continue;
    let q = row.match(/^\[(\d+),(\d+)\](.*)/);
    if (q) {
      let f = flags(q[3]);
      if (/^\(\d+,\d+,\d+\)/.test(f.text)) {
        let words = Array.from(
          f.text.matchAll(/\((\d+),(\d+),\d+\)([^()]*)/g),
          (m) => ({
            text: m[3],
            t: (+q[1] + +m[1]) / 1000,
            e: (+q[1] + +m[1] + +m[2]) / 1000,
          }),
        );
        lines.push({
          ...f,
          t: +q[1] / 1000,
          e: (+q[1] + +q[2]) / 1000,
          words,
          text: words.map((w) => w.text).join(""),
        });
        continue;
      }
      let words = Array.from(
        f.text.matchAll(/(.*?)\((\d+),(\d+)(?:,\d+)?\)/g),
        (m) => ({ text: m[1], t: +m[2] / 1000, e: (+m[2] + +m[3]) / 1000 }),
      );
      lines.push({
        ...f,
        t: +q[1] / 1000,
        e: (+q[1] + +q[2]) / 1000,
        text: words.length ? words.map((w) => w.text).join("") : f.text,
        words,
      });
      continue;
    }
    row = row
      .replace(
        /^(\{(?:agent:[^}]+|bg)\}|v[1-4]:)\s*(\[\d+:\d+[^\]]*\])/i,
        "$2$1",
      )
      .replace(/\[(\d+:\d+):(\d+)\]/g, "[$1.$2]")
      .replace(/\{(\d+:\d+(?:\.\d+)?)\}/g, "<$1>");
    let stamps: number[] = [];
    row = row.replace(/^(?:\[\d+:\d+(?:[.,]\d+)?\])+/, (all) => {
      for (let m of all.matchAll(/\[([^\]]+)\]/g)) stamps.push(sec(m[1]));
      return "";
    });
    let f = flags(row);
    let marks = Array.from(f.text.matchAll(/[<\[](\d+:\d+(?:[.,]\d+)?)[>\]]/g));
    if (!stamps.length && marks.length) stamps.push(sec(marks[0][1]));
    if (!stamps.length) {
      plain.push({ ...f, t: null, words: [] });
      continue;
    }
    for (let stamp of stamps) {
      let words: Word[] = [],
        t = Math.max(0, stamp + offset),
        prev = t,
        index = 0;
      for (let m of marks) {
        let text = f.text.slice(index, m.index),
          end = sec(m[1]) + offset + stamp - stamps[0];
        if (text) words.push({ text, t: prev, e: end });
        prev = end;
        index = m.index! + m[0].length;
      }
      if (marks.length && f.text.slice(index))
        words.push({ text: f.text.slice(index), t: prev });
      lines.push({
        ...f,
        t,
        words,
        text: words.length
          ? words
              .map((w) => w.text)
              .join("")
              .trim()
          : f.text,
      });
    }
  }
  if (!lines.length && plain.some((l) => /^\[\d+[:.,]/.test(l.text)))
    throw Error("Malformed lyric timestamp");
  return normalize(lines.length ? lines : plain, duration);
}
export function depth(l: Line[]) {
  return !l.length
    ? 0
    : l.some((x) => x.words.length)
      ? 3
      : l[0].t !== null
        ? 2
        : 1;
}
export const levels = [
  "Instrumental",
  "Unsynchronized",
  "Line sync",
  "Word sync",
];
function stamp(t: number) {
  let ms = Math.round(t * 1000);
  return (
    String(Math.floor(ms / 60000)).padStart(2, "0") +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
}
export function serialize(lines: Line[], txt = false) {
  return lines
    .map(
      (l) =>
        (!txt && l.t !== null ? "[" + stamp(l.t) + "]" : "") +
        (l.agent
          ? `{agent:${l.agent}}`
          : l.align === "right"
            ? "v2:"
            : l.align === "left"
              ? "v1:"
              : "") +
        (l.bg ? "{bg}" : "") +
        (!txt && l.words.length
          ? l.words
              .map(
                (w, i) =>
                  `<${stamp(w.t)}>${w.text}` +
                  (w.e && l.words[i + 1] && w.e < l.words[i + 1].t
                    ? `<${stamp(w.e)}>`
                    : ""),
              )
              .join("") + `<${stamp(l.words[l.words.length - 1].e!)}>`
          : l.text),
    )
    .join("\n");
}
let tokenizer: Promise<any> | undefined;
export async function romanize(lines: Line[], mode: string) {
  const jp =
    mode === "Japanese → romaji" ||
    (mode === "Auto" && lines.some((l) => /[ぁ-ヿ]/.test(l.text)));
  if (jp && !tokenizer)
    tokenizer = new Promise((ok, bad) => {
      let s = document.createElement("script");
      s.src = "./kuromoji.js";
      s.onerror = bad;
      s.onload = () =>
        (window as any).kuromoji
          .builder({ dicPath: "./dict/" })
          .build((e: any, t: any) => (e ? bad(e) : ok(t)));
      document.head.append(s);
    });
  let tok = jp ? await tokenizer : null;
  return lines.map((l) =>
    !/[ぁ-ヿ一-龯]/.test(l.text)
      ? ""
      : jp
        ? tok
            .tokenize(l.text)
            .map((v: any) => toRomaji(v.reading || v.surface_form))
            .join(" ")
        : pinyin(l.text),
  );
}
