/* Kelvin：桌面精靈的角色。一只圓底燒瓶，軟木塞當帽子、橡膠手套當手，臉浮在液體裡；液體的溫度就是心情。
   這裡只負責畫和動（一個元素一隻）；視窗、選單、AI 在 pet.js 和 electron/sprite.cjs。
     const k = PR.Kelvin(元素)     k.mood("idle" | "think" | "talk" | "done" | "oops" | "sleep" | "wow" | "love")
     k.look(x, y)                 眼睛看哪裡（相對臉的中心，像素）
     k.shove(vx, vy)              被拖著走：身體擺、液體晃（彈簧）；k.land() 放下來時壓扁再彈回去
     k.mouth(0–1)                 說話時嘴巴張多大      k.hold("lens" | "pen" | "horn" | "")  手上拿的東西
   平常不動：只有眨眼和偶爾的小動作；沒在動的時候不排任何畫面更新，掛在桌面上不吃效能。 */
(function (PR) {
  "use strict";
  const INK = "#1e1638", lerp = (a, b, k) => a + (b - a) * k, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let seq = 0;
  const HEAT = { sleep: ["#5d74ff", "#9a8bff"], idle: ["#8f5bff", "#ff6fae"], think: ["#ff5a4d", "#ffc341"], talk: ["#ff6fae", "#ffa65c"], done: ["#ffb02e", "#ffe27a"], oops: ["#6f7a68", "#b0ad7c"], wow: ["#c44dff", "#ff8a5c"], love: ["#ff4f8b", "#ff9ec4"], dizzy: ["#3ecfa8", "#ffd36b"] };
  /* 眼皮（上、下，0 全開 1 全閉）、眉毛（高低、角度）、嘴巴的形狀、液面高度 */
  const FACE = {
    idle: { l: [0.16, 0], r: [0.3, 0], bl: [0, -6], br: [-5, 12], m: "smirk", lv: 0.64 }, think: { l: [0.42, 0.12], r: [0.5, 0.14], bl: [4, 14], br: [3, -16], m: "flat", lv: 0.7 }, talk: { l: [0.06, 0], r: [0.12, 0], bl: [-4, -8], br: [-5, 8], m: "talk", lv: 0.64 },
    done: { l: [0.02, 0.3], r: [0.04, 0.34], bl: [-7, -12], br: [-7, 12], m: "grin", lv: 0.66 }, oops: { l: [0.24, 0], r: [0.1, 0], bl: [-2, -20], br: [-4, 20], m: "wobble", lv: 0.5 }, sleep: { l: [1, 0], r: [1, 0], bl: [4, 0], br: [4, 0], m: "o", lv: 0.58 },
    wow: { l: [0, 0], r: [0, 0], bl: [-10, -6], br: [-11, 8], m: "o2", lv: 0.68 }, love: { l: [0.1, 0.28], r: [0.14, 0.3], bl: [-5, -10], br: [-5, 10], m: "grin", lv: 0.66 }, dizzy: { l: [0, 0], r: [0, 0], bl: [-6, -16], br: [-7, 18], m: "wobble", lv: 0.5 },
  };
  const MOUTH = { smirk: "M84 158 Q100 166 119 154", flat: "M88 160 Q101 157 114 161", grin: "M80 152 Q101 158 122 151 Q118 172 101 173 Q84 172 80 152Z", wobble: "M82 162 Q88 155 94 161 T106 161 T119 159", o: "M95 160 a6 5 0 1 0 12 0 a6 5 0 1 0 -12 0Z", o2: "M91 160 a10 11 0 1 0 20 0 a10 11 0 1 0 -20 0Z" };
  const talkPath = (v) => { const h = 3 + v * 17, w = 13 + (1 - v) * 4; return "M" + (101 - w) + " 156 Q101 " + (153 - v * 2) + " " + (101 + w) + " 156 Q" + (101 + w - 3) + " " + (156 + h) + " 101 " + (157 + h) + " Q" + (101 - w + 3) + " " + (156 + h) + " " + (101 - w) + " 156Z"; };
  const GLASS = "M81 44 L81 74 A68 68 0 1 0 119 74 L119 44 Z";  // 瓶頸＋圓肚
  function svg(id) {
    const eye = (k, x, y, r) => '<g class="kv-eye ' + k + '" data-x="' + x + '" data-y="' + y + '" data-r="' + r + '"><clipPath id="' + id + k + '"><circle cx="' + x + '" cy="' + y + '" r="' + r + '"/></clipPath><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="#fff"/><g clip-path="url(#' + id + k + ')"><g class="kv-pu"><ellipse cx="' + x + '" cy="' + y + '" rx="' + r * 0.4 + '" ry="' + r * 0.46 + '" fill="' + INK + '"/><circle cx="' + (x + r * 0.15) + '" cy="' + (y - r * 0.19) + '" r="' + r * 0.13 + '" fill="#fff"/></g><rect class="kv-lu" x="' + (x - r - 2) + '" y="' + (y - r * 3 - 2) + '" width="' + (r * 2 + 4) + '" height="' + r * 2 + '" rx="5"/><rect class="kv-ld" x="' + (x - r - 2) + '" y="' + (y + r + 2) + '" width="' + (r * 2 + 4) + '" height="' + r * 2 + '"/></g><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="none" stroke="' + INK + '" stroke-width="5"/><path class="kv-zz" d="M' + (x - r * 0.58) + " " + (y + 2) + " Q" + x + " " + (y + r * 0.62) + " " + (x + r * 0.58) + " " + (y + 2) + '" fill="none" stroke="' + INK + '" stroke-width="5" stroke-linecap="round"/><path class="kv-sp" d="M' + x + " " + y + " m0 -2 a" + r * 0.18 + " " + r * 0.18 + " 0 1 1 -1 " + r * 0.3 + " a" + r * 0.34 + " " + r * 0.34 + " 0 1 1 " + r * 0.42 + " -" + r * 0.5 + " a" + r * 0.52 + " " + r * 0.52 + " 0 1 1 -" + r * 0.98 + " " + r * 0.34 + '" fill="none" stroke="' + INK + '" stroke-width="3.6" stroke-linecap="round" style="transform-origin:' + x + "px " + y + 'px"/></g>';
    return '<svg class="kelvin" viewBox="0 0 202 236" aria-hidden="true"><defs><clipPath id="' + id + 'g"><path d="' + GLASS + '"/></clipPath><linearGradient id="' + id + 'h" x1="0" y1="0" x2=".25" y2="1"><stop class="kv-h1" offset="0"/><stop class="kv-h2" offset="1"/></linearGradient></defs>' +
      '<ellipse class="kv-sh" cx="100" cy="221" rx="52" ry="8" fill="#0b0720" opacity=".22"/>' +
      '<g class="kv-fire"><path class="kv-f1" d="M100 226 C78 224 80 206 90 196 C91 205 97 205 96 190 C108 198 124 210 118 219 C114 225 108 226 100 226Z" fill="#ff7a2f" stroke="' + INK + '" stroke-width="4.5" stroke-linejoin="round"/><path class="kv-f2" d="M100 225 C90 224 91 214 98 207 C100 213 109 214 107 220 C105 224 103 225 100 225Z" fill="#ffe27a"/></g>' +
      '<g class="kv-body">' +
        '<g class="kv-hand kv-l"><path d="M22 138 q-15 -7 -17 7 q-2 13 10 18 q13 5 21 -4 q5 -6 1 -14 q-3 -7 -9 -3 q-3 -6 -6 -4Z" fill="#43d6b5" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/><path d="M14 150 q5 4 10 2" fill="none" stroke="' + INK + '" stroke-width="3.4" stroke-linecap="round"/></g>' +
        '<path d="' + GLASS + '" fill="#f4f1ff" fill-opacity=".9"/>' +
        '<g clip-path="url(#' + id + 'g)"><g class="kv-liq"><path class="kv-w2" fill="url(#' + id + 'h)" opacity=".5"/><path class="kv-w1" fill="url(#' + id + 'h)"/></g><g class="kv-bub"><circle cx="64" cy="186" r="5"/><circle cx="140" cy="176" r="4"/><circle cx="92" cy="194" r="3.4"/><circle cx="122" cy="192" r="6"/><circle cx="76" cy="176" r="3"/><circle cx="108" cy="186" r="4"/></g></g>' +
        '<g class="kv-face">' + eye("kv-e1", 76, 122, 24) + eye("kv-e2", 126, 126, 18) + '<path class="kv-brow kv-b1" d="M56 92 Q72 82 90 90" fill="none" stroke="' + INK + '" stroke-width="7.5" stroke-linecap="round"/><path class="kv-brow kv-b2" d="M112 100 Q126 92 141 100" fill="none" stroke="' + INK + '" stroke-width="7" stroke-linecap="round"/><path class="kv-mouth" fill="none" stroke="' + INK + '" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/></g>' +
        '<path d="' + GLASS + '" fill="none" stroke="' + INK + '" stroke-width="7" stroke-linejoin="round"/><path d="M40 130 A62 62 0 0 1 52 100" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".92"/><path d="M39 146 a64 64 0 0 1 -.4 -5" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".92"/>' +
        '<rect x="73" y="36" width="54" height="13" rx="6.5" fill="#f4f1ff" stroke="' + INK + '" stroke-width="6.5"/>' +
        '<g class="kv-puff"><circle cx="88" cy="20" r="8"/><circle cx="102" cy="12" r="10"/><circle cx="116" cy="21" r="7"/></g>' +
        '<g class="kv-cork"><path d="M82 34 L85 13 Q100 8 116 13 L119 34 Z" fill="#d79a5b" stroke="' + INK + '" stroke-width="6" stroke-linejoin="round"/><path d="M93 20 h4 M104 25 h5 M96 28 h3" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/></g>' +
        '<g class="kv-hand kv-r"><g class="kv-prop kv-lens"><path d="M181 140 L186 112" stroke="' + INK + '" stroke-width="9" stroke-linecap="round"/><circle cx="189" cy="91" r="20" fill="#c9f3ff" fill-opacity=".8" stroke="' + INK + '" stroke-width="6"/><path d="M179 88 a11 11 0 0 1 7 -8" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/></g><g class="kv-prop kv-pen"><path d="M168 146 L192 82 L204 87 L181 151 L168 158Z" fill="#ffd23f" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/></g><g class="kv-prop kv-horn"><path d="M170 136 L173 121 L206 92 L214 134 L176 138Z" fill="#ff7a6b" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/><ellipse cx="210" cy="113" rx="6" ry="21" transform="rotate(-10 210 113)" fill="#ffd9c2" stroke="' + INK + '" stroke-width="5"/></g><path d="M180 138 q15 -7 17 7 q2 13 -10 18 q-13 5 -21 -4 q-5 -6 -1 -14 q3 -7 9 -3 q3 -6 6 -4Z" fill="#43d6b5" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/><path d="M188 150 q-5 4 -10 2" fill="none" stroke="' + INK + '" stroke-width="3.4" stroke-linecap="round"/></g>' +
      '</g><g class="kv-spark"><path d="M32 54 l5 11 11 5 -11 5 -5 11 -5 -11 -11 -5 11 -5Z"/><path d="M170 40 l4 9 9 4 -9 4 -4 9 -4 -9 -9 -4 9 -4Z"/><path d="M180 196 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z"/></g><text class="kv-z" x="146" y="54">z</text></svg>';
  }
  PR.Kelvin = function (host) {
    const id = "kv" + ++seq; host.innerHTML = svg(id);
    const el = host.firstElementChild, $ = (s) => el.querySelector(s), body = $(".kv-body"), w1 = $(".kv-w1"), w2 = $(".kv-w2"), mouth = $(".kv-mouth"), stops = [$(".kv-h1"), $(".kv-h2")], eyes = [$(".kv-e1"), $(".kv-e2")], brows = [$(".kv-b1"), $(".kv-b2")];
    const S = { mood: "idle", lv: 0.64, tilt: 0, tv: 0, tt: 0, rot: 0, rv: 0, rt: 0, sq: 0, sv: 0, ph: 0, amp: 1.5, at: 1.5, px: 0, py: 0, talk: 0 }; let raf = 0, last = 0, blinkT = 0, backT = 0;
    const wave = (k, off) => { const y = 198 - 136 * S.lv + off, dx = Math.tan((S.tilt * Math.PI) / 180) * 78, pts = []; for (let i = 0; i <= 8; i++) { const x = 22 + i * 19.75; pts.push([x, y + ((x - 101) / 78) * dx + Math.sin(S.ph * k + i * 1.25 + off) * S.amp]); } let d = "M" + pts[0].map((v) => v.toFixed(1)).join(" "); for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], m = (x0 + x1) / 2; d += " C" + m + " " + y0.toFixed(1) + " " + m + " " + y1.toFixed(1) + " " + x1 + " " + y1.toFixed(1); } return d + " L182 212 L20 212Z"; };
    const paint = () => { w1.setAttribute("d", wave(1, 0)); w2.setAttribute("d", wave(-0.8, -5)); body.style.transform = "rotate(" + S.rot.toFixed(2) + "deg) scale(" + (1 + S.sq * 0.5).toFixed(3) + "," + (1 - S.sq).toFixed(3) + ")"; };
    /* 彈簧：只有還在動的時候才一格一格算 */
    function tick(n) {
      const dt = Math.min(0.034, last ? (n - last) / 1000 : 0.016); last = n; raf = 0;
      const spring = (x, v, to, k, c) => { v += ((to - x) * k - v * c) * dt; return [x + v * dt, v]; };
      [S.rot, S.rv] = spring(S.rot, S.rv, S.rt, 130, 9); [S.tilt, S.tv] = spring(S.tilt, S.tv, S.tt - S.rot * 0.9, 60, 3.4); [S.sq, S.sv] = spring(S.sq, S.sv, 0, 260, 13);
      S.amp = lerp(S.amp, S.at, Math.min(1, dt * 3)); S.lv = lerp(S.lv, goal(), Math.min(1, dt * 4)); S.ph += dt * (S.mood === "think" ? 9 : 4.2); S.rt *= Math.pow(0.0006, dt); S.tt *= Math.pow(0.002, dt);
      paint(); const live = S.mood === "think" || Math.abs(S.rv) > 0.4 || Math.abs(S.rot - S.rt) > 0.15 || Math.abs(S.tv) > 0.6 || Math.abs(S.tilt + S.rot * 0.9) > 0.3 || Math.abs(S.sv) > 0.01 || Math.abs(S.sq) > 0.003 || Math.abs(S.amp - S.at) > 0.12 || Math.abs(S.lv - goal()) > 0.004; if (live && !document.hidden) raf = requestAnimationFrame(tick); else last = 0;
    }
    const goal = () => (S.fix == null ? FACE[S.mood].lv : S.fix);  // 計時的時候液面由時間決定
    const wake = () => { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } };
    const lids = (f) => eyes.forEach((e, i) => { const r = +e.dataset.r, [u, d] = f[i ? "r" : "l"]; e.querySelector(".kv-lu").style.transform = "translateY(" + (u * 2 * r + (u ? 2 : 0)).toFixed(1) + "px)"; e.querySelector(".kv-ld").style.transform = "translateY(" + (-d * 2 * r).toFixed(1) + "px)"; });
    const face = (m) => { const f = FACE[m]; lids(f); brows.forEach((b, i) => { const [y, a] = f[i ? "br" : "bl"]; b.style.transform = "translateY(" + y + "px) rotate(" + a + "deg)"; }); mouth.setAttribute("d", f.m === "talk" ? talkPath(S.talk) : MOUTH[f.m]); mouth.setAttribute("fill", /grin|o|talk/.test(f.m) ? "#5a1f4a" : "none"); };
    const blink = () => { clearTimeout(blinkT); blinkT = setTimeout(() => { if (!host.isConnected) return; if (S.mood !== "sleep" && !document.hidden) { const f = FACE[S.mood]; lids({ l: [1, 0], r: [1, 0] }); setTimeout(() => lids(FACE[S.mood] || f), 110); if (Math.random() < 0.22) setTimeout(() => { lids({ l: [1, 0], r: [1, 0] }); setTimeout(() => lids(FACE[S.mood]), 100); }, 240); } blink(); }, 2600 + Math.random() * 4600); };
    const K = {
      el, get state() { return S.mood; },
      mood(m, ms) { if (!FACE[m]) return; clearTimeout(backT); const was = S.mood; S.mood = m; el.dataset.mood = m; stops.forEach((s, i) => { s.style.stopColor = HEAT[m][i]; }); face(m); S.at = m === "think" ? 4.6 : m === "sleep" ? 0.6 : 1.5; if (was !== m && m === "done") { S.sv = -2.2; S.tv += 60; } if (was !== m && m === "wow") S.sv = -1.6; if (m === "oops") S.rv += 130; wake(); if (ms) backT = setTimeout(() => K.mood("idle"), ms); },
      look(x, y) { const d = Math.hypot(x, y) || 1, k = Math.min(1, d / 160); S.px = (x / d) * k; S.py = (y / d) * k; eyes.forEach((e) => { const r = +e.dataset.r; e.querySelector(".kv-pu").style.transform = "translate(" + (S.px * r * 0.42).toFixed(1) + "px," + (S.py * r * 0.4).toFixed(1) + "px)"; }); },
      shove(vx, vy) { S.rt = Math.max(-26, Math.min(26, -vx * 0.9)); S.tt = Math.max(-34, Math.min(34, vx * 1.5)); S.amp = Math.min(9, 1.5 + Math.hypot(vx, vy) * 0.3); S.sq = Math.max(-0.12, Math.min(0.1, -vy * 0.004)); wake(); },
      land() { S.sv = 3.2; S.tv += (Math.random() - 0.5) * 80; wake(); }, hop() { S.sv = -2.4; wake(); },
      mouth(v) { S.talk = Math.max(0, Math.min(1, v)); if (S.mood === "talk") mouth.setAttribute("d", talkPath(S.talk)); },
      fizz(v) { el.style.setProperty("--fz", Math.min(1, v).toFixed(2)); el.classList.toggle("fizzy", v > 0); if (v > 0) { S.amp = 3 + v * 7; wake(); } },
      level(v) { S.fix = v; wake(); },
      hold(p) { el.dataset.hold = p || ""; }, wave() { el.classList.remove("waving"); void el.getBoundingClientRect(); el.classList.add("waving"); setTimeout(() => el.classList.remove("waving"), 1300); }, pop() { el.classList.remove("popped"); void el.getBoundingClientRect(); el.classList.add("popped"); setTimeout(() => el.classList.remove("popped"), 1100); },
      stop() { clearTimeout(blinkT); clearTimeout(backT); cancelAnimationFrame(raf); },
    };
    paint(); K.mood("idle"); if (!still()) blink(); return K;
  };
})(window.PR);
