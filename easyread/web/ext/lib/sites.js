/* 認得論文網站：哪個網址是 PDF、同一篇的介紹頁在哪、從介紹頁讀出標題作者。純函式（tests/test_ext.cjs）。 */
export function arxivId(url) {
  const m = /arxiv\.org\/(?:abs|pdf|html|ps|format|list\/[^/]+)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i.exec(String(url || ""));
  return m ? m[1] : "";
}
const parse = (u) => { try { return new URL(u); } catch (e) { return null; } };

/* 看網址就知道是 PDF 的（不用等伺服器回答）。同一套規則也用在網頁上：滑過連結要不要出現 FOLI 的小按鈕 */
export function isPdfUrl(url) {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.replace(/^www\./, ""), p = u.pathname;
  if (/\.pdf$/i.test(p)) return true;
  if (/(^|\.)arxiv\.org$/.test(h)) return /^\/pdf\/.+/.test(p);
  if (h === "openreview.net") return p === "/pdf" || p === "/attachment";
  if (/(^|\.)(biorxiv|medrxiv)\.org$/.test(h)) return /\.full\.pdf(\+html)?$/.test(p);
  if (h === "dl.acm.org") return /^\/doi\/(pdf|epdf|pdfdirect)\//.test(p);
  if (h === "link.springer.com") return /^\/content\/pdf\//.test(p);
  if (h === "ieeexplore.ieee.org") return /\/stampPDF\/getPDF\.jsp|\/ielx?\d*\//.test(p + u.search);
  if (/(^|\.)(onlinelibrary\.wiley\.com|tandfonline\.com|journals\.sagepub\.com|pubs\.acs\.org)$/.test(h)) return /^\/doi\/(pdf|pdfdirect|epdf)\//.test(p);
  if (h === "hal.science" || /(^|\.)hal\.science$/.test(h)) return /\/document$/.test(p);
  if (h === "papers.ssrn.com") return /Delivery\.cfm/i.test(p);
  return false;
}
/* 給 PDF 抓的真正網址：arXiv 的介紹頁、HTML 版換成 PDF */
export function pdfUrl(url) {
  const id = arxivId(url);
  if (id && !/\/pdf\//.test(url)) return "https://arxiv.org/pdf/" + id;
  const u = parse(url);
  if (u && u.hostname === "openreview.net" && u.pathname === "/forum" && u.searchParams.get("id")) return "https://openreview.net/pdf?id=" + encodeURIComponent(u.searchParams.get("id"));
  return url;
}
/* 同一篇有好幾種網址（有沒有 www、.pdf、版本號、#page=）：收成一種，才認得出看過 */
export function same(url) {
  const id = arxivId(url);
  if (id) return "arxiv:" + id;
  const u = parse(url);
  if (!u) return String(url || "");
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|source$|download$)/i.test(k)) u.searchParams.delete(k);
  return (u.hostname.replace(/^www\./, "") + u.pathname + (u.searchParams.toString() ? "?" + u.searchParams : "")).replace(/\/$/, "");
}
/* PDF 的網址 → 那篇的介紹頁（上面有標題、作者、摘要）。不知道就空著 */
export function landing(url) {
  const id = arxivId(url);
  if (id) return "https://arxiv.org/abs/" + id;
  const u = parse(url);
  if (!u) return "";
  const h = u.hostname.replace(/^www\./, ""), p = u.pathname, o = u.origin;
  if (h === "openreview.net" && u.searchParams.get("id")) return o + "/forum?id=" + encodeURIComponent(u.searchParams.get("id"));
  if (h === "aclanthology.org") return o + p.replace(/\.pdf$/i, "/");
  if (h === "openaccess.thecvf.com") return o + p.replace("/papers/", "/html/").replace(/\.pdf$/i, ".html");
  if (/(^|\.)(proceedings\.neurips\.cc|papers\.nips\.cc|papers\.neurips\.cc)$/.test(h)) return o + p.replace("/file/", "/hash/").replace(/-Paper(-[A-Za-z_]+)?\.pdf$/, "-Abstract$1.html");
  if (h === "proceedings.mlr.press") return o + p.replace(/\/([^/]+)\/\1\.pdf$/, "/$1.html");
  if (/(^|\.)(biorxiv|medrxiv)\.org$/.test(h)) return o + p.replace(/\.full\.pdf(\+html)?$/, "");
  if (h === "nature.com") return o + p.replace(/\.pdf$/i, "");
  if (h === "link.springer.com") return o + p.replace(/^\/content\/pdf\//, "/article/").replace(/\.pdf$/i, "");
  if (/^(dl\.acm\.org|(.*\.)?onlinelibrary\.wiley\.com|tandfonline\.com|journals\.sagepub\.com|pubs\.acs\.org)$/.test(h)) return o + p.replace(/^\/doi\/(pdf|epdf|pdfdirect)\//, "/doi/");
  if (/(^|\.)hal\.science$/.test(h)) return o + p.replace(/\/document$/, "");
  if (h === "ecva.net") return o + p.replace("/papers/", "/html/").replace(/\.pdf$/i, ".php");
  return "";
}

const unent = (s) => s.replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const clean = (s) => unent(String(s || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/* arXiv 的查詢介面（Atom） */
export function parseArxiv(xml) {
  const e = (/<entry>([\s\S]*?)<\/entry>/.exec(xml) || [])[1];
  if (!e) return {};
  const one = (t) => clean((new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">").exec(e) || [])[1]);
  const id = arxivId(one("id")), date = one("published").slice(0, 10), cat = (/<arxiv:primary_category[^>]*term="([^"]+)"/.exec(e) || [])[1] || "";
  const out = { title_en: one("title"), authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => clean(m[1])).join(", "), abstract_en: one("summary"), date, year: date.slice(0, 4), arxiv: id ? "arXiv:" + id : "", venue: "arXiv" + (cat ? " [" + cat + "]" : ""), url: id ? "https://arxiv.org/abs/" + id.replace(/v\d+$/, "") : "", doi: one("arxiv:doi") };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}
/* 介紹頁的 citation_*、og:*（Google Scholar 要求論文網站放的那些）。也找得到 PDF 在哪：citation_pdf_url */
export function parseMeta(html, base) {
  const get = {};
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const at = (k) => { const x = new RegExp(k + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i").exec(m[0]); return x ? (x[1] != null ? x[1] : x[2]) : ""; };
    const k = (at("name") || at("property")).toLowerCase(), v = clean(at("content"));
    if (k && v) (get[k] = get[k] || []).push(v);
  }
  const one = (...ks) => { for (const k of ks) if (get[k]) return get[k][0]; return ""; };
  const name = (s) => { const m = /^([^,]+),\s*(.+)$/.exec(s); return m && !/\bet al\b/.test(s) ? m[2] + " " + m[1] : s; };
  const date = one("citation_publication_date", "citation_date", "citation_online_date", "dc.date").replace(/\//g, "-");
  let pdf = one("citation_pdf_url");
  if (pdf && base) { try { pdf = new URL(pdf, base).href; } catch (e) { pdf = ""; } }
  const doi = one("citation_doi", "dc.identifier").replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, "");
  const out = { title_en: one("citation_title", "dc.title", "og:title"), authors: (get.citation_author || get["dc.creator"] || get["citation_authors"] || []).flatMap((a) => a.split(/;\s*/)).map(name).filter(Boolean).join(", "),
    abstract_en: one("citation_abstract", "dc.description", "og:description", "description"), date, year: (/(19|20)\d\d/.exec(date) || [""])[0], venue: one("citation_conference_title", "citation_journal_title", "citation_inbook_title"), doi: /^10\.\d{4,}\//.test(doi) ? doi : "", arxiv: one("citation_arxiv_id") ? "arXiv:" + one("citation_arxiv_id") : "" };
  const o = Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  if (pdf) o.pdf = pdf;
  return o;
}
/* 檔名：加入文獻庫時用 */
export function fileName(url, meta) {
  const id = arxivId(url);
  if (id) return id.replace("/", "_") + ".pdf";
  const u = parse(url); let last = u ? u.pathname.split("/").filter(Boolean).pop() || "" : "";
  try { last = decodeURIComponent(last); } catch (e) { last = ""; }  // 不是 UTF-8 的檔名（有些學校的網站用 Big5）：解不開就用標題
  if (/\.pdf$/i.test(last) && last.length < 120) return last;
  return ((meta && meta.title_en) || last || "paper").replace(/[\\/:*?"<>|\s]+/g, " ").trim().slice(0, 80) + ".pdf";
}
