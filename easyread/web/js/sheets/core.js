/* 快速記事的核心：資料（讀、存、和別的視窗對齊）、一張紙的元素、把一張紙畫成貼圖。桌面（desk.js）和浮在最上面的小視窗（float.js）都用它。
   - 內容用筆記同一個編輯器（common/blocks.js）：沒在寫的紙是「只給看」的那一種，寫的那一張才掛上完整的，兩種排出來一樣，換的時候不會跳。
   - 開會模式（clock）：每一塊第一次有字的時候記下幾點幾分，寫在左邊的邊欄；存成 times，一塊對一個。
   - 存檔：停筆三分之一秒就存；關掉、切走也先存。送出去的時候帶著手上那一版的時間（base），別台先改過就變成兩張（sheets.py）。 */
(function (PR) {
  "use strict";
  const t = PR.t, P = PR.paper, api = (u, b) => PR.api("/api/sheets" + u, b === undefined ? undefined : { method: "POST", body: b });
  const SIZE = { "": [420, 540], s: [272, 272], l: [580, 700] };
  const dark = () => document.documentElement.dataset.theme === "dark";
  const uid = () => { const a = crypto.getRandomValues(new Uint8Array(6)); return Array.from(a, (x) => x.toString(16).padStart(2, "0")).join(""); };
  const pad = (n) => String(n).padStart(2, "0"), hm = (d) => pad(d.getHours()) + ":" + pad(d.getMinutes());
  const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 1e9; };  // 小於 2^30：後面用 >> 切成幾段才不會變成負的

  /* ---------- 資料 ---------- */
  const store = { all: new Map(), version: "", ready: false, subs: new Set() };
  const chan = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("foli-sheets") : null;
  const me = uid();
  const tell = (m) => { if (chan) chan.postMessage(Object.assign({ from: me }, m)); if (window.parent !== window) window.parent.postMessage({ easyread: true, type: "sheets-changed" }, location.origin); };
  const emit = (ev, d) => store.subs.forEach((f) => f(ev, d));
  /* 這裡還有沒存的字、或正在選字（注音還沒選好）：別處送來的先不收，連「改到哪一版」也不收。
     收了的話，存的時候會以為自己看過那一版，直接把別人剛寫的蓋掉；不收，伺服器看得出兩邊都改過，會留兩份 */
  const mine = (s) => !!(s._dirty || s._saving || s._ime);
  if (chan) chan.addEventListener("message", (e) => {
    const m = e.data || {};
    if (m.from === me) return;
    if (m.kind === "sheet" && m.sheet) { const old = store.all.get(m.sheet.id); if (old && mine(old)) return; store.all.set(m.sheet.id, Object.assign(old || {}, m.sheet)); emit("sheet", m.sheet.id); }
    if (m.kind === "gone") { store.all.delete(m.id); emit("gone", m.id); }
  });
  store.on = (f) => { store.subs.add(f); return () => store.subs.delete(f); };
  store.load = async function () {
    const d = await PR.api("/api/sheets" + (store.version ? "?v=" + encodeURIComponent(store.version) : ""));
    if (d.token) PR.token = d.token;
    if (d.same) return false;
    store.version = d.version;
    const seen = new Set();
    for (const s of d.items || []) {
      seen.add(s.id);
      const old = store.all.get(s.id);
      if (old && mine(old)) { if (old._ime) store.version = ""; continue; }  // 正在寫的：等它存完（選字中的下次整份再對一次）
      if (old) { const ch = old.text !== s.text || old.style !== s.style || old.size !== s.size || old.clock !== s.clock || !old.archived !== !s.archived || !old.deleted !== !s.deleted; for (const k of ["archived", "deleted"]) if (!s[k]) delete old[k]; Object.assign(old, s); if (ch) emit("sheet", s.id); }
      else { store.all.set(s.id, s); emit("sheet", s.id); }
    }
    for (const [id, s] of store.all) if (!seen.has(id) && !s._new && !s._dirty) { store.all.delete(id); emit("gone", id); }
    store.ready = true;
    emit("list");
    return true;
  };
  const clean = (s) => { const o = {}; for (const k in s) if (k[0] !== "_") o[k] = s[k]; return o; };
  const timers = new Map();
  /* 還沒存好的先記在本機，一張一筆（以前只有一個位子：連著改兩張、第一張還沒送出去就斷線，第一張的就沒了） */
  const DR = "foli-sheet-drafts", drafts = () => PR.ls.get(DR, null) || {}, drop1 = (id) => { const d = drafts(); if (d[id]) { delete d[id]; PR.ls.set(DR, d); } };
  /* 內容改了：先記在本機（當掉也在），停一下就送 */
  store.touch = function (s) {
    s._dirty = true;
    PR.ls.set(DR, Object.assign(drafts(), { [s.id]: { id: s.id, text: s.text, times: s.times, at: Date.now(), s: clean(s) } }));
    clearTimeout(timers.get(s.id));
    timers.set(s.id, setTimeout(() => store.save(s), 340));
  };
  store.save = async function (s) {
    clearTimeout(timers.get(s.id));
    if (!s._dirty) return;
    if (s._saving) { s._again = true; return s._saving; }
    if (s._new && !s.text.trim()) { s._dirty = false; return; }  // 新的一張還沒寫字：不存
    const body = clean(s), text = s.text;
    s._dirty = false;
    s._saving = (async () => {
      try {
        const r = await api("", { sheet: body, base: s._new ? undefined : s.updated || "" });
        s.updated = r.sheet.updated; s.created = r.sheet.created; delete s._new;
        if (s.text === text) drop1(s.id);
        tell({ kind: "sheet", sheet: clean(s) });
        if (r.other) { store.all.set(r.other.id, r.other); emit("sheet", r.other.id); PR.toast(t("另一台裝置也有變更，已保留兩份")); }
      } catch (e) { s._dirty = true; setTimeout(() => store.save(s), 3000); emit("offline", s.id); }
      finally { s._saving = null; if (s._again) { s._again = false; if (s._dirty) store.save(s); } }
    })();
    return s._saving;
  };
  store.flush = () => Promise.all([...store.all.values()].filter((s) => s._dirty).map((s) => store.save(s)));
  /* 位置、紙的樣子、收起來、丟掉：不算改內容 */
  store.patch = async function (s, f) {
    Object.assign(s, f);
    for (const k of ["archived", "deleted"]) if (k in f) { if (f[k]) s[k] = new Date().toISOString(); else delete s[k]; }
    if (s._new) return;
    tell({ kind: "sheet", sheet: clean(s) });
    try { await api("/" + s.id, f); } catch (e) { /* 下次存內容時會一起帶上去 */ }
  };
  store.create = function (o) { const s = Object.assign({ id: uid(), text: "", times: [], clock: false, style: "", size: "", x: -1, y: -1, r: 0, z: Date.now() % 1e9, created: new Date().toISOString(), updated: "", _new: true }, o || {}); store.all.set(s.id, s); return s; };
  store.drop = function (s) { store.all.delete(s.id); emit("gone", s.id); };
  store.toNote = (s) => store.save(s).then(() => api("/" + s.id + "/note", {})).then((n) => { s.archived = new Date().toISOString(); tell({ kind: "sheet", sheet: clean(s) }); return n; });
  store.list = (f) => [...store.all.values()].filter(f || ((s) => !s.archived && !s.deleted)).sort((a, b) => String(b.updated || b.created).localeCompare(String(a.updated || a.created)));
  /* 上次寫到一半就當掉、斷電：草稿比存好的新就放回去 */
  store.rescue = function () {
    let last = null;
    for (const d of Object.values(drafts()).sort((a, b) => a.at - b.at)) {
      drop1(d.id);
      if (!d.id || !String(d.text || "").trim()) continue;
      const s = store.all.get(d.id);
      if (s && (s.text === d.text || Date.parse(s.updated || 0) > d.at)) continue;
      const x = s || store.create(Object.assign({}, d.s, { id: d.id }));
      x.text = d.text; x.times = d.times || []; store.touch(x); last = x;
    }
    return last;
  };
  window.addEventListener("pagehide", () => { for (const s of store.all.values()) if (s._dirty && s.text.trim()) { try { fetch("/api/sheets", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" }, body: JSON.stringify({ sheet: clean(s), base: s._new ? undefined : s.updated || "" }) }); } catch (e) { /* 草稿還在本機 */ } } });

  /* ---------- 一張紙的元素 ---------- */
  function when(s) {
    const d = new Date(s.created || Date.now()), now = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(now) - day(d)) / 864e5);
    return (k === 0 ? t("今天") : k === 1 ? t("昨天") : (d.getMonth() + 1) + "/" + d.getDate() + (d.getFullYear() !== now.getFullYear() ? "/" + d.getFullYear() : "")) + " " + hm(d);
  }
  const srcOf = (src) => (/^clips\//.test(src) ? "/sheets/" + src : src);
  /* 圖的網址：存的是 clips/…（和筆記一樣），畫面上要換成抓得到的 */
  const fixImgs = (el) => el.querySelectorAll('img[src^="clips/"]').forEach((i) => { i.src = srcOf(i.getAttribute("src")); });
  class Sheet {
    constructor(s) {
      this.s = s; this.id = s.id; this.ed = null; this.live = false; this.at = new Map(); this.tex = null; this.stale = true;
      this.el = PR.el("article", { class: "sh", "data-id": s.id, tabindex: "-1" }, '<canvas class="sh-bg" aria-hidden="true"></canvas><header class="sh-h"><time></time></header><div class="sh-t"></div>');
      this.bg = this.el.firstChild; this.body = this.el.querySelector(".sh-t"); this.margin = PR.el("div", { class: "sh-m", "aria-hidden": "true" });
      this.restyle(); this.show();
      new MutationObserver(() => fixImgs(this.body)).observe(this.body, { childList: true, subtree: true });
      this.body.addEventListener("load", () => { this.stale = true; if (this.onsize) this.onsize(); }, true);
      this.body.addEventListener("compositionstart", () => { this.s._ime = true; }); this.body.addEventListener("compositionend", () => { setTimeout(() => { this.s._ime = false; }, 60); });
    }
    get look() { return P.look(this.s.style, dark()); }
    get base() { return this.s.style === "receipt" ? [300, 440] : SIZE[this.s.size] || SIZE[""]; }
    restyle() {
      const k = this.look, [w, h] = this.base;
      this.w = w; this.minH = h;
      this.el.style.cssText = P.vars(k) + ";width:" + w + "px;" + (this.pos || "");
      this.el.dataset.s = this.s.style || (dark() ? "night" : "plain");
      this.el.classList.toggle("dk", !!k.dark); this.el.classList.toggle("mono", !!k.mono); this.el.classList.toggle("clear", !!k.clear); this.el.classList.toggle("lined", !!k.margin);
      this.bgKey = ""; this.stale = true; this.h = 0;  // 高度寫在 style 裡，剛才一起清掉了：下一次 measure 會再放上去
    }
    /* 底：大小、倍率變了才重畫 */
    paper(scale) { const key = [this.s.style, dark(), this.w, this.h, scale].join(); if (this.bgKey === key) return; this.bgKey = key; P.paint(this.bg, this.s.style, this.w, this.h, scale, dark()); }
    show() {  // 只給看的那一種
      if (this.ed) { this.ed.destroy && this.ed.destroy(); }
      this.live = false; this.el.classList.remove("live");
      const box = PR.el("div"); this.body.replaceChildren(this.margin, box);
      this.ed = PR.blockEditor(box, { value: this.s.text, readonly: true, compact: true, strip: false });
      this.shown = this.s.text;
      fixImgs(this.body); this.head(); this.times(); this.stale = true;
    }
    /* 別處改了這一張，而這裡正開著編輯、沒有還沒存的字：換上新的。編輯器重開一次——游標在裡面時它的 setValue 會先等著，
       等到的是人又打了字，那時就變成拿舊的內容加上新打的字去蓋掉別人的 */
    take() {
      if (!this.live || !this.ed || mine(this.s) || this.shown === this.s.text) return false;
      const on = this.el.contains(document.activeElement);
      this.hold = true;  // 收掉舊的編輯器時它會把手上的字交出來：那是舊的，不要
      try { this.live = false; this.edit({ quiet: true }); } finally { this.hold = false; }
      if (on) this.ed.focus("end");
      this.stale = true; if (this.onsize) this.onsize();
      return true;
    }
    refresh() { if (!this.live && this.shown !== this.s.text) this.show(); else { this.head(); this.times(); } }
    head() { this.el.querySelector("time").textContent = when(this.s); this.el.classList.toggle("clock", !!this.s.clock || (this.s.times || []).some(Boolean)); }
    rows() { return Array.from(this.body.querySelectorAll(":scope > .bk > .bk-list > .bk-b")); }
    full() { return this.rows().filter((r) => r.textContent.replace(/[\s\u200b]/g, "") && !r.querySelector(".bk-ph:only-child") || r.querySelector("img, svg.fl, table, hr, .katex")); }
    /* 開始寫：換成完整的編輯器，游標放最後 */
    edit(opts) {
      if (this.live) return this.ed;
      const s = this.s;
      if (this.ed && this.ed.destroy) this.ed.destroy();
      const box = PR.el("div"); this.body.replaceChildren(this.margin, box);
      this.live = true; this.el.classList.add("live");
      this.ed = PR.blockEditor(box, {
        value: s.text, compact: true, strip: false, immediate: true, noAi: true, placeholder: t("輸入內容…"),
        upload: async (file) => { const r = await fetch("/api/sheets/clip", { method: "POST", headers: { "Content-Type": file.type || "image/png", "X-Token": PR.token || "" }, body: file }), d = await r.json(); if (!r.ok) throw new Error(d.error || r.status); return d.src; },
        onChange: (md) => { if (this.hold || md === s.text) return; s.text = md; this.shown = md; this.stamp(); store.touch(s); this.stale = true; if (this.onsize) this.onsize(); },
      });
      this.shown = s.text;
      this.at = new Map(); this.full().forEach((r, i) => { if ((s.times || [])[i]) this.at.set(r.dataset.id, s.times[i]); else this.at.set(r.dataset.id, ""); });
      this.times();
      if (!(opts && opts.quiet)) this.ed.focus(opts && opts.start ? "start" : "end");
      return this.ed;
    }
    /* 開會模式：這一塊第一次有字 → 記現在的時間 */
    stamp() {
      const s = this.s, now = hm(new Date()), rows = this.full();
      for (const r of rows) if (!this.at.has(r.dataset.id)) this.at.set(r.dataset.id, s.clock ? now : "");
      const list = rows.map((r) => this.at.get(r.dataset.id) || "");
      while (list.length && !list[list.length - 1]) list.pop();
      s.times = list; this.times();
    }
    times() {
      const list = this.s.times || [];
      if (!list.length && !this.margin.firstChild) return;
      let last = "";
      const rows = this.full();
      this.margin.innerHTML = rows.map((r, i) => { const v = this.live ? this.at.get(r.dataset.id) : list[i]; if (!v || v === last) return ""; last = v; return '<i style="top:' + r.offsetTop + 'px">' + v + "</i>"; }).join("");
      this.el.classList.toggle("clock", !!this.s.clock || list.some(Boolean));
    }
    /* 內容要多高；cap 是最多多高（更長的在紙裡捲） */
    measure(cap) {
      const need = (this.body.lastElementChild ? this.body.lastElementChild.offsetHeight : 0) + P.TOP + 26, h = Math.max(this.minH, Math.min(cap || this.minH * 1.35, Math.ceil(need)));
      this.over = need > h + 2;
      if (this.h !== h) { this.h = h; this.el.style.height = h + "px"; this.stale = true; }
      this.el.classList.toggle("over", this.over);
      return h;
    }
    get empty() { return !this.s.text.trim(); }
    destroy() { if (this.ed && this.ed.destroy) this.ed.destroy(); this.el.remove(); }
  }

  /* ---------- 一張紙 → 一張圖（飛的時候貼在 3D 的紙上） ----------
     照 DOM 量到的位置一行一行畫，字型一樣、位置一樣，所以落地換回 DOM 看不出來。
     量的時候紙不能是斜的：呼叫的人（desk.js）先把 transform 拿掉，全部量完再放回去。 */
  const metrics = new Map();
  function ascent(x, font) { let a = metrics.get(font); if (a == null) { x.font = font; const m = x.measureText("\u6c38x"); a = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent]; metrics.set(font, a); } return a; }
  function snapshot(sh, cv, scale) {
    const el = sh.el, w = sh.w, h = sh.h, o = el.getBoundingClientRect(), k = P.paint(cv, sh.s.style, w, h, scale, dark()), x = cv.getContext("2d");
    x.save(); x.beginPath(); x.rect(0, 0, w, h - 8); x.clip(); x.textBaseline = "alphabetic";
    const rg = document.createRange(), box = (e, fill, r) => { for (const q of e.getClientRects()) { x.fillStyle = fill; x.beginPath(); x.roundRect(q.left - o.left, q.top - o.top, q.width, q.height, r || 3); x.fill(); } };
    // 底色、方框、點
    for (const e of el.querySelectorAll(".sh-t mark, .sh-t code, .sh-t [class*='bg-'], .bk-callout, .bk-code pre")) { const c = getComputedStyle(e).backgroundColor; if (c && !/, 0\)$|transparent/.test(c)) box(e, c, e.matches(".bk-callout, pre") ? 10 : 4); }
    for (const e of el.querySelectorAll(".bk-mark")) {
      const q = e.getBoundingClientRect(), qx = q.left - o.left, qy = q.top - o.top;
      if (qy > h) break;
      if (e.classList.contains("todo")) {
        const on = e.classList.contains("on"), r = q.width / 2, cx = qx + r, cy = qy + q.height / 2;
        x.beginPath(); x.roundRect(cx - r, cy - r, r * 2, r * 2, 6);
        if (on) { x.fillStyle = k.acc; x.fill(); x.strokeStyle = k.dark ? "#17181d" : "#fff"; x.lineWidth = 2; x.lineCap = x.lineJoin = "round"; x.beginPath(); x.moveTo(cx - 3.6, cy + 0.4); x.lineTo(cx - 1, cy + 3); x.lineTo(cx + 4, cy - 3.2); x.stroke(); }
        else { x.beginPath(); x.roundRect(cx - r + 0.8, cy - r + 0.8, r * 2 - 1.6, r * 2 - 1.6, 5.4); x.strokeStyle = k.soft; x.globalAlpha = 0.75; x.lineWidth = 1.6; x.stroke(); x.globalAlpha = 1; }
      } else if (e.classList.contains("b")) { x.fillStyle = k.soft; x.beginPath(); x.arc(qx + q.width / 2, qy + q.height / 2, 3, 0, 7); x.fill(); }
    }
    for (const e of el.querySelectorAll(".bk-hr")) { const q = e.getBoundingClientRect(); x.fillStyle = k.rule; x.fillRect(q.left - o.left, q.top - o.top, q.width, 1); }
    for (const e of el.querySelectorAll(".bk-quote")) { const q = e.getBoundingClientRect(); x.fillStyle = k.rule; x.fillRect(q.left - o.left, q.top - o.top, 3, q.height); }
    for (const e of el.querySelectorAll(".sh-t img")) if (e.complete && e.naturalWidth) { const q = e.getBoundingClientRect(); try { x.save(); x.beginPath(); x.roundRect(q.left - o.left, q.top - o.top, q.width, q.height, 8); x.clip(); x.drawImage(e, q.left - o.left, q.top - o.top, q.width, q.height); x.restore(); } catch (err) { x.restore(); } }
    // 字
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), looks = new Map();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.data, p = n.parentElement;
      if (!s.trim() || !p || p.closest(".bk-tools, .bk-gut, .bk-menu, .katex-mathml, .bk-strip, svg")) continue;
      let c = looks.get(p);
      if (!c) { const q = getComputedStyle(p); c = { font: [q.fontStyle, q.fontWeight, q.fontSize, q.fontFamily].join(" "), color: q.color, sp: q.letterSpacing === "normal" ? "0px" : q.letterSpacing, hide: q.visibility === "hidden" || q.display === "none" || +q.opacity === 0, op: +q.opacity, strike: !!p.closest(".done, del, s"), under: !!p.closest("u, a") }; looks.set(p, c); }
      if (c.hide) continue;
      rg.selectNodeContents(n);
      const rects = rg.getClientRects();
      if (!rects.length || rects[0].top - o.top > h) continue;
      const asc = ascent(x, c.font); x.font = c.font; x.letterSpacing = c.sp; x.fillStyle = c.color; x.globalAlpha = c.op;
      let i = 0, guard = 0;
      while (i < s.length && guard++ < 400) {  // 一行一行切：二分找這一行到哪個字
        while (i < s.length && /\s/.test(s[i]) && s[i] !== "\u00a0") i++;
        if (i >= s.length) break;
        rg.setStart(n, i); rg.setEnd(n, i + 1);
        const a = rg.getClientRects()[0]; if (!a) { i++; continue; }
        let lo = i + 1, hi = s.length;
        while (lo < hi) { const m = (lo + hi + 1) >> 1; rg.setStart(n, m - 1); rg.setEnd(n, m); const b = rg.getClientRects()[0]; if (b && Math.abs(b.top - a.top) < a.height * 0.5) lo = m; else hi = m - 1; }
        const y = a.top - o.top;
        if (y > h) break;
        const base = y + (a.height - asc[0] - asc[1]) / 2 + asc[0], str = s.slice(i, lo).replace(/\s+$/, "");
        x.fillText(str, a.left - o.left, base);
        if (c.strike || c.under) { const len = x.measureText(str).width; x.fillRect(a.left - o.left, c.strike ? base - asc[0] * 0.32 : base + 2.5, len, 1.1); }
        i = lo;
      }
    }
    x.restore();
    return k;
  }
  /* 一行一個 JSON 的串流（伺服器的 notehelp._stream）：每來一段字叫一次 on */
  async function stream(url, body, on) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Token": PR.token || "" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
    const rd = r.body.getReader(), dec = new TextDecoder();
    for (let buf = ""; ;) {
      const { value, done } = await rd.read(); if (done) return;
      buf += dec.decode(value, { stream: true });
      for (let i; (i = buf.indexOf("\n")) >= 0;) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; const ev = JSON.parse(line); if (ev.error) throw new Error(ev.error); if (ev.t) on(ev.t); }
    }
  }
  const rgb = (c) => { const m = /^#(..)(..)(..)/.exec(c); return m ? [1, 2, 3].map((i) => parseInt(m[i], 16) / 255) : [0.93, 0.92, 0.88]; };
  PR.sheets = { store, Sheet, snapshot, stream, api, hash, hm, dark, rgb, when, uid, SIZE };
})(window.PR);
