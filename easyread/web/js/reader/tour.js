/* 帶看：AI 站在旁邊，用一圈光指著頁面上最值得看的幾個地方，一站一站講（後端 closeup.py 的 tour，做過的頁記著，不用再等）。; 開始。
   - ← → 前後一站、空白鍵自動往下走（唸完或讀得完的時間到了就換）、S 開關聲音、Esc 離開；講完這一頁可以接著講下一頁。
   - 每一站指著一句話、一張圖或整頁；光圈在站和站之間滑過去，頁面跟著捲。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const scroller = PR.$(".pv-scroll"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let T = null, voice = PR.ls.get("foli-tour-voice", false);
  const pct = (v) => (v * 100).toFixed(3) + "%";
  PR.tourOn = () => !!T;
  PR.toggleTour = function (page) { if (T) return stop(); if (PR.pdfMain && PR.pdfMain() && PR.canChat && PR.canChat()) begin(page || PR.pdfPage()); };
  async function rectOf(n, s) {
    if (s.rect) return grow(s.rect, 0.012);
    if (s.q) { try { const chars = await PR.charsFor(n), idx = PR.quoteAt(chars, s.q), b = idx ? PR.lineBoxes(chars, idx) : []; if (b.length) return grow([Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))], 0.008); } catch (e) { /* 找不到：指整頁 */ } }
    return [0.03, 0.02, 0.97, 0.98];
  }
  const grow = (r, k) => [Math.max(0.004, r[0] - k), Math.max(0.004, r[1] - k * 0.8), Math.min(0.996, r[2] + k), Math.min(0.996, r[3] + k * 0.8)];
  function begin(page) {
    PR.closeSticky && PR.closeSticky(); PR.closeCircle && PR.closeCircle(); PR.hidePopover && PR.hidePopover();
    const node = PR.pageNodes()[page - 1].node, svg = '<svg class="tr-dim" preserveAspectRatio="none"><path fill-rule="evenodd"/></svg><i class="tr-ring"></i>';
    T = { page, node, i: -1, stops: null, cur: null, v: [0, 0, 0, 0], raf: 0, auto: false, timer: 0, ctrl: new AbortController() };
    T.lay = PR.el("div", { class: "tr-lay" }, svg); node.append(T.lay); node.classList.add("cc-on");
    T.card = PR.el("div", { class: "tr-card wait", role: "dialog", "aria-label": PR.t("帶看") }, '<div class="tr-b"><i class="orb busy"></i></div>'); node.append(T.card);
    document.body.classList.add("touring"); PR.syncFabs && PR.syncFabs(); PR.emit && PR.emit("tools");
    aim([0.03, 0.02, 0.97, 0.98], true); seat();
    const mine = T;
    PR.aiJob("/api/p/" + PR.pid + "/closeup/tour", { page }, { signal: T.ctrl.signal }).then(async (d) => {
      if (T !== mine) return;
      T.stops = d.stops; T.model = d.model; T.rects = await Promise.all(d.stops.map((s) => rectOf(page, s)));
      if (T === mine) go(0);
    }).catch((e) => { if (T === mine && e.name !== "AbortError") { PR.toast(PR.t("沒能帶看：{msg}", { msg: PR.esc(e.message) })); stop(); } });
  }
  /* 光圈：四個邊各一根彈簧 */
  function aim(r, now) {
    T.to = r; if (!T.cur || now || still()) { T.cur = r.slice(); T.v = [0, 0, 0, 0]; paint(); if (!now) return; return; }
    if (!T.raf) { T.last = performance.now(); T.raf = requestAnimationFrame(step); }
  }
  function step(t) {
    if (!T) return;
    const dt = Math.min(0.032, (t - T.last) / 1000 || 0.016); T.last = t; let busy = false;
    for (let i = 0; i < 4; i++) { const d = T.cur[i] - T.to[i]; T.v[i] += (-170 * d - 21 * T.v[i]) * dt; T.cur[i] += T.v[i] * dt; if (Math.abs(d) > 0.0004 || Math.abs(T.v[i]) > 0.002) busy = true; }
    paint(); T.raf = busy ? requestAnimationFrame(step) : 0;
  }
  function paint() {
    const W = T.node.offsetWidth, H = T.node.offsetHeight, s = T.lay.firstChild, [a, b, c, d] = [T.cur[0] * W, T.cur[1] * H, T.cur[2] * W, T.cur[3] * H], r = Math.max(0, Math.min(12, (c - a) / 2, (d - b) / 2));
    s.setAttribute("viewBox", "0 0 " + W + " " + H);
    s.firstChild.setAttribute("d", "M0 0H" + W + "V" + H + "H0ZM" + (a + r) + " " + b + "H" + (c - r) + "A" + r + " " + r + " 0 0 1 " + c + " " + (b + r) + "V" + (d - r) + "A" + r + " " + r + " 0 0 1 " + (c - r) + " " + d + "H" + (a + r) + "A" + r + " " + r + " 0 0 1 " + a + " " + (d - r) + "V" + (b + r) + "A" + r + " " + r + " 0 0 1 " + (a + r) + " " + b + "Z");
    Object.assign(T.lay.lastChild.style, { left: a + "px", top: b + "px", width: c - a + "px", height: d - b + "px" });
  }
  function seat() {  // 說明放在光圈下面；放不下就上面
    const W = T.node.offsetWidth, H = T.node.offsetHeight, r = T.to, el = T.card, w = el.offsetWidth, h = el.offsetHeight, whole = r[3] - r[1] > 0.7;
    const y = whole ? H * 0.5 - h / 2 : r[3] * H + 14 + h < H + 90 ? r[3] * H + 14 : Math.max(8, r[1] * H - h - 14);
    el.style.left = Math.max(8, Math.min(W - w - 8, ((r[0] + r[2]) / 2) * W - w / 2)) + "px"; el.style.top = y + "px";
    const top = T.node.offsetTop + Math.min(r[1] * H, y), bottom = T.node.offsetTop + Math.max(whole ? 0 : r[3] * H, y + h), room = scroller.clientHeight, off = scroller.scrollTop;
    const base = T.node.offsetParent === scroller ? 0 : T.node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + off - T.node.offsetTop, a = top + base, b = bottom + base;
    if (a < off + 66 || b > off + room - 80) scroller.scrollTo({ top: Math.max(0, b - a > room - 160 ? a - 80 : (a + b) / 2 - room / 2), behavior: still() ? "auto" : "smooth" });
  }
  function go(i) {
    if (!T || !T.stops) return;
    clearTimeout(T.timer); speechSynthesis.cancel && speechSynthesis.cancel();
    const n = T.stops.length;
    if (i < 0) return;
    if (i >= n) { const next = T.page + 1; if (next > PR.pageNodes().length) return stop(); const auto = T.auto; stop(true); PR.openPage(next, null, { smooth: true }); setTimeout(() => { if (!T) { begin(next); if (T) T.auto = auto; } }, 420); return; }
    T.i = i; const s = T.stops[i];
    T.card.classList.remove("wait");
    T.card.innerHTML = '<header><span class="tr-n">' + (i + 1) + "</span><b>" + PR.esc(s.t) + '</b><button type="button" data-tr="x" title="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + '</button></header><div class="tr-b">' + PR.md(s.s) + '</div><footer><span class="tr-d">' + T.stops.map((_, k) => '<i class="' + (k === i ? "on" : k < i ? "was" : "") + '" data-tr="' + k + '"></i>').join("") + '</span><button type="button" data-tr="voice" class="' + (voice ? "on" : "") + '" title="' + PR.t("唸出來") + '">' + PR.icon("volume", "sm") + '</button><button type="button" data-tr="auto" class="' + (T.auto ? "on" : "") + '" title="' + PR.t("自動往下走") + '">' + PR.icon(T.auto ? "pause" : "play", "sm") + '</button><button type="button" data-tr="ask" title="' + PR.t("問這一站") + '">' + PR.icon("message", "sm") + '</button><button type="button" data-tr="next" class="tr-go" title="' + (i + 1 < n ? PR.t("下一站") : PR.t("接著講下一頁")) + '">' + PR.icon(i + 1 < n ? "next" : "pages", "sm") + "</button></footer>";
    if (!still()) T.card.animate([{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.2,.9,.3,1)" });
    aim(T.rects[i]); seat(); run(s);
  }
  function run(s) {
    const mine = T, i = T.i, text = s.t + "。" + s.s.replace(/[$*`]/g, ""), later = () => { if (T === mine && T.i === i && T.auto) go(i + 1); };  // i18n-ok 標點
    if (voice && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(text); u.lang = /[一-鿿]/.test(text) ? "zh-TW" : "en-US"; const v = speechSynthesis.getVoices().find((x) => x.lang.replace("_", "-").startsWith(u.lang)); if (v) u.voice = v; u.onend = () => { if (T === mine) T.timer = setTimeout(later, 500); }; speechSynthesis.speak(u); }
    else if (T.auto) T.timer = setTimeout(later, 2200 + text.length * 120);
  }
  function stop(soft) {
    if (!T) return;
    const t = T; T = null; clearTimeout(t.timer); cancelAnimationFrame(t.raf); t.ctrl.abort(); if (window.speechSynthesis) speechSynthesis.cancel();
    t.node.classList.remove("cc-on"); t.lay.classList.add("out"); t.card.classList.add("out"); setTimeout(() => { t.lay.remove(); t.card.remove(); }, still() ? 0 : 220);
    if (!soft) { document.body.classList.remove("touring"); PR.syncFabs && PR.syncFabs(); PR.emit && PR.emit("tools"); }
  }
  PR.stopTour = () => stop();
  document.addEventListener("click", (e) => {
    const b = T && e.target.closest && e.target.closest("[data-tr]"); if (!b || !T.card.contains(b)) return;
    e.stopPropagation(); const k = b.dataset.tr;
    if (k === "x") stop(); else if (k === "next") go(T.i + 1); else if (/^\d+$/.test(k)) go(+k);
    else if (k === "voice") { voice = !voice; PR.ls.set("foli-tour-voice", voice); go(T.i); } else if (k === "auto") { T.auto = !T.auto; go(T.i); }
    else if (k === "ask") { const s = T.stops[T.i], page = T.page, r = T.rects[T.i]; stop(); PR.startNote({ side: "pdf", page, region: r.map((v) => +v.toFixed(4)), kind: "question", anchor: null }); PR.stickySend(PR.t("關於「{t}」，再講細一點，舉個例子。", { t: s.t })); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!T || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("input, textarea, [contenteditable]"))) return;
    const k = { ArrowRight: () => go(T.i + 1), ArrowDown: () => go(T.i + 1), Enter: () => go(T.i + 1), ArrowLeft: () => go(T.i - 1), ArrowUp: () => go(T.i - 1), " ": () => { T.auto = !T.auto; go(T.i); }, s: () => { voice = !voice; PR.ls.set("foli-tour-voice", voice); go(T.i); }, Escape: () => stop() }[e.key];
    if (!k) return;
    e.preventDefault(); e.stopImmediatePropagation(); k();
  }, true);
  addEventListener("resize", () => { if (T && T.cur) { paint(); seat(); } });
})(window.PR);
