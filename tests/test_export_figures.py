"""筆記匯出成 Word：畫成圖的程式碼區塊換成看得懂的文字和表格（note_export.words_for_pictures）。"""
import io
import unittest
import zipfile

from easyread import library, note_export as E  # noqa: F401  library 先載


class Words(unittest.TestCase):
    def test_chart_becomes_a_table(self):
        got = E.words_for_pictures("前\n\n```chart\nline 準確率\nx: 1, 2, 3\ny: %\nPSP: 60, 66, 70 *\nPCB: 58, 62\n```\n\n後")
        self.assertEqual(got, "前\n\n**準確率**（%）\n\n|  | 1 | 2 | 3 |\n|---|---|---|---|\n| PSP | 60 | 66 | 70 |\n| PCB | 58 | 62 |  |\n\n後")

    def test_flow_becomes_a_list(self):
        got = E.words_for_pictures('```flow\nflowchart LR\n  A([照片]) --> B["f(x)"]:::key\n  B -->|低頻| C{選哪個} --> D[(權重)]\n  subgraph enc[編碼器]\n    D -.-> E\n  end\n```')
        self.assertEqual(got.split("\n"), ["- 照片 → f(x)", "- f(x) → 選哪個（低頻）", "- 選哪個 → 權重", "- 權重 → E"])

    def test_original_figure_and_cards(self):
        self.assertEqual(E.words_for_pictures("```fig\nFigure 3\n看：左上角\n@ad37837d88a6 3 0.1,0.1,0.9,0.5\n```"), "**Figure 3** (p.3) 左上角")
        self.assertEqual(E.words_for_pictures('```viz\n<div class="viz"><h4>標題</h4><p class="cap">說明</p></div>\n```'), "標題\n\n說明")
        self.assertEqual(E.words_for_pictures("```python\nprint(1)\n```"), "```python\nprint(1)\n```")  # 真的程式碼不動

    def test_docx_opens(self):
        b = E.docx(None, "t", "```chart\nbar 大小\nA: 3\nB: 5\n```\n\n```flow\nA[一] --> B[二]\n```")
        x = zipfile.ZipFile(io.BytesIO(b)).read("word/document.xml").decode("utf-8")
        self.assertIn("<w:tbl>", x)
        self.assertIn("一 → 二", x)
        self.assertNotIn("flowchart", x)


class Numbers(unittest.TestCase):
    def test_thousands_stay_in_one_cell(self):
        got = E.words_for_pictures("```chart\nbar 張數\nImageNet: 1,281,167 *\nBSD400: 400\n```")
        self.assertIn("| ImageNet | 1,281,167 |", got)
        self.assertIn("| BSD400 | 400 |", got)
        got = E.words_for_pictures("```chart\nline t\nx: 1, 2, 3\nA: 100,200,300\nB: 1, 2, 3\n```")
        self.assertIn("| A | 100 | 200 | 300 |", got)


if __name__ == "__main__":
    unittest.main()
