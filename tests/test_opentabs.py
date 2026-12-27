"""分頁的資料（opentabs.py）：標題以文獻庫為準、別台開著的看得到、內容沒變不寫檔、文獻庫讀不到時不當成刪掉。"""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import config, opentabs, paths  # config 要在 store 之前匯入
from easyread.library import Library


def paper(root: Path, pid: str, **meta):
    d = root / pid
    d.mkdir(parents=True)
    (d / "paper.json").write_text(json.dumps({"meta": {"title_en": "DRNet: All-in-One", "title_zh": "全合一", "page_count": 10, **meta}}), encoding="utf-8")
    (d / "item.json").write_text("{}", encoding="utf-8")
    (d / "reader.json").write_text(json.dumps({"notes": {"a": {"id": "a"}, "b": {"id": "b", "deleted": True}}, "progress": {"page": 5}}), encoding="utf-8")
    return d


class OpenTabs(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "lib"
        self.root.mkdir()
        for p in (mock.patch.dict(os.environ, {"EASYREAD_SYNC": "1"}), mock.patch.object(config, "CACHE_DIR", Path(self.tmp.name) / "cache"),
                  mock.patch.object(paths, "device", lambda: {"id": "macmacmac", "name": "Mac"})):
            p.start()
            self.addCleanup(p.stop)
        paths.forget()
        opentabs._wrote.clear()
        self.addCleanup(paths.forget)
        self.addCleanup(self.tmp.cleanup)
        self.lib = Library(self.root)

    def ask(self, *ids, **kw):
        return opentabs.handle(self.lib, {"tabs": [{"kind": "paper", "id": i, "title": "old"} for i in ids], **kw})

    def test_titles_come_from_the_library(self):
        paper(self.root, "aaaa1111")
        d = self.ask("aaaa1111")["docs"]["aaaa1111"]
        self.assertEqual((d["title_en"], d["pages"], d["page"], d["progress"], d["notes"]), ("DRNet: All-in-One", 10, 5, 0.5, 1))
        (self.root / "aaaa1111" / "item.json").write_text(json.dumps({"meta_override": {"title_en": "Renamed"}}), encoding="utf-8")
        self.assertEqual(self.ask("aaaa1111")["docs"]["aaaa1111"]["title_en"], "Renamed")

    def test_other_computers(self):
        paper(self.root, "aaaa1111")
        self.assertEqual(self.ask("aaaa1111")["others"], [])
        far = self.root / opentabs.FOLDER
        (far / "winwinwin.json").write_text(json.dumps({"id": "winwinwin", "name": "PC", "at": "2026-12-27T10:00:00", "tabs": [{"kind": "paper", "id": "aaaa1111", "page": 7}, {"id": "../x"}]}), encoding="utf-8")
        (far / "broken.json").write_text('{"id": "bro', encoding="utf-8")
        got = self.ask()["others"]
        self.assertEqual([(o["name"], [(t["id"], t.get("page")) for t in o["tabs"]]) for o in got], [("PC", [("aaaa1111", 7)])])
        self.assertIn("aaaa1111", self.ask()["docs"])  # 別台開著的也給標題

    def test_same_tabs_are_not_written_again(self):
        paper(self.root, "aaaa1111")
        self.ask("aaaa1111")
        f = self.root / opentabs.FOLDER / "macmacmac.json"
        with mock.patch.object(opentabs, "write_json_atomic") as w:
            self.ask("aaaa1111")
            w.assert_not_called()
            self.ask()
            w.assert_called_once()
        self.assertEqual(json.loads(f.read_text(encoding="utf-8"))["tabs"][0]["id"], "aaaa1111")

    def test_missing_only_when_the_library_is_readable(self):
        self.assertEqual(self.ask("gone1234")["missing"], [])  # 整個是空的：可能是雲端硬碟還沒掛上
        paper(self.root, "aaaa1111")
        self.assertEqual(self.ask("aaaa1111", "gone1234")["missing"], ["gone1234"])

    def test_not_synced_writes_nothing(self):
        paper(self.root, "aaaa1111")
        with mock.patch.dict(os.environ, {"EASYREAD_SYNC": "0"}):
            paths.forget()
            self.ask("aaaa1111")
        self.assertFalse((self.root / opentabs.FOLDER).exists())


if __name__ == "__main__":
    unittest.main()
