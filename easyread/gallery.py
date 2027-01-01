"""圖表集：整份文件裡的圖和表一次列出來（不用翻譯過、不花額度），給頁面的「圖表集」用。

怎麼找：
- 圖題、表題（Figure 3、Fig. 2、Table 1、圖 4、表 2…開頭的行）：從它往上（圖）或往下（表）找到那一塊。
- 沒有題注的（投影片）：頁面上的圖片、一群擠在一起的線條（流程圖、曲線），夠大才算；每頁都一樣的底圖、校徽不算。
結果記在這台電腦的快取（PDF 沒換就不再找）。座標是畫面上的 0–1。
"""
from __future__ import annotations

import hashlib
import json
import re
from contextlib import closing
from pathlib import Path

from . import derive, paths, pdfwork
from .log import log
from .store import Workspace, read_json, write_json_atomic

VERSION = 14
CAPTION = re.compile(r"^\s*(?:(Supplementary\s+)?(Figure|Fig|Table|Algorithm|Chart|Scheme)\s*\.?\s*([A-Z]?\d+(?:\.\d+)?[a-z]?|[IVXL]{1,6}(?![A-Za-z]))|(圖|图|表)\s*([0-9０-９一二三四五六七八九十]+(?:[-.]\d+)?))\s*(?:[:：.．|]|\s|$)", re.I)  # i18n-ok 規則、標點


_TALK = re.compile(r"\s*(?:\([a-z]\)\s*)?[a-z]")  # 後面接小寫的是一句話（「Table 1 illustrates …」），題注是冒號、句點或大寫開頭


def _sig(root: Path) -> str:
    try:
        st = (root / "source.pdf").stat()
    except OSError:
        return ""
    return f"{st.st_size:x}-{int(st.st_mtime):x}"


def _lines(chars: list) -> list[dict]:
    """字元 → 一行一行（只求找得到題注和行距，不管閱讀順序）。"""
    out: list[dict] = []
    for ch, x0, y0, x1, y1 in chars:
        if y1 <= y0:
            continue
        last = out[-1] if out else None
        h = y1 - y0
        if last and min(y1, last["y1"]) - max(y0, last["y0"]) > .4 * min(h, last["y1"] - last["y0"]) and -.02 <= x0 - last["x1"] < .06:
            if x0 - last["x1"] > min(.004, max(.0017, h * .2)) and not ch.isspace() and not last["t"].endswith(" "):
                last["t"] += " "
            last["t"] += ch
            last["x1"], last["y0"], last["y1"] = max(last["x1"], x1), min(last["y0"], y0), max(last["y1"], y1)
        elif not ch.isspace():
            out.append({"t": ch, "x0": x0, "y0": y0, "x1": x1, "y1": y1})
    return [ln for ln in out if ln["t"].strip()]


_COMMON = {"self", "non", "pre", "post", "co", "re", "multi", "semi", "sub", "cross", "fine", "coarse", "high", "low", "large", "small", "long", "short", "real", "well", "state", "end", "one", "two", "three", "zero", "few", "top", "single", "full", "half", "all", "ground", "per", "task", "data", "time", "image", "text", "pixel", "point", "out", "in", "on", "off"}


def _join(a: str, b: str, seen: str = "") -> str:
    """兩行接起來。行尾的連字號後面接小寫：多半是一個字斷成兩半（compu-／tational），接回去；
    本來就有連字號的（fine-grained）留著——別的地方這樣寫過，或前半是常見的前綴、單字。"""
    m, n = re.search(r"([A-Za-z]+)[-\u00ad\u0002\ufffe]$", a), re.match(r"[a-z]+", b)
    if m and n:
        keep = m[1].lower() in _COMMON or f"{m[1]}-{n[0]}".lower() in seen.lower()
        return a[:-1] + ("-" if keep else "") + b
    return re.sub(r"[\u00ad\u0002\ufffe]$", "-", a) + " " + b


