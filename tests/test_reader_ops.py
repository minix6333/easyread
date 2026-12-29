import tempfile
import unittest
from pathlib import Path

from easyread import config  # noqa: F401  （先載 config，單獨跑這一支才不會循環匯入）
from easyread.store import Workspace


class ReaderOpsTest(unittest.TestCase):
    def test_says_which_version_it_wrote_on_top_of(self):
        """寫之前、之後的版本：前端靠它知道中間有沒有別人也寫過。"""
        with tempfile.TemporaryDirectory() as d:
            ws = Workspace(Path(d))
            note = lambda i: {"op": "note", "note": {"id": i, "body": i, "updated": "2026-10-01T00:01:00Z"}}  # noqa: E731
            a = ws.apply_reader_ops([note("a")])
            b = ws.apply_reader_ops([note("b")])
            self.assertEqual(b["before"], a["after"])
            self.assertNotEqual(b["before"], b["after"])
            self.assertEqual(b["after"], ws.versions()["reader"])

    def test_deletion_wins_over_delayed_creation_in_both_orders(self):
        note = {"op": "note", "note": {"id": "n1", "body": "旧笔记", "updated": "2026-10-01T00:01:00Z"}}
        delete = {"op": "note_del", "id": "n1", "at": "2026-10-01T00:02:00Z"}
        for ops in [[note, delete], [delete, note]]:
            with self.subTest(ops=ops), tempfile.TemporaryDirectory() as d:
                ws = Workspace(Path(d))
                for op in ops:
                    ws.apply_reader_ops([op])
                self.assertTrue(ws.load("reader")["notes"]["n1"]["deleted"])
                # Explicitly restoring with a newer edit is still possible.
                ws.apply_reader_ops([{**note, "note": {**note["note"], "updated": "2026-10-01T00:03:00Z"}}])
                self.assertFalse(ws.load("reader")["notes"]["n1"].get("deleted", False))
