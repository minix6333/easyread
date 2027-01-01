/* 把 AI 照格式寫的一行一行讀成資料（還在寫的時候也讀得懂半截）。純函式，tests/test_sprite_tools.cjs。
     PR.spWord(文字) → {pos, mean: [], use, ex: [[英, 中]], col: [], rel: []}
     PR.spSyntax(文字) → {bits: [[成分, 英, 中]], zh, frame, gram: [句型, 英, 中]}
     PR.spSplit(文字) → {main, notes: []}   「===」前面是結果、後面是說明 */
(function (PR) {
  "use strict";
  const lines = (s) => String(s || "").replace(/\r/g, "").split("\n"), clean = (s) => s.replace(/^[\s>*•·-]+/, "").replace(/\*\*/g, "").trim(), cut = (s) => s.split(/\s*[；;]\s*/).map((x) => x.trim()).filter(Boolean), pair = (s) => { const i = s.indexOf("||"); return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 2).trim()]; };
  const field = (l) => { const m = clean(l).match(/^([一-鿿]{2,3})\s*[:：]\s*(.*)$/); return m ? [m[1], m[2].trim()] : null; };
  PR.spWord = function (s) {
    const d = { pos: "", mean: [], use: "", ex: [], col: [], rel: [] }; let last = "";
    for (const l of lines(s)) { const f = field(l); if (!f) { if (last === "例句" && /\|\|/.test(l)) d.ex.push(pair(clean(l))); else if (last === "用法" && clean(l)) d.use += clean(l); continue; } const [k, v] = f; last = k; if (!v) continue; if (k === "詞性" || k === "词性") d.pos = v; else if (k === "意思") d.mean = cut(v); else if (k === "用法") d.use = v; else if (k === "例句") d.ex.push(pair(v)); else if (k === "搭配") d.col = cut(v); else if (k === "相關" || k === "相关") d.rel = cut(v); }  // i18n-ok 格式的欄位名
    return d;
  };
  PR.spSyntax = function (s) {
    const d = { bits: [], zh: "", frame: "", gram: null };
    for (const l of lines(s)) { const m = clean(l).match(/^[[［【]\s*([^\]］】]+?)\s*[\]］】]\s*(.+)$/); if (m) { d.bits.push([m[1], ...pair(m[2])]); continue; } const f = field(l); if (!f || !f[1]) continue; if (f[0] === "譯文" || f[0] === "译文") d.zh = f[1]; else if (f[0] === "結構" || f[0] === "结构") d.frame = f[1]; else if (f[0] === "文法" || f[0] === "语法") { const [a, zh] = pair(f[1]), i = a.search(/(?:例[:：]|[。；;]\s*(?=[A-Z]))/); d.gram = i > 0 ? [a.slice(0, i).trim(), a.slice(i).replace(/^(例[:：]|[。；;])\s*/, "").trim(), zh] : [a, "", zh]; } }  // i18n-ok 格式的欄位名
    return d;
  };
  PR.spSplit = function (s) { const m = String(s || "").match(/^([\s\S]*?)\n\s*={3,}\s*(?:\n([\s\S]*))?$/); if (!m) return { main: String(s || "").replace(/\n\s*=+\s*$/, "").trim(), notes: [] }; return { main: m[1].trim(), notes: lines(m[2]).map(clean).filter(Boolean) }; };
  /* Markdown 表格 → 試算表貼得進去的（用定位字元隔開） */
  PR.spTsv = (s) => lines(s).filter((l) => /\|/.test(l) && !/^\s*\|?[\s:|-]+\|?\s*$/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim().replace(/\*\*|`/g, "")).join("\t")).join("\n");
})(typeof window !== "undefined" ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
