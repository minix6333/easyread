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
        self.assertEqual((d["unit"], d["poses"][0]["label"], d["color"]), (2.0, "待機", {"portal": "#a7f52b"}))  # 80 像素高、圖高 40
        self.assertTrue(d["poses"][0]["motion"] and not d["poses"][1]["motion"] and d["portal"].startswith("/sprite/pack/props/portal.png?v="))
        self.assertTrue((self.lib / "_sprite" / "pack.zip").is_file())

    def test_a_folder_around_everything(self):
        self.assertEqual(len(S.install(pack(top="素材/"))["poses"]), 1)

    def test_bad_ones(self):
        for name, data in {"不是 zip": b"hello", "空的": b"", "沒有角色": pack({"characters/idle.svg": SVG}).replace(b"characters", b"charakters"),
                           "腳本": pack({"characters/x.svg": SVG.replace("<path", "<script>1</script><path")}), "事件": pack({"characters/x.svg": SVG.replace("<path", '<path onload="x()"')}),
                           "外部連結": pack({"characters/x.svg": SVG.replace("<path", '<image href="https://evil/x.png"/><path')}), "假的圖": pack({"props/portal.png": b"GIF89a"})}.items():
            with self.subTest(name), self.assertRaises(ValueError):
                S.install(data)
        self.assertIsNone(S.info())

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
