"""把閱讀頁上的東西帶走：
- pages(ws, "1-3,8")：挑幾頁另存成一份 PDF（頁面牆用）。
- annotated(ws, margin=False)：把畫線、手繪、框選、寫在頁面上的字、筆記和提問寫進 PDF。寫進去的是真的 PDF 註解——
  預覽程式、Acrobat、Chrome、iPad 的 GoodNotes 都看得到，也還能再改、再刪；每一則都附外觀（/AP），不靠閱讀器自己猜要畫成什麼樣。
  margin=True：每一頁右邊多一欄，筆記直接印在旁邊（像 PowerPoint 的「備忘稿」），列印、交給同學最方便。

座標：我們存的是「畫面上看到的頁面」的 0–1（左上角起算），PDF 是左下角起算、可能裁過邊、可能轉過 90 度（_Geo 換算）。
字：用 App 自己帶的字型（web/fonts，fonts.css 的 unicode-range 說哪個字在哪一片）畫成圖放進去，換一台電腦看也一樣。
"""
from __future__ import annotations

import io
import math
import re
import zlib
from functools import lru_cache
from pathlib import Path

from .i18n import tr
from .store import Workspace

FONTS = Path(__file__).parent / "web" / "fonts"
HL = {"yellow": (1, .87, .30), "green": (.62, .90, .64), "blue": (.62, .80, 1), "pink": (1, .66, .72), "orange": (1, .78, .50),
      "purple": (.82, .74, 1), "teal": (.58, .90, .90), "gray": (.84, .84, .87), "red": (1, .62, .62), "ink": (.80, .81, .85)}
INK = {"yellow": (.85, .64, 0), "green": (.12, .56, .30), "blue": (.15, .42, .90), "pink": (.86, .20, .42), "orange": (.90, .42, .06),
       "purple": (.46, .30, .86), "teal": (.05, .53, .56), "gray": (.20, .21, .25), "red": (.90, .22, .23), "ink": (.13, .14, .17)}
TEXT_SIZES = [0.78, 1, 1.32, 1.75, 2.4]  # pagetext.js 的 SIZES
QUESTION = (.42, .36, .92)


def spec(text: str, total: int) -> list[int]:
    """"1-3,8" → [1, 2, 3, 8]（照寫的順序，不重複；超出範圍的不要）。"""
    out: list[int] = []
    for part in re.split(r"[,，\s]+", text or ""):  # i18n-ok 規則、標點
        m = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
        if not m:
            continue
        a, b = int(m[1]), int(m[2] or m[1])
        for n in range(max(1, min(a, b)), min(total, max(a, b)) + 1):
            if n not in out:
                out.append(n)
    return out


def _stem(ws: Workspace) -> str:
    meta = (ws.load("paper") or {}).get("meta") or {}
    name = meta.get("title_en") or meta.get("title_zh") or meta.get("short_zh") or "FOLI"
    return re.sub(r'[\\/:*?"<>|\s]+', " ", name).strip()[:80] or "FOLI"


def _source(ws: Workspace) -> Path:
    pdf = ws.root / "source.pdf"
    if not pdf.exists():
        raise ValueError(tr("找不到這份文件的 PDF"))
    return pdf


def _write(writer) -> bytes:
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def pages(ws: Workspace, which: str) -> tuple[bytes, str]:
    from pypdf import PdfReader, PdfWriter
    reader = PdfReader(str(_source(ws)))
    nums = spec(which, len(reader.pages))
    if not nums:
        raise ValueError(tr("沒有選到頁"))
    writer = PdfWriter()
    for n in nums:
        writer.add_page(reader.pages[n - 1])
    writer.compress_identical_objects()
    label = which.replace(",", "、") if len(which) < 24 else tr("{n} 頁", n=len(nums))  # i18n-ok 規則、標點
    return _write(writer), f"{_stem(ws)} p.{label}.pdf"


# ---------- 座標 ----------
class _Geo:
    """畫面上的 0–1 ↔ PDF 的點（一頁一個）。w、h：畫面上看到的寬高（點），轉過的頁已經換過來。"""

    def __init__(self, page):
        box = page.cropbox
        media = page.mediabox
        self.L, self.B = max(float(box.left), float(media.left)), max(float(box.bottom), float(media.bottom))
        self.R, self.T = min(float(box.right), float(media.right)), min(float(box.top), float(media.top))
        self.rot = int(page.rotation or 0) % 360
        w, h = self.R - self.L, self.T - self.B
        self.w, self.h = (h, w) if self.rot in (90, 270) else (w, h)

    def pt(self, x: float, y: float) -> tuple[float, float]:
        if self.rot == 90:
            x, y = y, 1 - x
        elif self.rot == 180:
            x, y = 1 - x, 1 - y
        elif self.rot == 270:
            x, y = 1 - y, x
        return self.L + x * (self.R - self.L), self.T - y * (self.T - self.B)

    def rect(self, x0, y0, x1, y1) -> list[float]:
        a, b = self.pt(x0, y0), self.pt(x1, y1)
        return [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]

    def quad(self, x0, y0, x1, y1) -> list[float]:
        """四個角：左上、右上、左下、右下（畫面上的方向，轉過的頁也對）。"""
        return [v for p in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)) for v in self.pt(*p)]


