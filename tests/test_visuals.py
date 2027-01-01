"""AI 回答裡的圖（visuals.py）：哪些問題不畫、哪些可以畫、哪些一定畫；論文原圖的編號換成頁碼和位置。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import library, visuals as V  # noqa: F401  library 先載
from easyread.store import Workspace


class Level(unittest.TestCase):
    def check(self, want, *asks, **k):
        for a in asks:
            self.assertEqual(V.level(a, **k), want, a)

    def test_small_questions_get_words_only(self):
        self.check(V.NONE, "這是什麼意思？", "什麼是 softmax", "softmax 是什麼？", "token 是指什麼", "這個符號代表什麼", "λ 是多少", "他們用了幾層", "這樣對嗎？", "這裡的 d_k 是維度嗎？", "為什麼是 0.5", "PSNR 的全名", "這個字怎麼唸", "在第幾頁",
                   "翻譯這一句", "What does this mean?", "what is a token", "Is this the same as dropout?", "define entropy", "再短一點", "好", "繼續", "為什麼要除以 √d_k", "這一步怎麼來的是什麼意思")

    def test_explaining_something_big_may_use_one(self):
        self.check(V.MAY, "這個方法是怎麼運作的？", "講解整體的流程", "encoder 和 decoder 差在哪裡、有什麼不同", "比較這兩種做法的優缺點", "這一章的架構在講什麼", "How does the encoder work?", "compare the two methods", "explain the training pipeline",
                   "我不太懂他們為什麼要把高頻和低頻分開送，可以從頭講一次嗎")

    def test_asking_for_a_picture(self):
        self.check(V.MUST, "畫一張流程圖", "畫流程圖", "可以用圖說明嗎", "給我一張示意圖", "把這個畫出來", "幫我圖解", "draw a diagram of it", "視覺化這個分佈", "畫出 Figure 3 的流程")
        self.assertEqual(V.level("隨便", "diagram"), V.MUST)

    def test_asking_about_a_picture_is_not_asking_for_one(self):
        self.check(V.NONE, "這張圖是什麼意思", "Figure 3 的箭頭是什麼意思", "圖 4 的橫軸是什麼")
        self.check(V.MAY, "這張圖在講什麼方法，怎麼看這整個架構")

    def test_words_that_only_look_like_drawing(self):
        for a in ("幫我計畫一下這個實驗", "這個動畫一開始在做什麼", "這個計畫的架構圖在講什麼", "漫畫一開始的那段在說什麼", "這張圖刻畫出什麼現象"):
            self.assertNotEqual(V.level(a), V.MUST, a)
        self.check(V.MUST, "幫我畫一下這個實驗的流程圖", "計畫的流程畫成圖")

    def test_buttons(self):
        self.assertEqual([V.level("這一步怎麼來的", m) for m in ("derive", "solve", "quiz", "explain")], [V.NONE, V.NONE, V.NONE, V.MAY])
        self.assertEqual(V.level("推導，順便畫一張圖", "derive"), V.MUST)

    def test_block(self):
        small, big, want = V.block("這是什麼意思"), V.block("講解整個方法怎麼運作"), V.block("畫一張圖")
        self.assertLess(len(small), 120)  # 小問題：不附畫圖的語法
        self.assertNotIn("```flow", small)
        for s in (big, want):
            for k in ("```fig", "```flow", "```chart", "```viz", "```pic"):
                self.assertIn(k, s)
        self.assertIn("大部分的回答不需要圖", big)
        self.assertNotIn("大部分的回答不需要圖", want)
        self.assertNotIn("```pic", V.block("畫一張圖", pics=False))
        self.assertIn("同一件事不要再畫", V.block("講解整個方法怎麼運作", before="前面\n```flow\nA-->B\n```"))


class Original(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        root = Path(d.name) / "ad37837d88a6"
        root.mkdir()
        (root / "paper.json").write_text(json.dumps({"meta": {"title_en": "x", "page_count": 13}, "blocks": []}), encoding="utf-8")
        self.ws = Workspace(root)
        p = mock.patch("easyread.visuals.gallery.items", lambda ws: [{"page": 3, "rect": [.07, .06, .93, .39], "label": "Figure 3"}, {"page": 10, "rect": [.5, .2, .9, .4], "label": "Table VIII"}])
        p.start()
        self.addCleanup(p.stop)

    def test_number_becomes_a_place(self):
        got = V.resolve(self.ws, "先看總覽圖。\n\n```fig\nFig. 3\n看：從左上角開始\n```\n\n接著是消融：\n```fig\n表 8\n```\n投影片：\n```fig\np.12\n```")
        self.assertIn("```fig\nFigure 3\n看：從左上角開始\n@ad37837d88a6 3 0.0700,0.0600,0.9300,0.3900\n```", got)
        self.assertIn("```fig\nTable VIII\n@ad37837d88a6 10 ", got)
        self.assertIn("@ad37837d88a6 12 0.0000,0.0000,1.0000,1.0000", got)
        self.assertEqual(V.resolve(self.ws, got), got)  # 再跑一次不會變

    def test_missing_figure_leaves_its_name(self):
        """圖表集沒抓到那張圖：不放圖，但要說是哪一張，不然剩下的那一句不知道在講什麼。"""
        self.assertEqual(V.resolve(self.ws, "前面\n\n```fig\nFigure 99\n看：左邊\n```\n\n後面"), "前面\n\n見 Figure 99：左邊\n\n後面")
        self.assertEqual(V.resolve(self.ws, "Before\n\n```fig\nFigure 99\n```"), "Before\n\nSee Figure 99.")
        self.assertEqual(V.resolve(self.ws, "前面\n\n```fig\np.99\n```\n\n後面"), "前面\n\n後面")
        self.assertEqual(V.resolve(self.ws, "沒有圖"), "沒有圖")

    def test_chapter_numbers(self):
        items = [{"page": 20, "rect": [0, 0, 1, .5], "label": "圖 3-1"}, {"page": 31, "rect": [0, 0, 1, .5], "label": "圖 3-5"}, {"page": 40, "rect": [0, 0, 1, .5], "label": "圖一"}]
        with mock.patch("easyread.visuals.gallery.items", lambda ws: items):
            got = V.resolve(self.ws, "看\n```fig\n圖 3-5\n```\n```fig\n圖1\n```\n```fig\n圖 3-9\n看：右邊\n```")
        self.assertIn("圖 3-5\n@ad37837d88a6 31 ", got)
        self.assertIn("圖一\n@ad37837d88a6 40 ", got)
        self.assertIn("見圖 3-9：右邊", got)

    def test_figures_of_another_document(self):
        other = mock.Mock(id="7da769597c83", load=lambda k: {"meta": {"page_count": 9}})
        codes = {"D1": {"id": "ad37837d88a6", "who": "DRNet", "title": "x"}, "D3": {"id": "7da769597c83", "who": "PSP", "title": "y"}}
        items = {"ad37837d88a6": [{"page": 3, "rect": [0, 0, 1, .4], "label": "Figure 2"}], "7da769597c83": [{"page": 5, "rect": [0, .5, 1, .9], "label": "Figure 2"}]}
        with mock.patch("easyread.visuals.gallery.items", lambda ws: items[ws.id]):
            def run(x):
                return V.resolve(self.ws, x, codes, lambda i: other if i == other.id else self.ws)
            self.assertIn("Figure 2（PSP）\n@7da769597c83 5 ", run("比較\n```fig\nD3 Figure 2\n```"))
            self.assertIn("Figure 2（DRNet）\n@ad37837d88a6 3 ", run("比較\n```fig\n〔D1〕Figure 2\n```"))
            self.assertEqual(run("比較\n```fig\nFigure 2\n看：左邊\n```"), "比較\n見 Figure 2：左邊")  # 沒寫是哪一份：不猜
            self.assertEqual(run("比較\n```fig\nD9 Figure 2\n```"), "比較\n見 Figure 2。")
            self.assertEqual(run("比較\n```fig\nD3 Figure 8\n看：左邊\n```"), "比較\n見 〔D3〕 Figure 8：左邊")
        self.assertIn("D3 Figure 2", V.block("畫一張圖", many=True))
        self.assertNotIn("D3 Figure 2", V.block("畫一張圖"))


if __name__ == "__main__":
    unittest.main()
