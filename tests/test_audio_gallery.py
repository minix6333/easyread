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


if __name__ == "__main__":
    unittest.main()
