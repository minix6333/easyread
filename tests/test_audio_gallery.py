"""上課錄音（audio.py）和圖表集（gallery.py）。"""
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from easyread import library, audio, gallery  # noqa: F401  library 先載


class Ws:
    id = "x"

    def __init__(self, root):
        self.root = Path(root)


class Audio(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.ws = Ws(root / "doc")
        self.ws.root.mkdir()
        p = mock.patch("easyread.audio.paths.cache_dir", lambda r: root / "cache")
        p.start()
        self.addCleanup(p.stop)

    def test_record_and_finish(self):
        self.assertEqual(audio.append(self.ws, "rec001", 0, b"abc"), {"size": 3})
        self.assertEqual(audio.append(self.ws, "rec001", 0, b"abc"), {"size": 3, "again": True})  # 重送：不會變兩份
        self.assertEqual(audio.append(self.ws, "rec001", 3, b"de"), {"size": 5})
        self.assertEqual(audio.listing(self.ws), [])  # 還在錄：文件資料夾裡沒有半個檔
        items = audio.change(self.ws, {"op": "finish", "id": "rec001", "meta": {"dur": 12.34, "marks": [[0, 3], [5.5, 4], ["x"]], "clock": [[1000, 0]], "name": " 第一堂  "}})["items"]
        self.assertEqual((items[0]["dur"], items[0]["marks"], items[0]["name"], items[0]["size"]), (12.3, [[0.0, 3], [5.5, 4]], "第一堂", 5))
        self.assertEqual(audio.file(self.ws, "rec001.webm").read_bytes(), b"abcde")
        audio.change(self.ws, {"op": "rename", "id": "rec001", "name": "分群"})
        self.assertEqual(audio.listing(self.ws)[0]["name"], "分群")
        self.assertEqual(audio.listing(self.ws)[0]["marks"], [[0.0, 3], [5.5, 4]])
        self.assertEqual(audio.change(self.ws, {"op": "delete", "id": "rec001"})["items"], [])

    def test_recover_after_crash(self):
        audio.append(self.ws, "rec002", 0, b"abc")
        audio.note(self.ws, "rec002", {"dur": 4, "marks": [[0, 9]]})
        audio.recover(self.ws)
        self.assertEqual(audio.listing(self.ws), [])  # 剛剛還有聲音進來：可能還在錄，不動
        f = Path(self.tmp.name) / "cache" / "audio" / "rec002.webm"
        old = time.time() - 999
        os.utime(f, (old, old))
        audio.recover(self.ws)
        self.assertEqual(audio.listing(self.ws)[0]["marks"], [[0.0, 9]])

    def test_bad_names(self):
        for bad in ("../x", "", "A" * 40):
            with self.assertRaises(ValueError):
                audio.append(self.ws, bad, 0, b"x")
        self.assertIsNone(audio.file(self.ws, "../../secret.webm"))


class Gallery(unittest.TestCase):
    def test_caption_words(self):
        for t, want in (("Figure 3: Loss curve", True), ("Fig. 2. Overview", True), ("Table 1 Results", True), ("表 2　結果", True), ("圖3：架構", True), ("Figures are nice", False), ("See Figure 3", False), ("圖書館", False)):
            self.assertEqual(bool(gallery.CAPTION.match(t)), want, t)

    def test_figure_with_caption_and_table_without_lines(self):
        ln = lambda t, x0, y0, x1: {"t": t, "x0": x0, "y0": y0, "x1": x1, "y1": y0 + .015}  # noqa: E731
        lines = [ln("Figure 1: The model", .1, .45, .5), ln("body text here", .1, .52, .5), ln("Table 2: Scores", .55, .1, .9), ln("A  1  2", .55, .13, .9), ln("B  3  4", .55, .15, .9), ln("C  5  6", .55, .17, .9), ln("far away", .55, .4, .9)]
        out = gallery._find_page(1, lines, [[.1, .2, .5, .44]], [], "T")
        self.assertEqual([(o["kind"], o["label"]) for o in out], [("table", "Table 2"), ("figure", "Figure 1")])
        self.assertAlmostEqual(out[0]["rect"][3], .193, 2)
        self.assertLess(out[1]["rect"][1], .2)

    def test_merge(self):
        self.assertEqual(len(gallery._merge([[0, 0, .1, .1], [.105, 0, .2, .1], [.5, .5, .6, .6]], .01)), 2)



class Tables(unittest.TestCase):
    """有框線的表：範圍從題注到最後一條橫線；內文提到「Table 1 illustrates…」不算題注（gallery._find_page）。"""

    @staticmethod
    def line(t, y, x0=.1, x1=.9):
        return {"t": t, "x0": x0, "x1": x1, "y0": y, "y1": y + .014}

    def test_ruled_table(self):
        lines = [self.line("Table 1 illustrates the evolution.", .1), self.line("Table 1: Evolution of models", .2, .3, .7)] + [self.line(f"row {i}", .235 + i * .02) for i in range(6)] + [self.line("This evolution shows rapid progress.", .38), self.line("More text follows here.", .4)]
        rules = [[.1, y, .9, y + .001] for y in (.225, .25, .36)]
        got = gallery._find_page(2, lines, [], [], "", rules)
        self.assertEqual([g["label"] for g in got], ["Table 1"])
        self.assertAlmostEqual(got[0]["rect"][3], .369, places=2)
        self.assertAlmostEqual(got[0]["rect"][1], .192, places=2)

    def test_stops_at_the_next_caption(self):
        lines = [self.line("Table 8: A", .1, .3, .7)] + [self.line(f"r{i}", .13 + i * .02) for i in range(3)] + [self.line("Table 9: B", .2, .3, .7)] + [self.line(f"s{i}", .23 + i * .02) for i in range(3)]
        rules = [[.1, y, .9, y + .001] for y in (.12, .14, .19, .22, .24, .3)]
        got = {g["label"]: g["rect"] for g in gallery._find_page(1, lines, [], [], "", rules)}
        self.assertLess(got["Table 8"][3], .205)
        self.assertGreater(got["Table 9"][1], .185)

    def test_words_split_at_the_end_of_a_line(self):
        self.assertEqual(gallery._join("and compu\x02", "tational cost"), "and computational cost")
        self.assertEqual(gallery._join("a more fine\x02", "grained one"), "a more fine-grained one")
        self.assertEqual(gallery._join("the box\u00ad", "based loss", "a box-based loss"), "the box-based loss")
        self.assertEqual(gallery._join("the CNN\x02", "Based loss"), "the CNN- Based loss")
        self.assertEqual(gallery._join("first line", "second"), "first line second")
        c = lambda t, x: [[ch, x + i * .006, .1, x + i * .006 + .0058, .11] for i, ch in enumerate(t)]  # noqa: E731
        self.assertEqual(gallery._lines(c("model", .1) + c("size", .1323))[0]["t"], "model size")  # 兩端對齊的行，字和字的間隔縮得很小

    def test_roman_numbers(self):
        """IEEE 的表：編號單獨一行、用羅馬數字、表名在下一行置中。"""
        lines = [self.line("TABLE IV", .1, .46, .54), self.line("REAL-WORLD RESULTS", .118, .3, .7)] + [self.line(f"row {i}", .15 + i * .02) for i in range(4)] + [self.line("Fig. II is not a caption", .5), self.line("Table i the same", .55)]
        got = gallery._find_page(1, lines, [], [], "", [[.1, y, .9, y + .001] for y in (.14, .165, .24)])
        self.assertEqual([(g["label"], g["kind"]) for g in got], [("Table IV", "table")])
        self.assertIn("REAL-WORLD", got[0]["text"])

    def test_figure_made_of_many_small_pictures(self):
        """很多小圖拼成的圖：從圖題往上，到上一段內文為止都算；圖裡單獨一行的標示不是內文。"""
        body = "the encoder keeps the low frequency part and sends the rest to the decoder"
        lines = [self.line(body, .1 + i * .018) for i in range(5)] + [self.line("Step 1. Denoise   Step 2. Dehaze   Step 3. Derain", .36)] + [self.line("Fig. 6. The restoration process", .5)] + [self.line(body, .56 + i * .018) for i in range(5)]
        pics = [[x, y, x + .15, y + .12] for x in (.12, .32, .52, .72) for y in (.22, .375)]
        got = gallery._find_page(1, lines, pics, [], "")
        self.assertEqual([g["label"] for g in got], ["Figure 6"])
        r = got[0]["rect"]
        self.assertTrue(.18 < r[1] < .222 and r[3] > .5 and r[0] < .12 and r[2] > .87, r)


if __name__ == "__main__":
    unittest.main()
