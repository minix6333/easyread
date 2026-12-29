"""透視（xray.py）、記憶（memo.py）、星圖（starmap.py）、雷達（radar.py）：模型和資料庫的回答怎麼收，只准引用真的查到的論文。"""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from easyread import library, memo, radar, sources, starmap, xray  # noqa: F401  library 先載

same = lambda s: s  # noqa: E731
POOL = {"W1": {"id": "W1", "t": "A", "y": 2018, "c": 5}, "W2": {"id": "W2", "t": "B", "y": 2016, "c": 9}, "A2401.00001": {"id": "A2401.00001", "t": "C", "y": 2024, "c": 0}, "W4": {"id": "W4", "t": "D", "y": 2020, "c": 1}}


class See(unittest.TestCase):
    def test_parse(self):
        d = xray.parse_see(json.dumps({"one": "它做了一件事", "like": "像收銀員", "stuck": "慢", "key": "先看重點", "old": [{"t": "切圖", "s": "變小"}, {"s": "沒有名字"}], "now": [{"t": "切圖", "s": "變小"}, {"t": "看重點", "s": "挑", "new": True, "p": 3}, {"t": "壞頁碼", "s": "x", "p": 99}],
                                       "got": [{"t": "準確率", "from": "50.2%", "to": 51.5, "unit": "%", "up": True, "p": 6}, {"t": "沒數字", "from": "很低", "to": "高"}], "cost": ["貴", ""], "beats": [{"t": "證據", "s": "x", "p": 6}, {"t": "問題", "s": "y", "p": 1}, {"t": "沒頁碼", "s": "z"}]}), 10, same)
        self.assertEqual([s["t"] for s in d["old"]], ["切圖"])
        self.assertEqual(d["now"][1], {"t": "看重點", "s": "挑", "p": 3, "new": True})
        self.assertNotIn("p", d["now"][2])
        self.assertEqual([(g["from"], g["to"], g["p"]) for g in d["got"]], [(50.2, 51.5, 6)])
        self.assertEqual(([b["t"] for b in d["beats"]], d["cost"]), (["問題", "證據"], ["貴"]))
        with self.assertRaises(ValueError):
            xray.parse_see("{}", 3, same)


class Prior(unittest.TestCase):
    def test_only_real_papers(self):
        claims = [{"c": "甲", "q": ["x"]}, {"c": "乙", "q": ["y"]}, {"c": "丙", "q": ["z"]}]
        d = xray.parse_judge(json.dumps({"verdict": "還好", "claims": [{"lv": "part", "why": "a", "near": [{"id": "W1", "same": "一樣"}, {"id": "W404", "same": "編的"}, {"id": "W1"}]}, {"lv": "known", "near": []}, {"lv": "???"}], "line": [{"id": "W1", "w": "後"}, {"id": "W2", "w": "先"}, {"id": "W404"}]}), claims, POOL, same)
        self.assertEqual([x["id"] for x in d["claims"][0]["near"]], ["W1"])  # 名單外的、重複的都不要
        self.assertEqual([c["lv"] for c in d["claims"]], ["part", "new", "part"])  # 說有人做過卻指不出哪一篇：不算
        self.assertEqual(([x["id"] for x in d["line"]], sorted(d["works"])), (["W2", "W1"], ["W1", "W2"]))

    def test_claims(self):
        self.assertEqual(xray.parse_claims('{"claims": [{"c": "做法", "q": ["a: b", 3]}, {"c": "沒有搜尋字", "q": []}]}', same), [{"c": "做法", "q": ["a  b"]}])
        with self.assertRaises(ValueError):
            xray.parse_claims("[]", same)

    def test_search_falls_back_and_merges(self):
        work = lambda i, t: {"id": f"https://openalex.org/W{i}", "title": t, "publication_year": 2020, "cited_by_count": 3, "abstract_inverted_index": {"hi": [0]}}  # noqa: E731
        ax = [{"id": "A2001.00001", "t": "Second", "y": 2020, "c": 0, "abs": "x"}, {"id": "A2001.00002", "t": "Third", "y": 2020, "c": 0, "abs": "x"}]
        with mock.patch("easyread.xray.sources._json", side_effect=[{"results": [work(100001, "First"), work(100002, "second!")]}, sources.SourceError("429")]) as js, mock.patch("easyread.xray._arxiv", return_value=ax) as ar:
            got = xray.search(["one", "two", "three"], "2024-05-01")
        self.assertEqual([n["t"] for n in got], ["First", "Third", "second!"][:1] + [n["t"] for n in got][1:])
        self.assertEqual(len({starmap.norm(n["t"]) for n in got}), len(got))  # 同一篇兩邊都有：只留一個
        self.assertEqual((js.call_count, ar.call_args[0][1]), (2, "2024-05-01"))  # 一被擋就不再問，改問 arXiv
        with mock.patch("easyread.xray.sources._json", side_effect=sources.SourceError("x")), mock.patch("easyread.xray._arxiv", return_value=[]), self.assertRaises(ValueError):
            xray.search(["one"])