def _f(*vals) -> str:
    return " ".join(f"{v:.3f}".rstrip("0").rstrip(".") for v in vals)


def _rgb(c, op: str) -> str:
    return _f(*c) + " " + op


# ---------- 手繪：ink.js 存的格式 ----------
def unpack(text: str) -> list[tuple[float, float, float]]:
    """inkPack 的反過來：36 進位的差值 → [(x, y, 壓力)]，單位是頁寬的萬分之一。"""
    out, x, y = [], 0, 0
    parts = str(text or "").split()
    for i in range(0, len(parts) - 2, 3):
        try:
            x += int(parts[i], 36)
            y += int(parts[i + 1], 36)
            out.append((x, y, int(parts[i + 2], 36) / 35))
        except ValueError:
            break
    return out


def _curve(pts: list[tuple[float, float]]) -> str:
    """經過每一點的平滑曲線（Catmull–Rom 換成貝茲）。"""
    s = _f(*pts[0]) + " m "
    if len(pts) == 2:
        return s + _f(*pts[1]) + " l "
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        s += _f(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, *c) + " c "
    return s


def _oval(cx, cy, rx, ry) -> str:
    k = .5523
    return (_f(cx - rx, cy) + " m " + _f(cx - rx, cy + k * ry, cx - k * rx, cy + ry, cx, cy + ry) + " c " + _f(cx + k * rx, cy + ry, cx + rx, cy + k * ry, cx + rx, cy) + " c "
            + _f(cx + rx, cy - k * ry, cx + k * rx, cy - ry, cx, cy - ry) + " c " + _f(cx - k * rx, cy - ry, cx - rx, cy - k * ry, cx - rx, cy) + " c ")


def _poly(pts, close=True) -> str:
    return _f(*pts[0]) + " m " + "".join(_f(*p) + " l " for p in pts[1:]) + ("h " if close else "")


# 印章裡的圖樣：24×24，y 往下（和 ink.js 的 MARKS、SOLID 同一個意思，這裡只用直線和圓）
_CUTS = {"check": [[(7, 12.5), (10.5, 16), (17, 8.5)]], "cross": [[(8, 8), (16, 16)], [(16, 8), (8, 16)]],
         "bang": [[(12, 6.5), (12, 13)], [(12, 17), (12, 17.2)]], "ask": [[(9, 9.3), (9.8, 7.4), (12, 6.6), (14.2, 7.6), (14.8, 9.6), (13.6, 11.4), (12, 12.6), (12, 13.8)], [(12, 17), (12, 17.2)]],
         "bulb": [[(9.4, 17), (14.6, 17)], [(10, 14.4), (8.4, 12), (8.4, 9.6), (10, 7.4), (12, 6.7), (14, 7.4), (15.6, 9.6), (15.6, 12), (14, 14.4), (10, 14.4)]]}


