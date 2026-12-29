"""產生簡報（slides.py）：還在寫的 JSON 先收好做完的、圖不重複、排成一頁一張的筆記。"""
import unittest

from easyread import library, slides  # noqa: F401  library 先載


class Deck(unittest.TestCase):
    RAW = '{"title": "T", "slides": [{"t": "問題 {一}", "b": ["a \\"引號\\"", "b"], "f": "A", "p": 2, "say": "講稿"}, {"t": "方法", "b": ["c"], "f": "a", "p": 99}, {"t": "寫到一半", "b": ["'

    def test_partial(self):
        self.assertEqual([x["t"] for x in slides.done_so_far(self.RAW)], ["問題 {一}", "方法"])
        self.assertEqual(slides.done_so_far('{"title": "T"'), [])

    def test_clean_and_markdown(self):
        figs = [{"page": 2, "rect": [0, 0, 1, .5], "label": "Figure 1", "aspect": 1.2}]
        got = slides.clean(slides.done_so_far(self.RAW), figs, 9, lambda s: s)
        self.assertEqual([s.get("f") for s in got], [0, None])  # 同一張圖只用一次
        self.assertEqual([s.get("p") for s in got], [2, None])  # 沒有的頁碼不寫
        md = slides.markdown(got, figs, {0: "clips/x.png"}, "/read/abc")
        self.assertEqual(md.count("<!-- page: "), 2)
        self.assertIn("::: cols 1 1.15", md)
        self.assertIn("![Figure 1](clips/x.png)", md)
        self.assertIn("> [!toggle] 講稿\n> 講稿", md)
        self.assertIn("(/read/abc#page=2)", md)
        wide = slides.markdown(got, [{**figs[0], "aspect": 3}], {0: "clips/x.png"}, "/read/abc")
        self.assertNotIn(":::", wide)

    def test_drops_empty(self):
        self.assertEqual(slides.clean([{"t": "", "b": ["x"]}, {"t": "x", "b": []}, "no"], [], 5, lambda s: s), [])


if __name__ == "__main__":
    unittest.main()
