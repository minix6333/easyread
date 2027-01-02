"""桌面精靈的角色素材包（spritepack.py）：收什麼、不收什麼、跟著文獻庫到別台電腦。素材是測試自己畫的方塊。"""
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from easyread import config, spritepack as S

SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 0 20 40"><g id="eyes"/><path d="M0 0h10v40z"/></svg>'


def pack(files=None, top="", **more):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in {"characters/idle.svg": SVG, "motion/idle.svg": SVG, "props/portal.png": b"\x89PNG....", "tokens.json": json.dumps({"px": {"idleH": 80}, "color": {"portal": "#A7F52B", "ink": "red"}}),
                     "states.json": json.dumps([{"id": "idle", "label": "待機"}]), **(files or {}), **more}.items():
            z.writestr(top + k, v)
    return b.getvalue()


class Pack(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.home, self.lib = Path(t.name) / "home", Path(t.name) / "lib"
        (self.home / "sprite").mkdir(parents=True)
        self.lib.mkdir()
        p = mock.patch.object(config, "HOME", self.home)
        p.start()
        self.addCleanup(p.stop)
        S._seen.clear()

    def test_install_and_what_the_page_gets(self):
        self.assertIsNone(S.info())
        d = S.install(pack({"characters/wow.svg": SVG}), self.lib)
        self.assertEqual([p["id"] for p in d["poses"]], ["idle", "wow"])
        self.assertEqual((d["unit"], d["poses"][0]["label"], d["color"]), (2.2, "待機", {"portal": "#a7f52b"}))  # 一律站 88 像素高（腳底才踩得到地），圖高 40
        self.assertTrue(d["poses"][0]["motion"] and not d["poses"][1]["motion"] and d["portal"].startswith("/sprite/pack/props/portal.png?v="))
        self.assertTrue((self.lib / "_sprite" / "pack.zip").is_file())

    def test_a_folder_around_everything(self):
        self.assertEqual(len(S.install(pack(top="素材/"))["poses"]), 1)

    def test_bad_ones(self):
        for name, data in {"不是 zip": b"hello", "空的": b"", "沒有角色": pack({"characters/idle.svg": SVG}).replace(b"characters", b"charakters"),
                           "腳本": pack({"characters/x.svg": SVG.replace("<path", "<script>1</script><path")}), "事件": pack({"characters/x.svg": SVG.replace("<path", '<path onload="x()"')}),
                           "外部連結": pack({"characters/x.svg": SVG.replace("<path", '<image href="https://evil/x.png"/><path')}), "假的圖": pack({"props/portal.png": b"GIF89a"}),
                           "實體": pack({"characters/x.svg": '<!DOCTYPE svg [<!ENTITY x "<g o&#110;load=\'1\'/>">]>' + SVG.replace("<path", "&x;<path")}), "尺寸看不懂": pack({"characters/idle.svg": SVG.replace("-10 0 20 40", "0 0 20 1.2.3")}),
                           "加了前綴的腳本": pack({"characters/x.svg": SVG.replace("<path", '<x:script xmlns:x="http://www.w3.org/2000/svg">1</x:script><path')}), "沒有尺寸": pack({"characters/x.svg": SVG.replace('viewBox="-10 0 20 40"', "")})}.items():
            with self.subTest(name), self.assertRaises(ValueError):
                S.install(data)
        self.assertIsNone(S.info())

    def test_sizes_are_counted_not_believed(self):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_BZIP2) as z:  # 壓縮率高得離譜的格式：不收
            z.writestr("characters/idle.svg", SVG)
        with self.assertRaises(ValueError):
            S.install(b.getvalue())
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("characters/idle.svg", SVG + " " * (S.MAX_SVG + 10))
        with self.assertRaises(ValueError):
            S.install(b.getvalue())
        deep = "[" * 200000 + "]" * 200000  # 巢狀太深的 JSON：當成沒有，不能把整個 /api/sprite 弄壞
        self.assertEqual(S.install(pack({"tokens.json": deep}))["color"], {})

    def test_a_damaged_folder_is_just_missing(self):
        S.install(pack())
        (S.folder() / "characters" / "idle.svg").write_text("<svg/>", encoding="utf-8")
        self.assertIsNone(S.info())

    def test_failing_halfway_keeps_the_old_one(self):
        S.install(pack())
        was, real, calls = S.info()["v"], Path.rename, []

        def locked(a, b):
            calls.append(a)
            if ".tmp" in a.name:
                raise PermissionError("busy")
            return real(a, b)
        with mock.patch.object(Path, "rename", locked), mock.patch.object(S.time, "sleep"), self.assertRaises(ValueError):
            S.install(pack({"characters/wow.svg": SVG}))
        self.assertEqual(S.info()["v"], was)
        self.assertEqual([x.name for x in S.folder().parent.iterdir() if x.name.startswith("pack.")], [])

    def test_library_copy_is_retried_and_the_old_one_does_not_come_back(self):
        S.install(pack(), self.lib)
        new = pack({"characters/wow.svg": SVG})
        with mock.patch.object(S, "_push", side_effect=OSError("offline")):
            S.install(new, self.lib)
            S._seen.clear()
            S.sync(self.lib)  # 還是不能寫：至少不要把舊的裝回來
        self.assertEqual(len(S.info()["poses"]), 2)
        S.sync(self.lib)
        self.assertEqual((self.lib / "_sprite" / "pack.zip").read_bytes(), new)
        self.assertFalse(S._later().exists())
        self.assertEqual(len(S.info()["poses"]), 2)

    def test_a_read_that_failed_is_tried_again(self):
        (self.lib / "_sprite").mkdir()
        f = self.lib / "_sprite" / "pack.zip"
        f.write_bytes(pack())
        with mock.patch.object(Path, "read_bytes", side_effect=OSError("still downloading")):
            S.sync(self.lib)
        self.assertIsNone(S.info())
        S.sync(self.lib)
        self.assertIsNotNone(S.info())

    def test_never_leaves_its_folder(self):
        S.install(pack({"../../evil.svg": SVG, "characters/../../e.svg": SVG, "characters/.hid.svg": SVG, "run.sh": "x"}))
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ["sprite"])
        self.assertFalse(list(self.home.rglob("*evil*")) + list(self.home.rglob("run.sh")))
        for rel in ("../../config.json", "characters/../tokens.json", ".sha", "characters/idle.svg/", ""):
            self.assertIsNone(S.path(rel), rel)
        self.assertEqual(S.path("characters/idle.svg").name, "idle.svg")

    def test_other_computer_gets_it_from_the_library(self):
        data = pack()
        S.install(data, self.lib)
        other = self.home.parent / "other"
        (other / "sprite").mkdir(parents=True)
        S._seen.clear()
        with mock.patch.object(config, "HOME", other):
            S.sync(self.lib)
            self.assertEqual(len(S.info()["poses"]), 1)
            S.remove(self.lib)
            self.assertIsNone(S.info())
            (self.lib / "_sprite" / "pack.zip").write_bytes(data)  # 別台又同步過來同一份：移除過的不再裝回來
            S._seen.clear()
            S.sync(self.lib)
            self.assertIsNone(S.info())
            S.allow(data)
            S.install(data, self.lib)
            self.assertIsNotNone(S.info())


if __name__ == "__main__":
    unittest.main()
