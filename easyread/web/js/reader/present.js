/* 放映：一頁一頁全螢幕看（投影片、論文都行），像簡報軟體那樣上台用、自己複習用。V 開始。
   - 翻頁：→ 空白鍵 PageDown 點一下；← PageUp；數字＋Enter 跳到那一頁；Home／End。
   - 雷射筆（L）：游標變成會拖尾巴的光點；聚光燈（S）：只亮游標附近，滾輪調大小；放大（點兩下或 Z）：看細節，移動滑鼠就跟著看。
   - 畫筆（D）：和閱讀時同一套（ink.js），畫在上面的會存回那一頁。
   - 筆記（N）：旁邊叫出這一頁的筆記當講稿；計時（T）；黑幕（B）：大家先看你；頁面牆（G）：挑一頁跳過去。
   - 底下的工具列平常藏著，滑鼠一動才出現。Esc 離開，閱讀頁停在剛剛放到的那一頁。
   全螢幕用的是這一格（外殼裡的 iframe）自己；全螢幕被擋下來就在視窗裡放。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, KEY = "easyread-present";
  const pages = () => ((S.paper || {}).meta || {}).pages || [];
  let box = null, stage = null, n = 1, tool = "laser", timer = null, t0 = 0, held = 0, idleT = 0, typed = "", typedT = 0, zoom = 1, spotR = 170, notesOn = false, black = false, full = false;
  const mouse = { x: 0, y: 0 };

  /* ---------- 雷射筆：畫一條會淡掉的尾巴，沒有尾巴就停 ---------- */
  let laser = null, trail = [], raf = 0;
  function laserFrame() {
    raf = 0;
    if (!laser) return;
    const c = laser.getContext("2d"), k = Math.min(2, devicePixelRatio || 1), now = performance.now(), w = innerWidth, h = innerHeight;
    if (laser.width !== Math.round(w * k)) { laser.width = Math.round(w * k); laser.height = Math.round(h * k); }
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    if (tool !== "laser" || (PR.inkMode && PR.inkMode())) { trail = []; return; }
    trail = trail.filter((p) => now - p.t < 420);
    c.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], life = 1 - (now - b.t) / 420;
      c.strokeStyle = "rgba(255,52,64," + (0.75 * life * life).toFixed(3) + ")";
      c.lineWidth = 2 + 9 * life;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    const g = c.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 22);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.17, "rgba(255,120,120,1)"); g.addColorStop(0.32, "rgba(255,40,56,.62)"); g.addColorStop(1, "rgba(255,40,56,0)");
    c.fillStyle = g;
    c.beginPath(); c.arc(mouse.x, mouse.y, 22, 0, 7); c.fill();
    if (trail.length > 1) raf = requestAnimationFrame(laserFrame);
  }
  const lase = () => { if (!raf) raf = requestAnimationFrame(laserFrame); };

  /* ---------- 翻頁的紙 ----------
     這一頁從右下角捲起來、捲到左邊外面（往回翻就攤回來），和快速記事同一套（common/paper3d.js），畫在放映自己的畫面裡：全螢幕看不到外殼那一份。
     這一頁和上一頁的圖先在別的執行緒解好放著（往後翻抽走的是這一頁、往回翻蓋回來的是上一頁）；還沒好、畫了東西、翻得很快，就用簡單的滑動 */
  let fx = null, turning = null, turnAt = 0;
  const sheets = new Map();
  async function prep(p) {
    if (!fx || sheets.has(p) || !pages()[p - 1]) return;
    sheets.set(p, null);
    try {
      let bm = await createImageBitmap(await (await fetch(src(p))).blob(), { resizeWidth: Math.round(Math.min(1700, innerWidth * 1.25)), resizeQuality: "medium" });
      const im = stage && stage.querySelector(".ps-page > img"), f = im ? getComputedStyle(im).filter : "none";
      if (f && f !== "none") { const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext("2d"); x.filter = f; x.drawImage(bm, 0, 0); bm.close(); bm = c.transferToImageBitmap(); }  // 夜間頁面：和畫面上同一個顏色
      if (!box || Math.abs(p - n) > 1) { bm.close(); sheets.delete(p); return; }
      sheets.set(p, bm);
    } catch (e) { sheets.delete(p); }
  }
  function keepSheets() {
    for (const [k, v] of sheets) if (Math.abs(k - n) > 1) { if (v) v.close(); sheets.delete(k); }
    prep(n).then(() => { if (box) prep(n - 1); });
  }
  const settle = () => { if (turning) { const t = turning; turning = null; t(); } };
  /* 翻得成就回 true：old 是現在這一頁、el 是要換上來的那一頁（都已經在 stage 裡） */
  function turn(old, el, back, from) {
    const bm = fx && fx.ok && old && zoom <= 1 && sheets.get(back ? n : from), quick = performance.now() - turnAt < 260;
    turnAt = performance.now();
    if (!bm || quick || old.querySelector(".pv-ink > *, .pv-ink g") || el.querySelector(".pv-ink g")) return false;
    const done = () => { el.style.visibility = ""; old.remove(); };
    if (back) el.style.visibility = "hidden"; else stage.prepend(el);  // 往後翻：下一頁先墊在底下
    const p = fx.turn({ bm, rect: back ? el : old, dir: back ? -1 : 1 });
    if (!p) { done(); return true; }
    turning = () => { fx.clear(); done(); };
    if (!back) requestAnimationFrame(() => requestAnimationFrame(() => old.remove()));  // 紙畫出來了才拿掉原本那一頁
    p.then(() => { turning = null; done(); });
    return true;
  }

  /* ---------- 頁 ---------- */
  const src = (p) => PR.pageImg(p, (() => { const need = Math.max(innerWidth, screen.width || 0) * (devicePixelRatio || 1); return need <= 1600 ? 1600 : need <= 2400 ? 2400 : need <= 3200 ? 3200 : 4000; })());
  function fit(el, p) {
    const m = pages()[p - 1] || { w: 4, h: 3 }, r = (m.w || 4) / (m.h || 3), side = notesOn ? Math.min(420, innerWidth * 0.32) : 0, W = innerWidth - side, H = innerHeight, w = Math.min(W, H * r);
    Object.assign(el.style, { width: w + "px", height: w / r + "px", left: (W - w) / 2 + "px", top: (H - w / r) / 2 + "px" });
  }
  function show(to, dir) {
    const p = Math.max(1, Math.min(pages().length, to));
    if (!box) return;
    if (p === n && stage.querySelector(".ps-page")) { bump(dir); return; }
    settle();
    const from = n, el = PR.el("div", { class: "ps-page", "data-n": String(p) }, '<img alt="" draggable="false">');
    const back = dir != null ? dir < 0 : p < n;
    const zoomed = zoom > 1;
    n = p; setZoom(1);
    fit(el, p);
    const img = el.firstElementChild;
    img.src = src(p);
    stage.append(el);
    if (PR.inkMount) PR.inkMount(el, p);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const enter = () => {
      if (!box || n !== p) { if (PR.inkUnmount) PR.inkUnmount(el); el.remove(); return; }  // 圖還沒載好就又翻走了：這一頁不用上場
      const up = PR.$$(".ps-page:not(.out):not(.wait)", stage).filter((x) => x !== el), old = up.pop(); up.forEach((x) => { if (PR.inkUnmount) PR.inkUnmount(x); x.remove(); });
      if (old) { old.classList.add("out"); if (PR.inkUnmount) PR.inkUnmount(old); }
      if (!still && !zoomed && turn(old, el, back, from)) { keepSheets(); return; }
      keepSheets();
      if (!still) {
        el.animate([{ opacity: 0, transform: "translateX(" + (back ? -3 : 3) + "%) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "cubic-bezier(.2,.9,.25,1)" });
        if (old) old.animate([{ opacity: 1 }, { opacity: 0, transform: "translateX(" + (back ? 2 : -2) + "%) scale(.99)" }], { duration: 220, easing: "ease-out", fill: "forwards" }).finished.then(() => old.remove(), () => old.remove());
      } else if (old) old.remove();
    };
    if (img.complete) enter(); else { el.classList.add("wait"); el.style.opacity = "0"; const go = () => { el.classList.remove("wait"); el.style.opacity = ""; enter(); }; img.decode().then(go, go); }
    [p + 1, p - 1, p + 2].forEach((i) => { if (pages()[i - 1]) new Image().src = src(i); });  // 前後幾頁先載好
    paint();
  }
  function bump(dir) {  // 已經是第一頁／最後一頁：輕輕頂一下，不是沒反應
    const el = stage.querySelector(".ps-page:not(.out)");
    if (el) el.animate([{ transform: "none" }, { transform: "translateX(" + (dir < 0 ? 1.2 : -1.2) + "%)" }, { transform: "none" }], { duration: 260, easing: "ease-out" });
  }
  function setZoom(z) {
    zoom = z;
    const el = stage && stage.querySelector(".ps-page:not(.out)");
    if (!el) return;
    el.classList.toggle("zoomed", z > 1);
    if (z > 1) pan(); else { el.style.transform = ""; el.style.transformOrigin = ""; }
  }
  function pan() {
    const el = stage.querySelector(".ps-page:not(.out)");
    if (!el || zoom <= 1) return;
    el.style.transformOrigin = (mouse.x - parseFloat(el.style.left)) / parseFloat(el.style.width) * 100 + "% " + (mouse.y - parseFloat(el.style.top)) / parseFloat(el.style.height) * 100 + "%";
    el.style.transform = "scale(" + zoom + ")";
  }

  /* ---------- 工具列、講稿、計時 ---------- */
  const mmss = (s) => (s >= 3600 ? Math.floor(s / 3600) + ":" : "") + String(Math.floor(s / 60) % 60).padStart(2, "0") + ":" + String(Math.floor(s) % 60).padStart(2, "0");
  const elapsed = () => (t0 ? (performance.now() - t0) / 1000 : 0) + held;
  function paint() {
    if (!box) return;
    const total = pages().length, b = (a, icon, title, on) => '<button data-ps="' + a + '" class="' + (on ? "on" : "") + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";
    const ink = !!(PR.inkMode && PR.inkMode());
    box.querySelector(".ps-bar").innerHTML = b("prev", "back", PR.t("上一頁（←）")) + '<button data-ps="wall" class="ps-n" title="' + PR.esc(PR.t("選擇頁面（G）")) + '"><b>' + n + "</b> / " + total + "</button>" + b("next", "next", PR.t("下一頁（→）")) + "<s></s>" +
      b("laser", "wand", PR.t("雷射筆（L）"), tool === "laser" && !ink) + b("spot", "spot", PR.t("聚光燈（S），滾輪調大小"), tool === "spot" && !ink) + b("draw", "pen", PR.t("畫筆（D）"), ink) + b("zoom", "zoomIn", PR.t("放大（Z，或點兩下）"), zoom > 1) + "<s></s>" +
      '<button data-ps="time" class="ps-t' + (t0 ? " on" : "") + '" title="' + PR.esc(PR.t("計時器（T）")) + '">' + PR.icon("timer", "sm") + "<span>" + mmss(elapsed()) + "</span></button>" + b("notes", "notepen", PR.t("本頁筆記（N）"), notesOn) + b("black", "moon", PR.t("黑幕（B）"), black) + "<s></s>" + b("exit", "shrink", PR.t("離開（Esc）"));
    box.querySelector(".ps-line i").style.transform = "scaleX(" + (n / Math.max(1, total)).toFixed(4) + ")";
    box.className = "ps open t-" + (ink ? "ink" : tool) + (notesOn ? " with-notes" : "") + (black ? " black" : "") + (box.classList.contains("busy") ? " busy" : "");
    if (notesOn) paintNotes();
  }
  /* 講稿（talk.py）：講到這一頁的那幾句。上次用的那一份優先，沒有就最新的 */
  let talk = null;
  async function loadTalk() {
    if (talk || !(PR.canTalk && PR.canTalk())) return; talk = [];
    try { const l = (await PR.api("/api/p/" + PR.pid + "/talk")).talks || [], last = ((PR.ls.get("foli-talk", null) || {}).last || {})[PR.pid], t = l.find((x) => x.id === last) || l[l.length - 1]; if (t) talk = t.parts.flatMap((p) => p.lines.map((x) => ({ p: x.page, t: x.t, z: x.z, h: p.t }))); } catch (e) { talk = null; }
    if (box && notesOn && talk && talk.length) paintNotes();
  }
  const say = (t) => PR.esc(String(t || "").replace(/\*\*/g, "").replace(/\s\/(?=\s|$)/g, ""));
  function paintNotes() {
    loadTalk();
    const own = (((S.reader || {}).page_notes || {})[n] || {}).body || "", list = PR.myNotes().filter((x) => x.page === n && (x.body || "").trim()), lines = (talk || []).filter((x) => x.p === n);
    const html = (lines.length ? '<div class="ps-say">' + lines.map((x, i) => (i && lines[i - 1].h === x.h ? "" : "<h4>" + PR.esc(x.h) + "</h4>") + "<p>" + say(x.t) + "</p>" + (x.z ? "<small>" + PR.esc(x.z) + "</small>" : "")).join("") + "</div>" : "") + (own.trim() ? '<div class="ps-own">' + PR.mdBlocks(own) + "</div>" : "") + list.map((x) => '<div class="ps-note c-' + (x.color || "yellow") + '">' + PR.mdBlocks(x.body) + "</div>").join("");
    const el = box.querySelector(".ps-notes");
    if (el.dataset.sig === n + html) return;
    el.dataset.sig = n + html;
    el.innerHTML = html || '<p class="ps-none">' + PR.t("本頁沒有筆記") + "</p>";
  }
  const tick = () => { const s = box && box.querySelector(".ps-t span"); if (s) s.textContent = mmss(elapsed()); };
  function clock(on) { if (on === !!t0) return; if (on) t0 = performance.now(); else { held = elapsed(); t0 = 0; } paint(); }
  function wake() {  // 滑鼠一動：工具列出來，兩秒沒動又收起來
    if (!box) return;
    box.classList.add("busy");
    clearTimeout(idleT);
    idleT = setTimeout(() => box && !box.querySelector(".ps-bar:hover") && box.classList.remove("busy"), 2000);
  }

  /* ---------- 開、關 ---------- */
  const keys = () => { try { const n = (window.frameElement ? window.parent : window).navigator; return n.keyboard && n.keyboard.lock ? n.keyboard : null; } catch (e) { return null; } };
  PR.presenting = () => !!box;
  PR.presentFx = () => fx;
  PR.present = function (page) {
    if (box || !pages().length) return;
    PR.closeSticky && PR.closeSticky(); PR.hidePopover && PR.hidePopover(); PR.closeMenu && PR.closeMenu(); PR.toggleInk && PR.toggleInk(false);
    const last = PR.ls.get(KEY, null) || {};
    tool = last.tool || "laser"; notesOn = !!last.notes; black = false; held = 0; zoom = 1; n = 0; t0 = performance.now();
    box = PR.el("div", { class: "ps", role: "dialog", "aria-label": PR.t("放映") }, '<div class="ps-stage"></div><canvas class="ps-laser"></canvas><i class="ps-spot"></i><aside class="ps-notes"></aside><i class="ps-black"></i><div class="ps-line"><i></i></div><div class="ps-bar"></div><b class="ps-jump"></b>');
    document.body.append(box);
    document.body.classList.add("presenting");
    stage = box.querySelector(".ps-stage"); laser = box.querySelector(".ps-laser");
    if (PR.flightIn && !fx) { const mine = fx = PR.flightIn(stage); mine.warm().then(() => { if (fx === mine) keepSheets(); }); }
    show(page || (PR.pdfPage ? PR.pdfPage() : 1), 1);
    timer = setInterval(tick, 1000);
    wake();
    const f = window.frameElement || document.documentElement;
    full = false;
    // Esc 留給我們：收畫筆、關頁面牆，最後才是離開（不鎖的話瀏覽器一按 Esc 就先退出全螢幕，按鍵也不會送進來）
    if (f.requestFullscreen) f.requestFullscreen({ navigationUI: "hide" }).then(() => { full = true; const k = keys(); if (k) k.lock(["Escape"]).catch(() => {}); }, () => { full = false; });
    window.focus();
  };
  PR.stopPresent = function () {
    if (!box) return;
    const at = n, b = box;
    PR.ls.set(KEY, { tool, notes: notesOn });
    PR.toggleInk && PR.toggleInk(false);
    PR.$$(".ps-page", b).forEach((el) => PR.inkUnmount && PR.inkUnmount(el));
    settle(); if (fx) { fx.end(); fx = null; } sheets.forEach((v) => v && v.close()); sheets.clear();
    box = stage = laser = null; trail = []; talk = null;
    clearInterval(timer); clearTimeout(idleT);
    document.body.classList.remove("presenting");
    b.classList.remove("open");
    setTimeout(() => b.remove(), 260);
    const doc = window.frameElement ? window.parent.document : document;
    const k = keys(); if (k) k.unlock();
    if (doc.fullscreenElement) doc.exitFullscreen().catch(() => {});
    if (PR.pdfMain && PR.pdfMain() && PR.pdfPage() !== at) { PR.jumpedAt = Date.now(); PR.openPage(at, null, { instant: true }); }
  };
  try {
    const doc = window.frameElement ? window.parent.document : document;
    doc.addEventListener("fullscreenchange", () => {
      if (!box || !full || doc.fullscreenElement) return;
      full = false;
      if (PR.wallOpen && PR.wallOpen()) return PR.wall();  // 鎖不住 Esc 的瀏覽器：退出全螢幕那一下當成「關掉這一層」，繼續在視窗裡放
      if (PR.inkMode && PR.inkMode()) return PR.toggleInk(false);
      PR.stopPresent();
    });
  } catch (e) { /* 單獨開的頁：沒有外殼 */ }

  function act(a) {
    if (a === "prev") return show(n - 1, -1);
    if (a === "next") return show(n + 1, 1);
    if (a === "laser" || a === "spot") { PR.toggleInk && PR.toggleInk(false); tool = tool === a ? "none" : a; paint(); if (tool === "spot") spot(); return lase(); }
    if (a === "draw") { PR.toggleInk && PR.toggleInk(null, { host: stage }); return paint(); }
    if (a === "zoom") { setZoom(zoom > 1 ? 1 : 2.2); return paint(); }
    if (a === "time") return clock(!t0);
    if (a === "notes") { notesOn = !notesOn; paint(); const el = stage.querySelector(".ps-page:not(.out)"); if (el) fit(el, n); return; }
    if (a === "black") { black = !black; return paint(); }
    if (a === "wall") return PR.wall && PR.wall({ pick: (p) => show(p) });
    if (a === "exit") return PR.stopPresent();
  }
  const spot = () => { const s = box && box.querySelector(".ps-spot"); if (s) { s.style.setProperty("--r", spotR + "px"); s.style.transform = "translate(" + mouse.x + "px," + mouse.y + "px)"; } };
  document.addEventListener("pointermove", (e) => {
    if (!box) return;
    mouse.x = e.clientX; mouse.y = e.clientY;
    wake();
    if (tool === "laser") { trail.push({ x: e.clientX, y: e.clientY, t: performance.now() }); lase(); }
    if (tool === "spot") spot();
    if (zoom > 1) pan();
  }, { passive: true });
  document.addEventListener("wheel", (e) => {
    if (!box || e.target.closest(".ps-notes, .wall")) return;
    if (tool === "spot" && !e.ctrlKey) { spotR = Math.max(60, Math.min(520, spotR - e.deltaY * 0.35)); return spot(); }
    if (e.ctrlKey) { e.preventDefault(); setZoom(Math.max(1, Math.min(5, zoom * Math.exp(-e.deltaY * 0.01)))); }
  }, { passive: false });
  let clickT = 0;
  document.addEventListener("click", (e) => {
    if (!box || !e.target.closest) return;
    const b = e.target.closest("[data-ps]");
    if (b) { e.stopPropagation(); return act(b.dataset.ps); }
    if (black) { black = false; return paint(); }
    if (!e.target.closest(".ps-stage") || (PR.inkMode && PR.inkMode()) || e.target.closest(".pv-ink g, .ink-pop, .ink-bar")) return;
    if (clickT) { clearTimeout(clickT); clickT = 0; act("zoom"); return; }  // 點兩下：放大；點一下：下一頁（等一下看是不是點兩下）
    clickT = setTimeout(() => { clickT = 0; if (box && zoom <= 1) show(n + 1, 1); }, 230);
  });
  let holdT = 0;
  document.addEventListener("pointerdown", (e) => { if (box && e.target.closest && e.target.closest(".ps-t")) holdT = setTimeout(() => { held = 0; if (t0) t0 = performance.now(); tick(); }, 600); });
  document.addEventListener("pointerup", () => clearTimeout(holdT));
  document.addEventListener("keydown", (e) => {
    if (!box || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("textarea, input, [contenteditable]"))) return;
    if (document.body.classList.contains("wall-open")) return;
    const k = e.key, ink = PR.inkMode && PR.inkMode();
    if (ink && !/^Arrow|^Page/.test(k)) return;  // 畫的時候按鍵給畫筆用（ink.js），翻頁還是翻頁
    const a = { ArrowRight: "next", ArrowDown: "next", PageDown: "next", " ": "next", j: "next", ArrowLeft: "prev", ArrowUp: "prev", PageUp: "prev", Backspace: "prev", k: "prev", l: "laser", s: "spot", d: "draw", z: "zoom", n: "notes", b: "black", ".": "black", t: "time", g: "wall", Escape: "exit", v: "exit" }[k.length === 1 ? k.toLowerCase() : k];
    if (/^\d$/.test(k)) typed += k;
    else if (k === "Enter") { if (typed) show(+typed); else show(n + 1, 1); typed = ""; }
    else if (k === "Home") show(1, -1);
    else if (k === "End") show(pages().length, 1);
    else if (a) act(a);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
    const j = box && box.querySelector(".ps-jump");
    if (j) { j.textContent = typed; j.classList.toggle("on", !!typed); clearTimeout(typedT); typedT = setTimeout(() => { typed = ""; j.classList.remove("on"); }, 1600); }
  }, true);
  window.addEventListener("resize", () => { if (!box) return; const el = stage.querySelector(".ps-page:not(.out)"); if (el) fit(el, n); });
  PR.on("ink-mode", () => { if (box) { paint(); lase(); } });
})(window.PR);
