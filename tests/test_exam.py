"""考卷（exam.py）：收題目、改題目、存作答、再考一次。"""
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from easyread import library, exam  # noqa: F401  library 先載

GOOD = [{"k": "choice", "q": "K 代表什麼？", "opts": ["(A) 群數", "B. 維度", "距離", "樣本數"], "a": 0, "why": "群的數目", "d": "A", "p": 3},
        {"k": "tf", "q": "一定收斂到全域最佳", "a": False, "d": "B", "p": 2},
        {"k": "multi", "q": "哪些會變差？", "opts": ["離群值", "標準化", "長條形"], "a": [2, 0], "d": "A", "p": 999},
        {"k": "short", "q": "為什麼 K 越大誤差越小？", "a": "中心變多", "pts": ["更近", ""], "d": "Z"}]


class Parse(unittest.TestCase):
    def test_keeps_the_good_ones(self):
        bad = [{"k": "choice", "q": "兩個選項", "opts": ["a", "b"], "a": 0}, {"k": "choice", "q": "正解不在裡面", "opts": ["a", "b", "c", "d"], "a": 7}, {"k": "choice", "q": "K 代表什麼？", "opts": ["a", "b", "c", "d"], "a": 1},
               {"k": "tf", "q": "正解不是真假", "a": "yes"}, {"k": "essay", "q": "沒有這種題型", "a": "x"}, "亂寫的"]
        title, items = exam.parse(json.dumps({"title": "分群", "items": GOOD + bad}), [("A", "doc1", 10), ("B", "doc2", 5)], lambda s: s)
        self.assertEqual((title, [q["k"] for q in items]), ("分群", ["choice", "tf", "multi", "short"]))
        self.assertEqual(items[0]["opts"][:2], ["群數", "維度"])  # 選項前面自己寫的 (A)、B. 拿掉
        self.assertEqual([(q["d"], q.get("p")) for q in items], [("doc1", 3), ("doc2", 2), ("doc1", None), ("doc1", None)])  # 頁碼超出去的不要
        self.assertEqual((items[2]["a"], items[3]["pts"]), ([0, 2], ["更近"]))

    def test_plain_list(self):
        self.assertEqual(len(exam.parse(json.dumps(GOOD), [("A", "d", 9)], lambda s: s)[1]), 4)
        self.assertEqual(exam.parse("我不會", [("A", "d", 9)], lambda s: s)[1], [])


class Mark(unittest.TestCase):
    def test_marks(self):
        c, t, m = {"k": "choice", "a": 1}, {"k": "tf", "a": True}, {"k": "multi", "a": [0, 2]}
        self.assertEqual([exam.mark(c, 1), exam.mark(c, 0), exam.mark(c, None), exam.mark(c, True)], [1, 0, 0, 0])  # True 不能當成 1
        self.assertEqual([exam.mark(t, True), exam.mark(t, 1), exam.mark(t, None)], [1, 0, 0])
        self.assertEqual([exam.mark(m, [0, 2]), exam.mark(m, [0]), exam.mark(m, [0, 1]), exam.mark(m, [1]), exam.mark(m, "x")], [1, .5, 0, 0, 0])
        self.assertIsNone(exam.mark({"k": "short", "a": "x"}, "y"))

    def test_grade_reply(self):
        self.assertEqual(exam.parse_grade('[{"i": 3, "s": 1.4, "say": "好"}, {"i": 9, "s": 1}, {"i": 3}]', [3], lambda s: s), {3: {"s": 1.0, "say": "好"}})


class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.lib = SimpleNamespace(root=Path(self.tmp.name), ws=lambda i: None)
        exam._write(self.lib.root, {"id": "abcdef123456", "title": "分群", "docs": ["x"], "created": "2026-01-01T00:00:00", "items": [q for q in exam.parse(json.dumps(GOOD), [("A", "x", 9)], lambda s: s)[1]]})

    def run_grade(self, body, reply="[]"):
        sent = []
        with mock.patch("easyread.exam.aistream.ask", return_value=reply), mock.patch("easyread.exam.aistream.engine", return_value=({}, {})), mock.patch("easyread.exam.chat_models.label", return_value="m"):
            exam.grade(self.lib, "abcdef123456", body, mock.Mock(is_set=lambda: False), sent.append)
        return sent

    def test_answers_are_kept_and_cleaned(self):
        d = exam.answer(self.lib.root, "abcdef123456", {"answers": {"0": 0, "1": True, "9": 1, "x": 2, "3": "字"}, "secs": 61.7})
        self.assertEqual((d["answers"], d["secs"]), ({"0": 0, "1": True, "3": "字"}, 61))
        self.assertEqual([(x["n"], x["done"], x["score"]) for x in exam.listing(self.lib.root)], [(4, 3, None)])

    def test_grade_then_again(self):
        sent = self.run_grade({"answers": {"0": 0, "1": True, "2": [0, 2], "3": "中心比較多"}}, '[{"i": 3, "s": 0.5, "say": "再多說一點"}]')
        self.assertEqual(sent[0]["part"], {"0": {"s": 1.0}, "1": {"s": 0.0}, "2": {"s": 1.0}})  # 選擇、是非先給
        done = sent[-1]["data"]
        self.assertEqual((done["score"], done["result"]["3"]), (62, {"s": 0.5, "say": "再多說一點"}))
        self.assertEqual(exam.answer(self.lib.root, "abcdef123456", {"answers": {"0": 3}})["answers"]["0"], 0)  # 交了就不能改
        again = exam.answer(self.lib.root, "abcdef123456", {"again": "wrong"})
        self.assertNotEqual(again["id"], "abcdef123456")  # 錯的另外一份，原來那份的分數留著
        self.assertEqual(([q["k"] for q in again["items"]], "answers" in again), (["tf", "short"], False))
        self.assertEqual(exam.get(self.lib.root, "abcdef123456")["score"], 62)
        self.assertNotIn("result", exam.answer(self.lib.root, "abcdef123456", {"again": "all"}))

    def test_short_answers_not_finished(self):
        with self.assertRaises(ValueError):
            self.run_grade({"answers": {"3": "寫了"}}, "壞掉的回答")
        self.assertEqual(exam.get(self.lib.root, "abcdef123456")["answers"], {"3": "寫了"})  # 作答還在，再交一次就好

    def test_paths(self):
        with self.assertRaises(ValueError):
            exam.get(self.lib.root, "../../etc")
        exam.delete(self.lib.root, "abcdef123456")
        self.assertEqual(exam.listing(self.lib.root), [])


if __name__ == "__main__":
    unittest.main()
