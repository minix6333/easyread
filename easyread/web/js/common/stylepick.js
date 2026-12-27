/* 換風格：主題的預覽卡（設定 → 外觀用），和分頁列右邊那顆圓鈕打開的小面板——流體六款、深淺、流動、字型，點了就換，面板留著可以一直試。 */
(function (PR) {
  "use strict";
  /* 預覽卡：一個小視窗——背景、側欄的幾條線、一張紙（標題、兩行字、一顆強調色的鈕），全部用那個主題自己的顏色（.sk-scope，css/themes.css、css/flux.css） */
  PR.skinCard = function (id, name, k) {
    const sid = id || "graphite", on = (k.skin || "") === id;
    const vars = id === "custom" ? ' style="' + PR.esc(PR.customSkin(k.skinCustom)) + '"' : "";
    return '<button type="button" class="skin-card' + (on ? " on" : "") + '" data-skin-pick="' + id + '" aria-pressed="' + on + '">' +
      '<span class="sk-scope sk-prev" data-skin="' + sid + '"' + vars + '><i class="sk-side"><b></b><b></b><b></b></i><i class="sk-paper"><b></b><em></em><em></em><u></u></i></span>' +
      '<span class="sk-name">' + PR.esc(name) + "</span></button>";
  };
  const seg = (attr, list, now) => '<div class="seg">' + list.map(([v, l]) => '<button type="button" ' + attr + '="' + v + '"' + (v === now ? ' class="on"' : "") + ">" + l + "</button>").join("") + "</div>";
  PR.themeSeg = () => { const t = PR.sharedPrefs().theme; return seg("data-look-theme", [["auto", PR.t("跟随系统")], ["light", PR.t("浅色")], ["dark", PR.t("深色")]], t === "dark" || t === "light" ? t : "auto"); };
  PR.flowSeg = () => seg("data-look-flow", [["react", PR.t("有動作才流")], ["live", PR.t("一直流")], ["still", PR.t("靜止")]], PR.look().flow);
  PR.fontSeg = () => seg("data-look-font", [["tech", "Geist＋Plex"], ["system", PR.t("系統")]], PR.look().uifont);  // i18n-ok 字型的名字
  /* 三個分段控制的處理：點到了就換、回傳 true（設定和小面板共用） */
  PR.lookPick = function (e) {
    const b = e.target.closest("[data-look-theme], [data-look-flow], [data-look-font]");
    if (!b) return false;
    const d = b.dataset;
    if (d.lookTheme) PR.setTheme(d.lookTheme);
    else if (d.lookFlow) PR.setLook("flow", d.lookFlow);
    else PR.setLook("uifont", d.lookFont);
    b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    return true;
  };

  let pop = null, from = null;
  function paint() {
    const k = PR.look(), row = (l, body) => '<div class="sp-row"><span>' + l + "</span>" + body + "</div>";
    pop.innerHTML = '<div class="sp-grid">' + PR.FLUX.map(([id, name]) => PR.skinCard(id, name, k)).join("") + "</div>" +
      row(PR.t("深淺色"), PR.themeSeg()) + row(PR.t("流動"), PR.flowSeg()) + row(PR.t("字型"), PR.fontSeg()) +
      '<div class="sp-foot"><button class="linkish" data-sp="plain">' + PR.t("原色") + '</button><span class="grow"></span><button class="linkish" data-sp="more">' + PR.t("更多主題…") + "</button></div>";
    pop.querySelector('[data-sp="plain"]').classList.toggle("on", !k.skin);
  }
  function close() { if (pop && pop.classList.contains("open")) { pop.classList.remove("open"); if (from) from.classList.remove("on"); } }
  PR.stylePicker = function (anchor, more) {
    if (!pop) {
      pop = PR.el("div", { id: "stylepop", class: "menu", role: "dialog", "aria-label": PR.t("換風格") });
      document.body.append(pop);
      pop.addEventListener("click", (e) => {
        const sk = e.target.closest("[data-skin-pick]");
        if (sk) { PR.setSkin(sk.dataset.skinPick); return paint(); }
        if (PR.lookPick(e)) return;
        const b = e.target.closest("[data-sp]");
        if (!b) return;
        if (b.dataset.sp === "plain") { PR.setSkin(""); return paint(); }
        close();
        if (more) more();
      });
      document.addEventListener("mousedown", (e) => { if (!e.target.closest("#stylepop, [data-act=style]")) close(); }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop.classList.contains("open")) { e.stopPropagation(); close(); } }, true);
      window.addEventListener("blur", () => setTimeout(() => { if (!document.hasFocus() || (document.activeElement && document.activeElement.tagName === "IFRAME")) close(); }, 0));  // 點進下面的文件：焦點到 iframe 裡，外殼收不到那一下
    }
    if (pop.classList.contains("open")) return close();
    from = anchor;
    paint();
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 7 + "px";
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth + 34)) + "px";
    PR.growFrom(pop, r);
    pop.classList.add("open");
    anchor.classList.add("on");
    window.focus();
  };
  PR.closeStyle = close;
})(window.PR);
