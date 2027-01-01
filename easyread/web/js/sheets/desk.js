/* 快速記事的桌面：打開時一整疊紙飛出來散在桌上，中間那一張馬上就能寫；收起來時一張張飛回去疊好。
   - 動的時候整桌都用 3D 的紙畫（gl.js：會彎、有光影、有高度），全部停下來的那一格換回 DOM——字清楚、照樣選字、打字，也不再耗電。
     每張紙的位置、角度、高度、彎度各是一條彈簧，隨時可以打斷、改去別的地方（散到一半按 Esc，就從現在的樣子飛回去）。
   - 拿起來：紙跟著手，走得越快彎得越多；放開會滑一段。拖到下面的「揉掉／收起來／變成筆記」就照做。
   - 揉成一團丟進垃圾桶（一個月內拿得回來）、摺成紙飛機飛進抽屜、飛到上面變成一份筆記、浮成一張小視窗（桌面版）。
   - ⌘J 或 Esc 收起來、⌘↩ 新的一張、⌘⌫ 揉掉、⌥←→ 換一張；沒有在寫的時候直接打字就是新的一張；點兩下空的地方在那裡放一張新的。
   外殼（shell-sheets.js）叫 PR.desk.open({from, id, fresh})、close()；from 是主頁那一疊每一張現在在哪裡（視窗座標）。 */
