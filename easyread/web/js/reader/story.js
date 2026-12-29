/* 講到哪了：透視過的論文，頂欄左邊有一小條故事線——問題、以前的路、關鍵想法、怎麼做、證據、限制——讀到第幾頁，就亮在哪一段；
   滑過去看整條，點了跳過去。還有頂欄的「透視」按鈕（js/common/xray.js）。
   PR.beatAt 是純函式（tests/test_story.cjs）。 */
(function (PR) {
  "use strict";
  /* beats：[{p}]（照頁碼排好）；現在第 n 頁 → 第幾段（-1：還沒開始） */
  PR.beatAt = (beats, n) => { let k = -1; beats.forEach((b, i) => { if (b.p <= n) k = i; }); return k; };
  if (!PR.$) return;
  const S = PR.state, box = PR.$("#story"), btn = PR.$('[data-act="xray"]'), esc = PR.esc;
  if (!box || !btn || !PR.openXray) return;
  let beats = [], at = -2;
  PR.xrayHere = (tab) => PR.openXray({ doc: PR.pid, title: PR.titles((S.paper || {}).meta || {}).main, tab });
  btn.innerHTML = PR.icon("xray"); btn.addEventListener("click", (e) => { e.stopPropagation(); PR.xrayHere(); });
  const now = () => (PR.pdfMain && PR.pdfMain() ? PR.pdfPage() : (((S.layout || {})[PR.readingBlock && PR.readingBlock()] || {}).page || (PR.pdfPage && PR.pdfPage()) || 1));
  function draw() {
    if (!beats.length) { box.hidden = true; return; }
    const k = PR.beatAt(beats, now()); if (k === at && !box.hidden) return; at = k; box.hidden = false;
    const b = beats[Math.max(0, k)], cls = (i) => (i === k ? "on" : i < k ? "was" : "");
    box.innerHTML = '<button type="button" aria-label="' + PR.t("講到哪了") + '"><span class="dt">' + beats.map((_, i) => '<i class="' + cls(i) + '"></i>').join("") + "</span><b>" + esc(b.t) + "</b><span>" + PR.md(b.s) + '</span></button><div class="sy">' + beats.map((x, i) => '<button type="button" class="' + cls(i) + '" data-sy="' + x.p + '"><i></i><b>' + esc(x.t) + "</b><em>p." + x.p + "</em><span>" + PR.md(x.s) + "</span></button>").join("") + "</div>";
  }
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-sy]"); if (b) { if (PR.rememberPdfSpot) PR.rememberPdfSpot(); PR.goToPage(+b.dataset.sy); b.blur(); } });
  const load = (d) => { beats = (d && d.see && d.see.beats) || []; at = -2; draw(); };
  PR.on("xray-data", (x) => { if (x.doc === PR.pid && x.tab === "see") load({ see: x.d }); });
  let t = 0; const later = () => { if (!t && beats.length) t = setTimeout(() => { t = 0; draw(); }, 220); };
  addEventListener("scroll", later, { passive: true, capture: true });
  const begin = () => { if (PR.store.mode !== "server") return; btn.hidden = false; PR.api("/api/p/" + PR.pid + "/xray").then(load, () => {}); };
  if (PR.pid && S.paper) setTimeout(begin, 700); else { const w = setInterval(() => { if (S.paper) { clearInterval(w); setTimeout(begin, 700); } }, 300); }
})(window.PR);
