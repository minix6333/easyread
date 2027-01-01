"""桌面精靈的後端（sprite.py）、單字卡（words.py）、音標（voice/phonetic.py）。"""
import base64
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import cards, config, sprite, words
from easyread.voice import phonetic

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 40).decode()


class Lib:
    def __init__(self, root):
        self.root = Path(root)

    def all(self):
        return []


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.object(config, "HOME", Path(self.tmp.name) / "home")
        p.start()
        self.addCleanup(p.stop)
        (Path(self.tmp.name) / "home").mkdir()
        self.lib = Lib(Path(self.tmp.name) / "lib")


class Direction(Base):
    def test_target(self):
        with mock.patch.object(config, "load", return_value={"target": "zh-TW"}):
            self.assertEqual(sprite.target("The model converges quickly."), "zh-TW")
            self.assertEqual(sprite.target("這個模型收斂得很快"), "en")
            self.assertEqual(sprite.target("這個 transformer 模型的 attention 很快"), "en")
            self.assertEqual(sprite.target("The word 收斂 means converge"), "zh-TW")
            self.assertEqual(sprite.target("x", "ja"), "ja")
            self.assertEqual(sprite.target("x", "xx"), "zh-TW")
            self.assertEqual(sprite.target("你好", "", "write"), "en")

    def test_every_mode_makes_a_prompt(self):
        for mode in [*sprite.ASK, "custom"]:
            s = sprite.prompt({"mode": mode, "text": "hello there", "ask": "怎麼念", "want": "改成推文"}, "zh-TW")
            for left in ("{to}", "{lang}", "{ask}", "{ctx}"):
                self.assertNotIn(left, s, mode)
            self.assertIn("hello there", s)

    def test_follow_up_keeps_what_was_said(self):
        s = sprite.prompt({"mode": "ask", "text": "t", "ask": "再短一點", "turns": [{"q": "翻譯", "a": "譯文一"}, "bad"]}, "zh-TW")
        self.assertIn("譯文一", s)
        self.assertIn("再短一點", s)


class Bad(Base):
    def test_rejects(self):
        for body in ({"mode": "nope", "text": "a"}, {"mode": "translate", "text": " "}, {"mode": "word", "text": "a", "image": PNG}, {"mode": "custom", "text": "a"}):
            with self.assertRaises(ValueError):
                sprite.handle(None, body)
        for data in ("", "data:text/html;base64,AAAA", "data:image/png;base64,!!", "file:///etc/passwd"):
            with self.assertRaises(ValueError):
                sprite.shot(data)

    def test_shot_is_kept_once(self):
        self.assertEqual(sprite.shot(PNG), sprite.shot(PNG))

    def test_own_picture(self):
        with self.assertRaises(ValueError):
            sprite.set_char(b"<svg/>", "image/svg+xml")
        sprite.set_char(b"1", "image/png")
        sprite.set_char(b"2", "image/gif")
        self.assertEqual(sprite.char_path().name, "char.gif")
        self.assertEqual(len(list(sprite.home().glob("char.*"))), 1)


class History(Base):
    def test_same_thing_once_newest_first(self):
        sprite.remember({"mode": "translate", "text": "a"}, "1")
        sprite.remember({"mode": "word", "text": "b"}, "2")
        hid = sprite.remember({"mode": "translate", "text": "a"}, "3")
        self.assertEqual([x["a"] for x in sprite.history()], ["3", "2"])
        self.assertEqual([x["a"] for x in sprite.forget(hid)], ["2"])
        self.assertEqual(sprite.forget(), [])

    def test_limit(self):
        for i in range(sprite.KEEP + 20):
            sprite.remember({"mode": "ask", "text": str(i)}, "x")
        self.assertEqual(len(sprite.history()), sprite.KEEP)


class Words(Base):
    def test_same_word_is_one_card_and_keeps_progress(self):
        c = words.add(self.lib.root, "Converge", "收斂")
        words.change(self.lib.root, {"op": "review", "id": c["id"], "srs": {"due": "2099-01-01T00:00:00Z", "s": 3, "d": 5, "reps": 1, "state": "review"}})
        words.add(self.lib.root, " converge ", "收斂；匯聚")
        got = words.items(self.lib.root)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["a"], "收斂；匯聚")
        self.assertEqual(got[0]["srs"]["reps"], 1)
        self.assertEqual(words.due(self.lib.root), [])

    def test_reviewed_together_with_documents(self):
        words.add(self.lib.root, "ablation", "消融")
        o = cards.overview(self.lib)
        self.assertEqual((o["cards"], o["due"], o["docs"][0]["id"]), (1, 1, "words"))
        q = cards.queue(self.lib)
        self.assertEqual(q[0]["pid"], "words")
        self.assertEqual(cards.queue(self.lib, {"abc"}), [])

    def test_delete_then_add_again_starts_over(self):
        c = words.add(self.lib.root, "x-ray", "X 光")
        words.change(self.lib.root, {"op": "delete", "id": c["id"]})
        self.assertEqual(words.items(self.lib.root), [])
        self.assertNotIn("srs", words.add(self.lib.root, "x-ray", "X 光"))

    def test_bad_ids(self):
        for cid in ("../../etc", "w1", ""):
            with self.assertRaises(ValueError):
                words.change(self.lib.root, {"op": "delete", "id": cid})


class Phonetic(unittest.TestCase):
    def test_looks_like_a_dictionary(self):
        want = {"converge": "kənˋvɝdʒ", "attention": "əˋtɛntʃən", "through": "θru", "latency": "ˋletənsi", "algorithm": "ˋælgəˏrɪðəm", "explicitly": "ɪkˋsplɪsətli", "world": "wɝld", "anxiety": "æŋˋzaɪəti"}
        for w, kk in want.items():
            self.assertEqual(phonetic.write(w), kk, w)
        self.assertEqual(phonetic.write("converge", "ipa"), "kənˈvɝdʒ")

    def test_nothing_to_say(self):
        self.assertEqual(phonetic.write("收斂"), "")
        self.assertEqual(phonetic.write(""), "")


if __name__ == "__main__":
    unittest.main()
