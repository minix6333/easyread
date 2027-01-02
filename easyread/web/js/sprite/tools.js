/* 桌面精靈會做的事：名字、圖示，還有一段字（或一張圖）適合用哪幾種。純函式，角色的選單、選字工具列、面板共用（tests/test_sprite_tools.cjs）。
     PR.spKind(文字) → word 單字 · en 英文 · zh 中文 · code 程式碼 · error 錯誤訊息 · tex 公式 · paper 論文編號 · url 網址 · other 其他語言
     PR.spTools(kind) → {main: 最適合的幾種, more: 其他的}      PR.spFirst(kind) → 按快捷鍵直接做的那一種 */
(function (PR) {
  "use strict";
  const t = (s, v) => (PR.t ? PR.t(s, v) : s);
  PR.SP = {
    translate: () => t("翻譯"), explain: () => t("解釋"), word: () => t("單字"), syntax: () => t("句子解析"), sum: () => t("重點整理"), polish: () => t("潤飾"), write: () => t("寫成英文"), reply: () => t("回覆草稿"), short: () => t("精簡"), formal: () => t("正式語氣"), check: () => t("查證"), ask: () => t("提問"), say: () => t("朗讀"),
    shot: () => t("框選畫面"), find: () => t("搜尋文獻庫"), paper: () => t("加入文獻庫"), sheet: () => t("存成快速記事"), card: () => t("加入單字卡"), cards: () => t("單字卡"), clip: () => t("固定的圖片"), paste: () => t("使用剪貼簿的內容"), timer: () => t("專注計時"), history: () => t("查詢記錄"), home: () => t("開啟 FOLI"), gear: () => t("精靈設定"), hide: () => t("隱藏一小時"), quit: () => t("結束 FOLI"),
    look: () => t("說明畫面"), see: () => t("翻譯畫面"), ocr: () => t("擷取文字"), tex: () => t("公式轉 LaTeX"), table: () => t("表格轉文字"),
  };
  PR.spIcons2 = { paper: "inbox", see: "translate", cards: "card", clip: "pin", paste: "copy" };  // 圖示名字不一樣的
  const PAPER = /(?:arxiv(?:\.org)?[:\s/]*(?:abs\/|pdf\/)?\s*\d{4}\.\d{4,5})|^\s*\d{4}\.\d{4,5}(?:v\d+)?\s*$|\b10\.\d{4,9}\/[^\s"<>]+/i, URL_ = /^\s*https?:\/\/\S+\s*$/i;
  PR.spKind = function (s) {
    s = String(s || "").trim(); if (!s) return "none"; if (PAPER.test(s) && s.length < 400) return "paper"; if (URL_.test(s)) return "url";
    const cjk = (s.match(/[一-鿿]/g) || []).length, kana = (s.match(/[぀-ヿ가-힯]/g) || []).length, latin = (s.match(/[A-Za-z]+/g) || []).length;
    if (/(?:\b\w*(?:Error|Exception)\b[:\s(]|\bTraceback|Segmentation fault|command not found|ENOENT|undefined reference|\bFATAL\b|panic:)/.test(s)) return "error";
    const lines = s.split("\n"), codey = lines.filter((l) => /[;{}]\s*$|^\s*(def|class|import|from|const|let|var|function|return|if|for|while|public|private|#include|async|await|elif|else)\b.*[:;({]|=>|^\s*(\/\/|#\s?\w|\/\*)|\w+\(.*\)\s*[;:]?$|^\s*<\/?[a-z]+[^>]*>/.test(l)).length; if (codey >= Math.max(1, lines.length * 0.4) && /[(){};=<>]/.test(s) && !cjk) return "code";
    if (/\\(frac|sum|int|mathbb|mathcal|alpha|beta|theta|begin|left|partial|nabla|sqrt)\b|[∑∫∂∇∈∀∃≤≥≈∝√]/.test(s) && s.length < 600 && latin < 40) return "tex";
    if (kana > 2 && kana >= latin) return "other"; if (cjk > latin * 1.2) return "zh"; if (!latin) return cjk ? "zh" : "other";
    if (latin <= 4 && s.length <= 42 && !/[.!?,;:]\s/.test(s) && !/[.!?]$/.test(s) && !cjk && !/\d{3,}/.test(s)) return "word"; return "en";
  };
  const SETS = {
    word: [["word", "translate", "say", "explain", "find", "ask"], ["shot", "sheet", "history", "timer", "home", "gear"]],
    en: [["translate", "explain", "syntax", "sum", "polish", "say", "ask"], ["reply", "short", "formal", "check", "find", "sheet", "shot", "history", "timer", "home", "gear"]],
    zh: [["write", "explain", "sum", "polish", "say", "find", "ask"], ["translate", "reply", "short", "formal", "check", "sheet", "shot", "history", "timer", "home", "gear"]],
    other: [["translate", "explain", "sum", "polish", "say", "ask"], ["reply", "short", "check", "find", "sheet", "shot", "history", "timer", "home", "gear"]],
    code: [["explain", "translate", "sum", "ask"], ["check", "find", "sheet", "shot", "history", "timer", "home", "gear"]],
    error: [["explain", "check", "translate", "ask"], ["sheet", "shot", "history", "timer", "home", "gear"]],
    tex: [["explain", "ask", "translate"], ["find", "sheet", "shot", "history", "timer", "home", "gear"]],
    paper: [["paper", "explain", "find", "translate", "ask"], ["sheet", "shot", "history", "timer", "home", "gear"]],
    url: [["paper", "explain", "ask"], ["sheet", "shot", "history", "timer", "home", "gear"]],
    none: [["ask", "shot", "cards", "timer", "sheet", "history", "home"], ["gear", "hide", "quit"]],
    image: [["look", "see", "ocr", "tex", "table", "ask"], []],
  };
  /* 每一種工具是一顆星球：[底色, 陰影, 亮面]。相鄰的顏色不一樣，圖示的主色和星球也不一樣，才看得清楚 */
  const HUE = { grape: ["#7350de", "#5233b4", "#a98cff"], teal: ["#20b3aa", "#128087", "#7ff0e0"], navy: ["#43319a", "#2f2074", "#7c68d8"], tang: ["#ff8f35", "#d9651a", "#ffc07e"], sky: ["#4db4fa", "#2a84d2", "#b0e1ff"], pink: ["#ff6ea4", "#d63f80", "#ffb5d0"], lemon: ["#ffd043", "#e29e1a", "#fff0a0"], lime: ["#9bd836", "#67a81f", "#dcff94"], red: ["#f2566a", "#bb2f4c", "#ffa3ad"] };
  const PLANET = { translate: "grape", explain: "teal", word: "lemon", syntax: "navy", sum: "sky", polish: "pink", write: "lime", reply: "teal", short: "lemon", formal: "sky", check: "tang", ask: "lime", shot: "tang", say: "sky", find: "pink", sheet: "navy", card: "pink", cards: "pink", timer: "teal", history: "lemon", home: "navy", gear: "lime", hide: "lemon", quit: "navy", paper: "teal", more: "navy", paste: "lemon", untimer: "navy", resume: "grape", look: "pink", see: "grape", ocr: "navy", tex: "sky", table: "pink", clip: "teal", thing: "sky" };
  PR.spDisc = (k) => HUE[PLANET[k] || (/^t:/.test(k) ? "navy" : ["pink", "sky", "tang", "grape", "teal"][[...String(k)].reduce((n, c) => n + c.charCodeAt(0), 0) % 5])]; PR.spTone = (k) => PR.spDisc(k)[0]; PR.spVars = (k) => { const d = PR.spDisc(k); return "--c:" + d[0] + ";--c1:" + d[1] + ";--c2:" + d[2]; };
  /* 同色的深淺：飽和度拉高 */
  PR.spShade = (h, v, sat, turn) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn || 1e-6, H = (((mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360) + (turn == null ? 16 : turn), L = ((mx + mn) / 2) * v, a = Math.min(L, 1 - L) * (sat || 0.86), f = (n) => { const k = (n + H / 30) % 12, x = L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(255 * Math.max(0, Math.min(1, x))).toString(16).padStart(2, "0"); }; return "#" + f(0) + f(8) + f(4); };
  /* 傳送門：匯入的角色用素材裡寫的顏色（通常還會有自己的圖），沒寫就是紫、粉紅、橘、黃的螺旋 */
  PR.spLook = (pack) => { const c = pack && pack.color; return c && c.portal ? { c: [PR.spShade(c.portal, 0.5), c.portal, "#ffd84a", "#fff4dc"], rim: PR.spShade(c.portal, 1.25, 1, 0), drop: c.portal } : { c: ["#6a48e0", "#ff74a8", "#ff9a3a", "#ffd84a"], rim: "#ae92ff", drop: "#ff74a8" }; };
  PR.spTools = (kind) => { const s = SETS[kind] || SETS.en; return { main: s[0].slice(), more: s[1].slice() }; };
  PR.spFirst = (kind) => ({ word: "word", zh: "translate", code: "explain", error: "explain", tex: "explain", paper: "paper", url: "paper", image: "look", none: "ask" }[kind] || "translate");
  PR.spName = (k, tools) => { const mine = (tools || []).find((x) => "u:" + x.id === k); return mine ? mine.name : (PR.SP[k] || (() => k))(); };
  PR.spIco = (k, tools) => { const mine = (tools || []).find((x) => "u:" + x.id === k); return PR.spIcon(mine ? mine.icon : PR.spIcons2[k] || k); };
})(window.PR = window.PR || {});
