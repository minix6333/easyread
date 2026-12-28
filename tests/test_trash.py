import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import library, trash  # noqa: F401  library 先載入：單獨跑這一支時 store 和 config 互相引用


class TrashTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        for name in ("aaaaaaaaaaaa-20261001120000", "bbbbbbbbbbbb-20261001130000"):
            (self.root / ".trash" / name).mkdir(parents=True)

    def test_list_newest_first(self):
        self.assertEqual([t["id"] for t in trash.items(self.root)], ["bbbbbbbbbbbb", "aaaaaaaaaaaa"])

    def test_restore_and_conflict(self):
        self.assertEqual(trash.restore(self.root, "aaaaaaaaaaaa-20261001120000"), "aaaaaaaaaaaa")
        self.assertTrue((self.root / "aaaaaaaaaaaa").is_dir())
        (self.root / "bbbbbbbbbbbb").mkdir()  # 后来又导入过同一篇
        with self.assertRaises(ValueError):
            trash.restore(self.root, "bbbbbbbbbbbb-20261001130000")

    def test_purge_needs_a_valid_name(self):
        for bad in ("", "../x", "aaaaaaaaaaaa"):
            with self.assertRaises(ValueError):
                trash.purge(self.root, bad)
        self.assertEqual(len(trash.items(self.root)), 2)  # 名字不对时什么都没删
        trash.purge(self.root, "aaaaaaaaaaaa-20261001120000")
        self.assertEqual(trash.empty(self.root), {"deleted": 1, "busy": 0})
        self.assertEqual(trash.items(self.root), [])
        self.assertEqual(list((self.root / ".trash").iterdir()), [])

    def fill(self, name="aaaaaaaaaaaa-20261001120000"):
        d = self.root / ".trash" / name
        (d / "clips").mkdir()
        for f in ("paper.json", "source.pdf", "clips/a.png"):
            (d / f).write_text("x", encoding="utf-8")
        return d

    def test_a_locked_file_does_not_block_the_delete(self):
        """Windows：檔案被別的程式開著就刪不掉。這一項照樣馬上從清單消失、其他檔案照刪，放開之後清乾淨。"""
        d = self.fill()
        real = os.unlink

        def locked(path, *a, **k):  # Windows 上真的開著檔案就會這樣；其他系統開著也刪得掉，用假的
            if str(path).endswith("source.pdf") and held:
                raise PermissionError(13, "程序無法存取檔案，因為檔案正由另一個程序使用")
            return real(path, *a, **k)
        held = True
        with mock.patch.object(trash.os, "unlink", locked), mock.patch.object(trash, "later") as later, open(d / "source.pdf", "rb"):
            r = trash.purge(self.root, d.name)
            self.assertEqual(r, {"deleted": 1, "busy": 1})
            later.assert_called_once()
            self.assertEqual([t["id"] for t in trash.items(self.root)], ["bbbbbbbbbbbb"])
            self.assertFalse((d / "paper.json").exists())
            self.assertTrue((d / trash.GONE).exists())  # 記號留到最後：下次打開程式還認得這是刪過的
            with self.assertRaises(ValueError):
                trash.restore(self.root, d.name)
            self.assertEqual(trash.sweep(self.root), 1)
            held = False
        self.assertEqual(trash.sweep(self.root), 0)
        self.assertFalse(d.exists())

    def test_read_only_files_are_deleted_too(self):
        d = self.fill()
        os.chmod(d / "source.pdf", stat.S_IREAD)
        os.chmod(d / "clips" / "a.png", stat.S_IREAD)
        self.assertEqual(trash.purge(self.root, d.name)["busy"], 0)
        self.assertFalse(d.exists())

    def test_emptying_goes_on_past_a_locked_item(self):
        d = self.fill()
        real = os.unlink
        with mock.patch.object(trash.os, "unlink", lambda p, *a, **k: (_ for _ in ()).throw(PermissionError()) if str(p).endswith("a.png") else real(p, *a, **k)), mock.patch.object(trash, "later"):
            self.assertEqual(trash.empty(self.root), {"deleted": 2, "busy": 1})
        self.assertEqual(trash.items(self.root), [])
        self.assertTrue(d.exists())
        self.assertFalse((self.root / ".trash" / "bbbbbbbbbbbb-20261001130000").exists())


if __name__ == "__main__":
    unittest.main()
