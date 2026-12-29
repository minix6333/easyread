"""AI 導讀、重點句、心智圖（insight.py）：分段、收 JSON、接著做、只留真的在原文裡的句子。"""
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from easyread import library, insight  # noqa: F401  library 先載：store 和 config 互相 import


class FakeWs:
    id = "x"

    def __init__(self, root):
        self.root = Path(root)

    def load(self, name):
        return {"meta": {"title_en": "Test", "target": "zh-TW"}} if name == "paper" else {}


PAGES = ["Introduction. We propose a new cluster-\ning method for large data.", "The learning rate must be small enough. Otherwise it diverges.", "", "Table 3 shows 82.3% accuracy on the ﬁnal test set."] + ["Filler page text number that is long enough to be read by the model."] * 30


class Insight(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ws = FakeWs(self.tmp.name)
        self.asked = []
        for name, value in (("docmap.page_texts", lambda ws: PAGES), ("docmap.outline", lambda ws: "outline"), ("docmap.full_text", lambda ws, b=0: "\n".join(PAGES)), ("docmap.size", lambda ws: 5000),
                            ("docmap.nearby", lambda *a, **k: "near"), ("preread.text", lambda ws, b=0: ""), ("_engine", lambda body: ({"engine": "codex"}, {"name": "M"})), ("chat_models.label", lambda m: "M"), ("chat.stream", self.stream)):
            p = mock.patch("easyread.insight." + name, value)
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)
        self.answer = lambda t: "[]"

    def stream(self, ecfg, text, cwd, cancel, live=None):
        self.asked.append(text)
        yield self.answer(text)

    def go(self, kind, **body):
        out = []
        insight.run(self.ws, kind, body, threading.Event(), out.append)
        return out

    def test_chunks(self):
        c = insight.chunks(["x" * 100] * 60, list(range(1, 61)))
        self.assertEqual([len(x) for x in c], [24, 24, 12])
        self.assertEqual(insight.chunks(["x"] * 9, [1, 2, 5, 6]), [[1, 2], [5, 6]])
        self.assertGreater(len(insight.chunks(["x" * 9000] * 12, list(range(1, 13)))), 2)

    def test_guide_streams_and_resumes(self):
        def answer(t):
            if '"parts"' in t:
                return '好的：{"one": "一句話", "pre": ["機率"], "parts": [{"t": "開頭", "a": 1, "b": 3, "s": "…"}, {"t": "後面", "a": 6, "b": 20, "s": "…"}]}'
            import re
            nums = [int(x) for x in re.findall(r"\[第 (\d+) 頁\]", t)]
            return "```json\n" + json.dumps([{"p": n, "t": f"標題{n}", "s": "講 $\\theta$ 的一頁", "k": "admin" if n == 1 else "怪", "q": "為什麼？", "m": "記住"} for n in nums if n != 30], ensure_ascii=False) + "\n```"
        self.answer = answer
        ev = self.go("guide", page=2)
        self.assertEqual(ev[0]["total"], 3)
        data = ev[-1]["data"]
        self.assertTrue(ev[-1]["done"])
        self.assertEqual(len(data["pages"]), 33)
        self.assertEqual(data["pages"][0]["q"], "")          # 封面不出題
        self.assertEqual(data["pages"][1]["k"], "idea")      # 不認得的種類當成觀念
        self.assertEqual([(p["a"], p["b"]) for p in data["parts"]], [(1, 5), (6, 34)])  # 中間漏的、最後沒蓋到的頁都補上
        self.assertEqual(insight.load(self.ws, "guide")["one"], "一句話")
        self.asked.clear()
        ev = self.go("guide")  # 接著做：只問沒做成的第 30 頁
        self.assertEqual(ev[0]["total"], 1)
        self.assertIn("第 30–30 頁", self.asked[0])

    def test_skim_keeps_only_real_quotes(self):
        self.answer = lambda t: json.dumps([
            {"p": 1, "q": "We propose a new clustering method", "k": "idea", "w": 3}, {"p": 1, "q": "We propose a new clustering method", "k": "idea", "w": 3},
            {"p": 1, "q": "The learning rate must be small enough.", "k": "care", "w": 9}, {"p": 4, "q": "82.3% accuracy on the final test set", "k": "res", "w": "2"},
            {"p": 2, "q": "這句是 AI 自己編的，原文沒有", "k": "idea"}])
        items = self.go("skim")[-1]["data"]["items"]
        self.assertEqual([(x["p"], x["k"], x["w"]) for x in items], [(1, "idea", 3), (2, "care", 3), (4, "res", 2)])
        self.assertEqual(len({x["id"] for x in items}), 3)
        self.asked.clear()
        self.assertTrue(self.go("skim")[-1]["done"])
        self.assertEqual(self.asked, [])  # 都看過了：不再花額度

    def test_map_and_grow(self):
        self.answer = lambda t: '[{"t": "細節", "p": 2}, {"t": "已有"}]' if "新增下層節點" in t else '{"t": "主題", "c": [{"t": "A", "p": 1, "s": "是什麼", "c": [{"t": "已有"}]}, {"t": "B", "p": 999}]}'
        root = self.go("map")[-1]["data"]["root"]
        self.assertEqual(root["c"][0]["p"], 1)
        self.assertNotIn("p", root["c"][1])
        ev = self.go("map", op="grow", path=["主題", "A"])
        self.assertEqual([c["t"] for c in ev[-1]["data"]["root"]["c"][0]["c"]], ["已有", "細節"])
        with self.assertRaises(ValueError):
            self.go("map", op="grow", path=["主題", "沒有這個"])

    def test_gist(self):
        blocks = [{"id": "h", "type": "heading", "zh": "標題"}] + [{"id": f"p{i}", "type": "para", "zh": "這一段很長" * 20} for i in range(40)] + [{"id": "s", "type": "para", "zh": "短"}]
        self.ws.load = lambda name: {"meta": {"title_en": "T", "target": "zh-TW"}, "blocks": blocks} if name == "paper" else {}
        self.answer = lambda t: json.dumps({k: "一句話" for k in __import__("re").findall(r"\[(\w+)\] ", t) if k != "p3"} | {"沒有": "x"})
        ev = self.go("gist")
        self.assertEqual(ev[0]["total"], 2)
        self.assertEqual(len(ev[-1]["data"]["items"]), 39)
        self.asked.clear()
        self.assertEqual(self.go("gist")[0]["total"], 1)  # 接著做：只剩沒寫到的 p3
        self.assertIn("[p3]", self.asked[0])

    def test_failure_is_reported(self):
        self.answer = lambda t: "我沒辦法回答"
        with self.assertRaises(ValueError):
            self.go("guide")
        self.assertEqual(insight.forget(self.ws, "guide"), {})


if __name__ == "__main__":
    unittest.main()
