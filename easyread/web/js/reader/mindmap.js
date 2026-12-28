/* 閱讀頁的心智圖（U）：資料是 AI 做的（insight.py 的 map.json），畫圖、操作在 common/mind.js。
   點節點翻到講它的那一頁；「往下展開」請 AI 只把那一支再拆細；可以整張存進筆記（變成大綱，頁碼點得回來）。 */
(function (PR) {
  "use strict";
  if (!PR.openMindView || !PR.$(".pv-scroll")) return;
  const S = PR.state, title = () => { const m = (S.paper || {}).meta || {}; return m.short_zh || m.title_zh || m.title_en || ""; };
  const link = (p) => "[p." + p + "](/read/" + PR.pid + "#page=" + p + ")";
  PR.drawMindPreview = (el) => PR.mindPreview(el, (PR.insight().map || {}).root);
  PR.openMind = async function () {
    if (PR.mindOpen()) return PR.closeMind();
    await PR.loadInsight();
    const root = (PR.insight().map || {}).root;
    if (!root) { PR.openGuide("map"); if (!PR.insightBusy("map")) { const d = await PR.buildInsight("map"); if (d && d.root) PR.openMind(); } return; }
    PR.openMindView({
      root, title: title(), here: PR.pdfPage ? PR.pdfPage() : 0,
      thumb: (p) => PR.pageImg(p, 400),
      open: (n) => { if (PR.rememberPdfSpot) PR.rememberPdfSpot(); PR.goToPage(n.p); },
      ask: (n, path) => PR.chatAsk({ anchor: "", page: n.p || PR.pdfPage(), quote: "", draft: PR.t("「{t}」是什麼？它和「{up}」是什麼關係？", { t: n.t, up: path[path.length - 2] || path[0] }) }),
      more: async (n, path) => { const d = await PR.buildInsight("map", { op: "grow", path }); return d && d.root; },
      items: [
        { icon: "notes", label: PR.t("存成一份筆記"), fn: async (r) => { try { const n = await PR.api("/api/notes", { method: "POST", body: { title: title() + " " + PR.t("心智圖"), body: PR.mindMarkdown(r, link).replace(/^# [^\n]*\n+/, ""), papers: [PR.pid] } }); if (PR.notesChanged) PR.notesChanged(); PR.toast(PR.t("已存成獨立筆記"), { label: PR.t("打開"), fn: () => PR.navigate("/note/" + n.id) }, 7000); } catch (e) { PR.toast(PR.t("沒建成：{msg}", { msg: PR.esc(e.message) })); } } },
        { icon: "copy", label: PR.t("複製成大綱"), fn: (r) => { navigator.clipboard.writeText(PR.mindMarkdown(r)); PR.toast(PR.t("已复制"), null, 1200); } },
        { icon: "redo2", label: PR.t("整張重畫"), fn: async (r, close) => { close(); const d = await PR.buildInsight("map", { redo: true }); if (d && d.root) PR.openMind(); } },
      ],
    });
  };
})(window.PR);
