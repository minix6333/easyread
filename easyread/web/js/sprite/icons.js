/* 桌面精靈的圖示：一張圖集（img/sprite-icons.webp），造型和打光在 scripts/sprite_icons/，改了跑 scripts/gen_sprite_icons.cjs。
     PR.spIcon("translate") → 一個 <i class="si">（背景就是圖集的那一格，大小跟著 CSS 的 width）
     PR.spAt("translate") → 第幾格（工具選單的星球用，js/sprite/stage.js） */
(function (PR) {
  "use strict";
  const N = "translate explain word syntax sum polish write reply short formal check ask shot say find sheet card timer history gear pin x ok plus copy swap stop send more look hide home trash again globe inbox ocr tex table wide wand menu quit play pause".split(" ");  /* 圖集 */
  const COLS = 8, ROWS = Math.ceil(N.length / COLS), at = (n) => Math.max(0, N.indexOf(n)), pos = (i, n) => (n > 1 ? ((i / (n - 1)) * 100).toFixed(3) + "%" : "0");
  PR.spIcons = N; PR.spAt = (n) => (N.includes(n) ? at(n) : at("wand")); PR.spGrid = [COLS, ROWS];
  PR.spIcon = (n, c) => { const i = PR.spAt(n); return '<i class="si' + (c ? " " + c : "") + '" data-i="' + (N[i] || "") + '" aria-hidden="true" style="background-size:' + COLS * 100 + "% " + ROWS * 100 + "%;background-position:" + pos(i % COLS, COLS) + " " + pos(Math.floor(i / COLS), ROWS) + '"></i>'; };
})(window.PR = window.PR || {});
