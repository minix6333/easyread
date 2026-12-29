/* 字元串成行、找參考文獻和附錄從哪裡開始、內文提到的圖表連到題注（和 peek.py 同一套規則，兩邊結果要一樣；tests/test_ext.cjs 對過）。
   純函式，不碰瀏覽器。lines：{ 頁碼: [{ t: 文字, b: [x0, y0, x1, y1], i: [每個字的框] }] } */
const CJK = /[㐀-鿿]/;  // i18n-ok
const r4 = (v) => Math.round(v * 1e4) / 1e4;

export function linesOf(chars) {
  const lines = [];
  let cur = null;
  for (const c of chars) {
    const [ch, x0, y0, x1, y1] = c;
    if (!(y1 > y0) || x1 < x0) continue;
    const h = y1 - y0, w = Math.max(x1 - x0, 0.004);
    let same = false;
    if (cur) {
      const over = Math.min(y1, cur.b[3]) - Math.max(y0, cur.b[1]);
      same = over >= 0.4 * Math.min(h, cur.b[3] - cur.b[1]) && x0 >= cur.b[2] - w * 1.5 && x0 <= cur.b[2] + w * 3;
    }
    if (!same) { cur = { t: "", b: [x0, y0, x1, y1], i: [] }; lines.push(cur); }
    else if (cur.i.length) {
      const last = cur.i[cur.i.length - 1], gap = x0 - last[2];
      if (gap > Math.max(last[2] - last[0], w) * 0.28 && !/\s/.test(ch) && !cur.t.endsWith(" ") && !CJK.test(ch) ) { cur.t += " "; cur.i.push([last[2], last[1], x0, last[3]]); }
    }
    cur.t += ch;
    for (let k = 0; k < ch.length; k++) cur.i.push([x0, y0, x1, y1]);
    cur.b = [Math.min(cur.b[0], x0), Math.min(cur.b[1], y0), Math.max(cur.b[2], x1), Math.max(cur.b[3], y1)];
  }
  return lines.filter((l) => l.t.trim());
}