def _area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def _merge(boxes: list[list[float]], gap: float) -> list[list[float]]:
    """靠在一起的併成一塊（一直併到不能再併）。"""
    boxes = [list(b) for b in boxes]
    changed = True
    while changed:
        changed, out = False, []
        for b in boxes:
            for o in out:
                if b[0] <= o[2] + gap and b[2] >= o[0] - gap and b[1] <= o[3] + gap and b[3] >= o[1] - gap:
                    o[0], o[1], o[2], o[3] = min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])
                    changed = True
                    break
            else:
                out.append(b)
        boxes = out
    return boxes


def _objects(pdf: Path) -> list[dict]:
    """每一頁的圖片框和線條框（畫面座標）。每頁都在同一個位置的圖（底圖、校徽）拿掉。"""
    import pypdfium2.raw as c
    pages, seen = [], {}
    with pdfwork.open_pdf(pdf) as doc:
        for i in range(len(doc)):
            with closing(doc[i]) as page:
                bounds, rot = page.get_bbox(), page.get_rotation()
                imgs, vecs, n, wins = [], [], 0, {}
                for obj in page.get_objects(max_depth=3):
                    n += 1
                    if n > 6000:  # 向量圖動輒上萬條線：夠看出範圍就好
                        break
                    if obj.type not in (c.FPDF_PAGEOBJ_IMAGE, c.FPDF_PAGEOBJ_PATH):
                        continue
                    try:
                        at = pdfwork.object_bounds(obj, wins)
                        b = pdfwork._char_box(at, bounds, rot) if at else None
                    except Exception:  # noqa: BLE001
                        continue
                    if not b:
                        continue
                    if obj.type == c.FPDF_PAGEOBJ_IMAGE:
                        key = tuple(round(v, 2) for v in b)
                        seen[key] = seen.get(key, 0) + 1
                        imgs.append((b, key))
                    else:
                        vecs.append(b)
                pages.append({"imgs": imgs, "vecs": vecs})
    many = {k for k, v in seen.items() if v >= 3 and v >= .4 * len(pages)}
    for p in pages:
        p["rules"] = [b for b in p["vecs"] if b[3] - b[1] < .008 and .012 < b[2] - b[0] < .99]  # 橫線：表格的框（找表的範圍用，_ruled）
        p["imgs"] = [b for b, k in p["imgs"] if k not in many and _area(b) < .9]
        # 整頁寬、整頁高的路徑多半是裁切框（畫面上看不到），不拿來撐大圖的範圍
        p["vecs"] = [b for b in p["vecs"] if not (b[0] <= .005 and b[2] >= .995) and not (b[1] <= .005 and b[3] >= .995) and _area(b) < .6 and not (b[2] - b[0] > .6 and b[3] - b[1] < .006) and not (b[3] - b[1] > .6 and b[2] - b[0] < .006)]
    return pages


