/* 流體場景：主題裡「會流動」的那幾款的底圖（WebGL，自己寫的著色器）。
   一個 App 只有一張：畫在外殼最底下，裡面每一格（文獻庫、閱讀頁、筆記）都是透的，所以流過去是連續的一整片。
   顏色跟著 css/flux.css 裡那個主題的基本色走；這裡只管「形」和光。

   不能拖慢閱讀——所以它不是一直在動：
   - 平常是靜止的一格畫面，一格都不算。換分頁、開總覽、換主題、滑過文獻庫時給它一點力（kick），流個一兩秒自己慢慢停下來；
   - AI 在回答的時候慢慢地流，看得出它在做事；
   - 打字、捲動的時候停住；視窗看不到、不在前面也停；
   - 解析度是畫面的一半（本來就是柔的），一秒最多三十幾格。
   PR.flux：mount(父元素)、set(場景, 深色)、kick(力道 0–1)、point(x, y)、hold(毫秒)、busy(開關)、mode("react"|"live"|"still")；
   FoliFlux.paint(canvas, 場景, 深色, 時間, 倍率) 畫一張靜止的（預覽卡、scripts/build_flux.cjs 做後備圖）。 */
(function (root) {
  "use strict";
  const HEAD = /* i18n-ok 著色器 */ `#version 300 es
precision highp float;
uniform vec2 uR; uniform float uT; uniform vec2 uP; uniform float uK; uniform float uD; uniform float uS;
out vec4 o;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// 會在原地翻騰的雜訊：每個格點的方向跟著時間轉，不是整片平移——流體才會是「湧」的
float fn(vec2 p, float t){ vec2 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6. - 15.) + 10.); vec4 a = 6.2831853 * vec4(hash(i), hash(i + vec2(1., 0.)), hash(i + vec2(0., 1.)), hash(i + 1.)) + t;
  return mix(mix(dot(vec2(cos(a.x), sin(a.x)), f), dot(vec2(cos(a.y), sin(a.y)), f - vec2(1., 0.)), u.x), mix(dot(vec2(cos(a.z), sin(a.z)), f - vec2(0., 1.)), dot(vec2(cos(a.w), sin(a.w)), f - 1.), u.x), u.y); }
float rnd(vec2 p){ uvec2 q = uvec2(p) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2654435761u; n ^= n >> 13; return float(n) * (1. / 4294967295.); }
vec3 mix3(vec3 a, vec3 b, vec3 c, float x){ return x < .5 ? mix(a, b, x * 2.) : mix(b, c, x * 2. - 1.); }
vec3 spec(float x){ return .5 + .5 * cos(6.2831853 * (x + vec3(.0, .33, .62))); }  // 薄膜干涉那種虹彩
`;
  const TAIL = /* i18n-ok 著色器 */ `
void main(){
  vec2 uv = gl_FragCoord.xy / uR, p = (gl_FragCoord.xy - .5 * uR) / uR.y * uS;
  vec2 m = (uP - .5) * vec2(uR.x / uR.y, 1.) * uS, d = p - m; float w = exp(-dot(d, d) * 5.);
  p -= d * w * (.10 + .22 * uK);                              // 滑鼠附近被輕輕推開
  vec3 c = scene(p, uv, uT);
  c += (rnd(gl_FragCoord.xy + 17.) - .5) * mix(.020, .030, uD);  // 細顆粒：不會有一圈圈的色階
  o = vec4(c, 1.);
}`;
  const SCENES = {
    /* 液態鉻：和標誌同一種材質。黑鉻的面、攝影棚的燈條，邊緣把光拆成一點點虹彩 */
    metal: /* i18n-ok */ `
float hgt(vec2 p, float t){ vec2 q = p * .80 + vec2(.35, .12);
  for (int i = 1; i <= 4; i++) { float f = float(i); q.x += .70 / f * sin(f * 1.16 * q.y + t * .30 + f * 1.9); q.y += .60 / f * cos(f * 1.06 * q.x - t * .24 + f * 2.7); }
  return sin(q.x * 1.20) * .56 + sin(q.y * 1.40 + .6) * .44; }
// 攝影棚：照著反射的方向看到什麼——一大片柔光、兩道條燈、地面的反光；一片曲面掃過去就有好幾層反光，看起來才是金屬
float lamp(float a){ return .74 * smoothstep(.02, .34, a) * smoothstep(.86, .50, a) + .92 * exp(-pow((a + .20) / .050, 2.)) + .42 * exp(-pow((a + .56) / .10, 2.)) + .30 * smoothstep(.92, 1.25, a) + .035; }
vec3 scene(vec2 p, vec2 uv, float t){
  float e = .010, h = hgt(p, t); vec2 g = vec2(hgt(p + vec2(e, 0.), t) - h, hgt(p + vec2(0., e), t) - h) / e; vec3 n = normalize(vec3(-g * .74, 1.)); vec2 r = 2. * n.z * n.xy;
  float a = r.y * .92 + r.x * .44 + h * .12, ed = smoothstep(.10, .70, 1. - n.z); vec3 L = vec3(lamp(a + .020), lamp(a), lamp(a - .024)); float lum = dot(L, vec3(.3, .45, .25)); L = mix(vec3(lum), L, .62);
  vec3 rain = spec(a * .55 + .58), dk = vec3(.014, .015, .021) + L * vec3(.60, .615, .675) + rain * vec3(.20, .15, .46) * ed * (.06 + .42 * lum);
  dk *= .40 + .66 * smoothstep(-1.1, 1.2, p.x * .5 + p.y * .95);
  vec3 lt = vec3(.900, .908, .930) + L * vec3(.108, .104, .092) - (1. - smoothstep(.0, .42, L)) * vec3(.120, .114, .098) * (.25 + .75 * ed) + (rain - .5) * ed * .060;
  return mix(min(lt, .995), dk, uD); }`,
    /* 極紫：一匹在暗處翻動的絲，顆粒很細，折起來的地方透出紫光，最薄的邊是暖的 */
    silk: /* i18n-ok */ `
vec3 scene(vec2 p, vec2 uv, float t){
  vec2 q = p * vec2(.92, 1.12) + vec2(.35, -.12); float e = 0.;
  for (int i = 1; i <= 4; i++) { float f = float(i); q.x += .58 / f * sin(f * 1.38 * q.y + t * .34 + f * 1.7); q.y += .50 / f * cos(f * 1.18 * q.x - t * .27 + f * 2.3); e += .5 / f * sin(q.x * 1.6 + f); }
  float v = .5 + .5 * sin(q.x * 1.5 + q.y * 1.25 + .4), w = .5 + .5 * sin(q.y * 1.9 - q.x * 1.0 + e), k = pow(v, 4.5) * w, rim = pow(max(0., 1. - abs(v - .84) * 6.5), 2.) * smoothstep(.40, .95, w);
  float grain = rnd(gl_FragCoord.xy);
  vec3 dk = mix(vec3(.022, .018, .042), vec3(.105, .060, .33), smoothstep(.10, .78, v) * (.30 + .70 * w)); dk = mix(dk, vec3(.35, .22, .94), k * .84); dk += vec3(.98, .56, .46) * rim * .40 + vec3(.55, .42, 1.) * pow(k, 3.) * .32;
  dk *= .80 + .34 * grain * smoothstep(.0, .5, v);
  vec3 lt = mix(vec3(.972, .968, .990), vec3(.815, .775, .985), smoothstep(.1, .8, v) * (.25 + .6 * w)); lt = mix(lt, vec3(.655, .565, .975), k * .50); lt = mix(lt, vec3(1., .885, .845), rim * .62); lt += (grain - .5) * .030;
  return mix(lt, dk, uD); }`,
    /* 光譜：幾條白熱的光在黑裡慢慢彎，紅綠藍各錯開一點 */
    spectrum: /* i18n-ok */ `
float fld(vec2 p, float t){ vec2 q = vec2(fn(p * .62 + 3.1, t * .40), fn(p * .62 + 7.7, t * .46)); return fn(p * .46 + 1.15 * q, t * .30) * 1.5 + p.y * .52 + p.x * .20; }
vec3 scene(vec2 p, vec2 uv, float t){
  vec3 f = vec3(fld(p + vec2(.026, .020), t), fld(p, t), fld(p - vec2(.030, .023), t)), z = abs(fract(f * 1.12 + .40) * 2. - 1.), I = smoothstep(.10, 1., z); I *= I * I;
  float low = smoothstep(.0, 1., z.g), hot = smoothstep(.50, 1., I.g), far = .34 + .80 * smoothstep(1.55, .05, length((p - vec2(.75, .30)) * vec2(.8, 1.)));
  vec3 dk = vec3(.014, .014, .024) + (vec3(.17, .12, .66) * low * low * .50 + I * vec3(.66, .56, .96) * .70 + hot * vec3(.58, .60, .66) * .55) * far;
  vec3 rain = spec(f.g * .62 + .62), lt = vec3(.958, .962, .976) - vec3(.085, .105, .045) * low * low + (rain - .5) * vec3(.15, .12, .15) * I.g + hot * .045;
  return mix(lt, dk, uD); }`,
    /* 極光：深海色的底，幾道簾子從下往上散開 */
    aurora: /* i18n-ok */ `
vec3 scene(vec2 p, vec2 uv, float t){
  vec3 dk = mix(vec3(.012, .024, .040), vec3(.020, .030, .062), uv.y), lt = mix(vec3(.925, .950, .968), vec3(.960, .966, .982), uv.y);
  for (int i = 0; i < 4; i++) { float f = float(i), c = fn(vec2(p.x * (.62 + f * .13) + f * 3.7, f * 1.9 + t * .05), t * .34 + f), b = -.36 + f * .15 + c * .62, d = p.y - b + .10 * fn(vec2(p.x * 2.1, p.y * .8) + f, t * .5);
    float s = smoothstep(-.10, .05, d) * exp(-max(d, 0.) * (2.5 - f * .22)), ray = .68 + .50 * fn(vec2(p.x * 7. + c * 5., p.y * .55 + f), t * .7);
    vec3 h = mix3(vec3(.05, .72, .62), vec3(.16, .40, .98), vec3(.56, .30, .98), clamp(f / 3. + d * .55, 0., 1.)); dk += h * s * ray * .26; lt = mix(lt, mix(h, vec3(1.), .58), s * ray * .34); }
  return mix(lt, dk, uD); }`,
    /* 點陣：一張點組成的網，跟著看不見的浪起伏 */
    dots: /* i18n-ok */ `
vec3 scene(vec2 p, vec2 uv, float t){
  float g = .047; vec2 q = p; q.y += .10 * fn(p * 1.15 + vec2(0., 2.), t * .6); vec2 id = floor(q / g), c = (id + .5) * g, f = (q - c) / g;
  float z = .5 + .62 * fn(c * .85 + vec2(t * .05, 0.), t * .62) + .42 * fn(c * 1.9 + 4., t * .8); z = clamp(z, 0., 1.); float rad = mix(.055, .30, z * z), aa = 1.6 / (uR.y * g / uS), a = smoothstep(rad + aa, rad - aa, length(f));
  vec3 hue = mix3(vec3(.20, .19, .34), vec3(.46, .40, .98), vec3(.90, .88, 1.), z);
  vec3 dk = vec3(.018, .018, .028) + vec3(.05, .035, .15) * smoothstep(.4, 1., z) + hue * a * (.16 + .84 * z * z) * .82;
  vec3 lt = vec3(.955, .960, .974) - (vec3(1.) - mix3(vec3(.80, .81, .86), vec3(.52, .47, .92), vec3(.20, .16, .50), z)) * a * (.18 + .72 * z * z);
  return mix(lt, dk, uD); }`,
    /* 餘燼：靛藍和火光慢慢混在一起，灑成很細的點 */
    ember: /* i18n-ok */ `
vec3 scene(vec2 p, vec2 uv, float t){
  vec2 q = p + .42 * vec2(fn(p * .7 + 1.1, t * .42), fn(p * .7 + 6.4, t * .48));
  float a = exp(-dot(q - vec2(-.95, .42), q - vec2(-.95, .42)) * .95), b = exp(-dot(q - vec2(.98, -.46), q - vec2(.98, -.46)) * 1.25), c = exp(-dot(q - vec2(.52, .62), q - vec2(.52, .62)) * 1.5), n = fn(q * 1.3, t * .5);
  a *= 1. + .5 * n; b *= 1. - .45 * n; float g = rnd(gl_FragCoord.xy + 3.), st = .76 + .52 * g;
  vec3 dk = vec3(.020, .014, .026) + (vec3(.20, .10, .86) * a * .82 + vec3(.98, .31, .12) * b * .74 + vec3(.06, .42, .78) * c * .44) * st;
  vec3 lt = vec3(.985, .974, .966); lt = mix(lt, vec3(.735, .690, .985), a * .58); lt = mix(lt, vec3(1., .735, .605), b * .62); lt = mix(lt, vec3(.690, .850, .965), c * .46); lt += (g - .5) * .05;
  return mix(lt, dk, uD); }`,
  };
  const ZOOM = { metal: 2.0, silk: 1.55, spectrum: 1.7, aurora: 1.5, dots: 1.9, ember: 1.7 };
  const START = { metal: 34, silk: 24, spectrum: 13, aurora: 18, dots: 9.2, ember: 14 };  // 靜止時的那一格（挑過構圖）；後備圖也是這一刻畫的，接得上

  /* ---------- WebGL ---------- */
  function engine(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: true, desynchronized: false });
    if (!gl) return null;
    const progs = new Map();
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    function prog(name) {
      if (progs.has(name)) return progs.get(name);
      const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("flux " + name + ": " + gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram();
      gl.attachShader(p, make(gl.VERTEX_SHADER, "#version 300 es\nin vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }"));
      gl.attachShader(p, make(gl.FRAGMENT_SHADER, HEAD + SCENES[name] + TAIL));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("flux link " + name + ": " + gl.getProgramInfoLog(p));
      const u = {};
      for (const k of ["uR", "uT", "uP", "uK", "uD", "uS"]) u[k] = gl.getUniformLocation(p, k);
      const out = { p, u, a: gl.getAttribLocation(p, "a") };
      progs.set(name, out);
      return out;
    }
    return {
      gl,
      draw(name, o) {
        const q = prog(name);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(q.p);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(q.a);
        gl.vertexAttribPointer(q.a, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(q.u.uR, canvas.width, canvas.height);
        gl.uniform1f(q.u.uT, o.t); gl.uniform2f(q.u.uP, o.px, o.py); gl.uniform1f(q.u.uK, o.k); gl.uniform1f(q.u.uD, o.dark ? 1 : 0); gl.uniform1f(q.u.uS, ZOOM[name] || 1.5);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      free() { const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); },
    };
  }
  const Flux = {
    names: Object.keys(SCENES), START,
    paint(canvas, name, dark, t) {
      const e = engine(canvas);
      if (!e) return false;
      e.draw(name, { t: t == null ? START[name] : t, px: -2, py: -2, k: 0, dark });
      return true;
    },
  };
  root.FoliFlux = Flux;
  if (typeof document === "undefined" || !root.PR) return;

  /* ---------- 外殼底下的那一張 ---------- */
  const PR = root.PR;
  let host = null, cur = null, name = "", dark = true, mode = "react", busy = false, dead = false;
  let t = 0, energy = 0, raf = 0, last = 0, heldUntil = 0, shown = document.visibilityState !== "hidden", front = true;
  const P = { x: 0.5, y: 1.4, tx: 0.5, ty: 1.4 };
  const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const base = () => (mode === "live" ? 0.34 : 0) + (busy ? 0.3 : 0);

  function size() {
    if (!cur) return;
    const k = name === "dots" ? Math.min(2, devicePixelRatio || 1) : 0.5 * Math.min(2, devicePixelRatio || 1) > 0.8 ? 0.75 : 0.6;  // 點陣要銳利，其他的本來就是柔的
    const w = Math.max(64, Math.round(innerWidth * k)), h = Math.max(64, Math.round(innerHeight * k));
    if (cur.c.width !== w || cur.c.height !== h) { cur.c.width = w; cur.c.height = h; }
  }
  function draw() {
    if (!cur || dead) return;
    try { cur.e.draw(name, { t, px: P.x, py: P.y, k: energy, dark }); } catch (e) { dead = true; console.warn(String(e).slice(0, 300)); if (host) host.classList.remove("on"); }
  }
  function tick(now) {
    raf = 0;
    if (!cur || dead || !name) return;
    const speed = base() + energy;
    if (speed < 0.02 || !shown || !front || mode === "still" || still()) { last = 0; energy = 0; return; }  // 停了：不再排下一格，一點都不花
    if (now < heldUntil) { last = 0; energy *= 0.94; raf = requestAnimationFrame(tick); return; }  // 停住的時候力道一起消掉：手一停不會又突然流起來
    const gap = energy > 0.35 ? 15 : 27;  // 流得慢的時候三十幾格就夠
    if (last && now - last < gap) { raf = requestAnimationFrame(tick); return; }
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    t += dt * speed * 1.6;
    energy *= Math.exp(-dt / 0.95);
    P.x += (P.tx - P.x) * Math.min(1, dt * 3.2); P.y += (P.ty - P.y) * Math.min(1, dt * 3.2);
    draw();
    raf = requestAnimationFrame(tick);
  }
  const wake = () => { if (!raf && cur && !dead) raf = requestAnimationFrame(tick); };

  PR.flux = {
    get on() { return !!name && !dead; },
    get speed() { return base() + energy; },
    mount(parent) {
      if (host) return;
      host = document.createElement("div");
      host.id = "flux";
      host.setAttribute("aria-hidden", "true");
      parent.prepend(host);
      addEventListener("resize", () => { size(); draw(); });
      document.addEventListener("visibilitychange", () => { shown = document.visibilityState !== "hidden"; wake(); });
      addEventListener("focus", () => { front = true; wake(); });
      addEventListener("blur", () => { setTimeout(() => { front = document.hasFocus(); }, 0); });
    },
    /* 換場景：新的一張疊上去淡進來，舊的淡掉再拿走（不會黑一下） */
    set(next, isDark, opts) {
      if (!host || dead) return;
      next = SCENES[next] ? next : "";
      if (next === name && isDark === dark && cur) return;
      const old = cur;
      dark = isDark;
      if (!next) { name = ""; cur = null; host.classList.remove("on"); if (old) setTimeout(() => { old.e.free(); old.c.remove(); }, 700); return; }
      const c = document.createElement("canvas"), e = engine(c);
      if (!e) { dead = true; return; }  // 沒有 WebGL：留著 CSS 那張靜止的圖
      if (next !== name || !old) t = START[next];
      name = next;
      cur = { c, e };
      c.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); if (cur && cur.c === c) { dead = true; host.classList.remove("on"); } });
      size();
      draw();
      if (dead) return;
      host.append(c);
      host.classList.add("on");
      if (old) {
        if (!(opts && opts.instant) && c.animate && !still()) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 620, easing: "ease-out" });
        setTimeout(() => { old.e.free(); old.c.remove(); }, opts && opts.instant ? 0 : 660);
      }
      this.kick(0.5);
    },
    kick(power) { if (mode === "still") return; energy = Math.min(1, Math.max(energy, power == null ? 0.6 : power)); wake(); },
    /* 滑鼠在外殼座標的哪裡（0–1，y 從上往下）：附近的流體被輕輕推開 */
    point(x, y, power) { P.tx = x; P.ty = 1 - y; if (power) this.kick(power); else if (energy > 0.01) wake(); },
    at(time) { t = time; draw(); },  // 直接跳到某一刻（scripts/contrast_check.cjs 量不同時候的對比）
    hold(ms) { heldUntil = performance.now() + (ms || 700); },
    busy(on) { if (busy !== !!on) { busy = !!on; wake(); } },
    mode(m) { if (m && m !== mode) { mode = m; if (m === "live") wake(); } return mode; },
  };
})(typeof window === "undefined" ? globalThis : window);
