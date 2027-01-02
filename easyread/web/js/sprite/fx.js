/* 面板的液體：打開的時候從按下去的地方噴出一團、撐成面板的形狀，再從中間退開露出內容；收起來時整片吸回去。
   等待回答時，玻璃管裡有一段液體流過去；回答完成時濺幾滴。
     const fx = PR.Fx(canvas, 面板的元素)      fx.theme({ a, b, deep })
     fx.open([x, y], 做完)   fx.shut([x, y], 做完)     x、y 是視窗裡的座標，在視窗外面也可以
     fx.tube(開不開, () => 管子的位置)              fx.splash(x, y, 幾顆, "drop" | "spark")
   內容的裁切（clip-path）和液體的外緣用同一圈點，所以邊永遠對得上。沒事做就不畫、整張畫布收起來。純函式在 PR.fxMath（tests/test_sprite_stage.cjs）。 */
(function (PR) {
  "use strict";
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2, Kit = PR.glKit;
  const M = PR.fxMath = {
    /* 圓角方形的一圈：切成 n 點（順時針，從左上的直邊開始），圓角的地方密四倍才不會被切平 */
    frame(x, y, w, h, r, n) {
      r = Math.min(r, w / 2, h / 2); const K = 4, arc = (Math.PI * r * K) / 2, a = w - 2 * r, b = h - 2 * r, all = 2 * (a + b) + 4 * arc, out = [];
      const legs = [[a, (s) => [x + r + s, y]], [arc, (s) => turn(x + w - r, y + r, -90, s)], [b, (s) => [x + w, y + r + s]], [arc, (s) => turn(x + w - r, y + h - r, 0, s)], [a, (s) => [x + w - r - s, y + h]], [arc, (s) => turn(x + r, y + h - r, 90, s)], [b, (s) => [x, y + h - r - s]], [arc, (s) => turn(x + r, y + r, 180, s)]], turn = (cx, cy, d, s) => { const t = ((d + (s / arc) * 90) * Math.PI) / 180; return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; };
      for (let i = 0; i < n; i++) { let s = (all * i) / n; for (const [len, f] of legs) { if (s <= len + 1e-6) { out.push(f(Math.min(s, len))); break; } s -= len; } } return out;
    },
    /* 一團液體在進度 p 有多大：從出口往外的半徑，碰到外殼（距離 d）就貼著。far 是最遠的角 */
    reach(p, d, far) { const R = far * 1.06 * (1 - Math.pow(1 - p, 2.3)), h = clamp(0.5 + (0.5 * (R - d)) / 26, 0, 1); return Math.max(0, p >= 1 ? d : R + (d - R) * h - 26 * h * (1 - h)) / (d || 1); },
    /* 收起來：同一團縮回去，越來越快 */
    drain(p, d, far) { return 1 - M.reach(1 - Math.pow(p, 1.5), d, far); },
    /* 中間的洞：0 是滿的、1 是只剩外框 */
    hole(p) { const s = clamp((p - 0.24) / 0.76, 0, 1); return s * s * (3 - 2 * s); },
    /* 一圈點變平滑（Catmull–Rom，每段切 k 份） */
    smooth(P, k) { const n = P.length, out = []; for (let i = 0; i < n; i++) { const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], d = P[(i + 2) % n]; for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t, f = (m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t2 + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t3); out.push([f(0), f(1)]); } } return out; },
  };
  const RIM_VS = (H) => H + "layout(location=0) in vec2 a;layout(location=1) in vec2 b;layout(location=2) in vec2 c;uniform vec2 uView;out vec2 w,d,n;void main(){w=a;d=b;n=c;vec2 q=a/uView*2.-1.;gl_Position=vec4(q.x,-q.y,0,1);}";
  const FS = {
    /* 一整圈液體：d.x 是離外緣多遠、d.y 是離洞的邊多遠（像素）。流紋從出口往外捲 */
    rim: (H, N) => H + N + `in vec2 w,d,n;out vec4 o;uniform float uT;uniform vec2 uO;uniform vec3 uA,uB,uD;
    void main(){float e=d.x,f=d.y;if(e<0.){float g=exp(e*.26)*.5;o=vec4(uA*g*.7,g*.3)*smoothstep(-13.,-5.,e);return;}
      vec2 q=(w-uO)*.0105;float r=length(q);vec2 k=rot(r*1.25-uT*2.2)*q;float s=fbm(k*1.7+vec2(uT*1.3,-uT*.9))+.38*fbm(k*3.9-uT*1.7);float band=smoothstep(.50,.84,s);
      vec3 c=mix(uB,uA,band);c=mix(c,uD,smoothstep(.52,.28,s)*.55);c=mix(c,vec3(1.,1.,.93),smoothstep(.92,1.1,s)*.85);
      float t=min(24.,(e+f)*.5+.01),h=clamp(e/t,0.,1.),g=clamp(f/t,0.,1.);vec3 N=normalize(vec3(n*(1.-h)*1.7-n*(1.-g)*1.5,1.));float lit=dot(N,normalize(vec3(-.5,-.75,.62)));
      c*=.66+.52*smoothstep(-.1,.8,lit);c=mix(c,vec3(1.,1.,.95),smoothstep(.84,.95,lit)*smoothstep(.12,.34,h)*smoothstep(.78,.52,h)*.85);c=mix(c,mix(uA,vec3(1.),.62),smoothstep(7.5,2.5,f)*.85);
      float ink=smoothstep(3.6,2.4,e);c=mix(c,vec3(.02,.08,.07),ink);c=mix(c,vec3(.02,.08,.07),smoothstep(1.9,.9,f)*.75);float al=smoothstep(-.6,.6,e)*smoothstep(-.6,.6,f);o=vec4(c*al,al);}`,
    /* 玻璃管：一段液體帶著氣泡往右流，前面圓、後面拖一條 */
    tube: (H, N) => H + N + `in vec2 v;out vec4 o;uniform vec2 uSz;uniform float uT,uOn,uH,uL;uniform vec3 uA,uB,uD;
    float cap(vec2 p,float x0,float x1,float r){p.x-=clamp(p.x,x0,x1);return length(p)-r;}
    void main(){vec2 p=vec2(v.x*uSz.x,(v.y-.5)*uSz.y);float R=7.6,W=uSz.x,g=cap(p,R+3.,W-R-3.,R);float al=smoothstep(.6,-.6,g);vec4 c=vec4(0);
      float a0=uL,a1=uH,wy=sin(p.x*.16-uT*9.)*.5+sin(p.x*.07+uT*5.)*.5;vec2 q=p+vec2(0.,wy*.5);float body=cap(q,mix(R+3.,W-R-3.,a0),mix(R+3.,W-R-3.,a1),5.1-.9*smoothstep(a1,a0,v.x));
      float glow=exp(-max(body,0.)*.20)*.42*uOn;c=vec4(uA*glow*.55,glow*.22);
      vec3 in_=mix(vec3(.045,.12,.12),vec3(.10,.23,.22),smoothstep(R,-R,p.y));float fr=smoothstep(-2.6,-.2,g);in_=mix(in_,vec3(.55,.92,.84),fr*.55);
      float liq=smoothstep(.55,-.55,body);float s=fbm(vec2(p.x*.055-uT*3.4,p.y*.16+uT*.5))+.3*vn(vec2(p.x*.16-uT*6.,p.y*.3));vec3 lc=mix(uB,uA,smoothstep(.34,.72,s));lc=mix(lc,uD,smoothstep(.0,5.2,p.y)*.42);lc=mix(lc,vec3(1.,1.,.92),smoothstep(.95,1.15,s)*.8);lc+=uA*.25*smoothstep(-1.,-4.,p.y);
      for(int i=0;i<5;i++){float fi=float(i),bx=fract(fi*.37+uT*(.10+fi*.013)),x=mix(a0,a1,1.-bx)*W,y=sin(uT*3.+fi*2.4)*2.2-.6,rr=1.1+mod(fi,3.)*.45,d=length(p-vec2(x,y))-rr;lc=mix(lc,vec3(1.),smoothstep(.5,-.1,abs(d)-.28)*.75);}
      lc=mix(lc,vec3(.02,.09,.07),smoothstep(-1.5,-.2,body)*.55);in_=mix(in_,lc,liq);in_=mix(in_,vec3(1.),smoothstep(1.1,.2,abs(p.y+4.1))*smoothstep(R,R+14.,p.x)*smoothstep(W-R,W-R-14.,p.x)*.5);in_=mix(in_,vec3(.03,.10,.09),smoothstep(-1.15,-.35,g)*.8);
      c=mix(c,vec4(in_,1.),al);o=c*uOn;}`,
  };
  PR.Fx = function (canvas, tank) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" }), calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const T = { a: [0.655, 0.961, 0.169], b: [0.25, 0.6, 0.16], deep: [0.04, 0.18, 0.11] }, N = 72, Q = 3; let raf = 0, last = 0, clock = 0, run = null, bits = [], tb = null, D = 1, W = 0, H = 0, lost = !gl;
    const P = {}; const prog = (k, vs, fs) => { if (P[k]) return P[k]; const p = Kit.link(gl, vs, fs, k); return (P[k] = p); };
    let qV, rV, rB, bV, bB; const rd = new Float32Array((N * Q + 1) * 2 * 6), bd = new Float32Array(160 * 8);
    function setup() {
      const vao = (fn) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fn(); gl.bindVertexArray(null); return v; }, at = (i, n, st, of) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, st, of); };
      qV = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); at(0, 2, 0, 0); });
      rV = vao(() => { rB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, rB); gl.bufferData(gl.ARRAY_BUFFER, rd.byteLength, gl.DYNAMIC_DRAW); at(0, 2, 24, 0); at(1, 2, 24, 8); at(2, 2, 24, 16); });
      bV = vao(() => { bB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferData(gl.ARRAY_BUFFER, bd.byteLength, gl.DYNAMIC_DRAW); at(0, 4, 32, 0); at(1, 4, 32, 16); });
    }
    if (gl) { setup(); canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; if (run) finish(); canvas.hidden = true; }); }
    const noise = (x, y, t) => Math.sin(x * 0.041 + y * 0.029 + t * 9) * 0.5 + Math.sin(y * 0.052 - x * 0.023 - t * 13) * 0.32 + Math.sin((x - y) * 0.017 + t * 6) * 0.45;  // 跟著位置走：靠得近的點抖得一樣，邊才不會毛毛的
    const hurl = (x, y, vx, vy, size, kind, life, g) => { if (bits.length < 158) bits.push({ x, y, vx, vy, size, kind, life, max: life, g, r: Math.random() * 6 }); };

    /* 這一格的外緣（視窗座標）和洞有多大 */
    function shape(p) {
      const { from: O, to, far, dist, shut } = run, e = shut ? null : Math.pow(1 - p, 1.4) * 15, out = [];
      for (let i = 0; i < N; i++) { const k = shut ? 1 - M.drain(p, dist[i], far) : M.reach(p, dist[i], far), x = O[0] + (to[i][0] - O[0]) * k, y = O[1] + (to[i][1] - O[1]) * k, dx = to[i][0] - O[0], dy = to[i][1] - O[1], d = Math.hypot(dx, dy) || 1, w = noise(x, y, clock) * (shut ? Math.min(1, p * 4) * 7 * k : e * Math.min(1, k * 2.5)); out.push([x + (dx / d) * w, y + (dy / d) * w]); }
      return { ring: out, hole: shut ? 1 - clamp(p / 0.4, 0, 1) : M.hole(p) };
    }
    const size = () => { const d = devicePixelRatio || 1, w = innerWidth, h = innerHeight; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); } W = w; H = h; D = d; };
    const col = (p) => { gl.uniform3fv(p.u.uA, T.a); gl.uniform3fv(p.u.uB, T.b); gl.uniform3fv(p.u.uD, T.deep); };
    function drawRim(ring, hole) {
      const S = M.smooth(ring, Q), n = S.length; let cx = 0, cy = 0, av = 0; for (const s of S) { cx += s[0] / n; cy += s[1] / n; } for (const s of S) av += Math.hypot(s[0] - cx, s[1] - cy) / n; let j = 0;
      for (let m = 0; m <= n; m++) { const i = m % n, a = S[(i + n - 5) % n], b = S[i], c = S[(i + 5) % n];  // 法線看遠一點的鄰點：擠在一起的地方才不會亂翻
        let nx = c[1] - a[1], ny = -(c[0] - a[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const dx = cx - b[0], dy = cy - b[1], L = Math.hypot(dx, dy) || 1, k = 1 - Math.min(1, ((av * 0.9 * (1 - hole) + L * hole) * hole) / L), ix = b[0] + dx * k, iy = b[1] + dy * k, th = Math.max(0.01, L * k * Math.max(0.35, Math.abs((dx * nx + dy * ny) / L))); rd[j++] = b[0] + nx * 13; rd[j++] = b[1] + ny * 13; rd[j++] = -13; rd[j++] = th + 13; rd[j++] = nx; rd[j++] = ny; rd[j++] = ix; rd[j++] = iy; rd[j++] = th; rd[j++] = k > 0.985 ? 40 : 0; rd[j++] = nx; rd[j++] = ny; }
      const p = prog("rim", RIM_VS(Kit.HEAD), FS.rim(Kit.HEAD, Kit.NOISE)); gl.useProgram(p.p); gl.uniform2f(p.u.uView, W, H); gl.uniform1f(p.u.uT, clock); gl.uniform2f(p.u.uO, run.from[0], run.from[1]); col(p); gl.bindVertexArray(rV); gl.bindBuffer(gl.ARRAY_BUFFER, rB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, rd.subarray(0, j)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (n + 1) * 2);
    }
    let guard = 0; function finish() { clearTimeout(guard); const r = run; run = null; if (!r.shut) { tank.style.clipPath = ""; tank.style.opacity = ""; document.body.classList.remove("wetin"); } else tank.style.visibility = "hidden"; if (r.cb) r.cb(); }
    function frame(ts) {
      raf = 0; if (lost) return; const dt = clamp(last ? (ts - last) / 1000 : 0.016, 0.001, 0.04); last = ts; clock += dt; size(); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); let live = false;
      if (tb && run) { if (run.shut) tb = null; else live = true; } else if (tb) { tb.on += ((tb.off ? 0 : 1) - tb.on) * (1 - Math.exp(-dt * (tb.off ? 15 : 11))); tb.t += dt * (tb.off ? 3 : 1); const r = tb.at(), u = (tb.t / 1.45) % 1, ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }; if (tb.off && tb.on < 0.02) tb = null; else { live = true; if (r && r.width > 40) { const p = prog("tube", Kit.QUAD, FS.tube(Kit.HEAD, Kit.NOISE)); gl.useProgram(p.p); gl.uniform4f(p.u.uRect, r.left, r.top, r.width, r.height); gl.uniform2f(p.u.uView, W, H); gl.uniform2f(p.u.uSz, r.width, r.height); gl.uniform1f(p.u.uT, clock); gl.uniform1f(p.u.uOn, tb.on); gl.uniform1f(p.u.uH, ease(u / 0.72)); gl.uniform1f(p.u.uL, ease((u - 0.26) / 0.74)); col(p); gl.bindVertexArray(qV); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } } }
      if (run) { live = true; run.t += dt / run.dur; const p = clamp(run.t, 0, 1), s = shape(p), b = tank.getBoundingClientRect(); tank.style.clipPath = "polygon(" + M.smooth(s.ring, 2).map(([x, y]) => (x - b.left).toFixed(1) + "px " + (y - b.top).toFixed(1) + "px").join(",") + ")"; if (!run.seen) { run.seen = true; tank.style.opacity = ""; } drawRim(s.ring, s.hole);
        if (!run.shut && run.spit < 16 && p < 0.5) { run.spit++; const i = (Math.random() * N) | 0, [x, y] = s.ring[i], a = Math.atan2(y - run.from[1], x - run.from[0]), v = 110 + Math.random() * 190; hurl(x, y, Math.cos(a) * v, Math.sin(a) * v - 40, 5 + Math.random() * 8, 1, 0.3 + Math.random() * 0.3, 760); } if (p >= 1) finish(); }
      if (bits.length) { for (const q of bits) { q.life -= dt; q.vx *= 0.985; q.vy = q.vy * 0.985 + q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.r += dt * 3; } bits = bits.filter((q) => q.life > 0); if (bits.length) live = true; let n = 0; for (const q of bits) { const l = clamp(q.life / q.max, 0, 0.999), i = n++ * 8, c = q.kind ? T.a : q.col || [1, 0.95, 0.6]; bd.set([q.x, q.y, q.size * (q.kind ? 1 : 0.5 + l * 0.9), q.kind ? Math.atan2(q.vy, q.vx) : q.r, c[0], c[1], c[2], q.kind + l], i); } if (n) { const p = prog("bit", Kit.BIT_VS, Kit.BIT); gl.useProgram(p.p); gl.uniform2f(p.u.uView, W, H); gl.uniform1f(p.u.uD, D); gl.bindVertexArray(bV); gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bd.subarray(0, n * 8)); gl.drawArrays(gl.POINTS, 0, n); } }
      if (live) raf = requestAnimationFrame(frame); else { last = 0; canvas.hidden = true; }
    }
    const wake = () => { if (lost) return; canvas.hidden = false; if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
    function play(from, cb, shut) {
      if (run) { const r = run; run = null; if (r.cb && r.shut) r.cb(); } if (lost || calm()) { tank.style.clipPath = tank.style.opacity = ""; tank.style.visibility = shut ? "hidden" : ""; document.body.classList.remove("wetin"); if (cb) cb(); return; }
      const b = tank.getBoundingClientRect(), O = [clamp(from ? from[0] : b.left + b.width / 2, b.left - 6, b.right + 6), clamp(from ? from[1] : b.top + b.height / 2, b.top - 6, b.bottom + 6)], to = M.frame(b.left, b.top, b.width, b.height, parseFloat(getComputedStyle(tank).borderRadius) || 20, N), dist = to.map((p) => Math.hypot(p[0] - O[0], p[1] - O[1]));
      run = { from: O, to, dist, far: Math.max(...dist), t: 0, dur: shut ? 0.2 : 0.37, cb, shut, spit: 0 }; if (!shut) { document.body.classList.add("wetin"); tank.style.visibility = ""; tank.style.opacity = "0"; } wake();  // 用透明的、不用 visibility：這時候輸入框就要能收到游標
      clearTimeout(guard); guard = setTimeout(() => { if (run) finish(); }, 1200);  // 畫面一直沒有重畫（視窗被整個遮住）：不等動畫，直接到位
    }
    return {
      theme(c) { for (const k of ["a", "b", "deep"]) if (c && c[k]) T[k] = Kit.rgb(c[k]); }, open: (from, cb) => play(from, cb, false), shut: (from, cb) => play(from, cb, true), cut() { clearTimeout(guard); run = null; tb = null; bits = []; tank.style.clipPath = tank.style.opacity = ""; tank.style.visibility = "hidden"; document.body.classList.remove("wetin"); }, get busy() { return !!raf; }, get playing() { return !!run; },
      tube(on, at) { if (lost || calm()) return false; if (on) { tb = { on: 0, t: 0, at, off: false }; wake(); } else if (tb) tb.off = true; return true; },
      splash(x, y, n, kind) { if (lost || calm()) return; for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = 40 + Math.random() * 150; if (kind === "spark") hurl(x, y, Math.cos(a) * v, Math.sin(a) * v, 8 + Math.random() * 14, 0, 0.3 + Math.random() * 0.45, 0); else hurl(x, y, Math.cos(a) * v, Math.sin(a) * v - 60, 4 + Math.random() * 7, 1, 0.3 + Math.random() * 0.3, 760); } wake(); },
      dispose() { lost = true; cancelAnimationFrame(raf); raf = 0; const e = gl && gl.getExtension("WEBGL_lose_context"); if (e) e.loseContext(); },
    };
  };
})(window.PR = window.PR || {});