def _stamp(k: str, to, unit: float, color) -> tuple[str, str]:
    """回傳（內容串流, 要寫在上面的字）。to(x, y)：24×24 裡的一點 → PDF 的點。"""
    if k == "star":
        pts = [(12 + r * math.cos(math.radians(a)), 12.6 + r * math.sin(math.radians(a))) for i in range(10) for r, a in [((11.4, 4.9)[i % 2], -90 + 36 * i)]]
        return _rgb(color, "rg") + " " + _poly([to(*p) for p in pts]) + "f\n", ""
    if k == "heart":
        c = [(12, 21), (1, 14, 1, 4, 7, 4), (10, 4, 12, 7, 12, 7), (12, 7, 14, 4, 17, 4), (23, 4, 23, 14, 12, 21)]
        s = _f(*to(*c[0])) + " m " + "".join(_f(*to(p[0], p[1]), *to(p[2], p[3]), *to(p[4], p[5])) + " c " for p in c[1:])
        return _rgb(color, "rg") + " " + s + "f\n", ""
    if k == "fire":
        c = [(12, 22), (4, 22, 3, 14, 7, 10), (8, 12, 9, 12, 10, 12), (9, 7, 11, 3, 14, 2), (14, 7, 20, 9, 20, 15), (20, 20, 16, 22, 12, 22)]
        s = _f(*to(*c[0])) + " m " + "".join(_f(*to(p[0], p[1]), *to(p[2], p[3]), *to(p[4], p[5])) + " c " for p in c[1:])
        return _rgb(color, "rg") + " " + s + "f\n", ""
    if k == "flag":
        return (_rgb(color, "rg") + " " + _poly([to(*p) for p in [(6, 3), (20, 3), (16.5, 8.5), (20, 14), (6, 14)]]) + "f " + _rgb(color, "RG") + f" {_f(1.8 * unit)} w 1 J "
                + _f(*to(5.4, 3)) + " m " + _f(*to(5.4, 22)) + " l S\n"), ""
    if k.startswith("t:"):
        return _rgb(color, "rg") + " " + _poly([to(*p) for p in [(1, 1), (23, 1), (23, 23), (1, 23)]]) + "f\n", k[2:]
    cx, cy = to(12, 12)
    s = _rgb(color, "rg") + " " + _oval(cx, cy, 11 * unit, 11 * unit) + "f\n"
    if k.startswith("num"):
        return s, k[4:] or "1"
    s += f"1 1 1 RG {_f(2.1 * unit)} w 1 J 1 j "
    for line in _CUTS.get(k, []):
        s += _poly([to(*p) for p in line], False) + "S "
    return s + "\n", ""


# ---------- 字：App 自己的字型畫成圖 ----------
@lru_cache(maxsize=1)
def _ranges() -> list[tuple[int, int, str]]:
    out = []
    try:
        css = (FONTS.parent / "css" / "fonts.css").read_text(encoding="utf-8")
    except OSError:
        return out
    for m in re.finditer(r'font-family: "Plex TC"; src: url\(/web/fonts/([\w.-]+)[^)]*\)[^;]*; font-weight: 500;.*?unicode-range: ([^;]+);', css):
        for part in m[2].split(","):
            a, _, b = part.strip()[2:].partition("-")
            out.append((int(a, 16), int(b or a, 16), m[1]))
    out.sort(key=lambda r: r[1] - r[0])  # 範圍小的先看：常用字那片寫得最細
    return out


@lru_cache(maxsize=64)
def _font(name: str, size: int):
    from PIL import ImageFont
    f = ImageFont.truetype(str(FONTS / name), size)
    if name == "geist.woff2":
        try:
            f.set_variation_by_axes([500])
        except (OSError, AttributeError):
            pass
    return f


def _file_of(ch: str) -> str:
    c = ord(ch)
    if c < 0x2E80 and c not in (0x2014, 0x2015, 0x2025, 0x2026, 0x2027):
        return "geist.woff2"
    return next((f for a, b, f in _ranges() if a <= c <= b), "geist.woff2")


def plain(md: str) -> str:
    """筆記的 Markdown → 印在 PDF 上的純文字（公式留 TeX，常見的符號換成真的符號）。"""
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", md or "")
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"^\s*[-*+]\s+(\[[ xX]\]\s*)?", lambda m: ("☐ " if m[1] and "x" not in m[1].lower() else "☑ " if m[1] else "• "), t, flags=re.M)
    t = re.sub(r"^#{1,6}\s*|^>\s?", "", t, flags=re.M)
    t = re.sub(r"\*\*|__|~~|==|`+", "", t)

    def tex(m):
        s = m[1] or m[2] or ""
        s = re.sub(r"\\(?:mathrm|mathbf|mathcal|mathbb|text|operatorname|boldsymbol|hat|bar|tilde|vec)\s*\{([^{}]*)\}", r"\1", s)
        s = re.sub(r"\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", r"(\1)/(\2)", s)
        s = re.sub(r"\\([A-Za-z]+)", lambda k: _TEX.get(k[1], k[1]), s)
        return re.sub(r"[{}]|\\[,;! ]", "", s)
    t = re.sub(r"\$\$(.+?)\$\$|\$([^$\n]+)\$", tex, t, flags=re.S)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


