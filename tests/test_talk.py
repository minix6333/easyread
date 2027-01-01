"""講稿（talk.py）：模型一行一個送來的怎麼疊成一份、存檔不互相蓋掉、校對只改沒被讀者動過的句子、提問和討論存在哪裡。"""
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from easyread import engines, library, talk, talk_prompts  # noqa: F401  library 先載
from easyread.store import Workspace

EN = [
    {"one": "用分佈表示邊框", "ex": "一張貓的照片", "type": "method"},
    {"part": "What this paper shows", "zh": "這篇做到什麼", "ask": "這篇在做什麼", "sec": 60, "pages": [1, 99], "cue": ["box", "distribution"]},
    {"say": "This paper is about **finding** objects. / It predicts a distribution, not a point.", "zh": "這篇在找物件。它預測分佈，不是一個點。", "src": "paper", "page": 1, "tip": "開頭直接講主題"},
    {"say": "They think this helps with blurry edges.", "zh": "他們認為這對模糊的邊緣有幫助。", "src": "authors", "page": 99},
    {"next": "So that's the idea. Now let's see how it works.", "zh": "想法就是這樣，接著看怎麼做。"},
    {"part": "How it works", "zh": "怎麼做", "ask": "怎麼做出來的", "sec": 120, "pages": [2], "cut": True},
    {"say": "Let's look at **Figure 2**.", "zh": "來看圖二。", "src": "paper", "fig": "Figure 2", "at": [500, 0, 1000, 500]},
    {"say": "I'm not fully convinced by this comparison.", "zh": "我沒有完全被這個比較說服。", "src": "me"},
    {"word": "ablation", "ipa": "/əˈbleɪʃən/", "say": "a-BLAY-shun", "zh": "消融"},
]
FIGS = [{"page": 2, "rect": [.1, .1, .9, .5], "kind": "figure", "label": "Figure 2", "text": "Figure 2: Overview"}]


def pieces(rows, size=37):
    s = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows)
    return [s[i:i + size] for i in range(0, len(s), size)]


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        root = Path(self.dir.name) / "abcdef123456"
        root.mkdir()
        (root / "paper.json").write_text(json.dumps({"meta": {"title_en": "D-FINE", "target": "zh-TW", "page_count": 9}, "blocks": []}), encoding="utf-8")
        self.ws, self.sent, self.asked, self.shown = Workspace(root), [], [], []
        for name, to in {"docmap.page_texts": lambda ws: ["x" * 200] * 9, "docmap.full_text": lambda ws, n: "全文", "docmap.pages_block": lambda ws, p, n=0: "那幾頁", "gallery.items": lambda ws: [dict(g) for g in FIGS], "pictures": lambda ws, figs: [(g, Path(f"/pic/{g['code']}.jpg")) for g in figs]}.items():
            p = mock.patch("easyread.talk." + name, to)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch("easyread.talk.aistream.engine", lambda mid=None, effort="low": ({"engine": "claude", "id": mid}, {"id": mid or "a", "engine": "claude", "label": "M-" + str(mid or "a")}))
        p.start()
        self.addCleanup(p.stop)

    def reply(self, *answers):
        """接下來每問一次，照順序回一份（字串、一片一片的清單，或丟出錯誤）。"""
        left = list(answers)

        def stream(ecfg, text, *a, **k):
            self.asked.append(text)
            self.shown.append([Path(x).stem for x in k.get("images") or []])
            got = left.pop(0)
            for x in got if isinstance(got, list) else [got]:
                if isinstance(x, Exception):
                    raise x
                yield x
        p = mock.patch("easyread.talk.chat.stream", stream)
        p.start()
        self.addCleanup(p.stop)

    def run_(self, fn, **body):
        self.sent.clear()
        fn(self.ws, body, threading.Event(), self.sent.append)
        return self.sent[-1].get("data")

    def made(self):
        self.reply(pieces(EN))
        return self.run_(talk.make, lang="en", min=10, read=False)


