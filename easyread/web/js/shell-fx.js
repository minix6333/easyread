/* 外殼的兩個大動作（第四輪；樣子在 css/shellplus.css）：
   一、點封面打開文件：那張封面從卡片上飛起來、變成要讀的那一頁，落在它真正的位置上。文件照樣馬上開始載，動畫只是蓋在上面——
      已經開著的分頁、並排、系統設了減少動態就直接換。最多一秒，載不完也會自己收掉。
   二、把 PDF 拖到 App 任何地方（正在讀的那一頁、筆記、外部 AI 旁邊都可以）：整面變成入口，放開就匯入，不用先切回文獻庫。
      聊天框、白板、筆記自己要收的圖片照舊（frame-bridge.js 只在拖著 PDF 的時候通知）。 */
(function (PR) {
  "use strict";
  const S = PR.shell;
  if (!S || typeof document === "undefined") return;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 開場的標誌：第一格畫好了就收 */
  const boot = PR.$("#boot"), bye = () => { if (!boot || boot._bye) return; boot._bye = 1; boot.classList.add("bye"); setTimeout(() => boot.remove(), 340); };
  PR.on("tab-painted", bye); PR.on("tab-revealed", bye); setTimeout(bye, 2600);  // 第一格本來就露在外面（不用淡入），所以要聽「畫好了」
  /* ---------- 一、封面飛過去 ---------- */
  let fly = null;  // { id（分頁）, el, veil, at（開始的時間）, t（保底） }
  const frameFor = (path) => PR.$$("#frames iframe").find((f) => { try { return f.contentWindow === S.frameOf(path); } catch (e) { return false; } });
  function end(ms) {
    if (!fly) return;
    const f = fly;
    fly = null;
    clearTimeout(f.t);
    const a = f.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-in", fill: "forwards" });
    a.finished.catch(() => {}).then(() => f.el.remove());
  }
  const box = (r) => ({ left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", borderRadius: (r.r == null ? 6 : r.r) + "px" });
  PR.on("tab-opening", (m) => {
    if (fly) end(80);
    const h = m.hero;
    if (!h || !m.fresh || m.beside || still() || document.visibilityState === "hidden" || !(h.width > 30)) return;
    const pane = PR.$(".pane.on, .pane.focus") || PR.$(".pane"), src = PR.$$("#frames iframe").find((f) => f.contentWindow === m.source);
    if (!pane || !src) return;
    const o = src.getBoundingClientRect(), p = pane.getBoundingClientRect(), from = { left: o.left + h.left, top: o.top + h.top, width: h.width, height: h.height, r: h.r || 14 };
    // 先飛到大概的位置（紙通常在正中間、從頂欄底下開始），等那一頁真的畫好了再對準
    const wide = h.wide, w = wide ? Math.min(p.width * 0.9, (p.height - 90) * 1.6) : Math.min(p.width * 0.72, 860), to = { left: p.left + (p.width - w) / 2, top: p.top + (wide ? 56 : 14), width: w, height: Math.min(p.height - 14, wide ? w / 1.6 : w * 1.3) };
    const el = PR.el("div", { class: "fly" });
    el.style.backgroundImage = 'url("' + String(h.src).replace(/["\\]/g, "") + '")';
    Object.assign(el.style, box(from));
    document.body.append(el);
    fly = { id: m.id, path: m.url.split(/[?#]/)[0], el, at: performance.now(), t: setTimeout(() => end(160), 1150) };
    el.animate([box(from), box(to)], { duration: 430, easing: "cubic-bezier(.3, 1.12, .4, 1)", fill: "forwards" });
  });
  PR.on("tab-revealed", (id) => {
    if (!fly || fly.id !== id) return;
    const f = fly, wait = Math.max(0, 250 - (performance.now() - f.at));  // 載得太快：至少讓它離開卡片再說
    clearTimeout(f.t);
    setTimeout(() => {
      if (fly !== f) return;
      let to = null;
      try {
        const w = S.frameOf(f.path), fr = frameFor(f.path), o = fr.getBoundingClientRect(), n = w.PR.pdfPage ? w.PR.pdfPage() : 1, pg = w.PR.pageNodes && w.PR.pageNodes()[n - 1], r = pg && pg.node.getBoundingClientRect();
        if (r && r.width > 60 && r.height > 60) to = { left: o.left + r.left, top: o.top + r.top, width: r.width, height: r.height, r: 4 };
      } catch (e) { /* 文章模式、還沒排好：原地淡掉就好 */ }
      if (!to) return end(200);
      const now = f.el.getBoundingClientRect();
      f.el.animate([box(now), box(to)], { duration: 240, easing: "cubic-bezier(.3, .9, .3, 1)", fill: "forwards" });
      setTimeout(() => { if (fly === f) end(190); }, 130);
    }, wait);
  });

  /* ---------- 二、把 PDF 拖進來 ---------- */
  let dz = null, over = 0;
  function show() {
    if (!dz) {
      dz = PR.el("div", { id: "dz" }, '<div class="dz-c"><div class="dz-r"><i style="--k:0"></i><i style="--k:1"></i><i style="--k:2"></i><span class="dz-p"><i></i><i></i><i></i>' + PR.icon("upload") + "</span></div><b>" + PR.t("放開就匯入") + "</b><span>" + PR.t("可以一次放好幾份 PDF") + "</span></div>");
      document.body.append(dz);
      dz.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; over = Date.now(); });
      dz.addEventListener("dragleave", (e) => { if (!e.relatedTarget) hide(); });
      dz.addEventListener("drop", (e) => { e.preventDefault(); const fs = Array.from(e.dataTransfer.files || []); hide(); take(fs); });
      dz.addEventListener("click", hide);
      void dz.offsetWidth;
    }
    over = Date.now();
    dz.classList.add("on");
    const watch = setInterval(() => { if (!dz.classList.contains("on")) clearInterval(watch); else if (Date.now() - over > 1600) { clearInterval(watch); hide(); } }, 400);  // 拖到視窗外面放掉：收不到事件，自己收
  }
  const hide = () => { if (dz) dz.classList.remove("on"); };
  function take(files) {
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (!pdfs.length) return PR.toast(PR.t("只支持 PDF 文件"));
    PR.toast('<span class="spin"></span> ' + PR.t("正在匯入 {n} 份…", { n: pdfs.length }), null, 60000);
    let n = 0;
    const t = setInterval(async () => {
      const w = S.lib(), P = w && w.PR;
      if (!(P && P.importFiles && P.lib && P.token)) { if (++n > 80) clearInterval(t); return; }
      clearInterval(t);
      const r = await P.importFiles(pdfs, true);
      if (!r || !r.last) return PR.toast(PR.t("沒匯入成功：{msg}", { msg: PR.esc((r && r.error) || "") }));
      PR.toast(PR.t("已匯入 {n} 份", { n: r.count }), { label: PR.t("打開"), fn: () => S.open("/read/" + r.last, "") }, 9000);
      const lib = PR.$("#tabs .tab.lib");
      if (PR.burst && lib) PR.burst(lib);
    }, 60);
  }
  PR.fileDragHint = show;
  const pdfIn = (e) => Array.from((e.dataTransfer && e.dataTransfer.items) || []).some((i) => i.kind === "file" && i.type === "application/pdf");
  document.addEventListener("dragenter", (e) => { if (pdfIn(e) && !(dz && dz.classList.contains("on")) && !(e.target.closest && e.target.closest("#dock"))) show(); });
  document.addEventListener("dragover", (e) => { if (pdfIn(e)) e.preventDefault(); });
})(window.PR);
