"""雲端硬碟把資料夾改成「編號 (1)」：清單看得到、點了打不開。啟動時改回來（sync.mend）。  python -m unittest tests.test_mend"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import config, library, sync
from easyread.library import sha256_bytes


class Mend(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "lib"
        self.root.mkdir()
        self.cache = mock.patch.object(config, "CACHE_DIR", Path(self.tmp.name) / "cache")
        self.cache.start()

    def tearDown(self):
        self.cache.stop()
        self.tmp.cleanup()

    def doc(self, name, data, **files):
        d = self.root / name
        d.mkdir()
        (d / "source.pdf").write_bytes(data)
        (d / "paper.json").write_text(json.dumps({"meta": {"title_en": name}}), encoding="utf-8")
        for k, v in files.items():
            f = d / k.replace("__", "/").replace("_DOT_", ".")
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(v, encoding="utf-8")
        return d

    def test_renamed_back_when_the_right_name_is_free(self):
        data = b"%PDF-1.4 one"
        pid = sha256_bytes(data)[:12]
        self.doc(f"{pid} (1)", data)
        self.assertIsNone(library.Library(self.root).own(pid))
        self.assertEqual(sync.mend(self.root), [pid])
        self.assertIsNotNone(library.Library(self.root).own(pid))
        self.assertEqual([p.name for p in self.root.iterdir()], [pid])
        self.assertEqual(sync.mend(self.root), [])

    def test_two_copies_become_one_and_nothing_is_lost(self):
        data = b"%PDF-1.4 two"
        pid = sha256_bytes(data)[:12]
        self.doc(pid, data, sync__mac_DOT_jsonl='{"t": "1", "ops": []}\n', guide_DOT_json='"mine"')
        self.doc(f"{pid} (1)", data, sync__mac_DOT_jsonl='{"t": "2", "ops": []}\n', sync__win_DOT_jsonl='{"t": "3", "ops": []}\n', guide_DOT_json='"other"', memo_DOT_json='"written elsewhere"')
        self.assertEqual(sync.mend(self.root), [pid])
        own = self.root / pid
        self.assertEqual(sorted(p.name for p in (own / "sync").iterdir()), ["mac-1.jsonl", "mac.jsonl", "win.jsonl"])
        self.assertEqual(((own / "guide.json").read_text(), (own / "memo.json").read_text()), ('"mine"', '"written elsewhere"'))
        self.assertEqual(len(list((self.root / ".trash").iterdir())), 1)  # 拿得回來

    def test_different_content_is_left_alone(self):
        self.doc("0123456789ab (1)", b"%PDF-1.4 not that one")
        self.doc("my folder (1)", b"%PDF-1.4 x")
        self.assertEqual(sync.mend(self.root), [])
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["0123456789ab (1)", "my folder (1)"])


if __name__ == "__main__":
    unittest.main()
