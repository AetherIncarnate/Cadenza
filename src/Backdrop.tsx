import { useEffect, useRef, useState } from "react";
import { Kawarp } from "@kawarp/core";
export const defaults = {
  engine: "Kawarp",
  motion: true,
  extract: true,
  accent: "Artwork",
  intensity: 0.65,
  speed: 0.32,
};
const neutral = ["#514064", "#835881", "#443766"];
const accents: any = {
  Violet: "#9d66fc",
  Rose: "#ec739f",
  Ocean: "#3d97d5",
  Forest: "#489c81",
  Amber: "#f48b52",
};
export async function palette(src: string) {
  let image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  let c = document.createElement("canvas");
  c.width = c.height = 40;
  let ctx = c.getContext("2d")!;
  ctx.drawImage(image, 0, 0, 40, 40);
  let a = ctx.getImageData(0, 0, 40, 40).data;
  let groups = new Map<string, number[]>();
  for (let i = 0; i < a.length; i += 4) {
    let rgb = [a[i], a[i + 1], a[i + 2]];
    if (a[i + 3] < 100) continue;
    let k = rgb.map((x) => x >> 6).join("");
    let g = groups.get(k) || [0, 0, 0, 0];
    rgb.forEach((v, j) => (g[j] += v));
    g[3]++;
    groups.set(k, g);
  }
  let colors = [...groups.values()]
    .sort((a, b) => b[3] - a[3])
    .map((g) => g.slice(0, 3).map((v) => Math.round(v / g[3])));
  if (!colors.length) return neutral;
  let chosen = [colors[0]];
  for (let d of [125, 68, 25])
    for (let x of colors)
      if (
        chosen.length < 3 &&
        chosen.every((y) => Math.hypot(...x.map((v, j) => v - y[j])) > d)
      )
        chosen.push(x);
  while (chosen.length < 3) chosen.push(chosen[0]);
  return chosen.map(
    (x) => "#" + x.map((v) => v.toString(16).padStart(2, "0")).join(""),
  );
}
function metal(canvas: HTMLCanvasElement) {
  let gl = canvas.getContext("webgl", { alpha: false, antialias: false });
  if (!gl) throw Error();
  let p = gl.createProgram()!;
  let shaders = [
    `attribute vec2 pos;varying vec2 uv;void main(){uv=pos;gl_Position=vec4(pos,0.,1.);}`,
    `precision mediump float;varying vec2 uv;uniform float time,intensity;uniform vec3 a,b,c;void main(){vec2 q=uv;for(int i=1;i<6;i++){float k=float(i);q+=intensity*.55*vec2(sin(q.y*k+time),cos(q.x*k-time*.75))/k;}float f=.5+.5*sin(7.*q.x+3.*q.y+time);vec3 col=mix(mix(a,b,f),c,pow(f,6.));gl_FragColor=vec4(col+.25*pow(1.-f,16.),1.);}`,
  ].map((src, i) => {
    let s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    return s;
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error();
  gl.useProgram(p);
  let buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  let loc = gl.getAttribLocation(p, "pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  let colors: number[][] = [];
  let u = ["a", "b", "c", "time", "intensity"].map((n) =>
    gl.getUniformLocation(p, n),
  );
  return {
    frame(t: number, o: any, cs: string[]) {
      cs.forEach((s, i) => {
        let rgb = s
          .slice(1)
          .match(/../g)!
          .map((x, j) => {
            let v = parseInt(x, 16) / 255;
            return v * 0.08 + (colors[i]?.[j] ?? v) * 0.92;
          });
        colors[i] = rgb;
        gl.uniform3fv(u[i], rgb);
      });
      gl.uniform1f(u[3], t);
      gl.uniform1f(u[4], o.intensity);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteBuffer(buf);
      shaders.forEach((s) => gl.deleteShader(s));
      gl.deleteProgram(p);
    },
  };
}
export default function Backdrop({ track, options, update }: any) {
  let ref = useRef<HTMLCanvasElement>(null),
    [lost, setLost] = useState(0),
    [reduce, setReduce] = useState(
      matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  let { engine, motion, extract, accent } = options;
  let run = motion && !reduce;
  useEffect(() => {
    let m = matchMedia("(prefers-reduced-motion: reduce)"),
      fn = () => setReduce(m.matches);
    m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  }, []);
  useEffect(() => {
    if (!extract || !track.art || track.palette) return;
    let active = true;
    let timer = setTimeout(
      () =>
        palette(track.art)
          .catch(() => neutral)
          .then((cs) => {
            if (active) update(track.id, { palette: cs });
          }),
      80,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [track.id, track.art, extract, track.palette]);
  let colors = [...((extract && track.palette) || neutral)];
  if (accents[accent]) colors[1] = accents[accent];
  let state = useRef({ options, colors });
  state.current = { options, colors };
  useEffect(() => {
    if (!run) return;
    let c = ref.current!,
      k: Kawarp | undefined,
      m: ReturnType<typeof metal> | undefined,
      raf = 0,
      t = 0,
      last = 0,
      prev = "",
      dead = false;
    function hide() {
      cancelAnimationFrame(raf);
      c.style.opacity = "0";
    }
    function loss(e: Event) {
      e.preventDefault();
      hide();
    }
    function restore() {
      setLost((x) => x + 1);
    }
    function draw(now: number) {
      if (dead || document.hidden) return;
      try {
        let { options: o, colors: cs } = state.current;
        if (now - last >= 40) {
          t += Math.min(0.08, (now - last) / 1000) * o.speed;
          last = now;
          let key = cs.join() + o.intensity;
          if (k && key !== prev) {
            k.setOptions({ warpIntensity: o.intensity });
            if (!prev.startsWith(cs.join()))
              k.loadGradient([cs[2], cs[1], cs[0], cs[2], cs[1]], 29);
            prev = key;
          }
          k?.renderFrame(t);
          m?.frame(t, o, cs);
          if (
            c.style.opacity !== "1" &&
            !c.getContext("webgl")?.isContextLost()
          )
            c.style.opacity = "1";
        }
        raf = requestAnimationFrame(draw);
      } catch {
        hide();
      }
    }
    function visibility() {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(draw);
    }
    c.addEventListener("webglcontextlost", loss);
    c.addEventListener("webglcontextrestored", restore);
    try {
      if (engine === "Kawarp")
        k = new Kawarp(c, {
          transitionDuration: 1700,
          blurPasses: 6,
          saturation: 1.32,
          tintIntensity: 0,
        });
      else m = metal(c);
      document.addEventListener("visibilitychange", visibility);
      visibility();
    } catch {
      hide();
    }
    return () => {
      dead = true;
      hide();
      document.removeEventListener("visibilitychange", visibility);
      c.removeEventListener("webglcontextlost", loss);
      c.removeEventListener("webglcontextrestored", restore);
      try {
        k?.dispose();
        m?.dispose();
      } catch {}
    };
  }, [engine, lost, run]);
  return (
    <div
      className="backdrop"
      aria-hidden
      style={
        {
          "--tone1": colors[0],
          "--tone2": colors[1],
          "--tone3": colors[2],
        } as any
      }
    >
      {run && <canvas key={engine + lost} width={640} height={400} ref={ref} />}
      <div />
    </div>
  );
}