_TEX = {"alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ", "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν",
        "xi": "ξ", "pi": "π", "rho": "ρ", "sigma": "σ", "tau": "τ", "phi": "φ", "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω", "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ",
        "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω", "sum": "Σ", "prod": "Π", "int": "∫", "partial": "∂", "nabla": "∇", "infty": "∞", "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥",
        "neq": "≠", "approx": "≈", "sim": "~", "times": "×", "cdot": "·", "pm": "±", "to": "→", "rightarrow": "→", "Rightarrow": "⇒", "leftarrow": "←", "in": "∈", "notin": "∉", "subset": "⊂",
        "cup": "∪", "cap": "∩", "forall": "∀", "exists": "∃", "sqrt": "√", "log": "log", "exp": "exp", "max": "max", "min": "min", "arg": "arg", "mid": "|", "vert": "|", "ldots": "…", "dots": "…",
        "left": "", "right": "", "quad": " ", "qquad": "  ", "succ": "≻", "prec": "≺", "propto": "∝"}


def _runs(text: str, size: int) -> list[tuple[str, object]]:
    out: list[list] = []
    for ch in text:
        name = _file_of(ch)
        if out and out[-1][1] == name:
            out[-1][0] += ch
        else:
            out.append([ch, name])
    return [(t, _font(n, size)) for t, n in out]


def _width(text: str, size: int) -> float:
    return sum(f.getlength(t) for t, f in _runs(text, size))


def wrap(text: str, width: float, size: int) -> list[str]:
    """照寬度折行：中文哪裡都能折，英文整個字一起；標點不放在行首。"""
    lines = []
    for para in text.split("\n"):
        cur = ""
        for tok in re.findall(r"[A-Za-z0-9_'’./%+=\-]+|\s+|.", para):
            if cur and _width(cur + tok.rstrip(), size) > width and not re.match(r"[，。、；：！？）」』】…,.;:!?)\]]", tok):  # i18n-ok 規則、標點
                lines.append(cur.rstrip())
                cur = ""
                if tok.isspace():
                    continue
            while len(tok) > 1 and _width(tok, size) > width:  # 一個字就比一行寬（網址）：硬切
                k = max(1, next((i for i in range(1, len(tok)) if _width(tok[:i + 1], size) > width), len(tok)))
                lines.append(tok[:k])
                tok = tok[k:]
            cur += tok
        lines.append(cur.rstrip())
    return lines


SCALE = 4  # 字畫成圖的倍率：一點四個像素＝288 dpi，列印也清楚


def text_image(lines: list[str], size: float, color, width: float, lead: float = 1.42):
    """回傳 (RGB 位元組, 透明度位元組, 寬px, 高px)：只有字，底是透明的。"""
    from PIL import Image, ImageDraw
    px = max(6, round(size * SCALE))
    W, H = max(4, math.ceil(width * SCALE)), max(4, math.ceil(len(lines) * px * lead + px * .2))
    mask = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(mask)
    for i, line in enumerate(lines):
        x, base = 0.0, px * (lead * i + 1.06)
        for t, f in _runs(line, px):
            d.text((x, base), t, fill=255, font=f, anchor="ls")
            x += f.getlength(t)
    c = bytes(round(v * 255) for v in color)
    return c, mask.tobytes(), W, H


