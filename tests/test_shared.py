"""獨立筆記、快速記事、單字卡、測驗、閱讀時間：換文獻庫位置、合併走散的文獻庫時要跟著走（shared.py）。"""
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from easyread import cloudlib, config, notes, shared, sheets, words
from easyread.library import Library
from easyread.library_api import LibraryLocation
from easyread.store import write_json_atomic


def note(root, nid, title, body):
    d = Path(root) / "_notes" / nid
    (d / "clips").mkdir(parents=True)
    (d / "note.md").write_text(body, encoding="utf-8")
    (d / "clips" / f"{nid}.png").write_bytes(b"png")
    write_json_atomic(d / "note.json", {"title": title, "updated": "2026-12-30T10:00:00+08:00"})


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    write_json_atomic(path, data)


def paper(root, pid):
    d = Path(root) / pid
    d.mkdir(parents=True)
    write_json_atomic(d / "item.json", {})
    (d / "source.pdf").write_bytes(b"%PDF " + pid.encode())


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.a, self.b = self.root / "a", self.root / "b"
        self.a.mkdir()

    def titles(self, root):
        return sorted(n["title"] for n in notes.listing(root))


class Merge(Base):
    def setUp(self):
        super().setUp()
        self.b.mkdir()

    def test_missing_ones_are_copied_and_the_source_stays(self):
        note(self.a, "aaaaaaaa1111", "會議", "第一次")
        sheets.save(self.a, {"id": "sheet000001", "text": "買咖啡"})
        (self.a / "_sheets" / "clips").mkdir()
        (self.a / "_sheets" / "clips" / "u-1.png").write_bytes(b"x")
        words.add(self.a, "converge", "收斂")
        put(self.a / "_stats" / "pc1.json", {"2026-12-30": {"sec": 60}})
        before = sorted(p.relative_to(self.a).as_posix() for p in self.a.rglob("*"))
        done = shared.merge(self.a, self.b)
        self.assertEqual(done, {"_notes": 1, "_sheets": 1, "_words": 1, "_stats": 1})
        self.assertEqual(self.titles(self.b), ["會議"])
        self.assertEqual([s["text"] for s in sheets.listing(self.b)], ["買咖啡"])
        self.assertTrue((self.b / "_sheets" / "clips" / "u-1.png").is_file())
        self.assertEqual([w["w"] for w in words.items(self.b)], ["converge"])
        self.assertEqual(sorted(p.relative_to(self.a).as_posix() for p in self.a.rglob("*")), before)
        self.assertEqual(shared.merge(self.a, self.b), {})  # 再來一次不會長出重複的

    def test_both_sides_wrote_different_things(self):
        note(self.a, "aaaaaaaa1111", "會議", "這邊寫的")
        note(self.b, "aaaaaaaa1111", "會議", "那邊寫的")
        sheets.save(self.a, {"id": "sheet000001", "text": "A"})
        sheets.save(self.b, {"id": "sheet000001", "text": "B"})
        shared.merge(self.a, self.b)
        self.assertEqual(self.titles(self.b), ["會議", "會議（副本）"])
        self.assertEqual(sorted(s["text"] for s in sheets.listing(self.b)), ["A", "B"])
        copy = next(n for n in notes.listing(self.b) if "副本" in n["title"])
        self.assertTrue((self.b / "_notes" / copy["id"] / "clips" / "aaaaaaaa1111.png").is_file())
        self.assertFalse([p for p in (self.b / "_notes").iterdir() if p.name.startswith(".")])

    def test_reading_time_is_not_counted_twice(self):
        put(self.a / "_stats" / "pc1.json", {"2026-12-30": {"sec": 900, "p": {"x": 900}}, "2026-12-31": {"sec": 60}})
        put(self.b / "_stats" / "pc1.json", {"2026-12-30": {"sec": 600, "words": 5, "p": {"x": 500, "y": 100}}})
        shared.merge(self.a, self.b)
        got = json.loads((self.b / "_stats" / "pc1.json").read_text(encoding="utf-8"))
        self.assertEqual(got["2026-12-30"], {"sec": 900, "words": 5, "p": {"x": 900, "y": 100}})
        self.assertEqual(got["2026-12-31"], {"sec": 60})

    def test_folder_colours_keep_the_target(self):
        for r, d in ((self.a, {"課程": {"color": "red"}, "會議": {"color": "blue"}}), (self.b, {"課程": {"color": "green"}})):
            put(r / "_notes" / "_folders.json", d)
        shared.merge(self.a, self.b)
        self.assertEqual(json.loads((self.b / "_notes" / "_folders.json").read_text(encoding="utf-8")), {"課程": {"color": "green"}, "會議": {"color": "blue"}})


class Move(Base):
    def setUp(self):
        super().setUp()
        for cm in (patch.object(config, "CONFIG_PATH", self.root / "config.json"), patch.dict(os.environ, {}), patch("easyread.cloudlib.detect", return_value=[])):
            cm.start()
            self.addCleanup(cm.stop)
        for name in ("EASYREAD_LIBRARY", "COREAD_LIBRARY"):
            os.environ.pop(name, None)
        config.save({"library_dir": str(self.a)})
        self.at = LibraryLocation(SimpleNamespace(lib=Library(self.a), jobs=SimpleNamespace(busy=lambda: False), presence=None))
        paper(self.a, "111111111111")
        note(self.a, "aaaaaaaa1111", "會議", "第一次")
        sheets.save(self.a, {"id": "sheet000001", "text": "買咖啡"})
        (self.a / "_sheets" / "clips").mkdir()
        (self.a / "_sheets" / "clips" / "u-1.png").write_bytes(b"x")

    def test_everything_moves_with_the_library(self):
        dst = self.root / "EasyRead"
        got = self.at.move({"path": str(dst), "mode": "copy"})
        self.assertEqual(got["copied"], 1)  # 訊息裡講的是文件有幾份
        self.assertEqual(self.titles(dst), ["會議"])
        self.assertEqual([s["text"] for s in sheets.listing(dst)], ["買咖啡"])
        self.assertTrue((dst / "_sheets" / "clips" / "u-1.png").is_file())
        self.assertEqual(self.titles(self.a), ["會議"])
        self.assertFalse([p for p in dst.iterdir() if p.name.startswith(cloudlib.STAGING_PREFIX)])

    def test_merge_into_a_library_that_has_its_own(self):
        dst = self.root / "EasyRead"
        paper(dst, "222222222222")
        note(dst, "aaaaaaaa1111", "會議", "另一台寫的")
        note(dst, "bbbbbbbb2222", "讀書會", "x")
        self.at.move({"path": str(dst), "mode": "merge"})
        self.assertEqual(self.titles(dst), ["會議", "會議（副本）", "讀書會"])
        self.assertEqual((dst / "_notes" / "aaaaaaaa1111" / "note.md").read_text(encoding="utf-8"), "另一台寫的")

    def test_failure_leaves_nothing_behind(self):
        dst = self.root / "EasyRead"
        with patch.object(config, "save", side_effect=OSError("full")), self.assertRaises(OSError):
            self.at.move({"path": str(dst), "mode": "copy"})
        self.assertEqual([p.name for p in dst.iterdir()], [])


if __name__ == "__main__":
    unittest.main()
