/* 筆記裡的表格（blocks.js 的表格區塊用）：同一份資料可以換著看——表格、長條、堆疊、橫條、折線、面積、圓餅、散佈、翻卡、時間軸、看板。
   存的都是一般的 Markdown 表格，看法記在上面那一行 <!-- table: bar -->；點兩下回到格子裡改數字，圖就跟著變。
   表格裡可以寫算式：=sum（加總上面那一欄）、=avg、=max、=min、=count，或 =B2*C2、=SUM(B2:B5)（A1 是左上角那一格，和試算表一樣）。
   滑過表格右上角出現一排小工具：換看法、加總、排序（點欄名旁邊的箭頭）、對調列欄、複製、存成 CSV。
   圖表照 dataviz 的規矩畫：柱子最寬 24、頂端圓角、線 2px、格線一條細灰線、兩組以上才有圖例、滑過去看數字；顏色是驗證過色盲分得開的那八個（--ch-1…8，notes-plus.css）。
   純函式（tests/test_note_table.cjs）：PR.nTable.calc、PR.nTable.series、PR.nTable.ticks、PR.nTable.sort。 */
(function (PR) {
  "use strict";
  const nT = (PR.nTable = {});
  const num = (nT.num = (s) => { const v = String(s == null ? "" : s).replace(/[\s,$￥¥€£]/g, "").replace(/[−–]/g, "-"); if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(v)) return NaN; return v.endsWith("%") ? +v.slice(0, -1) : +v; });
  const FN = { sum: (a) => a.reduce((x, y) => x + y, 0), avg: (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN), max: (a) => Math.max(...a), min: (a) => Math.min(...a), count: (a) => a.length };
  const ALIAS = { 合計: "sum", 加總: "sum", 總和: "sum", 平均: "avg", 最大: "max", 最小: "min", 個數: "count", average: "avg", mean: "avg" };  // i18n-ok 打中文也認得
  const fmt = (nT.fmt = (v) => (!isFinite(v) ? "—" : Math.abs(v) >= 10000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(+v.toFixed(Math.abs(v) < 1 ? 4 : 2))));
  /* 算式：回一格一格算好的（不是算式的是 null）。互相繞圈的算成 NaN */
  nT.calc = function (rows) {
    const busy = new Set(), done = new Map();
    const at = (r, c) => { const k = r + "," + c; if (done.has(k)) return done.get(k); if (busy.has(k)) return NaN; busy.add(k); const s = String((rows[r] || [])[c] == null ? "" : rows[r][c]).trim(), v = s[0] === "=" ? run(s.slice(1), r, c) : num(s); busy.delete(k); done.set(k, v); return v; };
    const ref = (m) => [+m[2] - 1, m[1].toUpperCase().split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1];
    function run(src, r, c) {
      const word = src.trim().toLowerCase(), f0 = FN[ALIAS[word] || word];
      if (f0) { const a = []; for (let k = 1; k < r; k++) { const v = at(k, c); if (!isNaN(v)) a.push(v); } return f0(a); }  // 只寫 =sum：上面整欄
      let i = 0;
      const ws = () => { while (src[i] === " ") i++; }, eat = (ch) => { ws(); if (src[i] === ch) { i++; return true; } return false; };
      const args = () => { const out = []; do { ws(); const m = /^([A-Za-z]{1,2})(\d+)\s*:\s*([A-Za-z]{1,2})(\d+)/.exec(src.slice(i)); if (m) { i += m[0].length; const [r1, c1] = ref(m), [r2, c2] = ref([0, m[3], m[4]]); for (let y = Math.min(r1, r2); y <= Math.max(r1, r2); y++) for (let x = Math.min(c1, c2); x <= Math.max(c1, c2); x++) { const v = at(y, x); if (!isNaN(v)) out.push(v); } } else out.push(expr()); } while (eat(",") || eat("，")); return out; };  // i18n-ok 全形逗號也認
      const atom = () => {
        ws();
        if (eat("-")) return -atom();
        if (eat("(")) { const v = expr(); eat(")"); return v; }
        let m = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
        if (m) { i += m[0].length; return eat("%") ? +m[0] / 100 : +m[0]; }
        m = /^([A-Za-z\u4e00-\u9fff]+)\s*\(/.exec(src.slice(i));
        if (m) { i += m[0].length; const a = args(); eat(")"); const f = FN[ALIAS[m[1].toLowerCase()] || m[1].toLowerCase()]; return f ? f(a) : NaN; }
        m = /^([A-Za-z]{1,2})(\d+)/.exec(src.slice(i));
        if (m) { i += m[0].length; return at(...ref(m)); }
        i = src.length + 1; return NaN;
      };
      const pow = () => { const v = atom(); return eat("^") ? Math.pow(v, pow()) : v; };
      const term = () => { let v = pow(); for (;;) { if (eat("*") || eat("×")) v *= pow(); else if (eat("/") || eat("÷")) v /= pow(); else return v; } };
      function expr() { let v = term(); for (;;) { if (eat("+")) v += term(); else if (eat("-")) v -= term(); else return v; } }
      const v = expr(); ws();
      return i < src.length ? NaN : v;
    }
    return rows.map((row, r) => row.map((s, c) => (String(s || "").trim()[0] === "=" && String(s).trim().length > 1 ? at(r, c) : null)));
  };
  /* 表格 → 圖表要的：第一欄是類別，其他整欄是數字的才算一組 */
  nT.series = function (rows) {
    const total = (r) => r.some((s) => /^=\s*[a-z\u4e00-\u9fff]+\s*$/i.test(String(s || "").trim())), all = nT.calc(rows), keep = rows.map((r, i) => !i || !total(r)), val = all.filter((_, i) => keep[i]);  // 合計那幾列不畫進圖裡
    rows = rows.filter((_, i) => keep[i]);
    const body = rows.slice(1), v = (r, c) => (val[r + 1][c] != null ? val[r + 1][c] : num(body[r][c]));
    const n = rows[0].length, nums = [];
    for (let c = 1; c < n; c++) { const xs = body.map((_, r) => v(r, c)); if (xs.some((x) => !isNaN(x))) nums.push({ name: rows[0][c], data: xs.map((x) => (isNaN(x) ? null : x)) }); }
    if (!nums.length && n === 1) { const xs = body.map((_, r) => v(r, 0)); if (xs.some((x) => !isNaN(x))) return { cats: body.map((_, r) => String(r + 1)), series: [{ name: rows[0][0], data: xs.map((x) => (isNaN(x) ? null : x)) }] }; }
    return { cats: body.map((r) => r[0] || ""), series: nums.slice(0, 8) };
  };
  /* 軸上的刻度：整齊的數字，從 0 開始 */
  nT.ticks = function (lo, hi, want) {
    lo = Math.min(0, lo); hi = Math.max(0, hi); if (hi === lo) hi = lo + 1;
    const raw = (hi - lo) / (want || 4), mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw - 1e-12) || mag * 10, out = [];
    for (let k = Math.floor(lo / step + 1e-9); k * step < hi + step * 0.999; k++) { out.push(+(k * step).toPrecision(12)); if (k * step >= hi - 1e-12) break; }
    return out;
  };
  nT.sort = (rows, c, desc) => {
    const val = nT.calc(rows), body = rows.slice(1).map((r, i) => ({ r, v: val[i + 1][c] != null ? val[i + 1][c] : num(r[c]) })), isF = (x) => x.r.some((s) => /^=\s*[a-z\u4e00-\u9fff]+\s*$/i.test(String(s).trim()));
    const tail = []; while (body.length && isF(body[body.length - 1])) tail.unshift(body.pop());  // 最後的合計列不跟著排
    const nn = body.filter((x) => !isNaN(x.v)).length >= body.filter((x) => String(x.r[c]).trim()).length * 0.6;
    body.sort((a, b) => (nn ? (isNaN(a.v) ? 1 : isNaN(b.v) ? -1 : a.v - b.v) : String(a.r[c]).localeCompare(String(b.r[c]), "zh-Hant", { numeric: true })));
    if (desc) body.reverse();
    return [rows[0]].concat(body.concat(tail).map((x) => x.r));
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;

  const t = PR.t, esc = PR.esc, md = (s) => PR.md(s, { cite: false, xref: false }), ic = (n) => PR.icon(n, "sm");
  const col = (k) => "var(--ch-" + (k + 1) + ")", plain = (s) => (PR.plain ? PR.plain(s) : s);
  const VIEWS = () => [["", "table", t("表格")], ["bar", "chart", t("長條圖")], ["stack", "stackbar", t("堆疊圖")], ["hbar", "hbar", t("橫條圖")], ["line", "linechart", t("折線圖")], ["area", "areachart", t("面積圖")], ["pie", "pie", t("圓餅圖")], ["scatter", "scatter", t("散佈圖")], "-", ["cards", "cards", t("翻卡")], ["timeline", "timeline", t("時間軸")], ["kanban", "kanban", t("看板")]];
  const CHART = /^(bar|stack|hbar|line|area|pie|scatter)$/;

  nT.html = function (text, view) {
    const g = PR.blocksTableGrid(text), kind = (view || "").split(/\s+/)[0];
    const body = CHART.test(kind) ? chart(g.rows, kind) : kind === "cards" ? cards(g.rows) : kind === "timeline" ? timeline(g.rows) : kind === "kanban" ? kanban(g.rows) : table(g);
    return '<div class="tv' + (kind ? " v" : "") + '" data-v="' + kind + '">' + body + '<div class="tv-bar tv-x bk-keep"><button type="button" data-tv="view" title="' + t("換一種看法") + '">' + ic((VIEWS().find((x) => x[0] === kind) || VIEWS()[0])[1]) + ic("chevron") + "</button>" + (kind ? '<button type="button" data-tv="edit" title="' + t("改資料") + '">' + ic("edit") + "</button>" : '<button type="button" data-tv="sum" title="' + t("加一列合計") + '">' + ic("sigma") + "</button>") + '<button type="button" data-tv="more" title="' + t("更多") + '">' + ic("more") + "</button></div></div>";
  };
  function table(g) {
    const val = nT.calc(g.rows), numeric = g.rows[0].map((_, c) => { const xs = g.rows.slice(1).map((r) => r[c]).filter((s) => String(s || "").trim()); return xs.length > 0 && xs.every((s) => !isNaN(num(s)) || s.trim()[0] === "="); });
    const al = (c) => ({ l: "left", r: "right", c: "center" })[g.align[c]] || (numeric[c] ? "right" : "");
    const td = (tag, s, r, c) => "<" + tag + (al(c) ? ' style="text-align:' + al(c) + '"' : "") + (numeric[c] ? ' class="num"' : "") + ">" + (val[r][c] != null ? '<span class="fx" title="' + esc(s) + '">' + fmt(val[r][c]) + "</span>" : md(s || "")) + (tag === "th" && g.rows.length > 2 ? '<button type="button" class="tv-x tv-sort" data-tv="sort" data-c="' + c + '" title="' + t("照這一欄排（再按一次反過來）") + '">' + ic("sortv") + "</button>" : "") + "</" + tag + ">";
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + g.rows[0].map((s, c) => td("th", s, 0, c)).join("") + "</tr></thead><tbody>" + g.rows.slice(1).map((r, i) => "<tr>" + r.map((s, c) => td("td", s, i + 1, c)).join("") + "</tr>").join("") + "</tbody></table></div>";
  }

  /* ---------- 圖表（SVG，寬 640） ---------- */
  const T = (x, y, s, cls, anchor) => '<text x="' + x + '" y="' + y + '" class="' + (cls || "") + '"' + (anchor ? ' text-anchor="' + anchor + '"' : "") + ">" + esc(s) + "</text>";
  const cut = (s, n) => { let w = 0, o = ""; for (const ch of String(s)) { w += ch.charCodeAt(0) > 255 ? 2 : 1; if (w > n) return o + "…"; o += ch; } return o; };
  const wide = (s) => Array.from(String(s)).reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 12 : 6.6), 0);
  const topRound = (x, y, w, h, r) => { r = Math.min(r, w / 2, h); return "M" + x + "," + (y + h) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + h) + "Z"; };
  const axisN = (v) => (Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(1) + "M" : Math.abs(v) >= 1e4 ? +(v / 1e3).toFixed(1) + "K" : String(+v.toPrecision(6)));
  function chart(rows, kind) {
    const d = nT.series(rows);
    if (!d.series.length || !d.cats.length) return '<div class="ch none">' + ic("chart") + "<span>" + t("放一欄數字進來就會畫成圖") + "</span></div>";
    const legend = d.series.length > 1 && kind !== "pie" ? '<div class="ch-leg">' + d.series.map((s, k) => '<span><i style="background:' + col(k) + '"></i>' + esc(plain(s.name) || "–") + "</span>").join("") + "</div>" : "";
    const svg = kind === "pie" ? pie(d) : kind === "hbar" ? hbar(d) : kind === "scatter" ? scatter(rows, d) : xy(d, kind);
    return '<figure class="ch k-' + kind + '" data-d="' + esc(JSON.stringify({ c: d.cats.map(plain), s: d.series.map((s) => [plain(s.name), s.data]) })) + '">' + (d.series.length === 1 && kind !== "pie" ? '<div class="ch-ttl">' + esc(plain(d.series[0].name)) + "</div>" : "") + legend + svg + "</figure>";
  }
  function xy(d, kind) {
    const stack = kind === "stack", bars = stack || kind === "bar", n = d.cats.length, sums = d.cats.map((_, i) => d.series.reduce((a, s) => a + Math.max(0, s.data[i] || 0), 0)), all = d.series.flatMap((s) => s.data).filter((v) => v != null);
    const tk = nT.ticks(Math.min(...all), stack ? Math.max(...sums) : Math.max(...all)), lo = tk[0], hi = tk[tk.length - 1], L = Math.max(30, ...tk.map((v) => wide(axisN(v)) + 12)), W = 640, H = 300, R = 14, top = 12, B = 30, pw = W - L - R, ph = H - top - B, y = (v) => top + ph - (v - lo) / (hi - lo) * ph, band = pw / n, cx = (i) => L + band * (i + 0.5);
    let g = tk.map((v) => '<line class="g' + (v === 0 ? " z" : "") + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' + T(L - 8, y(v) + 4, axisN(v), "ax", "end")).join("");
    const every = Math.max(1, Math.ceil(n * 54 / pw)), room = Math.max(6, Math.floor(band * every / 6.4));
    g += d.cats.map((c, i) => (i % every ? "" : T(cx(i), H - 9, cut(plain(c), room), "ax", "middle"))).join("");
    if (bars) {
      const m = stack ? 1 : d.series.length, bw = Math.min(24, Math.max(3, (band * 0.72 - 2 * (m - 1)) / m));
      d.cats.forEach((_, i) => {
        let up = 0;
        d.series.forEach((s, k) => {
          const v = s.data[i]; if (v == null) return;
          const x = cx(i) - (m * bw + 2 * (m - 1)) / 2 + (stack ? 0 : k * (bw + 2));
          if (stack) { if (v <= 0) return; const y1 = y(up + v), h = y(up) - y1 - (up > 0 ? 2 : 0), last = !d.series.slice(k + 1).some((q) => q.data[i] > 0); up += v; if (h > 0) g += '<path class="b" style="--i:' + i + '" fill="' + col(k) + '" d="' + topRound(x, y1, bw, h, last ? 4 : 0) + '"/>'; return; }
          const y0 = y(0), y1 = y(v), h = Math.abs(y0 - y1);
          g += v >= 0 ? '<path class="b" style="--i:' + i + '" fill="' + col(k) + '" d="' + topRound(x, y1, bw, Math.max(1, h), 4) + '"/>' : '<path class="b neg" style="--i:' + i + '" fill="' + col(k) + '" transform="translate(0 ' + (y0 + y1) + ') scale(1 -1)" d="' + topRound(x, y0, bw, Math.max(1, h), 4) + '"/>';
        });
      });
      if (d.series.length === 1 && n <= 12) d.series[0].data.forEach((v, i) => { if (v != null) g += T(cx(i), v >= 0 ? y(v) - 6 : y(v) + 14, fmt(v), "vl", "middle"); });
    } else d.series.forEach((s, k) => {
      const seg = []; let cur = [];
      s.data.forEach((v, i) => { if (v == null) { if (cur.length) seg.push(cur); cur = []; } else cur.push([cx(i), y(v)]); }); if (cur.length) seg.push(cur);
      seg.forEach((p) => { const line = "M" + p.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join("L"); if (kind === "area" && p.length > 1) g += '<path class="a" fill="' + col(k) + '" d="' + line + "L" + p[p.length - 1][0].toFixed(1) + "," + y(0) + "L" + p[0][0].toFixed(1) + "," + y(0) + 'Z"/>'; g += '<path class="l" pathLength="1" stroke="' + col(k) + '" d="' + line + '"/>'; });
      const li = s.data.reduce((a, v, i) => (v != null ? i : a), -1);
      if (li >= 0) g += '<circle class="p" r="4.5" fill="' + col(k) + '" cx="' + cx(li) + '" cy="' + y(s.data[li]) + '"/>' + (d.series.length === 1 ? T(cx(li), y(s.data[li]) - 11, fmt(s.data[li]), "vl", "middle") : "");
    });
    g += '<line class="cross" y1="' + top + '" y2="' + (top + ph) + '"/>' + d.cats.map((_, i) => '<rect class="hit" data-i="' + i + '" data-x="' + cx(i) + '" x="' + (L + band * i) + '" y="' + top + '" width="' + band + '" height="' + (ph + B) + '"/>').join("");
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img">' + g + "</svg>";
  }
  function hbar(d) {
    const n = d.cats.length, m = d.series.length, W = 640, L = Math.min(210, Math.max(50, ...d.cats.map((c) => wide(plain(c)) + 16))), R = 54, bw = Math.min(20, m > 1 ? 13 : 20), row = Math.max(32, m * (bw + 2) + 14), H = n * row + 8, hi = Math.max(0.0001, ...d.series.flatMap((s) => s.data.map((v) => v || 0)));
    const g = d.cats.map((c, i) => T(L - 10, i * row + row / 2 + 8, cut(plain(c), Math.floor((L - 14) / 6.4)), "ax", "end") + d.series.map((s, k) => { const v = Math.max(0, s.data[i] || 0), w = Math.max(1, v / hi * (W - L - R)), y = 4 + i * row + (row - m * (bw + 2) + 2) / 2 + k * (bw + 2), r = Math.min(4, w); return '<path class="b h" style="--i:' + i + '" fill="' + col(k) + '" d="M' + L + "," + y + "H" + (L + w - r) + "Q" + (L + w) + "," + y + " " + (L + w) + "," + (y + r) + "V" + (y + bw - r) + "Q" + (L + w) + "," + (y + bw) + " " + (L + w - r) + "," + (y + bw) + "H" + L + 'Z"/>' + T(L + w + 8, y + bw / 2 + 4, s.data[i] == null ? "" : fmt(s.data[i]), "vl"); }).join("") + '<rect class="hit" data-i="' + i + '" x="0" y="' + i * row + '" width="' + W + '" height="' + row + '"/>').join("");
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img"><line class="g z" x1="' + L + '" x2="' + L + '" y1="2" y2="' + (H - 4) + '"/>' + g + "</svg>";
  }
  function pie(d) {
    let it = d.cats.map((c, i) => [plain(c), Math.max(0, d.series[0].data[i] || 0)]).filter((x) => x[1] > 0);
    if (it.length > 7) { const s = it.slice().sort((a, b) => b[1] - a[1]), keep = new Set(s.slice(0, 6)); it = it.filter((x) => keep.has(x)).concat([[t("其他"), s.slice(6).reduce((a, x) => a + x[1], 0)]]); }
    const sum = it.reduce((a, x) => a + x[1], 0) || 1, C = 130, r1 = 118, r0 = 74;
    let a0 = -Math.PI / 2;
    const P = (r, a) => (C + r * Math.cos(a)).toFixed(2) + "," + (C + r * Math.sin(a)).toFixed(2);
    const arcs = it.map((x, k) => { const a1 = a0 + Math.min(0.99999, x[1] / sum) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0, p = "M" + P(r1, a0) + "A" + r1 + "," + r1 + " 0 " + big + " 1 " + P(r1, a1) + "L" + P(r0, a1) + "A" + r0 + "," + r0 + " 0 " + big + " 0 " + P(r0, a0) + "Z"; a0 = a1; return '<path class="s" data-k="' + k + '" data-n="' + esc(x[0]) + '" data-val="' + fmt(x[1]) + " · " + (x[1] / sum * 100).toFixed(1) + '%" fill="' + col(k) + '" d="' + p + '"/>'; }).join("");
    return '<div class="ch-pie"><svg viewBox="0 0 260 260" role="img">' + arcs + T(C, C + 2, fmt(sum), "big", "middle") + T(C, C + 22, cut(plain(d.series[0].name), 16), "ax", "middle") + '</svg><div class="ch-plist">' + it.map((x, k) => '<div data-k="' + k + '"><i style="background:' + col(k) + '"></i><span>' + esc(x[0]) + "</span><b>" + (x[1] / sum * 100).toFixed(x[1] / sum < 0.1 ? 1 : 0) + "%</b></div>").join("") + "</div></div>";
  }
  function scatter(rows, d) {  // 第一欄是名字、第二欄 x、第三欄 y；兩欄數字就是 x、y
    const val = nT.calc(rows), v = (r, c) => (val[r][c] != null ? val[r][c] : num(rows[r][c])), numCol = rows[0].map((_, c) => rows.slice(1).filter((_, r) => !isNaN(v(r + 1, c))).length > rows.length * 0.5), cs = numCol.map((x, c) => (x ? c : -1)).filter((c) => c >= 0), X = cs.length > 1 ? cs[0] : -1, Y = cs.length > 1 ? cs[1] : cs[0], name = numCol[0] ? -1 : 0;
    const pts = rows.slice(1).map((r, i) => ({ x: X < 0 ? i + 1 : v(i + 1, X), y: v(i + 1, Y), n: name < 0 ? "" : plain(r[0]) })).filter((p) => !isNaN(p.x) && !isNaN(p.y));
    if (!pts.length) return "";
    const nice = (a) => { const lo = Math.min(...a), hi = Math.max(...a); if (lo >= 0 && lo < (hi - lo) * 1.2) return nT.ticks(0, hi); const base = nT.ticks(0, (hi - lo) || 1), st = base[1] - base[0], o = []; for (let k = Math.floor(lo / st); k * st < hi + st; k++) o.push(+(k * st).toPrecision(12)); return o; };
    const tx = nice(pts.map((p) => p.x)), ty = nice(pts.map((p) => p.y)), W = 640, H = 330, L = Math.max(34, ...ty.map((q) => wide(axisN(q)) + 12)), B = 42, x = (q) => L + (q - tx[0]) / (tx[tx.length - 1] - tx[0]) * (W - L - 18), y = (q) => 12 + (1 - (q - ty[0]) / (ty[ty.length - 1] - ty[0])) * (H - B - 12);
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img">' + ty.map((q) => '<line class="g" x1="' + L + '" x2="' + (W - 18) + '" y1="' + y(q) + '" y2="' + y(q) + '"/>' + T(L - 8, y(q) + 4, axisN(q), "ax", "end")).join("") + tx.map((q) => T(x(q), H - B + 18, axisN(q), "ax", "middle")).join("") + T(W - 18, H - 5, X < 0 ? "" : plain(rows[0][X]), "axn", "end") + T(L, H - 5, plain(rows[0][Y]), "axn") +
      pts.map((p, i) => '<circle class="pt s" style="--i:' + i + '" r="5.5" fill="' + col(0) + '" cx="' + x(p.x).toFixed(1) + '" cy="' + y(p.y).toFixed(1) + '" data-n="' + esc(p.n || "#" + (i + 1)) + '" data-val="' + esc((X < 0 ? "" : fmt(p.x) + ", ") + fmt(p.y)) + '"/>').join("") + "</svg>";
  }

  /* ---------- 翻卡、時間軸、看板 ---------- */
  function cards(rows) {
    const it = rows.slice(1).filter((r) => r.some((s) => String(s || "").trim()));
    return '<div class="fc" data-at="0" tabindex="-1"><div class="fc-in">' + it.map((r, i) => '<div class="fc-c' + (i ? "" : " on") + '" data-tv="flip"><div class="fc-f"><em>' + esc(plain(rows[0][0] || "")) + "</em><div>" + md(r[0] || "") + '</div></div><div class="fc-b"><em>' + esc(plain(rows[0][1] || "")) + "</em><div>" + r.slice(1).filter(Boolean).map(md).join("<br>") + "</div></div></div>").join("") + '</div><div class="fc-bar tv-x"><button type="button" data-tv="fprev">' + ic("back") + '</button><span class="fc-n">1 / ' + it.length + '</span><i class="fc-p"><i style="width:' + (100 / Math.max(1, it.length)) + '%"></i></i><button type="button" data-tv="fmix" title="' + t("打散順序") + '">' + ic("shuffle") + '</button><button type="button" data-tv="fnext">' + ic("next") + "</button></div></div>";
  }
  const timeline = (rows) => '<ol class="tl">' + rows.slice(1).filter((r) => r.some((s) => String(s || "").trim())).map((r) => '<li><time>' + md(r[0] || "") + "</time><i></i><div><b>" + md(r[1] || "") + "</b>" + r.slice(2).filter((s) => String(s || "").trim()).map((s) => "<p>" + md(s) + "</p>").join("") + "</div></li>").join("") + "</ol>";
  const kanban = (rows) => '<div class="kb">' + rows[0].map((h, c) => { const it = rows.slice(1).map((r, i) => [r[c], i + 1]).filter((x) => String(x[0] || "").trim()); return '<section data-c="' + c + '"><header><i style="background:' + col([0, 3, 2, 6, 4, 1, 5, 7][c % 8]) + '"></i><b>' + md(h || "") + "</b><em>" + it.length + '</em><button type="button" class="tv-x" data-tv="kadd" title="' + t("加一張") + '">' + ic("plus") + '</button></header><div class="kb-l">' + it.map((x) => '<div class="kb-c tv-x" data-r="' + x[1] + '" data-c="' + c + '">' + md(x[0]) + "</div>").join("") + "</div></section>"; }).join("") + "</div>";

  /* ---------- 小工具和操作 ---------- */
  nT.attach = () => {};
  function at(el) { const b = el.closest(".bk-b"), ed = b && PR.nImg && PR.nImg.edOf(b); if (!ed) return null; const id = b.dataset.id; return { b, ed: ed.api, id, g: PR.blocksTableGrid(ed.api.textOf(id)), view: ed.api.viewOf(id) }; }
  const put = (c, rows, align, view) => c.ed.setText(c.id, PR.blocksGridTable(rows, align || c.g.align), view != null ? { view } : null);
  const csv = (rows, sep) => { const val = nT.calc(rows); return rows.map((r, i) => r.map((s, c) => { const x = val[i][c] != null ? String(+val[i][c].toFixed(6)) : plain(s || ""); return sep === "," && /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(sep)).join("\n"); };
  function compact(rows) {  // 看板：每一欄往上靠，空的列拿掉
    const cols = rows[0].map((_, c) => rows.slice(1).map((r) => r[c]).filter((s) => String(s || "").trim())), n = Math.max(1, ...cols.map((c) => c.length));
    return [rows[0]].concat(Array.from({ length: n }, (_, i) => cols.map((c) => c[i] || "")));
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest(".bk-b [data-tv]");
    if (!b) return;
    const k = b.dataset.tv, c = at(b);
    if (!c) return;
    e.preventDefault(); e.stopPropagation();
    if (k === "view") return PR.menu(b, VIEWS().map((v) => (v === "-" ? v : { label: v[2], icon: v[1], checked: c.view.split(/\s+/)[0] === v[0], fn: () => put(c, c.g.rows, null, v[0]) })));
    if (k === "edit") return c.ed.editCell(c.id, 1, 0);
    if (k === "sum") { const rows = c.g.rows.concat([c.g.rows[0].map((_, i) => (i ? (c.g.rows.slice(1).some((r) => !isNaN(num(r[i]))) ? "=sum" : "") : t("合計")))]); return put(c, rows); }
    if (k === "sort") { const i = +b.dataset.c, up = nT.sort(c.g.rows, i, false), same = JSON.stringify(up) === JSON.stringify(c.g.rows); return put(c, same ? nT.sort(c.g.rows, i, true) : up); }
    if (k === "more") return PR.menu(b, [
      { label: t("對調列和欄"), icon: "swap", fn: () => put(c, c.g.rows[0].map((_, i) => c.g.rows.map((r) => r[i])), []) },
      { label: t("加一列平均"), icon: "sigma", fn: () => put(c, c.g.rows.concat([c.g.rows[0].map((_, i) => (i ? (c.g.rows.slice(1).some((r) => !isNaN(num(r[i]))) ? "=avg" : "") : t("平均")))])) },
      c.view ? { label: t("在下面也放一份表格"), icon: "table", fn: () => c.ed.insertAfterId(c.id, PR.blocksGridTable(c.g.rows, c.g.align)) } : { label: t("在下面放一張圖表"), icon: "chart", fn: () => c.ed.insertAfterId(c.id, "<!-- table: bar -->\n" + PR.blocksGridTable(c.g.rows, c.g.align)) }, "-",
      { label: t("複製（貼得進試算表）"), icon: "copy", fn: () => navigator.clipboard.writeText(csv(c.g.rows, "\t")).then(() => PR.toast(t("已複製"), null, 1200)) },
      { label: t("存成 CSV"), icon: "download", fn: () => { const l = PR.el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + csv(c.g.rows, ",")], { type: "text/csv" })), download: "table.csv" }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 4000); } },
      CHART.test(c.view.split(/\s+/)[0]) ? { label: t("存成圖片"), icon: "image", fn: () => savePng(c.b.querySelector(".ch")) } : null]);
    const fc = b.closest(".fc");
    if (fc) {
      const all = Array.from(fc.querySelectorAll(".fc-c")), i = +fc.dataset.at;
      const go = (n, d) => { fc.dataset.at = n; all.forEach((x, j) => { x.classList.toggle("on", j === n); if (j === n) { x.classList.remove("flip"); x.animate([{ opacity: 0, translate: d * 30 + "px 0" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.22,1,.3,1)" }); } }); fc.querySelector(".fc-n").textContent = n + 1 + " / " + all.length; fc.querySelector(".fc-p i").style.width = (n + 1) / all.length * 100 + "%"; };
      if (k === "flip") return void b.classList.toggle("flip");
      if (k === "fnext") return go((i + 1) % all.length, 1);
      if (k === "fprev") return go((i + all.length - 1) % all.length, -1);
      if (k === "fmix") { const box = fc.querySelector(".fc-in"); all.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).forEach((x) => box.append(x[1])); const now = Array.from(fc.querySelectorAll(".fc-c")); now.forEach((x) => x.classList.remove("on", "flip")); now[0].classList.add("on"); fc.dataset.at = 0; fc.querySelector(".fc-n").textContent = "1 / " + now.length; fc.querySelector(".fc-p i").style.width = 100 / now.length + "%"; return; }
    }
    if (k === "kadd") { const col0 = +b.closest("section").dataset.c, v = await PR.promptText({ title: t("加一張"), ok: t("加入"), at: b, max: 200 }); if (!v) return; const rows = c.g.rows.map((r) => r.slice()); rows.push(rows[0].map((_, i) => (i === col0 ? v : ""))); return put(c, compact(rows)); }
  }, true);
  document.addEventListener("mousedown", (e) => { if (e.target.closest && e.target.closest(".bk-b .tv-bar, .bk-b .tv-sort, .bk-b .fc")) { e.stopPropagation(); if (!e.target.closest("[contenteditable]")) e.preventDefault(); } }, true);
  async function savePng(fig) {  // 圖表存成 PNG：樣式先算死在 SVG 裡
    const svg = fig && fig.querySelector("svg"); if (!svg) return;
    const cp = svg.cloneNode(true), A = svg.querySelectorAll("*"), B = cp.querySelectorAll("*");
    A.forEach((x, i) => { const cs = getComputedStyle(x); for (const p of ["fill", "stroke", "stroke-width", "font-size", "font-weight", "font-family", "opacity", "fill-opacity"]) B[i].style.setProperty(p, cs.getPropertyValue(p)); B[i].style.animation = "none"; if (x.matches(".hit, .cross")) B[i].style.display = "none"; });
    const [, , w, h] = svg.getAttribute("viewBox").split(" ").map(Number);
    cp.setAttribute("width", w * 2); cp.setAttribute("height", h * 2); cp.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const im = new Image(); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(cp)); await im.decode();
    const cv = document.createElement("canvas"); cv.width = w * 2; cv.height = h * 2; const x = cv.getContext("2d"); x.fillStyle = document.documentElement.dataset.theme === "dark" ? "#191919" : "#ffffff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0);
    const l = PR.el("a", { href: cv.toDataURL("image/png"), download: "chart.png" }); document.body.append(l); l.click(); l.remove();
  }
  /* 滑過圖表：準線和數字 */
  let tip = null;
  document.addEventListener("pointermove", (e) => {
    const m = e.target.closest && e.target.closest(".ch .hit, .ch .s, .ch-plist [data-k]");
    if (!m) { if (tip) { tip.remove(); tip = null; document.querySelectorAll(".ch.hov").forEach((x) => { x.classList.remove("hov"); x.querySelectorAll(".lit").forEach((y) => y.classList.remove("lit")); }); } return; }
    const fig = m.closest(".ch");
    if (!tip) { tip = PR.el("div", { class: "ch-tip" }); document.body.append(tip); }
    fig.classList.add("hov");
    fig.querySelectorAll(".lit").forEach((y) => y.classList.remove("lit"));
    if (m.dataset.i != null) {
      const d = JSON.parse(fig.dataset.d), i = +m.dataset.i, cr = fig.querySelector(".cross");
      if (cr && m.dataset.x) { cr.setAttribute("x1", m.dataset.x); cr.setAttribute("x2", m.dataset.x); }
      tip.innerHTML = "<b>" + esc(d.c[i]) + "</b>" + d.s.map((s, k) => '<span><i style="background:' + col(k) + '"></i>' + esc(s[0]) + "<em>" + (s[1][i] == null ? "—" : fmt(s[1][i])) + "</em></span>").join("");
    } else { const p = m.dataset.val ? m : fig.querySelector('.s[data-k="' + m.dataset.k + '"]'); p.classList.add("lit"); tip.innerHTML = "<b>" + esc(p.dataset.n) + "</b><span>" + esc(p.dataset.val) + "</span>"; }
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = "translate(" + Math.min(innerWidth - w - 8, e.clientX + 14) + "px," + Math.max(8, e.clientY - h - 12) + "px)";
  });
  /* 看板：卡片拖到別欄 */
  document.addEventListener("pointerdown", (e) => {
    const cd = e.target.closest && e.target.closest(".bk-b .kb-c");
    if (!cd || e.button !== 0) return;
    const c = at(cd); if (!c) return;
    e.stopPropagation();
    let g = null, spot = null;
    const mark = PR.el("i", { class: "kb-mark" });
    const mv = (ev) => {
      if (!g) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return; const r = cd.getBoundingClientRect(); g = cd.cloneNode(true); g.classList.add("ghost"); g.style.width = r.width + "px"; document.body.append(g); cd.classList.add("moving"); }
      ev.preventDefault();
      g.style.transform = "translate(" + (ev.clientX - 30) + "px," + (ev.clientY - 18) + "px) rotate(1.5deg)";
      const sec = document.elementsFromPoint(ev.clientX, ev.clientY).map((x) => x.closest && x.closest(".kb section")).find((x) => x && c.b.contains(x));
      spot = null;
      if (!sec) { mark.remove(); return; }
      const its = Array.from(sec.querySelectorAll(".kb-c:not(.moving)")), nx = its.find((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      sec.querySelector(".kb-l").insertBefore(mark, nx || null);
      spot = { c: +sec.dataset.c, k: nx ? its.indexOf(nx) : its.length };
    };
    const up = () => {
      removeEventListener("pointermove", mv, true); removeEventListener("pointerup", up, true); mark.remove();
      if (!g) { c.ed.editCell(c.id, +cd.dataset.r, +cd.dataset.c); return; }  // 沒拖動：改這一張的字
      g.remove(); cd.classList.remove("moving");
      if (!spot) return;
      const rows = c.g.rows, cols = rows[0].map((_, i) => rows.slice(1).map((r, j) => [r[i], j + 1]).filter((x) => String(x[0] || "").trim())), from = +cd.dataset.c, fi = cols[from].findIndex((x) => x[1] === +cd.dataset.r), [it] = cols[from].splice(fi, 1);
      cols[spot.c].splice(spot.k, 0, it);
      const n = Math.max(1, ...cols.map((x) => x.length));
      put(c, [rows[0]].concat(Array.from({ length: n }, (_, j) => cols.map((x) => (x[j] || [""])[0]))));
    };
    addEventListener("pointermove", mv, true); addEventListener("pointerup", up, true);
  }, true);
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
