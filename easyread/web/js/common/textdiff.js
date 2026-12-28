/* 兩份字差在哪裡（純函式，tests/test_textdiff.cjs）：版本比對、改寫前後用。
   PR.diffList(a, b) → [["=", x], ["-", x], ["+", x]…]（a、b 是陣列，一項一項比）；PR.diffWords(舊, 新) → 帶 <del>／<ins> 的 HTML（中文一個字、英文一個詞）。 */
(function (PR) {
  "use strict";
  PR.diffList = function (a, b) {
    let s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e), out = a.slice(0, s).map((x) => ["=", x]);
    if (A.length * B.length > 6e6) { A.forEach((x) => out.push(["-", x])); B.forEach((x) => out.push(["+", x])); }  // 差太多了：整段換掉
    else {
      const w = B.length + 1, L = new Uint32Array((A.length + 1) * w);
      for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      let i = 0, j = 0;
      while (i < A.length || j < B.length) {
        if (i < A.length && j < B.length && A[i] === B[j]) { out.push(["=", A[i]]); i++; j++; }
        else if (i < A.length && (j >= B.length || L[(i + 1) * w + j] >= L[i * w + j + 1])) out.push(["-", A[i++]]);
        else out.push(["+", B[j++]]);
      }
    }
    return out.concat(a.slice(a.length - e).map((x) => ["=", x]));
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const words = (s) => String(s || "").match(/[A-Za-z0-9_'’]+|\s+|[^\sA-Za-z0-9_]/g) || [];
  PR.diffWords = function (a, b) {
    let h = "", cur = "=", buf = "";
    const flush = () => { if (buf) h += cur === "=" ? esc(buf) : cur === "-" ? "<del>" + esc(buf) + "</del>" : "<ins>" + esc(buf) + "</ins>"; buf = ""; };
    for (const [k, x] of PR.diffList(words(a), words(b))) { if (k !== cur) { flush(); cur = k; } buf += x; }
    flush();
    return h;
  };
  /* 兩段字有多像（0–1）：要不要當成「改過的同一段」來比 */
  PR.diffLike = function (a, b) { const d = PR.diffList(words(a), words(b)), n = d.length || 1; return d.filter((x) => x[0] === "=").length / n; };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
