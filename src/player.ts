import { useState, useEffect, useRef } from "react";
import { decode, wav, safe } from "./media";
export const presets: any = {
  Flat: [0, 0, 0, 0, 0],
  "Bass boost": [7, 4, 0, 0, 0],
  "Bass & treble": [6, 3, 0, 3, 6],
  Vocal: [-3, 0, 4, 4, 1],
  "Treble boost": [0, 0, 0, 4, 7],
  "Lo-fi": [1, 2, 1, -5, -12],
};
export function clock(n: number) {
  n = isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
export function usePlayer(
  t: any,
  p: any,
  change: any,
  update: any,
  notify: any,
  next: any,
) {
  const local = useRef<HTMLAudioElement>(null),
    remote = useRef<HTMLAudioElement>(null),
    audio = t.url ? remote : local,
    preview = useRef<HTMLAudioElement>(null),
    [now, tick] = useState(0),
    [playing, set] = useState(false),
    [waiting, wait] = useState(false),
    [sleep, setSleep] = useState(0),
    [loop, setLoop] = useState<number[]>([]),
    auto = useRef(false),
    eq = useRef<any>(null),
    resume = useRef(Number(localStorage.getItem("position") || 0)),
    gen = useRef(0),
    latest = useRef<any>(null),
    timer = useRef<any>(0),
    broken = useRef(false);
  function buffer() {
    if (!auto.current && audio.current?.paused) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => wait(true), 650);
  }
  function clear() {
    clearTimeout(timer.current);
    wait(false);
  }
  function stopPreview() {
    preview.current?.pause();
  }
  function enhance() {
    let a = audio.current!;
    if (t.url) return;
    try {
      if (!eq.current && p.preset !== "Flat") {
        let ctx = new AudioContext(),
          source = ctx.createMediaElementSource(a),
          last: any = source;
        let filters = [70, 240, 1000, 3500, 11000].map((f, i) => {
          let b = ctx.createBiquadFilter();
          b.type = i === 0 ? "lowshelf" : i === 4 ? "highshelf" : "peaking";
          b.frequency.value = f;
          last.connect(b);
          last = b;
          return b;
        });
        last.connect(ctx.destination);
        eq.current = { ctx, filters };
      }
      if (eq.current) {
        eq.current.ctx.resume();
        eq.current.filters.forEach(
          (b: any, i: number) => (b.gain.value = presets[p.preset][i]),
        );
      }
    } catch {
      notify("Equalizer unavailable in this browser");
    }
  }
  function play() {
    let a = audio.current;
    if (!a) return;
    if (t.url && !a.hasAttribute("src")) {
      if (!safe(t.url)) {
        notify("Invalid remote URL");
        return;
      }
      a.src = t.url;
      a.playbackRate = p.speed;
    }
    stopPreview();
    enhance();
    auto.current = true;
    buffer();
    let stamp = gen.current;
    a.play().catch((e) => {
      if (stamp !== gen.current || e.name === "AbortError") return;
      clear();
      if (e.name === "NotAllowedError")
        notify("Tap play to allow audio in this browser.");
      else if (broken.current)
        notify("Playback unsupported. Try another format.");
    });
  }
  function toggle() {
    let a = audio.current!;
    if (!t.id) return;
    if (a.paused) play();
    else {
      a.pause();
      auto.current = false;
      clear();
    }
  }
  function seek(x: number) {
    let a = audio.current!;
    if (t.url && !a.hasAttribute("src")) {
      notify("Play remote audio before seeking.");
      return;
    }
    let max = a.duration || t.duration || Infinity;
    let to = Math.max(0, Math.min(x, max));
    try {
      a.currentTime = to;
      tick(to);
      if (to >= max && a.paused) auto.current = false;
    } catch {
      notify("Load the track before seeking.");
    }
  }
  latest.current = { audio, loop, sleep, next, t, update, p, play, change };
  useEffect(() => {
    let a = audio.current!;
    if (!a) return;
    let token = ++gen.current,
      url = "",
      tried = false;
    broken.current = false;
    let start =
      resume.current ||
      (t.id === "sample" && !localStorage.getItem("cadenza") ? 72 : 0);
    resume.current = 0;
    setLoop([]);
    tick(start);
    set(false);
    clear();
    stopPreview();
    let alive = () => gen.current === token;
    function source(src: string) {
      if (url) URL.revokeObjectURL(url);
      url = src.startsWith("blob:") ? src : "";
      a.src = src;
      a.playbackRate = latest.current.p.speed;
      if (auto.current) latest.current.play();
    }
    a.onloadedmetadata = () => {
      if (isFinite(a.duration)) {
        if (Math.abs((t.duration || 0) - a.duration) > 0.05)
          latest.current.update(t.id, { duration: a.duration });
        if (start > 0 && start < a.duration) a.currentTime = start;
        start = 0;
      }
      a.playbackRate = latest.current.p.speed;
    };
    a.ontimeupdate = () => {
      let l = latest.current.loop;
      if (
        document.hidden &&
        !a.paused &&
        l.length === 2 &&
        a.currentTime >= l[1]
      )
        a.currentTime = l[0];
    };
    a.onwaiting = buffer;
    a.oncanplay = clear;
    a.onplaying = () => {
      set(true);
      clear();
      if (
        !latest.current.t.recent ||
        Date.now() - latest.current.t.recent > 10000
      )
        latest.current.update(t.id, { recent: Date.now() });
    };
    a.onpause = () => {
      set(false);
      clear();
    };
    a.onended = () => {
      let { sleep, next, loop } = latest.current;
      if (sleep === -1) {
        setSleep(0);
        auto.current = false;
        return;
      }
      if (loop.length === 2) {
        seek(loop[0]);
        latest.current.play();
      } else next(1, true);
    };
    a.onerror = async () => {
      if (!alive()) return;
      if ((t.file || t.sample) && !tried) {
        tried = true;
        buffer();
        try {
          let raw: Blob =
            t.file || (await fetch(t.sample).then((r) => r.blob()));
          let b = await decode(raw);
          if (alive()) source(URL.createObjectURL(wav(b)));
          return;
        } catch {}
      }
      if (!alive()) return;
      broken.current = true;
      auto.current = false;
      clear();
      set(false);
      notify(
        t.preview
          ? "Preview expired or unavailable. Search again."
          : t.url
            ? "Cannot play this address. Check the network and direct audio URL."
            : "Playback unsupported. The original file is still in your library.",
      );
    };
    if (t.file) source(URL.createObjectURL(t.file));
    else if (t.sample) source(t.sample);
    else if (safe(t.url)) {
      if (auto.current) source(t.url);
      else {
        a.preload = "none";
      }
    } else if (t.id) notify("Media unavailable. Re-import this track.");
    return () => {
      gen.current++;
      a.ontimeupdate =
        a.onplaying =
        a.onended =
        a.onerror =
        a.onwaiting =
        a.oncanplay =
        a.onpause =
        a.onloadedmetadata =
          null;
      a.pause();
      a.removeAttribute("src");
      a.load();
      if (url) URL.revokeObjectURL(url);
      clearTimeout(timer.current);
    };
  }, [t.id]);
  useEffect(() => {
    let a = audio.current!;
    if (a) {
      a.volume = p.volume;
      a.playbackRate = p.speed;
      if (a.hasAttribute("src") && playing) enhance();
    }
  }, [p.speed, p.volume, p.preset, t.id, playing]);
  useEffect(() => {
    let raf = 0,
      last = 0,
      stored = 0;
    let step = (time: number) => {
      let a = latest.current.audio.current;
      if (a && time - last > 28 && a.readyState) {
        last = time;
        let l = latest.current.loop;
        if (!a.paused && l.length === 2 && a.currentTime >= l[1])
          a.currentTime = l[0];
        tick(a.currentTime);
        if (time - stored > 1200) {
          stored = time;
          try {
            if (localStorage.getItem("position") !== String(a.currentTime))
              localStorage.setItem("position", String(a.currentTime));
          } catch {
            /* Private storage can be unavailable. */
          }
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      eq.current?.ctx.close();
    };
  }, []);
  useEffect(() => {
    if (sleep <= 0) return;
    let timer = setTimeout(
      () => {
        latest.current.audio.current?.pause();
        stopPreview();
        setSleep(0);
        notify("Sleep timer finished");
      },
      Math.max(0, sleep - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sleep]);
  return {
    audio,
    local,
    remote,
    preview,
    now,
    playing,
    waiting,
    play,
    toggle,
    seek,
    loop,
    setLoop,
    sleep,
    setSleep,
    auto,
    stopPreview,
    resume,
  };
}
