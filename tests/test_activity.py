"""主頁的統計：記時間、兩台加起來、連續天數、文件上的待辦、抽一句。"""
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

import easyread.library
from easyread import activity, paths


class Activity(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        activity._seen.clear()

    def ping(self, dev, *a, **k):
        with mock.patch.object(paths, "device", return_value={"id": dev, "name": dev}):
            return activity.ping(self.root, *a, **k)

    def test_two_computers_add_up_and_bad_input_is_capped(self):
        self.ping("mac", 60, "abcd12", 10, "2026-12-29")
        self.ping("mac", 99999, "abcd12", 0, "2026-12-29")          # 一次最多十分鐘
        self.ping("win", 120, "n:ffff", 0, "2026-12-29")
        self.ping("win", -5, "../../x", -3, "2026-12-28")            # 亂的：不記
        m = activity._merged(self.root)
        self.assertEqual(m, {"2026-12-29": {"sec": 780, "words": 10, "p": {"abcd12": 660, "n:ffff": 120}}})

    def test_streak(self):
        s = {"2026-12-25", "2026-12-26", "2026-12-28", "2026-12-20", "2026-12-21", "2026-12-22"}
        self.assertEqual(activity._streak(s, date(2026, 12, 29)), (1, 3))      # 今天還沒讀：昨天有就不算斷
        self.assertEqual(activity._streak(s | {"2026-12-27"}, date(2026, 12, 28)), (4, 4))
        self.assertEqual(activity._streak(set(), date(2026, 12, 28)), (0, 0))

    def test_home_collects_todos_and_old_quotes(self):
        d = self.root / "aaaa1111bbbb"
        d.mkdir()
        (d / "paper.json").write_text(json.dumps({"meta": {}}), encoding="utf-8")
        mk = lambda i, **k: {"id": i, "kind": "note", "created": "2026-12-01T10:00:00+08:00", "page": 3, "body": "", "quote": "", **k}
        (d / "reader.json").write_text(json.dumps({"notes": {n["id"]: n for n in [
            mk("a", body="重做圖 3 @2026-12-31\n第二行", ui={"tag": "todo"}), mk("b", body="做完的", ui={"tag": "todo", "done": True}),
            mk("c", kind="highlight", quote="An unsupervised learning task groups similar rows."), mk("d", kind="highlight", quote="太短"), mk("e", deleted=True, quote="x" * 60)]}}), encoding="utf-8")
        h = activity.home(easyread.library.Library(self.root), today=date(2026, 12, 29))
        self.assertEqual(h["todos"], [{"id": "a", "page": 3, "text": "重做圖 3", "due": "2026-12-31", "paper": "aaaa1111bbbb"}])
        self.assertEqual([q["id"] for q in h["quotes"]], ["c"])
        self.assertEqual(h["days"], {"2026-12-01": {"sec": 0, "words": 0, "acts": 4}})
        self.assertEqual((h["streak"], h["best"], h["active"]), (0, 1, 1))

    def test_glance_finds_the_page_of_notes_kept_on_paragraphs(self):
        d = self.root / "cccc1111dddd"
        d.mkdir()
        (d / "paper.json").write_text(json.dumps({"meta": {"page_count": 9}, "blocks": [{"id": "p4-1", "type": "para", "page": 4}]}), encoding="utf-8")
        mk = lambda i, **k: {"id": i, "kind": "note", "created": "2026-12-01T10:00:00+08:00", "body": "寫的", "color": "pink", **k}
        (d / "reader.json").write_text(json.dumps({"notes": {n["id"]: n for n in [mk("a", anchor="p4-1"), mk("b", anchor="p4-1"), mk("c", page=7), mk("d", anchor="page:2"), mk("e", anchor="gone"), mk("f", page=3, deleted=True)]}}), encoding="utf-8")
        lib = easyread.library.Library(self.root)
        self.ping("mac", 120, "cccc1111dddd", 0, "2026-12-29")
        g = activity.glance(self.root, lib.ws("cccc1111dddd"), today=date(2026, 12, 29))
        self.assertEqual({k: v[0] for k, v in g["pages"].items()}, {"2": 1, "4": 2, "7": 1})   # 記在段落上的也找得到；找不到的不硬猜
        self.assertEqual((g["total_sec"], g["days"][-1], len(g["days"])), (120, 120, 28))
        self.assertEqual(len(g["recent"]), 5)


if __name__ == "__main__":
    unittest.main()
