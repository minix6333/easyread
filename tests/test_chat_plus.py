"""問 AI 的新功能：接著可以問的三題、改問題重問、同一題的另一個回答、畫線顏色的意思。"""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import library, chat, chat_store  # noqa: F401  library 先載
from easyread.store import Workspace


class ChatPlus(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name) / "p1"
        root.mkdir()
        (root / "paper.json").write_text('{"meta": {"title_en": "T"}, "blocks": []}', encoding="utf-8")
        self.ws = Workspace(root)

    def ask(self, tid, q, a, **kw):
        return chat_store.append(self.ws, tid, {"content": q}, a, "m", "M", **kw)

    def test_next_line_is_taken_out(self):
        self.assertEqual(chat.split_next("回答\n\n@@next 為什麼？｜1. 怎麼算｜**差在哪**｜第四個"), ("回答", ["為什麼？", "怎麼算", "差在哪"]))
        self.assertEqual(chat.split_next("沒有那一行"), ("沒有那一行", []))
        self.assertEqual(chat.split_next("回答\n```\n@@next a1|b2\n```")[0], "回答")

    def test_cut_keeps_the_old_branch(self):
        for i in range(3):
            self.ask("t1", f"q{i}", f"a{i}")
        chat_store.cut(self.ws, "t1", 2)
        ts = chat_store.threads(self.ws)
        self.assertEqual([m["content"] for m in chat_store.get(self.ws, "t1")["messages"]], ["q0", "a0"])
        old = next(t for t in ts if t["id"] != "t1")
        self.assertEqual(len(old["messages"]), 6)
        self.assertTrue(old["title"].startswith("↩"))
        chat_store.cut(self.ws, "t1", 0)  # 後面沒有別的：不用另存
        self.assertEqual(len(chat_store.threads(self.ws)), 2)
        with self.assertRaises(KeyError):
            chat_store.cut(self.ws, "t1", 5)

    def test_second_answer(self):
        m = self.ask("t1", "q", "第一個", nexts=["接著問"])
        self.assertEqual(m["next"], ["接著問"])
        chat_store.alt(self.ws, "t1", m["id"], {"alt": {"model": "B", "content": "第二個"}})
        chat_store.alt(self.ws, "t1", m["id"], {"use": 0})
        now = chat_store.get(self.ws, "t1")["messages"][1]
        self.assertEqual((now["content"], now["model"], now["alts"][0]["content"]), ("第二個", "B", "第一個"))
        chat_store.alt(self.ws, "t1", m["id"], {"drop": 0})
        self.assertNotIn("alts", chat_store.get(self.ws, "t1")["messages"][1])

    def test_colour_meanings_reach_the_prompt(self):
        with mock.patch("easyread.prefs.load", lambda: {"ui": {"hl_names": {"blue": "定義", "green": " "}}}):
            self.assertEqual(chat.color_names(), {"blue": "定義"})
            self.ws.update("reader", lambda d: d.setdefault("notes", {}).update({"n1": {"id": "n1", "kind": "highlight", "color": "blue", "quote": "cluster", "page": 1}, "n2": {"id": "n2", "kind": "highlight", "color": "yellow", "quote": "other", "page": 1}}))
            text = chat._marks(self.ws)
            self.assertIn("定義", text)
            p = chat.prompt(self.ws, [{"role": "user", "content": "我標定義的那些彼此有什麼關係？"}], None, "", "codex")
            self.assertIn("cluster", p)
            self.assertNotIn("other", p)

    def test_suggest_only_when_asked(self):
        q = [{"role": "user", "content": "這頁在講什麼"}]
        self.assertIn("@@next", chat.prompt(self.ws, q, None, "", "codex", suggest=True))
        self.assertNotIn("@@next", chat.prompt(self.ws, q, None, "", "codex"))


if __name__ == "__main__":
    unittest.main()
