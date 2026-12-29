/* 在 PDF 上選字。
   游標落在哪個字，照 PDF 真正的字框算，不用瀏覽器的判斷（它看的是透明文字的縫隙：字的寬度和 PDF 不一樣就會偏，點在字的右半邊會算到下一個字）。
   點兩下：那個詞（中文照斷詞，行尾斷開的英文字接起來算同一個詞）。點三下：整句。點四下：整段。⇧＋點一下：接著選到那裡。
   拖動：從哪個字縫到哪個字縫；拖到詞的頭尾只差一個字母時對齊整個詞（拖到一半按住 ⌥ 就完全照游標；一開始就按 ⌥ 是圈選，circle.js）。
   選好以後頭尾可以再拖，⇧＋方向鍵一個字一個字調。畫過的線點一下，也能拖頭尾改範圍。
   選取的範圍自己畫（.pv-sel，一整塊圓角的形狀）；瀏覽器的選取同時設好，⌘C、選字工具列、問 AI 都照舊。
   前半是純函式（tests/test_pdfpick.cjs）：L＝{chars, segs, aspect}（pdftext.js），位置＝[第幾行, 第幾個字的前面]。 */
(function (PR) {
  "use strict";
  const CJK = /[\u2e80-\u2fdf\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/, LATIN = /[A-Za-z0-9\u00c0-\u024f]/, CTRL = /^[\u0000-\u001f\u00ad]$/, SOFT = /[\u0002\u00ad]$/;
  const WORD = /[\p{L}\p{N}]/u;
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
  const chOf = (L, k, q) => { const i = L.segs[k].items[q]; return i == null ? "" : i < 0 ? " " : L.chars[i][0]; };

  /* 第 k 行每個字的框 [x0, x1, y0, y1]；補的空格是前後兩個字中間那一段 */
  function cells(L, k) {
    const s = L.segs[k];
    if (s.cells) return s.cells;
    const it = s.items, out = it.map((i) => (i < 0 ? null : [L.chars[i][1], L.chars[i][3], L.chars[i][2], L.chars[i][4]]));
    out.forEach((c, q) => { if (!c) { const a = out[q - 1], b = out[q + 1]; out[q] = [a ? a[1] : b ? b[0] : s.x0, b ? b[0] : a ? a[1] : s.x1, s.y0, s.y1]; } });
    return (s.cells = out);
  }
  /* 每一欄管到哪裡 {欄: [左, 右]}：單欄是整頁寬；雙欄從中間那條空隙分開（mid 是空隙的左右緣） */
  function cols(L) {
    if (L.cols) return L.cols;
    let l1 = 0, r0 = 1, two = false;
    for (const s of L.segs) { const key = s.key ? s.key[1] : 0; if (key === 1) { two = true; r0 = Math.min(r0, s.x0); } else if (key === 0) l1 = Math.max(l1, s.x1); }
    const m = (Math.min(l1, r0) + r0) / 2;
    return (L.cols = two ? { "-1": [0, 1], 0: [0, m], 1: [m, 1], mid: [Math.min(l1, r0), r0] } : { "-1": [0, 1], 0: [0, 1], mid: null });
  }
  /* 這一點算哪一行：同一列、同一欄的優先（指在短行右邊的空白也是那一行），行和行中間取近的。home：從哪一行開始拖的，那一欄優先 */
  function lineAt(L, x, y, home) {
    const A = L.aspect || 1.294, C = cols(L), hk = home != null && L.segs[home] && L.segs[home].key ? L.segs[home].key[1] : null;
    let best = -1, cost = Infinity;
    L.segs.forEach((s, k) => {
      const key = s.key ? s.key[1] : 0, col = C[key], dy = Math.max(s.y0 - y, y - s.y1, 0) * A;
      let dx = Math.max(s.x0 - x, x - s.x1, 0);
      if (dx) dx *= (key === hk && C.mid && x > C.mid[0] && x < C.mid[1]) || (x >= col[0] && x <= col[1] && !(hk != null && hk !== key && C.mid && x > C.mid[0] && x < C.mid[1])) ? 0.05 : 1;
      const c = dx + dy * 3 + Math.abs(y - (s.y0 + s.y1) / 2) * A * 0.02;
      if (c < cost) { cost = c; best = k; }
    });
    return best;
  }
  /* 這一點上的字：[行, 第幾個]；空白的地方回 null（差半個字以內算點到） */
  function glyphAt(L, x, y) {
    const k = lineAt(L, x, y);
    if (k < 0) return null;
    const s = L.segs[k], A = L.aspect || 1.294, h = s.y1 - s.y0, C = cells(L, k);
    if (Math.max(s.y0 - y, y - s.y1, 0) > h * 0.35) return null;
    let q = -1, cost = Infinity;
    C.forEach(([x0, x1, y0, y1], i) => {
      if (/^\s?$/.test(chOf(L, k, i))) return;
      const dx = Math.max(x0 - x, x - x1, 0), dy = Math.max(y0 - y, y - y1, 0) * A;
      const c = dx * 4 + dy + (x1 - x0) * (y1 - y0) * 0.5 + (WORD.test(chOf(L, k, i)) ? 0 : 2e-4);  // 疊在一起的（上下標）取小的那個；字母和標點疊到一點的取字母
      if (dx <= h * A * 0.55 && c < cost) { cost = c; q = i; }
    });
    return q < 0 ? null : [k, q];
  }
  /* 這一點在哪兩個字中間：[行, 第幾個字的前面] */
  function caretAt(L, x, y, home) {
    const k = lineAt(L, x, y, home);
    if (k < 0) return null;
    const s = L.segs[k], C = cells(L, k), n = C.length, h = s.y1 - s.y0;
    if (y - s.y1 > h * 1.2 || x >= s.x1) return [k, n];
    if (s.y0 - y > h * 1.2 || x <= s.x0) return [k, 0];
    let q = -1, cost = Infinity;
    C.forEach(([x0, x1, y0, y1], i) => {
      const dx = Math.max(x0 - x, x - x1, 0), c = dx * 10 + (y >= y0 && y <= y1 ? 0 : 0.002) + (x1 - x0) * (y1 - y0) * 0.1;
      if (c < cost) { cost = c; q = i; }
    });
    return [k, x > (C[q][0] + C[q][1]) / 2 ? q + 1 : q];
  }

  /* ---------- 段落、把幾行接成一串字 ---------- */
  const BULLET = /^\s*(?:[•·▪■◦○●‣➢✓–—*]|\(?[0-9ivx]{1,3}[.)]\s|\[\d+\])/;
  const lineText = (L, k) => { const s = L.segs[k]; return s.t != null ? s.t : (s.t = s.items.map((i, q) => chOf(L, k, q)).join("")); };
  /* 第 k+1 行是不是接著第 k 行（同一段） */
  function follows(L, k) {
    const a = L.segs[k], b = L.segs[k + 1];
    if (!a || !b || (a.key && b.key && (a.key[0] !== b.key[0] || a.key[1] !== b.key[1]))) return false;
    const ha = a.y1 - a.y0, hb = b.y1 - b.y0, h = Math.min(ha, hb), ta = lineText(L, k), tb = lineText(L, k + 1);
    if (Math.max(ha, hb) / h > 1.4 || b.y0 - a.y0 < h * 0.45 || b.y0 - a.y1 > h * 0.8 || BULLET.test(tb)) return false;
    const over = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    if (over < 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) return false;
    const mid = Math.abs(a.x0 + a.x1 - b.x0 - b.x1) / 2 < 0.008, ends = /[.!?:。！？：]["”’)\]]?\s*$/.test(ta);
    if (!mid && !BULLET.test(ta) && b.x0 > a.x0 + 0.012 && (ends || b.x0 > a.x0 + 0.02)) return false;  // 下一行縮排：新的一段
    return !(ends && a.x1 < b.x1 - 0.08);  // 上一行提早結束
  }
  function paraAt(L, k) {
    let a = k, b = k;
    while (a > 0 && k - a < 60 && follows(L, a - 1)) a--;
    while (b < L.segs.length - 1 && b - k < 60 && follows(L, b)) b++;
    return [a, b];
  }
  /* 行尾的連字號是斷字還是本來就有：看同一份文件裡哪一種寫法出現過（vocab：小寫的詞 → 次數） */
  let vocab = null;
  function split(a, b) {
    if (!vocab || a.length < 2 || b.length < 2) return false;
    const x = a.toLowerCase(), y = b.toLowerCase(), whole = vocab.get(x + y) || 0, hyph = vocab.get(x + "-" + y) || 0;
    if (whole || hyph) return whole >= hyph;
    return !(vocab.has(x) && vocab.has(y));
  }
  /* 第 k0–k1 行接成一串：{t, map}，map[i]＝第 i 個字元是 [行, 第幾個]（行和行中間補的空格是 null） */
  function flowOf(L, k0, k1) {
    let t = "", map = [], soft = false;
    for (let k = k0; k <= k1; k++) {
      const line = lineText(L, k);
      if (t && !soft && !/\s$/.test(t)) {
        const head = (/^[a-z\u00df-\u024f]+/.exec(line) || [""])[0], tail = (/([A-Za-z\u00c0-\u024f]+)-$/.exec(t) || ["", ""])[1];
        if (head && tail && split(tail, head)) { t = t.slice(0, -1); map.pop(); }
        else if (!(head && tail) && !(CJK.test(t.slice(-1)) && CJK.test(line[0] || ""))) { t += " "; map.push(null); }
      }
      soft = SOFT.test(line);
      L.segs[k].items.forEach((i, q) => { const ch = chOf(L, k, q); if (CTRL.test(ch)) return; for (let u = 0; u < ch.length; u++) map.push([k, q]); t += ch; });
    }
    return { t, map };
  }
  const span = (map, a, b) => {  // 字串的第 [a, b) 個字 → 兩個位置
    while (a < b && !map[a]) a++;
    while (b > a && !map[b - 1]) b--;
    return a < b ? [map[a], [map[b - 1][0], map[b - 1][1] + 1]] : null;
  };
  const indexIn = (map, g) => map.findIndex((m) => m && m[0] === g[0] && m[1] === g[1]);

  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("zh-Hant", { granularity: "word" }) : null;
  /* 一串字裡第 i 個字所在的詞：[起, 訖) */
  function wordIn(t, i) {
    if (seg) { const w = seg.segment(t).containing(i); if (w) return [w.index, w.index + w.segment.length]; }
    if (!LATIN.test(t[i] || "")) return [i, i + 1];
    let a = i, b = i + 1;
    while (a > 0 && LATIN.test(t[a - 1])) a--;
    while (b < t.length && LATIN.test(t[b])) b++;
    return [a, b];
  }
  const ABBR = /(?:\b(?:e\.g|i\.e|cf|vs|al|etc|Fig|Figs|Eq|Eqs|Sec|Secs|Tab|Tabs|Ref|Refs|No|Nos|Dr|Mr|Ms|Mrs|Prof|St|Jr|resp|approx|Thm|Def|Prop|Lem|Alg|App|Ch|Vol|pp|ed|eds|w\.r\.t|i\.i\.d|a\.k\.a)|(?:^|[\s(])[A-Z])\.$/;
  /* 一句一句：[[起, 訖)…]。縮寫、名字的縮寫、小數點不算句尾 */
  function sents(t) {
    const out = [], add = (a, b) => { while (a < b && /\s/.test(t[a])) a++; while (b > a && /\s/.test(t[b - 1])) b--; if (a < b) out.push([a, b]); };
    let a = 0;
    for (let i = 0; i < t.length; i++) {
      if (!/[.!?。！？]/.test(t[i])) continue;
      let j = i + 1;
      while (j < t.length && /[.!?。！？"')\]”’」』）]/.test(t[j])) j++;
      if (!/[。！？]/.test(t[i])) {
        if (j < t.length && !/\s/.test(t[j]) && !CJK.test(t[j])) continue;
        const next = /\S/.exec(t.slice(j));
        if (next && !/[A-Z0-9“"‘(\[\u3400-\u9fff\u00c0-\u00de]/.test(next[0])) continue;
        if (t[i] === "." && ABBR.test(t.slice(Math.max(a, i - 14), i + 1))) continue;
      }
      add(a, j); a = j; i = j - 1;
    }
    add(a, t.length);
    return out;
  }
  /* 那個字所在的詞、句子、段落：[從, 到] 兩個位置 */
  /* 上標（註腳的 1、作者單位的 1,2,3）黏在詞的前後：不算同一個詞。c 比旁邊的字 r 小一截、底線（字框底往上兩成二）也抬高了；
     下標（x 的 i）和詞裡面的小型大寫字底線沒有抬高，不算 */
  const tall = (c) => c[3] - c[2], raised = (c, r) => tall(c) < tall(r) * 0.86 && r[3] - c[3] - 0.22 * (tall(r) - tall(c)) > tall(r) * 0.1;
  function apart(L, f, a, b, i) {
    const box = (j) => { const m = f.map[j]; return m && cells(L, m[0])[m[1]]; }, top = Math.max(...f.map.slice(a, b).map((m) => (m ? tall(cells(L, m[0])[m[1]]) : 0))), flag = [];
    for (let j = a; j < b; j++) {  // 和同一行裡最近的那個正常大小的字比
      const c = box(j); flag[j] = false; if (!c || tall(c) >= top * 0.86) continue;
      for (let d = 1; d < b - a; d++) { const r = [j - d, j + d].filter((u) => u >= a && u < b && f.map[u] && f.map[u][0] === f.map[j][0]).map(box).find((q) => tall(q) >= top * 0.86); if (r) { flag[j] = raised(c, r); break; } }
    }
    for (let j = a, k; j < b; j = k) { k = j + 1; if (!flag[j]) continue; while (k < b && flag[k]) k++; if (/^[A-Za-z]{2,}$/.test(f.t.slice(j, k))) flag.fill(false, j, k); }  // 1st、2nd 的 st、nd 是同一個詞
    let x = i, y = i + 1; const go = (u) => flag[u] === flag[i] && (!flag[i] || WORD.test(f.t[u])); while (x > a && go(x - 1)) x--; while (y < b && go(y)) y++;
    return [x, y];
  }
  function wordAt(L, g) {
    const [p0, p1] = paraAt(L, g[0]), f = flowOf(L, Math.max(p0, g[0] - 1), Math.min(p1, g[0] + 1)), i = indexIn(f.map, g);
    if (i < 0) return [g, [g[0], g[1] + 1]];
    const [a, b] = apart(L, f, ...wordIn(f.t, i), i);
    return span(f.map, a, b);
  }
  function sentAt(L, g) {
    const f = flowOf(L, ...paraAt(L, g[0])), i = indexIn(f.map, g), s = i < 0 ? null : sents(f.t).find(([a, b]) => i >= a && i < b);
    return s ? span(f.map, s[0], s[1]) : wordAt(L, g);
  }
  const paraOf = (L, g) => { const [a, b] = paraAt(L, g[0]); return [[a, 0], [b, L.segs[b].items.length]]; };

  /* 拖動時差一個字母：對齊整個詞。兩頭在同一個詞裡就照選的 */
  function tidy(L, a, b) {
    const at = ([k, q]) => {  // 上標不算：拖到詞尾才不會把後面的註腳編號也吸進來
      const n = L.segs[k].items.length, C = cells(L, k), same = (u, v) => u < 0 || v >= n || !(raised(C[u], C[v]) || raised(C[v], C[u])); let l = q, r = q;
      while (l > 0 && LATIN.test(chOf(L, k, l - 1)) && same(l - 1, l)) l--; while (r < n && LATIN.test(chOf(L, k, r)) && same(r - 1, r)) r++; return [l, r];
    };
    const wa = at(a), wb = at(b);
    if (a[0] === b[0] && wa[0] === wb[0] && wa[1] === wb[1]) return [a, b];
    const fix = ([k, q], [l, r]) => { if (r - l < 3 || q === l || q === r) return [k, q]; if (q - l === 1) return [k, l]; if (r - q === 1) return [k, r]; return [k, q]; };
    return [fix(a, wa), fix(b, wb)];
  }

  /* ---------- 範圍 → 框、形狀 ---------- */
  /* 第 k 行的框上下各能到哪裡：和同一欄上下一行疊到的地方各讓一半（字框高過行距的字型，標線才不會蓋到隔壁行） */
  function room(L, k) {
    const s = L.segs[k];
    if (s.room) return s.room;
    let top = -1, bot = 2;
    for (const j of [k - 1, k + 1]) {
      const p = L.segs[j];
      if (!p || Math.min(p.x1, s.x1) - Math.max(p.x0, s.x0) <= 0) continue;
      if (j < k && p.y0 < s.y0 && p.y1 > s.y0 && p.y1 < s.y1) top = (p.y1 + s.y0) / 2;
      if (j > k && p.y1 > s.y1 && p.y0 < s.y1 && p.y0 > s.y0) bot = (p.y0 + s.y1) / 2;
    }
    return (s.room = [top, bot]);
  }
  const f4 = (v) => +v.toFixed(4);
  /* 從 a 到 b 每一行一個框；頭尾的空白不算 */
  function rectsOf(L, a, b) {
    const out = [];
    for (let k = a[0]; k <= b[0]; k++) {
      const C = cells(L, k), [top, bot] = room(L, k);
      let q0 = k === a[0] ? a[1] : 0, q1 = k === b[0] ? b[1] : C.length;
      while (q0 < q1 && /^\s?$/.test(chOf(L, k, q0))) q0++;
      while (q1 > q0 && (k === b[0] ? /^[\s\u0002\u00ad]?$/ : /^\s?$/).test(chOf(L, k, q1 - 1))) q1--;  // 行尾的連字號：接到下一行時一起標
      if (q0 >= q1) continue;
      let x0 = 2, y0 = 2, x1 = -1, y1 = -1;
      for (let q = q0; q < q1; q++) { const c = C[q]; if (L.segs[k].items[q] < 0) continue; x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[1]); y0 = Math.min(y0, c[2]); y1 = Math.max(y1, c[3]); }
      out.push([f4(x0), f4(Math.max(y0, top)), f4(x1), f4(Math.min(y1, bot))]);
    }
    return out;
  }
  /* 一行一行的框接成幾塊圓角的形狀（SVG path；座標 0–1000 × 0–1000·aspect） */
  function pathOf(rects, A, pad, rad) {
    const W = 1000, H = 1000 * A, P = pad == null ? 1.4 : pad, R = rad == null ? 3.4 : rad, groups = [];
    for (const [x0, y0, x1, y1] of rects) {
      const r = [x0 * W - P, y0 * H, x1 * W + P, y1 * H], g = groups[groups.length - 1], l = g && g[g.length - 1];
      if (l && r[1] - l[3] < (l[3] - l[1]) * 0.75 && r[1] > l[1] && Math.min(l[2], r[2]) - Math.max(l[0], r[0]) > 2) { l[3] = r[1] = (l[3] + r[1]) / 2; g.push(r); } else groups.push([r]);
    }
    return groups.map((g) => {
      const pts = [];
      g.forEach((r) => pts.push([r[2], r[1]], [r[2], r[3]]));
      g.slice().reverse().forEach((r) => pts.push([r[0], r[3]], [r[0], r[1]]));
      const c = pts.filter((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return !((Math.abs(a[0] - p[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01) || (Math.abs(a[1] - p[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01)); });
      let d = "";
      c.forEach((p, i) => {
        const a = c[(i + c.length - 1) % c.length], b = c[(i + 1) % c.length], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), r = Math.min(R, la / 2, lb / 2);
        const q = [p[0] + ((a[0] - p[0]) / (la || 1)) * r, p[1] + ((a[1] - p[1]) / (la || 1)) * r], e = [p[0] + ((b[0] - p[0]) / (lb || 1)) * r, p[1] + ((b[1] - p[1]) / (lb || 1)) * r];
        d += (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1) + "Q" + p[0].toFixed(1) + " " + p[1].toFixed(1) + " " + e[0].toFixed(1) + " " + e[1].toFixed(1);
      });
      return d + "Z";
    }).join("");
  }
  /* 字元編號 → 位置；存著的範圍 [起, 訖) 換回來用 */
  function posOf(L, i) { for (let k = 0; k < L.segs.length; k++) { const q = L.segs[k].items.indexOf(i); if (q >= 0) return [k, q]; } return null; }
  PR.pdfPick = { cmp, cells, lineAt, glyphAt, caretAt, wordAt, sentAt, paraAt, paraOf, sents, wordIn, tidy, rectsOf, pathOf, posOf, flowOf, split, setVocab: (m) => (vocab = m), chOf };

  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const body = document.body, sc = PR.$(".pv-scroll"), S = PR.state, NS = "http://www.w3.org/2000/svg";
  const entryOf = (n) => (PR.pageNodes ? PR.pageNodes()[n - 1] : null);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let sel = null, drag = null, raf = 0, grab = null, edit = null;  // sel：{page, a, b}（a 是起點、b 是現在這頭）；edit：正在改範圍的那條線

  /* 認得斷字要的詞：看過的頁上的詞 */
  const read = new Set();
  function learn() {
    if (!vocab) vocab = new Map();
    for (const e of PR.pageNodes ? PR.pageNodes() : []) {
      const n = +e.node.dataset.n, L = PR.pdfData(n);
      if (!L || read.has(n)) continue;
      read.add(n);
      L.segs.forEach((s, k) => {
        const words = lineText(L, k).toLowerCase().match(/[a-z\u00df-\u024f]+(?:-[a-z\u00df-\u024f]+)*/g) || [], cut = /[-\u0002\u00ad]\s*$/.test(lineText(L, k)), prev = k && /[-\u0002\u00ad]\s*$/.test(lineText(L, k - 1));
        words.forEach((w, i) => { if ((cut && i === words.length - 1) || (prev && !i)) return; vocab.set(w, (vocab.get(w) || 0) + 1); if (w.includes("-")) w.split("-").forEach((x) => vocab.set(x, (vocab.get(x) || 0) + 1)); });
      });
    }
    return vocab;
  }
  PR.pdfVocab = learn;
  PR.on("pages-built", () => { read.clear(); vocab = null; sel = null; });

  /* ---------- 畫出來 ---------- */
  function layer(page) {
    const e = entryOf(page);
    if (!e) return null;
    if (e.sel && e.sel.isConnected) return e.sel;
    const s = document.createElementNS(NS, "svg"), L = PR.pdfData(page);
    s.setAttribute("class", "pv-sel"); s.setAttribute("aria-hidden", "true"); s.setAttribute("preserveAspectRatio", "none");
    s.setAttribute("viewBox", "0 0 1000 " + (1000 * ((L && L.aspect) || PR.pageAspect(e.node))).toFixed(1));
    s.append(document.createElementNS(NS, "path"));
    e.node.insertBefore(s, e.marks && e.marks.parentNode === e.node ? e.marks : null);
    return (e.sel = s);
  }
  const wipe = () => PR.$$(".pv-sel path[d]").forEach((p) => p.removeAttribute("d"));
  function grips(page, rects, id) {
    const e = entryOf(page);
    PR.$$(".pv-grip").forEach((g) => { if (!rects || g.parentNode !== (e && e.node) || g.dataset.note !== (id || "")) g.remove(); });
    if (!rects || !rects.length || !e) return;
    [rects[0], rects[rects.length - 1]].forEach((r, i) => {
      let g = PR.$(':scope > .pv-grip[data-g="' + i + '"]', e.node);
      if (!g) { g = PR.el("i", { class: "pv-grip", "data-g": String(i), "data-note": id || "" }); e.node.append(g); }
      g.style.cssText = "left:" + (r[i ? 2 : 0] * 100).toFixed(3) + "%;top:" + (r[1] * 100).toFixed(3) + "%;height:" + ((r[3] - r[1]) * 100).toFixed(3) + "%";
    });
  }
  /* pop：點兩下、三下選到的，從點的地方展開 */
  function paint(page, a, b, pop) {
    const L = PR.pdfData(page), s = layer(page);
    if (!L || !s) return;
    const [x, y] = cmp(a, b) <= 0 ? [a, b] : [b, a], rects = rectsOf(L, x, y), path = s.firstChild, d = pathOf(rects, L.aspect);
    PR.$$(".pv-sel path[d]").forEach((p) => p !== path && p.removeAttribute("d"));
    if (path.getAttribute("d") !== d) path.setAttribute("d", d);
    grips(page, rects, "");
    if (pop && !still()) {
      const w = "translate(" + pop[0] * 1000 + "px," + pop[1] * 1000 * L.aspect + "px)", back = "translate(" + -pop[0] * 1000 + "px," + -pop[1] * 1000 * L.aspect + "px)";
      path.animate([{ transform: w + " scale(.72,.86) " + back, opacity: 0.25 }, { transform: w + " scale(1.012,1.03) " + back, opacity: 1, offset: 0.62 }, { transform: w + " scale(1) " + back, opacity: 1 }], { duration: 170, easing: "cubic-bezier(.2,.8,.3,1)" });
    }
  }

  /* ---------- 和瀏覽器的選取互相對上 ---------- */
  function domAt(page, [k, q]) {
    const L = PR.pdfData(page), e = entryOf(page), t = e.text.children[k].firstChild;
    let off = 0;
    for (let i = 0; i < q; i++) off += chOf(L, k, i).length;
    return [t, Math.min(off, t.length)];
  }
  function select(page, a, b, pop) {
    const e = entryOf(page);
    if (!e || !e.text || !PR.pdfData(page)) return;
    if (!cmp(a, b)) { clear(); return; }
    sel = { page, a, b };
    if (!e.text.isConnected) PR.parkTextLayers(PR.pageNodes(), page, page);
    getSelection().setBaseAndExtent(...domAt(page, a), ...domAt(page, b));
    paint(page, a, b, pop);
  }
  function clear() { sel = null; wipe(); grips(); const s = getSelection(); if (s && s.rangeCount && !s.isCollapsed) s.removeAllRanges(); }
  PR.pdfSelect = select;
  document.addEventListener("selectionchange", () => {
    if (drag) return;
    const r = PR.pdfSelPos ? PR.pdfSelPos() : null;
    if (!r) { if (sel) { sel = null; wipe(); if (!edit) grips(); } return; }
    if (sel && sel.page === r.page && ((!cmp(sel.a, r.a) && !cmp(sel.b, r.b)) || (!cmp(sel.a, r.b) && !cmp(sel.b, r.a)))) return;
    sel = { page: r.page, a: r.a, b: r.b };
    paint(r.page, r.a, r.b);
  });

  /* ---------- 滑鼠 ---------- */
  const MODES = ".ink-mode, .region-mode, .circle-mode, .circling, .text-mode, .link-mode";
  const pageOf = (e) => {
    const t = e.target, p = t && t.closest && t.closest("#pageview .pv-page");
    if (!p || body.matches(MODES)) return null;
    return t === p || t.parentNode === p && t.tagName === "IMG" || t.closest(".pv-text, .pv-hl, .pv-sel, .pv-grip") ? p : null;
  };
  const at = (page, x, y) => { const r = entryOf(page).node.getBoundingClientRect(); return [(x - r.left) / r.width, (y - r.top) / r.height]; };
  /* 這次滑鼠事件指著哪個字（[行, 第幾個]），沒有回 null */
  PR.pdfGlyph = function (e) { const p = e.target && e.target.closest && e.target.closest("#pageview .pv-page"), L = p && PR.pdfData(+p.dataset.n); return L ? glyphAt(L, ...at(+p.dataset.n, e.clientX, e.clientY)) : null; };
  const inside = (g) => { if (!g || !sel) return false; const [a, b] = cmp(sel.a, sel.b) <= 0 ? [sel.a, sel.b] : [sel.b, sel.a]; return cmp(g, a) >= 0 && cmp(g, b) < 0; };
  const unitAt = (L, g, mode) => (mode === "word" ? wordAt(L, g) : mode === "sent" ? sentAt(L, g) : paraOf(L, g));

  document.addEventListener("mousedown", (e) => {
    grab = null;
    if (e.button !== 0 || e.defaultPrevented || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) { if (e.button === 2) held(e); return; }
    const p = pageOf(e), grip = e.target.closest && e.target.closest(".pv-grip");
    if (edit && !grip && !(e.target.closest && e.target.closest("#popover"))) endEdit();
    if (!p) return;
    const page = +p.dataset.n, L = PR.pdfData(page);
    if (!L || !L.segs.length || (e.ctrlKey && navigator.platform.startsWith("Mac"))) return;
    const [x, y] = at(page, e.clientX, e.clientY), g = glyphAt(L, x, y);
    learn();
    // 點在選起來的字上：可能是要把它拖走（拖到對話、筆記），先不清
    if (e.detail === 1 && !grip && !e.shiftKey && inside(g)) {
      grab = { page, sel: Object.assign({}, sel), x: e.clientX, y: e.clientY };
      const t = entryOf(page).text;
      t.draggable = true;
      return;
    }
    e.preventDefault();
    const f = document.activeElement;
    if (f && f !== body && f.blur) f.blur();
    window.focus();
    drag = { page, L, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, mode: "char", moved: false, free: e.altKey, base: null, note: null };
    if (grip) {
      const id = grip.dataset.note, other = grip.dataset.g === "0" ? 1 : 0, r = id ? edit && [edit.a, edit.b] : sel && (cmp(sel.a, sel.b) <= 0 ? [sel.a, sel.b] : [sel.b, sel.a]);
      if (!r) { drag = null; return; }
      drag.base = [r[other], r[other]]; drag.note = id || null; drag.grip = true; drag.was = r;
      body.classList.add("pv-gripping");
    } else if (e.shiftKey && sel && sel.page === page) {
      const c = caretAt(L, x, y, sel.a[0]);
      drag.base = [sel.a, sel.a]; drag.moved = true; drag.a = sel.a; drag.b = c; if (cmp(sel.a, c)) paint(page, sel.a, c);
    } else if (e.detail >= 2) {
      if (!g) { drag = null; clear(); return; }  // 空白的地方點兩下：不選字（在那裡寫字，pagetext.js）
      drag.mode = e.detail === 2 ? "word" : e.detail === 3 ? "sent" : "para";
      drag.base = unitAt(L, g, drag.mode); drag.a = drag.base[0]; drag.b = drag.base[1]; drag.moved = true;
      paint(page, drag.a, drag.b, [x, y]);
    } else {
      clear();
      drag.base = start(L, x, y);
    }
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
    if (!raf) raf = requestAnimationFrame(scrollEdge);
  });
  /* 從哪裡開始：指在字上、或那一列旁邊的空白都算；離字很遠（圖的中間）就等拖到字上再開始 */
  function start(L, x, y) {
    const k = lineAt(L, x, y);
    if (k < 0) return null;
    const s = L.segs[k], h = s.y1 - s.y0, dy = Math.max(s.y0 - y, y - s.y1, 0), dx = Math.max(s.x0 - x, x - s.x1, 0);
    if (dy > h * 0.9 || dx > 0.16) return null;
    const c = caretAt(L, x, y);
    return [c, c];
  }
  function update() {
    const d = drag, L = d.L, [x, y] = at(d.page, d.x, d.y);
    if (!d.base) { d.base = start(L, x, y); if (!d.base) return; }
    const end = L.segs.length - 1, home = d.base[0][0];
    let a, b;
    if (d.mode === "char") {
      let c = y > 1.02 ? [end, L.segs[end].items.length] : y < -0.02 ? [0, 0] : caretAt(L, x, y, home);
      a = d.base[0]; b = c;
      if (!d.free && cmp(a, b)) { const back = cmp(a, b) > 0, [p, q] = back ? tidy(L, b, a) : tidy(L, a, b); if (d.grip) b = back ? p : q; else [a, b] = back ? [q, p] : [p, q]; }
    } else {
      const g = glyphAt(L, x, y), c = caretAt(L, x, y, home), u = g ? unitAt(L, g, d.mode) : [c, c];
      if (cmp(u[0], d.base[0]) < 0) { a = d.base[1]; b = u[0]; } else { a = d.base[0]; b = cmp(u[1], d.base[1]) > 0 ? u[1] : d.base[1]; }
    }
    if (d.a && !cmp(a, d.a) && d.b && !cmp(b, d.b)) return;
    d.a = a; d.b = b;
    if (d.note) preview(a, b); else if (cmp(a, b)) paint(d.page, a, b); else { wipe(); grips(); }
  }
  let queued = 0;
  function move(e) {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY; drag.free = e.altKey;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 3) return;
    if (!drag.moved) { drag.moved = true; body.classList.add("pv-picking"); }
    e.preventDefault();
    if (!queued) queued = requestAnimationFrame(() => { queued = 0; if (drag) update(); });
  }
  function up(e) {
    window.removeEventListener("mousemove", move, true); window.removeEventListener("mouseup", up, true);
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    const d = drag;
    if (!d) return;
    if (e) e.preventDefault();  // 第一下點在選起來的字上時，瀏覽器會在放開的時候把選取收掉
    if (d.moved && e && (e.clientX !== d.x0 || e.clientY !== d.y0)) { d.x = e.clientX; d.y = e.clientY; update(); }
    drag = null;
    body.classList.remove("pv-picking", "pv-gripping");
    if (d.note) { if (d.moved) saveEdit(d); return; }
    if (d.moved && d.a && d.b && cmp(d.a, d.b)) select(d.page, d.a, d.b);
    else if (!d.grip) clear();
  }
  /* 拖到捲動區的上下緣：跟著捲 */
  function scrollEdge() {
    raf = 0;
    if (!drag) return;
    if (drag.moved && drag.mode) {
      const r = sc.getBoundingClientRect(), y = drag.y, d = y < r.top + 44 ? y - r.top - 44 : y > r.bottom - 44 ? y - r.bottom + 44 : 0;
      if (d && (drag.x !== drag.x0 || drag.y !== drag.y0)) { const was = sc.scrollTop; sc.scrollTop += Math.max(-24, Math.min(24, d * 0.32)); if (sc.scrollTop !== was) update(); }
    }
    raf = requestAnimationFrame(scrollEdge);
  }

  /* ---------- 把選起來的字拖走 ---------- */
  document.addEventListener("selectstart", (e) => { if (grab || drag) e.preventDefault(); }, true);
  document.addEventListener("dragstart", (e) => {
    const t = e.target && e.target.closest && e.target.closest(".pv-text");
    if (!t || !grab) return;
    const s = grab.sel, L = PR.pdfData(grab.page);
    grab.away = true;
    select(s.page, s.a, s.b);
    const q = PR.pdfSelection();
    if (!q || !e.dataTransfer) return;
    e.dataTransfer.setData("text/plain", q.quote);
    e.dataTransfer.effectAllowed = "copyMove";
    const slip = PR.el("div", { class: "pv-slip" }); slip.textContent = q.quote.length > 150 ? q.quote.slice(0, 150) + "…" : q.quote;
    body.append(slip);
    e.dataTransfer.setDragImage(slip, 18, 16);
    setTimeout(() => slip.remove(), 0);
    void L;
  }, true);
  document.addEventListener("dragend", () => { dropGrab(); });
  function dropGrab() { PR.$$('.pv-text[draggable="true"]').forEach((t) => t.removeAttribute("draggable")); grab = null; }
  document.addEventListener("mouseup", (e) => { if (!grab || e.button !== 0) return; const away = grab.away; dropGrab(); if (!away) clear(); }, true);

  /* 右鍵：選起來的字還在就留著；沒有選的時候選指著的那個詞（系統的選單「複製」「查詢」用得到） */
  let right = null;
  function held(e) { const p = pageOf(e); right = p ? { page: +p.dataset.n, sel: sel && Object.assign({}, sel), x: e.clientX, y: e.clientY } : null; }
  document.addEventListener("contextmenu", (e) => {
    const r = right || (pageOf(e) ? { page: +pageOf(e).dataset.n, sel: sel && Object.assign({}, sel), x: e.clientX, y: e.clientY } : null);
    right = null;
    if (!r || !pageOf(e)) return;
    const L = PR.pdfData(r.page), g = L && glyphAt(L, ...at(r.page, r.x, r.y));
    if (r.sel && r.sel.page === r.page) { sel = r.sel; if (inside(g)) { select(r.sel.page, r.sel.a, r.sel.b); return; } }
    clear();
  }, true);

  /* ---------- ⇧＋方向鍵：一個字一個字調這一頭；加 ⌥ 一次一個詞；上下是上一行、下一行 ---------- */
  document.addEventListener("keydown", (e) => {
    if (!sel || !e.shiftKey || e.metaKey || e.ctrlKey || !/^Arrow/.test(e.key) || (e.target.closest && e.target.closest("textarea, input, [contenteditable]"))) return;
    const L = PR.pdfData(sel.page), n = (k) => L.segs[k].items.length;
    let [k, q] = sel.b;
    const step = (d) => { q += d; if (q < 0) { if (k > 0) { k--; q = n(k); } else q = 0; } else if (q > n(k)) { if (k < L.segs.length - 1) { k++; q = 0; } else q = n(k); } };
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const d = e.key === "ArrowRight" ? 1 : -1, ch = () => (d > 0 ? chOf(L, k, q) : chOf(L, k, q - 1));
      step(d);
      if (e.altKey) { let guard = 0; while (guard++ < 60 && LATIN.test(ch()) && LATIN.test(d > 0 ? chOf(L, k, q - 1) : chOf(L, k, q))) step(d); }
    } else {
      const c = cells(L, k), x = q < c.length ? c[q][0] : L.segs[k].x1, j = Math.max(0, Math.min(L.segs.length - 1, k + (e.key === "ArrowDown" ? 1 : -1))), s = L.segs[j];
      [k, q] = j === k ? [k, e.key === "ArrowDown" ? n(k) : 0] : caretAt({ chars: L.chars, segs: [s], aspect: L.aspect }, x, (s.y0 + s.y1) / 2);
      if (j !== k) k = j;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (cmp(sel.a, [k, q])) select(sel.page, sel.a, [k, q]);
  }, true);

  /* ---------- 改一條畫過的線的範圍 ---------- */
  const noteOf = (id) => (S.reader.notes || {})[id];
  PR.editPdfRange = function (id) {
    const n = noteOf(id), L = n && PR.pdfData(n.page);
    if (!n || !L || !Array.isArray(n.range) || !Array.isArray(n.rects)) return;
    const a = posOf(L, n.range[0]), b = posOf(L, n.range[1] - 1);
    if (!a || !b) return;
    edit = { id, page: n.page, a, b: [b[0], b[1] + 1] };
    grips(n.page, n.rects, id);
  };
  function endEdit() { edit = null; PR.markPreview = null; PR.$$(".pv-grip").forEach((g) => { if (g.dataset.note) g.remove(); }); }
  function preview(a, b) {
    const L = PR.pdfData(edit.page), [x, y] = cmp(a, b) <= 0 ? [a, b] : [b, a], rects = rectsOf(L, x, y);
    if (!rects.length) return;
    PR.markPreview = { id: edit.id, rects };
    PR.renderPdfMarks(edit.page);
    grips(edit.page, rects, edit.id);
  }
  function saveEdit(d) {
    const n = noteOf(edit && edit.id), L = d.L;
    PR.markPreview = null;
    if (!n || !d.a || !d.b || !cmp(d.a, d.b)) { PR.renderPdfMarks(d.page); if (n) PR.editPdfRange(n.id); return; }
    const [a, b] = cmp(d.a, d.b) <= 0 ? [d.a, d.b] : [d.b, d.a], q = PR.pdfQuote(L, a, b);
    if (q) {
      const anchor = PR.blockAt ? PR.blockAt((q.rects[0][0] + q.rects[0][2]) / 2, (q.rects[0][1] + q.rects[0][3]) / 2, d.page) : null;
      PR.saveNote(Object.assign({}, n, { range: q.range, rects: q.rects, quote: q.quote, anchor: anchor || null }));
      PR.applyMarks(anchor && PR.blockById[anchor] ? anchor : undefined);
      PR.renderMargin && PR.renderMargin();
    }
    PR.renderPdfMarks(d.page);
    PR.hidePopover && PR.hidePopover();
    PR.editPdfRange(n.id);
  }
  PR.on("reader", () => { if (edit && !noteOf(edit.id)) endEdit(); });
})(window.PR);
