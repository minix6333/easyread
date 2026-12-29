"""文獻庫清單的快取（library.Library.summary）：沒動過的用上次的，動過的一定看得到，剛寫過的不留。"""
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from easyread import library


def make(root: Path, pid: str, title: str) -> Path:
    d = root / pid
    d.mkdir()
    (d / "paper.json").write_text(json.dumps({"meta": {"title_en": title, "page_count": 4}, "blocks": [], "translation": {"done_pages": []}}), encoding="utf-8")
    (d / "item.json").write_text(json.dumps({"tags": ["A"], "status": "unread"}), encoding="utf-8")
    return d


def age(d: Path, seconds: float = 60) -> None:
    t = time.time() - seconds
    for f in d.iterdir():
        os.utime(f, (t, t))


class ListCache(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.lib = library.Library(self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def reads(self, f):
        with mock.patch.object(library.Library, "_summary", autospec=True, side_effect=library.Library._summary) as m:
            out = f()
        return out, m.call_count

    def test_unchanged_is_not_read_again(self):
        age(make(self.root, "aaaa1111", "One"))
        self.assertEqual(self.reads(self.lib.list)[1], 1)
        out, n = self.reads(self.lib.list)
        self.assertEqual((n, out[0]["title_en"]), (0, "One"))

    def test_change_is_seen_at_once(self):
        d = make(self.root, "aaaa1111", "One")
        age(d)
        self.lib.list()
        (d / "item.json").write_text(json.dumps({"tags": ["B"], "status": "done", "starred": True}), encoding="utf-8")
        got = self.lib.list()[0]
        self.assertEqual((got["tags"], got["status"], got["starred"]), (["B"], "done", True))

    def test_just_written_is_not_kept(self):
        """時間不夠細的檔案系統：同一刻、同樣大小又改一次也要看得到。"""
        d = make(self.root, "aaaa1111", "One")
        f = d / "item.json"
        t = time.time()
        os.utime(f, (t, t))
        self.lib.list()
        f.write_text(json.dumps({"tags": ["Z"], "status": "unread"}), encoding="utf-8")
        os.utime(f, (t, t))
        self.assertEqual(self.lib.list()[0]["tags"], ["Z"])

    def test_callers_cannot_spoil_the_cache(self):
        age(make(self.root, "aaaa1111", "One"))
        self.lib.list()[0]["tags"].append("X")
        self.assertEqual(self.lib.list()[0]["tags"], ["A"])


if __name__ == "__main__":
    unittest.main()
