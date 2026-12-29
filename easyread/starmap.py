"""文獻星圖：一篇論文引用了誰、誰引用它、內容相近的還有哪些（js/common/stars.js 畫成一片星圖）。

資料來自 OpenAlex（開放的學術資料庫，不用金鑰）。只送出論文的編號或標題。
結果放在本機的快取（不進文獻庫），兩個星期內不重問。
stars() 回 {"center": 節點, "refs": [節點], "cites": [節點], "near": [節點], "at"}；
節點：{"id": OpenAlex 代號, "t": 標題, "y": 年, "c": 被引用次數, "a": 作者（最多三個）, "v": 刊物, "arxiv", "doi", "pdf", "abs": 摘要, "lib": 文獻庫裡的文件 id}
"""
from __future__ import annotations

import re
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import paths, sources
from .i18n import tr
from .log import log
from .store import read_json, write_json_atomic

OA = "https://api.openalex.org/works"
FIELDS = "id,doi,title,publication_year,cited_by_count,authorships,primary_location,best_oa_location,abstract_inverted_index"
MAX_REFS, MAX_CITES, KEEP = 70, 45, 14 * 86400
_WORK = re.compile(r"W\d{4,14}")
_AX = re.compile(r"10\.48550/arxiv\.(\d{4}\.\d{4,5}|[a-z\-]+/\d{7})", re.I)


def norm(title: str) -> str:
    return re.sub(r"[\W_]+", "", str(title or "")).lower()


def _abstract(inv) -> str:
    """OpenAlex 的摘要是「字 → 出現在第幾個」的表：排回一段話。"""
    if not isinstance(inv, dict):
        return ""
    at = sorted((i, w) for w, xs in inv.items() for i in (xs if isinstance(xs, list) else []))
    return " ".join(w for _, w in at)[:1800]


def node(w: dict) -> dict | None:
    wid = str(w.get("id") or "").rsplit("/", 1)[-1]
    if not _WORK.fullmatch(wid) or not w.get("title"):
        return None
    names = [((a.get("author") or {}).get("display_name") or "") for a in w.get("authorships") or []]
    loc, oa = w.get("primary_location") or {}, w.get("best_oa_location") or {}
    doi = str(w.get("doi") or "").replace("https://doi.org/", "")
    pdf = oa.get("pdf_url") or loc.get("pdf_url") or ""
    ax = _AX.search(doi) or re.search(r"arxiv\.org/(?:abs|pdf)/(\d{4}\.\d{4,5}|[a-z\-]+/\d{7})", f"{pdf} {oa.get('landing_page_url') or ''} {loc.get('landing_page_url') or ''}", re.I)
    out = {"id": wid, "t": re.sub(r"<[^>]+>", "", w["title"])[:300], "y": w.get("publication_year"), "c": int(w.get("cited_by_count") or 0), "a": [n for n in names if n][:3] + (["…"] if len(names) > 3 else []),
           "v": ((loc.get("source") or {}).get("display_name") or "")[:80], "doi": doi, "arxiv": ax.group(1) if ax else "", "pdf": pdf if str(pdf).startswith("https://") else "", "abs": _abstract(w.get("abstract_inverted_index"))}
    return {k: v for k, v in out.items() if v not in ("", None, [])} | {"c": out["c"]}


def _get(url: str) -> dict:
    for wait in (1.2, 2.6, 0):  # 問得太快會被擋一下（429）：等一等再問
        try:
            return sources._json(url)
        except sources.SourceError as e:
            if not wait or "429" not in str(e):
                raise
            time.sleep(wait)
    return {}


def _many(ids: list[str]) -> list[dict]:
    """一批代號 → 節點（一次最多問 50 個，幾批同時問）。"""
    ids = [i for i in ids if _WORK.fullmatch(i)]
    packs = [ids[i:i + 50] for i in range(0, len(ids), 50)]
    out: list[dict] = []
    if not packs:
        return out
    with ThreadPoolExecutor(2, thread_name_prefix="stars") as pool:
        for d in pool.map(lambda p: _get(f"{OA}?filter=openalex:{'|'.join(p)}&per-page=50&select={FIELDS}"), packs):
            out += [n for n in (node(w) for w in d.get("results") or []) if n]
    return out


