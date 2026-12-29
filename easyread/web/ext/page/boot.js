/* 擴充功能的閱讀頁最先跑的一小段：記下「這是在瀏覽器裡」（PR.xt），共用的程式看到就不做只有程式才有的事；
   背景（bg.js）說的話先收著，閱讀頁準備好了再一起處理。 */
(function () {
  "use strict";
  const PR = (window.PR = window.PR || {});
  PR.xt = { key: decodeURIComponent((location.pathname.match(/\/read\/([^/]+)/) || [])[1] || ""), queue: [], on: null, where: "" };
  document.documentElement.classList.add("is-web");
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", (e) => { const m = e.data; if (m && m.foli) (PR.xt.take ? PR.xt.take(m) : PR.xt.queue.push(m)); });
})();