class Field(unittest.TestCase):
    def test_lines(self):
        d = xray.parse_field(json.dumps({"q": "問題", "lines": [{"n": "甲線", "s": "想法", "st": [{"id": "W1", "w": "b"}, {"id": "W2", "w": "a"}, {"id": "W9"}]}, {"n": "太短", "st": [{"id": "W1"}]}, {"n": "乙線", "st": [{"id": "W4"}, {"id": "A2401.00001"}]}], "here": [1, 7], "path": [{"id": "W2", "why": "先"}, {"id": "W2"}, {"id": "W9"}], "open": ["還沒"]}), POOL, same)
        self.assertEqual([[s["id"] for s in ln["st"]] for ln in d["lines"]], [["W2", "W1"], ["W4", "A2401.00001"]])  # 照年份排、太短的線不要
        self.assertEqual((d["here"], [p["id"] for p in d["path"]]), ([1], ["W2"]))
        with self.assertRaises(ValueError):
            xray.parse_field('{"lines": []}', POOL, same)


class Memory(unittest.TestCase):
    SEE = {"stuck": "慢", "key": "先看重點", "now": [{"t": "切圖"}, {"t": "看重點"}], "got": [{"t": "準", "from": 50.0, "to": 51.5, "unit": "%"}], "cost": ["小東西漏掉"]}

    def test_points(self):
        self.assertEqual([p["s"] for p in memo.points(self.SEE)], ["慢", "先看重點", "切圖 → 看重點", "準 50 → 51.5%", "小東西漏掉"])
        self.assertEqual(memo.points({"one": "只有一句"})[0]["s"], "只有一句")

    def test_forgetting(self):
        now = datetime(2026, 12, 29, tzinfo=timezone.utc)
        ago = lambda d: (now - timedelta(days=d)).isoformat()  # noqa: E731
        self.assertEqual((memo.left({}), memo.left({"S": 5, "last": ago(0)}, now), memo.left({"S": 5, "last": ago(5)}, now)), (0.0, 1.0, .9))
        good, bad = memo.next_s({}, 1.0), memo.next_s({}, 0.0)
        self.assertGreater(good, bad)
        d = {"S": 6, "last": ago(20)}
        self.assertGreater(memo.next_s(d, 1.0, now), memo.next_s({**d, "last": ago(1)}, 1.0, now))  # 隔越久還記得，拉得越長
        self.assertLess(memo.next_s(d, 0.1, now), 6)
        self.assertLess(memo.wait(2), memo.wait(20))

    def test_reply(self):
        self.assertEqual(memo.parse('{"got": [0, 2, 9, true], "part": [2, 1], "wrong": "", "say": "好"}', 5, same), {"got": [0, 2], "part": [1], "s": .5, "say": "好", "fix": ""})
        with self.assertRaises(ValueError):
            memo.parse("沒有", 5, same)