def find(meta: dict) -> dict | None:
    """這份文件是 OpenAlex 裡的哪一篇：先用 arXiv 編號、DOI，再用標題（要幾乎一樣才算）。"""
    more = FIELDS + ",referenced_works,related_works"
    ax = sources.ARXIV_RE.search(str(meta.get("arxiv") or ""))
    num = re.sub(r"v\d+$", "", ax.group(1)) if ax else ""  # 2401.12345v2 → 2401.12345：資料庫只認沒有版本的
    keys = ([f"doi:10.48550/arxiv.{num}"] if num else []) + ([f"doi:{meta['doi']}"] if meta.get("doi") else [])
    for k in keys:
        try:
            w = _get(f"{OA}/{urllib.parse.quote(k, safe=':/.')}?select={more}")
            if w.get("id"):
                return w
        except sources.SourceError:
            continue
    title = meta.get("title_en") or meta.get("title_zh") or ""
    if len(norm(title)) < 12:
        return None
    q = urllib.parse.quote(re.sub(r"[^\w\s\-]", " ", title)[:240])
    for w in (_get(f"{OA}?filter=title.search:{q}&per-page=5&select={more}").get("results") or []):
        if norm(w.get("title")) == norm(title) or (norm(title).startswith(norm(w.get("title"))[:60]) and len(norm(w.get("title"))) > 24):
            return w
    return None


def around(w: dict) -> dict:
    c = node(w)
    ids = lambda k: [str(x).rsplit("/", 1)[-1] for x in w.get(k) or []]  # noqa: E731
    with ThreadPoolExecutor(3, thread_name_prefix="star") as pool:
        refs, near = pool.submit(_many, ids("referenced_works")[:200]), pool.submit(_many, ids("related_works")[:20])
        cites = pool.submit(_get, f"{OA}?filter=cites:{c['id']}&sort=cited_by_count:desc&per-page={MAX_CITES}&select={FIELDS}")
        r = sorted(refs.result(), key=lambda n: -n["c"])
        n = near.result()
        k = [x for x in (node(x) for x in cites.result().get("results") or []) if x]
    seen = {c["id"], *(x["id"] for x in r), *(x["id"] for x in k)}
    return {"v": 1, "at": int(time.time()), "center": c, "nref": len(r), "refs": r[:MAX_REFS], "cites": k, "near": [x for x in n if x["id"] not in seen]}


def library_index(lib) -> dict[str, str]:
    """文獻庫裡已經有的：arXiv 編號、DOI、標題 → 文件 id。"""
    out: dict[str, str] = {}
    for ws in lib.all():
        m = (ws.load("paper") or {}).get("meta") or {}
        ax = sources.ARXIV_RE.search(str(m.get("arxiv") or ""))
        for k in (re.sub(r"v\d+$", "", ax.group(1)).lower() if ax else "", str(m.get("doi") or "").lower(), norm(m.get("title_en"))):
            if len(k) > 6:
                out.setdefault(k, ws.id)
    return out


def _mark(data: dict, idx: dict[str, str]) -> dict:
    for x in [data["center"], *data["refs"], *data["cites"], *data["near"]]:
        hit = idx.get(str(x.get("arxiv") or "").lower()) or idx.get(str(x.get("doi") or "").lower()) or idx.get(norm(x.get("t")))
        if hit:
            x["lib"] = hit
        else:
            x.pop("lib", None)
    return data


def _cache(root: Path, name: str) -> Path:
    return paths.cache_dir(root) / "stars" / f"{name}.json"


def stars(lib, ws=None, work: str = "", fresh: bool = False) -> dict:
    name = ws.id if ws else work
    if not ws and not _WORK.fullmatch(work):
        raise ValueError(tr("找不到這篇論文"))
    f = _cache(lib.root, name)
    data = read_json(f, {}) or {}
    if fresh or data.get("v") != 1 or time.time() - data.get("at", 0) > KEEP:
        try:
            w = find((ws.load("paper") or {}).get("meta") or {}) if ws else _get(f"{OA}/{work}?select={FIELDS},referenced_works,related_works")
            if not w:
                raise ValueError(tr("學術資料庫尚未收錄這篇論文"))
            data = around(w)
        except sources.SourceError as e:
            if data.get("v") == 1:  # 連不上：先用舊的
                log.info("星圖：連不上，用舊的 %s", e)  # i18n-ok 記錄
            else:
                raise ValueError(tr("無法連線到學術資料庫，請稍後再試")) from e
        else:
            f.parent.mkdir(parents=True, exist_ok=True)
            write_json_atomic(f, data)
    return _mark(data, library_index(lib))