# ---------- 寫進 PDF ----------
class _Out:
    def __init__(self, writer):
        from pypdf import generic as g
        self.w, self.g = writer, g

    def name(self, s):
        return self.g.NameObject(s)

    def nums(self, vals):
        return self.g.ArrayObject([self.g.FloatObject(round(float(v), 3)) for v in vals])

    def stream(self, data: bytes, **keys):
        s = self.g.StreamObject()
        s[self.name("/Filter")] = self.name("/FlateDecode")
        s._data = zlib.compress(data, 6)
        for k, v in keys.items():
            s[self.name("/" + k)] = v
        return self.w._add_object(s)

    def image(self, rgb: bytes, alpha: bytes, W: int, H: int):
        n, i = self.name, self.g.NumberObject
        smask = self.stream(alpha, Type=n("/XObject"), Subtype=n("/Image"), Width=i(W), Height=i(H), ColorSpace=n("/DeviceGray"), BitsPerComponent=i(8))
        return self.stream(rgb * (W * H), Type=n("/XObject"), Subtype=n("/Image"), Width=i(W), Height=i(H), ColorSpace=n("/DeviceRGB"), BitsPerComponent=i(8), SMask=smask)

    def gs(self, alpha=1.0, multiply=False):
        d = self.g.DictionaryObject({self.name("/Type"): self.name("/ExtGState"), self.name("/ca"): self.g.FloatObject(alpha), self.name("/CA"): self.g.FloatObject(alpha)})
        if multiply:
            d[self.name("/BM")] = self.name("/Multiply")
        return d

    def form(self, rect, content: str, images=None, alpha=1.0, multiply=False):
        g, n = self.g, self.name
        res = g.DictionaryObject({n("/ExtGState"): g.DictionaryObject({n("/G0"): self.gs(alpha, multiply)})})
        if images:
            res[n("/XObject")] = g.DictionaryObject({n("/" + k): v for k, v in images.items()})
        return self.stream(("q /G0 gs\n" + content + "Q").encode("latin-1"), Type=n("/XObject"), Subtype=n("/Form"), BBox=self.nums(rect), Resources=res,
                           **({"Group": g.DictionaryObject({n("/S"): n("/Transparency"), n("/Type"): n("/Group")})} if multiply else {}))

    def annot(self, page, sub: str, rect, content: str, note: dict, contents: str = "", color=None, images=None, alpha=1.0, multiply=False, **extra):
        g, n = self.g, self.name
        d = g.DictionaryObject({n("/Type"): n("/Annot"), n("/Subtype"): n("/" + sub), n("/Rect"): self.nums(rect), n("/F"): g.NumberObject(4),
                                n("/NM"): g.TextStringObject("foli-" + str(note.get("id") or "")), n("/T"): g.TextStringObject("FOLI"),
                                n("/AP"): g.DictionaryObject({n("/N"): self.form(rect, content, images, alpha, multiply)})})
        if contents:
            d[n("/Contents")] = g.TextStringObject(contents)
        if color:
            d[n("/C")] = self.nums(color)
        if note.get("updated") or note.get("created"):
            m = re.match(r"(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)", str(note.get("updated") or note.get("created")))
            if m:
                d[n("/M")] = g.TextStringObject("D:" + "".join(m.groups()))
        for k, v in extra.items():
            d[n("/" + k)] = v
        page_annots = page.get("/Annots")
        arr = page_annots.get_object() if page_annots is not None else None
        if arr is None:
            arr = g.ArrayObject()
            page[n("/Annots")] = arr
        arr.append(self.w._add_object(d))


def _pad(rect, k=1.0):
    return [rect[0] - k, rect[1] - k, rect[2] + k, rect[3] + k]


def _bbox(pts, k=0.0):
    return [min(p[0] for p in pts) - k, min(p[1] for p in pts) - k, max(p[0] for p in pts) + k, max(p[1] for p in pts) + k]


def _icon(out: _Out, page, geo: _Geo, x: float, y: float, note: dict, text: str, color, question=False):
    """一顆便條的小圖示：點開是整則的字（/Text 註解）。"""
    cx, cy = geo.pt(min(.985, x), max(.012, y))
    r = [cx - 6, cy - 6, cx + 6, cy + 6]
    s = _rgb(color, "rg") + " " + _f(r[0], r[1], 12, 12) + " re f 1 1 1 RG 1.1 w 1 J "
    s += "".join(_f(cx - 3.2, cy + k) + " m " + _f(cx + w, cy + k) + " l S " for k, w in ((2.6, 3.2), (0, 3.2), (-2.6, 1)))
    out.annot(page, "Text", r, s, note, text, color, Name=out.name("/Help" if question else "/Comment"))