class Make(Base):
    def test_builds_while_it_writes(self):
        t = self.made()
        self.assertEqual([p["t"] for p in t["parts"]], ["What this paper shows", "How it works"])
        a, b = t["parts"]
        self.assertEqual((a["z"], a["pages"], a["cue"], a["next"]["z"]), ("這篇做到什麼", [1], ["box", "distribution"], "想法就是這樣，接著看怎麼做。"))
        self.assertEqual([x["src"] for x in a["lines"] + b["lines"]], ["paper", "authors", "paper", "me"])
        self.assertEqual((a["lines"][0]["page"], a["lines"][1].get("page")), (1, None))  # 沒有的頁碼不寫
        self.assertEqual(b["lines"][0]["fig"], {"p": 2, "r": [.1, .1, .9, .5], "l": "Figure 2", "b": [.5, .1, .9, .3]})  # 講的是圖的右上角：換成頁面上的位置
        self.assertEqual(self.shown[-1], ["Figure 2"])  # 圖真的附給模型看
        self.assertEqual(b["lines"][0]["page"], 2)  # 沒寫頁碼：圖在哪一頁就是哪一頁
        self.assertTrue(b["cut"])
        self.assertEqual((t["kind"], t["ex"], t["words"][0]["say"]), ("method", "一張貓的照片", "a-BLAY-shun"))
        kinds = [next(iter(x)) for x in self.sent]
        self.assertEqual(kinds[:4], ["step", "step", "meta", "part"])  # 一邊寫一邊送
        self.assertEqual(talk.view(self.ws)["talks"][0]["id"], t["id"])

    def test_seconds_follow_the_real_length(self):
        t = self.made()
        self.assertLessEqual(sum(p["sec"] for p in t["parts"]), 600)
        self.assertGreater(t["parts"][0]["sec"], t["parts"][1]["sec"])  # 模型說第二段比較久，實際上第一段字比較多

    def test_accepts_an_array_and_pretty_printing(self):
        rows = json.dumps([{"part": "問題", "ask": "x", "sec": 30}, {"say": "現在的做法要 $\\theta$ 才行。"}, {"part": "方法", "sec": 30}, {"say": "他們改了這一塊。"}], ensure_ascii=False, indent=2)
        self.reply(["好的，以下是講稿：\n```json\n", rows, "\n```"])
        t = self.run_(talk.make, lang="zh", min=5)
        self.assertEqual([len(p["lines"]) for p in t["parts"]], [1, 1])
        self.assertIn("\\theta", t["parts"][0]["lines"][0]["t"])
        self.assertNotIn("z", t["parts"][0]["lines"][0])

    def test_keeps_what_was_written_when_the_line_drops(self):
        self.reply(pieces(EN) + [engines.EngineError("斷線")])
        self.assertTrue(self.run_(talk.make, lang="en", min=10)["partial"])
        self.reply([json.dumps(EN[0]), engines.EngineError("沒登入")])
        with self.assertRaises(engines.EngineError):
            self.run_(talk.make, lang="en", min=10)
        self.assertEqual(len(talk.view(self.ws)["talks"]), 1)

    def test_prompt_has_the_right_rules(self):
        d = talk.Doc(self.ws)
        FIGS = talk._figures(self.ws)
        en, zh = talk.make_prompt(d, {"lang": "en", "min": 20, "kind": "survey", "extra": "著重第三節"}, FIGS), talk.make_prompt(d, {"lang": "zh", "min": 20, "read": True}, [])
        self.assertIn("Never more than 24 words", en)
        self.assertIn("著重第三節", en)
        self.assertIn("Figure 2：p.2 Figure 2: Overview", en)
        self.assertNotIn('"at"', en)  # 沒附圖：不叫它指位置
        self.assertIn('"at"', talk.make_prompt(d, {"lang": "zh", "min": 20}, FIGS, [(FIGS[0], None)]))
        self.assertIn("附上的圖片依序是：Figure 2", talk.make_prompt(d, {"lang": "zh", "min": 20}, FIGS, [(FIGS[0], None)]))
        self.assertNotIn("theory", en.split("【時間分配】")[1].split("【英文怎麼講】")[0])  # 指定了類型：只給那一種
        self.assertIn("已經讀過", zh)
        self.assertIn("[theory]", zh)
        self.assertNotRegex(en + zh, r"\{[a-z_]+\}")  # 沒有忘記填的格子