class Sky(unittest.TestCase):
    def test_node(self):
        n = starmap.node({"id": "https://openalex.org/W12345", "title": "A <i>B</i>", "publication_year": 2020, "cited_by_count": 7, "doi": "https://doi.org/10.48550/arxiv.2001.00001", "authorships": [{"author": {"display_name": x}} for x in "abcd"], "abstract_inverted_index": {"world": [1], "hello": [0]}})
        self.assertEqual((n["t"], n["arxiv"], n["a"], n["abs"], n["c"]), ("A B", "2001.00001", ["a", "b", "c", "…"], "hello world", 7))
        self.assertIsNone(starmap.node({"id": "x", "title": "y"}))

    def test_find_needs_the_same_title(self):
        hit = {"id": "https://openalex.org/W55555", "title": "Attention is all you need", "publication_year": 2017}
        with mock.patch("easyread.starmap._get", return_value={"results": [{"id": "W1", "title": "Something else entirely here"}, hit]}):
            self.assertEqual(starmap.find({"title_en": "Attention Is All You Need!"})["id"], hit["id"])
            self.assertIsNone(starmap.find({"title_en": "Attention is not all you need in vision"}))
        self.assertIsNone(starmap.find({"title_en": "short"}))


class Radar(unittest.TestCase):
    PAPERS = [{"id": "a", "t": "Active Learning for Object Detection", "abs": "We study active learning with uncertainty. Code at https://github.com/x/y"}, {"id": "b", "t": "Deep Active Learning", "abs": "Active learning selects samples for labeling."}, {"id": "c", "t": "Image Restoration with Diffusion", "abs": "Restoration of rainy images by diffusion priors."}]

    def test_suggest(self):
        got = radar.suggest(self.PAPERS)
        self.assertEqual(got[0], "active learning")
        self.assertFalse(any("github" in x or "https" in x for x in got))

    def test_taste(self):
        s, who = radar.Taste(self.PAPERS).score({"t": "Uncertainty Sampling in Active Learning", "abs": "active learning labeling samples"})
        self.assertIn(who["id"], ("a", "b"))
        self.assertGreater(s, radar.Taste(self.PAPERS).score({"t": "Quantum error correction codes", "abs": "surface codes"})[0])

    def test_feed_and_state(self):
        xml = b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2601.00001v2</id><title>New\n  paper</title><summary> abc </summary><published>2026-01-02T00:00:00Z</published><author><name>A B</name></author><category term="cs.CV"/></entry><entry><id>http://arxiv.org/help</id><title>no</title></entry></feed>'
        got = radar.parse(xml)
        self.assertEqual([(p["id"], p["t"], p["at"], p["c"]) for p in got], [("2601.00001", "New paper", "2026-01-02", ["cs.CV"])])
        with tempfile.TemporaryDirectory() as tmp:
            lib = SimpleNamespace(root=Path(tmp))
            radar.change(lib, {"op": "later", "item": got[0]})
            self.assertEqual([x["id"] for x in radar.load(lib.root)["later"]], ["2601.00001"])
            radar.change(lib, {"op": "skip", "id": "2601.00001"})
            self.assertEqual((radar.load(lib.root)["later"], list(radar.load(lib.root)["gone"])), ([], ["2601.00001"]))
            radar.change(lib, {"op": "undo", "id": "2601.00001"})
            radar.change(lib, {"op": "topics", "topics": [" active  learning ", "active learning", 3], "cats": ["cs.CV", "rm -rf"]})
            st = radar.load(lib.root)
            self.assertEqual((st["gone"], st["topics"], st["cats"]), ({}, ["active learning"], ["cs.CV"]))
            with self.assertRaises(ValueError):
                radar.change(lib, {"op": "skip", "id": "../x"})
        self.assertEqual(radar.query(["a b", 'x"y'], ["cs.CV", "bad cat"]), '(abs:"a b" OR abs:"x y") AND (cat:cs.CV)')


if __name__ == "__main__":
    unittest.main()
