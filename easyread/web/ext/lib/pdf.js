/* PDF 引擎：PDFium 的 WebAssembly 版（engine/），和程式後端（pypdfium2）是同一個引擎，所以頁面長得一樣、每個字的位置和編號也一樣——
   在瀏覽器裡畫的線、寫的筆記搬進程式，不用重新對位置。跑在擴充功能的背景裡（service worker），閱讀頁的主執行緒不會被它卡住。
   背景閒置三十秒會被 Chrome 收掉，下次用到再開：引擎三十毫秒、文件幾毫秒。
   座標和 pdfwork.py 一樣：按頁寬高歸一化、左上原點，照 CropBox 和頁面旋轉換算過，四位小數。 */
import { init } from "../engine/pdfium.js";
import { linesOf, refsStart, appendixStart, mentions, sections, slideTitles } from "./lines.js";

let core = null, booting = null, mem = null;
const docs = new Map(), KEEP = 4;  // 同時開著幾份（換分頁不用重開）

async function engine() {
  if (core) return core;
  booting = booting || (async () => {
    const bin = await (await fetch(chrome.runtime.getURL("engine/pdfium.wasm"))).arrayBuffer();
    const m = await init({ wasmBinary: bin });
    m.PDFiumExt_Init();
    mem = { malloc: m.pdfium.wasmExports.malloc, free: m.pdfium.wasmExports.free };
    mem.buf = mem.malloc(4096);  // 讀回傳值用的一小塊
    return (core = m);
  })();
  return booting;
}
const u8 = () => core.pdfium.HEAPU8, f32 = (p) => core.pdfium.HEAPF32[p >> 2], i32 = (p) => core.pdfium.HEAP32[p >> 2];

export class PdfError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

/* 打開一份（已經開著就用開著的）。bytes 是函式：真的要用到才去拿那幾 MB */
export async function open(id, bytes, password) {
  await engine();
  const had = docs.get(id);
  if (had) { had.used = Date.now(); return had; }
  const data = await bytes();
  if (docs.has(id)) return docs.get(id);
  if (!data || !data.length) throw new PdfError("empty");
  const ptr = mem.malloc(data.length);
  u8().set(data, ptr);
  const doc = core.FPDF_LoadMemDocument(ptr, data.length, password || "");
  if (!doc) {
    const e = core.FPDF_GetLastError();
    mem.free(ptr);
    throw new PdfError(e === 4 ? "password" : e === 3 ? "format" : "open", "PDFium " + e);
  }
  const n = core.FPDF_GetPageCount(doc), pages = [];
  for (let i = 0; i < n; i++) {
    core.FPDF_GetPageSizeByIndexF(doc, i, mem.buf);
    pages.push({ n: i + 1, w: +f32(mem.buf).toFixed(2), h: +f32(mem.buf + 4).toFixed(2), img: "pages/page-" + String(i + 1).padStart(3, "0") + ".webp" });
  }
  const d = { id, ptr, doc, n, pages, used: Date.now(), size: data.length };
  docs.set(id, d);
  for (const old of [...docs.values()].sort((a, b) => a.used - b.used).slice(0, Math.max(0, docs.size - KEEP))) if (old !== d && Date.now() - old.used > 20000) close(old.id);  // 剛用過的不關：可能還有一頁正在畫
  return d;
}
export function close(id) {
  const d = docs.get(id);
  if (!d) return;
  docs.delete(id);
  core.FPDF_CloseDocument(d.doc);
  mem.free(d.ptr);
  for (const k of [...shots.keys()]) if (k.startsWith(id + "/")) { bytes -= shots.get(k).size; shots.delete(k); }
}

/* 已經關掉的不能再碰（那塊記憶體還給引擎了） */
function live(d) { if (docs.get(d.id) !== d) throw new PdfError("closed"); d.used = Date.now(); }
function withPage(d, n, fn) {
  live(d);
  const page = core.FPDF_LoadPage(d.doc, n - 1);
  if (!page) throw new PdfError("page");
  try { return fn(page); } finally { core.FPDF_ClosePage(page); }
}

