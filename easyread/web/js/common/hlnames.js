/* 畫線顏色的意思：八種顏色各取一個名字（黃＝重點、藍＝定義…），之後滑到色點、篩選、問 AI（「我標定義的那些…」）都用這個名字。
   在任何一顆色點上按右鍵就能改；「設定 → 外觀」裡一次看全部。存在 prefs.json 的 ui.hl_names，兩台各自記。 */
(function (PR) {
  "use strict";
  if (!PR.HL_COLORS) return;
  const BASE = Object.fromEntries(PR.HL_COLORS.map(([c, n]) => [c, n])), KEY = "easyread-hl-names";
  let names = PR.ls.get(KEY, null) || {};
  PR.hlBase = (c) => BASE[c] || c;
  PR.hlMeaning = (c) => names[c] || "";
  function paint() { PR.HL_COLORS.forEach((x) => { x[1] = names[x[0]] ? names[x[0]] + "（" + BASE[x[0]] + "）" : BASE[x[0]]; }); PR.emit && PR.emit("hl-names"); }  // 用到名字的地方（色點的提示、篩選）都直接讀 HL_COLORS  // i18n-ok 標點
  PR.setHlName = function (c, name) {
    names = Object.assign({}, names, { [c]: String(name || "").trim().slice(0, 12) });
    if (!names[c]) names[c] = "";
    PR.ls.set(KEY, names);
    PR.savePrefs("ui", { hl_names: names });
    paint();
  };
  PR.useHlNames = function (n) { if (n && typeof n === "object") { names = n; PR.ls.set(KEY, n); paint(); } };
  paint();
  if (location.protocol !== "file:" && PR.api) setTimeout(() => PR.api("/api/prefs").then((p) => PR.useHlNames(((p || {}).ui || {}).hl_names), () => {}), 600);
  document.addEventListener("change", (e) => { const c = e.target.dataset && e.target.dataset.hlInput; if (c) PR.setHlName(c, e.target.value); });
  PR.hlNamesHtml = () => '<div class="hln">' + PR.HL_COLORS.map(([c]) => '<label class="c-' + c + '"><i></i><input data-hl-input="' + c + '" maxlength="12" value="' + PR.esc(names[c] || "") + '" placeholder="' + PR.esc(BASE[c]) + '"></label>').join("") + "</div>";
  document.addEventListener("contextmenu", async (e) => {
    const d = e.target.closest && e.target.closest(".dots [data-color], .dots [data-c], [data-hl-name]");
    const c = d && (d.dataset.color || d.dataset.hlName || d.dataset.c);
    if (!c || !BASE[c]) return;
    e.preventDefault(); e.stopPropagation();
    const name = await PR.promptText({ title: PR.t("{color}的畫線代表什麼？", { color: BASE[c] }), value: names[c] || "", placeholder: PR.t("例如：定義、重點、看不懂"), ok: PR.t("好"), at: d, empty: true });
    if (name != null) { PR.setHlName(c, name); PR.toast(name ? PR.t("之後{color}就是「{name}」", { color: BASE[c], name: PR.esc(name) }) : PR.t("名字拿掉了"), null, 1800); }
  }, true);
})(window.PR);
