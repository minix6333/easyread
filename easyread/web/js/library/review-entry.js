/* 文獻庫側欄的「複習」那一格：數字是今天到期幾張；點了把所有到期的卡拿出來複習一輪（common/review.js）。
   卡片在閱讀頁做（筆記面板的「複習卡」，reader/cards.js）；這裡只是跨文件一起複習的入口。 */
(function (PR) {
  "use strict";
  const L = PR.lib;
  let info = null, busy = false;
  L.loadCards = function () {
    return PR.api("/api/cards").then((d) => {
      const changed = !info || info.cards !== d.cards || info.due !== d.due;
      info = d;
      if (changed && PR.renderSide) PR.renderSide();
    }, () => {});
  };
  L.sideReviewHtml = function () {
    const n = info ? info.cards : 0;
    return '<button type="button" class="srow nav" data-review title="' + PR.esc(n ? PR.t("把到期的複習卡拿出來考自己（{n} 張卡）", { n }) : PR.t("複習")) + '">' + PR.icon("l-brain") + '<span class="t">' + PR.t("複習") + "</span>" + (info && info.due ? '<span class="n due">' + info.due + "</span>" : "") + "</button>";
  };
  document.addEventListener("click", async (e) => {  // 側欄的那一列、「今天」的那一塊都是
    if (!e.target.closest("[data-review]") || busy) return;
    busy = true;
    try {
      const d = await PR.api("/api/cards/queue");
      if (!(d.cards || []).length) PR.toast(info && info.cards ? PR.t("今天沒有到期的卡") : PR.t("還沒有複習卡：在文件或筆記裡選一段字，就能做成卡"));
      else PR.review.open(d.cards, { title: PR.t("複習"), onDone: L.loadCards });
    } catch (err) { PR.toast(PR.esc(err.message)); }
    busy = false;
  });
  // 在閱讀頁複習、做了卡回來：數字跟上
  window.addEventListener("focus", () => L.loadCards());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) L.loadCards(); });
  L.loadCards();
})(window.PR);