/* ---------- 畫 ---------- */
/* LaTeX 的論文每個引用外面都有一圈綠框紅框（連結的外框，印出來不會有）：不畫。連結本身還在，指著照樣預覽 */
function plain(page) {
  for (let i = core.FPDFPage_GetAnnotCount(page) - 1; i >= 0; i--) {
    const a = core.FPDFPage_GetAnnot(page, i);
    if (!a) continue;
    if (core.FPDFAnnot_GetSubtype(a) === 2) core.FPDFAnnot_SetBorder(a, 0, 0, 0);
    core.FPDFPage_CloseAnnot(a);
  }
}
function paint(page, w, h, x0, y0, W, H) {  // 整頁畫成 W×H，取其中 (x0, y0) 起的 w×h
  const bm = core.FPDFBitmap_Create(w, h, 0);
  if (!bm) throw new PdfError("memory");
  try {
    plain(page);
    core.FPDFBitmap_FillRect(bm, 0, 0, w, h, 0xffffffff);
    core.FPDF_RenderPageBitmap(bm, page, -x0, -y0, W, H, 0, 0x01 | 0x10);  // 註解也畫、直接給 RGBA
    const p = core.FPDFBitmap_GetBuffer(bm), stride = core.FPDFBitmap_GetStride(bm);
    let px = u8().slice(p, p + stride * h);
    if (stride !== w * 4) { const t = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) t.set(px.subarray(y * stride, y * stride + w * 4), y * w * 4); px = t; }
    return new ImageData(new Uint8ClampedArray(px.buffer), w, h);
  } finally { core.FPDFBitmap_Destroy(bm); }
}
async function encode(img, type, q) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext("2d", { alpha: false }).putImageData(img, 0, 0);
  return c.convertToBlob({ type: type || "image/jpeg", quality: q || 0.92 });
}
const WIDTHS = [400, 600, 1000, 1300, 1600, 1800, 2000, 2200, 2400, 2600, 2800, 3000, 3200, 3600, 4000];  // 和 pageview.js 要的那幾階一樣
export const widthOf = (w) => WIDTHS.find((x) => x >= (w || 1000)) || 4000;
const shots = new Map(), LIMIT = 90e6;  // 畫好的圖留著（看回去、換分頁不用再畫）
let bytes = 0;
export async function image(d, n, want) {
  const w = widthOf(want), k = d.id + "/" + n + "/" + w, had = shots.get(k);
  if (had) { shots.delete(k); shots.set(k, had); return had; }
  const p = d.pages[n - 1];
  if (!p) throw new PdfError("page");
  const h = Math.max(1, Math.round(w * p.h / p.w));
  const blob = await encode(withPage(d, n, (page) => paint(page, w, h, 0, 0, w, h)), "image/jpeg", w <= 600 ? 0.86 : 0.92);
  if (!shots.has(k)) { shots.set(k, blob); bytes += blob.size; }
  for (const [old, b] of shots) { if (bytes <= LIMIT) break; shots.delete(old); bytes -= b.size; }
  return blob;
}
let ahead = 0;
export function warm(d, n, want) {  // 後面兩頁先畫好：捲過去就在
  const mine = ++ahead;
  (async () => { for (const m of [n + 1, n + 2, n - 1]) { await new Promise((r) => setTimeout(r, 0)); if (mine !== ahead || !docs.has(d.id)) return; if (m >= 1 && m <= d.n) await image(d, m, want).catch(() => {}); } })();
}
/* 頁面上的一塊（框選、筆記的縮圖、給 AI 看的圖）：倍率和 pdfwork.crop 一樣，寬至少 1800 像素 */
export async function region(d, n, [x0, y0, x1, y1], type) {
  const p = d.pages[n - 1], cw = Math.max(0.01, x1 - x0) * p.w, k = Math.max(3, Math.min(8, 1800 / cw)), W = Math.round(p.w * k), H = Math.round(p.h * k);
  const X = Math.max(0, Math.floor(x0 * W)), Y = Math.max(0, Math.floor(y0 * H)), w = Math.max(1, Math.min(W - X, Math.ceil((x1 - x0) * W))), h = Math.max(1, Math.min(H - Y, Math.ceil((y1 - y0) * H)));
  return encode(withPage(d, n, (page) => paint(page, w, h, X, Y, W, H)), type || "image/png");
}

