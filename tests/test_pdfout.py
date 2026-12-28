"""帶走：挑幾頁、把標註寫進 PDF（pdfout.py）。"""
import io
import tempfile
import unittest
from pathlib import Path

from pypdf import PdfReader, PdfWriter

from easyread import library, pdfout  # noqa: F401  library 先載：store 和 config 互相 import


def b36(n):
    s, m = "", abs(n)
    while True:
        s = "0123456789abcdefghijklmnopqrstuvwxyz"[m % 36] + s
        m //= 36
        if not m:
            return ("-" if n < 0 else "") + s


def pack(pts):
    out, px, py = [], 0, 0
    for x, y in pts:
        out += [b36(x - px), b36(y - py), "h"]
        px, py = x, y
    return " ".join(out)


class FakeWs:
    def __init__(self, root, notes=None, page_notes=None, entries=None):
        self.root, self.data = root, {"paper": {"meta": {"title_en": "A / B: Test"}}, "reader": {"notes": notes or {}, "page_notes": page_notes or {}}, "discussion": {"entries": entries or []}}

    def load(self, name):
        return self.data.get(name)


class PdfOut(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        w = PdfWriter()
        for rot in (0, 90, 180, 270):
            p = w.add_blank_page(400, 300)
            p.rotation = rot
        with open(self.root / "source.pdf", "wb") as f:
            w.write(f)

    def tearDown(self):
        self.tmp.cleanup()

    def test_spec(self):
        self.assertEqual(pdfout.spec("3-1, 5，9", 6), [1, 2, 3, 5])
        self.assertEqual(pdfout.spec("x", 6), [])

    def test_pages(self):
        data, name = pdfout.pages(FakeWs(self.root), "2-3")
        self.assertEqual(len(PdfReader(io.BytesIO(data)).pages), 2)
        self.assertNotIn("/", name)
        self.assertTrue(name.endswith("p.2-3.pdf"))
        with self.assertRaises(ValueError):
            pdfout.pages(FakeWs(self.root), "99")

    def test_geometry_follows_rotation(self):
        """畫面左上角那一點，轉過的頁要落在 PDF 對的那個角。"""
        pages = PdfReader(str(self.root / "source.pdf")).pages
        corner = {0: (0, 300), 90: (0, 0), 180: (400, 0), 270: (400, 300)}
        for p in pages:
            g = pdfout._Geo(p)
            self.assertEqual(tuple(round(v) for v in g.pt(0, 0)), corner[g.rot])
            self.assertEqual((g.w, g.h), (300, 400) if g.rot in (90, 270) else (400, 300))
            # 和 pdfwork._char_box 互為反函式
            from easyread.pdfwork import _char_box
            r = g.rect(.2, .3, .5, .6)
            self.assertEqual([round(v, 3) for v in _char_box(tuple(r), (g.L, g.B, g.R, g.T), g.rot)], [.2, .3, .5, .6])

    def test_annotations(self):
        notes = {
            "h1": {"id": "h1", "page": 1, "kind": "highlight", "color": "green", "rects": [[.1, .1, .5, .14], [.1, .15, .3, .19]], "quote": "hello", "updated": "2026-12-29T01:02:03+08:00"},
            "n1": {"id": "n1", "page": 1, "kind": "note", "color": "blue", "rects": [[.1, .3, .5, .34]], "body": "**重點**：$\\alpha \\leq 1$"},
            "q1": {"id": "q1", "page": 1, "kind": "question", "rects": [[.1, .4, .5, .44]], "body": "為什麼？"},
            "r1": {"id": "r1", "page": 2, "kind": "note", "region": [.2, .2, .6, .5], "body": "這塊"},
            "i1": {"id": "i1", "page": 2, "kind": "note", "ui": {"form": "ink", "box": [.1, .1, .4, .4]}, "ink": [
                {"t": "pen", "c": "red", "w": 40, "p": pack([(1000, 1000), (2000, 1500), (3000, 1200)])}, {"t": "mark", "c": "yellow", "w": 200, "p": pack([(1000, 2000), (3000, 2000)])},
                {"t": "arrow", "c": "blue", "w": 40, "p": pack([(1000, 3000), (3000, 4000)])}, {"t": "stamp", "k": "num:2", "c": "red", "w": 500, "p": pack([(4000, 4000)])},
                {"t": "stamp", "k": "star", "c": "red", "w": 500, "p": pack([(5000, 4000)])}, {"t": "stamp", "k": "t:考", "c": "red", "w": 500, "p": pack([(6000, 4000)])}]},
            "t1": {"id": "t1", "page": 3, "kind": "note", "color": "pink", "at": [.2, .2], "ui": {"form": "text", "fs": 2, "w": .3}, "body": "寫在頁面上的字 with English words"},
            "x1": {"id": "x1", "page": 1, "kind": "note", "body": "刪掉的", "deleted": True, "rects": [[0, 0, 1, 1]]},
            "z1": {"id": "z1", "kind": "note", "body": "只對著譯文"},
            "z2": {"id": "z2", "kind": "highlight", "anchor": "p1-2", "quote": "譯文裡的一句"},
        }
        layout = {"p1-2": {"page": 2, "box": [.1, .6, .5, .7]}}
        ws = FakeWs(self.root, notes, {"3": {"body": "這一頁的筆記"}}, [{"reply_to": "q1", "body": "因為 $x$"}])
        ws.data["layout"] = layout
        data, name, done = pdfout.annotated(ws)
        pages = PdfReader(io.BytesIO(data)).pages
        kinds = [[str(a.get_object()["/Subtype"]) for a in p.get("/Annots", [])] for p in pages]
        self.assertEqual(sorted(kinds[0]), ["/Highlight", "/Highlight", "/Text", "/Text", "/Underline"])
        self.assertEqual(sorted(kinds[1]), ["/Ink", "/Ink", "/Square", "/Text", "/Text"])
        self.assertEqual(sorted(kinds[2]), ["/FreeText", "/Text"])
        self.assertNotIn("/Annots", pages[3])
        self.assertEqual(done["skipped"], 1)
        said = " ".join(str(a.get_object().get("/Contents", "")) for a in pages[0]["/Annots"])
        self.assertIn("α ≤ 1", said)
        self.assertIn("因為", said)
        self.assertNotIn("刪掉的", said)
        for p in pages[:3]:  # 每一則都有外觀，不靠閱讀器自己猜
            for a in p["/Annots"]:
                self.assertIn("/N", a.get_object()["/AP"])

    def test_margin_column(self):
        notes = {f"n{i}": {"id": f"n{i}", "page": p, "kind": "note", "rects": [[.1, .1 + i * .02, .5, .12 + i * .02]], "body": f"第 {i} 則筆記，寫得有點長要折行才放得下，看看會不會擠在一起"} for p in (1, 2, 3, 4) for i in range(p * 10, p * 10 + 6)}
        data, name, _ = pdfout.annotated(FakeWs(self.root, notes), margin=True)
        for p, before in zip(PdfReader(io.BytesIO(data)).pages, PdfReader(str(self.root / "source.pdf")).pages):
            a, b = pdfout._Geo(p), pdfout._Geo(before)
            self.assertGreater(a.w, b.w + 100)  # 看起來的右邊變寬，高度不變（轉過的頁也是）
            self.assertEqual(round(a.h), round(b.h))

    def test_wrap_and_plain(self):
        self.assertEqual(pdfout.plain("- [x] 做完\n- 事情\n## 標題\n`code` ==亮=="), "☑ 做完\n• 事情\n標題\ncode 亮")
        lines = pdfout.wrap("這是一段很長很長的中文，後面有標點。", 200, 20)
        self.assertGreater(len(lines), 1)
        self.assertFalse(any(t[0] in "，。" for t in lines if t))


if __name__ == "__main__":
    unittest.main()
