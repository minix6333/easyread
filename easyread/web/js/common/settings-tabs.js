/* 设置的另外幾页：外觀（主題、顏色、透明度）、阅读（排版、功能开关）、快捷键（总开关、改键）。 */
(function (PR) {
  "use strict";
  const T = PR.settingsTabs;

  /* ---------- 阅读 ---------- */
  /* 排版：和阅读页 Aa 面板是同一份设置，这里多一个“恢复默认” */
  function typeHtml(s) {
    if (!s.type) {
      // 只拿這一頁會改的那幾樣（排版＋打開時顯示什麼）。以前是把整份偏好都複製下來，按儲存時整份寫回去：
      // 對話框開著的時候在「外觀」換了主題，一按完成就被這份舊的蓋回去（還連帶把縮放、版面這些也倒回去）
      const cur = PR.ls.get("easyread-prefs", {}) || {};
      s.type = Object.assign({}, PR.TYPE_DEFAULTS);
      for (const k of Object.keys(PR.TYPE_DEFAULTS).concat(["mode", "lead", "noteView"])) if (cur[k] !== undefined) s.type[k] = cur[k];
    }
    const t = Object.assign({ view: s.type.mode === "bi" ? "both" : s.type.lead === "original" ? "original" : "translation" }, s.type), range = (a, b, step) => { const out = []; for (let v = a; v <= b + 1e-9; v += step) out.push([+v.toFixed(2), +v.toFixed(2)]); return out; };
    const sel = (key, label, list) => '<label class="field"><span>' + label + '</span><select class="input" data-type="' + key + '">' + PR.opt(list, t[key]) + "</select></label>";
    return '<h4 class="set-h">' + PR.t("排版") + '</h4><div class="settings-sec grid3">' +
      sel("fs", PR.t("字号"), range(13, 28, 1).map(([v]) => [v, PR.t("{n} px", { n: v })])) + sel("measure", PR.t("版心（每行字数）"), range(26, 50, 1).map(([v]) => [v, PR.t("{n} 字", { n: v })])) +
      sel("lh", PR.t("行距"), range(1.5, 2.4, 0.05)) + sel("font", PR.t("字体"), [["sans", PR.t("黑体")], ["round", PR.t("圓體")], ["serif", PR.t("宋体")]]) +
      sel("view", PR.t("打开时显示"), [["translation", PR.t("译文")], ["original", PR.t("原文")], ["both", PR.t("双语")]]) + sel("noteView", PR.t("頁面筆記"), [["flags", PR.t("標籤")], ["cards", PR.t("卡片")], ["dots", PR.t("圓點")]]) +
      '</div><div class="keys-foot" style="margin-top:4px"><span class="hint">' + PR.t("阅读时也能在右上角 Aa 里随手调。") + '</span><button class="btn sm" data-type-reset>' + PR.t("恢复默认排版") + "</button></div>";
  }
  /* ---------- 外觀 ---------- */
  /* 每一樣都是點了、拉了就套到畫面上並存起來（不用按儲存）；最上面一小塊是即時預覽：材質上的畫布、畫布上的一張紙、八色螢光筆。
     事件在 settings.js（對話框那一層）接：data-look-theme／data-accent-pick／data-paper-pick／data-look／data-glass-level／data-clear-level／data-look-reset */
  const HL_WORDS = ["Sampling", "off-policy", "on-policy", "SFT", "generalize", "forget", "rival", "baselines"];
  const HL_TEXT = ["", " turns ", " traces into ", " ones, so ", " can ", " better, ", " less, and ", " RL ", "."];
  function range(attr, min, max, step, val) {
    const pct = Math.round(((val - min) / (max - min)) * 100);
    return '<input type="range" class="look-range" ' + attr + ' min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" style="--p:' + pct + '%">';
  }
  /* 自訂主題：色調、濃淡、強調色三條滑桿（拉著就看得到） */
  function customHtml(k) {
    const c = k.skinCustom;
    const r = (key, min, max, val, cls) => '<input type="range" class="look-range ' + cls + '" data-skin-custom="' + key + '" min="' + min + '" max="' + max + '" step="1" value="' + val + '" style="--p:' + Math.round(((val - min) / (max - min)) * 100) + "%;--h:" + c.h + ";--a:" + c.a + '">';
    return '<div class="skin-custom">' +
      '<div class="look-row"><span>' + PR.t("色調") + "</span>" + r("h", 0, 360, c.h, "hue") + "</div>" +
      '<div class="look-row"><span>' + PR.t("濃淡") + "</span>" + r("c", 0, 100, c.c, "chroma") + "</div>" +
      '<div class="look-row"><span>' + PR.t("強調色") + "</span>" + r("a", 0, 360, c.a, "hue accent-hue") + "</div></div>";
  }
  T.look = {
    render(s) {
      const k = PR.look();
      const row = (label, body, cls) => '<div class="look-row' + (cls ? " " + cls : "") + '"><span>' + label + "</span>" + body + "</div>";
      return '<div class="look">' +
        '<div class="look-prev" aria-hidden="true"><div class="lp-canvas"><div class="lp-sheet"><div class="lp-top"><b>Finetuning with Sampling</b><i class="lp-ai">' + PR.icon("sparkle", "sm") + PR.t("問 AI") + "</i></div><p>" +
        HL_WORDS.map((w, i) => HL_TEXT[i] + '<mark class="hl c-' + PR.HL_COLORS[i][0] + '">' + w + "</mark>").join("") + HL_TEXT[8] + "</p></div></div></div>" +
        '<div class="lk-in">' + PR.styleBody() + "</div>" +
        '<h4 class="set-h">' + PR.t("靜態") + '</h4><div class="skin-grid" role="radiogroup" aria-label="' + PR.esc(PR.t("靜態")) + '">' + PR.SKINS.map(([id, name]) => PR.skinCard(id, name, k)).join("") + "</div>" +
        (k.skin === "custom" ? customHtml(k) : "") +
        '<div class="look-list">' +
        row(PR.t("背景"), '<div class="bds">' + PR.BACKDROPS.map(([v, name]) => '<button type="button" class="bdc bdc-' + v + (k.backdrop === v ? " on" : "") + '" data-backdrop-pick="' + v + '" title="' + name + '"></button>').join("") +
          (location.protocol === "file:" ? "" : (k.backdropV ? '<button type="button" class="bdc bdc-image' + (k.backdrop === "image" ? " on" : "") + '" data-backdrop-pick="image" title="' + PR.t("自選的圖片") + '" style="background-image:url(/backdrop-s.jpg?v=' + k.backdropV + ')"></button>' : "") +
            '<button type="button" class="bdc bdc-add" data-backdrop-add title="' + PR.t("挑一張圖片當背景…") + '">' + PR.icon("plus", "sm") + '</button><input type="file" accept="image/*" data-backdrop-file hidden>') + "</div>") +
        row(PR.t("強調色"), '<div class="swatches">' + PR.ACCENTS.map(([v, name]) => '<button type="button" class="sw sw-' + v + (k.accent === v ? " on" : "") + '" data-accent-pick="' + v + '" title="' + name + '"></button>').join("") + "</div>") +
        row(PR.t("紙張"), '<div class="papers">' + PR.PAPERS.map(([v, name]) => '<button type="button" class="pp pp-' + v + (k.paper === v ? " on" : "") + '" data-paper-pick="' + v + '" title="' + name + '">Aa</button>').join("") + "</div>") +
        row(PR.t("視窗染色"), range('data-look="tint"', 0, 100, 5, k.tint)) +
        (PR.setGlass ? row(PR.t("視窗透明"), range("data-clear-level", 0, 100, 5, PR.clearLevel()), "clear-field") + row(PR.t("玻璃折射"), range("data-glass-level", 0, 100, 5, PR.glassLevel())) : "") +
        row(PR.t("螢光筆濃度"), range('data-look="hl"', 50, 160, 5, k.hl)) +
        "</div>" + (PR.hlNamesHtml ? '<h4 class="set-h">' + PR.t("畫線顏色的意思") + "</h4>" + PR.hlNamesHtml() : "") + "</div>";  // 「恢復預設外觀」在對話框底下那一排（settings.js）
    },
  };

  T.reading = {
    render(s) {
      return typeHtml(s) + '<h4 class="set-h">' + PR.t("功能") + '</h4><p class="set-lead">' + PR.t("阅读页上显示哪些功能。关掉的功能，按钮和快捷键都会一起消失。") + '</p><div class="switch-list">' +
        PR.FEATURES.map(([id, name, , desc]) => '<label class="switch-row"><span><b>' + name + "</b><small>" + desc + '</small></span><input type="checkbox" class="switch" data-feat="' + id + '"' + (s.ui.features[id] !== false ? " checked" : "") + "></label>").join("") +
        "</div>" + '<div class="settings-sec grid2">' +
        (location.protocol === "file:" ? "" : '<label class="field"><span>' + PR.t("界面语言") + '</span><select class="input" id="langSel">' +
          PR.opt([["auto", PR.t("跟随系统")], ["zh-TW", "繁體中文"], ["zh", "简体中文"], ["en", "English"]], s.lang || PR.langChoice) + "</select></label>") +  // i18n-ok 語言名用各自的寫法
        (location.protocol === "file:" ? "" : '<label class="field"><span>' + PR.t("论文译成") + '</span><select class="input" id="targetSel">' +
          PR.opt(PR.TARGETS, s.target || PR.target) + "</select></label>") + "</div>" +
        (location.protocol === "file:" ? "" : '<p class="set-lead">' + PR.t("新翻译的论文用这个语言；已经译过的论文保持原来的语言。不需要译文的话，导入时选“读英文原文”。") + "</p>") +
        (PR.updateSection ? PR.updateSection() : "");  // 版本和检查更新，只有文献库页有（update.js）
    },
    click(e, s) {
      if (!e.target.closest("[data-type-reset]")) return false;
      s.type = Object.assign({}, s.type, PR.TYPE_DEFAULTS);  // 只重置排版，显示方式保留
      return true;
    },
    change(e, s) {
      const t = e.target.dataset.type;
      if (t === "view") { s.type.mode = e.target.value === "both" ? "bi" : "zh"; if (e.target.value !== "both") s.type.lead = e.target.value; }  // 和阅读页顶栏一样：mode + lead
      else if (t) s.type[t] = ["fs", "measure", "lh"].includes(t) ? +e.target.value : e.target.value;
      if (e.target.dataset.feat) s.ui.features[e.target.dataset.feat] = e.target.checked;
      if (e.target.id === "langSel") s.lang = e.target.value;
      if (e.target.id === "targetSel") s.target = e.target.value;
      return false;
    },
  };

  /* ---------- 快捷键 ---------- */
  /* 全系統的快捷鍵（桌面版）：在別的程式裡按也會浮出一張快速記事的紙（electron/sheet-float.cjs）。記在這台，不跟著帳號走 */
  const GK = "Control+Alt+N", outer = () => { try { return (window.top.easyreadDesktop && window.top.PR && window.top.PR.sheets1) || null; } catch (e) { return null; } };
  const MAC = /Mac/.test(navigator.platform || ""), pretty = (k) => k.split("+").map((x) => ({ Control: MAC ? "⌃" : "Ctrl+", Alt: MAC ? "⌥" : "Alt+", Shift: MAC ? "⇧" : "Shift+", Command: "⌘", Super: "Win+", Space: PR.t("空格") })[x] || x).join("");
  function globalRow(s) {
    const o = outer(); if (!o || !o.key) return "";
    const v = PR.ls.get("foli-sheet-key", null), k = v == null ? GK : v;
    return '<div class="switch-row big gkey"><span><b>' + PR.t("在任何程式裡叫出一張紙") + "</b><small>" + PR.t("開會、看投影片時按一下，浮出一張快速記事；再按一下收起來。") + '</small></span><button type="button" class="kcap' + (s.recording === "global" ? " rec" : k ? "" : " off") + '" data-gkey>' + (s.recording === "global" ? PR.t("按一組鍵…") : k ? PR.esc(pretty(k)) : PR.t("未设置")) + '</button><button type="button" class="kx" data-gkey-off title="' + PR.t("不用這個快捷鍵") + '">' + PR.t("清除") + "</button></div>";
  }
  async function setGlobal(k) { const o = outer(); if (!o) return; const r = await o.key(k); if (r && !r.ok) PR.toast(PR.t("這組按鍵用不了（可能被別的程式用走了），換一組試試")); }
  T.keys = {
    render(s) {
      let h = globalRow(s) + '<label class="switch-row big"><span><b>' + PR.t("启用快捷键") + "</b><small>" + PR.t("关掉后只剩 Esc。单个字母的快捷键打字时不会触发，但点着页面时按到会触发。") + '</small></span><input type="checkbox" class="switch" id="keysOn"' + (s.ui.keys_on ? " checked" : "") + "></label>";
      h += '<div class="keys-list' + (s.ui.keys_on ? "" : " dim") + '">';
      let grp = "";
      for (const [id, label, , group, need] of PR.KEY_ACTIONS) {
        if (group !== grp) { h += '<div class="grp">' + group + "</div>"; grp = group; }
        const off = need && s.ui.features[need] === false;
        const k = s.ui.keys[id];
        h += "<span>" + label + (off ? ' <small class="hint">' + PR.t("（功能已关）") + "</small>" : "") + '</span><button class="kcap' + (s.recording === id ? " rec" : k ? "" : " off") + '" data-krec="' + id + '">' +
          (s.recording === id ? PR.t("按一个键…") : k ? PR.esc(PR.keyName(k)) : PR.t("未设置")) + '</button><button class="kx" data-koff="' + id + '" title="' + PR.t("不用这个快捷键") + '">' + PR.t("清除") + "</button>";
      }
      return h + '</div><div class="keys-foot"><span class="hint">' + PR.t("選字之後 1–8 是八種顏色的畫線、N 筆記、Q 提問，跟著總開關。") + '</span><button class="btn sm" data-kreset>' + PR.t("恢复默认键位") + "</button></div>";
    },
    click(e, s) {
      const r = e.target.closest("[data-krec]"), off = e.target.closest("[data-koff]");
      if (e.target.closest("[data-gkey]")) { s.recording = s.recording === "global" ? null : "global"; return true; }
      if (e.target.closest("[data-gkey-off]")) { s.recording = null; setGlobal(""); return true; }
      if (r) { s.recording = s.recording === r.dataset.krec ? null : r.dataset.krec; return true; }
      if (off) { s.ui.keys[off.dataset.koff] = ""; s.recording = null; return true; }
      if (e.target.closest("[data-kreset]")) { s.ui.keys = PR.defaultKeys(); s.recording = null; return true; }
      return false;
    },
    change(e, s) { if (e.target.id === "keysOn") { s.ui.keys_on = e.target.checked; return true; } return false; },
    key(e, s) {
      if (e.key === "Escape") { s.recording = null; return true; }
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return false;
      if (s.recording === "global") {
        const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && (MAC ? "Command" : "Super")].filter(Boolean), c = /^Key([A-Z])$/.exec(e.code) || /^Digit(\d)$/.exec(e.code), key = c ? c[1] : e.code === "Space" ? "Space" : /^F\d+$/.test(e.key) ? e.key : "";
        if (!key || (!mods.some((x) => x !== "Shift") && !/^F\d+$/.test(key))) { PR.toast(PR.t("要加上 {k} 其中一個", { k: MAC ? "⌃ ⌥ ⌘" : "Ctrl / Alt" })); return false; }
        s.recording = null; setGlobal(mods.concat(key).join("+")).then(() => PR.settingsRender && PR.settingsRender()); return true;
      }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (/^[1-8]$/.test(k)) { PR.toast(PR.t("1–8 留給選字之後的畫線")); return false; }
      const taken = Object.keys(s.ui.keys).find((id) => s.ui.keys[id] === k && id !== s.recording);
      if (taken) { s.ui.keys[taken] = ""; PR.toast(PR.t("「{name}」原来的键让给了这个操作", { name: PR.KEY_ACTIONS.find((a) => a[0] === taken)[1] })); }
      s.ui.keys[s.recording] = k;
      s.recording = null;
      return true;
    },
  };
})(window.PR);
