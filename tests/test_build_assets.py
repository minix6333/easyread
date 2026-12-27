"""匯出離線 HTML（build.py）要把頁面引用的程式和樣式內嵌進去：每一個都要找得到檔案。
網址後面的 ?v=3（換版本時讓瀏覽器重新拿）不是檔名的一部分——2.1.0-tw.13 加上去時匯出壞過一次。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

from easyread import build
from easyread.config import WEB
from easyread.store import Workspace


class BuildAssets(unittest.TestCase):
    def test_every_script_and_stylesheet_of_the_reader_resolves(self):
        html = (WEB / "reader.html").read_text(encoding="utf-8")
        scripts, links = build._SCRIPT.findall(html), build._LINK.findall(html)
        self.assertTrue(scripts and links)
        for rel in scripts + links:
            self.assertNotIn("?", rel, rel)
            self.assertTrue((WEB / rel).is_file(), rel)
        self.assertIn("vendor/liquid-glass.js", scripts)

    def test_page_images_come_from_the_local_cache_when_the_library_is_synced(self):
        """文獻庫在雲端硬碟時頁面圖不在文件的資料夾裡（在本機快取）：匯出要去那裡拿，不能變成破圖。"""
        with tempfile.TemporaryDirectory() as tmp:
            root, cache = Path(tmp) / "doc", Path(tmp) / "cache"
            root.mkdir()
            cache.mkdir()
            Image.new("RGB", (40, 50), "white").save(cache / "page-001.webp")
            (root / "paper.json").write_text(json.dumps({"meta": {"title_en": "T", "pages": [{"n": 1, "img": "pages/page-001.webp", "w": 40, "h": 50}]}, "blocks": []}), encoding="utf-8")
            with mock.patch.object(build.derive.paths, "derived", return_value=cache):
                out = build.build(Workspace(root), out=Path(tmp) / "x.html")
            page = out.read_text(encoding="utf-8")
            self.assertIn("pages/page-001.webp", page)
            self.assertIn("data:image/webp;base64,", page)
            self.assertNotIn("Plex TC\"; src", page)  # 十幾 MB 的字型不塞進去


if __name__ == "__main__":
    unittest.main()
