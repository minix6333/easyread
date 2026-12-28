/* 一份筆記分好幾頁：還是同一個 note.md，頁和頁之間一行 <!-- page: 標題 -->（別的 Markdown 工具當成註解，不會顯示）。
   只有一頁、又沒取名字的時候不寫那一行，和以前的筆記一模一樣。
   PR.pagesSplit(md) → [{title, md}]、PR.pagesJoin(pages) → md、PR.pagesByHeading(md) → 依大標題拆、PR.pageName(page, i) → 分頁上顯示的字、
   PR.pagesExport(md, title) → 給別人看的 Markdown（分頁變成大標題）。純函式（tests/test_notepages.cjs）。 */
(function (PR) {
  "use strict";
  const PAGE = /^<!--\s*page:\s*(.*?)\s*-->\s*$/, FENCE = /^\s*(`{3,}|~{3,})/;  // i18n-ok regex
  const clean = (s) => String(s || "").replace(/--+>?/g, "—").replace(/\s+/g, " ").trim().slice(0, 80);
  function walk(md, fn) {  // 一行一行走，程式碼區塊裡面的不算
    let fence = "";
    for (const line of String(md == null ? "" : md).replace(/\r\n?/g, "\n").split("\n")) {
      const f = FENCE.exec(line);
      if (f) { if (!fence) fence = f[1][0]; else if (line.trim().startsWith(fence.repeat(3))) fence = ""; }
      fn(line, !!fence || !!f);
    }
  }
  PR.pagesSplit = function (md) {
    const out = [];
    let cur = null;
    walk(md, (line, code) => {
      const m = !code && PAGE.exec(line);
      if (m) { cur = { title: m[1], lines: [] }; out.push(cur); return; }
      if (!cur) { cur = { title: "", lines: [] }; out.push(cur); }
      cur.lines.push(line);
    });
    const pages = out.map((p) => ({ title: p.title, md: p.lines.join("\n").replace(/^\n+|\n+$/g, "") }));
    if (pages.length > 1 && !pages[0].title && !pages[0].md.trim()) pages.shift();  // 第一個記號前面的空行
    return pages.length ? pages : [{ title: "", md: "" }];
  };
  PR.pagesJoin = function (pages) {
    if (pages.length < 2 && !clean((pages[0] || {}).title)) return (pages[0] || { md: "" }).md;
    return pages.map((p) => "<!-- page: " + clean(p.title) + " -->\n\n" + String(p.md || "").replace(/^\n+|\n+$/g, "")).join("\n\n");
  };
  /* 依最大的那一級標題拆：標題變成那一頁的名字（一份裡至少要有兩個那一級的標題才拆） */
  PR.pagesByHeading = function (md) {
    const count = [0, 0, 0, 0];
    walk(md, (line, code) => { const m = !code && /^(#{1,3})\s+\S/.exec(line); if (m) count[m[1].length]++; });
    const lv = [1, 2, 3].find((k) => count[k] > 1);
    if (!lv) return null;
    const out = [], re = new RegExp("^#{" + lv + "}\\s+(.+?)\\s*$");
    let cur = null;
    walk(md, (line, code) => {
      const m = !code && re.exec(line);
      if (m) { cur = { title: clean(m[1].replace(/[*_`=~$]|\{\.[\w-]+\}/g, "").replace(/[\[\]]/g, "")), lines: [] }; out.push(cur); return; }
      if (!cur) { if (!line.trim()) return; cur = { title: "", lines: [] }; out.push(cur); }
      cur.lines.push(line);
    });
    return out.map((p) => ({ title: p.title, md: p.lines.join("\n").replace(/^\n+|\n+$/g, "") }));
  };
  PR.pageName = function (p, i) {
    if (clean(p.title)) return clean(p.title);
    let first = "";
    walk(p.md, (line, code) => { if (!first && !code && line.trim() && !/^(<!--|:::|\[\[|!\[|\||---)/.test(line.trim())) first = line; });
    first = first.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s*(?:\[[ xX]\]\s*)?(?:\[!\w+[^\]]*\]\s*)?/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\{\.[\w-]+\}/g, "$1").replace(/[*`=~$]/g, "").trim();
    return first.slice(0, 24) || (PR.t ? PR.t("第 {n} 頁", { n: i + 1 }) : String(i + 1));
  };
  PR.pagesExport = function (md, title) {
    const ps = PR.pagesSplit(md), out = ps.length < 2 ? ps[0].md : ps.map((p, i) => "## " + PR.pageName(p, i) + "\n\n" + p.md).join("\n\n---\n\n");
    return (title ? "# " + title + "\n\n" : "") + out.replace(/^<!-- table: .*-->\n/gm, "").replace(/^\[\[(toc|progress)\]\]\n*/gm, "").replace(/^:::\s*(cols|next|end)\b.*\n*/gm, "").replace(/\[([^\]\n]+)\]\{\.[\w-]+\}/g, "$1").replace(/!\[([^\]|\n]*)\|[^\]\n]*\]/g, "![$1]") + "\n";
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