def _ruled(cap: list, vecs: list, lines: list[dict], lh: float) -> list | None:
    """有橫線的表：從題注往下（題注在表下面的就往上），一條一條左右對齊的橫線連起來，到最後一條為止。內文不會被算進去。"""
    rows: list[list[float]] = []
    for v in sorted((v for v in vecs if v[3] - v[1] < .008 and v[2] - v[0] > .012), key=lambda v: (round(v[1], 3), v[0])):  # 一格一段的線先接成一整條
        if rows and abs(rows[-1][1] - v[1]) < .003 and v[0] - rows[-1][2] < .012:
            rows[-1] = [min(rows[-1][0], v[0]), min(rows[-1][1], v[1]), max(rows[-1][2], v[2]), max(rows[-1][3], v[3])]
        else:
            rows.append(list(v))
    rows = [r for r in rows if r[2] - r[0] > .16 and min(r[2], cap[2]) > max(r[0], cap[0])]
    heads = [ln["y0"] for ln in lines if CAPTION.match(ln["t"]) and abs(ln["y0"] - cap[1]) > lh * .5]
    down = sorted((r for r in rows if r[1] >= cap[3] - lh * .6), key=lambda r: r[1])
    up = sorted((r for r in rows if r[3] <= cap[1] + lh * .6), key=lambda r: -r[1])
    for side, first, stop in ((down, lambda r: r[1] - cap[3], min((y for y in heads if y > cap[3]), default=9)), (up, lambda r: cap[1] - r[3], max((y for y in heads if y < cap[1]), default=-9))):
        if not side or first(side[0]) > lh * 3.4:
            continue
        top = side[0]
        same = [r for r in side if abs(r[0] - top[0]) < .03 and abs(r[2] - top[2]) < .03 and (r[1] < stop if side is down else r[1] > stop)]
        for k in range(1, len(same)):  # 隔很遠才又出現的一條，多半是頁尾線、下一個表
            if abs(same[k][1] - same[k - 1][1]) > .34:
                same = same[:k]
                break
        if len(same) > 1 and abs(same[-1][1] - same[0][1]) > lh * 1.4:
            return [min(cap[0], *(r[0] for r in same)), min(cap[1], *(r[1] for r in same)), max(cap[2], *(r[2] for r in same)), max(cap[3], *(r[3] for r in same))]
    return None


def _gap(cap: list, lines: list[dict], lh: float, objs: list = (), done: list = ()) -> list | None:
    """圖題上面、到上一段內文（或上一個圖表的題注）為止的那一塊：很多小圖拼成的、只有文字和線條的圖，靠找圖片會漏掉大半。"""
    w, mid = cap[2] - cap[0], (cap[0] + cap[2]) / 2
    wide = [ln for ln in lines if ln["x1"] - ln["x0"] > .3 and min(ln["x1"], cap[2]) - max(ln["x0"], cap[0]) > .5 * w]
    x0, x1 = (cap[0], cap[2]) if w > .6 or not wide else (min(cap[0], min(ln["x0"] for ln in wide)), max(cap[2], max(ln["x1"] for ln in wide)))
    if w < .5 and (x0 < .5 < x1) and x1 - x0 > .6:  # 雙欄裡的窄圖題：留在自己那一欄
        x0, x1 = (min(cap[0], .07), .5) if mid < .5 else (.5, max(cap[2], .93))
    top = .035
    words = lambda ln: len(re.findall(r"[A-Za-z\u3400-\u9fff]", ln["t"]))  # noqa: E731  i18n-ok 規則
    full = lambda ln: ln["x1"] - ln["x0"] > .62 * (x1 - x0) and words(ln) > 24 and ln["y1"] - ln["y0"] < lh * 1.7  # noqa: E731
    for ln in lines:
        if ln["y1"] > cap[1] + lh * .2 or min(ln["x1"], x1) - max(ln["x0"], x0) < .5 * min(ln["x1"] - ln["x0"], x1 - x0):
            continue
        # 內文是一行接一行的；單獨一行的是圖裡的標示（「Step 1 … Step 2 …」）
        body = full(ln) and any(q is not ln and lh * .5 < abs(q["y0"] - ln["y0"]) < lh * 2 and full(q) and min(q["x1"], ln["x1"]) - max(q["x0"], ln["x0"]) > .5 * (ln["x1"] - ln["x0"]) for q in lines)
        if body or CAPTION.match(ln["t"]) or (ln["y1"] < .062 and words(ln)):
            top = max(top, ln["y1"])
    for r in done:  # 上面已經框好的表、圖：不要帶到
        if r[3] <= cap[1] + lh and min(r[2], x1) - max(r[0], x0) > .2 * (x1 - x0):
            top = max(top, r[3])
    if cap[1] - top <= lh * 3.5:
        return None
    here = [g for g in objs if min(g[2], x1) > max(g[0], x0) and g[1] >= top - .005 and g[3] <= cap[1] + lh]
    rest = [ln for ln in lines if min(ln["x1"], x1) > max(ln["x0"], x0) and ln["y0"] >= top and ln["y1"] <= cap[1]]
    if here:  # 從真的有東西的地方開始
        top = max(top, min([g[1] for g in here] + [ln["y0"] for ln in rest]) - .004)
    return [x0, top, x1, cap[1]]


