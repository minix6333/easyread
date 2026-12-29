"""湊近看（closeup.py）：模型的回答怎麼收、包在 Form XObject 裡的圖位置對不對（pdfwork.object_bounds）。"""
import json
import unittest

from easyread import library, closeup, pdfwork  # noqa: F401  library 先載


class Copy(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(closeup.parse_copy(r'{"kind": "tex", "md": "$$\\frac{a}{b}$$"}'), {"kind": "tex", "md": r"\frac{a}{b}"})
        self.assertEqual(closeup.parse_copy('```json\n{"kind": "table", "md": "| a |\\n|---|\\n| 1 |"}\n```')["kind"], "table")
        self.assertEqual(closeup.parse_copy('{"kind": "?", "md": "| a |\\n|---|\\n| 1 |"}')["kind"], "table")
        self.assertEqual(closeup.parse_copy("就是一段字")["kind"], "text")  # 沒照格式：字還是留著
        with self.assertRaises(ValueError):
            closeup.parse_copy("")

    def test_single_backslash(self):  # 模型忘了把反斜線寫成兩條
        self.assertEqual(closeup.parse_copy(r'{"kind": "tex", "md": "\theta + \nabla L"}')["md"], r"\theta + \nabla L")


class Parts(unittest.TestCase):
    def test_fits(self):
        d = closeup.parse_parts(json.dumps({"tex": r"y = \frac{a}{b} + c", "say": "加起來", "parts": [{"tex": "y =", "name": "結果", "say": "要算的"}, {"tex": r"\frac{a}{b}", "name": "比例", "say": "一份有多少"}, {"tex": "+ c", "name": "偏移", "say": "往上抬"}]}), lambda s: s)
        self.assertTrue(d["fits"])
        self.assertEqual([p["name"] for p in d["parts"]], ["結果", "比例", "偏移"])

    def test_does_not_fit(self):  # 接不起來（漏了一段、括號切一半）：照樣給說明，只是不上色
        whole = {"tex": "a + b + c", "say": "", "parts": [{"tex": "a", "name": "", "say": "x"}, {"tex": "+ c", "name": "", "say": "y"}]}
        self.assertFalse(closeup.parse_parts(json.dumps(whole), lambda s: s)["fits"])
        self.assertFalse(closeup.balanced(r"\frac{a"))
        self.assertFalse(closeup.balanced(r"x_"))
        self.assertTrue(closeup.balanced(r"\left( x \right)"))

    def test_nothing(self):
        with self.assertRaises(ValueError):
            closeup.parse_parts('{"tex": "a", "parts": []}', lambda s: s)


class Tour(unittest.TestCase):
    def test_quotes_are_checked(self):
        text = "We propose a novel frame-\nwork for active learning. It selects samples."
        got = closeup.parse_tour(json.dumps({"stops": [
            {"q": "a novel framework for active learning", "t": "新東西", "s": "他們做的"}, {"q": "this is not on the page", "t": "整頁", "s": "收尾"},
            {"f": "A", "t": "圖", "s": "先看左邊"}, {"f": "C", "t": "沒有這張", "s": "還是留著說明"}, {"t": "空的", "s": ""}]}), text, [{"rect": [.1, .1, .5, .5]}], lambda s: s)
        self.assertEqual([set(s) - {"t", "s"} for s in got], [{"q"}, set(), {"rect"}, set()])

    def test_bad(self):
        with self.assertRaises(ValueError):
            closeup.parse_tour("不知道", "x", [], lambda s: s)


class Nested(unittest.TestCase):
    class Mat:
        def __init__(self, k, dx, dy):
            self.k, self.dx, self.dy = k, dx, dy

        def on_point(self, x, y):
            return x * self.k + self.dx, y * self.k + self.dy

    class Obj:
        def __init__(self, box=None, mat=None, up=None):
            self.box, self.mat, self.container = box, mat, up

        def get_bounds(self):
            return self.box

        def get_matrix(self):
            return self.mat

    def test_bounds_go_through_every_form(self):
        outer = self.Obj(mat=self.Mat(.5, 100, 200))
        inner = self.Obj(mat=self.Mat(2, 10, 0), up=outer)
        self.assertEqual(pdfwork.object_bounds(self.Obj((0, 0, 10, 20), up=inner)), (105, 200, 115, 220))
        self.assertEqual(pdfwork.object_bounds(self.Obj((1, 2, 3, 4))), (1, 2, 3, 4))


if __name__ == "__main__":
    unittest.main()