class Keep(Base):
    def test_save_does_not_overwrite_someone_else(self):
        t = self.made()
        t["parts"][0]["lines"][0]["t"] = "改過"
        ok = talk.save(self.ws, {"id": t["id"], "base": t["updated"], "talk": {"parts": t["parts"]}})
        self.assertEqual(ok["talk"]["parts"][0]["lines"][0]["t"], "改過")
        again = talk.save(self.ws, {"id": t["id"], "base": "2020-01-01T00:00:00+00:00", "talk": {"parts": t["parts"][:1]}})
        self.assertTrue(again["conflict"])
        self.assertEqual(len(talk.get(self.ws, t["id"])["parts"]), 2)

    def test_delete_leaves_a_mark_and_restore_brings_it_back(self):
        t = self.made()
        self.assertEqual(talk.delete(self.ws, t["id"])["talks"], [])
        raw = json.loads((self.ws.root / "talk.json").read_text(encoding="utf-8"))["talks"]
        self.assertEqual([(x["id"], x["deleted"]) for x in raw], [(t["id"], True)])
        back = talk.restore(self.ws, t)["talks"]
        self.assertEqual((back[0]["id"], len(back[0]["parts"]), back[0]["words"][0]["w"]), (t["id"], 2, "ablation"))
        self.assertEqual(len(json.loads((self.ws.root / "talk.json").read_text(encoding="utf-8"))["talks"]), 1)

    def test_long_lines_and_empty_titles_are_kept(self):
        t = self.made()
        long = " ".join(["word"] * 900)
        t["parts"][0]["lines"][0].update(t=long, z="字" * 3000)
        t["parts"][0]["next"]["t"] = long
        t["parts"][1]["t"] = ""
        t["parts"][1]["lines"] = [{"id": f"l{i:05d}", "t": f"Line {i}."} for i in range(130)]
        got = talk.save(self.ws, {"id": t["id"], "base": t["updated"], "talk": {"parts": t["parts"]}})["talk"]
        self.assertEqual((got["parts"][0]["lines"][0]["t"], len(got["parts"][0]["lines"][0]["z"]), got["parts"][0]["next"]["t"]), (long, 3000, long))
        self.assertEqual((len(got["parts"]), len(got["parts"][1]["lines"])), (2, 130))
        self.assertTrue(got["parts"][1]["t"])
        self.assertEqual(len(talk.restore(self.ws, got)["talks"][0]["parts"][1]["lines"]), 130)

    def test_bad_input(self):
        t = self.made()
        out = talk.save(self.ws, {"id": t["id"], "talk": {"parts": [{"t": "段", "lines": [{"t": ""}, "no", {"t": "x", "src": "??", "page": -3, "fig": {"p": 1, "r": [.5, 0, .2, 1]}}], "pages": "x", "sec": "abc"}]}})["talk"]["parts"][0]
        self.assertEqual((len(out["lines"]), out["lines"][0]["src"], out["sec"], out["pages"]), (1, "paper", 60, []))
        self.assertNotIn("fig", out["lines"][0])
        with self.assertRaises(ValueError):
            talk.save(self.ws, {"id": "nope", "talk": {}})


