import tempfile
import unittest
from pathlib import Path

from PIL import Image, JpegImagePlugin

from easyread import pdfwork


class PdfworkTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.pages = self.tmp / "pages"
        self.pages.mkdir(parents=True)
        # Create a small sample image (800x600)
        self.img_small = self.pages / "page-001.webp"
        im1 = Image.new("RGB", (800, 600), color="white")
        im1.save(self.img_small, "WEBP")
        # Create a large sample image (1800x1200)
        self.img_large = self.pages / "page-002.webp"
        im2 = Image.new("RGB", (1800, 1200), color="white")
        im2.save(self.img_large, "WEBP")

    def test_page_variant_bounds_and_safety(self):
        # Path outside pages/ returns None
        self.assertIsNone(pdfwork.page_variant(self.tmp, "source.pdf", 1000))
        self.assertIsNone(pdfwork.page_variant(self.tmp, "pages/../source.pdf", 1000))
        # Nonexistent page returns None
        self.assertIsNone(pdfwork.page_variant(self.tmp, "pages/page-999.webp", 1000))

    def test_page_variant_small_image_returns_src(self):
        # Small image (width 800) requested with width 1000 returns original src
        res = pdfwork.page_variant(self.tmp, "pages/page-001.webp", 1000)
        self.assertEqual(res, self.img_small.resolve())

    def test_page_variant_large_image_resizes(self):
        # Large image (width 1800) requested with width 1000 is resized and saved to w1000/（存成 JPEG：做得快、解碼快）
        res = pdfwork.page_variant(self.tmp, "pages/page-002.webp", 1000)
        self.assertIsNotNone(res)
        self.assertEqual(res, self.pages / "w1000" / "page-002.jpg")
        self.assertTrue(res.exists())
        with Image.open(res) as im:
            self.assertEqual(im.width, 1000)

    def test_page_variant_close_enough_returns_src(self):
        # 原圖和要的寬度差 5% 以內（投影片：原圖 2304、大視窗要 2400）：直接給原圖，不重畫、不留一張幾乎一樣的
        deck = self.pages / "page-003.webp"
        Image.new("RGB", (2304, 1296), color="white").save(deck, "WEBP")
        for want in (2400, 2300, 2200):
            self.assertEqual(pdfwork.page_variant(self.tmp, "pages/page-003.webp", want), deck.resolve(), want)
            self.assertFalse(any((self.pages / f"{d}{want}" / f"page-003.{e}").exists() for d in "wx" for e in ("webp", "jpg")), want)
        # 差得多的照舊：小的另外縮一張
        res = pdfwork.page_variant(self.tmp, "pages/page-003.webp", 1600)
        self.assertEqual(res, self.pages / "x1600" / "page-003.jpg")
        with Image.open(res) as im:
            self.assertEqual(im.size, (1600, 900))

    def test_save_image_is_atomic(self):
        # 寫到一半時正式的檔名還不存在（別的執行緒不會拿到半張圖）；寫完才出現，旁邊不留暫存檔
        out = self.pages / "w1000" / "page-009.webp"
        out.parent.mkdir()
        seen = []

        class Slow:
            def save(self, path, fmt, **kw):
                Path(path).write_bytes(b"half")
                seen.append(out.exists())
                Path(path).write_bytes(b"whole")

        pdfwork.save_image(Slow(), out, "WEBP")
        self.assertEqual(seen, [False])
        self.assertEqual(out.read_bytes(), b"whole")
        self.assertEqual([f.name for f in out.parent.iterdir()], ["page-009.webp"])

    def test_save_image_failure_leaves_nothing(self):
        out = self.pages / "page-010.webp"

        class Broken:
            def save(self, path, fmt, **kw):
                Path(path).write_bytes(b"half")
                raise OSError("disk full")

        with self.assertRaises(OSError):
            pdfwork.save_image(Broken(), out, "WEBP")
        self.assertFalse(out.exists())
        self.assertEqual(sorted(f.name for f in self.pages.iterdir()), ["page-001.webp", "page-002.webp"])

    def test_page_variant_concurrent_requests_all_get_a_whole_image(self):
        # 同一張圖同時要八次（捲很快、背景又在預先做的時候）：每個人拿到的都是完整、打得開的圖
        import threading
        sizes, errors = [], []

        def go():
            try:
                res = pdfwork.page_variant(self.tmp, "pages/page-002.webp", 1000)
                with Image.open(res) as im:
                    im.load()
                    sizes.append(im.size)
            except Exception as e:  # noqa: BLE001
                errors.append(e)

        threads = [threading.Thread(target=go) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual(set(sizes), {(1000, 667)})
        self.assertEqual([f.name for f in (self.pages / "w1000").iterdir()], ["page-002.jpg"])

    def test_page_variant_reuses_old_webp(self):
        # 舊版做好的 .webp 還在：照樣用，不重做一張 .jpg
        old = self.pages / "w1000" / "page-002.webp"
        old.parent.mkdir()
        Image.new("RGB", (1000, 667), color="white").save(old, "WEBP")
        self.assertEqual(pdfwork.page_variant(self.tmp, "pages/page-002.webp", 1000), old)
        self.assertEqual([f.name for f in old.parent.iterdir()], ["page-002.webp"])
        self.assertEqual(pdfwork.variant_file(self.tmp, "page-002.webp", 1000), old)
        self.assertIsNone(pdfwork.variant_file(self.tmp, "page-001.webp", 1000))

    def test_big_variants_use_light_color_sampling_and_replace_the_old_cache(self):
        """1600 以上：4:2:0（顯示記憶體少一半以上），放在 x 開頭的資料夾；舊版同寬度的那一份清掉。小張的照舊。"""
        pages = pdfwork.paths.derived(self.tmp, "pages")
        Image.new("RGB", (3000, 3900), "white").save(pages / "page-009.webp", "WEBP", quality=60)
        old = pages / "w2400"
        old.mkdir()
        (old / "page-009.jpg").write_bytes(b"old")
        res = pdfwork.page_variant(self.tmp, "pages/page-009.webp", 2400)
        self.assertEqual(res.parent.name, "x2400")
        self.assertFalse(old.exists())
        with Image.open(res) as im:
            self.assertEqual((im.size[0], JpegImagePlugin.get_sampling(im)), (2400, 2))
        small = pdfwork.page_variant(self.tmp, "pages/page-009.webp", 1000)
        with Image.open(small) as im:
            self.assertEqual((small.parent.name, JpegImagePlugin.get_sampling(im)), ("w1000", 0))

    def test_warm_variants(self):
        pdfwork.warm_variants(self.tmp, width=1000)
        self.assertTrue((self.pages / "w1000" / "page-002.jpg").exists())



def _loc(box, src="text", page=1):
    return {"page": page, "box": list(box), "src": src}


class TwoColumnLayoutTest(unittest.TestCase):
    """双栏页：撑框、截重叠、补公式都只看同一栏。"""

    def base(self):
        return {
            "l1": _loc([0.08, 0.10, 0.48, 0.40]),
            "l2": _loc([0.08, 0.45, 0.48, 0.90]),
            "r1": _loc([0.52, 0.10, 0.92, 0.30]),
            "r2": _loc([0.52, 0.75, 0.92, 0.90]),
        }

    def test_caption_extends_within_its_column(self):
        layout = self.base()
        layout["tab"] = _loc([0.53, 0.66, 0.90, 0.70])  # 右栏表格的题注，表格在它上方
        pdfwork._extend_captioned([{"id": "tab", "type": "table"}], layout)
        self.assertEqual(layout["tab"]["box"], [0.52, 0.305, 0.92, 0.70])  # 撑到右栏 r1 下沿，不受左栏影响
        pdfwork._clamp_overlaps(layout)
        self.assertEqual(layout["tab"]["box"][3], 0.70)  # 撑过的框不再被截

    def test_clamp_ignores_other_column(self):
        layout = self.base()
        layout["l1"]["src"] = "head"
        layout["l1"]["box"][3] = 0.50  # 按长度估长了，压到同栏 l2
        pdfwork._clamp_overlaps(layout)
        self.assertEqual(layout["l1"]["box"][3], 0.448)  # 截到 l2 上沿，而不是右栏 r1 的 0.10
        self.assertEqual(layout["r1"]["box"][3], 0.30)

    def test_formula_gap_stays_in_column(self):
        layout = self.base()
        blocks = [{"id": "r1", "page": 1}, {"id": "eq", "page": 1, "type": "math"}, {"id": "r2", "page": 1}]
        pdfwork._fill_gaps(blocks, layout)
        self.assertEqual(layout["eq"]["box"], [0.52, 0.30, 0.92, 0.75])

    def test_single_column_keeps_full_width(self):
        layout = {"p1": _loc([0.12, 0.10, 0.88, 0.40]), "cap": _loc([0.40, 0.60, 0.60, 0.62])}
        pdfwork._extend_captioned([{"id": "cap", "type": "figure"}], layout)
        self.assertEqual(layout["cap"]["box"], [0.15, 0.405, 0.85, 0.62])


def _chars(lines):
    """每行 (文字, top)，逐字给出字符框。"""
    out = []
    for text, top in lines:
        for k, ch in enumerate(text):
            out.append([ch, 0.1 + k * 0.005, top, 0.105 + k * 0.005, top + 0.012])
    return out


class LocateTest(unittest.TestCase):
    def test_heading_skips_same_label_inside_figure(self):
        import json
        root = Path(tempfile.mkdtemp())
        (root / "extract").mkdir()
        chars = _chars([("Scaled Dot-Product Attention", 0.10), ("Figure 2: Scaled Dot-Product Attention.", 0.40),
                        ("3.2.1 Scaled Dot-Product Attention", 0.45)])
        (root / "extract" / "page-001.chars.json").write_text(json.dumps(chars), encoding="utf-8")
        paper = {"blocks": [{"id": "h", "type": "heading", "page": 1, "num": "3.2.1", "en": "Scaled Dot-Product Attention"}]}
        (root / "paper.json").write_text(json.dumps(paper), encoding="utf-8")
        layout = pdfwork.locate(root)
        self.assertAlmostEqual(layout["h"]["box"][1], 0.45)  # 不是图里 0.10 那行同名标签
        self.assertEqual((root / "extract" / "locate.version").read_text(encoding="utf-8"), pdfwork.LOCATE_VERSION)

    def test_refresh_layout_recomputes_stale(self):
        import json
        root = Path(tempfile.mkdtemp())
        (root / "extract").mkdir()
        (root / "extract" / "page-001.chars.json").write_text(json.dumps(_chars([("Hello world", 0.2)])), encoding="utf-8")
        (root / "paper.json").write_text(json.dumps({"blocks": [{"id": "p", "type": "para", "page": 1, "en": "Hello world"}]}), encoding="utf-8")
        (root / "layout.json").write_text("{}", encoding="utf-8")  # 旧规则算的
        pdfwork.refresh_layout(root)
        self.assertIn("p", json.loads((root / "layout.json").read_text(encoding="utf-8")))


class PdfReleasedTest(unittest.TestCase):
    """用完 PDF 要关掉：不然 Windows 上 source.pdf 一直被占着，论文移不进回收站。"""

    def test_directory_can_be_moved_after_rendering(self):
        tmp = Path(tempfile.mkdtemp())
        ws = tmp / "ws"
        (ws / "extract").mkdir(parents=True)
        Image.new("RGB", (600, 800), "white").save(ws / "source.pdf", "PDF")
        pdfwork.engine_image(ws, 1)
        pdfwork.render_pages(ws / "source.pdf", ws / "pages")
        pdfwork.extract_text(ws / "source.pdf", ws / "extract")
        ws.rename(tmp / "moved")  # 文件还开着的话 Windows 上这里报 PermissionError
        self.assertTrue((tmp / "moved" / "source.pdf").exists())


if __name__ == "__main__":
    unittest.main()
