/* 圖表：回答和筆記裡的 ```chart 區塊（寫法在 visuals.py 的 CHART）——
     bar 標題            長條（一個名稱一個數值）；數值都很接近時改成點的圖：長條一定要從 0 開始，差一點點的看不出來
                         一個名稱好幾個數值（x: PSNR, SSIM）：一欄一組長條，各有各的刻度
     line 標題           折線（x: 那一行是橫軸）
     x: 1, 2, 3          y: 單位或說明          名稱: 數值[, 數值…] [*]     * 是要強調的那一條
   數字照人寫的讀：1,281,167 是一個數；26.1M 和 800K 換算過再比長短（顯示的字不變）。
   字直接標在線的尾端，不用對圖例；滑過去看每一點的數值。顏色走 CSS 變數（figures.css），深淺色不用另外處理。
   PR.chartParse、PR.chartTicks 是純函式（tests/test_chart.cjs）。 */
(function (PR) {
  "use strict";
  const esc = (s) => PR.esc(String(s == null ? "" : s)), R = (v) => Math.round(v * 10) / 10;
  const split = (s) => s.split(/\s*[,，、|]\s*|\s{2,}/).map((x) => x.trim()).filter((x) => x !== "");
  const APART = /[,，]/, JOINED = /[,，](?!\d{3}(?!\d))/;  // 逗號後面緊接著剛好三個數字：是千分位，不是下一個數值
  const SCALE = { k: 1e3, K: 1e3, M: 1e6, B: 1e9, G: 1e9, T: 1e12, 萬: 1e4, 万: 1e4, 億: 1e8, 亿: 1e8 };
  function value(raw) {
    const v = raw.trim(), n = v.replace(/[−–](?=\d)/g, "-").replace(/(\d)[,，](?=\d{3}(?!\d))/g, "$1"), m = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(n); if (!m) return null;
    const unit = /^\s?([kKMBGT萬万億亿])(?=$|[\s)）/,，。]|i?B\b|FLOP|[Pp]aram|[一-鿿])/.exec(n.slice(m.index + m[0].length));
    return { v: +m[0], s: v.slice(0, 16), k: unit ? SCALE[unit[1]] : 1 };
  }
  /* 一行的數值怎麼切：長條一行通常只有一個數；折線照橫軸有幾個點來決定逗號是千分位還是分隔 */
  function values(raw, c) {
    const a = raw.split(APART), b = raw.split(JOINED); if (a.length === b.length) return a;
    if (c.type === "bar") return b; if (c.x.length) return a.length === c.x.length ? a : b.length === c.x.length ? b : a; return /[,，]\s/.test(raw) ? b : a;
  }
  PR.chartParse = function (src) {
    const c = { type: "", title: "", y: "", x: [], rows: [] }, raws = [];
    for (const raw of String(src || "").split("\n")) {
      const s = raw.trim(); let m; if (!s) continue;
      if (!c.type && (m = /^(bar|line|dot|column)\b\s*[:：]?\s*(.*)$/i.exec(s))) { c.type = /^line/i.test(m[1]) ? "line" : "bar"; c.title = m[2].trim(); continue; }
      if ((m = /^(?:title|標題)\s*[:：]\s*(.*)$/i.exec(s))) { c.title = m[1]; continue; }
      if ((m = /^x\s*[:：]\s*(.*)$/i.exec(s))) { c.x = split(m[1]); continue; }
      if ((m = /^y\s*[:：]\s*(.*)$/i.exec(s))) { c.y = m[1].trim(); continue; }
      m = /^(.+?)\s*[:：]\s*(.+)$/.exec(s); if (!m) continue;
      raws.push([m[1].replace(/^[-*•]\s+/, "").trim().slice(0, 60), m[2].replace(/\*\s*$/, ""), /\*\s*$/.test(m[2])]);
    }
    for (const [name, raw, star] of raws) { const vals = values(raw, c).map(value); if (vals.some(Boolean)) c.rows.push({ name, vals, star }); }
    const all = c.rows.flatMap((r) => r.vals.filter(Boolean)); if (new Set(all.map((x) => x.k)).size > 1) all.forEach((x) => { x.v *= x.k; }); all.forEach((x) => { delete x.k; });  // 單位不一樣才換算；都一樣就照原本的數字，刻度好讀
    if (!c.type) c.type = c.rows.some((r) => r.vals.length > 1) ? "line" : "bar";
    if (c.type === "line" && !c.rows.some((r) => r.vals.filter(Boolean).length > 1)) c.type = "bar";
    c.rows = c.rows.slice(0, c.type === "line" ? 6 : 14);
    return c;
  };
  /* 座標軸的刻度：整齊的數字（1、2、2.5、5 的倍數），涵蓋 lo 到 hi，大約 n 格 */
  PR.chartTicks = function (lo, hi, n) {
    if (!(hi > lo)) { const p = Math.abs(hi) * 0.1 || 1; lo -= p; hi += p; }
    const raw = (hi - lo) / (n || 4), b = Math.pow(10, Math.floor(Math.log10(raw))), k = raw / b, step = (k <= 1 ? 1 : k <= 2 ? 2 : k <= 2.5 ? 2.5 : k <= 5 ? 5 : 10) * b, out = [];
    for (let v = Math.floor(lo / step + 1e-9) * step; v <= Math.ceil(hi / step - 1e-9) * step + step * 1e-6; v += step) out.push(+v.toPrecision(12));
    return out;
  };
  const num = (v) => { const a = Math.abs(v); return a >= 1e9 ? +(v / 1e9).toPrecision(4) + "B" : a >= 1e6 ? +(v / 1e6).toPrecision(4) + "M" : a >= 10000 ? v.toLocaleString("en-US") : String(+v.toPrecision(6)); };
  const head = (c) => (c.title || c.y ? '<figcaption class="ch-h">' + (c.title ? "<b>" + (PR.md ? PR.md(c.title, { cite: false, xref: false }) : esc(c.title)) + "</b>" : "") + (c.y ? "<span>" + esc(c.y) + "</span>" : "") + "</figcaption>" : "");
  const cols = (c) => Math.max(...c.rows.map((r) => r.vals.length));
  function bars(c) {
    const n = cols(c); if (n < 2) return bar1(c, 0); const on = Array.from({ length: n }, (_, j) => j).filter((j) => c.rows.some((r) => r.vals[j]));
    return '<div class="ch-cols">' + on.map((j) => '<div class="ch-col"><em>' + esc(c.x[j] || String(j + 1)) + "</em>" + bar1(c, j) + "</div>").join("") + "</div>";
  }
  function bar1(c, j) {
    const rows = c.rows.filter((r) => r.vals[j]).map((r) => ({ r, x: r.vals[j] })), v = rows.map((q) => q.x.v), lo = Math.min(...v), hi = Math.max(...v), any = c.rows.some((r) => r.star);
    const dots = lo > 0 && rows.length > 1 && lo / hi > 0.72 && hi > lo, T = dots ? PR.chartTicks(lo - (hi - lo) * 0.25, hi, 4) : null, a = dots ? T[0] : Math.min(0, lo), b = dots ? T[T.length - 1] : Math.max(0, hi), at = (x) => ((x - a) / (b - a || 1)) * 100;
    return '<div class="ch-bars' + (dots ? " dots" : "") + '">' + rows.map((q, i) => '<div class="ch-r' + (any ? (q.r.star ? " star" : " dim") : "") + '" style="--i:' + i + ";--v:" + R(at(q.x.v)) + "%;--o:" + R(at(Math.max(a, 0) > a ? 0 : a)) + '%"><span class="n">' + esc(q.r.name) + '</span><span class="t"><i></i></span><b>' + esc(q.x.s) + "</b></div>").join("") +
      (dots ? '<div class="ch-ax"><span></span><span class="t">' + T.map((x) => '<i style="left:' + R(at(x)) + '%">' + num(x) + "</i>").join("") + "</span><b></b></div>" : "") + "</div>";
  }
  /* 折線圖的座標：寬 560、高 250，右邊留給線名 */
  function geo(c) {
    const W = 560, H = 250, n = Math.max(c.x.length, ...c.rows.map((r) => r.vals.length)), xs = Array.from({ length: n }, (_, i) => c.x[i] || String(i + 1)), nx = xs.map((s) => +s.replace(/[,%kK]/g, "")), real = n > 1 && nx.every((v, i) => Number.isFinite(v) && (!i || v > nx[i - 1]));
    const all = c.rows.flatMap((r) => r.vals.filter(Boolean).map((x) => x.v)), T = PR.chartTicks(Math.min(...all), Math.max(...all), 4), lw = Math.max(...T.map((t) => num(t).length)) * 7 + 12, name = Math.min(150, Math.max(...c.rows.map((r) => Array.from(r.name).reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? 12.5 : 7.2), 0))) + 20);
    const L = lw, Rr = W - name, t = 12, B = H - 28, px = (i) => L + 8 + (Rr - L - 16) * (n < 2 ? 0.5 : real ? (nx[i] - nx[0]) / (nx[n - 1] - nx[0]) : i / (n - 1)), py = (v) => B - ((v - T[0]) / (T[T.length - 1] - T[0])) * (B - t);
    return { W, H, n, xs, T, L, Rr, t, B, px, py };
  }
  function lines(c) {
    const g = geo(c), any = c.rows.some((r) => r.star), every = Math.ceil(g.n / 9); let hue = 1;
    const S = c.rows.map((r) => { const k = r.star ? 1 : (hue = hue >= 5 ? 2 : hue + 1), pts = r.vals.map((x, i) => (x ? [g.px(i), g.py(x.v)] : null)).filter(Boolean); return { r, k, pts, end: pts[pts.length - 1][1] }; });
    const lab = S.slice().sort((a, b) => a.end - b.end); lab.forEach((s, i) => { s.ly = Math.max(s.end, i ? lab[i - 1].ly + 17 : g.t + 4); }); for (let i = lab.length - 1, lim = g.B + 4; i >= 0; i--) { lab[i].ly = Math.min(lab[i].ly, lim); lim = lab[i].ly - 17; }
    return '<svg viewBox="0 0 ' + g.W + " " + g.H + '" role="img">' + g.T.map((v) => '<line class="gr" x1="' + g.L + '" x2="' + g.Rr + '" y1="' + R(g.py(v)) + '" y2="' + R(g.py(v)) + '"/><text class="tk" x="' + (g.L - 7) + '" y="' + R(g.py(v) + 4) + '" text-anchor="end">' + num(v) + "</text>").join("") +
      g.xs.map((s, i) => (i % every ? "" : '<text class="tk" x="' + R(g.px(i)) + '" y="' + (g.H - 8) + '" text-anchor="middle">' + esc(s) + "</text>")).join("") +
      S.slice().sort((a, b) => !!a.r.star - !!b.r.star).map((s) => '<g class="ch-s fg' + s.k + (s.r.star ? " star" : any ? " dim" : "") + '"><polyline pathLength="1" points="' + s.pts.map((p) => R(p[0]) + "," + R(p[1])).join(" ") + '"/>' + (s.pts.length < 16 ? s.pts.map((p) => '<circle cx="' + R(p[0]) + '" cy="' + R(p[1]) + '" r="' + (s.r.star ? 3.6 : 2.8) + '"/>').join("") : "") + '<text x="' + (g.Rr + 2) + '" y="' + R(s.ly + 4) + '">' + esc(s.r.name) + "</text></g>").join("") +
      '<line class="ch-x" x1="0" x2="0" y1="' + g.t + '" y2="' + g.B + '"/></svg><div class="ch-tip"></div>';
  }
  const memo = new Map();
  PR.chartHtml = function (src) {
    if (memo.has(src)) { const m = memo.get(src), e = performance.now() - m.at; return m.html.replace('class="md-chart', 'style="--e:' + Math.round(Math.min(e, 4000)) + 'ms" class="md-chart'); }  // 回答還在寫時會一直重排：動畫從已經播到的地方接下去
    const c = PR.chartParse(src); if (!c.rows.length) return "";
    const html = '<figure class="md-chart ' + c.type + '" data-chart="' + esc(src) + '">' + head(c) + (c.type === "line" ? lines(c) : bars(c)) + "</figure>";
    if (memo.size > 200) memo.clear();
    memo.set(src, { html, at: performance.now() }); return html;
  };
  if (typeof document === "undefined" || !document.addEventListener) return;
  let on = null; const info = new WeakMap();
  const off = () => { if (on) on.classList.remove("at"); on = null; };
  document.addEventListener("pointermove", (e) => {
    const f = e.target.closest && e.target.closest(".md-chart.line"); if (!f) return off();
    let d = info.get(f); if (!d) { const c = PR.chartParse(f.dataset.chart); d = { c, g: geo(c) }; info.set(f, d); }
    const svg = f.querySelector("svg"), b = svg.getBoundingClientRect(), o = f.getBoundingClientRect(), z = o.width / f.offsetWidth || 1, k = b.width / d.g.W, x = (e.clientX - b.left) / k;  // z：放大看的時候整張圖有縮放
    if (x < d.g.L - 6 || x > d.g.Rr + 10) return off();
    let i = 0; for (let j = 1; j < d.g.n; j++) if (Math.abs(d.g.px(j) - x) < Math.abs(d.g.px(i) - x)) i = j;
    if (on === f && f.dataset.i === String(i)) return; on = f; f.dataset.i = i; f.classList.add("at");
    const l = f.querySelector(".ch-x"), tip = f.querySelector(".ch-tip"), px = d.g.px(i); l.setAttribute("x1", px); l.setAttribute("x2", px);
    tip.innerHTML = "<b>" + esc(d.g.xs[i]) + "</b>" + d.c.rows.filter((r) => r.vals[i]).sort((a, b) => b.vals[i].v - a.vals[i].v).map((r) => "<span><i>" + esc(r.name) + "</i>" + esc(r.vals[i].s) + "</span>").join("");
    tip.style.transform = "translateX(" + (px > d.g.W * 0.55 ? "calc(-100% - 12px)" : "12px") + ")"; tip.style.left = (b.left - o.left + px * k) / z + "px"; tip.style.top = (b.top - o.top) / z + 8 + "px";
  }, { passive: true });
})(window.PR);