(function (PR) {
  "use strict";
  const X = PR.sheets, root = PR.$("#desk");
  if (!X || !root || /[?&]float=/.test(location.search)) return;
  const { store, Sheet } = X, t = PR.t, ic = (n, c) => PR.icon(n, c || "sm"), $ = PR.$, PI = Math.PI;
  const layer = $("#layer"), cv = $("#gl"), bar = $("#bar"), tools = $("#tools"), drawer = $("#drawer1");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const S = new Map(), tmp = document.createElement("canvas");
  let W = 0, H = 0, dpr = 2, G, on = false, act = null, mode = "dom", raf = 0, last = 0, drag = null, tidy = PR.ls.get("foli-desk-tidy", false), slots = null, actAt = null, leaving = false, over = "", poll = 0, dropped = 0;
  const maxZ = () => Math.max(0, ...[...S.values()].map((q) => q.s.z || 0));

  /* ---------- 彈簧 ---------- */
  const KEYS = ["x", "y", "z", "rx", "ry", "rz", "s", "bend", "cr", "a"];
  const K = { x: [112, 18.5], y: [112, 18.5], z: [88, 14.5], rx: [66, 9.5], ry: [66, 9.5], rz: [80, 11.5], s: [128, 21], bend: [92, 8.6], cr: [150, 24], a: [170, 27] }, HAND = { x: [820, 46], y: [820, 46], rz: [120, 15], z: [160, 22], bend: [120, 15], rx: [110, 15], ry: [110, 15] };
  const EPS = { x: 0.25, y: 0.25, z: 0.4, rx: 0.002, ry: 0.002, rz: 0.0008, s: 0.0008, bend: 0.006, cr: 0.004, a: 0.01 };
  const still = (o) => Object.assign({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, bend: 0, cr: 0, a: 1 }, o);
  function body(sh, v) { sh.b = { v: still(v), u: Object.fromEntries(KEYS.map((k) => [k, 0])), to: still(v), wait: 0, dir: 0, flut: 0, ph: Math.random() * 6, f: [0, 0, 0], tw: [], seed: (X.hash(sh.id) % 628) / 100 }; }
  const go = (sh, to) => Object.assign(sh.b.to, to);
  /* 照著時間走的（摺紙飛機、揉成一團）；彈簧管不到的那幾樣 */
  function tween(sh, set, ms, ease) { return new Promise((ok) => sh.b.tw.push({ set, ms, at: 0, ease: ease || ((p) => p * p * (3 - 2 * p)), ok })); }
  const out3 = (p) => 1 - Math.pow(1 - p, 3), io = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  function step(sh, dt) {
    const b = sh.b;
    if (b.wait > 0) { b.wait -= dt; return true; }
    let busy = false;
    for (const w of b.tw) { w.at += dt * 1000; const p = Math.min(1, w.at / w.ms); w.set(w.ease(p), p); if (p >= 1) { w.done = true; w.ok(); } busy = true; }
    if (busy) b.tw = b.tw.filter((w) => !w.done);
    const n = Math.max(1, Math.ceil(dt / 0.0042)), h = dt / n, hand = drag && drag.sh === sh && drag.on;
    for (const k of KEYS) {
      const [st, da] = (hand && HAND[k]) || K[k], to = b.to[k];
      let v = b.v[k], u = b.u[k];
      if (Math.abs(to - v) < EPS[k] && Math.abs(u) < EPS[k] * 9) { b.v[k] = to; b.u[k] = 0; continue; }
      for (let i = 0; i < n; i++) { u += (st * (to - v) - da * u) * h; v += u * h; }
      b.v[k] = v; b.u[k] = u; busy = true;
    }
    if (b.v.z < 0) { b.v.z = 0; b.u.z *= -0.12; }
    const sp = Math.hypot(b.u.x, b.u.y);
    b.ph += dt * (5 + sp * 0.004); b.flut += (Math.min(15, sp * 0.011) * b.v.s - b.flut) * Math.min(1, dt * 9);
    return busy || !!hand;
  }

  /* ---------- 畫 ---------- */
  const rank = (q) => (drag && drag.on && drag.sh === q ? 3 : q.busy ? 2 : q === act ? 1 : 0);  // 手上拿著的、正在飛走的在最上面，再來是正在寫的那張
  const order = () => [...S.values()].filter((q) => q.b).sort((a, b) => rank(a) - rank(b) || (a.s.z || 0) - (b.s.z || 0) || (a.id < b.id ? -1 : 1));
  function place(sh) { const v = sh.b.v, h = sh.h; const c = sh.el.style; c.setProperty("--tx", (v.x - sh.w / 2).toFixed(2) + "px"); c.setProperty("--ty", (v.y - h / 2).toFixed(2) + "px"); c.setProperty("--rz", v.rz.toFixed(5) + "rad"); c.setProperty("--sc", v.s.toFixed(5)); }
  const sharp = (sh) => Math.min(2, dpr) * Math.max(0.3, sh === act ? Math.max(1, sh.b ? sh.b.to.s : 1) : sh.b ? Math.max(0.42, sh.b.to.s) : 0.6);
  /* 換成貼圖：只重畫內容變過、大小變過的那幾張 */
  function shots(list) {
    const need = list.filter((q) => !q.tex || q.stale || Math.abs(q.texK - sharp(q)) > 0.14);
    if (!need.length || !G) return;
    for (const q of need) q.el.classList.add("flat");
    for (const q of need) { q.texK = sharp(q); q.lookNow = X.snapshot(q, tmp, q.texK); q.tex = G.tex(tmp, q.tex); q.stale = false; q.back = X.rgb(q.lookNow.back); }
    for (const q of need) { q.el.classList.remove("flat"); if (q.b) place(q); }
  }
  function render() {
    if (!G) { let i = 1; for (const q of order()) { q.el.style.zIndex = i++; q.el.style.opacity = q.b.v.a; place(q); } return; }
    G.clear();
    const deep = X.dark() ? 1.5 : 1;
    for (const q of order()) {
      const b = q.b, v = b.v; if (!q.tex || v.a < 0.01) continue;
      G.draw({ tex: q.tex, w: q.w, h: q.h, x: v.x, y: v.y, z: v.z, rx: v.rx, ry: v.ry, rz: v.rz, s: v.s, bend: v.bend, dir: b.dir, flut: b.flut, ph: b.ph, cr: Math.max(0, v.cr), seed: b.seed, f1: b.f[0], f2: b.f[1], f3: b.f[2], a: Math.min(1, v.a), back: q.back, gloss: q.lookNow.sheen === 2 ? 1.4 : q.lookNow.sheen ? 0.5 : 0.12, deep, shade: Math.min(1, v.a) * (q.lookNow.clear ? 0.55 : 1) });
    }
  }
  function toGL() {
    if (mode === "gl") return;
    mode = "gl"; root.classList.add("fly");
    if (G) shots([...S.values()].filter((q) => q.b));
    last = performance.now();
  }
  function settle() {
    let i = 1;
    for (const q of order()) { q.el.style.zIndex = i++; q.el.style.opacity = ""; place(q); q.paper(Math.min(2, dpr) * Math.max(0.4, q.b.v.s)); }
    mode = "dom"; root.classList.remove("fly");
    if (G) G.clear();
    putTools();
    if (leaving) return gone();
  }
  function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000)) * PR.desk.rate; last = now;
    if (drag && drag.on) hold(dt);
    let busy = false;
    for (const q of S.values()) if (q.b && step(q, dt)) busy = true;
    if (busy) { render(); raf = requestAnimationFrame(tick); } else settle();
  }
  function fly() { toGL(); render(); run(); }

  /* ---------- 每張紙該在哪裡 ---------- */
  function fit(sh) { const s = Math.min(1.12, (W - 150) / sh.w, (H - 128) / sh.h); return Math.max(0.5, s); }
  function layout() {
    // 位子照建立的先後，不照最近改過：改一張、換一張寫的時候，其他的都留在原地。正在寫的那張也算一個位子（拿起來了，空著）
    const all = [...S.values()].filter((q) => !q.busy).sort((a, b) => String(b.s.created).localeCompare(String(a.s.created)) || (a.id < b.id ? -1 : 1)), rest = all.filter((q) => q !== act), n = all.length;
    const top = 26, bottom = 92, w = W - 60, h = H - top - bottom, k = Math.max(0.3, Math.min(0.66, Math.sqrt((w * h * (act ? 0.5 : 0.62)) / Math.max(3, n) / (420 * 540)))), cols = Math.max(1, Math.round(Math.sqrt((n * w) / h * (540 / 420)))), rows = Math.max(1, Math.ceil(n / cols));
    rest.forEach((q) => {
      const i = all.indexOf(q), hs = X.hash(q.id), j = ((hs % 97) / 97 - 0.5), j2 = (((hs >> 8) % 89) / 89 - 0.5), r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols, c = i % cols;
      let x = 30 + (w / inRow) * (c + 0.5), y = top + (h / rows) * (r + 0.5), rot = 0;
      const s = Math.min(k * Math.min(1, 540 / q.h) * (q.w < 300 ? 1.12 : 1), (h / rows) / q.h * (tidy ? 0.92 : 1.12));
      if (!tidy) {
        if (q.s.x >= 0 && q.s.y >= 0) { x = q.s.x * W; y = q.s.y * H; rot = (q.s.r || 0) * PI / 180; }
        else { x += j * (w / inRow) * 0.36; y += j2 * (h / rows) * 0.26; rot = (j * 13 + (j2 > 0 ? 1.6 : -1.6)) * PI / 180; }
      }
      if (act) {  // 中間讓給正在寫的那張：被蓋住的往兩邊推，露出一塊來
        const a = act.goal || { x: W / 2, y: H / 2, s: 1 }, hw = (act.w * a.s) / 2, me = q.w * s, dx = x - a.x, side = Math.abs(dx) > 8 ? Math.sign(dx) : hs % 2 ? 1 : -1, free = side > 0 ? W - (a.x + hw) - 66 : a.x - hw, need = hw + (side > 0 ? 66 : 14) + me * 0.36;
        if (Math.abs(dx) < need) x = a.x + side * (hw + (side > 0 ? 66 : 14) + Math.max(me * 0.22, Math.min(me * 0.5, free * 0.5)) + (((hs >> 4) % 61) / 61) * Math.max(0, free - me * 0.62));
      }
      const m = (q.w * s) * 0.3;
      q.goal = { x: Math.max(m, Math.min(W - m, x)), y: Math.max(q.h * s * 0.28, Math.min(H - 66, y)), rz: rot, s };
    });
    if (act) { const s = fit(act); act.goal = { x: Math.max(act.w * s * 0.4, Math.min(W - act.w * s * 0.4, actAt ? actAt.x : W / 2 - (W > 700 ? 14 : 0))), y: Math.max(act.h * s * 0.42, Math.min(H - 60, actAt ? actAt.y : (H - 46) / 2)), rz: 0, s }; }
  }
  /* 往 goal 去。push：給多少「丟出去」的力 */
  function send(sh, o) {
    const b = sh.b, g = sh.goal, dx = g.x - b.v.x, dy = g.y - b.v.y, d = Math.hypot(dx, dy), p = (o && o.push) || 0;
    go(sh, { x: g.x, y: g.y, z: 0, rx: 0, ry: 0, rz: g.rz, s: g.s, bend: 0, a: 1, cr: 0 });
    b.wait = (o && o.wait) || 0;
    if (p) {
      b.dir = Math.atan2(dy, dx) + (((X.hash(sh.id) >> 3) % 60) / 60 - 0.5) * 0.9;
      b.u.z += 420 * p + Math.min(900, d * 0.9) * p; b.u.bend += (3.4 + d * 0.006) * p; b.u.ry += Math.max(-4, Math.min(4, dx * 0.006)) * p; b.u.rx += Math.max(-4, Math.min(4, -dy * 0.006)) * p; b.u.rz += ((((X.hash(sh.id) >> 5) % 100) / 100) - 0.5) * 5 * p;
    }
  }
  function flow(push) { layout(); for (const q of S.values()) if (q.b && !q.busy) send(q, { push: push || 0 }); fly(); }

  /* ---------- 紙 ---------- */
  function add(s, at) {
    const q = new Sheet(s); S.set(s.id, q); layer.append(q.el);
    q.measure(H ? (H - 128) : 760);
    q.onsize = () => { if (q !== act) return; const was = q.h, s0 = fit(q); q.measure((H - 128) / s0); if (q.h !== was && mode === "dom") { layout(); Object.assign(q.b.v, { y: q.goal.y, s: q.goal.s }); q.b.to = Object.assign(q.b.to, { y: q.goal.y, s: q.goal.s }); place(q); q.paper(Math.min(2, dpr) * q.b.v.s); putTools(); } };
    if (at) body(q, at);
    return q;
  }
  function rid(q) { if (q.tex && G) G.free(q.tex); q.destroy(); S.delete(q.id); if (act === q) act = null; }
  /* 桌上該有哪些：沒收起來、沒丟掉的，最近的四十張 */
  function sync() {
    const want = store.list().slice(0, 40), ids = new Set(want.map((s) => s.id));
    for (const q of [...S.values()]) if (!ids.has(q.id) && !q.busy && q !== act) rid(q);
    for (const s of want) if (!S.has(s.id)) add(s);
  }
  function brush() { for (const q of S.values()) { q.restyle(); q.measure((H - 128) / (q === act ? fit(q) : 1)); } if (on) { layout(); for (const q of S.values()) if (q.b) { Object.assign(q.b.v, q.goal); Object.assign(q.b.to, q.goal); } settle(); } }

  /* 拿這一張來寫：它到中間、轉正、放大，原來那張回自己的位置 */
  function activate(q, o) {
    if (act === q) { if (q) q.edit(o); return; }
    toGL();
    const old = act;
    if (old) { calmDown(old); }
    act = q; actAt = null;
    if (q) { q.s.z = maxZ() + 1; if (!q.s._new) store.patch(q.s, { z: q.s.z }); q.el.classList.add("on"); q.measure((H - 128) / 1); q.measure((H - 128) / fit(q)); }
    if (G) shots([...S.values()].filter((x) => x.b));
    if (q) q.edit(Object.assign({ quiet: true }, o));
    if (!o || !o.hold) flow(0.42);
    if (q) { q.ed.focus("end"); }
    root.classList.toggle("writing", !!q);
  }
  /* 不寫了：存起來、換回只給看的；空的那張就收掉 */
  function calmDown(q) {
    q.el.classList.remove("on");
    if (q.empty) { q.busy = true; if (q.s._new) store.all.delete(q.id); else store.patch(q.s, { deleted: true }); go(q, { a: 0, s: q.b.v.s * 0.9, y: q.b.v.y + 30 }); setTimeout(() => { q.busy = false; rid(q); if (on) run(); }, 360); return; }
    if (q.s._dirty) store.save(q.s);
    q.show(); q.measure(q.minH * 1.35);
  }
  function rest() { if (!act) return; const q = act; toGL(); act = null; calmDown(q); root.classList.remove("writing"); flow(0.3); }
  function fresh(o) {
    const s = store.create(Object.assign({ style: PR.ls.get("foli-sheet-style", ""), z: maxZ() + 1 }, o && o.data)), p = $("[data-b=new]", bar).getBoundingClientRect(), q = add(s, { x: (o && o.x) || p.left + p.width / 2, y: (o && o.y) || H + 120, s: 0.34, rz: 0.3, z: 60, bend: 1.2 });
    q.b.dir = -PI / 2;
    activate(q); q.b.u.z += 500;
    if (o && o.at) { actAt = o.at; flow(0); }
    return q;
  }
  const TEMPLATES = () => { const d = new Date(), day = d.getMonth() + 1 + "/" + d.getDate(); return [
    { label: t("空白"), icon: "note", keys: "⌘↩", fn: () => fresh() },
    { label: t("會議：記錄時間"), icon: "clock", fn: () => fresh({ data: { style: "ruled", clock: true, size: "l", text: "# " + t("會議") + " " + day + "\n" } }) },
    { label: t("待辦清單"), icon: "todo", fn: () => fresh({ data: { style: "legal", text: "# " + t("待辦") + "\n- [ ] " } }) },
    { label: t("小張"), icon: "sticky", fn: () => fresh({ data: { style: "legal", size: "s" } }) },
    { label: t("黑色卡片：想法"), icon: "bulb", fn: () => fresh({ data: { style: "slate" } }) },
  ]; };

  /* ---------- 打開、收起來 ---------- */
  function gpu() { if (G === undefined) G = calm.matches ? null : PR.sheetGL(cv); if (G && G.lost) { G = PR.sheetGL(cv); for (const q of S.values()) q.tex = null; } }
  /* 滑鼠移到主頁那一疊上：先把每張紙的貼圖畫好，點下去第一格就能動 */
  function prime() { if (on || !store.ready) return; gpu(); resize(); sync(); for (const q of S.values()) { q.restyle(); q.measure(q.minH * 1.35); } if (G) { shots([...S.values()]); if (!on) G.rest(); } }
  function resize() { W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); if (G) G.size(W, H, dpr); }
  async function open(o) {
    o = o || {};
    if (on && !leaving) { if (o.id && S.get(o.id)) activate(S.get(o.id)); else if (o.fresh) fresh(); return; }
    gpu();
    leaving = false; on = true; actAt = null; slots = o.from && o.from.length ? o.from : null;
    document.documentElement.classList.add("desk-on"); root.hidden = false; resize();
    if (!store.ready) await Promise.race([store.load().catch(() => {}), new Promise((f) => setTimeout(f, 900))]); else store.load().catch(() => {});
    const saved = store.rescue();
    sync();
    // 寫哪一張：指定的、剛才還在寫的（四十分鐘內，同一場會）、不然一張新的
    const recent = store.list()[0], again = recent && Date.now() - Date.parse(recent.updated || recent.created) < 40 * 6e4;
    let q = (o.id && S.get(o.id)) || (saved && S.get(saved.id)) || (!o.fresh && again && S.get(recent.id)) || null;
    if (o.id && !q && store.all.get(o.id)) { const s = store.all.get(o.id); delete s.archived; delete s.deleted; store.patch(s, { archived: false, deleted: false }); q = add(s); }
    if (!q) q = add(store.create({ style: PR.ls.get("foli-sheet-style", ""), z: maxZ() + 1 }));
    const list = [...S.values()].filter((x) => x !== q).sort((a, b) => String(b.s.updated || b.s.created).localeCompare(String(a.s.updated || a.s.created)));
    const at = (i) => { const f = slots ? slots[Math.min(i, slots.length - 1)] : { x: W - 150, y: 18, s: 0.06, r: 0 }; return { x: f.x, y: f.y, s: f.s || 0.1, rz: ((f.r || 0) * PI) / 180, z: Math.max(0, 8 - i * 1.4) }; };
    // 疊著的樣子：主頁那一疊最上面的是最近的
    const top = slots && slots[0] && slots[0].id === q.id;
    body(q, at(0)); list.forEach((x, i) => body(x, at(top ? i + 1 : i)));
    act = q; q.el.classList.add("on"); q.measure(H - 128); q.measure((H - 128) / fit(q)); q.s.z = maxZ() + 1;
    root.classList.add("writing", "in"); layout();
    for (const x of S.values()) if (x.b) x.b.to.s = x.goal.s;  // 貼圖照落地後的大小畫
    mode = "dom"; toGL();
    q.edit({ quiet: true });
    send(q, { push: 0.85 }); list.forEach((x, i) => send(x, { push: 1.05, wait: 0.045 + Math.min(i, 16) * 0.03 }));
    fly(); window.focus(); q.ed.focus("end");
    clearInterval(poll); poll = setInterval(() => { if (!document.hidden) store.load().catch(() => {}); }, 4000);
    paintBar();
  }
  function close(to) {
    if (!on || leaving) return;
    leaving = true; closeDrawer(); closePop(); tools.classList.remove("on"); clearInterval(poll);
    toGL();
    if (act) { const q = act; act = null; q.el.classList.remove("on"); if (q.empty) { if (q.s._new) store.all.delete(q.id); else store.patch(q.s, { deleted: true }); q.trash = true; } else { if (q.s._dirty) store.save(q.s); q.show(); q.stale = false; } q.first = true; }
    slots = to && to.length ? to : slots && to !== null ? slots : null;
    const list = [...S.values()].filter((q) => q.b && !q.busy).sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0) || String(b.s.updated || b.s.created).localeCompare(String(a.s.updated || a.s.created)));
    let k = 0;
    list.forEach((q, i) => {
      const f = slots ? slots[Math.min(q.trash ? 0 : k, slots.length - 1)] : { x: W - 150, y: 18, s: 0.05, r: 0 };
      if (!q.trash) k++;
      q.goal = { x: f.x, y: f.y, s: f.s, rz: ((f.r || 0) * PI) / 180 }; q.s.z = 1e6 - i;
      send(q, { push: 0.55, wait: Math.min(i, 14) * 0.018 }); q.b.dir += PI;
      if (!slots || q.trash) go(q, { a: 0 });
    });
    root.classList.remove("in", "writing");
    for (const kx of ["x", "y", "s"]) K[kx] = [165, 25];
    fly();
    say("sheets-closing");
  }
  function gone() {
    leaving = false; on = false;
    for (const kx of ["x", "y"]) K[kx] = [112, 18.5]; K.s = [128, 21];
    for (const q of [...S.values()]) { q.first = false; if (q.trash) rid(q); else { delete q.b; } }
    root.hidden = true; document.documentElement.classList.remove("desk-on"); if (G) G.rest();
    say("sheets-closed");
  }
  const say = (type, o) => { if (window.parent !== window) window.parent.postMessage(Object.assign({ easyread: true, type }, o), location.origin); };

  /* ---------- 揉掉、紙飛機、變成筆記 ---------- */
  const mid = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const bump = (el) => { if (el && el.animate) el.animate([{ scale: 1 }, { scale: 1.28, offset: 0.35 }, { scale: 0.94, offset: 0.7 }, { scale: 1 }], { duration: 420, easing: "ease-out" }); };
  function off(q) { if (act === q) { act = null; q.el.classList.remove("on"); root.classList.remove("writing"); } q.busy = true; tools.classList.remove("on"); toGL(); if (q.live) { shots([q]); if (q.s._dirty) store.save(q.s); q.show(); q.stale = false; } q.s.z = maxZ() + 50; }
  async function crumple(q) {
    if (!q || q.busy) return;
    if (q.empty) { toGL(); act = act === q ? null : act; root.classList.toggle("writing", !!act); calmDown(q); flow(0.2); return; }
    off(q); layout(); for (const x of S.values()) if (x !== q && x.b) send(x);
    const b = q.b, bin = $("[data-b=bin]", bar), p = mid(bin);
    if (!G) { go(q, { x: p.x, y: p.y, s: 0.05, a: 0 }); fly(); await new Promise((f) => setTimeout(f, 420)); }
    else {
      go(q, { z: 130, x: b.v.x + (p.x - b.v.x) * 0.12, y: b.v.y - 24, rz: b.v.rz + 0.7 }); fly();
      await tween(q, (e) => { b.v.cr = b.to.cr = e; b.v.rx = b.to.rx = e * 1.1; b.v.ry = b.to.ry = e * -1.5; }, 430, (x) => x * x * (3 - 2 * x));
      const x0 = b.v.x, y0 = b.v.y, r0 = b.v.rz;
      await tween(q, (e, k) => { b.v.x = b.to.x = x0 + (p.x - x0) * k; b.v.y = b.to.y = y0 + (p.y - y0) * k * k - Math.sin(k * PI) * 120; b.v.rz = b.to.rz = r0 + k * 7; b.v.s = b.to.s = b.v.s + (0.42 - b.v.s) * 0.06; if (k > 0.86) b.v.a = b.to.a = 1 - (k - 0.86) / 0.14; }, 470, (x) => x);
    }
    bump(bin);
    store.patch(q.s, { deleted: true }); q.busy = false; const s = q.s; rid(q); run(); paintBar();
    PR.toast(t("已刪除"), { label: t("還原"), fn: () => back(s) }, 6000);
  }
  /* 拿回來：從垃圾桶（一團攤開）或抽屜飛回桌上 */
  function back(s, from) {
    store.patch(s, { deleted: false, archived: false });
    if (!on) return;
    const p = from || mid($("[data-b=bin]", bar)), q = S.get(s.id) || add(s, { x: p.x, y: p.y, s: from ? from.s : 0.4, cr: from ? 0 : 1, z: 60, rz: from ? 0 : 3 });
    if (!q.b) body(q, { x: p.x, y: p.y, s: 0.3 });
    toGL(); layout(); send(q, { push: 0.8 }); for (const x of S.values()) if (x !== q && x.b) send(x); fly(); paintBar();
  }
  async function plane(q) {
    if (!q || q.busy || q.empty) return;
    off(q); layout(); for (const x of S.values()) if (x !== q && x.b) send(x);
    const b = q.b, box = $("[data-b=box]", bar), p = mid(box);
    if (!G) { go(q, { x: p.x, y: p.y, s: 0.05, a: 0 }); fly(); await new Promise((f) => setTimeout(f, 420)); }
    else {
      const cx = Math.max(200, Math.min(W - 200, b.v.x)), cy = Math.max(200, b.v.y - 60);
      go(q, { x: cx, y: cy, z: 150, rz: 0, s: Math.min(b.v.s, 0.6), rx: -0.35 }); fly();
      await tween(q, (e) => { b.f[0] = e * PI; }, 300); await tween(q, (e) => { b.f[1] = e * PI; }, 270);
      go(q, { rz: 0.9, rx: -0.9, s: 0.4 }); await tween(q, (e) => { b.f[2] = e; }, 260);
      // 先往右上滑出去，繞一圈，再衝進抽屜
      const x0 = b.v.x, y0 = b.v.y, pt = (k) => { const a = 1 - k; return [a * a * a * x0 + 3 * a * a * k * (x0 + W * 0.42) + 3 * a * k * k * (W * 0.62) + k * k * k * p.x, a * a * a * y0 + 3 * a * a * k * (y0 - H * 0.52) + 3 * a * k * k * (-H * 0.06) + k * k * k * p.y]; };
      await tween(q, (e, k) => { const [x1, y1] = pt(e), [x2, y2] = pt(Math.min(1, e + 0.012)), dir = Math.atan2(y2 - y1, x2 - x1); if (k < 0.99) { let r = dir + PI / 2; while (r - b.v.rz > PI) r -= 2 * PI; while (r - b.v.rz < -PI) r += 2 * PI; b.v.rz = b.to.rz = b.v.rz + (r - b.v.rz) * 0.24; } b.v.x = b.to.x = x1; b.v.y = b.to.y = y1; b.v.ry = b.to.ry = Math.sin(k * PI * 2) * 0.55; b.v.s = b.to.s = 0.4 - e * 0.27; if (k > 0.93) b.v.a = b.to.a = 1 - (k - 0.93) / 0.07; }, 980, (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2));
    }
    bump(box);
    store.patch(q.s, { archived: true }); q.busy = false; const s = q.s; rid(q); run(); paintBar();
    PR.toast(t("已封存"), { label: t("還原"), fn: () => back(s, Object.assign(p, { s: 0.1 })) }, 5000);
  }
  async function toNote(q) {
    if (!q || q.busy || q.empty) return;
    off(q); layout(); for (const x of S.values()) if (x !== q && x.b) send(x);
    const b = q.b; go(q, { z: 60 }); fly();
    try {
      const n = await store.toNote(q.s);
      go(q, { x: W * 0.32, y: -90, s: 0.16, rz: -0.05, bend: 0.7, a: 0.9 }); b.dir = PI / 2; fly();
      setTimeout(() => { q.busy = false; rid(q); close(); say("open", { url: "/note/" + n.id }); say("notes-changed"); }, 330);
    } catch (e) { q.busy = false; layout(); send(q); fly(); PR.toast(PR.esc(e.message)); }
  }
  /* 浮成一張小視窗，一直在最上面（桌面版）；瀏覽器裡開一個小視窗 */
  async function floating(q) {
    if (!q || q.empty && q.s._new) { if (!q) return; }
    if (q.s._dirty || q.s._new) { if (q.s._new && q.empty) { q.s.text = " "; q.s._dirty = true; } await store.save(q.s); }
    const v = q.b.v, r = { id: q.id, x: Math.round(v.x - (q.w * v.s) / 2), y: Math.round(v.y - (q.h * v.s) / 2), w: Math.round(Math.min(q.w, 420)), h: Math.round(Math.min(q.h, 520)) };
    let shell = null; try { shell = window.parent !== window && window.parent.PR && window.parent.PR.sheets1; } catch (e) { shell = null; }
    if (shell && shell.float) shell.float(r); else window.open("/sheets?float=" + q.id, "foli-sheet-" + q.id, "popup,width=" + r.w + ",height=" + r.h);
    close();
  }

  /* ---------- 旁邊那一排：正在寫的這張 ---------- */
  const TOOLS = [["paper", "palette", t("紙張樣式")], ["size", "expand", t("切換大小")], ["todo", "todo", t("待辦（[]）")], ["clock", "clock", t("會議：記錄時間")], ["image", "image", t("插入圖片")], ["ai", "sparkle", t("AI 整理成重點、決定、待辦")], 0,
    ["float", "pip", t("置於最上層")], ["note", "newdoc", t("轉換為筆記")], ["plane", "send", t("封存")], ["bin", "trash", t("刪除（⌘⌫）")]];
  tools.innerHTML = TOOLS.map((x) => (x ? '<button type="button" class="btn icon" data-a="' + x[0] + '" title="' + (PR.kbd ? PR.kbd(x[2]) : x[2]) + '" data-side="left">' + ic(x[1]) + "</button>" : "<i></i>")).join("");
  tools.addEventListener("mousedown", (e) => e.preventDefault());
  tools.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b && act) run1(b.dataset.a, b); });
  function putTools() {
    const q = act; tools.classList.toggle("on", !!q && on && !leaving && mode === "dom");
    if (!q || !q.b) return;
    const v = q.b.v, w = q.w * v.s, right = v.x + w / 2 + 14, tall = tools.offsetHeight || 420, side = right + 46 < W;
    tools.classList.toggle("low", !side);
    tools.style.cssText = side ? "left:" + right + "px;top:" + Math.max(10, Math.min(H - tall - 80, v.y - tall / 2)) + "px" : "";
    $("[data-a=clock]", tools).classList.toggle("lit", !!q.s.clock);
  }
  function run1(a, b) {
    const q = act, s = q.s;
    if (a === "bin") return crumple(q); if (a === "plane") return plane(q); if (a === "note") return toNote(q); if (a === "float") return floating(q); if (a === "ai") return tidyUp(q, b);
    if (a === "paper") return papers(b);
    if (a === "todo") { q.ed.focus("end"); const c = q.ed.current ? q.ed.current() : {}; q.ed.convert(c.kind === "todo" ? "p" : "todo"); return; }
    if (a === "clock") { const v = !s.clock; q.s.clock = v; if (v) q.stamp(); keep({ clock: v }); q.head(); q.times(); putTools(); q.ed.focus("end"); return; }
    if (a === "size") { const L = ["s", "", "l"]; keep({ size: L[(L.indexOf(s.size || "") + 1) % 3], style: s.style === "receipt" ? "" : s.style }); return reshape(q); }
    if (a === "image") { const i = PR.el("input", { type: "file", accept: "image/*", multiple: "" }); i.addEventListener("change", async () => { for (const f of i.files) { try { const r = await fetch("/api/sheets/clip", { method: "POST", headers: { "Content-Type": f.type, "X-Token": PR.token || "" }, body: f }), d = await r.json(); if (!r.ok) throw new Error(d.error); q.ed.insert("![](" + d.src + ")"); } catch (err) { PR.toast(PR.esc(err.message)); } } }); i.click(); }
  }
  const keep = (f) => { Object.assign(act.s, f); if (!act.s._new) store.patch(act.s, f); };
  function reshape(q) { q.restyle(); q.measure((H - 128) / fit(q)); q.head(); q.times(); layout(); Object.assign(q.b.to, q.goal); Object.assign(q.b.v, q.goal); q.stale = true; settle(); q.el.animate([{ scale: 0.97 }, { scale: 1 }], { duration: 260, easing: "cubic-bezier(.2,1.4,.4,1)" }); }

  /* ---------- 挑紙 ---------- */
  let pop = null;
  const closePop = () => { if (pop) { const p = pop; pop = null; p.classList.remove("open"); setTimeout(() => p.remove(), 160); } };
  function papers(b) {
    if (pop) return closePop();
    pop = PR.el("div", { class: "dk-pop", role: "menu" }, PR.paper.IDS.map((k) => '<button type="button" data-k="' + k + '" class="' + ((act.s.style || "") === k ? "on" : "") + '"><canvas></canvas><span>' + PR.paper.NAMES[k] + "</span></button>").join(""));
    root.append(pop);
    pop.querySelectorAll("button").forEach((x) => PR.paper.paint(x.querySelector("canvas"), x.dataset.k, 150, 190, 0.62 * dpr, X.dark()));
    const r = b.getBoundingClientRect(), w = 316; pop.style.left = (r.left - w - 12 > 8 ? r.right + 10 + w < W ? r.right + 10 : r.left - w - 10 : 8) + "px"; pop.style.top = Math.max(10, Math.min(H - pop.offsetHeight - 12, r.top - 20)) + "px";
    pop.addEventListener("mousedown", (e) => e.preventDefault());
    pop.addEventListener("click", (e) => { const x = e.target.closest("[data-k]"); if (!x || !act) return; PR.ls.set("foli-sheet-style", x.dataset.k); keep({ style: x.dataset.k }); reshape(act); pop.querySelectorAll("button").forEach((y) => y.classList.toggle("on", y === x)); });
    requestAnimationFrame(() => pop && pop.classList.add("open"));
  }

  /* ---------- AI 整理：寫成另一張，原來的留著 ---------- */
  async function tidyUp(q, b) {
    if (q.empty || q.ai) return;
    q.ai = true; b.classList.add("busy"); if (q.s._dirty || q.s._new) await store.save(q.s);
    let out = null, text = "", drawn = 0;
    try {
      await X.stream("/api/sheets/" + q.id + "/ai", { mode: "tidy" }, (chunk) => {
        text += chunk;
        if (!out && text.trim().length > 2) { const s = store.create({ style: q.s.style, size: q.s.size, x: -1, y: -1, text: "", z: maxZ() + 1 }); toGL(); const v = q.b.v; out = add(s, { x: v.x, y: v.y, s: v.s, rz: 0, z: 0 }); s.text = " "; act = q; activate(out, { hold: true }); actAt = null; flow(0.5); }
        if (out) { const md = text.replace(/^```\w*\n|\n```$/g, ""); if (md !== out.s.text) { out.s.text = md; if (performance.now() - drawn > 90) { drawn = performance.now(); out.show(); out.el.classList.add("on"); out.onsize(); } } }
      });
      if (out) { out.s.text = text.trim(); store.touch(out.s); store.save(out.s); out.show(); if (act === out) { out.el.classList.add("on"); out.edit(); } out.onsize(); }
    } catch (e) { PR.toast(PR.esc(e.message)); if (out && out.empty) crumple(out); }
    finally { q.ai = false; b.classList.remove("busy"); }
  }

  /* ---------- 下面那一排 ---------- */
  function paintBar() {
    const n = store.list((s) => s.archived && !s.deleted).length, d = store.list((s) => s.deleted).length;
    bar.innerHTML = '<div class="dk-b"><button type="button" class="btn icon big" data-b="new" title="' + (PR.kbd ? PR.kbd(t("新增（⌘↩）")) : t("新增（⌘↩）")) + '">' + PR.icon("plus") + '</button><button type="button" class="btn icon thin" data-b="kinds" title="' + t("樣式") + '">' + ic("chevron") + "</button><i></i>" +
      '<button type="button" class="btn icon' + (tidy ? " lit" : "") + '" data-b="tidy" title="' + (tidy ? t("展開") : t("整理")) + '">' + ic(tidy ? "shuffle" : "wall") + '</button><button type="button" class="btn icon" data-b="box" title="' + t("封存") + '">' + ic("inbox") + (n ? "<em>" + n + "</em>" : "") + '</button><button type="button" class="btn icon" data-b="bin" title="' + t("最近刪除") + '">' + ic("trash") + (d ? "<em>" + d + "</em>" : "") + "</button><i></i>" +
      '<button type="button" class="btn icon" data-b="close" title="' + (PR.kbd ? PR.kbd(t("關閉（⌘J）")) : t("關閉（⌘J）")) + '">' + ic("x") + '</button></div><div class="dk-d" aria-hidden="true"><span data-d="bin">' + ic("trash") + t("刪除") + '</span><span data-d="plane">' + ic("send") + t("封存") + '</span><span data-d="note">' + ic("newdoc") + t("轉換為筆記") + "</span></div>";
  }
  bar.addEventListener("mousedown", (e) => e.preventDefault());
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-b]"); if (!b) return;
    const k = b.dataset.b;
    if (k === "new") fresh(); else if (k === "kinds") PR.menu(b, TEMPLATES(), { up: true }); else if (k === "close") askClose();
    else if (k === "tidy") { tidy = !tidy; PR.ls.set("foli-desk-tidy", tidy); if (!tidy) for (const q of S.values()) if (q !== act) { q.s.x = q.s.y = -1; q.s.r = 0; } paintBar(); if (!tidy) saveSpots(true); flow(0.55); }
    else if (k === "box" || k === "bin") drawer.classList.contains("open") && drawer.dataset.k === k ? closeDrawer() : openDrawer(k);
  });
  bar.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-b=new]")) { e.preventDefault(); PR.menu(e.target.closest("[data-b]"), TEMPLATES(), { up: true }); } });
  const askClose = () => { let h = null; try { h = window.parent !== window && window.parent.PR && window.parent.PR.sheets1; } catch (e) { h = null; } if (h) h.close(); else close(); };
  if (PR.sideButtons) PR.sideButtons((dir) => { if (dir < 0) askClose(); });  // 滑鼠的上一頁：收起來，不要退到底下那份文件
  let spotT = 0;
  function saveSpots(reset) { clearTimeout(spotT); spotT = setTimeout(() => { const items = [...S.values()].filter((q) => !q.s._new).map((q) => ({ id: q.id, x: q.s.x, y: q.s.y, r: q.s.r, z: q.s.z })); if (items.length) X.api("/move", { items }).catch(() => {}); }, reset ? 100 : 700); }

  /* ---------- 抽屜：收起來的、揉掉的，打字就找 ---------- */
  let dq = "";
  function openDrawer(k) {
    drawer.dataset.k = k; dq = "";
    drawer.innerHTML = '<header><div class="seg"><button type="button" data-k="box" class="' + (k === "box" ? "on" : "") + '">' + t("封存") + '</button><button type="button" data-k="bin" class="' + (k === "bin" ? "on" : "") + '">' + t("最近刪除") + '</button></div><label class="dk-q">' + ic("search") + '<input type="text" spellcheck="false" placeholder="' + t("搜尋") + '"></label><button type="button" class="btn icon" data-x>' + ic("x") + '</button></header><div class="dk-l"></div>';
    drawer.classList.add("open"); root.classList.add("drawer"); fillDrawer();
    const i = $("input", drawer); i.addEventListener("input", () => { dq = i.value.trim().toLowerCase(); fillDrawer(); }); setTimeout(() => i.focus(), 60);
  }
  function closeDrawer() { drawer.classList.remove("open"); root.classList.remove("drawer"); for (const q of S.values()) q.el.classList.remove("dim"); }
  const plain = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ x]\]\s+)?|^#+\s+|^>\s?/gim, "").replace(/\*\*|==|~~|`/g, "").trim();
  function fillDrawer() {
    const k = drawer.dataset.k, box = $(".dk-l", drawer), list = store.list((s) => (k === "bin" ? s.deleted : s.archived && !s.deleted)).filter((s) => !dq || plain(s.text).toLowerCase().includes(dq)), dark = X.dark();
    for (const q of S.values()) q.el.classList.toggle("dim", !!dq && !plain(q.s.text).toLowerCase().includes(dq));
    box.innerHTML = list.slice(0, 80).map((s) => { const L = PR.paper.look(s.style, dark), ls = plain(s.text).split("\n").filter((x) => x.trim()); return '<div class="dk-c" data-id="' + s.id + '" role="button" tabindex="0" style="' + PR.paper.vars(L) + '"><canvas></canvas><b>' + PR.esc((ls[0] || t("（空白）")).slice(0, 60)) + "</b><p>" + PR.esc(ls.slice(1, 7).join("\n").slice(0, 220)) + "</p><small>" + X.when(s) + "</small>" + (k === "bin" ? "" : '<button type="button" class="btn icon" data-del title="' + t("刪除") + '">' + ic("trash") + "</button>") + "</div>"; }).join("") || '<div class="dk-0">' + (PR.art ? PR.art(k === "bin" ? "trash" : "inbox", "sm") : "") + "<span>" + (dq ? t("沒有找到") : k === "bin" ? t("沒有刪除的記事（保留 30 天）") : t("沒有封存的記事")) + "</span></div>";
    box.querySelectorAll(".dk-c").forEach((c) => PR.paper.paint(c.firstChild, (store.all.get(c.dataset.id) || {}).style, 168, 204, dpr, dark));
  }
  drawer.addEventListener("click", (e) => {
    if (e.target.closest("[data-x]")) return closeDrawer();
    const seg = e.target.closest(".seg [data-k]"); if (seg) return openDrawer(seg.dataset.k);
    const c = e.target.closest(".dk-c"); if (!c) return;
    const s = store.all.get(c.dataset.id); if (!s) return;
    if (e.target.closest("[data-del]")) { store.patch(s, { deleted: true }); c.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.6, rotate: "24deg" }], { duration: 240 }).onfinish = () => { fillDrawer(); paintBar(); }; return; }
    const r = c.getBoundingClientRect(); c.style.visibility = "hidden";
    back(s, { x: r.left + r.width / 2, y: r.top + r.height / 2, s: r.width / 420 }); setTimeout(() => { fillDrawer(); }, 200);
  });

  /* ---------- 用手拿 ---------- */
  root.addEventListener("pointerdown", (e) => {
    if (e.button || !on || leaving) return;
    if (pop && !e.target.closest(".dk-pop, #tools")) closePop();
    const el = e.target.closest(".sh"), q = el && S.get(el.dataset.id);
    if (!q || q.busy) return;
    if (q === act && !e.target.closest(".sh-h")) return;  // 正在寫的那張：抓上面那條才是拖
    if (e.target.closest(".bk-mark.todo") && q !== act) return;
    const v = q.b.v; drag = { sh: q, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, ox: e.clientX - v.x, oy: e.clientY - v.y, on: false, r0: v.rz, vx: 0, vy: 0 };
    if (q !== act) e.preventDefault();
  });
  addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.on && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 5) { drag.on = true; const q = drag.sh; if (q !== act) q.s.z = maxZ() + 1; try { root.setPointerCapture(drag.id); } catch (err) { /* 沒有就算了 */ } root.classList.add("dragging"); fly(); }
  });
  function hold(dt) {
    const q = drag.sh, b = q.b, m = Math.min(1, dt * 14);
    drag.vx += (b.u.x - drag.vx) * m; drag.vy += (b.u.y - drag.vy) * m;
    const sp = Math.hypot(drag.vx, drag.vy);
    go(q, { x: drag.x - drag.ox, y: drag.y - drag.oy, z: 74, bend: Math.min(1.15, sp * 0.00085), ry: Math.max(-0.5, Math.min(0.5, drag.vx * 0.00024)), rx: Math.max(-0.5, Math.min(0.5, -drag.vy * 0.00024)), rz: drag.r0 * 0.5 + Math.max(-0.35, Math.min(0.35, (drag.vx * (drag.oy < 0 ? 1 : -1)) * 0.00011)) });
    if (sp > 60) { let d = Math.atan2(drag.vy, drag.vx); while (d - b.dir > PI) d -= 2 * PI; while (d - b.dir < -PI) d += 2 * PI; b.dir += (d - b.dir) * Math.min(1, dt * 7); }
    const hit = document.elementsFromPoint(drag.x, drag.y).find((x) => x.closest && x.closest("[data-d]")), k = hit ? hit.closest("[data-d]").dataset.d : "";
    if (k !== over) { over = k; bar.querySelectorAll("[data-d]").forEach((x) => x.classList.toggle("on", x.dataset.d === k)); if (k) go(q, { s: 0.26 }); else go(q, { s: q.goal.s }); }
    else if (k) go(q, { s: 0.26 });
  }
  function drop(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag, q = d.sh, k = over; drag = null; over = ""; root.classList.remove("dragging"); bar.querySelectorAll("[data-d]").forEach((x) => x.classList.remove("on"));
    if (!d.on) { if (e && e.type === "pointerup" && q !== act) activate(q); return; }
    dropped = performance.now();  // 放開之後瀏覽器還會送一個 click（落在桌面上）：那不是「點空的地方」
    if (k === "bin") return crumple(q); if (k === "plane") return plane(q); if (k === "note") return toNote(q);
    const b = q.b, x = Math.max(40, Math.min(W - 40, b.v.x + b.u.x * 0.1)), y = Math.max(40, Math.min(H - 70, b.v.y + b.u.y * 0.1));
    if (q === act) actAt = { x, y };
    else { if (tidy) { tidy = false; PR.ls.set("foli-desk-tidy", false); for (const z of S.values()) if (z.goal && z !== act) { z.s.x = z.goal.x / W; z.s.y = z.goal.y / H; z.s.r = 0; } paintBar(); } q.s.x = x / W; q.s.y = y / H; q.s.r = Math.round(Math.max(-14, Math.min(14, (b.v.rz + b.u.rz * 0.08) * 180 / PI)) * 10) / 10; }
    saveSpots(); const keepGoal = { x, y }; layout(); if (q !== act) Object.assign(q.goal, keepGoal, { rz: (q.s.r * PI) / 180 });
    for (const z of S.values()) if (z.b && !z.busy) send(z); fly();
  }
  addEventListener("pointerup", drop); addEventListener("pointercancel", drop);
  layer.addEventListener("click", (e) => {  // 沒在寫的紙上，待辦直接點
    const m = e.target.closest(".bk-mark.todo"), el = m && m.closest(".sh"), q = el && S.get(el.dataset.id); if (!q || q === act) return;
    const i = [...q.body.querySelectorAll(".bk-mark.todo")].indexOf(m); let k = -1;
    q.s.text = q.s.text.replace(/^(\s*[-*+]\s+\[)([ xX])(\]\s)/gm, (a, x, y, z) => (++k === i ? x + (y === " " ? "x" : " ") + z : a)); store.touch(q.s); q.show(); q.measure(q.minH * 1.35);
  });
  root.addEventListener("click", (e) => { if (performance.now() - dropped > 80 && (e.target === root || e.target === layer)) { closeDrawer(); if (act) rest(); } });
  root.addEventListener("dblclick", (e) => { if (e.target === root || e.target === layer) fresh({ x: e.clientX, y: e.clientY, at: { x: e.clientX, y: e.clientY } }); });
  root.addEventListener("dragover", (e) => e.preventDefault());

  /* ---------- 鍵盤 ---------- */
  addEventListener("keydown", (e) => {
    if (!on || leaving) return;
    const cmd = e.metaKey || e.ctrlKey, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      if (PR.menuOpen() || document.querySelector(".popover.open, .bk-menu.open, .bk-pop.open")) return;
      if (pop) { stop(); return closePop(); } if (drawer.classList.contains("open")) { stop(); return closeDrawer(); }
      stop(); return askClose();
    }
    if (cmd && e.key.toLowerCase() === "j") { stop(); return askClose(); }
    if (cmd && e.key === "Enter") { stop(); return void fresh(); }
    if (cmd && e.key === "Backspace" && act) { stop(); return void crumple(act); }
    if (cmd && e.key.toLowerCase() === "f") { stop(); return openDrawer("box"); }
    if (e.altKey && !cmd && (e.key === "ArrowLeft" || e.key === "ArrowRight") && S.size > 1) { stop(); const l = [...S.values()].filter((q) => !q.busy).sort((a, b) => String(a.s.created).localeCompare(String(b.s.created))), i = Math.max(0, l.indexOf(act)); return activate(l[(i + (e.key === "ArrowRight" ? 1 : l.length - 1)) % l.length]); }
    if (!act && !cmd && !e.altKey && e.key.length === 1 && e.key !== " " && !e.target.closest("input, textarea, [contenteditable=true]")) { fresh(); }  // 直接打字：新的一張，字自己會進去
  }, true);
  /* 貼上圖片、檔案：沒在寫也接得到 */
  addEventListener("paste", (e) => { if (!on || act || e.target.closest("input")) return; const q = fresh(), txt = e.clipboardData && e.clipboardData.getData("text/plain"); if (txt) { e.preventDefault(); q.ed.insert(txt); } });

  /* ---------- 別處改了 ---------- */
  store.on((ev, id) => {
    const q = id && S.get(id);
    if (ev === "sheet") {
      const s = store.all.get(id); if (!s) return;
      if (q) { if (q === act) { q.take(); return; } if (q.busy) return; if (s.archived || s.deleted) { if (on) { toGL(); q.busy = true; go(q, { a: 0, s: q.b.v.s * 0.8 }); fly(); setTimeout(() => { q.busy = false; rid(q); run(); }, 320); } else rid(q); return; } q.restyle(); q.refresh(); q.measure(q.minH * 1.35); if (on && q.b) { q.stale = true; if (mode === "dom") settle(); } }
      else if (on && !leaving && !s.archived && !s.deleted && !s._new) { const n = add(s, { x: W / 2, y: -200, s: 0.5, z: 80 }); toGL(); layout(); send(n, { push: 0.7 }); fly(); }
      if (on) paintBar();
    } else if (ev === "gone" && q && q !== act) { if (on) toGL(); rid(q); if (on) run(); }
    else if (ev === "offline") { if (!store.warned) { store.warned = true; PR.toast(t("尚未儲存，連線後自動儲存")); setTimeout(() => { store.warned = false; }, 20000); } }
  });
  new MutationObserver(() => brush()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  addEventListener("resize", PR.debounce(() => { if (!on) return; resize(); for (const q of S.values()) q.measure(q === act ? (H - 128) / fit(q) : q.minH * 1.35); layout(); for (const q of S.values()) if (q.b) { Object.assign(q.b.v, q.goal, { z: 0, bend: 0, rx: 0, ry: 0 }); Object.assign(q.b.to, q.b.v); } settle(); }, 90));
  addEventListener("blur", () => store.flush());

  /* 先準備好：資料、每張紙的元素（藏著也量得到），打開的那一刻才不用等 */
  PR.desk = { rate: 1 /* 檢查腳本放慢了看中間的樣子 */, open, close, prime, isOpen: () => on, fresh, warm: async () => { try { await store.load(); resize(); sync(); if (document.fonts) await document.fonts.ready; for (const q of S.values()) q.measure(q.minH * 1.35); } catch (e) { /* 打開時再試 */ } }, state: () => ({ on, mode, leaving, act: act && act.id, n: S.size, gl: !!G, all: [...S.values()].map((q) => ({ id: q.id, b: q.b && q.b.v, goal: q.goal })) }) };
  if (/[?&]open=1/.test(location.search)) PR.desk.warm().then(() => open({ fresh: true })); else if (window.parent !== window) { (window.requestIdleCallback || ((f) => setTimeout(f, 60)))(() => PR.desk.warm()); }
})(window.PR);