class Check(Base):
    def test_only_changes_lines_the_reader_left_alone(self):
        t = self.made()
        first, second = t["parts"][0]["lines"]
        fixes = [{"n": 1, "t": "This paper is about **finding** objects. / It predicts a distribution instead of a point.", "zh": "新的中文", "kind": "en", "why": "更自然"}, {"n": 2, "t": "They argue that this helps with blurry edges.", "zh": "y", "kind": "fact", "why": "x"},
                 {"n": 3, "t": EN[4]["next"], "why": "沒有改"}, {"n": 77, "t": "沒有這一句"}]
        real = talk._change

        def meanwhile(ws, tid, fn):  # 校對的時候讀者改了第二句
            def both(cur):
                cur["parts"][0]["lines"][1]["t"] = "Edited by me."
                fn(cur)
            return real(ws, tid, both)
        self.reply(json.dumps(fixes, ensure_ascii=False))
        with mock.patch("easyread.talk.other", lambda m: "b"), mock.patch("easyread.talk._change", meanwhile):
            got = self.run_(talk.check, id=t["id"], model="a")
        a, b = got["parts"][0]["lines"]
        self.assertIn("instead of a point", a["t"])
        self.assertEqual(self.shown[-1], ["Figure 2"])  # 校對也看得到圖
        self.assertEqual((a["z"], b["t"]), ("新的中文", "Edited by me."))
        self.assertEqual([(f["id"], f["was"], f["was_z"]) for f in got["fixes"]], [(first["id"], first["t"], first["z"])])
        self.assertEqual((got["checked"]["n"], got["checked"]["model"]), (1, "M-b"))  # 另一家的模型校對
        self.assertNotEqual(second["t"], b["t"])

    def test_falls_back_to_the_same_model(self):
        t = self.made()
        self.reply([engines.EngineError("沒登入")], "[]")
        with mock.patch("easyread.talk.other", lambda m: "b"):
            got = self.run_(talk.check, id=t["id"], model="a")
        self.assertEqual((got["checked"]["model"], got["checked"]["n"]), ("M-a", 0))

    def test_only_a_few_lines_gives_advice_without_saving(self):
        t = self.made()
        x = t["parts"][0]["lines"][1]
        self.reply(json.dumps([{"n": 1, "t": "They argue that this helps.", "zh": "z", "why": "w"}]))
        got = self.run_(talk.check, id=t["id"], model="a", only=[x["id"]], same=True)
        self.assertEqual([(f["id"], f["t"]) for f in got["fixes"]], [(x["id"], "They argue that this helps.")])
        cur = talk.get(self.ws, t["id"])
        self.assertEqual((cur["parts"][0]["lines"][1]["t"], cur["updated"]), (x["t"], t["updated"]))
        self.assertTrue(self.asked[-1].endswith("那幾頁"))  # 一句話只帶那一頁，不用把整篇再讀一遍
        self.assertEqual(self.run_(talk.check, id=t["id"], only=["l000000"])["fixes"], [])

    def test_transition_can_be_fixed_too(self):
        t = self.made()
        self.reply(json.dumps([{"n": 3, "t": "That's the idea. Now let's see how it works.", "zh": "想法就這樣。"}]))
        with mock.patch("easyread.talk.other", lambda m: None):
            got = self.run_(talk.check, id=t["id"], model="a")
        self.assertEqual(got["parts"][0]["next"]["t"], "That's the idea. Now let's see how it works.")

    def test_page_marks_are_not_copied_into_the_line(self):
        t = self.made()
        self.reply(json.dumps([{"n": 1, "t": "This paper finds objects. [p.3]"}, {"n": 2, "t": "They think this helps (see Table 2). [pp.10–11]"}]))
        with mock.patch("easyread.talk.other", lambda m: None):
            got = self.run_(talk.check, id=t["id"], model="a")
        self.assertEqual([x["t"] for x in got["parts"][0]["lines"]], ["This paper finds objects.", "They think this helps (see Table 2)."])