def _ink(out: _Out, page, geo: _Geo, note: dict, text: str):
    U = geo.w / 10000
    to = lambda x, y: geo.pt(x / 10000, y * U / geo.h)  # noqa: E731  U 的 x、y 同一個單位：頁寬的萬分之一
    hi, lo, box, images = "", "", [], {}
    for s in note.get("ink") or []:
        pts = [to(p[0], p[1]) for p in unpack(s.get("p"))]
        if not pts:
            continue
        w, t, c = max(.4, float(s.get("w") or 40) * U), s.get("t"), INK.get(s.get("c") or "ink", INK["ink"])
        if t == "mark":
            hi += _rgb(HL.get(s.get("c") or "yellow", HL["yellow"]), "RG") + f" {_f(w)} w 1 J 1 j " + _curve(pts if len(pts) > 1 else pts * 2) + "S\n"
            box += [(x + d, y + d) for x, y in pts for d in (-w / 2, w / 2)]
            continue
        head = _rgb(c, "RG") + f" {_f(w)} w 1 J 1 j "
        box += [(x + d, y + d) for x, y in pts for d in (-w, w)]
        if t == "pen":
            lo += head + _curve(pts if len(pts) > 1 else pts * 2) + "S\n"
        elif t == "stamp":
            u = w / 24
            ox, oy = unpack(s.get("p"))[0][:2]
            size = float(s.get("w") or 40)
            at = lambda x, y: to(ox + (x - 12) / 24 * size, oy + (y - 12) / 24 * size)  # noqa: E731,B023
            draw, label = _stamp(str(s.get("k") or "star"), at, u, c)
            lo += draw
            if label:
                fs = 13 * u if len(label) == 1 else 10 * u
                wd = _width(label, max(6, round(fs * SCALE))) / SCALE
                key = f"T{len(images)}"
                images[key] = out.image(*text_image([label], fs, (1, 1, 1), wd + 1))
                lo += _place(geo, key, ox / 10000 - wd / geo.w / 2, (oy * U - fs * .72) / geo.h, wd + 1, fs * 1.62)
        elif len(pts) > 1:
            a, b = pts[0], pts[1]
            if t == "rect":
                lo += head + _f(min(a[0], b[0]), min(a[1], b[1]), abs(b[0] - a[0]), abs(b[1] - a[1])) + " re S\n"
            elif t == "oval":
                lo += head + _oval((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, abs(b[0] - a[0]) / 2, abs(b[1] - a[1]) / 2) + "S\n"
            elif t == "tri":
                lo += head + _poly(pts) + "S\n"
            else:
                lo += head + _poly([a, b], False) + "S\n"
                if t == "arrow":
                    ang, k = math.atan2(b[1] - a[1], b[0] - a[0]), min(math.dist(a, b) * .4, max(w * 5, 7))
                    lo += head + _poly([(b[0] - k * math.cos(ang + d), b[1] - k * math.sin(ang + d)) for d in (.48,)] + [b] + [(b[0] - k * math.cos(ang - .48), b[1] - k * math.sin(ang - .48))], False) + "S\n"
    if not box:
        return
    rect = _bbox(box, 2)
    path = out.g.ArrayObject([out.nums([v for p in unpack(s.get("p")) for v in to(p[0], p[1])]) for s in note["ink"] if unpack(s.get("p"))])
    if hi:
        out.annot(page, "Ink", rect, hi, note, "" if lo else text, None, multiply=True, alpha=.8, InkList=path)
    if lo:
        out.annot(page, "Ink", rect, lo, note, text, None, images=images, InkList=path)


def _place(geo: _Geo, key: str, x: float, y: float, w: float, h: float) -> str:
    """把一張圖放在畫面上的 (x, y)（0–1，左上角），寬高 w、h 點；轉過的頁跟著轉。"""
    o, r, u = geo.pt(x, y + h / geo.h), geo.pt(x + w / geo.w, y + h / geo.h), geo.pt(x, y)
    return "q " + _f(r[0] - o[0], r[1] - o[1], u[0] - o[0], u[1] - o[1], o[0], o[1]) + f" cm /{key} Do Q\n"


def _page_text(out: _Out, page, geo: _Geo, note: dict):
    u, (x, y) = note.get("ui") or {}, (note.get("at") or [0.1, 0.1])[:2]
    k = TEXT_SIZES[min(4, max(0, int(u["fs"] if u.get("fs") is not None else 1)))]
    fs, text = geo.w * .0165 * k, plain(note.get("body") or "")
    if not text:
        return
    room = (float(u["w"]) if u.get("w") else max(.12, 1 - x - .015)) * geo.w
    lines = wrap(text, room * SCALE, max(6, round(fs * SCALE)))
    wd = min(room, max(_width(t, max(6, round(fs * SCALE))) for t in lines) / SCALE) + 1
    rgb, alpha, W, H = text_image(lines, fs, INK.get(note.get("color") or "blue", INK["blue"]), wd)
    h = H / SCALE
    rect = geo.rect(x, y, x + W / SCALE / geo.w, y + h / geo.h)
    out.annot(page, "FreeText", rect, _place(geo, "T", x, y, W / SCALE, h), note, text, None, images={"T": out.image(rgb, alpha, W, H)},
              DA=out.g.TextStringObject(f"/Helv {fs:.1f} Tf {_rgb(INK.get(note.get('color') or 'blue', INK['blue']), 'rg')}"))


def _margin(out: _Out, page, geo: _Geo, items: list[dict]):
    """右邊加一欄，把這一頁的字印在旁邊：每則對著它在頁面上的高度，擠到了就往下讓；太多就把字縮小。"""
    side = max(190.0, geo.w * .42)
    if geo.rot:  # 轉過的頁：加寬的是看起來的右邊，換算到 PDF 是別的邊
        grow = {90: ("top", 1), 180: ("left", -1), 270: ("bottom", -1)}[geo.rot]
    else:
        grow = ("right", 1)
    f = out.g.FloatObject
    for box in (page.mediabox, page.cropbox):
        L, B, R, T = float(box.left), float(box.bottom), float(box.right), float(box.top)
        if box is page.mediabox:
            L, B, R, T = min(L, geo.L), min(B, geo.B), max(R, geo.R), max(T, geo.T)
        else:
            L, B, R, T = geo.L, geo.B, geo.R, geo.T
        if grow[0] == "right":
            R = geo.R + side
        elif grow[0] == "top":
            T = geo.T + side
        elif grow[0] == "left":
            L = geo.L - side
        else:
            B = geo.B - side
        box.lower_left, box.upper_right = (f(L), f(B)), (f(R), f(T))
    fs = max(8.6, min(15.0, geo.w * .0158))  # 投影片的頁面大，字跟著大
    while True:
        px, gap, blocks, need = max(6, round(fs * SCALE)), fs * .9, [], 0.0
        for it in items:
            lines = wrap(it["text"], (side - 34) * SCALE, px)
            h = (len(lines) * px * 1.42 + px * .2) / SCALE
            blocks.append((it, lines, h))
            need += h + gap
        if need <= geo.h - 24 or fs <= 4.6:
            break
        fs *= .88
    y, placed = 12.0, []
    for it, lines, h in blocks:
        top = max(y, it["y"] * geo.h - fs * .6)
        placed.append([it, lines, h, top])
        y = top + h + gap
    over = y - gap - (geo.h - 12)
    for row in reversed(placed):  # 超出下緣：從最後一則往上推
        if over <= 0:
            break
        i = placed.index(row)
        floor = 12.0 if i == 0 else placed[i - 1][3] + placed[i - 1][2] + gap
        move = min(over, max(0.0, row[3] - (floor if i == 0 else 12.0)))
        for r in placed[i:]:
            r[3] -= move
        over -= move
    body, images, x0 = "", {}, 1 + 22 / geo.w
    for i, (it, lines, h, top) in enumerate(placed):
        rgb, alpha, W, H = text_image(lines, fs, (.12, .13, .16), side - 32)
        images[f"M{i}"] = out.image(rgb, alpha, W, H)
        a, b = geo.pt(1 + 14 / geo.w, (top + 1) / geo.h), geo.pt(1 + 14 / geo.w, (top + h - 1) / geo.h)
        body += _rgb(it["color"], "RG") + " 2 w 1 J " + _f(*a) + " m " + _f(*b) + " l S\n"
        s, e = geo.pt(min(1.0, it["x"]), it["y"]), geo.pt(1 + 12 / geo.w, (top + fs * .8) / geo.h)
        body += _rgb([v + (1 - v) * .45 for v in it["color"]], "RG") + " .6 w [1.6 1.8] 0 d " + _f(*s) + " m " + _f(*e) + " l S [] 0 d\n"
        body += _place(geo, f"M{i}", x0, top / geo.h, W / SCALE, H / SCALE)
    corner = [geo.pt(0, 0), geo.pt(1 + side / geo.w, 1)]
    out.annot(page, "Stamp", _bbox(corner), body, {"id": "margin"}, "", None, images=images)


def _notes(ws: Workspace) -> tuple[list[dict], dict, dict]:
    reader = ws.load("reader") or {}
    notes = [n for n in (reader.get("notes") or {}).values() if isinstance(n, dict) and not n.get("deleted")]
    answers: dict[str, str] = {}
    for e in (ws.load("discussion") or {}).get("entries") or []:
        k = e.get("reply_to") or e.get("note")
        if k and (e.get("body") or e.get("a")):
            answers[k] = answers.get(k, "") + ("\n" if k in answers else "") + str(e.get("body") or e.get("a"))
    return notes, {str(k): v for k, v in (reader.get("page_notes") or {}).items() if isinstance(v, dict)}, answers


def annotated(ws: Workspace, margin: bool = False, answers: bool = True) -> tuple[bytes, str, dict]:
    """回傳 (PDF, 檔名, 各寫了幾則)。沒有定位在 PDF 上的筆記（只對著譯文的）寫不進頁面，算在 skipped 裡。"""
    from pypdf import PdfWriter
    writer = PdfWriter(clone_from=str(_source(ws)))
    out, (notes, page_notes, said) = _Out(writer), _notes(ws)
    done = {"marks": 0, "ink": 0, "notes": 0, "skipped": 0}
    by_page: dict[int, list[dict]] = {}
    layout = ws.load("layout") or {}
    for n in notes:
        loc = layout.get(n.get("anchor")) if not (n.get("rects") or n.get("region") or n.get("ink") or n.get("at")) else None
        if isinstance(loc, dict) and loc.get("page") and len(loc.get("box") or []) == 4:  # 寫在文章（譯文）那一段上的：放到原 PDF 同一段的旁邊
            n = {**n, "page": loc["page"], "spot": [loc["box"][2], loc["box"][1]], "body": n.get("body") or ("「" + n["quote"] + "」" if n.get("quote") else "")}  # i18n-ok 規則、標點
        by_page.setdefault(int(n.get("page") or 0), []).append(n)
    done["skipped"] = len([n for n in by_page.get(0, []) if (n.get("body") or n.get("quote"))])
    for no, page in enumerate(writer.pages, 1):
        geo, side = _Geo(page), []
        for n in sorted(by_page.get(no, []), key=lambda n: (_spot(n)[1], _spot(n)[0])):
            q = n.get("kind") == "question"
            text = plain(n.get("body") or "")
            if q and answers and said.get(str(n.get("id"))):
                text = (tr("問") + "：" + text + "\n" if text else "") + tr("答") + "：" + plain(said[str(n["id"])])  # i18n-ok 規則、標點
            c = n.get("color") or "yellow"
            x, y = _spot(n)
            if n.get("ink"):
                _ink(out, page, geo, n, text)
                done["ink"] += 1
            elif isinstance(n.get("region"), list) and len(n["region"]) == 4:
                r = geo.rect(*n["region"])
                line = QUESTION if q else INK.get(c, INK["yellow"])
                out.annot(page, "Square", _pad(r, 1), _rgb(line, "RG") + " 1.2 w " + _f(r[0], r[1], r[2] - r[0], r[3] - r[1]) + " re S\n", n, text, line)
                done["marks"] += 1
            elif isinstance(n.get("rects"), list) and n["rects"]:
                quads = [v for r in n["rects"] for v in geo.quad(*r)]
                rs = [geo.rect(*r) for r in n["rects"]]
                rect = _pad([min(r[0] for r in rs), min(r[1] for r in rs), max(r[2] for r in rs), max(r[3] for r in rs)], 1)
                if q or n.get("style") == "underline":
                    col = QUESTION if q else INK.get(c, INK["yellow"])
                    s = _rgb(col, "RG") + " 1.1 w " + ("[1.5 1.8] 0 d 1 J " if q else "")
                    for r in n["rects"]:
                        s += _f(*geo.pt(r[0], r[3])) + " m " + _f(*geo.pt(r[2], r[3])) + " l S "
                    out.annot(page, "Underline", rect, s + "\n", n, text or (n.get("quote") or ""), col, QuadPoints=out.nums(quads))
                else:
                    s = _rgb(HL.get(c, HL["yellow"]), "rg") + " " + " ".join(_f(r[0], r[1], r[2] - r[0], r[3] - r[1]) + " re f" for r in rs) + "\n"
                    out.annot(page, "Highlight", rect, s, n, text, HL.get(c, HL["yellow"]), multiply=True, QuadPoints=out.nums(quads))
                done["marks"] += 1
            elif (n.get("ui") or {}).get("form") == "text":
                _page_text(out, page, geo, n)
                done["notes"] += 1
                continue  # 字已經在頁面上了
            if text:
                done["notes"] += 1
                if margin:
                    side.append({"text": text, "x": x, "y": y, "color": QUESTION if q else INK.get(c, INK["yellow"])})
                else:
                    _icon(out, page, geo, x + 8 / geo.w, y, n, text, QUESTION if q else INK.get(c, INK["yellow"]), q)
        own = plain((page_notes.get(str(no)) or {}).get("body") or "")
        if own:
            done["notes"] += 1
            if margin:
                side.insert(0, {"text": own, "x": 1.0, "y": 0.02, "color": INK["ink"]})
            else:
                _icon(out, page, geo, .97, .03, {"id": f"page-{no}"}, own, INK["ink"])
        if side:
            _margin(out, page, geo, side)
    tail = tr("（筆記在旁邊）") if margin else tr("（有標註）")
    return _write(writer), f"{_stem(ws)}{tail}.pdf", done


def _spot(n: dict) -> tuple[float, float]:
    """這則筆記貼在頁面的哪裡（右緣、上緣）。"""
    try:
        if n.get("spot"):
            return float(n["spot"][0]), float(n["spot"][1])
        if n.get("rects"):
            r = n["rects"][-1]
            return float(r[2]), float(n["rects"][0][1])
        if n.get("region"):
            return float(n["region"][2]), float(n["region"][1])
        b = (n.get("ui") or {}).get("box")
        if b:
            return float(b[2]), float(b[1])
        if n.get("at"):
            return float(n["at"][0]), float(n["at"][1])
    except (TypeError, ValueError, IndexError):
        pass
    return 1.0, 0.03