const REFS = /^\s*(?:[0-9]+\.?|[ivxIVX]+\.)?\s*(references?|bibliography|literature cited|works cited|參考文獻|参考文献|引用文獻)\s*$/i;  // i18n-ok
const APPX = /^\s*(?:(?:appendix|appendices|supplementary (?:material|materials|information))\b|[A-H](?:\.\d+)?\s{1,3}[A-Z][A-Za-z])/i;
const MENTION = /(?<![A-Za-z])(Fig(?:ure)?s?\.?|Tab(?:le)?s?\.?|Alg(?:orithm)?\.?|圖|表)\s?(\d{1,3})(?![\d.]\d)/gi;  // i18n-ok
/* 題注：「Figure 3:」「Figure 3.」「Figure 3 The …」。行首剛好是「Figure 3 shows …」的內文不算。同一張圖有好幾行像：冒號的最像（0），再來句點（1），最後大寫開頭（2） */
function caption(t) {
  const m = /^\s*(Fig(?:ure)?\.?|Tab(?:le)?\.?|Alg(?:orithm)?\.?|圖|表)\s?(\d{1,3})(\s*)(\S)/i.exec(t);  // i18n-ok
  if (!m) return null;
  const rank = /[:：|]/.test(m[4]) ? 0 : m[4] === "." ? 1 : m[3] && /[A-Z(]/.test(m[4]) ? 2 : -1;  // i18n-ok
  return rank < 0 ? null : { word: m[1], key: kind(m[1]) + " " + m[2], rank };
}
const kind = (w) => (/^fig|圖/i.test(w) ? "figure" : /^tab|表/i.test(w) ? "table" : "algorithm");  // i18n-ok
const pagesOf = (lines) => Object.keys(lines).map(Number).sort((a, b) => a - b);

/* 參考文獻的標題那一行：目錄裡也可能出現，取前三成以後的第一個 */
export function refsStart(lines) {
  const hits = [], ps = pagesOf(lines);
  for (const n of ps) for (const l of lines[n]) if (l.t.length <= 40 && REFS.test(l.t)) hits.push([n, l]);
  if (!hits.length) return null;
  const total = ps[ps.length - 1], [n, l] = hits.find((h) => h[0] >= total * 0.3) || hits[hits.length - 1];
  return { page: n, y: r4(l.b[1]) };
}
export function appendixStart(lines, refs) {
  if (!refs) return null;
  const ps = pagesOf(lines), body = [];
  for (const n of ps) for (const l of lines[n]) if (l.t.length > 40) body.push(l.b[3] - l.b[1]);
  if (!body.length) return null;
  body.sort((a, b) => a - b);
  const med = body[Math.floor(body.length / 2)];
  for (const n of ps) {
    if (n < refs.page) continue;
    for (const l of lines[n]) {
      if (n === refs.page && l.b[1] <= refs.y + 0.001) continue;
      if (l.t.length <= 90 && l.b[3] - l.b[1] >= med * 1.12 && APPX.test(l.t)) return { page: n, y: r4(l.b[1]) };
    }
  }
  return null;
}
/* 目錄（同 peek.py 的 _sections、_slide_titles）：沒有書籤時從文字認章節；投影片用每一頁最上面最大的那行字 */
const NUM = /^\s*(\d{1,2}(?:\.\d{1,2}){0,2})\.?\s+([A-Z][^\n]{2,80})$/, ROM = /^\s*([IVX]{1,5})\.\s+([A-Z][A-Za-z\s,&:-]{3,60})$/, LET = /^\s*([A-H])(?:\.(\d{1,2}))?\.?\s+([A-Z][^\n]{2,80})$/;
const PLAIN = /^\s*(abstract|introduction|related works?|background|conclusions?|discussion|references|acknowledge?ments?|appendix)\s*$/i;
const roman = (s) => [...s].reduce((a, c, i) => { const v = { I: 1, V: 5, X: 10 }, n = v[s[i + 1]] || 0; return a + (n > v[c] ? -v[c] : v[c]); }, 0);
export function sections(lines, refs) {
  const ps = pagesOf(lines), body = [];
  for (const n of ps) for (const l of lines[n]) if (l.t.length > 40) body.push(l.b[3] - l.b[1]);
  if (!body.length) return [];
  body.sort((a, b) => a - b);
  const med = body[Math.floor(body.length / 2)], out = [];
  let top = 0, sub = 0, sub2 = 0, rom = 0, app = 0, asub = 0;
  for (const n of ps) for (const l of lines[n]) {
    const t = l.t.trim(), h = l.b[3] - l.b[1];
    if (t.length > 90 || h < med * 0.82) continue;
    let row = null, m = NUM.exec(t);
    const late = !!refs && (n > refs.page || (n === refs.page && l.b[1] > refs.y));
    if (m && !late && !/[.,;]$/.test(t)) {
      const k = m[1].split(".").map(Number);
      if (k.length === 1 && k[0] === top + 1 && h >= med * 1.05) { top = k[0]; sub = sub2 = 0; row = 1; }
      else if (k.length === 2 && k[0] === top && k[1] === sub + 1) { sub = k[1]; sub2 = 0; row = 2; }
      else if (k.length === 3 && k[0] === top && k[1] === sub && k[2] === sub2 + 1) { sub2 = k[2]; row = 3; }
    }
    if (!row && !late && (m = ROM.exec(t)) && roman(m[1]) === rom + 1) { rom++; row = 1; }
    if (!row && late && h >= med * 1.05 && (m = LET.exec(t))) { const i = m[1].charCodeAt(0) - 64; if (!m[2] && i === app + 1) { app = i; asub = 0; row = 1; } else if (m[2] && i === app && +m[2] === asub + 1) { asub++; row = 2; } }
    if (!row && PLAIN.test(t) && h >= med * 1.02) row = 1;
    const s = t.replace(/\s+/g, " ").slice(0, 200);
    if (row && !out.some((o) => o.t === s)) out.push({ t: s, l: row, p: n, y: r4(l.b[1]) });
  }
  return out.length >= 3 ? out : [];
}
export function slideTitles(lines) {
  const out = [], r3 = (v) => Math.round(v * 1000) / 1000;
  for (const n of pagesOf(lines)) {
    const top = lines[n].filter((l) => l.b[1] < 0.42 && l.t.trim().length > 2 && l.t.trim().length <= 120 && /\p{L}/u.test(l.t));
    if (!top.length) continue;
    const best = top.reduce((a, b) => { const x = r3(a.b[3] - a.b[1]), y = r3(b.b[3] - b.b[1]); return y > x || (y === x && b.b[1] < a.b[1]) ? b : a; }), t = best.t.replace(/\s+/g, " ").trim();
    if (!out.length || out[out.length - 1].t !== t) out.push({ t, l: 1, p: n, y: null });
  }
  return out.length >= 3 ? out : [];
}
/* PDF 自己沒有內部連結：內文的「Figure 3」連到「Figure 3:」那一行題注 */
export function mentions(lines) {
  const caps = {}, out = {};
  for (const n of pagesOf(lines)) for (const l of lines[n]) { const c = caption(l.t); if (c && (!caps[c.key] || c.rank < caps[c.key][2])) caps[c.key] = [n, r4(l.b[1]), c.rank]; }
  if (!Object.keys(caps).length) return out;
  for (const n of pagesOf(lines)) for (const l of lines[n]) {
    const cap = caption(l.t), at = cap ? l.t.indexOf(cap.word) : -1;
    for (const m of l.t.matchAll(MENTION)) {
      if (cap && m.index === at) continue;  // 題注自己
      const k = kind(m[1]) + " " + m[2], boxes = l.i.slice(m.index, m.index + m[0].length);
      if (!caps[k] || !boxes.length) continue;
      (out[n] = out[n] || []).push({ r: [r4(Math.min(...boxes.map((b) => b[0]))), r4(Math.min(...boxes.map((b) => b[1]))), r4(Math.max(...boxes.map((b) => b[2]))), r4(Math.max(...boxes.map((b) => b[3])))], to: caps[k][0], y: caps[k][1], m: k });
    }
  }
  return out;
}
