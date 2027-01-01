"""PDF 相关的机械活：渲染原页、抽文字和字符坐标、裁图、给译文段落定位原页区域。

这里不做任何翻译，也不调用模型。
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import unicodedata
from contextlib import closing, contextmanager
from functools import lru_cache
from pathlib import Path
from statistics import median

from . import paths
from .log import log
from .store import write_json_atomic

# PDFium is not thread-safe, even when threads open separate documents.
# Keep native handles and their cleanup inside the same process-wide lock.
_PDFIUM_LOCK = threading.RLock()
_LAYOUT_LOCK = threading.RLock()


def save_image(img, out: Path, fmt: str, **kw) -> None:
    """圖先寫到旁邊的暫存檔、寫完才換成正式的檔名。
    直接寫的話，另一個執行緒（背景預先做圖的、同一頁的另一個請求）會在寫到一半時看到「檔案已經在了」就拿去回給瀏覽器——
    那是半張圖，瀏覽器還會照快取標頭記一天，那一頁之後怎麼開都是壞的。"""
    out = Path(out)
    tmp = out.with_name(f"{out.name}.{os.getpid()}-{threading.get_ident()}.part")
    try:
        img.save(tmp, fmt, **kw)
        tmp.replace(out)
    finally:
        tmp.unlink(missing_ok=True)


_variant_locks: dict[str, threading.Lock] = {}
_variant_guard = threading.Lock()


def _variant_lock(out: Path) -> threading.Lock:
    """同一張圖同時只做一份（不同的圖照樣可以一起做）。"""
    with _variant_guard:
        return _variant_locks.setdefault(str(out), threading.Lock())


@contextmanager
def open_pdf(pdf: Path):
    """所有 PDFium 调用与资源释放共用一把锁，包括操作不同文档的线程。"""
    import pypdfium2 as pdfium
    with _PDFIUM_LOCK, closing(pdfium.PdfDocument(str(pdf))) as doc:
        yield doc


PLAIN = ".plain"  # 頁面圖的資料夾裡有這個：連結外框已經拿掉了（derive.tidy）


def boxed(page) -> bool:
    """這一頁有沒有會畫出外框的連結。"""
    from pypdfium2 import raw
    return any(raw.FPDFAnnot_GetSubtype(a) == raw.FPDF_ANNOT_LINK for i in range(raw.FPDFPage_GetAnnotCount(page.raw)) if (a := raw.FPDFPage_GetAnnot(page.raw, i)))


def plain_links(page) -> None:
    """LaTeX 的論文每個引用外面都有一圈綠框紅框（連結的外框，印出來不會有）：畫之前拿掉。只改記憶體裡的，不動檔案；連結本身還在。"""
    from pypdfium2 import raw
    try:
        for i in range(raw.FPDFPage_GetAnnotCount(page.raw)):
            a = raw.FPDFPage_GetAnnot(page.raw, i)
            if not a:
                continue
            if raw.FPDFAnnot_GetSubtype(a) == raw.FPDF_ANNOT_LINK:
                raw.FPDFAnnot_SetBorder(a, 0, 0, 0)
            raw.FPDFPage_CloseAnnot(a)
    except Exception:  # noqa: BLE001  拿不掉就照原樣畫
        log.debug("連結的外框拿不掉", exc_info=True)


def draw(page, scale: float):
    """畫一頁（回傳 pypdfium2 的 bitmap，用完要關）。所有要畫頁面的地方都走這裡，看起來才一致。"""
    plain_links(page)
    return page.render(scale=scale)


def render_pages(pdf: Path, out_dir: Path, scale: float = 2.4, quality: int = 84) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    pages = []
    with open_pdf(pdf) as doc:
        for i in range(len(doc)):
            with closing(doc[i]) as page, closing(draw(page, scale)) as bitmap:
                w, h = page.get_size()
                with bitmap.to_pil() as raw, raw.convert("RGB") as img:
                    name = f"page-{i + 1:03d}.webp"
                    save_image(img, out_dir / name, "WEBP", quality=quality, method=5)
                pages.append({"n": i + 1, "w": round(w, 2), "h": round(h, 2), "img": f"pages/{name}"})
    (out_dir / PLAIN).touch()
    return pages


def extract_text(pdf: Path, out_dir: Path) -> int:
    """每页一份 .txt（给 agent 读）和 .chars.json（给定位用，坐标按页宽高归一化）。"""
    from pypdfium2 import raw as pdfium_c

    out_dir.mkdir(parents=True, exist_ok=True)
    with open_pdf(pdf) as doc:
        for i in range(len(doc)):
            with closing(doc[i]) as page, closing(page.get_textpage()) as tp:
                # A tiled PDF can reference the entire source document on every
                # page. Unbounded text includes the off-page content; pdfplumber
                # also builds and retains a full Python layout for every tile.
                # Use one native text page for both outputs and close it eagerly.
                text = tp.get_text_bounded()
                bounds, rotation = page.get_bbox(), page.get_rotation()
                chars = []
                count = tp.count_chars()
                for index in range(count):
                    box = _char_box(tp.get_charbox(index, loose=True), bounds, rotation)
                    if box is None:
                        continue
                    # Indexing get_text_range() is unsafe: its string indices can
                    # differ from PDFium's character indices (generated newlines,
                    # unmapped glyphs, and non-BMP Unicode characters).
                    code = pdfium_c.FPDFText_GetUnicode(tp, index)
                    if 0xD800 <= code <= 0xDBFF and index + 1 < count:
                        low = pdfium_c.FPDFText_GetUnicode(tp, index + 1)
                        if 0xDC00 <= low <= 0xDFFF:
                            code = 0x10000 + ((code - 0xD800) << 10) + low - 0xDC00
                    if not code or code > 0x10FFFF or 0xD800 <= code <= 0xDFFF:
                        continue
                    char = chr(code)
                    if char in "\r\n":
                        continue
                    chars.append([char, *box])
                (out_dir / f"page-{i + 1:03d}.txt").write_text(text, encoding="utf-8")
                (out_dir / f"page-{i + 1:03d}.chars.json").write_text(json.dumps(chars, ensure_ascii=False), encoding="utf-8")
        return len(doc)


def _form_window(obj) -> tuple[float, float, float, float] | None:
    """這個物件所在的 Form 露出來的範圍（它的 /BBox：pdfium 放在裁切路徑的第一條）。圖裡常有畫到框外、其實看不到的東西。"""
    import ctypes

    import pypdfium2.raw as c
    try:
        clip = c.FPDFPageObj_GetClipPath(obj.raw)
        n = c.FPDFClipPath_CountPathSegments(clip, 0) if clip and c.FPDFClipPath_CountPaths(clip) > 0 else 0
        pts = []
        for k in range(min(n, 24)):
            x, y = ctypes.c_float(), ctypes.c_float()
            if c.FPDFPathSegment_GetPoint(c.FPDFClipPath_GetPathSegment(clip, 0, k), x, y):
                pts.append((x.value, y.value))
    except Exception:  # noqa: BLE001 —— 舊的 pdfium 沒有這幾個函式：當作沒有裁切
        return None
    return (min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)) if len(pts) >= 3 else None


def _address(obj) -> int:
    """pdfium 物件的位址（Python 那一層的 id 會重複用，不能拿來當快取的鑰匙）。"""
    import ctypes
    try:
        return ctypes.cast(obj.raw, ctypes.c_void_p).value or 0
    except Exception:  # noqa: BLE001
        return id(obj)


def object_bounds(obj, windows: dict | None = None) -> tuple[float, float, float, float] | None:
    """頁面物件的範圍，換算成整頁的座標；完全在框外、看不到的回 None。論文的圖多半包在 Form XObject 裡（LaTeX 的 \\includegraphics），
    pdfium 給的是那個小空間裡的座標，要一層層乘回來。windows：同一頁共用的快取（同一個 Form 的裁切範圍只查一次）。"""
    l, b, r, t = obj.get_bounds()
    up = getattr(obj, "container", None)
    if up is not None:
        key = _address(up)
        win = windows.get(key, 0) if windows is not None else 0
        if win == 0:
            win = _form_window(obj)
            if windows is not None:
                windows[key] = win
        if win:
            l, b, r, t = max(l, win[0]), max(b, win[1]), min(r, win[2]), min(t, win[3])
            if r <= l or t <= b:
                return None
    while up is not None:
        m = up.get_matrix()
        pts = [m.on_point(x, y) for x in (l, r) for y in (b, t)]
        l, r, b, t = min(p[0] for p in pts), max(p[0] for p in pts), min(p[1] for p in pts), max(p[1] for p in pts)
        up = getattr(up, "container", None)
    return l, b, r, t


def _char_box(box, bounds, rotation: int) -> list[float] | None:
    """PDF canvas -> rendered page, respecting CropBox origin and page rotation."""
    l, b, r, t = box
    L, B, R, T = bounds
    if r <= L or l >= R or t <= B or b >= T:
        return None
    x0, y0 = (max(l, L) - L) / (R - L), (T - min(t, T)) / (T - B)
    x1, y1 = (min(r, R) - L) / (R - L), (T - max(b, B)) / (T - B)
    if rotation == 90:
        x0, y0, x1, y1 = 1 - y1, x0, 1 - y0, x1
    elif rotation == 180:
        x0, y0, x1, y1 = 1 - x1, 1 - y1, 1 - x0, 1 - y0
    elif rotation == 270:
        x0, y0, x1, y1 = y0, 1 - x1, y1, 1 - x0
    return [round(v, 4) for v in (x0, y0, x1, y1)]


CROP_TARGET = 1800  # 截出來的圖至少這麼多像素寬：文章裡最寬約 735px，Retina 是 1470 裝置像素，再留一點放大的餘裕
CROP_SCALE = (3.0, 8.0)  # 倍率的下限、上限（整頁渲染的記憶體：612pt 的頁 8 倍是 4900px 寬，還好）


def cut(root: Path, page: int, box: list[float], width: int = 1500):
    """從 PDF 截一塊，回圖片物件（不存檔）；寬大約 width 像素，窄的圖也至少放大兩倍，字才看得清楚。"""
    with open_pdf(root / "source.pdf") as doc:
        with closing(doc[page - 1]) as pdf_page:
            scale = max(2.0, min(6.0, width / max(1.0, (box[2] - box[0]) * pdf_page.get_size()[0])))
        with closing(doc[page - 1]) as pdf_page, closing(draw(pdf_page, scale)) as bitmap:
            with bitmap.to_pil() as raw, raw.convert("RGB") as img:
                W, H = img.size
                return img.crop((int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)))


def crop(root: Path, page: int, box: list[float], out_name: str, scale: float | None = None) -> str:
    """box 是按页宽高归一化的 [x0, y0, x1, y1]；输出到 figures/，返回相对路径。
    scale 不給就按框的寬度算：小圖倍率高、整頁的圖倍率低，截出來都接近 CROP_TARGET 像素寬（以前固定 3 倍，窄一點的圖在 Retina 上糊）。"""
    with open_pdf(root / "source.pdf") as doc:
        with closing(doc[page - 1]) as pdf_page:
            if scale is None:
                width_pt, _ = pdf_page.get_size()
                want = max(1.0, (box[2] - box[0]) * width_pt)
                scale = max(CROP_SCALE[0], min(CROP_SCALE[1], CROP_TARGET / want))
        with closing(doc[page - 1]) as pdf_page, closing(draw(pdf_page, scale)) as bitmap:
            with bitmap.to_pil() as raw, raw.convert("RGB") as img:
                W, H = img.size
                x0, y0, x1, y1 = box
                with img.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))) as part:
                    (root / "figures").mkdir(exist_ok=True)
                    rel = f"figures/{out_name}.webp"
                    save_image(part, root / rel, "WEBP", quality=90)
    return rel


# ---------- 定位：译文段落 -> 原页区域 ----------

_MATH = re.compile(r"\$[^$]*\$")
_ALNUM = re.compile(r"[a-z0-9]")
LOCATE_VERSION = "5"  # 图形范围按页面上看得见的像素收边；旧论文打开时重算。


def _norm(s: str) -> str:
    return "".join(_ALNUM.findall(unicodedata.normalize("NFKC", s).lower()))


def _page_stream(extract_dir: Path, n: int):
    path = extract_dir / f"page-{n:03d}.chars.json"
    if not path.exists():
        return None
    chars = json.loads(path.read_text(encoding="utf-8"))
    text, idx = [], []
    for k, c in enumerate(chars):
        for t in _norm(c[0]):  # 连字 ﬁ/ﬂ 会展开成两个字母，指向同一个字符框
            text.append(t)
            idx.append(k)
    return "".join(text), idx, chars


def _anchors(en: str) -> tuple[str, str]:
    plain_parts = [p for p in _MATH.split(en) if _norm(p)]
    if not plain_parts:
        return "", ""
    head = _norm(plain_parts[0])[:28]
    tail = _norm(plain_parts[-1])[-28:]
    return head, tail


def _box(chars, idx, a: int, b: int):
    sel = [chars[idx[k]] for k in range(a, min(b, len(idx) - 1) + 1)]
    return [min(c[1] for c in sel), min(c[2] for c in sel), max(c[3] for c in sel), max(c[4] for c in sel)]


def _bounds(boxes: list[list[float]]) -> list[float]:
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


def _boxes(chars, idx, a: int, b: int) -> list[list[float]]:
    """保留栏间空白：横向不相连的字符分组各有一个框，而不是取整段的外接框。"""
    selected = [chars[i][1:5] for i in set(idx[a:min(b + 1, len(idx))])]
    selected = [box for box in selected if box[2] > box[0] and box[3] > box[1]]
    if not selected:
        return [_box(chars, idx, a, b)]
    gap = max(0.008, median(box[2] - box[0] for box in selected) * 2.5)
    boxes = []
    for box in sorted(selected, key=lambda box: box[0]):
        if not boxes or box[0] > boxes[-1][2] + gap:
            boxes.append(list(box))
        else:
            boxes[-1] = _bounds([boxes[-1], box])
    return boxes


def block_english(block: dict) -> str:
    if block.get("type") == "list":
        return " ".join(it.get("en", "") for it in block.get("items", []))
    if block.get("type") in ("table", "figure"):
        return block.get("caption_en", "")
    return block.get("en", "")


def locate(root: Path) -> dict:
    with _LAYOUT_LOCK:
        return _locate(root)


def _locate(root: Path) -> dict:
    paper = json.loads((root / "paper.json").read_text(encoding="utf-8"))
    extract_dir = paths.derived(root, "extract")
    # Blocks may arrive out of page order during parallel translation. Keep only
    # the current/next page streams instead of retaining a whole book's chars.
    @lru_cache(maxsize=2)
    def stream(n):
        return _page_stream(extract_dir, n)

    layout: dict[str, dict] = {}
    cursor: dict[int, int] = {}
    for block in paper.get("blocks", []):
        bid, page = block.get("id"), block.get("page")
        if not bid or not page:
            continue
        if block.get("box"):
            layout[bid] = {"page": page, "box": block["box"], "src": "manual"}
            continue
        head, tail = _anchors(block_english(block))
        if not head:
            continue
        heads = [head]
        if block.get("type") == "heading" and block.get("num"):
            heads.insert(0, _anchors(f"{block['num']} {block.get('en', '')}")[0])
        for pn in (page, page + 1):
            st = stream(pn)
            if not st:
                continue
            text, idx, chars = st
            a = -1
            for h in heads:
                a = text.find(h, cursor.get(pn, 0) if pn == page else 0)
                if a < 0:
                    a = text.find(h)
                if a >= 0:
                    break
            if a < 0:
                continue
            b = text.find(tail, a) if tail else -1
            end = b + len(tail) - 1 if b >= 0 else min(a + len(_norm(block_english(block))), len(idx) - 1)
            boxes = _boxes(chars, idx, a, end)
            layout[bid] = {"page": pn, "box": _bounds(boxes), "src": "text" if b >= 0 else "head"}
            if len(boxes) > 1:
                layout[bid]["boxes"] = boxes
            cursor[pn] = end
            break
    _extend_captioned(paper.get("blocks", []), layout, root)
    _clamp_overlaps(layout)
    _fill_gaps(paper.get("blocks", []), layout)
    write_json_atomic(root / "layout.json", layout)
    (extract_dir / "locate.version").write_text(LOCATE_VERSION, encoding="utf-8")
    return layout


def refresh_layout(root: Path) -> None:
    """沿用上游的版本标记；并发打开同一篇论文时只重算一次。"""
    with _LAYOUT_LOCK:
        marker = paths.derived(root, "extract") / "locate.version"
        if not (root / "layout.json").exists() or not (root / "paper.json").exists():
            return
        if not any((paths.derived(root, "extract")).glob("page-*.chars.json")):
            return
        if marker.exists() and marker.read_text(encoding="utf-8").strip() == LOCATE_VERSION:
            return
        locate(root)


def _overlap_x(a: list, x0: float, x1: float) -> bool:
    return max(a[0], x0) < min(a[2], x1) - 0.01


def _column(locs: list[dict], box: list) -> tuple[float, float] | None:
    """双栏页上 box 所在那一栏的左右边界；单栏页或 box 本身横跨两栏时返回 None。"""
    left = [l["box"] for l in locs if l["box"][2] <= 0.55]
    right = [l["box"] for l in locs if l["box"][0] >= 0.45]
    if len(left) < 2 or len(right) < 2 or box[2] - box[0] > 0.5:
        return None
    col = right if (box[0] + box[2]) / 2 >= 0.5 else left
    return min(b[0] for b in col), max(b[2] for b in col)


def _page_locs(layout: dict, page: int) -> list[dict]:
    return [{"page": page, "box": box, "src": loc["src"], "_parent": loc}
            for loc in layout.values() if loc["page"] == page
            for box in loc.get("boxes") or [loc["box"]]]


def _extend_captioned(blocks: list[dict], layout: dict, root: Path | None = None):
    """图优先用 PDF 图形边界；表格或无法识别的图按题注所在栏估算。"""
    from .figure_geometry import locate_figures
    visual = locate_figures(root, blocks, layout) if root else {}
    for block in blocks:
        loc = layout.get(block.get("id"))
        if block.get("type") not in ("table", "figure") or not loc or loc.get("src") == "manual":
            continue
        if block["id"] in visual:
            loc["box"] = visual[block["id"]]
            loc.pop("boxes", None)
            loc["src"] = "graphic"
            continue
        x0, y0, x1, y1 = loc["box"]
        others = [l for l in _page_locs(layout, loc["page"]) if l["_parent"] is not loc]
        col = _column(others, loc["box"])
        if col:
            x0, x1 = col
        elif x1 - x0 < 0.45 and abs((x0 + x1) / 2 - 0.5) > 0.1:  # 窄题注偏在一侧：正文绕排的小表/小图
            x0, x1 = max(0.05, x0 - 0.02), min(0.95, x1 + 0.02)
        else:
            x0, x1 = min(x0, 0.15), max(x1, 0.85)
        same_col = [l["box"] for l in others if _overlap_x(l["box"], x0, x1)]
        if block.get("caption_pos", "below") == "below":
            above = [b[3] for b in same_col if b[3] < y0]
            y0 = max(above) + 0.005 if above else 0.08
        else:
            below = [b[1] for b in same_col if b[1] > y1]
            y1 = min(below) - 0.005 if below else 0.92
        loc["box"] = [x0, round(y0, 4), x1, round(y1, 4)]
        loc.pop("boxes", None)  # 图表框要包含图像本身，按题注扩展后用整个区域。
        loc["src"] = "caption"  # 撑过的框旁边常有绕排正文，后面截重叠时不能再截它


def _clamp_overlaps(layout: dict):
    """只匹配到开头的块按长度估了结尾，可能压到同一栏的下一块；截到它的上沿。"""
    by_page = {page: _page_locs(layout, page) for page in {loc["page"] for loc in layout.values()}}
    for locs in by_page.values():
        locs.sort(key=lambda l: l["box"][1])
        for i, cur in enumerate(locs):
            if cur["src"] not in ("head", "text"):
                continue
            nxt = next((l for l in locs[i + 1:] if l["_parent"] is not cur["_parent"]
                        and _overlap_x(l["box"], cur["box"][0], cur["box"][2])
                        and l["box"][1] > cur["box"][1]), None)
            if nxt and cur["box"][3] > nxt["box"][1]:
                cur["box"][3] = round(nxt["box"][1] - 0.002, 4)
    for loc in layout.values():
        if loc.get("boxes"):
            loc["box"] = _bounds(loc["boxes"])


def _fill_gaps(blocks: list[dict], layout: dict):
    """公式这类没有英文可匹配的块：放在同一栏里下一块之上、上方最近一块之下。"""
    for i, block in enumerate(blocks):
        bid = block.get("id")
        if not bid or bid in layout or not block.get("page"):
            continue
        page = block["page"]
        locs = _page_locs(layout, page)
        prev = next((layout[b["id"]] for b in reversed(blocks[:i]) if layout.get(b.get("id"), {}).get("page") == page), None)
        nxt = next((layout[b["id"]] for b in blocks[i + 1:] if layout.get(b.get("id"), {}).get("page") == page), None)
        if prev and prev.get("boxes"):
            prev = {**prev, "box": prev["boxes"][-1]}
        if nxt and nxt.get("boxes"):
            nxt = {**nxt, "box": nxt["boxes"][0]}
        ref = prev or nxt
        col = _column(locs, ref["box"]) if ref else None
        x0, x1 = col if col else (0.12, 0.88)
        if nxt and not _overlap_x(nxt["box"], x0, x1):
            nxt = None  # 下一块在另一栏，不能拿它当下沿
        bottom = nxt["box"][1] if nxt else 0.92
        above = [l["box"][3] for l in locs if _overlap_x(l["box"], x0, x1) and l["box"][3] <= bottom + 0.001]
        top = max(above) if above else 0.08
        if bottom - top < 0.01:
            bottom = top + 0.04
        layout[bid] = {"page": page, "box": [x0, round(top, 4), x1, round(bottom, 4)], "src": "between"}


def engine_image(root: Path, n: int) -> Path:
    """给翻译模型看的原页图（JPEG，模型工具普遍支持），按需生成。"""
    out = paths.derived(root, "extract") / f"page-{n:03d}.jpg"
    with _PDFIUM_LOCK:
        if not out.exists():
            out.parent.mkdir(parents=True, exist_ok=True)
            with open_pdf(root / "source.pdf") as doc:
                with closing(doc[n - 1]) as page, closing(draw(page, 2.0)) as bitmap:
                    with bitmap.to_pil() as raw, raw.convert("RGB") as img:
                        save_image(img, out, "JPEG", quality=82)
    return out


BIG = 1600  # 這個寬度以上的頁面圖：色彩取樣用 4:2:0，放在 x{寬}（舊版的 w{寬} 是 4:4:4，瀏覽器解開要用三倍的顯示記憶體，不再用）


def _variant_dir(root: Path, width: int) -> Path:
    return paths.derived(root, "pages") / f"{'x' if width >= BIG else 'w'}{width}"


def variant_file(root: Path, name: str, width: int) -> Path | None:
    """這一頁這個寬度已經做好的圖：新的是 .jpg，舊版做的 .webp 也照樣用（不用重做）。"""
    d = _variant_dir(root, width)
    stem = Path(name).stem
    for ext in (".jpg", ".webp"):
        p = d / (stem + ext)
        if p.exists():
            return p
    return None


def variant_width(width: int) -> int:
    return max(400, min(4000, width // 100 * 100))


def page_variant(root: Path, rel: str, width: int) -> Path | None:
    """原页图按宽度给：比原图（2.4 倍渲染、约 1500 像素宽）小的缩小，比原图大的（PDF 优先模式放大看）从 PDF 重新渲染。
    生成一次缓存在 pages/w{宽}/。
    存成 JPEG（品質 90、不降色度取樣）：放大看字和 WebP 看不出差別，但做一張快二十倍（3200 寬：18 毫秒對 390 毫秒）、
    瀏覽器解碼快三倍——捲到還沒做過的頁不用等，大圖解碼也不卡捲動。檔案大一倍，但只放在這台電腦的快取裡、走本機連線。
    大張的用 4:2:0 色彩取樣（品質 92）：瀏覽器直接拿亮度、色度兩張小圖上顯示卡，一頁的顯示記憶體從四位元組一點變成一點五——
    2400 寬的一頁從 30 MB 變 11 MB；字的邊緣是亮度決定的，放大三倍比過看不出差別。"""
    width = variant_width(width)
    pages = paths.derived(root, "pages")  # 同步模式下在本機快取
    src = (pages / rel.split("/", 1)[1]).resolve() if rel.startswith("pages/") else (root / rel).resolve()
    if not src.is_relative_to(pages.resolve()) or not src.is_file():
        return None
    have = variant_file(root, src.name, width)
    if have:
        return have
    out = _variant_dir(root, width) / (src.stem + ".jpg")
    how = {"quality": 92, "subsampling": 2} if width >= BIG else {"quality": 90, "subsampling": 0}
    from PIL import Image
    with Image.open(src) as im:
        src_w, src_h = im.size
    # 原圖和要的寬度差不多（5% 以內）：就給原圖，不另外做一張。投影片的原圖 2304 寬，大視窗要的是 2400——為了多那 4%，
    # 每一頁都得從 PDF 重畫（一頁一兩百毫秒，而且一次只能畫一頁），第一次捲過去整排都是等圖的空白頁；瀏覽器自己放大 4% 看不出來
    if width * 0.95 <= src_w <= width * 1.05:
        return src
    if not out.parent.exists() and width >= BIG:
        shutil.rmtree(pages / f"w{width}", ignore_errors=True)  # 舊版做的同一個寬度的快取：用不到了
    out.parent.mkdir(exist_ok=True)
    with _variant_lock(out):  # 同一張同時來了兩個請求（或背景正在預先做）：等前一個做完直接用
        if out.exists():
            return out
        if src_w > width:
            with Image.open(src) as im, im.resize((width, round(src_h * width / src_w)), Image.LANCZOS) as small, small.convert("RGB") as rgb:
                save_image(rgb, out, "JPEG", **how)
            return out
        m = re.search(r"page-(\d+)\.webp$", src.name)
        pdf = root / "source.pdf"
        if not m or not pdf.exists():
            return src
        with open_pdf(pdf) as doc:
            with closing(doc[int(m.group(1)) - 1]) as page:
                w, _ = page.get_size()
                with closing(draw(page, min(8.0, width / max(w, 1)))) as bitmap, bitmap.to_pil() as raw, raw.convert("RGB") as img:
                    save_image(img, out, "JPEG", **how)
    return out


PANEL_WIDTH = 1000  # 原页面板默认要的宽度（阅读页按面板宽度只会要 1000 或 1600）


def warm_variants(root: Path, width: int = PANEL_WIDTH) -> None:
    """后台把整篇的面板图都先生成好，打开原页面板时不用等。"""
    pages_dir = paths.derived(root, "pages")
    if not pages_dir.exists():
        return
    for src in sorted(pages_dir.glob("page-*.webp")):
        if not variant_file(root, src.name, variant_width(width)):
            page_variant(root, f"pages/{src.name}", width)


def prepare(root: Path) -> list[dict]:
    """渲染原页 + 抽文字，返回 meta.pages。"""
    pages = render_pages(root / "source.pdf", paths.derived(root, "pages"))
    extract_text(root / "source.pdf", paths.derived(root, "extract"))
    return pages
