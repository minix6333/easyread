/* 風格面板（分頁列右邊那顆圓鈕、⌘K、設定 → 外觀都用這一份）。第五輪重做：點什麼整個 App 當場就換，面板留著可以一直試。
   - 成套：場景＋材質＋邊角＋字＋紙紋配好的，一次換一整套；自己調好的可以存起來，也可以擲骰子；
   - 場景：會流動的底圖，滑過去那一張就在小卡裡流；微調可以轉色相、調濃淡明暗、拉近拉遠；
   - 材質、邊角、紙紋、字：各自的磚就畫成選了之後的樣子；
   - 深淺：淺、深、跟系統、照時間；白天和晚上可以各用一款。
   值都存在 util.js 的 LOOK（PR.setLook），樣子在 css/looks.css。 */
(function (PR) {
  "use strict";
  const t = PR.t, esc = PR.esc;
  /* 預覽卡：一個小視窗——背景、側欄的幾條線、一張紙（標題、兩行字、一顆強調色的鈕），全部用那個主題自己的顏色（.sk-scope，css/themes.css、css/flux.css） */
  PR.skinCard = function (id, name, k) {
    const sid = id || "graphite", on = (k.skin || "") === id;
    const vars = id === "custom" ? ' style="' + esc(PR.customSkin(k.skinCustom)) + '"' : "";
    return '<button type="button" class="skin-card' + (on ? " on" : "") + '" data-skin-pick="' + id + '" aria-pressed="' + on + '">' +
      '<span class="sk-scope sk-prev" data-skin="' + sid + '"' + vars + '><i class="sk-side"><b></b><b></b><b></b></i><i class="sk-paper"><b></b><em></em><em></em><u></u></i></span>' +
      '<span class="sk-name">' + esc(name) + "</span></button>";
  };
  const seg = (attr, list, now) => '<div class="seg">' + list.map(([v, l]) => '<button type="button" ' + attr + '="' + v + '"' + (v === now ? ' class="on"' : "") + ">" + l + "</button>").join("") + "</div>";
  const theme = () => { const v = PR.sharedPrefs().theme; return ["dark", "light", "clock"].includes(v) ? v : "auto"; };
  PR.themeSeg = () => seg("data-look-theme", [["light", t("浅色")], ["dark", t("深色")], ["auto", t("跟随系统")], ["clock", t("照時間")]], theme());
  PR.flowSeg = () => seg("data-look-flow", [["react", t("有動作才流")], ["live", t("一直流")], ["still", t("靜止")]], PR.look().flow);
  PR.fontSeg = () => seg("data-look-font", PR.UIFONTS, PR.look().uifont);

  /* ---------- 成套 ---------- */
  PR.LOOKSETS = [
    { id: "chrome", name: t("鉻"), skin: "flux-metal", surface: "glass", corner: "squircle", uifont: "tech", tex: "none" },
    { id: "prism", name: t("稜鏡"), skin: "flux-reed", surface: "glass", corner: "crisp", uifont: "tech", tex: "none" },
    { id: "pearl", name: t("珍珠"), skin: "flux-pearl", surface: "clear", corner: "round", uifont: "round", tex: "none" },
    { id: "study", name: t("墨房"), skin: "flux-ink", surface: "solid", corner: "squircle", uifont: "serif", tex: "laid" },
    { id: "string", name: t("絲弦"), skin: "flux-threads", surface: "line", corner: "crisp", uifont: "tech", tex: "none" },
    { id: "pool", name: t("泳池"), skin: "flux-caustic", surface: "clear", corner: "squircle", uifont: "round", tex: "none" },
    { id: "dusk", name: t("暮色"), skin: "flux-dawn", surface: "glass", corner: "round", uifont: "serif", tex: "grain" },
    { id: "survey", name: t("測繪"), skin: "flux-contour", surface: "line", corner: "cut", uifont: "tech", tex: "none" },
    { id: "stage", name: t("舞台"), skin: "flux-rays", surface: "solid", corner: "crisp", uifont: "tech", tex: "none" },
    { id: "night", name: t("夜航"), skin: "flux-spectrum", surface: "clear", corner: "cut", uifont: "tech", tex: "none" },
    { id: "north", name: t("北方"), skin: "flux-aurora", surface: "glass", corner: "round", uifont: "round", tex: "linen" },
    { id: "ember", name: t("爐邊"), skin: "flux-ember", surface: "solid", corner: "squircle", uifont: "serif", tex: "grain" },
  ];
  const KEYS = ["surface", "corner", "uifont", "tex"];
  const same = (s, k) => (k.skin === s.skin) && KEYS.every((x) => k[x] === s[x]) && JSON.stringify(k.tune) === JSON.stringify(Object.assign({}, PR.TUNE0, s.tune || {}));
  /* 一次換好幾樣：都寫好再一起淡過去 */
  PR.applySet = function (s) {
    const p = PR.sharedPrefs(), dark = PR.isDark(p.theme);
    for (const k of KEYS) if (s[k]) PR.setLook(k, s[k], { apply: false });
    PR.setLook("tune", s.tune || PR.TUNE0, { apply: false });
    PR.setLook("accent", s.accent || "violet", { apply: false });
    if (p.backdrop !== "auto") PR.setLook("backdrop", "auto", { apply: false });
    PR.setLook(p.pair ? (dark ? "skinD" : "skinL") : "skin", s.skin, { apply: false });
    PR.lookTransition(PR.applyLook);
  };
  const snap = () => { const k = PR.look(), o = { skin: k.skin, accent: k.accent, tune: k.tune }; KEYS.forEach((x) => (o[x] = k[x])); return o; };
  function dice() {
    const r = (xs) => xs[Math.floor(Math.random() * xs.length)], now = PR.look().skin, sc = r(PR.FLUX.filter((x) => x[0] !== now))[0];
    PR.applySet({ skin: sc, surface: r(["glass", "glass", "clear", "solid", "line"]), corner: r(["squircle", "squircle", "round", "crisp", "cut"]), uifont: r(["tech", "tech", "serif", "round"]), tex: r(["none", "none", "grain", "linen", "laid"]), tune: Object.assign({}, PR.TUNE0, { h: r([0, 0, -30, 25, 60, -60, 140]), s: r([100, 100, 80, 120]), z: r([100, 100, 75, 130]) }) });
  }

  /* ---------- 面板的內容（設定 → 外觀也用） ---------- */
  const nameOf = (id) => (PR.FLUX.concat(PR.SKINS).find((x) => x[0] === id) || ["", ""])[1];
  const setCard = (s, k, mine) => '<button type="button" class="sc' + (same(s, k) ? " on" : "") + '" data-set="' + (mine != null ? "m" + mine : s.id) + '"><span class="sc-p sk-scope" data-skin="' + esc(s.skin || "graphite") + '" data-s="' + s.surface + '" data-c="' + s.corner + '" data-f="' + s.uifont + '"><i class="sc-w"><b>' + t("永") + "a</b><em></em><em></em><u></u></i><i class=\"sc-w b\"></i></span><span class=\"sc-n\">" + esc(s.name) + "</span>" + (mine != null ? '<i class="sc-x" data-unset="' + mine + '" title="' + t("拿掉") + '">' + PR.icon("x", "sm") + "</i>" : "") + "</button>";
  const thumbs = (k) => '<div class="scs">' + PR.FLUX.map(([id, name]) => '<button type="button" class="scn' + (k.skin === id ? " on" : "") + '" data-skin-pick="' + id + '"><span class="sk-scope" data-skin="' + id + '"></span><em>' + esc(name) + "</em></button>").join("") + "</div>";
  const slide = (key, l, min, max, v, cls) => '<label class="tu"><span>' + l + '</span><input type="range" class="look-range ' + (cls || "") + '" data-tune="' + key + '" min="' + min + '" max="' + max + '" value="' + v + '" style="--p:' + Math.round((v - min) / (max - min) * 100) + "%;--h:" + ((v + 360) % 360) + '"><b>' + (key === "h" ? v + "°" : v) + "</b></label>";
  const tiles = (attr, list, now, face) => '<div class="lk-g">' + list.map(([v, l]) => '<button type="button" data-lk="' + attr + '" data-v="' + v + '" class="' + (now === v ? "on" : "") + '">' + face(v) + "<em>" + l + "</em></button>").join("") + "</div>";
  /* 強調色：一排液珠 */
  PR.accentPick = (k) => '<div class="acs">' + PR.ACCENTS.map(([v, name]) => '<button type="button" class="ac-s' + (k.accent === v ? " on" : "") + '" data-accent-pick="' + v + '" aria-pressed="' + (k.accent === v) + '"><i></i><em>' + esc(name) + "</em></button>").join("") + "</div>";
  const sec = (id, title, body, extra) => '<section class="lk-s s-' + id + '"><h4>' + title + (extra || "") + "</h4>" + body + "</section>";
  PR.styleBody = function () {
    const k = PR.look(), p = PR.sharedPrefs(), mine = Array.isArray(p.looks) ? p.looks : [], u = k.tune, flux = /^flux-/.test(k.skin), dark = PR.isDark(p.theme), tuned = Object.keys(PR.TUNE0).some((x) => u[x] !== PR.TUNE0[x]);
    return sec("set", t("成套"), '<div class="scg">' + PR.LOOKSETS.map((s) => setCard(s, k)).join("") + "</div>" + (mine.length ? '<div class="scg mine">' + mine.map((s, i) => setCard(s, k, i)).join("") + "</div>" : ""),
      '<span class="grow"></span><button type="button" data-ld="save" title="' + t("把現在的樣子存起來") + '">' + PR.icon("download", "sm") + '</button><button type="button" data-ld="dice" title="' + t("擲骰子，隨機配一套") + '">' + PR.icon("l-dice-5", "sm") + "</button>") +
      sec("scene", t("場景"), thumbs(k)) +
      sec("acc", t("強調色"), PR.accentPick(k)) +
      (flux ? sec("tune", t("微調"), '<div class="tus">' + slide("h", t("色相"), -180, 180, u.h, "hue") + slide("s", t("濃淡"), 0, 180, u.s) + slide("b", t("明暗"), 60, 130, u.b) + slide("z", t("遠近"), 55, 190, u.z) + slide("g", t("顆粒"), 0, 260, u.g) + slide("v", t("快慢"), 25, 250, u.v) + "</div>", tuned ? '<span class="grow"></span><button type="button" data-ld="untune" title="' + t("回到原來的樣子") + '">' + PR.icon("restore", "sm") + "</button>" : "") : "") +
      sec("mat", t("材質"), tiles("surface", PR.SURFACES, k.surface, (v) => '<i class="f-mat ' + v + '"><u></u></i>')) +
      sec("cor", t("邊角"), tiles("corner", PR.CORNERS, k.corner, (v) => '<i class="f-cor ' + v + '"></i>')) +
      sec("font", t("字"), tiles("uifont", PR.UIFONTS, k.uifont, (v) => '<i class="f-ft ' + v + '">' + t("永") + "Aa</i>")) +
      sec("tex", t("紙紋"), tiles("tex", PR.TEXES, k.tex, (v) => '<i class="f-tx" data-tx="' + v + '"></i>')) +
      sec("day", t("深淺"), PR.themeSeg() + '<label class="lk-r"><span>' + t("白天和晚上各用一款") + (k.pair ? "<small>" + t("白天：{a}　晚上：{b}", { a: esc(nameOf(k.skinL == null ? p.skin || "" : k.skinL)), b: esc(nameOf(k.skinD == null ? p.skin || "" : k.skinD)) }) + "</small>" : "") + '</span><input type="checkbox" class="switch" data-ld="pair"' + (k.pair ? " checked" : "") + "></label>" + (k.pair ? '<p class="lk-h">' + (dark ? t("現在是晚上這一款") : t("現在是白天這一款")) + "</p>" : "")) +
      (flux ? sec("flow", t("流動"), PR.flowSeg()) : "");
  };
  /* 點、拉、打開關：面板和設定共用。做了就回傳 true（呼叫的人重畫） */
  PR.styleClick = async function (e) {
    const s = e.target.closest("[data-set]"), x = e.target.closest("[data-unset]"), k = e.target.closest("[data-skin-pick]"), l = e.target.closest("[data-lk]"), a = e.target.closest("[data-accent-pick]"), d = e.target.closest("[data-ld]"), p = PR.sharedPrefs(), mine = Array.isArray(p.looks) ? p.looks : [];
    if (x) { e.stopPropagation(); PR.setLook("looks", mine.filter((_, i) => i !== +x.dataset.unset)); return true; }
    if (s) { const id = s.dataset.set, set = /^m\d+$/.test(id) ? mine[+id.slice(1)] : PR.LOOKSETS.find((q) => q.id === id); if (set) PR.applySet(set); return true; }
    if (k) { PR.setSkin(k.dataset.skinPick); return true; }
    if (l) { PR.setLook(l.dataset.lk, l.dataset.v, { animate: true }); return true; }
    if (a) { PR.setLook("accent", a.dataset.accentPick, { animate: true }); return true; }
    if (PR.lookPick(e)) return true;
    if (!d || d.tagName === "INPUT") return false;
    if (d.dataset.ld === "dice") { dice(); if (PR.burst) PR.burst(d.getBoundingClientRect(), { n: 10 }); return true; }
    if (d.dataset.ld === "untune") { PR.setLook("tune", PR.TUNE0); return true; }
    if (d.dataset.ld === "save") {
      const name = await PR.promptText({ title: t("給這個風格取個名字"), value: nameOf(PR.look().skin), ok: t("存起來"), at: d, max: 12 });
      if (name) PR.setLook("looks", mine.concat(Object.assign({ name }, snap())).slice(-24));
      return !!name;
    }
    return false;
  };
  PR.styleInput = function (e) {
    const r = e.target.closest("input[data-tune]"), sw = e.target.closest('[data-ld="pair"]');
    if (r) {
      const v = +r.value, min = +r.min, max = +r.max;
      r.style.setProperty("--p", Math.round((v - min) / (max - min) * 100) + "%"); r.style.setProperty("--h", (v + 360) % 360);
      r.nextElementSibling.textContent = r.dataset.tune === "h" ? v + "°" : v;
      PR.setLook("tune", Object.assign({}, PR.look().tune, { [r.dataset.tune]: v }));
      return false;
    }
    if (sw && e.type === "change") {  // 打開：現在這一邊就是現在這一款；另一邊用上次記的，沒有就先一樣
      const p = PR.sharedPrefs(), now = PR.look().skin;
      const mine = PR.isDark(p.theme) ? "skinD" : "skinL", other = mine === "skinD" ? "skinL" : "skinD";
      if (sw.checked) { PR.setLook(mine, now, { apply: false }); if (p[other] == null) PR.setLook(other, now, { apply: false }); PR.setLook("pair", true, { animate: true }); } else { PR.setLook("skin", now, { apply: false }); PR.setLook("pair", false, { animate: true }); }
      return true;
    }
    return false;
  };
  /* 三個分段控制（深淺、流動、字）：點到了就換、回傳 true */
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

  /* 滑過哪一張場景，那一張就在小卡裡流：全部共用一張小畫布，離開就拿掉 */
  let cv = null, live = null, on = null, wait = 0;
  const flux = () => { try { return window.FoliFlux || (window.parent !== window && window.parent.FoliFlux) || null; } catch (e) { return null; } };  // 著色器在外殼那一頁（設定開在文獻庫那一格裡）
  document.addEventListener("pointerover", (e) => {
    const c = e.target.closest && e.target.closest(".scn, .sc"), box = c && c.querySelector(".sk-scope");
    if (box === on) return;
    clearTimeout(wait);
    if (on) { on = null; if (live) live.stop(); if (cv) cv.remove(); }
    if (!box || !/^flux-/.test(box.dataset.skin) || !flux() || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    on = box;
    wait = setTimeout(() => {
      if (on !== box || !box.isConnected) return;
      if (!cv) { cv = document.createElement("canvas"); cv.className = "sc-cv"; live = flux().live(cv); }
      if (!live) return;
      cv.width = Math.round(box.offsetWidth * 1.6); cv.height = Math.round(box.offsetHeight * 1.6);
      box.prepend(cv);
      live.show(box.dataset.skin.slice(5), document.documentElement.dataset.theme === "dark", null);
    }, 90);
  }, { passive: true });

  /* ---------- 面板 ---------- */
  let pop = null, from = null;
  function paint() {
    const y = pop.querySelector(".lk-b") ? pop.querySelector(".lk-b").scrollTop : 0;
    pop.innerHTML = '<header class="lk-hd"><h3>' + t("風格") + '</h3><span class="grow"></span><button type="button" class="btn icon" data-sp="more" title="' + t("更多：背景圖、強調色、靜態主題") + '">' + PR.icon("sliders", "sm") + '</button><button type="button" class="btn icon" data-sp="x" title="' + t("关闭") + '">' + PR.icon("x", "sm") + '</button></header><div class="lk-b">' + PR.styleBody() + "</div>";
    pop.querySelector(".lk-b").scrollTop = y;
  }
  function close() { if (pop && pop.classList.contains("open")) { pop.classList.remove("open"); if (from) from.classList.remove("on"); if (live) live.stop(); } }
  PR.stylePicker = function (anchor, more) {
    if (!pop) {
      pop = PR.el("div", { id: "stylepop", role: "dialog", "aria-label": t("換風格") });
      document.body.append(pop);
      pop.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-sp]");
        if (b) { close(); if (b.dataset.sp === "more" && pop._more) pop._more(); return; }
        if (await PR.styleClick(e)) paint();
      });
      pop.addEventListener("input", (e) => PR.styleInput(e));
      pop.addEventListener("change", (e) => { if (PR.styleInput(e)) paint(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop.classList.contains("open") && !document.querySelector(".confirm.open")) { e.stopPropagation(); close(); } }, true);
      new MutationObserver(() => { if (pop.classList.contains("open") && !pop.matches(":active")) paint(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });  // 別的地方換了：選中的跟上
    }
    pop._more = more;
    if (pop.classList.contains("open")) return close();
    from = anchor || null;
    paint();
    void pop.offsetWidth;
    pop.classList.add("open");
    if (from) from.classList.add("on");
    window.focus();
  };
  PR.closeStyle = close;
})(window.PR);
