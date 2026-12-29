"""快速記事的紙（sheets.py）。  python -m unittest tests.test_sheets"""
import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from easyread import config  # noqa: F401
from easyread import notes, sheets


class Sheets(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def new(self, sid="aaaa1111bbbb", text="開會\n\n- [ ] 訂會議室 @2026-12-31\n- [x] 寄信", **k):
        return sheets.save(self.root, {"id": sid, "text": text, **k})["sheet"]

    def test_saves_and_lists_newest_first(self):
        self.new()
        self.new("cccc2222dddd", "第二張")
        self.assertEqual([s["id"] for s in sheets.listing(self.root)][0], "cccc2222dddd")
        self.assertEqual(sheets.title(sheets.get(self.root, "aaaa1111bbbb")), "開會")

    def test_moving_a_sheet_is_not_an_edit(self):
        a = self.new()
        b = sheets.patch(self.root, a["id"], {"x": .25, "y": 7, "r": -99, "z": 3, "style": "ruled", "evil": 1})
        self.assertEqual((b["x"], b["y"], b["r"], b["z"], b["style"]), (.25, 1, -40, 3, "ruled"))
        self.assertEqual(b["updated"], a["updated"])
        self.assertNotIn("evil", b)
        self.assertEqual(sheets.patch(self.root, a["id"], {"style": "nope"})["style"], "")
        self.assertEqual([sheets.patch(self.root, a["id"], {"x": v})["x"] for v in (-1, None, "x", 0, .5)], [-1, -1, -1, 0, .5])  # 還沒排過的不能變成左上角

    def test_two_computers_writing_the_same_sheet_keep_both(self):
        a = self.new(text="一開始")
        sheets.save(self.root, {**a, "text": "另一台寫的"}, base=a["updated"])
        path = self.root / "_sheets/aaaa1111bbbb.json"
        d = json.loads(path.read_text(encoding="utf-8"))
        d["updated"] = "2026-12-29T23:59:59+08:00"
        path.write_text(json.dumps(d), encoding="utf-8")
        r = sheets.save(self.root, {**a, "text": "這一台寫的"}, base=a["updated"])
        self.assertEqual(r["sheet"]["text"], "這一台寫的")
        self.assertEqual(r["other"]["text"], "另一台寫的")
        self.assertEqual(sorted(s["text"] for s in sheets.listing(self.root)), ["另一台寫的", "這一台寫的"])

    def test_cloud_conflict_copies_become_sheets(self):
        a = self.new(text="原本")
        base = self.root / "_sheets"
        (base / f"{a['id']} (1).json").write_text(json.dumps({**a, "text": "衝突的那一份"}), encoding="utf-8")
        (base / f"{a['id']} (2).json").write_text(json.dumps(a), encoding="utf-8")  # 一樣的：收掉
        self.assertEqual(sorted(s["text"] for s in sheets.listing(self.root)), ["原本", "衝突的那一份"])
        self.assertEqual(len(list(base.glob("*.json"))), 2)

    def test_thrown_away_sheets_stay_for_a_month(self):
        a = self.new()
        sheets.patch(self.root, a["id"], {"deleted": True})
        self.assertTrue(sheets.listing(self.root)[0]["deleted"])
        self.assertEqual(sheets.todos(self.root), [])
        sheets.patch(self.root, a["id"], {"deleted": False})
        self.assertNotIn("deleted", sheets.listing(self.root)[0])
        p = self.root / "_sheets/aaaa1111bbbb.json"
        d = json.loads(p.read_text(encoding="utf-8"))
        d["deleted"] = (datetime.now().astimezone() - timedelta(days=31)).isoformat()
        p.write_text(json.dumps(d), encoding="utf-8")
        self.assertEqual(sheets.listing(self.root), [])
        self.assertFalse(p.exists())

    def test_todos_show_up_and_can_be_ticked(self):
        self.new()
        self.assertEqual([(t["text"], t["due"], t["from"], t["sheet"]) for t in sheets.todos(self.root)], [("訂會議室", "2026-12-31", "開會", "aaaa1111bbbb")])
        self.assertTrue(sheets.tick(self.root, "aaaa1111bbbb", 0, "訂會議室"))
        self.assertIn("- [x] 訂會議室", sheets.get(self.root, "aaaa1111bbbb")["text"])
        self.assertFalse(sheets.tick(self.root, "aaaa1111bbbb", 5, "沒有這個"))
        self.assertTrue(sheets.tick(self.root, "aaaa1111bbbb", 0, "訂會議室", done=False))
        self.assertIn("- [ ] 訂會議室", sheets.get(self.root, "aaaa1111bbbb")["text"])

    def test_becomes_a_note_with_times_and_pictures(self):
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 40
        src = sheets.clip(self.root, png)
        self.new(text=f"# 週會\n\n先看進度\n\n- [ ] 改圖 3\n- 下週三再開\n\n![]({src})", times=["14:00", "14:02", "14:05", "", "14:20"], clock=True)
        n = sheets.to_note(self.root, "aaaa1111bbbb")
        self.assertEqual(n["title"], "週會")
        self.assertIn("**14:02** 先看進度", n["body"])
        self.assertIn("- [ ] **14:05** 改圖 3", n["body"])
        self.assertIn("\n- 下週三再開", n["body"])
        self.assertNotIn("# 週會", n["body"])
        self.assertTrue((notes.folder(self.root) / n["id"] / src).is_file())
        self.assertTrue(sheets.get(self.root, "aaaa1111bbbb")["archived"])

    def test_bad_ids_and_paths_are_refused(self):
        for sid in ("../../etc", "", "ABC", "a" * 40):
            with self.assertRaises(ValueError):
                sheets.save(self.root, {"id": sid, "text": "x"})
        self.assertIsNone(sheets.clip_path(self.root, "../aaaa1111bbbb.json"))
        with self.assertRaises(ValueError):
            sheets.patch(self.root, "zzzz9999zzzz", {"x": 1})

    def test_version_changes_when_anything_does(self):
        a = sheets.version(self.root)
        self.new()
        b = sheets.version(self.root)
        self.new("cccc2222dddd", "x")
        self.assertEqual(len({a, b, sheets.version(self.root)}), 3)


    def test_one_unreadable_file_does_not_hide_the_rest(self):
        """雲端硬碟還沒下載好、寫到一半的一張：只跳過那一張，存新的時候也不把它蓋掉。"""
        self.new("aaaa1111bbbb", "- [ ] 好的那張")
        self.new("cccc2222dddd", "會壞掉的")
        bad = sheets.folder(self.root) / "cccc2222dddd.json"
        bad.write_text('{"text": "寫到一', encoding="utf-8")
        self.assertEqual([s["id"] for s in sheets.listing(self.root)], ["aaaa1111bbbb"])
        self.assertEqual(len(sheets.todos(self.root)), 1)
        sheets.save(self.root, {"id": "cccc2222dddd", "text": "重新寫的"})
        self.assertEqual(sheets.get(self.root, "cccc2222dddd")["text"], "重新寫的")
        self.assertEqual(len(list(sheets.folder(self.root).glob("cccc2222dddd.broken-*.json"))), 1)

    def test_long_text_is_kept_or_refused_never_cut(self):
        self.new("aaaa1111bbbb", "字" * 100_000)
        self.assertEqual(len(sheets.get(self.root, "aaaa1111bbbb")["text"]), 100_000)
        with self.assertRaises(ValueError):
            sheets.save(self.root, {"id": "aaaa1111bbbb", "text": "字" * (sheets.MAX_TEXT + 1)})


if __name__ == "__main__":
    unittest.main()
