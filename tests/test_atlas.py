"""文獻地圖和相關段落（atlas.py）：分群、群名、哪一頁哪一段最相關、位置。"""
import json
import tempfile
import unittest
from pathlib import Path

from easyread import atlas, library, paths

DOCS = {
    "aaaaaaaaaaaa": ("Active Learning for Image Segmentation", ["Active learning selects informative samples for annotation. Segmentation networks require dense labels.", "We query uncertain pixels. Annotation cost drops when active learning is applied to segmentation."]),
    "bbbbbbbbbbbb": ("Uncertainty Sampling in Active Learning", ["Uncertainty sampling queries the samples with highest entropy. Active learning reduces annotation effort.", "Annotation budgets are small. Uncertainty sampling fails when samples are redundant."]),
    "cccccccccccc": ("Diffusion Priors for Protein Folding", ["Diffusion priors fold proteins. Denoising steps invert the corruption.", "Folding quality is measured by RMSD. Diffusion inference is slow."]),
}


class Atlas(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name) / "lib"
        for pid, (title, pages) in DOCS.items():
            d = root / pid
            (d / "extract").mkdir(parents=True)
            (d / "paper.json").write_text(json.dumps({"meta": {"title_en": title}, "blocks": []}), encoding="utf-8")
            (d / "item.json").write_text(json.dumps({"id": pid, "tags": ["標註"] if pid[0] in "ab" else []}), encoding="utf-8")
            for n, text in enumerate(pages, 1):
                (d / "extract" / f"page-{n:03d}.txt").write_text(text, encoding="utf-8")
                (d / "extract" / f"page-{n:03d}.chars.json").write_text(json.dumps([[c, .1 + (i % 60) * .01, .1 + (i // 60) * .03, .11 + (i % 60) * .01, .12 + (i // 60) * .03] for i, c in enumerate(text)]), encoding="utf-8")
        self.lib = library.Library(root)
        self.addCleanup(self.tmp.cleanup)

    def ws(self, c):
        return next(w for w in self.lib.all() if w.id.startswith(c))

    def test_words(self):
        self.assertEqual(atlas.words("The networks and restorations of 取樣方法"), ["restoration", "取樣", "樣方", "方法"])

    def test_groups_follow_topic_and_category(self):
        a = atlas.atlas(self.lib)
        self.assertEqual(sorted(a["nodes"]), sorted(DOCS))
        self.assertEqual([(g["name"], sorted(x[0] for x in g["ids"])) for g in a["groups"]], [("標註", ["a", "b"])])
        self.assertTrue(any({x[0][0], x[1][0]} == {"a", "b"} and x[3] for x in a["links"]))

    def test_passages(self):
        got = atlas.passages(self.lib, self.ws("a"), 2)
        self.assertEqual(got[0]["id"][0], "b")
        self.assertIn("nnotation", got[0]["text"])
        x0, y0, x1, y1 = got[0]["rect"]
        self.assertTrue(0 < x0 < x1 < 1 and 0 < y0 < y1 < 1)
        self.assertTrue(got[0]["marks"] and all(x0 <= m[0] < m[2] <= x1 and y0 <= m[1] < m[3] <= y1 for m in got[0]["marks"]))
        self.assertNotIn("a", [g["id"][0] for g in got])

    def test_selection_and_nothing(self):
        self.assertEqual(atlas.passages(self.lib, self.ws("a"), 1, "diffusion folding of proteins")[0]["id"][0], "c")
        self.assertEqual(atlas.passages(self.lib, self.ws("a"), 99), [])

    def test_label_propagation_is_stable(self):
        links = [(0, 1, .5), (1, 2, .4), (3, 4, .6)]
        self.assertEqual(atlas.groups(6, links), atlas.groups(6, links))
        t = atlas.groups(6, links)
        self.assertEqual((t[0] == t[1] == t[2], t[3] == t[4], len({t[0], t[3], t[5]})), (True, True, 3))


class Titles(unittest.TestCase):
    """PDF 裡寫的標題沒有意義時用檔名（library.nice_title）。"""

    def test_nice_title(self):
        for t, f, want in (("PowerPoint 簡報", "Deep Learning_C01.pdf", "Deep Learning C01"), ("Microsoft PowerPoint - L8 - Parzen.ppt", "Ch4a.pdf", "L8 - Parzen"), ("untitled", "LPP (1).pdf", "LPP"),
                           ("Attention Is All You Need", "1706.pdf", "Attention Is All You Need"), ("PowerPoint Presentation", "", ""), ("New Directions in Vision", "b.pdf", "New Directions in Vision"), ("", "download.pdf", "download")):
            self.assertEqual(library.nice_title(t, f), want)


if __name__ == "__main__":
    unittest.main()
