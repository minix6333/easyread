/* 工具盤：閱讀頁所有的工具一個地方找得到，像手機的控制中心。右上角那顆，或按 X。
   一塊一塊的磚：開著的亮起來；滑過去看得到快捷鍵；最常用的四個放大。底下兩條滑桿調頁面亮度和暖度。
   方向鍵走、Enter 開；直接按那個工具的快捷鍵也行（盤子會自己收起來）。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const server = () => PR.store.mode === "server";
  const pdf = () => PR.pdfMain && PR.pdfMain();
  /* id, 圖示, 名字, 做什麼, 開著嗎, 有沒有, 大磚 */
  const TOOLS = () => [
    ["xray", "xray", PR.t("論文分析"), () => PR.xrayHere(), null, () => PR.xrayHere && server(), 1],
    ["talk", "talk", PR.t("講稿"), () => PR.openTalk(), null, () => PR.openTalk && PR.canTalk && PR.canTalk()],
    ["present", "play", PR.t("放映"), () => PR.present(), null, () => PR.present],
    ["wall", "wall", PR.t("頁面總覽"), () => PR.wall(), null, () => PR.wall, 1],
    ["guide", "guide", PR.t("AI 導讀"), () => PR.openGuide(), () => PR.side === "guide", () => PR.openGuide && server(), 1],
    ["ink", "pen", PR.t("畫筆"), () => PR.toggleInk(), () => PR.inkMode && PR.inkMode(), () => PR.toggleInk && pdf(), 1],
    ["tour", "pointer", PR.t("頁面導覽"), () => PR.toggleTour(), () => PR.tourOn && PR.tourOn(), () => PR.toggleTour && server() && pdf()],
    ["circle", "circleask", PR.t("圈選"), () => PR.toggleCircle(), () => PR.circleMode && PR.circleMode(), () => PR.toggleCircle && pdf()],
    ["loupe", "zoomIn", PR.t("放大鏡"), () => PR.toggleLoupe(), () => PR.loupeOn && PR.loupeOn(), () => PR.toggleLoupe && pdf()],
    ["clip", "clip", PR.t("暫存頁面"), () => PR.clipPage(), () => PR.clips && PR.clips().some((c) => c.p === PR.pdfPage()), () => PR.clipPage && pdf()],
    ["related", "layers", PR.t("相關段落"), () => PR.toggleRelated(), () => PR.relatedOn && PR.relatedOn(), () => PR.toggleRelated && server() && pdf()],
    ["skim", "highlighter", PR.t("AI 畫重點"), () => PR.toggleSkim(), () => PR.skimOn && PR.skimOn(), () => PR.toggleSkim && server()],
    ["gist", "summary", PR.t("精簡"), () => PR.toggleGist(), () => !!(PR.gistOn && PR.gistOn()), () => PR.toggleGist && server() && !pdf()],
    ["mind", "mind", PR.t("心智圖"), () => PR.openMind(), null, () => PR.openMind && server()],
    ["gallery", "gallery", PR.t("圖表"), () => PR.openGallery(), null, () => PR.openGallery],
    ["record", "mic", PR.t("錄音"), () => PR.toggleRecord(), () => PR.recording && PR.recording(), () => PR.toggleRecord && server()],
    ["speak", "speak", PR.t("朗讀"), () => PR.toggleSpeak(), () => PR.speaking && PR.speaking(), () => PR.toggleSpeak],
    ["ruler", "rulerline", PR.t("閱讀尺"), () => PR.toggleRuler(), () => PR.rulerOn && PR.rulerOn(), () => PR.toggleRuler],
    ["roll", "down", PR.t("自動捲動"), () => PR.toggleRoll(), () => PR.rollOn && PR.rollOn(), () => PR.toggleRoll],
    ["zen", "expand", PR.t("專注模式"), () => PR.toggleZen(), () => PR.zenOn && PR.zenOn(), () => PR.toggleZen],
    ["write", "textT", PR.t("文字"), () => PR.toggleTextMode(), () => PR.textMode && PR.textMode(), () => PR.toggleTextMode && pdf()],
    ["region", "crop", PR.t("框選"), () => PR.toggleRegion(), () => PR.regionMode && PR.regionMode(), () => PR.toggleRegion && pdf()],
    ["recall", "eye", PR.t("背誦"), () => PR.toggleRecall(), () => PR.recallOn && PR.recallOn(), () => PR.toggleRecall],
    ["star", "mark", PR.t("書籤"), () => PR.toggleStar(), null, () => PR.toggleStar && pdf()],
    ["stars", "graph", PR.t("引用關係"), () => PR.openStars({ doc: PR.pid, title: PR.titles(PR.state.paper.meta || {}).main }), null, () => PR.openStars && server() && !/^(slides|notes)$/.test((PR.state.paper.meta || {}).kind || "")],
    ["quiz", "todo", PR.t("測驗"), () => PR.openExam({ docs: [PR.pid], title: PR.titles ? PR.titles(PR.state.paper.meta || {}).short : "" }), null, () => PR.openExam && PR.canChat && PR.canChat() && PR.feature("chat")],
    ["deck", "l-presentation", PR.t("產生簡報"), () => PR.makeDeck(), () => PR.deckOn && PR.deckOn(), () => PR.makeDeck && PR.canChat && PR.canChat() && PR.feature("chat")],
    ["export", "exportfile", PR.t("匯出"), (el) => PR.exportMenu(el), null, () => PR.exportMenu && server()],
  ].filter((t) => t[5]());
  let box = null, at = -1;
  const key = (id) => { const k = PR.keyOf(id) || (id === "circle" ? PR.keyOf("copy") : id === "related" ? PR.keyOf("en") : ""); return k ? "<kbd>" + k + "</kbd>" : ""; };
  /* 分成四排：理解、標註、閱讀方式、輸出。磚上只有圖示，名稱和快捷鍵寫在最下面那一行（滑到哪個寫哪個） */
  const GROUPS = [["xray", "related", "stars", "guide", "mind", "tour", "skim", "gist"], ["ink", "write", "circle", "region", "clip", "star", "recall"], ["present", "wall", "gallery", "loupe", "ruler", "roll", "zen"], ["talk", "deck", "quiz", "speak", "record", "export"]];
  function tiles() {
    const all = new Map(TOOLS().map((x) => [x[0], x])); let i = 0;
    return GROUPS.map((g) => { const has = g.filter((id) => all.has(id)); return has.length ? '<div class="tk-g">' + has.map((id) => { const [, icon, name, , onNow] = all.get(id); return '<button class="tk-t' + (onNow && onNow() ? " on" : "") + '" data-tk="' + id + '" aria-label="' + PR.esc(name) + '" style="--i:' + i++ + '">' + PR.icon(icon) + "</button>"; }).join("") + "</div>" : ""; }).join("");
  }
  const say = (id) => { const f = box && box.querySelector(".tk-n"), x = id && TOOLS().find((q) => q[0] === id); if (f) f.innerHTML = x ? "<b>" + x[2] + "</b>" + key(id) : ""; };
  function slider(k, icon, title, v, min) {
    return '<label class="tk-s" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + '<input type="range" class="look-range" data-tks="' + k + '" min="' + min + '" max="100" value="' + v + '" style="--p:' + Math.round((v - min) / (100 - min) * 100) + '%"></label>';
  }
  function draw() {
    const L = PR.pageLight ? PR.pageLight() : null;
    box.innerHTML = '<div class="tk-grid">' + tiles() + '</div><div class="tk-n"></div>' + (L && pdf() ? '<div class="tk-sl">' + slider("light", "l-sun", PR.t("頁面亮度"), L.light, 35) + slider("warm", "l-flame", PR.t("頁面色溫"), L.warm, 0) + "</div>" : "");
  }
  PR.toolkitOpen = () => !!box;
  PR.toggleToolkit = function (on) {
    on = on == null ? !box : !!on;
    if (on === !!box) return;
    const b = PR.$('[data-act="tools"]');
    if (b) b.classList.toggle("on", on);
    if (!on) { const p = box; box = null; p.classList.remove("open"); setTimeout(() => p.remove(), 220); return; }
    PR.closeMenu && PR.closeMenu(); PR.hidePopover && PR.hidePopover(); PR.$("#settings").classList.remove("open");
    box = PR.el("div", { id: "toolkit", role: "menu", "aria-label": PR.t("工具") });
    at = -1;
    draw();
    document.body.append(box);
    const r = b && b.offsetParent ? b.getBoundingClientRect() : { left: innerWidth - 60, right: innerWidth - 20, bottom: 50, width: 40 };
    const w = box.offsetWidth, x = Math.max(10, Math.min(innerWidth - w - 10, r.right - w + 6));
    Object.assign(box.style, { left: x + "px", top: r.bottom + 8 + "px" });
    box.style.transformOrigin = r.left + r.width / 2 - x + "px -14px";
    requestAnimationFrame(() => box && box.classList.add("open"));
  };
  /* 游標附近的隆起來；離開就平回去 */
  let raf = 0, mp = null;
  const swell = () => { raf = 0; if (!box) return; const still = matchMedia("(prefers-reduced-motion: reduce)").matches; box.querySelectorAll(".tk-t").forEach((b) => { const x = b.offsetLeft + b.offsetWidth / 2, y = b.offsetTop + b.offsetHeight / 2, k = mp && !still ? Math.exp(-((x - mp[0]) ** 2 + (y - mp[1]) ** 2) / 2600) : 0; b.style.setProperty("--k", (1 + k * 0.34).toFixed(3)); b.style.setProperty("--up", (-k * 5).toFixed(1) + "px"); }); };
  document.addEventListener("pointermove", (e) => { if (!box) return; const g = e.target.closest && e.target.closest(".tk-grid"), t = g && e.target.closest(".tk-t"), was = mp; if (g && box.contains(g)) { const r = box.getBoundingClientRect(); mp = [e.clientX - r.left, e.clientY - r.top]; say(t && t.dataset.tk); } else { mp = null; if (was) say(""); } if ((mp || was) && !raf) raf = requestAnimationFrame(swell); }, { passive: true });
  const btn = PR.$('[data-act="tools"]');
  if (btn) btn.innerHTML = PR.icon("tools");
  function run(id, el) {
    const t = TOOLS().find((x) => x[0] === id);
    if (!t) return;
    if (id === "export") return t[3](el);
    PR.toggleToolkit(false);
    t[3]();
  }
  /* ⌘K（palette.js）也列得到這一份的工具 */
  PR.toolActs = () => TOOLS().map(([id, icon, title, , onNow]) => ({ title, icon, kbd: PR.keyOf(id) || "", on: !!(onNow && onNow()), run: () => run(id, btn) }));
  document.addEventListener("click", (e) => {
    if (!e.target.closest) return;
    if (e.target.closest('[data-act="tools"]')) { e.stopPropagation(); return PR.toggleToolkit(); }
    if (!box) return;
    const t = e.target.closest("[data-tk]");
    if (t && box.contains(t)) { e.stopPropagation(); return run(t.dataset.tk, t); }
    if (!e.target.closest("#toolkit, #ctxmenu")) PR.toggleToolkit(false);
  }, true);
  document.addEventListener("input", (e) => {
    const s = e.target.dataset && e.target.dataset.tks;
    if (!s) return;
    PR.setPageLight({ [s]: +e.target.value });
    e.target.style.setProperty("--p", Math.round((e.target.value - e.target.min) / (100 - e.target.min) * 100) + "%");
  });
  document.addEventListener("dblclick", (e) => { const s = e.target.dataset && e.target.dataset.tks; if (s) { PR.setPageLight({ [s]: s === "light" ? 100 : 0 }); draw(); } });  // 點兩下：回到原本
  document.addEventListener("keydown", (e) => {
    if (!box || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = PR.$$(".tk-t", box), d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (e.key === "Escape") PR.toggleToolkit(false);
    else if (d && !e.target.matches('input[type="range"]')) {
      if (at < 0) at = 0;
      else if (Math.abs(d) === 1) at = (at + d + all.length) % all.length;
      else {  // 上下：找正上／正下方最近的那一塊（大磚、小磚的欄數不一樣）
        const r = all[at].getBoundingClientRect(), cx = r.left + r.width / 2, rows = all.map((b, i) => [b.getBoundingClientRect(), i]).filter(([q]) => (d > 0 ? q.top > r.bottom - 4 : q.bottom < r.top + 4));
        if (rows.length) at = rows.sort((p, q) => Math.abs(p[0].top - r.top) - Math.abs(q[0].top - r.top) || Math.abs(p[0].left + p[0].width / 2 - cx) - Math.abs(q[0].left + q[0].width / 2 - cx))[0][1];
      }
      all.forEach((b, i) => b.classList.toggle("at", i === at)); all[at].focus({ preventScroll: true }); say(all[at].dataset.tk);
    }
    else if (e.key === "Enter" && at >= 0) run(all[at].dataset.tk, all[at]);
    else { if (PR.keyAction(e.key.toLowerCase()) && e.key.toLowerCase() !== (PR.keymap.toolkit || "")) PR.toggleToolkit(false); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  PR.on("tools", () => { if (box) draw(); });
})(window.PR);