class Talk(Base):
    def test_edit_returns_lines_without_saving(self):
        t = self.made()
        x = t["parts"][0]["lines"][1]
        self.reply('{"say": "This helps when an edge is **blurry**.", "zh": "邊緣模糊的時候有幫助。", "src": "authors"}')
        got = self.run_(talk.edit, id=t["id"], lines=[x["id"]], how="simple", model="a")
        self.assertEqual(got["lines"][0]["z"], "邊緣模糊的時候有幫助。")
        self.assertIn("1-2", self.asked[-1])
        self.assertEqual(self.shown[-1], [])  # 這一句沒有在看圖
        self.reply('{"say": "On the left, / we have the **input**.", "zh": "左邊是輸入。"}')
        self.run_(talk.edit, id=t["id"], lines=[t["parts"][1]["lines"][0]["id"]], how="figure", model="a")
        self.assertEqual(self.shown[-1], ["Figure 2"])
        self.assertEqual(talk.get(self.ws, t["id"])["parts"][0]["lines"][1]["t"], x["t"])
        with self.assertRaises(ValueError):
            self.run_(talk.edit, id=t["id"], lines=["l000"], how="simple")

    def test_ask_keeps_the_answer_and_the_line_numbers(self):
        t = self.made()
        self.reply(["可以先回到例子。\n```script\n@after 1-2\n", "Let's go back to our example.\n= 回到例子。\n```"])
        row = self.run_(talk.ask, id=t["id"], q="怎麼接？", lines=[t["parts"][0]["lines"][1]["id"]])
        self.assertEqual(row["map"], {"1-2": t["parts"][0]["lines"][1]["id"]})
        self.assertIn("[1-2] They think", self.asked[-1])
        self.assertEqual("".join(x["t"] for x in self.sent if "t" in x), row["a"])
        cur = talk.get(self.ws, t["id"])
        self.assertEqual((cur["chat"][0]["q"], cur["updated"]), ("怎麼接？", t["updated"]))  # 討論不算改講稿：頁面手上那份還能存
        self.reply("[2-1] Look at Figure 2 first.")  # 沒照格式、直接寫代號：那張卡也要找得到是哪一句
        self.assertEqual(self.run_(talk.ask, id=t["id"], q="直接改")["map"], {"2-1": t["parts"][1]["lines"][0]["id"]})
        self.reply("好")
        self.run_(talk.ask, id=t["id"], q="再來")
        self.assertIn("怎麼接？", self.asked[-1])
        self.assertEqual(len(talk.forget(self.ws, {"id": t["id"], "msg": row["id"]})["talk"]["chat"]), 2)

    def test_quiz_and_judge(self):
        t = self.made()
        rows = [{"q": "Why **these** baselines?", "q_zh": "為什麼跟這幾個比？", "kind": "fair", "why": "公不公平", "page": 5, "short": "They are common.", "short_zh": "常見。", "full": "They are common. See Table 1.", "full_zh": "見表一。", "unsure": "I'd have to check.", "unsure_zh": "要查。"}, {"q": "沒有答案"}, {"q": "Why?", "kind": "??", "page": 500, "short": "x"}]
        self.reply(pieces(rows))
        qs = self.run_(talk.quiz, id=t["id"], n=8)
        self.assertEqual([(q["q"], q["kind"], q.get("page"), len(q["a"])) for q in qs], [("Why these baselines?", "fair", 5, 3), ("Why?", "", None, 1)])
        self.reply(json.dumps({"score": 60, "good": "有回答", "miss": "沒有指出表", "better": "See Table 1.", "better_zh": "見表一。", "fix": [{"from": "common used", "to": "commonly used", "why": "副詞"}], "next": "Is that fair?", "next_zh": "公平嗎"}))
        got = self.run_(talk.judge, id=t["id"], q=qs[0]["id"], text="They are common used.")
        self.assertEqual((got["score"], got["fix"][0]["to"], got["next_z"]), (60, "commonly used", "公平嗎"))
        self.assertEqual(talk.get(self.ws, t["id"])["quiz"][0]["mine"]["text"], "They are common used.")
        self.reply(pieces(rows[:1]))
        self.assertEqual(len(self.run_(talk.quiz, id=t["id"], more=True)), 3)  # 再出幾題：接在後面
        self.assertIn("已經問過", self.asked[-1])
        self.reply(['{"q": "What about a 7" screen?", "short": "It ', 'works."}'])  # 只有一題，而且引號壞了：照樣收
        self.assertEqual(self.run_(talk.quiz, id=t["id"])[0]["q"], 'What about a 7" screen?')

    def test_word(self):
        self.reply('{"w": "ablation", "ipa": "/əˈbleɪʃən/", "say": "a-BLAY-shun", "zh": "消融", "ex": "The ablation shows it.", "ex_zh": "消融顯示。", "note": ""}')
        self.assertEqual(self.run_(talk.look, w="ablation", s="The **ablation** / shows it.")["z"], "消融")
        self.assertIn("The ablation shows it.", self.asked[-1])


