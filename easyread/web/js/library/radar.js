/* 新論文雷達（後端 radar.py）：照訂的主題去 arXiv 找最近的論文，和讀過的比一比，像的排前面，一張一張像卡片那樣甩：
   往右收進文獻庫、往左跳過、往上稍後再看；空白鍵翻面看白話摘要；⌘Z 拿回上一張。拿起來會跟著手轉，甩出去照手的速度飛。
   PR.fling 是純函式（tests/test_radar.cjs）：放手時的位移和速度 → 往哪邊去。 */
(function (PR) {
  "use strict";
  /* dx, dy：移了多少；vx, vy：放手時每毫秒幾格 → "keep"（右）、"skip"（左）、"later"（上）、""（彈回來） */
  PR.fling = function (dx, dy, vx, vy) {
    const x = dx + vx * 170, y = dy + vy * 170;
    if (y < -170 && Math.abs(y) > Math.abs(x) * 1.1) return "later";
    if (x > 190) return "keep"; if (x < -190) return "skip";
    return "";
  };
  const L = PR.lib;
  if (!L || !L.PAGES) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let D = null, q = [], undo = [], busy = false, box = null, saying = null;
  const top = () => q[0], day = (d) => { const n = Math.round((Date.now() - new Date(d + "T00:00:00Z")) / 864e5); return n <= 1 ? t("昨天") : n < 8 ? t("{n} 天前", { n }) : d.slice(5).replace("-", "/"); };
  const hi = (text) => { let h = esc(text); for (const w of (D && D.using) || []) h = h.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>"); return h; };

  L.PAGES.radar = { title: () => t("最新論文"), render: (el) => { box = el; if (!D) load(); if (!el.querySelector(":scope > .rd")) draw(); } };  // 清單每幾秒重讀一次：已經畫好的不重畫，摘要才不會看到一半翻回去、主題打到一半不見
  let again = false;
  async function load(fresh) {
    if (busy) { again = true; return; } busy = true; if (box) box.classList.add("rd-busy");
    try { D = await PR.api("/api/radar" + (fresh ? "?fresh=1" : "")); q = D.items; undo = []; } catch (e) { PR.toast(esc(e.message)); D = D || { topics: [], using: [], suggest: [], later: [], items: [], err: e.message }; }
    busy = false; if (box) box.classList.remove("rd-busy"); if (L.view === "radar") draw();
    if (again) { again = false; load(); }  // 讀的時候又加了主題：這一次的結果是舊的，再讀一次
  }
  const face = (p) => '<div class="rc-f"><div class="rc-h"><span>' + day(p.at) + "</span>" + p.c.slice(0, 2).map((c) => "<span>" + esc(c) + "</span>").join("") + (p.note && /accept|cvpr|iccv|eccv|neurips|iclr|icml|acl|emnlp|aaai/i.test(p.note) ? "<b>" + esc(p.note.slice(0, 40)) + "</b>" : "") + "</div><h3>" + hi(p.t) + "</h3><p class=\"by\">" + esc(p.a.join(", ").replace(", …", " …")) + "</p>" + (p.like ? '<button type="button" class="rc-l" data-rl="' + p.like.id + '">' + PR.icon("backlink", "sm") + t("相關：{t}", { t: esc(p.like.t) }) + "</button>" : "") + '<div class="rc-a" lang="en">' + hi(p.abs) + '</div></div><div class="rc-b"><div class="rc-s"></div></div>';
  const card = (p, i) => '<article class="rc" data-id="' + p.id + '" style="--i:' + i + '"><div class="rc-in">' + face(p) + '</div><i class="rs keep">' + t("加入") + '</i><i class="rs skip">' + t("略過") + '</i><i class="rs later">' + t("稍後閱讀") + "</i></article>";
  function draw() {
    if (!box || L.view !== "radar") return;
    const old = box.querySelector(".rd-n input"), typed = old ? [old.value, document.activeElement === old] : ["", false];
    const chips = D ? (D.topics.length ? D.topics : D.using).map((x) => '<button type="button" class="on" data-rt="' + esc(x) + '">' + esc(x) + PR.icon("x", "sm") + "</button>").join("") + D.suggest.filter((x) => !D.using.includes(x)).slice(0, 5).map((x) => '<button type="button" data-rt="' + esc(x) + '">' + PR.icon("plus", "sm") + esc(x) + "</button>").join("") : "";
    box.innerHTML = '<div class="rd"><div class="rd-t">' + chips + '<label class="rd-n">' + PR.icon("search", "sm") + '<input placeholder="' + t("新增主題") + '" maxlength="60"></label><span class="grow"></span><button type="button" data-ra="idea" title="' + t("研究想法比對") + '">' + PR.icon("idea", "sm") + '</button><button type="button" data-ra="fresh" title="' + t("重新整理") + '">' + PR.icon("redo") + '</button></div><div class="rd-m"><div class="rd-d">' + (q.length ? q.slice(0, 4).map(card).reverse().join("") : D && !busy ? '<div class="rd-e">' + (PR.art ? PR.art("search") : "") + "<p>" + (D.using.length ? t("沒有新的論文") : t("新增主題以取得最新論文")) + "</p></div>" : '<i class="orb busy"></i>') + '</div><div class="rd-c">' + [["skip", "x", t("略過（←）")], ["later", "clock", t("稍後閱讀（↑）")], ["flip", "langs", t("中文摘要（空白鍵）")], ["keep", "plus", t("加入文獻庫（→）")]].map(([k, i, l]) => '<button type="button" class="k-' + k + '" data-ra="' + k + '" title="' + l + '"' + (q.length ? "" : " disabled") + ">" + PR.icon(i) + "</button>").join("") + '<span class="rd-l">' + (q.length ? t("剩餘 {n} 篇", { n: q.length }) : "") + "</span></div></div>" +
      (D && D.later.length ? '<section class="rd-w"><h4>' + t("稍後閱讀") + "</h4>" + D.later.slice(0, 30).map((p) => '<div class="rw" data-rw="' + p.id + '"><div><b>' + esc(p.t) + "</b><small>" + esc((p.a || []).slice(0, 2).join(", ")) + "　" + esc(p.at || "") + '</small></div><button type="button" data-rk="web" title="' + t("在瀏覽器開啟") + '">' + PR.icon("browser", "sm") + '</button><button type="button" data-rk="keep" title="' + t("加入文獻庫（→）") + '">' + PR.icon("plus", "sm") + '</button><button type="button" data-rk="skip" title="' + t("略過（←）") + '">' + PR.icon("x", "sm") + "</button></div>").join("") + "</section>" : "") + "</div>";
    if (typed[0]) { const i = box.querySelector(".rd-n input"); i.value = typed[0]; if (typed[1]) i.focus(); }
  }
  const el = () => box && box.querySelector('.rc[data-id="' + (top() || {}).id + '"]');
  /* 甩出去：照放手的速度往那邊飛，下面那張跟著升上來 */
  function send(way, v) {
    const p = top(), c = el(); if (!p || !c) return;
    const now = c._x ? c.style.transform : "none", dir = way === "later" ? [(v && v[0] * 300) || 0, -innerHeight] : [(way === "keep" ? 1 : -1) * innerWidth * 0.8, (v && v[1] * 420) || -40];
    c.querySelector(".rs." + way).style.opacity = 1; c.classList.add("gone");
    const a = c.animate([{ transform: now }, { transform: "translate(" + dir[0] + "px," + dir[1] + "px) rotate(" + (way === "later" ? 0 : (way === "keep" ? 26 : -26)) + "deg)" }], { duration: still() ? 0 : 400, easing: "cubic-bezier(.3,.3,.7,1)", fill: "forwards" });
    q.shift(); undo.push([way, p]); undo = undo.slice(-20);
    box.querySelectorAll(".rc:not(.gone)").forEach((x) => x.style.setProperty("--i", q.findIndex((y) => y.id === x.dataset.id)));
    if (q[3]) { const h = document.createElement("div"); h.innerHTML = card(q[3], 3); box.querySelector(".rd-d").prepend(h.firstChild); }
    const l = box.querySelector(".rd-l"); if (l) l.textContent = q.length ? t("剩餘 {n} 篇", { n: q.length }) : "";
    a.finished.catch(() => {}).then(() => { c.remove(); if (!q.length || way === "later") draw(); });
    act(way, p);
  }
  async function act(way, p) {
    const was = D.later.slice();
    try {
      if (way === "later") { D.later = [p].concat(D.later.filter((x) => x.id !== p.id)); await PR.api("/api/radar", { method: "POST", body: { op: "later", item: p } }); return; }
      D.later = D.later.filter((x) => x.id !== p.id);
      if (way !== "keep") await PR.api("/api/radar", { method: "POST", body: { op: "skip", id: p.id } });
      else { PR.toast(t("下載中：{t}", { t: esc(p.t.slice(0, 40)) })); const r = await PR.api("/api/import-url", { method: "POST", body: { ref: p.id, translate: false } }); await PR.api("/api/radar", { method: "POST", body: { op: "skip", id: p.id } }).catch(() => {}); await L.load(); PR.toast(t("已加入文獻庫"), { label: t("打開"), fn: () => L.openReader(r.id) }, 5200); }
    } catch (e) {
      if (way !== "keep") { D.later = was; return PR.toast(esc(e.message)); }
      D.later = [p].concat(was.filter((x) => x.id !== p.id)); draw();  // 下載不了：留在稍後閱讀，不會不見
      PR.api("/api/radar", { method: "POST", body: { op: "later", item: p } }).catch(() => {});
      PR.toast(t("無法加入，已移至稍後閱讀：{msg}", { msg: esc(e.message) }), null, 6000);
    }
  }
  async function back() { const u = undo.pop(); if (!u) return; q.unshift(u[1]); D.later = D.later.filter((x) => x.id !== u[1].id); draw(); const c = el(); if (c && !still()) c.animate([{ transform: "translate(" + (u[0] === "keep" ? 600 : u[0] === "skip" ? -600 : 0) + "px," + (u[0] === "later" ? -600 : 0) + "px) rotate(12deg)" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.9,.3,1.1)" }); PR.api("/api/radar", { method: "POST", body: { op: "undo", id: u[1].id } }).catch(() => {}); }
  async function flip() {
    const p = top(), c = el(); if (!p || !c) return;
    if (!c.classList.toggle("flip") || p.say) { if (p.say) c.querySelector(".rc-s").innerHTML = p.say; return; }
    const s = c.querySelector(".rc-s"); s.innerHTML = '<i class="orb busy"></i>'; if (saying) saying.abort(); saying = new AbortController();
    try { const [d] = await Promise.all([PR.aiJob("/api/radar/say", { t: p.t, abs: p.abs }, { signal: saying.signal }), PR.mathReady ? PR.mathReady() : 0]); p.say = "<h4>" + esc(p.t) + "</h4>" + PR.mdBlocks(d.md); s.innerHTML = p.say; } catch (e) { if (e.name !== "AbortError") { c.classList.remove("flip"); PR.toast(esc(e.message)); } }
  }
  document.addEventListener("pointerdown", (e) => {
    const c = box && e.button === 0 && e.target.closest && e.target.closest(".rc"); if (!c || !box.contains(c) || c !== el() || e.target.closest("button, .rc-b, a")) return;
    const sx = e.clientX, sy = e.clientY, r = c.getBoundingClientRect(), grip = (sy - r.top) / r.height < 0.5 ? 1 : -1; let dx = 0, dy = 0, on = false, tr = [[0, 0, performance.now()]];
    const mv = (ev) => { dx = ev.clientX - sx; dy = ev.clientY - sy; if (!on) { if (Math.hypot(dx, dy) < 7) return; if (Math.abs(dy) > Math.abs(dx) * 1.4 && dy > 0) { up(ev, true); return; } on = true; c.setPointerCapture(ev.pointerId); c.classList.add("held"); getSelection().removeAllRanges(); }
      tr.push([dx, dy, performance.now()]); tr = tr.slice(-6); c._x = 1; c.style.transform = "translate(" + dx + "px," + dy + "px) rotate(" + (dx * 0.045 * grip).toFixed(2) + "deg)";
      const w = PR.fling(dx * 1.5, dy * 1.5, 0, 0); c.querySelectorAll(".rs").forEach((s) => (s.style.opacity = s.classList.contains(w) ? 1 : 0)); };
    const up = (ev, off) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); if (!on || off) return; c.classList.remove("held"); const a = tr[0], b = tr[tr.length - 1], dt = Math.max(16, b[2] - a[2]), v = [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt], way = PR.fling(dx, dy, v[0], v[1]); if (way) return send(way, v); c.querySelectorAll(".rs").forEach((s) => (s.style.opacity = 0)); c.animate([{ transform: c.style.transform }, { transform: "none" }], { duration: 440, easing: "cubic-bezier(.25,1.5,.45,1)" }); c.style.transform = ""; c._x = 0; };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  });
  document.addEventListener("click", async (e) => {
    if (!box || L.view !== "radar" || !e.target.closest || !box.contains(e.target)) return;
    const a = e.target.closest("[data-ra]"), tp = e.target.closest("[data-rt]"), l = e.target.closest("[data-rl]"), k = e.target.closest("[data-rk]");
    if (a) { const w = a.dataset.ra; if (w === "fresh") load(true); else if (w === "idea") PR.openIdea(); else if (w === "flip") flip(); else send(w); }
    else if (l) L.openReader(l.dataset.rl);
    else if (k) { const id = k.closest("[data-rw]").dataset.rw, p = D.later.find((x) => x.id === id); if (k.dataset.rk === "web") return window.open("https://arxiv.org/pdf/" + id, "_blank", "noopener"); k.closest("[data-rw]").remove(); act(k.dataset.rk, p); }
    else if (tp) topic(tp.dataset.rt);
  });
  async function topic(x) { const cur = D.topics.length ? D.topics : D.using, off = cur.includes(x); try { const r = await PR.api("/api/radar", { method: "POST", body: { op: "topic", topic: x, off, using: D.err ? [] : D.using } }); D.topics = r.topics; D.using = r.topics; draw(); await load(); }  // 只說加哪一個、拿掉哪一個：讀取失敗、或讀到一半時手上的清單不完整，整份送會蓋掉存好的
    catch (e) { PR.toast(esc(e.message)); } }
  document.addEventListener("keydown", (e) => {
    if (!box || L.view !== "radar" || document.querySelector(".dialog-backdrop.open, #exam, #stars, .confirm")) return;
    if (e.target.closest && e.target.closest(".rd-n input")) { if (e.key === "Enter" && !e.isComposing) { const v = e.target.value.trim(); if (v) topic(v); } return; }
    if (e.target.closest && e.target.closest("input, textarea, [contenteditable]")) return;
    const m = e.metaKey || e.ctrlKey; if (m && e.key.toLowerCase() === "z") { e.preventDefault(); return back(); } if (m || e.altKey) return;
    const w = { ArrowRight: "keep", ArrowLeft: "skip", ArrowUp: "later" }[e.key]; if (w && q.length) { e.preventDefault(); e.stopImmediatePropagation(); send(w); } else if (e.key === " " && q.length) { e.preventDefault(); e.stopImmediatePropagation(); flip(); }
  }, true);
})(window.PR);
