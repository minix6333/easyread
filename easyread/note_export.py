"""把筆記變成別的檔案：Word（docx）、Markdown 加圖片的壓縮檔、一整張長圖。

- docx 直接組 OOXML（zip 裡幾個 xml），不需要 python-docx。認得的東西和區塊編輯器（web/js/common/blocks.js）存的一樣：
  標題、內文（粗斜體、底線、刪除線、螢光、顏色、程式碼、公式、連結）、三種清單、引用、說明框、程式碼、公式、表格、圖片、
  分隔線、分頁（換頁＋大標題）；欄位照順序往下放；目錄、進度這種會自己更新的不放。公式放原本的 TeX（Word 裡選起來按 Alt+= 可以轉）。
- 白板存的是 SVG，Word 不一定畫得出來：前端先畫成 PNG 帶過來（pngs：{"clips/x.svg": data URL}）。
"""
from __future__ import annotations

import base64
import io
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from .i18n import tr

_PAGE = re.compile(r"^<!--\s*page:\s*(.*?)\s*-->\s*$")
_IMG = re.compile(r"!\[([^\]\n]*)\]\(([^)\s]+)\)")
_LIST = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$")
_CALLOUT = re.compile(r"^\[!(\w+)(?:\s+([^\]]*))?\]\s*(.*)$")
_COLORS = {"red": "C0392B", "orange": "C86A1B", "yellow": "A67C00", "green": "2E7D46", "teal": "1B7F78", "blue": "2B62B8", "purple": "6A4BC4", "pink": "B03A78", "gray": "6B7078"}
_FILLS = {"red": "F8DEDB", "orange": "FBE6CF", "yellow": "FBF0C4", "green": "DDF0E1", "teal": "D8F0EE", "blue": "DCE8FA", "purple": "E7E0FA", "pink": "F9DDEA", "gray": "E8EAED"}
_INLINE = re.compile(
    r"(?P<esc>\\[\\*`$~+=\[\]#>\-.!|_(){}])|(?P<code>`[^`\n]+`)|(?P<tex>\$(?:\\\$|[^$\n])+\$)|(?P<img>!\[[^\]\n]*\]\([^)\s]+\))"
    r"|(?P<tint>\[(?:\\.|\[(?:\\.|[^\]\n\\])+\]\{\.[\w-]+\}|[^\[\]\n\\])+\]\{\.[\w-]+\})|(?P<link>\[(?:\\\]|[^\]\n])+\]\([^)\s]+\))"
    r"|(?P<bi>\*\*\*[^\n]+?\*\*\*)|(?P<b>\*\*[^\n]+?\*\*)|(?P<u>\+\+[^\n]+?\+\+)|(?P<s>~~[^\n]+?~~)|(?P<hl>==[^\n]+?==)|(?P<i>\*[^*\n]+\*)|(?P<i2>(?<![A-Za-z0-9_])_[^_\n]+_(?![A-Za-z0-9_]))")


def runs(md: str, marks: frozenset = frozenset()) -> list[tuple[str, frozenset]]:
    """一行 Markdown → [(字, 樣式)]。樣式：b i u s hl code tex c:<色> bg:<色> a:<網址> br。"""
    out: list[tuple[str, frozenset]] = []
    pos = 0
    for m in _INLINE.finditer(md):
        if m.start() > pos:
            out.append((md[pos:m.start()], marks))
        kind, text = m.lastgroup, m.group(0)
        pos = m.end()
        if kind == "esc":
            out.append((text[1:], marks))
        elif kind == "code":
            out.append((text[1:-1], marks | {"code"}))
        elif kind == "tex":
            out.append((text[1:-1], marks | {"tex"}))
        elif kind == "img":
            continue
        elif kind == "tint":
            body, _, name = text[1:-1].rpartition("]{.")
            out += runs(body, marks | {("bg:" + name[3:]) if name.startswith("bg-") else "c:" + name})
        elif kind == "link":
            body, _, href = text[1:-1].rpartition("](")
            out += runs(body, marks | {"a:" + href})
        else:
            n = 3 if kind == "bi" else 1 if kind in ("i", "i2") else 2
            add = {"bi": {"b", "i"}, "i2": {"i"}}.get(kind, {kind})
            out += runs(text[n:-n], marks | add)
    if pos < len(md):
        out.append((md[pos:], marks))
    return out


