/* 文獻庫側欄的「複習」那一格：數字是今天到期幾張；點了把所有到期的卡拿出來複習一輪（common/review.js）。
   卡片在閱讀頁做（筆記面板的「複習卡」，reader/cards.js）；這裡只是跨文件一起複習的入口。 */
(function (PR) {
  "use strict";
  const L = PR.lib;
  let info = null, busy = false;
  /* 視窗一拿到焦點就會來問一次，剛打開時同時有好幾處在問：一秒半內的都用同一次的結果。force：剛複習完、剛做了卡，一定重讀 */
  let last = null, at = 0;
  L.loadCards = function (force) {
    if (!force && last && Date.now() - at < 1500) return last;
    at = Date.now();
    return (last = PR.api("/api/cards").then((d) => {
      const changed = !info || info.cards !== d.cards || info.due !== d.due;
      info = d;
      if (changed && PR.renderSide) PR.renderSide();
      return d;
    }, () => null));
  };
  L.sideReviewHtml = function () {
    const n = info ? info.cards : 0;
    return '<button type="button" class="srow nav" data-review title="' + PR.esc(n ? PR.t("複習（{n} 張）", { n }) : PR.t("複習")) + '">' + PR.icon("l-brain") + (info && info.due ? '<span class="n due">' + info.due + "</span>" : "") + "</button>";
  };
  document.addEventListener("click", async (e) => {  // 側欄的那一列、「今天」的那一塊都是
    if (!e.target.closest("[data-review]") || busy) return;
    busy = true;
    try {
      const d = await PR.api("/api/cards/queue");
      if (!(d.cards || []).length) PR.toast(info && info.cards ? PR.t("今日沒有到期卡片") : PR.t("目前沒有複習卡"));
      else PR.review.open(d.cards, { title: PR.t("複習"), onDone: () => L.loadCards(true) });
    } catch (err) { PR.toast(PR.esc(err.message)); }
    busy = false;
  });
  // 在閱讀頁複習、做了卡回來：數字跟上
  window.addEventListener("focus", () => L.loadCards());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) L.loadCards(); });
  L.loadCards();
})(window.PR);