class Pure(unittest.TestCase):
    def test_plain(self):
        self.assertEqual(talk.plain("Let's look at **Figure 1**. / The x-axis is **data**, / and"), "Let's look at Figure 1. The x-axis is data, and")
        self.assertEqual(talk.plain("a/b 和 1/2"), "a/b 和 1/2")  # 不是停頓的斜線不動

    def test_objects(self):
        got = list(talk.objects('x {"a": "}{"} [ {"b": {"c": 1}}, {"d'))
        self.assertEqual([o for o, _ in got], [{"a": "}{"}, {"b": {"c": 1}}])
        end = got[0][1]
        self.assertEqual([o for o, _ in talk.objects('x {"a": "}{"} [ {"b": {"c": 1}}', end)], [{"b": {"c": 1}}])  # 從上次停的地方接著看

    def test_length(self):
        self.assertEqual(talk.speak_len("這一塊是 MLP。"), 6)

    def test_one_broken_quote_does_not_lose_the_rest(self):
        rows = ['{"say": "One.", "zh": "一"}', '{"say": "It runs on a 13" laptop.", "zh": "在 13 吋筆電上跑", "page": 4}', '{"say": "Two.", "zh": "二"}', '{"say": "They call it the "best" one, $\\frac{a}{b}$.", "zh": "他們叫它"最好的""}', '{"say": "Three."}', '{"say": "The last 7" one."}']
        got = [o for o, _ in talk.objects("\n".join(rows), last=True)]
        self.assertEqual([o["say"] for o in got], ["One.", 'It runs on a 13" laptop.', "Two.", 'They call it the "best" one, $\\frac{a}{b}$.', "Three.", 'The last 7" one.'])
        self.assertEqual((got[1]["zh"], got[1]["page"], got[3]["zh"]), ("在 13 吋筆電上跑", 4, '他們叫它"最好的"'))
        text, at, seen = "\n".join(rows), 0, []  # 一小片一小片送來也一樣
        for n in range(1, len(text) + 1):
            for o, end in talk.objects(text[:n], at):
                at = end
                seen.append(o["say"])
        seen += [o["say"] for o, _ in talk.objects(text, at, last=True)]
        self.assertEqual(seen, [o["say"] for o in got])
        nested = json.dumps([{"a": {"b": [{"c": 1}]}}, {"d": "x\ny"}], indent=2)  # 縮排排開的照樣讀
        self.assertEqual([o for o, _ in talk.objects(nested, last=True)], [{"a": {"b": [{"c": 1}]}}, {"d": "x\ny"}])
        self.assertEqual(list(talk.objects('{"say": "cut in the mid', last=True)), [])

    def test_figure_numbers(self):
        self.assertEqual([talk.number(x) for x in ("Figure 2", "Fig. 2", "圖 2", "圖2", "Table A.1", "表 3", "Figure 2(a)", "", "Algorithm 1", None)], ["f2", "f2", "f2", "f2", "ta.1", "t3", "f2", "", "", ""])
        self.assertEqual([talk.number(x) for x in ("TABLE VIII", "Table IV", "Table I", "表 8", "Table XL", "Table C")], ["t8", "t4", "t1", "t8", "t40", "tc"])  # IEEE 的表用羅馬數字
        R = [0, 0, 1, 1]
        figs = [{"page": n, "rect": R, "label": f"Figure {n}", "code": f"Figure {n}"} for n in range(1, 10)] + [{"page": 10, "rect": R, "label": "Table I", "code": "Table I"}, {"page": 11, "rect": R, "label": "Table A.1", "code": "Table A.1"}, {"page": 12, "rect": R, "label": "", "code": "x1"}]
        b = talk.Builder({"lang": "en", "parts": [], "words": []}, figs, 12, lambda s: s)
        self.assertEqual([(b.figure(v) or {}).get("page") for v in ("Figure 2", "Fig. 2", "圖 6", "Table I", "Table 1", "表 1", "Table A.1", "x1", "X1", "B", "", None, "Figure 99")], [2, 2, 6, 10, 10, 10, 11, 12, 12, None, None, None, None])
        self.assertEqual(b._say("Look at Table I and Figure 9.", 99), "Look at Table I and Figure 9.")  # 照論文印的寫，不動它

    def test_rewritten_lines_keep_their_figures(self):
        f = lambda n, b=None: {"p": n, "r": [0, 0, 1, 1], "l": f"Figure {n}", **({"b": b} if b else {})}  # noqa: E731
        old = [{"id": "a", "fig": f(1)}, {"id": "b", "fig": f(2, [0, 0, .5, .5])}, {"id": "c"}]
        new = [{"t": "1"}, {"t": "2", "fig": f(2)}, {"t": "3"}]
        talk.keep_figs(old, new)
        self.assertEqual([x.get("fig") for x in new], [f(1), f(2, [0, 0, .5, .5]), None])  # 指著的那一塊也留著
        two = [{"t": "1"}, {"t": "2"}]
        talk.keep_figs(old[:1], two)
        self.assertEqual([x["fig"]["p"] for x in two], [1, 1])  # 一句變兩句：都看同一張
        other = [{"t": "1", "fig": f(7)}]
        talk.keep_figs(old[:1], other)
        self.assertEqual(other[0]["fig"]["p"], 7)  # 換了一張圖就照新的
        talk.keep_figs([], [{"t": "x"}])

    def test_script_for_the_model_says_which_figure(self):
        t = {"parts": [{"t": "架構", "lines": [{"id": "a", "t": "先看左邊", "page": 3, "fig": {"p": 3, "r": [0, 0, 1, 1], "l": "Figure 2"}}, {"id": "b", "t": "再看右邊"}]}]}
        self.assertIn("[1-1] 先看左邊（p.3；看 Figure 2）", talk.code_of(t)[0])
        self.assertTrue(talk.code_of(t)[0].endswith("[1-2] 再看右邊"))

    def test_models_that_cannot_see(self):
        self.assertTrue(talk.sees({"engine": "claude"}))
        self.assertTrue(talk.sees({"engine": "openai", "openai": {"vision": True}}))
        self.assertFalse(talk.sees({"engine": "openai", "openai": {"vision": False}}))

    def test_where_on_the_figure(self):
        r = [.1, .2, .9, .6]
        self.assertEqual(talk.where(r, [0, 0, 500, 500]), [.1, .2, .5, .4])
        self.assertEqual(talk.where(r, ["250", -20, 750, 2000]), [.3, .2, .7, .6])
        for bad in (None, "x", [1, 2, 3], [0, 0, 1000, 1000], [500, 500, 505, 900], [800, 0, 200, 500], [None] * 4):
            self.assertIsNone(talk.where(r, bad))

    def test_picks_the_figures_worth_showing(self):
        g = lambda n, kind, text, page: {"page": n, "rect": [0, 0, 1, .2], "kind": kind, "label": text.split(":")[0], "code": text.split(":")[0], "text": text}  # noqa: E731,ARG005
        figs = [g(1, "figure", "Figure 1: Teaser", 1), g(3, "figure", "Figure 2: Overview of our method", 3)] + [g(n, "figure", f"Figure {n}: More results", n) for n in range(4, 12)] + [g(6, "table", "Table I: Results", 6), g(7, "table", "Table II: Speed", 7), g(8, "table", "Table III: Ablation study", 8)]
        got = [x["code"] for x in talk.pick(figs, ["see Fig. 9 and Figure 9, also Figure 9. Table I and Table I."])]
        self.assertEqual(len(got), 8)
        self.assertTrue({"Figure 2", "Figure 9", "Table I", "Table III"} <= set(got), got)
        self.assertEqual(got, [x["code"] for x in figs if x["code"] in got])  # 照出現的順序

if __name__ == "__main__":
    unittest.main()
