/* 匯入的角色素材（一包 SVG，格式見 easyread/spritepack.py）變成舞台上的角色。介面和 kelvin.js 一樣，pet.js 不用分是哪一個：
     const k = await PR.Puppet(stage, 素材的資料)      k.mood、k.hold、k.look、k.shove、k.land、k.hop、k.mouth、k.pop、k.fizz、k.level、k.wave、k.open、k.grab
   素材原封不動，只在載入時分層：瞳孔拆出來（會看著滑鼠）、眨眼和嘴形各存一張。沒有這些圖層的素材也能用，就是一張圖。
   狀態 → 姿勢的檔案照素材自己的 states.json；缺的用最接近的頂替。 */
(function (PR) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /* 狀態＋手上的東西 → 素材裡的哪一張。前面的沒有就用後面的 */
  const WANT = {
    idle: ["idle"], think: ["think_pen", "idle_lens", "idle"], talk: ["talk_horn", "idle"], done: ["done", "love", "idle"], oops: ["oops", "idle_drag", "idle"], sleep: ["sleep", "idle"], wow: ["wow", "idle"], love: ["love", "done", "idle"],
    dizzy: ["oops", "wow", "idle"], lens: ["idle_lens", "idle"], held: ["idle_drag", "idle"], fold: ["fold", "idle"], armor: ["armor", "idle"],
  };
  PR.puppetPose = (have, name) => (WANT[name] || ["idle"]).find((x) => have.includes(x)) || have[0];
  /* 素材是別人給的檔案：只留畫圖用的元素，事件、外部連結、會改屬性的動畫標籤都拿掉（後端收的時候檢查過一次，這裡再一次） */
  const TAG = new Set("svg g path rect circle ellipse line polyline polygon defs clippath mask lineargradient radialgradient stop use symbol image style title desc metadata text tspan filter pattern marker switch".split(" ")), OUT = /url\(\s*["']?\s*(?!#|data:image\/)/i;
  function clean(root) {
    for (const e of [root, ...root.querySelectorAll("*")]) { const n = e.localName.toLowerCase(); if (e !== root && !TAG.has(n) && !/^fe[a-z]+$/.test(n)) { e.remove(); continue; } if (n === "style" && (/@import|\\/.test(e.textContent) || OUT.test(e.textContent))) { e.remove(); continue; }
      for (const a of [...e.attributes]) { const k = a.localName.toLowerCase(), v = a.value.trim(); if (/^on/.test(k) || ((k === "href" || k === "src") && !/^(#|data:image\/(png|jpe?g|webp|gif)[;,])/i.test(v)) || OUT.test(v)) e.removeAttributeNode(a); } }
    return root;
  }
  PR.puppetClean = clean;
  const parse = (s) => { const d = new DOMParser().parseFromString(s, "image/svg+xml").documentElement; return d && d.localName === "svg" ? clean(d) : null; };
  const draw = (svg, w, h) => new Promise((ok) => { svg.setAttribute("width", w); svg.setAttribute("height", h); const u = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" })), i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d", { willReadFrequently: true }).drawImage(i, 0, 0, w, h); URL.revokeObjectURL(u); i.src = ""; ok(c); }; i.onerror = () => { URL.revokeObjectURL(u); ok(null); }; i.src = u; });
  const gone = (e) => { if (e) e.style.setProperty("display", "none", "important"); }, seen = (e) => { if (e) { e.style.setProperty("display", "inline", "important"); e.style.setProperty("opacity", "1", "important"); } };
  /* 一個元素在整張圖裡的位置：放進畫面量一次 */
  function boxes(svg, list) {
    const host = document.createElement("div"); host.style.cssText = "position:absolute;left:-9999px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden"; document.body.append(host); const room = host.attachShadow({ mode: "closed" }), s = svg.cloneNode(true), vb = svg.getAttribute("viewBox").split(/[\s,]+/).map(Number); s.setAttribute("width", vb[2]); s.setAttribute("height", vb[3]); room.append(document.importNode(s, true));
    const root = room.firstElementChild, o = root.getBoundingClientRect(), out = list.map((path) => { let e = root; for (const i of path) e = e && e.children[i]; if (!e) return null; const r = e.getBoundingClientRect(); return [vb[0] + r.left - o.left, vb[1] + r.top - o.top, r.width, r.height]; }); host.remove(); return out;
  }
  const pathOf = (root, e) => { const p = []; for (; e && e !== root; e = e.parentNode) p.unshift(Array.prototype.indexOf.call(e.parentNode.children, e)); return p; };
  /* 瞳孔：#eyes 裡面，小小的、深色的那一組 */
  function pupils(svg) {
    const eyes = svg.querySelector("#eyes"); if (!eyes) return []; const list = Array.from(eyes.children).filter((g) => g.tagName === "g" && g.getAttribute("transform")); if (!list.length || list.length > 2) return []; const bx = boxes(svg, list.map((g) => pathOf(svg, g))); return list.map((g, i) => ({ g, box: bx[i] })).filter((x) => x.box && x.box[2] > 1 && x.box[2] < 24);
  }
  const put = (st, c) => { const t = st.tex(c); c.width = c.height = 0; return t; };  // 傳到顯示卡之後，暫存的畫布馬上還回去
  async function pose(st, files, unit) {
    const svg = parse(files.still); if (!svg) return null; const vb = (svg.getAttribute("viewBox") || "0 0 100 100").split(/[\s,]+/).map(Number), d = (devicePixelRatio || 1) * 1.25, sc = unit * d, tw = Math.max(2, Math.ceil(vb[2] * sc)), th = Math.max(2, Math.ceil(vb[3] * sc)), cy = vb[1] + vb[3] / 2, mid = vb[0] >= 0 ? vb[0] + vb[2] / 2 : 0;  // 中線：素材把 x=0 當中間就照它的，一般從 0 開始的圖就取正中間
    const P = { rect: [(vb[0] - mid) * unit, -(vb[3] / 2) * unit, vb[2] * unit, vb[3] * unit], tw, th, eyes: null, shut: null, talk: null, shade: Math.min(66, vb[2] * unit * 0.42 + 8) }, pu = pupils(svg);
    const mo = files.motion ? parse(files.motion) : null, plain = (e) => { const c = (e || svg).cloneNode(true), q = document.createElementNS(NS, "style"); q.textContent = "*{animation:none!important;transition:none!important}"; c.append(q); return c; };  // 素材自己的動畫停在原樣，顏色的樣式留著
    if (pu.length) { const eyes = []; for (const { g, box } of pu) { const one = svg.cloneNode(false), m = g.cloneNode(true), pad = 2; one.setAttribute("viewBox", [box[0] - pad, box[1] - pad, box[2] + pad * 2, box[3] + pad * 2].join(" ")); let up = g.parentNode, tr = []; for (; up && up !== svg; up = up.parentNode) { const t = up.getAttribute && up.getAttribute("transform"); if (t) tr.unshift(t); } const w = document.createElementNS(NS, "g"); if (tr.length) w.setAttribute("transform", tr.join(" ")); w.append(m); one.append(w); const c = await draw(one, Math.ceil((box[2] + pad * 2) * sc * 2), Math.ceil((box[3] + pad * 2) * sc * 2)); if (c) eyes.push({ tex: put(st, c), x: (box[0] - pad - mid) * unit, y: (box[1] - pad - cy) * unit, w: (box[2] + pad * 2) * unit, h: (box[3] + pad * 2) * unit, rx: 11 * unit, ry: 7.5 * unit }); }
      if (eyes.length) { P.eyes = eyes; } }
    const base = plain(); if (P.eyes) pupils(base).forEach((x) => gone(x.g)); const c0 = await draw(base, tw, th); if (!c0) return null; P.open = put(st, c0);
    if (mo && mo.querySelector("#blink")) { const s = plain(mo); seen(s.querySelector("#blink")); gone(s.querySelector("#eyes")); gone(s.querySelector("#mid")); gone(s.querySelector("#closed")); const c = await draw(s, tw, th); if (c) P.shut = put(st, c); }
    if (mo && mo.querySelector("#closed") && mo.querySelector("#mid")) { const t = []; for (const on of ["closed", "mid", "mouth"]) { const s = plain(mo); gone(s.querySelector("#blink")); if (P.eyes) pupils(s).forEach((x) => gone(x.g)); for (const k of ["closed", "mid", "mouth"]) (k === on ? seen : gone)(s.querySelector("#" + k)); const c = await draw(s, tw, th); if (c) t.push(put(st, c)); } if (t.length === 3) P.talk = t; }
    return P;
  }

  PR.Puppet = async function (st, pack, o) {
    const have = pack.poses.map((p) => p.id), cast = {}, unit = pack.unit, get = (id) => { const p = pack.poses.find((x) => x.id === id); return Promise.all([p.still, p.motion].map((u) => (u ? fetch(u).then((r) => (r.ok ? r.text() : "")) : ""))).then(([still, motion]) => pose(st, { still, motion }, unit)); };
    const first = PR.puppetPose(have, "idle"); cast[first] = await get(first); if (!cast[first] || (o && o.live && !o.live())) return null; st.cast(cast); st.float(false);  // live：載入到一半又換了別的角色，就不要搶上台
    /* 其他姿勢用到才載入（每一張都要占記憶體）；打開選單要用的兩張先備好，不然會慢半拍 */
    const busy = {}, load = (id) => cast[id] ? Promise.resolve() : busy[id] || (busy[id] = get(id).then((p) => { if (p) cast[id] = p; else delete busy[id]; })), rest = (async () => { for (const n of ["fold", "armor"]) { await wait(60); await load(PR.puppetPose(have, n)); } })();
    const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches, S = { mood: "idle", hold: "", open: false, held: false, fix: null }; let backT = 0, blinkT = 0, idleT = 0, seq = 0;
    const show = (name, x) => { const id = PR.puppetPose(have, name); if (cast[id]) return st.pose(id, x); load(id).then(() => { if (cast[id] && PR.puppetPose(have, now()) === id) st.pose(id, x); }); }, now = () => (S.held ? "held" : S.mood !== "idle" ? S.mood : S.open ? "armor" : S.hold === "lens" ? "lens" : "idle");
    const rest_ = () => { clearTimeout(idleT); st.float(true); idleT = setTimeout(() => st.float(false), 14000); };  // 有動靜之後輕輕浮一陣子，沒人理就停下來
    const blink = () => { clearTimeout(blinkT); blinkT = setTimeout(() => { if (!document.hidden && S.mood !== "sleep") { st.blink(105); if (Math.random() < 0.2) setTimeout(() => st.blink(90), 230); } blink(); }, 2400 + Math.random() * 3800); };
    const K = {
      el: null, rest, get state() { return S.mood; },
      mood(m, ms) { clearTimeout(backT); const was = S.mood; S.mood = WANT[m] ? m : "idle"; st.cold(m === "sleep" ? 0.35 : 0); st.dizzy(m === "dizzy"); if (was !== S.mood) { show(now(), { flash: ["done", "love"].includes(m) ? 0.55 : 0, kick: m === "sleep" ? 0.6 : 2.4 }); if (m === "wow") { st.squash(-3.2); st.kick(70); } if (m === "done") { st.kick(120); st.boom(st.C.x, st.C.y - 30, 60); st.burst(st.C.x, st.C.y - 40, 9, "star", 1.1); } if (m === "love") { st.kick(80); st.burst(st.C.x + 18, st.C.y - 40, 7, "star", 0.8); } if (m === "oops") { st.tilt(0.3); st.burst(st.C.x + 26, st.C.y - 30, 7, "bubble"); } } if (ms) backT = setTimeout(() => K.mood("idle"), ms); rest_(); },
      hold(p) { if (S.hold === (p || "")) return; S.hold = p || ""; if (S.mood === "idle") show(now(), { kick: 1.6 }); },
      look: (x, y) => st.look(x, y), shove: (vx, vy) => st.shove(vx, vy), land() { st.squash(4.4); st.burst(st.C.x - 16, st.C.y + 42, 2, "puff", 0.7); st.burst(st.C.x + 16, st.C.y + 42, 2, "puff", 0.7); rest_(); }, hop() { st.squash(-3.4); st.kick(60); rest_(); },
      mouth: (v) => st.mouth(v), fizz(v) { st.dizzy(v > 0.3); if (v > 0) st.burst(st.C.x, st.C.y - 44, Math.ceil(v * 3), "bubble"); }, pop() { st.burst(st.C.x, st.C.y - 46, 14, "drop", 1.1); st.squash(-2.4); }, level(v) { S.fix = v; st.cold(v == null ? 0 : (1 - v) * 0.25); },
      wave() { K.mood("wow", 620); },
      grab(on) { S.held = on; st.hang(on); show(now(), { kick: 1.4 }); if (!on) rest_(); },
      /* 打開選單：門先亮、彎膝、站起來；關的時候反過來。中途改變主意就從現在的樣子接下去 */
      async open(on) {
        if (S.open === on) return; S.open = on; const me = ++seq; if (calm()) { st.portal(on); return show(now()); }
        if (on) { st.squash(2.6); await wait(60); if (me !== seq) return; st.portal(true); await wait(80); if (me !== seq) return; show("fold", { hot: true, time: 0.1, kick: -1.6 }); await wait(125); if (me !== seq) return; show("armor", { hot: true, time: 0.15, kick: 4.6 }); st.squash(-3); st.kick(46); }
        else { await wait(70); if (me !== seq) return; show("fold", { hot: true, time: 0.09, kick: -2 }); await wait(85); if (me !== seq) return; show(now(), { hot: true, time: 0.15, kick: 3 }); st.kick(54); st.portal(false); rest_(); }
      },
      stop() { clearTimeout(backT); clearTimeout(blinkT); clearTimeout(idleT); seq++; },
    };
    if (!calm()) blink(); rest_(); return K;
  };
  /* 沒有 WebGL 的電腦（遠端桌面、很舊的顯示卡）：同一包素材直接當圖片放，狀態換了就換一張 */
  PR.PuppetFlat = function (host, pack) {
    const have = pack.poses.map((p) => p.id), im = document.createElement("img"), S = { mood: "idle", hold: "", open: false, held: false }; im.id = "still"; im.alt = ""; im.draggable = false; host.append(im); let back = 0;
    const show = () => { const n = S.held ? "held" : S.mood !== "idle" ? S.mood : S.open ? "armor" : S.hold === "lens" ? "lens" : "idle", p = pack.poses.find((x) => x.id === PR.puppetPose(have, n)); if (!p || im.dataset.id === p.id) return; im.dataset.id = p.id; fetch(p.still).then((r) => r.text()).then((t) => { const m = t.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/); if (m && im.dataset.id === p.id) { im.style.width = m[1] * pack.unit + "px"; im.style.height = m[2] * pack.unit + "px"; im.src = p.still; } }, () => 0); };
    const K = new Proxy({ get state() { return S.mood; }, mood(m, ms) { clearTimeout(back); S.mood = WANT[m] ? m : "idle"; show(); if (ms) back = setTimeout(() => K.mood("idle"), ms); }, hold(p) { S.hold = p || ""; show(); }, open(on) { S.open = on; show(); }, grab(on) { S.held = on; show(); }, stop() { clearTimeout(back); } }, { get: (o, n) => (n in o ? o[n] : () => {}) }); show(); return K;
  };
})(window.PR = window.PR || {});