def _find_page(n: int, lines: list[dict], imgs: list, vecs: list, title: str, rules: list = ()) -> list[dict]:
    body = sorted(ln["y1"] - ln["y0"] for ln in lines)
    lh = body[len(body) // 2] if body else .015
    groups = _merge(imgs, .012) + [g for g in _merge(vecs, .014) if g[2] - g[0] > .08 and g[3] - g[1] > .05]
    groups = [g for g in _merge(groups, .01) if _area(g) > .012]
    out, used, whole = [], set(), " ".join(q["t"] for q in lines)
    for i, ln in enumerate(lines):
        m = CAPTION.match(ln["t"])
        if not m or _TALK.match(ln["t"][m.end():]) and not re.search(r"[:.|：]\s*$", m[0]):  # i18n-ok 標點；內文剛好在這裡換行：「Table 1 illustrates …」
            continue
        kind = "table" if (m[2] or m[4] or "").lower() in ("table", "表") else "figure"  # i18n-ok 規則、標點
        if m[2] and re.fullmatch(r"[IVXLivxl]+", m[3]) and (not m[3].isupper() or kind == "figure"):  # 羅馬數字的只有表（IEEE 的 TABLE I）
            continue
        label = (f"{'Figure' if (m[2] or '').lower() == 'fig' else m[2].title()} {m[3]}" if m[2] else f"{m[4]} {m[5]}")
        cap = [ln["x0"], ln["y0"], ln["x1"], ln["y1"]]
        text, j = ln["t"].strip(), i + 1
        while j < len(lines) and lines[j]["y0"] - cap[3] < lh * .9 and lines[j]["y0"] > cap[1] and (abs(lines[j]["x0"] - ln["x0"]) < .12 or abs(lines[j]["x0"] + lines[j]["x1"] - ln["x0"] - ln["x1"]) < .05) and len(text) < 420 and not CAPTION.match(lines[j]["t"]):
            text = _join(text, lines[j]["t"].strip(), whole)
            cap = [min(cap[0], lines[j]["x0"]), cap[1], max(cap[2], lines[j]["x1"]), max(cap[3], lines[j]["y1"])]
            j += 1
        if m[2] and len(text) < len(m[0]) + 2 and kind == "figure" and not groups:
            continue  # 內文裡剛好換行到「Figure 3」：旁邊沒有圖就不是題注
        over = lambda g: min(g[2], cap[2]) - max(g[0], cap[0]) > .3 * min(g[2] - g[0], cap[2] - cap[0])  # noqa: E731,B023
        near = [(k, g) for k, g in enumerate(groups) if k not in used and over(g) and (abs(g[3] - cap[1]) < .1 or abs(g[1] - cap[3]) < .1 or (g[1] < cap[1] < g[3]))]
        ruled = _ruled(cap, rules or vecs, lines, lh) if kind == "table" else None
        objs = imgs + vecs
        gap = _gap(cap, lines, lh, objs, [o["rect"] for o in out if o["label"]]) if kind == "figure" else None
        if gap and not any(min(g[2], gap[2]) > max(g[0], gap[0]) and min(g[3], gap[3]) - max(g[1], gap[1]) > .02 for g in objs):
            gap = None  # 上面什麼都沒有：不是圖
        if gap:
            box = [min(gap[0], cap[0]), gap[1], max(gap[2], cap[2]), cap[3]]
            used.update(k for k, g in enumerate(groups) if min(g[2], box[2]) - max(g[0], box[0]) > .5 * (g[2] - g[0]) and min(g[3], box[3]) - max(g[1], box[1]) > .5 * (g[3] - g[1]))
        elif ruled:
            box = ruled
            used.update(k for k, g in near if g[1] >= box[1] - .02 and g[3] <= box[3] + .02)
        elif near:
            near.sort(key=lambda kg: min(abs(kg[1][3] - cap[1]), abs(kg[1][1] - cap[3])))
            k, g = near[0]
            box = [min(g[0], cap[0]), min(g[1], cap[1]), max(g[2], cap[2]), max(g[3], cap[3])]
            used.add(k)
            for k2, g2 in enumerate(groups):  # 分成好幾塊的圖（(a)(b)(c)）：同一排、上下緊接的一起算
                if k2 not in used and _area(g2) < .5 and ((min(g2[3], g[3]) - max(g2[1], g[1]) > .5 * min(g2[3] - g2[1], g[3] - g[1])) or (abs(g2[3] - box[1]) < .02 and over(g2))):
                    box = [min(box[0], g2[0]), min(box[1], g2[1]), max(box[2], g2[2]), max(box[3], g2[3])]
                    used.add(k2)
        elif kind == "table":  # 沒有框線的表：題注下面（或上面）行距沒斷開的那一塊
            box = list(cap)
            for ln2 in sorted(lines, key=lambda q: q["y0"]):
                if ln2["y0"] >= box[3] - lh * .3 and ln2["y0"] - box[3] < lh * 1.9 and ln2["x1"] > cap[0] - .05 and ln2["x0"] < cap[2] + .05 and ln2["y1"] - cap[3] < .55:
                    box = [min(box[0], ln2["x0"]), box[1], max(box[2], ln2["x1"]), max(box[3], ln2["y1"])]
            if box[3] - cap[3] < lh * 2:
                continue
        else:
            continue
        for q in lines:  # 下一個圖表的題注開始了：到那裡為止
            if q["y0"] > cap[3] + lh and box[3] > q["y0"] and min(q["x1"], box[2]) > max(q["x0"], box[0]) and (k3 := CAPTION.match(q["t"])) and not _TALK.match(q["t"][k3.end():]):
                box[3] = q["y0"] - .01
                break
        box = [max(0, box[0] - .008), max(0, box[1] - .008), min(1, box[2] + .008), min(1, box[3] + .008)]
        out.append({"page": n, "rect": box, "kind": kind, "label": label, "text": re.sub(r"\s+", " ", text)[:400]})
    for k, g in enumerate(groups):
        if k in used or _area(g) < .03 or any(_area([max(g[0], o["rect"][0]), max(g[1], o["rect"][1]), min(g[2], o["rect"][2]), min(g[3], o["rect"][3])]) > .5 * _area(g) for o in out):
            continue
        inside = sum(1 for ln in lines if ln["x0"] > g[0] - .01 and ln["x1"] < g[2] + .01 and ln["y0"] > g[1] - .01 and ln["y1"] < g[3] + .01)
        if g in imgs or inside < 14 or _area(g) > .1:
            out.append({"page": n, "rect": [max(0, g[0] - .006), max(0, g[1] - .006), min(1, g[2] + .006), min(1, g[3] + .006)], "kind": "image", "label": "", "text": title})
    return sorted(out, key=lambda o: (o["rect"][1], o["rect"][0]))


def _shed(part, rect: list, lines: list[dict], lh: float) -> int:
    """圖的框最上面帶到的一兩行內文（上一段的最後一行、作者的信箱）要拿掉幾個像素：那一截全是字、和底下的圖隔著一條空白。"""
    from PIL import ImageChops, Image
    h, w = part.height, part.width
    ink = ImageChops.difference(part, Image.new("L", part.size, 255)).point(lambda v: 255 if v > 40 else 0).resize((1, h), Image.BOX)
    rows, unit, cut, y = [v > 1 for v in ink.getdata()], (rect[3] - rect[1]) / h, 0, 0
    while y < h * .4:
        while y < h and not rows[y]:
            y += 1
        a = y
        while y < h and (rows[y] or any(rows[y:y + max(1, round(lh * .5 / unit))])):
            y += 1
        b, blank = y, 0
        while y + blank < h and not rows[y + blank]:
            blank += 1
        top, bottom = rect[1] + a * unit, rect[1] + b * unit
        here = [ln for ln in lines if ln["y1"] > top and ln["y0"] < bottom and ln["x1"] > rect[0] and ln["x0"] < rect[2]]
        if b <= a or bottom - top > lh * 6 or blank * unit < lh * .7 or not here or sum(ln["y1"] - ln["y0"] for ln in here) < (bottom - top) * .45 or sum(len(ln["t"]) for ln in here) < 14:
            break
        cut, y = b, y + blank
    return cut


def _trim(root: Path, n: int, found: list[dict], lines: list[dict] = ()) -> None:
    """照頁面的樣子把四周的白邊收掉（圖片檔自帶白邊、裁掉的線條看不到）。做不到就照原來的框。"""
    try:
        from PIL import Image, ImageChops
        f = derive.page_image(root, n)
        with Image.open(f) as im:
            im = im.convert("L")
            for o in found:
                x0, y0, x1, y1 = o["rect"]
                a, b = round(x0 * im.width), round(y0 * im.height)
                part = im.crop((a, b, round(x1 * im.width), round(y1 * im.height)))
                if o["kind"] == "figure" and lines:
                    heights = sorted(ln["y1"] - ln["y0"] for ln in lines)
                    cut = _shed(part, o["rect"], lines, heights[len(heights) // 2])
                    if cut:
                        b += cut
                        part = part.crop((0, cut, part.width, part.height))
                bg = part.getpixel((0, 0))
                box = ImageChops.difference(part, Image.new("L", part.size, bg)).point(lambda v: 255 if v > 14 else 0).getbbox()
                if box and (box[2] - box[0]) * (box[3] - box[1]) > .12 * part.width * part.height:
                    m = round(im.width * .008)
                    o["rect"] = [max(0, a + box[0] - m) / im.width, max(0, b + box[1] - m) / im.height, min(im.width, a + box[2] + m) / im.width, min(im.height, b + box[3] + m) / im.height]
    except Exception:  # noqa: BLE001
        log.debug("圖表集：第 %s 頁收白邊沒成功", n)  # i18n-ok 記錄


def items(ws: Workspace) -> list[dict]:
    root, sig = Path(ws.root), _sig(Path(ws.root))
    if not sig:
        return []
    d = derive.extract(root)
    cache = paths.derived(root, "extract") / "gallery.json"
    data = read_json(cache, {}) or {}
    if isinstance(data, dict) and data.get("v") == VERSION and data.get("sig") == sig:
        return data.get("items") or []
    found: list[dict] = []
    try:
        for i, p in enumerate(_objects(root / "source.pdf"), 1):
            try:
                chars = json.loads((d / f"page-{i:03d}.chars.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                chars = []
            lines = _lines([c for c in chars if len(c) == 5])
            big = max(lines[:12], key=lambda ln: ln["y1"] - ln["y0"], default=None)
            here = _find_page(i, lines, p["imgs"], p["vecs"], big["t"].strip()[:120] if big else "", p.get("rules") or [])
            if here:
                _trim(root, i, here, lines)
            found += here
    except Exception:  # noqa: BLE001 —— PDF 壞了、被鎖住：當作沒有，下次再找
        log.exception("圖表集：找圖失敗 %s", root)  # i18n-ok 記錄
        return []
    for o in found:
        o["rect"] = [round(v, 4) for v in o["rect"]]
        o["id"] = hashlib.sha1(f"{o['page']}{o['rect']}".encode()).hexdigest()[:10]
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        write_json_atomic(cache, {"v": VERSION, "sig": sig, "items": found})
    except OSError:
        pass
    return found
