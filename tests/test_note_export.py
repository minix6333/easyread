"""筆記的版本、連結與標籤、附件的檔頭、匯出（Word、壓縮檔）。"""
import io
import re
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock
from xml.dom import minidom

import easyread.library  # noqa: F401  （先載：模組互相引用的順序）
from easyread import clips, note_export, notes


class Versions(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.id = notes.create(self.root, "t", "第一版的內容")["id"]
        self.addCleanup(self.tmp.cleanup)

    def save(self, body, at):
        with mock.patch.object(notes, "datetime", wraps=datetime) as d:
            d.now.return_value = at
            d.strptime = datetime.strptime
            notes.save(self.root, self.id, body=body)

    def test_ten_minutes_apart_and_big_deletes(self):
        t0 = datetime(2026, 12, 29, 10, 0, 0)
        self.save("第二版", t0)                                   # 留下第一版
        self.save("第三版", t0 + timedelta(minutes=3))            # 十分鐘內：不留
        self.assertEqual([v["chars"] for v in notes.versions(self.root, self.id)], [6])
        self.save("長" * 600, t0 + timedelta(minutes=12))         # 過了十分鐘：留第三版
        self.save("短", t0 + timedelta(minutes=13))               # 一次刪掉一大段：不管時間都留
        got = notes.versions(self.root, self.id)
        self.assertEqual([v["chars"] for v in got], [600, 3, 6])
        self.assertEqual(notes.version(self.root, self.id, got[0]["id"]), "長" * 600)
        self.assertIsNone(notes.version(self.root, self.id, "../../note"))

    def test_cap(self):
        t0 = datetime(2026, 1, 1)
        for k in range(notes.HISTORY_MAX + 8):
            self.save(f"內容 {k}", t0 + timedelta(minutes=11 * k))
        self.assertEqual(len(notes.versions(self.root, self.id)), notes.HISTORY_MAX)

    def test_style_only_change_keeps_no_version(self):
        notes.save(self.root, self.id, style={"color": "red"})
        self.assertEqual(notes.versions(self.root, self.id), [])


class Facts(unittest.TestCase):
    def test_links_tags_pages_todo(self):
        f = notes.facts("<!-- page: 甲 -->\n\n看[這篇](/read/ab12cd#page=3)和[筆記](/note/ff00ff11) #研究/方法 #a-b。\n\n- [x] 一\n- [ ] 二 #待辦\n\n<!-- page: -->\n\n\x60#不算\x60 #123 顏色#abc")
        self.assertEqual(f["links"], ["p:ab12cd", "n:ff00ff11"])
        self.assertEqual(f["tags"], ["研究/方法", "a-b", "待辦"])
        self.assertEqual((f["pages"], f["todo"]), (2, [1, 2]))

    def test_todos_and_tick(self):
        with tempfile.TemporaryDirectory() as tmp:
            nid = notes.create(Path(tmp), "t", "- [x] 做完的\n- [ ] 寫**報告** @2026-12-31\n- [ ] 寫報告\n")["id"]
            it = notes.listing(Path(tmp))[0]["todos"]
            self.assertEqual(it, [{"i": 1, "text": "寫報告", "due": "2026-12-31"}, {"i": 2, "text": "寫報告", "due": ""}])
            self.assertTrue(notes.tick(Path(tmp), nid, 2, "寫報告"))
            self.assertEqual(notes.get(Path(tmp), nid)["body"], "- [x] 做完的\n- [ ] 寫**報告** @2026-12-31\n- [x] 寫報告\n")
            self.assertTrue(notes.tick(Path(tmp), nid, 9, "寫報告"))     # 位置不對：照字找
            self.assertFalse(notes.tick(Path(tmp), nid, 0, "沒有這件事"))

    def test_preview_hides_editor_marks(self):
        self.assertEqual(notes._preview("<!-- page: x -->\n\n::: cols 1 1\n\n[紅字]{.red} 好\n\n::: next\n\n[[toc]]\n\n::: end"), "紅字 好")


class Kinds(unittest.TestCase):
    def test_board_svg_only_without_code(self):
        ok = b'<svg xmlns="http://www.w3.org/2000/svg" data-foli-board="1"><desc>{"txt":"onclick= &lt;script&gt;"}</desc><rect x="1"/></svg>'
        self.assertEqual(clips.note_kind(ok), "svg")
        for bad in (b'<svg data-foli-board="1"><script>1</script></svg>', b'<svg data-foli-board="1"><g onload="x()"/></svg>', b'<svg data-foli-board="1"><image href="http://a/b"/></svg>', b"<svg><rect/></svg>"):
            self.assertIsNone(clips.note_kind(bad), bad)
        self.assertEqual(clips.note_kind(b"\x1aE\xdf\xa3...."), "webm")


class Export(unittest.TestCase):
    MD = ("<!-- page: 第一頁 -->\n\n# 標題 & <b>\n\n內文 **粗** *斜* ++底++ ~~刪~~ ==螢光== \x60a<b\x60 $x^2$ [紅]{.red} [黃底]{.bg-yellow} [連](https://a.b/c?d=1&e=2)\n\n- 一\n  - 二\n1. 甲\n2. 乙\n\n中間\n\n1. 重新數\n\n- [x] 做完\n\n> [!tip] 訣竅\n> - 重點\n\n> 引用\n\n"
          "\x60\x60\x60py\nprint(1)\n\n# 不是標題\n\x60\x60\x60\n\n$$\ne=mc^2\n$$\n\n<!-- table: bar -->\n| a | b |\n| --- | ---: |\n| $p(x|y)$ | 2 |\n| 合計 | =sum |\n\n![圖說|50%|left](clips/a.png)\n\n<!-- page: 第二頁 -->\n\n::: cols 1 1\n\n左\n\n::: next\n\n右\n\n::: end\n\n---\n")

    def test_docx_is_valid_xml_and_keeps_everything(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "clips").mkdir()
            Image.new("RGB", (200, 100), "red").save(root / "clips" / "a.png")
            z = zipfile.ZipFile(io.BytesIO(note_export.docx(root, "總標題 <1>", self.MD)))
        for n in z.namelist():
            if n.endswith((".xml", ".rels")):
                minidom.parseString(z.read(n))
        doc = z.read("word/document.xml").decode()
        text = re.sub(r"<[^>]+>", "", doc)
        for want in ("總標題 &lt;1&gt;", "第一頁", "標題 &amp; &lt;b&gt;", "a&lt;b", "print(1)", "# 不是標題", "e=mc^2", "p(x|y)", "圖說", "第二頁", "左", "右", "☑"):
            self.assertIn(want, text)
        self.assertNotIn(":::", text)
        self.assertNotIn("{.red}", text)
        self.assertIn('w:val="C0392B"', doc)
        self.assertIn("word/media/image1.png", z.namelist())
        self.assertIn("https://a.b/c?d=1&amp;e=2", z.read("word/_rels/document.xml.rels").decode())
        self.assertEqual(len(set(re.findall(r'<w:numId w:val="(\d+)"/>', doc)) - {"1"}), 2)  # 兩段編號清單各自從 1 開始
        self.assertIn("pageBreakBefore", doc)

    def test_zip_has_clean_markdown_and_images(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "clips").mkdir()
            (root / "clips" / "a.png").write_bytes(b"x")
            z = zipfile.ZipFile(io.BytesIO(note_export.markdown_zip(root, "題", self.MD)))
        md = z.read("note.md").decode()
        self.assertEqual(sorted(z.namelist()), ["clips/a.png", "note.md"])
        for bad in ("<!--", ":::", "{.red}", "|50%"):
            self.assertNotIn(bad, md)
        self.assertIn("- [x] 做完", md)
        self.assertIn("> [!tip] 訣竅", md)
        self.assertIn("[連](https://a.b/c?d=1&e=2)", md)
        self.assertIn("## 第二頁", md)


if __name__ == "__main__":
    unittest.main()
