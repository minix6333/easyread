/* 外殼的兩個大動作（第四輪；樣子在 css/shellplus.css）：
   一、點封面打開文件：那張封面從卡片上飛起來、變成要讀的那一頁，落在它真正的位置上；關掉就飛回卡片。文件照樣馬上開始載，紙只是飛在上面——
      已經開著的分頁、並排、系統設了減少動態就直接換。最多一秒多，載不完也會自己收掉。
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
  /* ---------- 一、封面飛過去、關掉的飛回來（真的紙：common/paper3d.js） ---------- */
  let fly = null;  // { id（分頁）, path, h }
  const frameFor = (path) => PR.$$("#frames iframe").find((f) => { try { return f.contentWindow === S.frameOf(path); } catch (e) { return false; } });
  /* 那一格現在讀的那一頁在視窗的哪裡：{rect, im 那一頁的圖} */
  function pageIn(f) {
    try {
      const w = f.contentWindow, o = f.getBoundingClientRect(), n = w.PR.pdfPage ? w.PR.pdfPage() : 1, pg = w.PR.pdfMain && w.PR.pdfMain() && w.PR.pageNodes && w.PR.pageNodes()[n - 1], r = pg && pg.node.getBoundingClientRect();
      if (r && r.width > 60 && r.height > 60 && r.bottom > 40 && r.top < o.height) return { rect: { left: o.left + r.left, top: o.top + r.top, width: r.width, height: r.height }, im: pg.img && pg.img.complete && pg.img.naturalWidth ? pg.img : null };
    } catch (e) { /* 文章模式、還沒排好、剛好關掉 */ }
    return null;
  }
  PR.on("tab-opening", (m) => {
    if (fly) { fly.h.stop(); fly = null; }
    const h = m.hero;
    if (!h || !m.fresh || m.beside || still() || document.visibilityState === "hidden" || !(h.width > 30) || !PR.flight || !PR.flight.ok) return;
    const pane = PR.$(".pane.on, .pane.focus") || PR.$(".pane"), src = PR.$$("#frames iframe").find((f) => f.contentWindow === m.source);
    if (!pane || !src) return;
    const o = src.getBoundingClientRect(), p = pane.getBoundingClientRect(), from = { left: o.left + h.left, top: o.top + h.top, width: h.width, height: h.height };
    // 先飛到大概的位置（紙通常在正中間、從頂欄底下開始），等那一頁真的畫好了再對準、落下
    const wide = h.wide, w = wide ? Math.min(p.width * 0.9, (p.height - 90) * 1.6) : Math.min(p.width * 0.72, 860), to = { left: p.left + (p.width - w) / 2, top: p.top + (wide ? 56 : 14), width: w, height: w * (wide ? 0.6 : 1.3) };
    const f = PR.flight.fly({ img: h.src, from, to, ratio: 1.5, whole: true, push: 0.85, hold: 1300 });
    if (f) fly = { id: m.id, path: m.url.split(/[?#]/)[0], h: f };
  });
  PR.on("tab-revealed", (id) => {
    if (!fly || fly.id !== id) return;
    const f = fly;
    fly = null;
    const fr = frameFor(f.path), pg = fr && pageIn(fr);
    if (pg) f.h.to(pg.rect, pg.im); else f.h.stop();
  });
  /* 關掉：那一頁縮回文獻庫的那張卡片（看得到的話），不然收進分頁列。關的動作照樣馬上做完，紙只是飛在上面 */
  PR.on("tab-closing", (m) => {
    if (!m.shown || still() || !PR.flight || !PR.flight.ok) return;
    const pg = pageIn(m.frame), o = m.frame.getBoundingClientRect(), tab = PR.$('#tabs .tab[data-tab="' + m.id + '"]'), t = tab && tab.getBoundingClientRect(), rid = m.path.split("/").pop();
    const from = pg ? pg.rect : { left: o.left + o.width * 0.22, top: o.top + 60, width: o.width * 0.56, height: o.height * 0.8 };
    const h = PR.flight.fly(Object.assign({ from: { left: from.left, top: from.top, width: from.width, height: from.height }, ratio: Math.min(1.5, from.height / from.width), whole: !!(pg && pg.im), push: 0.5, max: 0.75, hold: 420, to: { left: from.left + from.width * 0.2, top: Math.max(o.top + 40, from.top + 30), width: from.width * 0.6, height: from.height * 0.6 } }, pg && pg.im ? { im: pg.im } : { text: m.title, title: true }));
    if (!h) return;
    setTimeout(() => {  // 換好畫面了：看文獻庫露出來沒有
      let to = null;
      try {
        const w = S.lib(), lf = w && w.frameElement;
        if (lf && !lf.classList.contains("hidden")) {
          const el = w.document.querySelector('.row[data-id="' + rid + '"] .cv, [data-note="' + rid + '"], .hc-a[data-id="' + rid + '"] .cv'), r = el && (w.PR.paperRect ? w.PR.paperRect(el) : el.getBoundingClientRect()), q = lf.getBoundingClientRect();
          if (r && r.width && r.bottom > 40 && r.top < q.height) to = { left: q.left + r.left, top: q.top + r.top, width: r.width, height: r.height };
        }
      } catch (e) { to = null; }
      if (!to && t) to = { left: t.left + t.width / 2 - 14, top: t.top + 4, width: 28, height: 22 };
      if (to) h.to(to); else h.stop();
    }, 40);
  });

  /* ---------- 二、把 PDF 拖進來 ---------- */
  let dz = null, over = 0;
  function show() {
    if (!dz) {
      dz = PR.el("div", { id: "dz" }, '<div class="dz-c"><div class="dz-r"><i style="--k:0"></i><i style="--k:1"></i><i style="--k:2"></i><span class="dz-p"><i></i><i></i><i></i>' + PR.icon("upload") + "</span></div><b>" + PR.t("放開以匯入") + "</b><span>" + PR.t("支援多個 PDF") + "</span></div>");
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
      if (!r || !r.last) return PR.toast(PR.t("匯入失敗：{msg}", { msg: PR.esc((r && r.error) || "") }));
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
