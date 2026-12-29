"""兩位審查員找到的問題，修好之後各留一個測試。  python -m unittest tests.test_review_fixes"""
import json
import os
import re
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from easyread import exam, paths, radar, starmap, xray

ROOT = Path(__file__).resolve().parents[1]


class PdfiumLock(unittest.TestCase):
    def test_every_pdf_is_opened_through_the_lock(self):
        """PDFium 不能好幾條執行緒一起用：有人在旁邊畫頁面時，沒排隊的那一個會讓整個程式當掉。"""
        bad = []
        for f in sorted((ROOT / "easyread").glob("*.py")):
            text = f.read_text(encoding="utf-8")
            for m in re.finditer(r"PdfDocument\(", text):
                before = text[max(0, m.start() - 260):m.start()]
                if f.name != "pdfwork.py" and "_PDFIUM_LOCK" not in before:
                    bad.append(f"{f.name}:{text[:m.start()].count(chr(10)) + 1}")
        self.assertEqual(bad, [])


class Itself(unittest.TestCase):
    META = {"title_en": "Prompt-Guided Self-Training Sampling Policy", "arxiv": "2401.12345v2"}

    def test_same_paper_under_another_name(self):
        me = xray._itself(self.META, {"id": "W1", "t": "Prompt-Guided Self-Training Sampling Policy", "arxiv": "2401.12345"})
        for n in ({"id": "W1", "t": "x"}, {"id": "A2401.12345v1", "t": "x"}, {"id": "W9", "t": "PROMPT-GUIDED self-training: sampling policy"}, {"id": "W8", "t": "x", "arxiv": "2401.12345"}):
            self.assertTrue(me(n), n)
        for n in ({"id": "W2", "t": "Another paper about sampling"}, {"id": "A2401.99999", "t": ""}, {"id": "W3", "t": ""}):
            self.assertFalse(me(n), n)

    def test_without_the_database_record(self):
        me = xray._itself(self.META, {})
        self.assertTrue(me({"id": "A2401.12345v3", "t": "?"}))
        self.assertFalse(me({"id": "W5", "t": "Something else entirely here"}))


class ArxivNumber(unittest.TestCase):
    def test_version_is_dropped(self):
        asked = []
        with mock.patch.object(starmap, "_get", side_effect=lambda u: asked.append(u) or {"id": "https://openalex.org/W1"}):
            starmap.find({"arxiv": "2401.12345v2", "title_en": "Some paper title that is long"})
        self.assertIn("arxiv.2401.12345?", asked[0])


class Topics(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.lib = mock.Mock(root=Path(self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def test_add_and_remove_one(self):
        radar.change(self.lib, {"op": "topics", "topics": ["A", "B"]})
        self.assertEqual(radar.change(self.lib, {"op": "topic", "topic": " C  c "})["topics"], ["A", "B", "C c"])
        self.assertEqual(radar.change(self.lib, {"op": "topic", "topic": "A", "off": True})["topics"], ["B", "C c"])

    def test_failed_load_does_not_wipe_saved_topics(self):
        radar.change(self.lib, {"op": "topics", "topics": ["A", "B"]})
        self.assertEqual(radar.change(self.lib, {"op": "topic", "topic": "C", "using": []})["topics"], ["A", "B", "C"])

    def test_first_choice_starts_from_what_is_shown(self):
        self.assertEqual(radar.change(self.lib, {"op": "topic", "topic": "X", "off": True, "using": ["X", "Y"]})["topics"], ["Y"])


class Exams(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_document_letter_with_words_around_it(self):
        rows = [{"k": "tf", "q": f"第 {i} 題的敘述夠長", "a": True, "d": d} for i, d in enumerate(["B", "資料 B", "(b)", "A", "", "資料A"])]
        _t, items = exam.parse(json.dumps({"title": "T", "items": rows}), [("A", "doc-a", 3), ("B", "doc-b", 3)], lambda s: s)
        self.assertEqual([q["d"] for q in items], ["doc-b", "doc-b", "doc-b", "doc-a", "doc-a", "doc-a"])

    def test_autosave_cannot_undo_the_grade(self):
        d = exam._write(self.root, {"id": exam._new(), "title": "T", "docs": [], "items": [{"k": "tf", "q": "q", "a": True}], "created": ""})
        for _ in range(30):
            exam._write(self.root, {**d})
            save = threading.Thread(target=lambda: exam.answer(self.root, d["id"], {"answers": {"0": True}, "secs": 3}))
            done = threading.Thread(target=lambda: exam._change(self.root, d["id"], lambda cur: {**cur, "graded": "now", "score": 100}))
            save.start(), done.start(), save.join(), done.join()
            self.assertEqual(exam.get(self.root, d["id"]).get("score"), 100)


class LibraryLock(unittest.TestCase):
    def test_no_marker_outside_the_library(self):
        """文獻庫在雲端資料夾裡：鎖放本機，雲端硬碟的最外層不會多出一個標記檔。"""
        with tempfile.TemporaryDirectory() as t:
            drive = Path(t) / "Google Drive"
            lib = drive / "EasyRead"
            lib.mkdir(parents=True)
            with mock.patch.dict(os.environ, {"EASYREAD_SYNC": ""}), mock.patch.object(paths.config, "CACHE_DIR", Path(t) / "cache"), mock.patch.dict(paths._synced, {}, clear=True):
                (lib / paths.MARKER).write_text("{}", encoding="utf-8")
                self.assertEqual(paths.lib_lock(lib), Path(t) / "cache" / "_library")
            self.assertEqual([p.name for p in drive.iterdir()], ["EasyRead"])


if __name__ == "__main__":
    unittest.main()