_OPEN, _SHUT = r"(?:\[+\(?|\(+\[?|\{+)", r"(?:\]\)+|\)\]+|\]+|\)+|\}+)"
_NODE = _OPEN + r'\s*(?:"([^"]+)"|(.+?))\s*' + _SHUT  # 流程圖的一個節點：字有引號的裡面可以有括號
_DRAWN = re.compile(r"^```(flow|flowchart|mermaid|chart|viz|fig|pic)[ \t]*\n(.*?)\n?```[ \t]*$", re.M | re.S)


def _values(rest: str, kind: str, x: int) -> list[str]:
    """圖表一行的數值：1,281,167 是一個數；折線圖照橫軸有幾個點決定逗號是千分位還是分隔（和 chart.js 的 values 一樣）。"""
    rest = rest.strip().rstrip("*").strip()
    a, b = re.split(r"[,，]", rest), re.split(r"[,，](?!\d{3}(?!\d))", rest)  # i18n-ok 標點
    if len(a) != len(b) and (kind == "bar" or (len(b) == x != len(a)) or (not x and re.search(r"[,，]\s", rest))):  # i18n-ok 標點
        a = b
    return [v.strip() for v in a]


def words_for_pictures(md: str) -> str:
    """畫成圖的程式碼區塊（```flow、```chart…）在 Word 裡沒有人會畫：圖表換成表格，流程換成一條一條的「A → B」，原圖寫編號和頁碼。"""
    def one(m):
        kind, body = m[1], m[2]
        rows = [r.strip() for r in body.split("\n") if r.strip()]
        if kind == "chart":
            head = re.sub(r"^(bar|line|dot|column)\b\s*[:：]?\s*", "", rows[0], flags=re.I) if rows else ""  # i18n-ok 標點
            pairs = [(k.strip(), rest) for k, rest in (re.split(r"\s*[:：]\s*", r, maxsplit=1) for r in rows[1:] if re.search(r"[:：]", r))]  # i18n-ok 標點
            x = next((_values(v, "line", 0) for k, v in pairs if k.lower() == "x"), [])
            unit = next((v.strip() for k, v in pairs if k.lower() == "y"), "")
            drawn = "line" if re.match(r"line\b", rows[0], re.I) else "bar"
            data = [(k, _values(v, drawn, len(x))) for k, v in pairs if k.lower() not in ("x", "y")]
            n = max([len(v) for _k, v in data] + [1])
            cells = [[""] + (x + [""] * n)[:n]] + [[k] + (v + [""] * n)[:n] for k, v in data]
            return f"**{head}**{'（' + unit + '）' if unit else ''}\n\n" + "\n".join("| " + " | ".join(r) + " |" + ("\n" + "|---" * len(r) + "|" if i == 0 else "") for i, r in enumerate(cells))  # i18n-ok 標點
        if kind == "fig":
            at = re.search(r"^@\S+ (\d+) ", body, re.M)
            look = next((re.sub(r"^看[:：]\s*", "", r) for r in rows if re.match(r"看[:：]", r)), "")  # i18n-ok 規則
            return "**" + (rows[0] if rows else "") + "**" + (f" (p.{at[1]})" if at and not rows[0].startswith("p.") else "") + (" " + look if look else "")
        if kind == "viz":
            return re.sub(r"\s*\n\s*", "\n\n", re.sub(r"<[^>]+>", "\n", body)).strip()
        if kind == "pic":
            return ""
        names, out = {}, []
        for k, q, t in re.findall(r"([\w\u3400-\u9fff]+)\s*" + _NODE, body):  # i18n-ok 規則
            names[k] = re.sub(r"<br\s*/?>", " ", q or t)
        bare = re.sub(_NODE, "", body)
        for line in bare.split("\n"):
            parts = re.split(r"\s*(<?(?:-\.+-|--+|==+)[>xo]?(?:\s*\|[^|]*\|)?)\s*", re.sub(r":::[\w-]+", "", line.strip()))
            for i in range(1, len(parts) - 1, 2):
                a, b, note = parts[i - 1].strip(), parts[i + 1].strip(), re.search(r"\|\"?([^|\"]*)\"?\|", parts[i])
                if a and b:
                    out.append(f"- {names.get(a, a)} → {names.get(b, b)}" + (f"（{note[1]}）" if note and note[1] else ""))  # i18n-ok 標點
        return "\n".join(out)
    return _DRAWN.sub(one, str(md or "").replace("\r\n", "\n"))