/* ---------- 字 ---------- */
const geo = (d, page) => {
  core.FPDF_GetPageBoundingBox(page, mem.buf);  // FS_RECTF：left, top, right, bottom
  return { b: [f32(mem.buf), f32(mem.buf + 12), f32(mem.buf + 8), f32(mem.buf + 4)], r: core.FPDFPage_GetRotation(page) * 90 };
};
const r4 = (v) => Math.round(v * 1e4) / 1e4;
/* PDF 座標的框 → 畫出來的那一頁上的位置（同 pdfwork._char_box） */
function boxIn([l, b, r, t], { b: [L, B, R, T], r: rot }) {
  if (r <= L || l >= R || t <= B || b >= T) return null;
  let x0 = (Math.max(l, L) - L) / (R - L), y0 = (T - Math.min(t, T)) / (T - B), x1 = (Math.min(r, R) - L) / (R - L), y1 = (T - Math.max(b, B)) / (T - B);
  if (rot === 90) [x0, y0, x1, y1] = [1 - y1, x0, 1 - y0, x1];
  else if (rot === 180) [x0, y0, x1, y1] = [1 - x1, 1 - y1, 1 - x0, 1 - y0];
  else if (rot === 270) [x0, y0, x1, y1] = [y0, 1 - x1, y1, 1 - x0];
  return [r4(x0), r4(y0), r4(x1), r4(y1)];
}
export function chars(d, n) {
  d.chars = d.chars || new Map();
  if (d.chars.has(n)) return d.chars.get(n);
  const out = withPage(d, n, (page) => {
    const g = geo(d, page), tp = core.FPDFText_LoadPage(page), list = [];
    if (!tp) return list;
    const count = core.FPDFText_CountChars(tp);
    for (let i = 0; i < count; i++) {
      if (!core.FPDFText_GetLooseCharBox(tp, i, mem.buf)) continue;  // FS_RECTF
      const box = boxIn([f32(mem.buf), f32(mem.buf + 12), f32(mem.buf + 8), f32(mem.buf + 4)], g);
      if (!box) continue;
      let code = core.FPDFText_GetUnicode(tp, i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < count) { const low = core.FPDFText_GetUnicode(tp, i + 1); if (low >= 0xdc00 && low <= 0xdfff) code = 0x10000 + ((code - 0xd800) << 10) + low - 0xdc00; }
      if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) continue;
      const ch = String.fromCodePoint(code);
      if (ch === "\r" || ch === "\n") continue;
      list.push([ch, ...box]);
    }
    core.FPDFText_ClosePage(tp);
    return list;
  });
  d.chars.set(n, out);
  return out;
}
export const text = (d, n) => linesOf(chars(d, n)).map((l) => l.t).join("\n");

/* 第一頁最大的那幾行字：網頁上抓不到標題時用 */
export function bigText(d) {
  if (!d.n) return "";
  return withPage(d, 1, (page) => {
    const g = geo(d, page), tp = core.FPDFText_LoadPage(page), rows = [];
    if (!tp) return "";
    const count = Math.min(2500, core.FPDFText_CountChars(tp));
    let cur = null;
    for (let i = 0; i < count; i++) {
      const code = core.FPDFText_GetUnicode(tp, i);
      if (!code || code < 32 || !core.FPDFText_GetLooseCharBox(tp, i, mem.buf)) continue;
      const b = boxIn([f32(mem.buf), f32(mem.buf + 12), f32(mem.buf + 8), f32(mem.buf + 4)], g);
      if (!b || b[1] > 0.55) continue;
      const h = b[3] - b[1], ch = String.fromCodePoint(code);
      if (cur && Math.abs(b[1] - cur.y) < h * 0.5 && Math.abs(h - cur.h) < cur.h * 0.25) { if (b[0] - cur.x > h * 0.22 && !cur.t.endsWith(" ")) cur.t += " "; cur.t += ch; cur.x = b[2]; }
      else { cur = { t: ch, y: b[1], h, x: b[2] }; rows.push(cur); }
    }
    core.FPDFText_ClosePage(tp);
    const real = rows.filter((r) => r.t.trim().length > 3 && !/arxiv/i.test(r.t));
    if (!real.length) return "";
    const top = Math.max(...real.map((r) => r.h)), big = real.filter((r) => r.h > top * 0.86), first = big[0].y;
    return big.filter((r) => r.y - first < top * 6).map((r) => r.t.trim()).join(" ").replace(/\s+/g, " ").slice(0, 300);
  });
}
function utf16(fn, limit) {  // 回傳 UTF-16LE 字串的那些函式：先問長度再讀
  const n = fn(0, 0);
  if (n <= 2 || n > (limit || 8192)) return "";
  const p = mem.malloc(n);
  fn(p, n);
  const s = new TextDecoder("utf-16le").decode(u8().slice(p, p + n - 2));
  mem.free(p);
  return s.trim();
}
export const info = (d, key) => (live(d), utf16)((p, n) => core.FPDF_GetMetaText(d.doc, key, p, n));

