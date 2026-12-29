/* 會彎、有光影的紙（WebGL2）。只有在動的時候用：散開、收攏、拿起來拖、揉成一團、摺成紙飛機；停下來就換回一般的 DOM（desk.js）。
   一張紙是一片格子，頂點著色器把它彎、摺、揉；畫面的座標就是 CSS 的像素（z＝0 的平面一比一），所以和 DOM 換來換去對得準。
   陰影照 CSS 的 box-shadow 同一個公式算（高斯模糊的方塊），落地的那一刻和 DOM 的陰影一樣。
   const g = PR.sheetGL(canvas)；沒有顯示卡（軟體模擬）回 null——desk.js 改用簡單的位移。
   g.size(w, h, dpr)、g.tex(canvas, 舊的?)、g.free(tex)、g.clear()、g.draw({tex, w, h, x, y, z, rx, ry, rz, s, bend, dir, flut, ph, cr, seed, f1, f2, f3, roll: {x, r, dir}, a, back, gloss, clip, shade}) */
(function (PR) {
  "use strict";
  const VS = /* i18n-ok 著色器 */ `#version 300 es
precision highp float;
in vec2 aUv;
uniform vec2 uView, uSize; uniform float uF, uS, uClip; uniform vec3 uPos, uRot, uFold; uniform vec4 uBend; uniform vec4 uRoll; uniform vec2 uCr;
out vec3 vP; out vec2 vUv; out vec2 vE; out vec4 vN;
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// 沿著過 o、朝 n 那一側的摺線摺 th
vec3 fold(vec3 p, vec2 o, vec2 n, float th){ float d = dot(p.xy - o, n); if (d <= 0. || th <= 0.) return p; float c = cos(th), s = sin(th); return vec3(p.xy + n * (d * c - p.z * s - d), d * s + p.z * c + th * .35); }
void main(){
  vec3 p = vec3((aUv - .5) * uSize, 0.);
  float f = clamp(uFold.x / 3.14159, 0., 1.);
  // 紙飛機：兩個上角往中間摺、再摺一次、對摺成機身、翅膀攤平
  if (uFold.x > 0.) {
    float sx = p.x < 0. ? -1. : 1.; vec2 o = vec2(0., -.5 * uSize.y); p.x = abs(p.x);
    p = fold(p, o, vec2(.70711, -.70711), uFold.x);
    p = fold(p, o, vec2(.92388, -.38268), uFold.y);
    float v = uFold.z, k = .15 * uSize.x, al = v * 1.36, be = v * .16, q = p.x;
    if (v > 0.) { if (q < k) { p.x = q * cos(al); p.z += -(k - q) * sin(al); } else { p.x = k * cos(al) + (q - k) * cos(be); p.z += (q - k) * sin(be); } }
    p.x *= sx;
  }
  // 彎：沿著 dir 捲成一段圓弧（紙不會被拉長）；再加一點飄
  float k = uBend.x / max(uSize.x, uSize.y) * (1. - f);
  if (abs(k) > 1e-6) { p.xy = rot(-uBend.y) * p.xy; float a = p.x * k, L = p.x; p.x = sin(a) / k; p.z += (1. - cos(a)) / k * -1.; p.xy = rot(uBend.y) * p.xy; }
  p.z += uBend.z * (1. - f) * sin(aUv.y * 5.2 + uBend.w) * (.35 + .65 * aUv.x);
  // 翻頁：過了摺線的部分捲到半徑 r 的圓筒上，捲超過半圈就平躺著往回走（x 摺線在哪、y 半徑、z 方向、w 有沒有）
  float under = 0.; vN = vec4(0.);
  if (uRoll.w > 0.) {
    p.xy = rot(-uRoll.z) * p.xy; float d = p.x - uRoll.x, r = uRoll.y, t = clamp(d / r, 0., 3.14159);
    vN = vec4(rot(uRoll.z) * vec2(-sin(t), 0.), cos(t), 1.); under = d > 0. && t < 1.5708 ? .012 : 0.;
    if (d > 0.) { float a = d / r; if (a < 3.14159) { p.x = uRoll.x + r * sin(a); p.z += r * (1. - cos(a)); } else { p.x = uRoll.x - (d - 3.14159 * r); p.z += 2. * r; } }
    p.xy = rot(uRoll.z) * p.xy;
  }
  // 揉成一團：每一格都往一顆球上貼，順序是亂的
  if (uCr.x > 0.) {
    float c = uCr.x, s = uCr.y, th = aUv.x * 7.4 + 1.9 * sin(aUv.y * 6.1 + s), ph = aUv.y * 8.3 + 1.5 * cos(aUv.x * 5.3 + s * 1.7);
    vec3 d = normalize(vec3(sin(th) * cos(ph * .5), sin(ph), cos(th) * cos(ph * .5)) + .001);
    float r = 46. / uS * (.74 + .34 * sin(aUv.x * 23. + s) * cos(aUv.y * 19. - s));
    vec3 w = vec3(sin(aUv.y * 17. + s), cos(aUv.x * 15. - s), sin((aUv.x + aUv.y) * 13. + s)) * 46. * c * (1. - c);
    p = mix(p, d * r, smoothstep(0., 1., c)) + w;
  }
  p *= uS;
  p.yz = rot(uRot.x) * p.yz; p.xz = rot(uRot.y) * p.xz; p.xy = rot(uRot.z) * p.xy;
  p += uPos; vP = p; vUv = vec2(aUv.x, aUv.y * uClip); vE = aUv;
  vec2 c = uView * .5, q = c + (p.xy - c) * (uF / (uF - p.z));
  gl_Position = vec4((q / uView * 2. - 1.) * vec2(1., -1.), clamp(-p.z / 3000. + under, -1., 1.), 1.);
}`;
  const FS = /* i18n-ok 著色器 */ `#version 300 es
precision highp float;
in vec3 vP; in vec2 vUv; in vec2 vE; in vec4 vN; uniform sampler2D uTex; uniform float uA, uGloss, uSoft; uniform vec3 uBack; out vec4 o;
void main(){
  vec3 n = vN.w > .5 ? normalize(vN.xyz) : normalize(cross(dFdx(vP), dFdy(vP))); bool front = vN.w > .5 ? n.z > 0. : gl_FrontFacing; if (n.z < 0.) n = -n;
  vec4 t = texture(uTex, vUv);
  vec3 c = front ? t.rgb : mix(uBack * t.a, t.rgb, .10);
  const vec3 L = vec3(-.36, -.52, .775);                      // 光從左上方來；平放的時候剛好是 1，落地前後亮度一樣
  float d = dot(n, L), lit = 1. + (d - L.z) * (d > L.z ? .34 : .62);
  vec3 h = normalize(L + vec3(0., 0., 1.)); float s = pow(max(dot(n, h), 0.), 42.), s0 = pow(h.z, 42.);
  if (vN.w > .5 && front) c *= mix(.5, 1., n.z);              // 捲進去的那一面照不到光
  c = c * lit + max(s - s0, 0.) * (.10 + uGloss * .5) * t.a;
  if (uGloss > 1.) c += (.5 + .5 * cos(6.2832 * (d * 1.7 + vec3(0., .33, .67))) - .5) * abs(d - L.z) * .55 * t.a;  // 鉻箔：斜著看有虹彩
  vec2 e = min(vE, 1. - vE), fw = max(fwidth(vE), 1e-5); float k = uSoft > 0. ? clamp(e.x / fw.x + .3, 0., 1.) * clamp(e.y / fw.y + .3, 0., 1.) : 1.;  // 沒有多重取樣時（paper3d.js）自己把紙邊抹平
  o = vec4(clamp(c, 0., 1.) * uA * k, t.a * uA * k);
}`;
  const SVS = /* i18n-ok 著色器 */ `#version 300 es
precision highp float;
in vec2 aUv; uniform vec2 uView, uC, uH; uniform float uR, uG; out vec2 vL;
void main(){ vec2 l = (aUv * 2. - 1.) * (uH + uG * 3.); vL = l; float c = cos(uR), s = sin(uR); vec2 q = uC + vec2(l.x * c - l.y * s, l.x * s + l.y * c); gl_Position = vec4((q / uView * 2. - 1.) * vec2(1., -1.), 0., 1.); }`;
  const SFS = /* i18n-ok 著色器 */ `#version 300 es
precision highp float;
in vec2 vL; uniform vec2 uH; uniform float uG, uA; uniform vec3 uK; out vec4 o;
float erf(float x){ float s = sign(x), a = abs(x); x = 1. + (.278393 + (.230389 + .078108 * a * a) * a) * a; x *= x; return s - s / (x * x); }
float box(float x, float h, float g){ float k = .70711 / g; return .5 * (erf((x + h) * k) - erf((x - h) * k)); }
void main(){ float a = uA * box(vL.x, uH.x, uG) * box(vL.y, uH.y, uG); o = vec4(uK * a, a); }`;

  PR.sheetGL = function (canvas, opt) {
    const lean = !!(opt && opt.lean);  // lean：不要多重取樣（畫布小很多，給只飛一下的紙用）
    let gl = null;
    try { gl = canvas.getContext("webgl2", { alpha: true, antialias: !lean, premultipliedAlpha: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true }); } catch (e) { gl = null; }
    if (!gl) return null;
    const make = (vs, fs) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
      gl.bindAttribLocation(p, 0, "aUv"); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    };
    let A, B;
    try { A = make(VS, FS); B = make(SVS, SFS); } catch (e) { console.warn("[sheets] " + e.message); return null; }
    const mesh = (nx, ny) => {
      const v = new Float32Array((nx + 1) * (ny + 1) * 2), ix = new Uint16Array(nx * ny * 6);
      for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { v[k++] = i / nx; v[k++] = j / ny; }
      for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix.set((i + j) % 2 ? [a, b, a + 1, a + 1, b, b + 1] : [a, b, b + 1, a, b + 1, a + 1], k); k += 6; }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
      return { vao, n: ix.length };
    };
    const FLAT = mesh(1, 1), SOFT = mesh(22, 28), FINE = mesh(108, 140), RAG = mesh(17, 21);
    let W = 1, H = 1, F = 1400, lost = false;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthFunc(gl.LEQUAL); gl.frontFace(gl.CCW);
    const api = {
      get lost() { return lost; },
      size(w, h, dpr) { W = w; H = h; F = Math.max(1100, h * 1.55); const cw = Math.round(w * dpr), ch = Math.round(h * dpr); if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; } gl.viewport(0, 0, cw, ch); },
      tex(cv, old) {
        const t = old || gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      },
      free(t) { if (t) gl.deleteTexture(t); },
      rest() { canvas.width = canvas.height = 1; gl.viewport(0, 0, 1, 1); },  // 收起來了：整個視窗大的畫布（反鋸齒＋深度，約兩百 MB）先放掉，貼圖和程式留著，打開時 size() 再要回來
      clear() { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); },
      draw(q) {
        const z = Math.max(0, q.z || 0), per = F / (F - z), cr = q.cr || 0, fo = Math.min(1, (q.f1 || 0) / 3.14), a = q.a == null ? 1 : q.a, sh = (q.shade == null ? 1 : q.shade) * a;
        const ro = q.roll;
        if (ro && sh > 0.01) {  // 翻頁：影子只在捲起來的那一條前面（下一頁上）
          gl.disable(gl.DEPTH_TEST); gl.useProgram(B.p); gl.bindVertexArray(FLAT.vao); gl.uniform2f(B.u.uView, W, H); gl.uniform1f(B.u.uR, ro.dir);
          const c = Math.cos(ro.dir), s = Math.sin(ro.dir);
          for (const [dx, hw, blur, al] of [[0.5, 0.75, 0.42, 0.34], [0.9, 1.5, 1.1, 0.26]]) {
            const at = ro.x + ro.r * dx;
            gl.uniform2f(B.u.uC, q.x + at * c, q.y + at * s); gl.uniform2f(B.u.uH, ro.r * hw, (q.h / 2) * (1 + Math.abs(s)) + 4); gl.uniform1f(B.u.uG, Math.max(2, ro.r * blur)); gl.uniform1f(B.u.uA, al * sh); gl.uniform3f(B.u.uK, 0.035, 0.04, 0.09);
            gl.drawElements(gl.TRIANGLES, FLAT.n, gl.UNSIGNED_SHORT, 0);
          }
        } else if (sh > 0.01) {  // 陰影：越高越散、越淡、越偏
          gl.disable(gl.DEPTH_TEST); gl.useProgram(B.p); gl.bindVertexArray(FLAT.vao); gl.uniform2f(B.u.uView, W, H); gl.uniform1f(B.u.uR, q.rz || 0);
          const w = (q.w * (1 - cr) + (92 / q.s) * cr) * (1 - 0.32 * fo), h = q.h * (1 - cr) + (92 / q.s) * cr, tilt = Math.max(0.3, Math.cos(Math.min(1.2, Math.hypot(q.rx || 0, q.ry || 0))));
          for (const [dy, blur, spread, al] of [[1, 2, 0, 0.17], [16, 38, -14, 0.36]]) {
            const g = Math.max(0.6, (blur / 2) * q.s + z * 0.2), hw = Math.max(2, (w / 2 + spread) * q.s * tilt), hh = Math.max(2, (h / 2 + spread) * q.s * tilt), c = Math.cos(q.rz || 0), s = Math.sin(q.rz || 0), oy = dy * q.s;
            gl.uniform2f(B.u.uC, q.x - s * oy + z * 0.10, q.y + c * oy + z * 0.34); gl.uniform2f(B.u.uH, hw, hh); gl.uniform1f(B.u.uG, g); gl.uniform1f(B.u.uA, (al * sh * (q.deep || 1)) / (1 + z * 0.005)); gl.uniform3f(B.u.uK, 0.035, 0.04, 0.09);
            gl.drawElements(gl.TRIANGLES, FLAT.n, gl.UNSIGNED_SHORT, 0);
          }
        }
        const M = cr > 0.02 ? RAG : fo > 0 || ro ? FINE : SOFT;
        gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(A.p); gl.bindVertexArray(M.vao);
        gl.uniform2f(A.u.uView, W, H); gl.uniform1f(A.u.uF, F); gl.uniform2f(A.u.uSize, q.w, q.h); gl.uniform1f(A.u.uS, q.s); gl.uniform1f(A.u.uClip, q.clip || 1);
        gl.uniform3f(A.u.uPos, q.x, q.y, q.z || 0); gl.uniform3f(A.u.uRot, q.rx || 0, q.ry || 0, q.rz || 0); gl.uniform4f(A.u.uBend, q.bend || 0, q.dir || 0, q.flut || 0, q.ph || 0);
        gl.uniform4f(A.u.uRoll, ro ? ro.x : 0, ro ? ro.r : 1, ro ? ro.dir : 0, ro ? 1 : 0); gl.uniform2f(A.u.uCr, cr, q.seed || 0); gl.uniform3f(A.u.uFold, q.f1 || 0, q.f2 || 0, q.f3 || 0); gl.uniform1f(A.u.uA, a); gl.uniform1f(A.u.uGloss, q.gloss || 0); gl.uniform1f(A.u.uSoft, lean ? 1 : 0);
        const b = q.back || [0.93, 0.92, 0.88]; gl.uniform3f(A.u.uBack, b[0], b[1], b[2]);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, q.tex); gl.uniform1i(A.u.uTex, 0);
        gl.drawElements(gl.TRIANGLES, M.n, gl.UNSIGNED_SHORT, 0);
        return per;
      },
    };
    return api;
  };
})(window.PR);
