"""瀏覽器擴充功能和程式之間（webext.py、extbuild.py）。  python -m unittest tests.test_webext"""
import base64
import json
import os
import re
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

import pypdfium2 as pdfium

from easyread import config, extbuild, webext
from easyread.library import Library, sha256_bytes
from easyread.store import read_json, write_json_atomic


def pdf_bytes(tmp: Path, pages: int = 2, w: int = 300) -> bytes:
    p = tmp / f"x{pages}-{w}.pdf"
    doc = pdfium.PdfDocument.new()
    for _ in range(pages):
        doc.new_page(w, 400)
    doc.save(str(p))
    doc.close()
    return p.read_bytes()


class WebExt(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        for k, v in {"HOME": self.tmp / "home", "CACHE_DIR": self.tmp / "home/cache", "CONFIG_PATH": self.tmp / "home/config.json"}.items():
            if hasattr(config, k):
                p = mock.patch.object(config, k, v)  # 3.10 沒有 enterContext
                p.start()
                self.addCleanup(p.stop)
        (self.tmp / "home").mkdir()
        (self.tmp / "lib").mkdir()
        self.lib = Library(self.tmp / "lib")
        self.lib.guests = webext.folder()  # 伺服器啟動時接上的（server.py）
        self.queued = []
        self.app = types.SimpleNamespace(lib=self.lib, token="tok", location=types.SimpleNamespace(status="idle"),
                                         jobs=types.SimpleNamespace(enqueue=lambda ws, **k: self.queued.append(ws.id)))
        self.data = pdf_bytes(self.tmp)
        self.pid = sha256_bytes(self.data)[:12]

    def guest(self, **meta):
        return webext.open_guest(self.lib, self.data, "a.pdf", {"title_en": "Direct Preference Optimization", "arxiv": "2305.18290", **meta})

    def test_a_pdf_sent_for_ai_stays_out_of_the_library(self):
        self.assertEqual(self.guest()["where"], "guest")
        self.assertEqual(self.lib.all(), [])
        self.assertIsNone(self.lib.own(self.pid))
        self.assertEqual(self.lib.ws(self.pid).id, self.pid)  # 每一條路都找得到它（AI 才讀得到）
        self.assertEqual([r["id"] for r in webext.listing(self.lib)], [self.pid])

    def test_adding_brings_notes_chats_and_figures_over(self):
        self.guest()
        g = self.lib.guest(self.pid)
        note = {"id": "n1", "kind": "highlight", "page": 1, "quote": "fast", "created": "2026-12-29T10:00:00+08:00", "updated": "2026-12-29T10:00:00+08:00"}
        g.apply_reader_ops([{"op": "note", "note": note}], client="web")
        g.update("chat", lambda c: c.update(threads=[{"id": "t1", "title": "Q", "messages": [{"role": "user", "content": "hi"}]}]))
        (g.root / "clips").mkdir()
        (g.root / "clips/a.png").write_bytes(b"\x89PNG")
        write_json_atomic(g.root / "guide.json", {"pages": {"1": "x"}})
        more = {"notes": {"n2": {**note, "id": "n2", "page": 2}}}
        r = webext.add(self.app, self.pid, {"tags": ["Paper"], "reader": more, "meta": {"authors": "Rafailov"}})
        self.assertEqual((r["where"], r["new"]), ("library", True))
        ws = self.lib.own(self.pid)
        self.assertEqual(sorted(ws.load("reader")["notes"]), ["n1", "n2"])
        self.assertEqual(ws.load("chat")["threads"][0]["id"], "t1")
        self.assertTrue((ws.root / "clips/a.png").exists() and (ws.root / "guide.json").exists())
        self.assertEqual(ws.load("item")["tags"], ["Paper"])
        meta = ws.load("paper")["meta"]
        self.assertEqual((meta["title_en"], meta["authors"]), ("Direct Preference Optimization", "Rafailov"))
        self.assertIsNone(self.lib.guest(self.pid))       # 暫存的那一份收掉
        self.assertEqual(self.queued, [self.pid])         # 頁面圖在背景做
        self.assertEqual(self.app.web_added["notes"], 1)

    def test_adding_twice_never_loses_what_is_already_there(self):
        webext.add(self.app, self.pid, {"reader": {"notes": {"a": {"id": "a", "kind": "note", "body": "我寫的", "updated": "2026-12-29T12:00:00+08:00"}}}}, self.data)
        old = {"notes": {"a": {"id": "a", "kind": "note", "body": "舊的", "updated": "2026-12-01T12:00:00+08:00"}}}
        r = webext.add(self.app, self.pid, {"reader": old}, self.data)
        self.assertFalse(r["new"])
        self.assertEqual(self.lib.own(self.pid).load("reader")["notes"]["a"]["body"], "我寫的")

    def test_wrong_content_and_missing_pdf_are_refused(self):
        with self.assertRaises(ValueError):
            webext.add(self.app, "0" * 12, {}, self.data)
        with self.assertRaises(ValueError):
            webext.add(self.app, "f" * 12, {})
        self.app.location.status = "moving"
        with self.assertRaises(ValueError):
            webext.add(self.app, self.pid, {}, self.data)

    def test_meta_from_the_web_is_cleaned(self):
        m = webext.clean_meta({"title_en": "  A\n\n B ", "url": "javascript:alert(1)", "evil": "x", "abstract_en": "y" * 9000, "authors": 3})
        self.assertEqual((m["title_en"], "url" in m, "evil" in m, len(m["abstract_en"]), m["authors"]), ("A B", False, False, 6000, "3"))
        self.assertEqual(webext.header_meta("not base64"), {})
        self.assertEqual(webext.header_meta(base64.b64encode('{"title_en":"中文"}'.encode()).decode()), {"title_en": "中文"})

    def test_reading_list_from_the_browser(self):
        jpg = base64.b64encode(b"\xff\xd8\xff" + b"0" * 50).decode()
        row = {"id": "abcdefabcdef", "url": "https://arxiv.org/pdf/1706.03762", "title": "Attention", "notes": 2, "thumb": jpg}
        self.assertEqual(webext.recent_save([row, {"id": "../../etc", "url": "https://x"}, {"id": "123456789abc", "url": "file:///etc/passwd"}, None]), 1)
        got = webext.recent(self.lib)
        self.assertEqual([(d["id"], d["notes"], d["thumb"]) for d in got], [("abcdefabcdef", 2, True)])
        self.assertIsNone(webext.thumb("../recent"))
        self.assertTrue(webext.thumb("abcdefabcdef").exists())
        webext.recent_save([{**row, "id": self.pid}])       # 換了一批：沒有的那張小圖清掉
        self.assertIsNone(webext.thumb("abcdefabcdef"))
        webext.add(self.app, self.pid, {}, self.data)       # 已經在文獻庫的不再列
        self.assertEqual(webext.recent(self.lib), [])

    def test_adding_from_the_home_page_fetches_it_again(self):
        webext.recent_save([{"id": self.pid, "url": "https://arxiv.org/pdf/2305.18290", "title": "DPO", "authors": "R", "year": "2023"}])
        with mock.patch.object(self.lib, "fetch", return_value=(self.data, "dpo.pdf", {})):
            r = webext.take(self.app, self.pid)
        self.assertEqual((r["id"], r["where"]), (self.pid, "library"))
        self.assertEqual(self.lib.own(self.pid).load("paper")["meta"]["title_en"], "DPO")
        with self.assertRaises(ValueError):
            webext.take(self.app, "0" * 12)

    def test_old_guests_are_swept_and_other_folders_left_alone(self):
        self.guest()
        webext.recent_save([{"id": self.pid, "url": "https://x.org/a.pdf"}])
        for f in (webext.folder() / self.pid).rglob("*"):  # 看的是最後動過檔案的時間，不是第一次用 AI 的時間
            os.utime(f, (time.time() - 60 * 86400,) * 2)
        self.assertEqual(webext.sweep(), 1)
        self.assertFalse((webext.folder() / self.pid).exists())
        self.assertTrue((webext.folder() / "recent.json").exists() and (webext.folder() / "thumbs").is_dir())

    def test_known_matches_arxiv_ids(self):
        webext.add(self.app, self.pid, {"meta": {"arxiv": "2305.18290v3", "doi": "10.1/ABC"}}, self.data)
        k = webext.known(self.lib)
        self.assertEqual((k["ids"], k["arxiv"], k["doi"]), ([self.pid], {"2305.18290": self.pid}, {"10.1/abc": self.pid}))

    def test_version_is_what_chrome_accepts(self):
        self.assertRegex(webext.ext_version(), r"^\d+(\.\d+){1,3}$")


class Build(unittest.TestCase):
    """打包出來的東西瀏覽器收得下：檔案都在、頁面沒有寫在裡面的程式、少掉的程式沒有人還在叫。"""
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = extbuild.build(Path(cls.tmp.name) / "ext", "en")
        cls.m = json.loads((cls.out / "manifest.json").read_text(encoding="utf-8"))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_every_file_the_manifest_names_exists(self):
        files = [self.m["background"]["service_worker"], self.m["action"]["default_popup"], *self.m["icons"].values()]
        for c in self.m["content_scripts"]:
            files += c["js"] + c.get("css", [])
        for f in files:
            self.assertTrue((self.out / f).is_file(), f)
        self.assertNotIn("debugger", self.m["permissions"])

    def test_pages_load_only_files_that_exist_and_have_no_inline_script(self):
        for page in ("reader.html", "frame.html", "side.html", "shelf.html", "popup.html", "away.html"):
            html = (self.out / page).read_text(encoding="utf-8")
            for src in re.findall(r'(?:src|href)="(/[^"#?]+\.(?:js|css|svg|png|webp))"', html):
                self.assertTrue((self.out / src.lstrip("/")).is_file(), f"{page}: {src}")
            for attrs, body in re.findall(r"<script([^>]*)>(.*?)</script>", html, re.S):
                self.assertTrue("src=" in attrs or 'type="application/json"' in attrs, f"{page}：頁面裡有直接寫的程式 {body[:60]}")
            self.assertIsNone(re.search(r'\son(click|load|error)="', html), page)

    def test_id_matches_the_key(self):
        import hashlib
        digest = hashlib.sha256(base64.b64decode(self.m["key"])).hexdigest()[:32]
        self.assertEqual("".join(chr(97 + int(c, 16)) for c in digest), webext.EXT_ID)

    def test_nothing_calls_what_was_left_out(self):
        web = Path(extbuild.WEB)
        files = [s for s in extbuild._scripts((web / "reader.html").read_text(encoding="utf-8")) if "vendor" not in s]
        skip = {"js/" + s for s in extbuild.SKIP}
        for s in skip:
            self.assertIn(s, files, "SKIP 裡的檔名對不上 reader.html")
        defs: dict = {}
        for f in files:
            for m in re.finditer(r"PR\.([A-Za-z_]\w*)\s*=(?!=)", (web / f).read_text(encoding="utf-8")):
                defs.setdefault(m[1], set()).add(f)
        only = {k for k, v in defs.items() if v <= skip}
        # 只有文章模式會走到的（瀏覽器裡沒有文章）
        article = {("js/reader/margin.js", "playRec"), ("js/reader/actions.js", "originalFirst"), ("js/reader/actions.js", "editZh"), ("js/reader/actions.js", "showStale"), ("js/reader/panels.js", "setView"),
                   ("js/reader/panels.js", "setBiOrder"), ("js/reader/panels.js", "toggleOrderMenu"), ("js/reader/panels.js", "replaceTerm"), ("js/reader/article-plus.js", "toggleOrderMenu"), ("js/reader/main.js", "editingKey")}
        bad = []
        for f in files:
            if f in skip:
                continue
            for i, line in enumerate((web / f).read_text(encoding="utf-8").splitlines(), 1):
                for k in re.findall(r"PR\.([A-Za-z_]\w*)", line):
                    if k in only and (f, k) not in article and not re.search(r"PR\.%s\s*(&&|\?|\))" % k, line):
                        bad.append(f"{f}:{i} PR.{k}")
        self.assertEqual(bad, [])


class Updating(unittest.TestCase):
    def test_swapping_keeps_the_folder_and_drops_old_files(self):
        with tempfile.TemporaryDirectory() as t:
            dest, tmp = Path(t) / "d", Path(t) / "n"
            (dest / "old").mkdir(parents=True)
            (dest / "old/a.js").write_text("1")
            (dest / "manifest.json").write_text("{}")
            tmp.mkdir()
            (tmp / "manifest.json").write_text('{"v":2}')
            (tmp / "b.js").write_text("2")
            ino = dest.stat().st_ino
            extbuild._swap(tmp, dest)
            self.assertEqual(sorted(p.name for p in dest.rglob("*") if p.is_file()), ["b.js", "manifest.json"])
            self.assertEqual(dest.stat().st_ino, ino)  # Chrome 記的是這個資料夾
            self.assertEqual(read_json(dest / "manifest.json"), {"v": 2})


class AfterReview(unittest.TestCase):
    """審查找到的：加入文獻庫時少帶東西、天天在用的被清掉、別的網站寫得進設定頁。"""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.home = mock.patch.object(config, "HOME", self.tmp / "home")
        self.home.start()
        self.lib = Library(self.tmp / "lib")
        self.lib.guests = webext.folder()
        self.app = types.SimpleNamespace(lib=self.lib, location=types.SimpleNamespace(status="idle"), jobs=mock.Mock(), web_added={})
        self.data = pdf_bytes(self.tmp)
        self.pid = sha256_bytes(self.data)[:12]

    def tearDown(self):
        self.home.stop()

    def test_everything_made_for_it_comes_along(self):
        webext.open_guest(self.lib, self.data, "a.pdf", {})
        g = webext.folder() / self.pid
        for name in ("xray.json", "memo.json", "tour.json", "guide.json", "something-new.json"):
            write_json_atomic(g / name, {"from": "guest"})
        (g / "supp").mkdir()
        (g / "supp" / "appendix.pdf").write_bytes(b"%PDF-x")
        (g / "clips").mkdir(exist_ok=True)
        (g / "clips" / "u-1.png").write_bytes(b"png")
        webext.add(self.app, self.pid, {})
        own = self.lib.own(self.pid).root
        for rel in ("xray.json", "memo.json", "tour.json", "guide.json", "something-new.json", "supp/appendix.pdf", "clips/u-1.png"):
            self.assertTrue((own / rel).is_file(), rel)
        self.assertFalse(g.exists())

    def test_recently_used_is_not_swept(self):
        webext.open_guest(self.lib, self.data, "a.pdf", {})
        g = webext.folder() / self.pid
        old = time.time() - 60 * 86400
        for f in g.rglob("*"):
            os.utime(f, (old, old))
        write_json_atomic(g / "item.json", {"last_opened": "2020-01-01T00:00:00+08:00"})
        os.utime(g / "item.json", (old, old))
        write_json_atomic(g / "chat.json", {"threads": []})  # 今天還在問
        self.assertEqual(webext.sweep(), 0)
        os.utime(g / "chat.json", (old, old))
        self.assertEqual((webext.sweep(), g.exists()), (1, False))

    def test_only_known_browsers_are_remembered(self):
        webext.seen.clear()
        webext.note_seen("2.1.0.18", "<img src=x onerror=alert(1)>")
        webext.note_seen("<b>", "Chrome")
        self.assertEqual(webext.seen, {})
        webext.note_seen("2.1.0.18", "Edge")
        self.assertEqual((webext.seen["browser"], webext.status()["browser"]), ("Edge", "Edge"))
        webext.seen.clear()


if __name__ == "__main__":
    unittest.main()