/* ---------- 連結、目錄（同 peek.py：指到引用、圖號就地預覽用） ---------- */
function spotOf(dest) {  // 跳到那一頁的哪裡：[x 或 null, y 或 null]
  const b = mem.buf;
  if (core.FPDFDest_GetLocationInPage(dest, b, b + 4, b + 8, b + 12, b + 16, b + 20) && (i32(b) || i32(b + 4))) return [i32(b) ? f32(b + 12) : null, i32(b + 4) ? f32(b + 16) : null];
  core.pdfium.HEAPU32[b >> 2] = 4;
  const view = core.FPDFDest_GetView(dest, b, b + 16), n = i32(b);
  if ((view === 3 || view === 7) && n >= 1) return [null, f32(b + 16)];
  if ((view === 4 || view === 8) && n >= 1) return [f32(b + 16), null];
  if (view === 5 && n >= 4) return [f32(b + 16), f32(b + 28)];
  return null;
}
function geometry(d, i) {
  d.geo = d.geo || new Map();
  if (!d.geo.has(i)) d.geo.set(i, withPage(d, i + 1, (page) => geo(d, page)));
  return d.geo.get(i);
}
function target(d, dest) {  // 目的地 → { to: 頁, y, x }
  const to = core.FPDFDest_GetDestPageIndex(d.doc, dest);
  if (to < 0 || to >= d.n) return null;
  const out = { to: to + 1 }, s = spotOf(dest);
  if (s) {
    const g = geometry(d, to), [L, B, R, T] = g.b;
    if (R > L && T > B) {
      const x = Math.min(Math.max(s[0] == null ? L : s[0], L), R), y = Math.min(Math.max(s[1] == null ? T : s[1], B), T), p = boxIn([x - 1e-3, y - 1e-3, x + 1e-3, y + 1e-3], g);
      if (p) { if (s[1] != null) out.y = r4((p[1] + p[3]) / 2); if (s[0] != null) out.x = r4((p[0] + p[2]) / 2); }
    }
  }
  return out;
}
function uriOf(d, action) {
  const n = core.FPDFAction_GetURIPath(d.doc, action, 0, 0);
  if (n <= 1 || n > 8192) return "";
  const p = mem.malloc(n);
  core.FPDFAction_GetURIPath(d.doc, action, p, n);
  const s = new TextDecoder().decode(u8().slice(p, p + n - 1)).trim();
  mem.free(p);
  return /^(https?:\/\/|mailto:)/i.test(s) ? s : "";
}
function pageLinks(d, n) {
  return withPage(d, n, (page) => {
    const g = geo(d, page), out = [], pos = mem.malloc(12), link = pos + 4, rect = mem.malloc(16);
    core.pdfium.HEAP32[pos >> 2] = 0;
    while (out.length < 600 && core.FPDFLink_Enumerate(page, pos, link)) {
      const l = i32(link);
      if (!core.FPDFLink_GetAnnotRect(l, rect)) continue;
      const t = f32(rect + 4), b = f32(rect + 12), box = boxIn([f32(rect), Math.min(t, b), f32(rect + 8), Math.max(t, b)], g);
      if (!box || box[2] - box[0] < 0.002 || box[3] - box[1] < 0.002) continue;
      let dest = core.FPDFLink_GetDest(d.doc, l);
      if (!dest) {
        const a = core.FPDFLink_GetAction(l), kind = a ? core.FPDFAction_GetType(a) : 0;
        if (kind === 3) { const u = uriOf(d, a); if (u) out.push({ r: box, u }); continue; }
        if (kind === 1) dest = core.FPDFAction_GetDest(d.doc, a);
      }
      const to = dest && target(d, dest);
      if (to) out.push(Object.assign({ r: box }, to));
    }
    mem.free(pos); mem.free(rect);
    return out;
  });
}
export function links(d) {
  live(d);
  if (d.links) return d.links;
  const pages = {};
  let inner = 0;
  for (let n = 1; n <= d.n; n++) { const l = pageLinks(d, n); if (l.length) { pages[n] = l; inner += l.filter((x) => x.to).length; } }
  const lines = {};
  for (let n = 1; n <= Math.min(d.n, 400); n++) lines[n] = linesOf(chars(d, n));
  if (!inner) for (const [n, l] of Object.entries(mentions(lines))) (pages[n] = pages[n] || []).push(...l.slice(0, 600));
  const refs = refsStart(lines);
  const marks = toc(d), wide = d.pages.filter((p) => p.w > p.h * 1.15).length > d.pages.length * 0.6;
  return (d.links = { v: 3, pages, refs, appx: appendixStart(lines, refs), toc: marks.length ? marks : wide ? slideTitles(lines) : sections(lines, refs) });
}
/* PDF 自己帶的目錄（書籤）：[{ t: 標題, l: 第幾層, p: 頁, y }] */
export function toc(d) {
  live(d);
  const out = [];
  const walk = (parent, l) => {
    for (let b = core.FPDFBookmark_GetFirstChild(d.doc, parent), k = 0; b && k < 400 && out.length < 800; b = core.FPDFBookmark_GetNextSibling(d.doc, b), k++) {
      const t = utf16((p, n) => core.FPDFBookmark_GetTitle(b, p, n));
      let dest = core.FPDFBookmark_GetDest(d.doc, b);
      if (!dest) { const a = core.FPDFBookmark_GetAction(b); if (a && core.FPDFAction_GetType(a) === 1) dest = core.FPDFAction_GetDest(d.doc, a); }
      const to = dest && target(d, dest);
      if (t && to) out.push({ t: t.replace(/\s+/g, " ").slice(0, 200), l, p: to.to, y: to.y == null ? null : to.y });
      if (l < 4) walk(b, l + 1);
    }
  };
  walk(0, 1);
  return out;
}