def blocks(md: str) -> list[dict]:
    """Markdown → 一塊一塊（和 blocks.js 的 parse 同一套規矩，欄位攤平）。"""
    lines = str(md or "").replace("\r\n", "\n").split("\n")
    out: list[dict] = []
    i = 0
    while i < len(lines):
        ln = lines[i]
        if not ln.strip() or re.match(r"^(:::\s*(cols|next|end)\b.*|<!--\s*table:.*-->|\[\[(toc|progress)\]\])\s*$", ln):
            i += 1
            continue
        m = _PAGE.match(ln)
        if m:
            out.append({"t": "page", "text": m.group(1)})
            i += 1
            continue
        m = re.match(r"^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$", ln)
        if m:
            body, fence = [], m.group(1)[0] * 3
            i += 1
            while i < len(lines) and not re.fullmatch(r"[`~\s]*", lines[i].strip() or "x") and not lines[i].strip().startswith(fence):
                body.append(lines[i])
                i += 1
            while i < len(lines) and not lines[i].strip().startswith(fence):
                body.append(lines[i])
                i += 1
            i += 1
            out.append({"t": "code", "lang": m.group(2), "text": "\n".join(body)})
            continue
        if ln.strip() == "$$":
            body = []
            i += 1
            while i < len(lines) and lines[i].strip() != "$$":
                body.append(lines[i])
                i += 1
            i += 1
            out.append({"t": "math", "text": "\n".join(body)})
            continue
        if re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", ln):
            out.append({"t": "hr"})
            i += 1
            continue
        m = re.match(r"^(#{1,6})\s+(.*)$", ln)
        if m:
            out.append({"t": "h", "n": min(3, len(m.group(1))), "text": m.group(2).strip()})
            i += 1
            continue
        if _IMG.search(ln) and not _IMG.sub("", ln).strip():
            out.append({"t": "img", "list": _IMG.findall(ln)})
            i += 1
            continue
        m = _LIST.match(ln)
        if m:
            text = m.group(4)
            i += 1
            while i < len(lines) and re.match(r"^\s{2,}\S", lines[i]) and not _LIST.match(lines[i]):
                text += "\n" + lines[i].strip()
                i += 1
            out.append({"t": "li", "kind": "todo" if m.group(3) is not None else "num" if m.group(2)[0].isdigit() else "dot", "on": (m.group(3) or " ") != " ",
                        "n": min(4, len(m.group(1).replace("\t", "  ")) // 2), "text": text})
            continue
        if ln.startswith(">"):
            body = []
            while i < len(lines) and lines[i].startswith(">"):
                body.append(re.sub(r"^>\s?", "", lines[i]))
                i += 1
            c = _CALLOUT.match(body[0])
            out.append({"t": "box", "kind": c.group(1).lower(), "args": c.group(2) or "", "text": "\n".join([c.group(3)] + body[1:])} if c else {"t": "quote", "text": "\n".join(body)})
            continue
        if re.match(r"^\s*\|.*\|\s*$", ln):
            body = []
            while i < len(lines) and re.match(r"^\s*\|.*\|\s*$", lines[i]):
                body.append(lines[i])
                i += 1
            out.append({"t": "table", "rows": _rows(body)})
            continue
        body = [ln]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#{1,6}\s|>|\s*(`{3,}|~{3,})|\s*\$\$\s*$|\s*\|.*\|\s*$|:::|<!--|\[\[)", lines[i]) and not _LIST.match(lines[i]) and not _IMG.fullmatch(lines[i].strip()):
            body.append(lines[i])
            i += 1
        out.append({"t": "p", "text": "\n".join(body)})
    return out


def _cells(line: str) -> list[str]:
    s, out, cur, math, code, i = line.strip().strip("|"), [], "", False, False, 0
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            cur += c + s[i + 1]
            i += 2
            continue
        if c == "`" and not math:
            code = not code
        elif c == "$" and not code:
            math = not math
        if c == "|" and not math and not code:
            out.append(cur.strip())
            cur = ""
        else:
            cur += c
        i += 1
    return out + [cur.strip()]


def _rows(lines: list[str]) -> list[list[str]]:
    rows = [_cells(x) for k, x in enumerate(lines) if not (k == 1 and re.fullmatch(r"[\s|:-]+", x) and "-" in x)]
    w = max(len(r) for r in rows)
    rows = [r + [""] * (w - len(r)) for r in rows]
    return _calc(rows)


def _num(s: str) -> float | None:
    t = re.sub(r"[\s,$￥¥€£%]", "", str(s or ""))
    try:
        return float(t)
    except ValueError:
        return None


def _calc(rows: list[list[str]]) -> list[list[str]]:
    """表格裡最常用的算式（=sum、=avg、=max、=min、=count）先算成數字；A1 那種複雜的留著原樣（Word 裡看得懂是算式）。"""
    fn = {"sum": sum, "合計": sum, "加總": sum, "avg": lambda a: sum(a) / len(a), "平均": lambda a: sum(a) / len(a), "max": max, "最大": max, "min": min, "最小": min, "count": len, "個數": len}  # i18n-ok 和 note-table.js 一樣也認中文
    for r, row in enumerate(rows):
        for c, s in enumerate(row):
            m = re.fullmatch(r"=\s*(\w+)\s*", s or "")
            f = fn.get(m.group(1).lower()) if m else None
            if f:
                nums = [v for v in (_num(rows[k][c]) for k in range(1, r)) if v is not None]
                if nums:
                    v = f(nums)
                    row[c] = f"{v:,.2f}".rstrip("0").rstrip(".") if abs(v) >= 10000 else f"{v:.4g}" if v != int(v) else str(int(v))
    return rows


_NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
       'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
_FONT = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei" w:cs="Calibri"/>'
_MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Microsoft JhengHei" w:cs="Consolas"/>'
_TEXT_W = 9026  # A4 扣掉邊界的寬（twip）


class _Doc:
    def __init__(self, root: Path | None, pngs: dict):
        self.root, self.pngs = root, pngs
        self.rels: list[tuple[str, str, str]] = []  # (id, type, target)
        self.media: dict[str, bytes] = {}
        self.out: list[str] = []
        self.links: dict[str, str] = {}

    def rel(self, kind: str, target: str) -> str:
        rid = f"rId{len(self.rels) + 10}"
        self.rels.append((rid, kind, target))
        return rid

    def run(self, text: str, marks: frozenset) -> str:
        pr = _MONO if "code" in marks else '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>' if "tex" in marks else ""
        pr += "<w:b/>" if "b" in marks else ""
        pr += "<w:i/>" if "i" in marks else ""
        pr += "<w:strike/>" if "s" in marks else ""
        color = next((_COLORS.get(m[2:]) for m in marks if m.startswith("c:")), None) or ("2B62B8" if any(m.startswith("a:") for m in marks) else None)
        pr += f'<w:color w:val="{color}"/>' if color else ""
        pr += '<w:u w:val="single"/>' if "u" in marks or any(m.startswith("a:") for m in marks) else ""
        fill = next((_FILLS.get(m[3:]) for m in marks if m.startswith("bg:")), None) or ("FFF2B3" if "hl" in marks else "F0F1F3" if "code" in marks else None)
        pr += f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>' if fill else ""
        parts = text.split("\n")
        body = "<w:br/>".join(f'<w:t xml:space="preserve">{escape(p)}</w:t>' for p in parts)
        r = f"<w:r>{'<w:rPr>' + pr + '</w:rPr>' if pr else ''}{body}</w:r>"
        href = next((m[2:] for m in marks if m.startswith("a:")), "")
        if re.match(r"https?://", href):
            if href not in self.links:
                self.links[href] = self.rel("hyperlink", href)
            return f'<w:hyperlink r:id="{self.links[href]}">{r}</w:hyperlink>'
        return r

    def para(self, md: str, style: str = "", ppr: str = "", lead: str = "") -> str:
        body = "".join(self.run(t, m) for t, m in runs(md))
        named = f'<w:pStyle w:val="{style}"/>' if style else ""
        return f"<w:p><w:pPr>{named}{ppr}</w:pPr>{lead}{body}</w:p>"

    def add(self, *xml: str) -> None:
        self.out += xml

    def image(self, src: str, width: float) -> str:
        """一張圖（width：佔版面的幾成）。讀不到的跳過。"""
        from PIL import Image
        data = None
        if src in self.pngs:
            data = base64.b64decode(str(self.pngs[src]).split(",")[-1])
        elif self.root and re.fullmatch(r"clips/[\w.\-]+", src) and (self.root / src).is_file():
            data = (self.root / src).read_bytes()
        if not data:
            return ""
        try:
            with Image.open(io.BytesIO(data)) as im:
                w, h, fmt = im.width, im.height, (im.format or "").lower()
                if fmt not in ("png", "jpeg", "gif"):  # WebP 舊的 Word 打不開：轉成 PNG
                    buf = io.BytesIO()
                    im.convert("RGBA").save(buf, "PNG")
                    data, fmt = buf.getvalue(), "png"
        except Exception:
            return ""
        n = len(self.media) + 1
        name = f"image{n}.{'jpg' if fmt == 'jpeg' else fmt}"
        self.media[name] = data
        rid = self.rel("image", "media/" + name)
        cx = int(min(w * 9525, _TEXT_W * 635 * width))
        cy = int(cx * h / max(1, w))
        return (f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{n}" name="{name}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
                f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="{name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
                f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')

    def build(self, md: str) -> None:
        first = True
        listed = 0  # 每一段編號清單各自從 1 數（numbering.xml 裡的 num）
        prev_num = False
        self.nums = 0
        for b in blocks(md):
            t = b["t"]
            if t != "li" or b.get("kind") != "num":
                prev_num = False
            if t == "page":
                brk = "" if first else "<w:pageBreakBefore/>"
                if b["text"] or not first:
                    self.add(self.para(b["text"], "Heading1", brk))
            elif t == "h":
                self.add(self.para(b["text"], f"Heading{b['n']}"))
            elif t == "p":
                self.add(self.para(b["text"]))
            elif t == "li":
                ind = f'<w:ind w:left="{420 * (b["n"] + 1)}" w:hanging="360"/>'
                if b["kind"] == "num":
                    if not prev_num:
                        listed += 1
                        self.nums = listed
                    prev_num = True
                    self.add(self.para(b["text"], "ListParagraph", f'<w:numPr><w:ilvl w:val="{b["n"]}"/><w:numId w:val="{listed + 1}"/></w:numPr>'))
                elif b["kind"] == "todo":
                    self.add(self.para(b["text"], "ListParagraph", ind, self.run(("☑" if b["on"] else "☐") + "\u2002", frozenset())))
                else:
                    self.add(self.para(b["text"], "ListParagraph", f'<w:numPr><w:ilvl w:val="{b["n"]}"/><w:numId w:val="1"/></w:numPr>'))
            elif t == "quote":
                self.add(self.para(b["text"], "Quote"))
            elif t == "box":
                fill = _FILLS.get(b["args"].split(" ")[0]) or {"tip": "E4F3E8", "warn": "FBEBD9", "ai": "ECE7FB"}.get(b["kind"], "EDF1F7")
                head, _, rest = b["text"].partition("\n")
                shade = f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/><w:ind w:left="180" w:right="180"/>'
                if head.strip():
                    self.add(self.para("**" + head.strip() + "**" if "**" not in head else head, "", shade))
                for ln in [x for x in rest.split("\n") if x.strip()]:
                    m = _LIST.match(ln)
                    self.add(self.para(("• " + m.group(4)) if m else ln, "", shade))
            elif t == "code":
                self.add(f'<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>{self.run(b["text"], frozenset({"code"}))}</w:p>')
            elif t == "math":
                self.add(f'<w:p><w:pPr><w:jc w:val="center"/></w:pPr>{self.run(b["text"].strip(), frozenset({"tex"}))}</w:p>')
            elif t == "hr":
                self.add('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9CCD2"/></w:pBdr></w:pPr></w:p>')
            elif t == "img":
                self._images(b["list"])
            elif t == "table":
                self._table(b["rows"])
            first = False

    def _images(self, items: list[tuple[str, str]]) -> None:
        n, xml, caps = len(items), "", []
        for alt, src in items:
            parts = [x.strip() for x in alt.split("|")]
            w = next((float(x[:-1]) / 100 for x in parts if re.fullmatch(r"\d{1,3}(\.\d+)?%", x)), None)
            pic = self.image(src, (w or (0.96 / n if n > 1 else 0.86)))
            if pic:
                xml += pic + ('<w:r><w:t xml:space="preserve"> </w:t></w:r>' if n > 1 else "")
                if parts[0] and not re.fullmatch(r"[\d.]+%", parts[0]):
                    caps.append(parts[0])
        if xml:
            self.add(f'<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr>{xml}</w:p>')
            if caps:
                self.add(self.para("　".join(caps), "Caption"))

    def _table(self, rows: list[list[str]]) -> None:
        w = _TEXT_W // max(1, len(rows[0]))
        shade, grid = '<w:shd w:val="clear" w:color="auto" w:fill="EEF0F4"/>', f'<w:gridCol w:w="{w}"/>' * len(rows[0])
        cell = lambda s, head: f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>{shade if head else ""}</w:tcPr>' + self.para(f"**{s}**" if head and s and "**" not in s else s, "", '<w:spacing w:before="40" w:after="40"/>' + ('<w:jc w:val="right"/>' if not head and _num(s) is not None else "")) + "</w:tc>"
        bd = "".join(f'<w:{k} w:val="single" w:sz="4" w:space="0" w:color="C9CCD2"/>' for k in ("top", "left", "bottom", "right", "insideH", "insideV"))
        self.add(f'<w:tbl><w:tblPr><w:tblW w:w="{_TEXT_W}" w:type="dxa"/><w:tblBorders>{bd}</w:tblBorders></w:tblPr><w:tblGrid>{grid}</w:tblGrid>' +
                 "".join(f"<w:tr>{'<w:trPr><w:tblHeader/></w:trPr>' if k == 0 else ''}{''.join(cell(s, k == 0) for s in r)}</w:tr>" for k, r in enumerate(rows)) + "</w:tbl><w:p/>")


def _styles() -> str:
    def st(sid, name, ppr, rpr, based="Normal"):
        return f'<w:style w:type="paragraph" w:styleId="{sid}"><w:name w:val="{name}"/><w:basedOn w:val="{based}"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>'
    head = [("Heading1", "heading 1", 34, 420), ("Heading2", "heading 2", 28, 320), ("Heading3", "heading 3", 24, 240)]
    return (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles {_NS}><w:docDefaults><w:rPrDefault><w:rPr>{_FONT}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault>'
            '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
            + st("Title", "Title", '<w:spacing w:after="240"/>', '<w:b/><w:sz w:val="44"/>')
            + "".join(st(i, n, f'<w:keepNext/><w:spacing w:before="{b}" w:after="100"/><w:outlineLvl w:val="{k}"/>', f'<w:b/><w:sz w:val="{sz}"/>') for k, (i, n, sz, b) in enumerate(head))
            + st("Quote", "Quote", '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="B8BDC7"/></w:pBdr><w:ind w:left="240"/>', '<w:color w:val="555B66"/>')
            + st("Code", "Code", '<w:shd w:val="clear" w:color="auto" w:fill="F5F6F8"/><w:spacing w:line="280" w:lineRule="auto"/>', '<w:sz w:val="19"/>')
            + st("Caption", "caption", '<w:jc w:val="center"/>', '<w:color w:val="6B7078"/><w:sz w:val="19"/>')
            + st("ListParagraph", "List Paragraph", '<w:spacing w:after="50"/>', "") + "</w:styles>")


def _numbering(count: int) -> str:
    dots = "".join(f'<w:lvl w:ilvl="{k}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="{"•◦▪•◦"[k]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{420 * (k + 1)}" w:hanging="300"/></w:pPr></w:lvl>' for k in range(5))
    nums = "".join(f'<w:lvl w:ilvl="{k}"><w:start w:val="1"/><w:numFmt w:val="{["decimal", "lowerLetter", "lowerRoman", "decimal", "lowerLetter"][k]}"/><w:lvlText w:val="%{k + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{420 * (k + 1)}" w:hanging="360"/></w:pPr></w:lvl>' for k in range(5))
    return (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering {_NS}><w:abstractNum w:abstractNumId="0">{dots}</w:abstractNum><w:abstractNum w:abstractNumId="1">{nums}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
            + "".join(f'<w:num w:numId="{k + 2}"><w:abstractNumId w:val="1"/>' + "".join(f'<w:lvlOverride w:ilvl="{v}"><w:startOverride w:val="1"/></w:lvlOverride>' for v in range(5)) + "</w:num>" for k in range(count)) + "</w:numbering>")


def docx(root: Path | None, title: str, body: str, pngs: dict | None = None) -> bytes:
    d = _Doc(root, pngs or {})
    if (title or "").strip():
        d.add(f'<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>{d.run(title.strip(), frozenset())}</w:p>')
    d.build(words_for_pictures(body))
    doc = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {_NS}><w:body>{"".join(d.out)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>')
    base = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    quote, away = {'"': "&quot;"}, ' TargetMode="External"'
    rels = "".join(f'<Relationship Id="{i}" Type="{base}{k}" Target="{escape(t, quote)}"{away if k == "hyperlink" else ""}/>' for i, k, t in d.rels)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
                   '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>')
        z.writestr("_rels/.rels", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{base}officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", doc)
        z.writestr("word/styles.xml", _styles())
        z.writestr("word/numbering.xml", _numbering(d.nums))
        z.writestr("word/_rels/document.xml.rels", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{base}styles" Target="styles.xml"/><Relationship Id="rId2" Type="{base}numbering" Target="numbering.xml"/>{rels}</Relationships>')
        for name, data in d.media.items():
            z.writestr("word/media/" + name, data)
    return buf.getvalue()


def markdown_zip(root: Path, title: str, body: str) -> bytes:
    """note.md 加上它用到的圖（clips/），別的 Markdown 工具解開就能用。分頁變成標題。"""
    text = re.sub(r"^<!--\s*page:\s*(.*?)\s*-->\s*$", lambda m: ("## " + m.group(1)) if m.group(1) else "---", body, flags=re.M)
    text = re.sub(r"^(<!--\s*table:.*-->|:::\s*(cols|next|end)\b.*|\[\[(toc|progress)\]\])[ \t]*\n?", "", text, flags=re.M)
    text = re.sub(r"\]\{\.[\w-]+\}", "]", text)
    text = re.sub(r"\[([^\[\]\n]+)\](?!\()", lambda m: m.group(0) if re.fullmatch(r"[ xX]|!\w+.*", m.group(1)) else m.group(1), text)
    text = _IMG.sub(lambda m: f"![{m.group(1).split('|')[0].strip()}]({m.group(2)})", text)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("note.md", ("# " + title.strip() + "\n\n" if title.strip() else "") + text.strip() + "\n")
        for name in sorted(set(re.findall(r"clips/[\w.\-]+", body))):
            p = root / name
            if p.is_file():
                z.write(p, name)
    return buf.getvalue()


def long_png(pdf: bytes) -> bytes:
    """一張很長的 PDF 頁（桌面版印的）→ PNG，寬 1500；超過一頁的往下接。"""
    from contextlib import closing

    import pypdfium2 as pdfium
    from PIL import Image

    from . import pdfwork
    with pdfwork._PDFIUM_LOCK:  # pdfium 不能好幾條執行緒一起用
        with closing(pdfium.PdfDocument(pdf)) as doc:
            pics = []
            for i in range(len(doc)):
                page = doc[i]
                with closing(page.render(scale=1500 / max(1, page.get_width()))) as bm:
                    pics.append(bm.to_pil().convert("RGB"))
                page.close()
    if not pics:
        raise ValueError(tr("沒有可儲存的內容"))
    h = min(sum(p.height for p in pics), 60000)
    sheet = Image.new("RGB", (max(p.width for p in pics), h), "white")
    y = 0
    for p in pics:
        sheet.paste(p, (0, y))
        y += p.height
    buf = io.BytesIO()
    sheet.save(buf, "PNG", optimize=True)
    return buf.getvalue()

