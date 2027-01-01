"""把擴充功能組成一個 Chrome／Edge 載得進去的資料夾（webext.py 叫、scripts/build_ext.py 開發時叫）。

閱讀介面和程式是同一份：從 web/reader.html 改出 reader.html——樣式和程式各併成一個檔（擴充功能每要一個檔都要經過它自己的背景，
一百個檔會慢），拿掉用不到的（錄音、譯文編輯、背景連線），加上擴充功能自己的（ext/page/）。擴充功能的規定：頁面裡不能有內嵌程式碼。
先組在旁邊的暫存資料夾，好了才整個換上去：Chrome 正在用的時候不會讀到一半新一半舊。"""
from __future__ import annotations

import json
import re
import shutil
import uuid
from pathlib import Path

from . import VERSION, i18n

WEB = Path(__file__).resolve().parent / "web"
EXT = WEB / "ext"
# 網頁上用不到的：保持連線（程式才需要）、上課錄音、改譯文、譯文語言、逐句對照、講稿
SKIP = {"common/presence.js", "reader/deck.js", "reader/record.js", "reader/editor.js", "reader/reading-language.js", "common/settings-web.js", "common/settings-sprite.js", "common/exam.js", "reader/talk-open.js"}
KEY = ("MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApjyZKe1kQht+2T7WJ8hIa4p1TN7zWY7SnhpkxFCzgoVQbJZh6boa8XcPijAg7iSF1oJYyyPpr1xPk+jQYVX1J5SEGSsoH9Leu/kaKtqhSbFcVNtOalugiBNK6DfXt6uu"
       "H5tJ13bAaqeRfnx6k9I7ZV7bzn+CaM83xHk7O9iuzKEQQ8TaKtnApHlWZrXvO1IThoubj72/EnD4m0vxw2CE0Xit0mEp94EAIc+luo+xLakPcLTeV6gpXRrDwreAvphYkzfDPoqWy/LLijJIG2AZcc7DOeWIWCtTydcBtJy7k8Y10Un9"
       "pZAQJam28icnwzLriV+68M1/8GZe/OMJOOxDTwIDAQAB")
COPY = ("fonts", "flux", "vendor/katex")  # 整個搬過去的（字型、底圖、公式）
ONE = ("favicon.png", "logo-glyph.svg", "logo-mark.webp", "logo-mark-dark.webp", "logo.svg")


def _scripts(html: str) -> list[str]:
    return [m for m in re.findall(r'<script src="/web/(js/[^"?]+|vendor/[^"?]+)[^"]*"></script>', html)]


def _bundle(files: list[str]) -> str:
    out = []
    for f in files:
        text = (WEB / f).read_text(encoding="utf-8")
        out.append(f"/* {f} */\n{text.rstrip()}\n;")
    return "\n".join(out)


def reader_page(lang: str) -> tuple[str, str, str]:
    """(reader.html, 併好的程式, 併好的樣式)"""
    html = (WEB / "reader.html").read_text(encoding="utf-8")
    js = [s for s in _scripts(html) if s.removeprefix("js/") not in SKIP and s != "js/common/prepaint.js" and "katex" not in s]
    css = re.findall(r'<link rel="stylesheet" href="/web/(css/[^"]+)">', html)
    html = re.sub(r'<link rel="stylesheet" href="/web/css/[^"]+">\n', "", html)
    html = re.sub(r'<script src="/web/[^"]+"></script>\n', "", html)
    head = ('<link rel="stylesheet" href="/web/css/ext.css">\n<link rel="stylesheet" href="/ext/viewer.css">\n'
            '<script src="/ext/boot.js"></script>\n<script src="/web/js/common/prepaint.js"></script>\n</head>')
    html = html.replace("</head>", head, 1)
    tail = "".join(f'<script src="{s}"></script>\n' for s in ("/web/vendor/katex/katex.min.js", "/web/js/ext.js", "/ext/viewer.js", "/ext/settings.js"))
    html = html.replace("</body>", tail + "</body>", 1)
    if "</body>" not in html:
        html = html.rstrip() + "\n" + tail
    return i18n.inject(html, lang), _bundle(js), "\n".join(f"/* {c} */\n" + (WEB / c).read_text(encoding="utf-8").rstrip() for c in css)


NOT_SHELL = ("js/shell.js", "js/palette.js", "js/overview.js", "js/shell-fx.js", "js/shell-sheets.js", "js/common/prepaint.js")  # 分頁列、總覽、快速開啟、快速記事：程式才要的


def _shell_page(lang: str, name: str, js: str, keep: tuple = ()) -> tuple[str, str]:
    """從 web/shell.html 改的一頁：樣式照舊，程式換成打包好的那一支。"""
    html = (WEB / "shell.html").read_text(encoding="utf-8")
    css = re.findall(r'<link rel="stylesheet" href="/web/(css/[^"]+)">', html)
    html = re.sub(r'<link rel="stylesheet" href="/web/css/[^"]+">\n', "", html)
    html = re.sub(r'<script src="/web/[^"]+"></script>\n', "", html)
    for x in ('<div id="boot" aria-hidden="true"><i class="foli-mark hero"></i></div>\n', '<div id="tabs" role="tablist"></div>\n', '<div id="panes"></div>\n', '<div id="frames"></div>\n'):
        if not any(k in x for k in keep):
            html = html.replace(x, "")
    html = html.replace("</head>", '<link rel="stylesheet" href="/web/css/ext-frame.css">\n<link rel="stylesheet" href="/ext/shell.css">\n<script src="/web/js/common/prepaint.js"></script>\n</head>', 1)
    html = html.replace("<body>", f'<body class="{name}">', 1)
    html = html.replace("</body>", "".join(f'<script src="{x}"></script>\n' for x in js.split()) + "</body>", 1)
    return i18n.inject(html, lang), "\n".join(f"/* {c} */\n" + (WEB / c).read_text(encoding="utf-8").rstrip() for c in css)


def frame_page(lang: str) -> tuple[str, str, str]:
    """閱讀頁的外框 frame.html：底下的流體，加上和側邊欄說話的那一支（page/shell.js）。外部 AI 不在這裡，在 side.html。"""
    js = [s for s in _scripts((WEB / "shell.html").read_text(encoding="utf-8")) if s not in NOT_SHELL and not s.startswith("js/dock")]
    html, css = _shell_page(lang, "xframe-page", "/web/js/ext-frame.js /ext/shell.js", ("frames", "panes"))  # panes：閱讀頁靠它認出自己在外殼裡（frame-bridge.js）
    return html, _bundle(js), css


def side_page(lang: str) -> tuple[str, str]:
    """瀏覽器側邊欄的外部 AI side.html：程式右邊那一欄的幾支照原樣用；前面先放 webview.js（瀏覽器裡沒有桌面版的 <webview>，做一個一樣的）。"""
    js = [s for s in _scripts((WEB / "shell.html").read_text(encoding="utf-8")) if s not in NOT_SHELL]
    at = js.index("js/dock-ai.js")
    html, _ = _shell_page(lang, "xside", "/web/js/ext-side.js /ext/side.js")
    return html, _bundle(js[:at]) + "\n/* ext/page/webview.js */\n" + (EXT / "page/webview.js").read_text(encoding="utf-8") + "\n;" + _bundle(js[at:])


def manifest() -> dict:
    from .webext import ext_version
    m = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    m.update(version=ext_version(), version_name=VERSION, key=KEY)
    return m


def build(dest: Path, lang: str | None = None) -> Path:
    dest = Path(dest)
    lang = lang or i18n.lang()
    tmp = dest.with_name(f".{dest.name}.{uuid.uuid4().hex[:8]}")
    tmp.mkdir(parents=True)
    try:
        for d in COPY:
            shutil.copytree(WEB / d, tmp / "web" / d)
        for f in ONE:
            shutil.copy2(WEB / f, tmp / "web" / f)
        html, js, css = reader_page(lang)
        fhtml, fjs, fcss = frame_page(lang)
        shtml, sjs = side_page(lang)
        for rel, text in {"side.html": shtml, "web/js/ext-side.js": sjs, "frame.html": fhtml, "web/js/ext-frame.js": fjs, "web/css/ext-frame.css": fcss, "reader.html": html, "web/js/ext.js": js, "web/css/ext.css": css, "web/js/common/prepaint.js": (WEB / "js/common/prepaint.js").read_text(encoding="utf-8")}.items():
            p = tmp / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
        shutil.copytree(EXT / "lib", tmp / "lib")
        shutil.copytree(EXT / "engine", tmp / "engine")
        shutil.copytree(EXT / "icons", tmp / "icons")
        shutil.copytree(EXT / "page", tmp / "ext")
        shutil.copytree(EXT / "_locales", tmp / "_locales")
        shutil.copy2(EXT / "bg.js", tmp / "bg.js")
        shutil.copy2(EXT / "guest.js", tmp / "guest.js")
        shutil.copy2(EXT / "inplace.js", tmp / "inplace.js")
        # 放進網頁的那一支不能用模組：把認網址的那幾個函式直接接在前面，包在一起不外漏
        sites = re.sub(r"^export (?=function|const)", "", (EXT / "lib/sites.js").read_text(encoding="utf-8"), flags=re.M)
        (tmp / "site.js").write_text("(function () {\n" + sites + "\n" + (EXT / "site.js").read_text(encoding="utf-8") + "\n})();\n", encoding="utf-8")
        (tmp / "dock-guest.js").write_text((WEB / "js/dock-guest.js").read_text(encoding="utf-8"), encoding="utf-8")
        (tmp / "web/js/sheets").mkdir(parents=True, exist_ok=True)
        shutil.copy2(WEB / "js/sheets/gl.js", tmp / "web/js/sheets/gl.js")  # 飛的紙（common/paper3d.js）要用到才載
        shutil.copy2(tmp / "dock-guest.js", tmp / "web/js/dock-guest.js")  # dock-ai.js 會去拿（網站裡的那一份由 manifest 放）
        for f in ("shelf.html", "popup.html", "away.html"):  # 書架、彈出面板、「這一頁在程式裡」：一樣要有文字的翻譯
            (tmp / f).write_text(i18n.inject((EXT / f).read_text(encoding="utf-8"), lang), encoding="utf-8")
        (tmp / "web/js/kit.js").write_text(_bundle(["js/common/i18n.js", "js/common/util.js", "js/common/tips.js", "js/common/motion.js", "js/common/fx.js", "js/common/art.js", "js/common/flux.js", "js/common/icons-extra.js", "js/common/confirm.js"]), encoding="utf-8")
        (tmp / "web/css/kit.css").write_text("\n".join((WEB / c).read_text(encoding="utf-8") for c in ("css/fonts.css", "css/base.css", "css/craft.css", "css/foli.css", "css/fx.css", "css/icons.css", "css/themes.css", "css/flux.css", "css/looks.css", "css/accent.css")), encoding="utf-8")
        (tmp / "manifest.json").write_text(json.dumps(manifest(), ensure_ascii=False, indent=2), encoding="utf-8")
        _swap(tmp, dest)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return dest


def _swap(tmp: Path, dest: Path) -> None:
    """Chrome 記的是資料夾的路徑：資料夾本身不能不見，換裡面的東西（Windows 上正被讀著的檔案刪不掉，就蓋過去）。"""
    dest.mkdir(parents=True, exist_ok=True)
    new = {p.relative_to(tmp) for p in tmp.rglob("*") if p.is_file()}
    for rel in sorted(new, key=lambda r: r.name == "manifest.json"):  # manifest 最後：版本號變了，其他都已經是新的
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        data = (tmp / rel).read_bytes()
        if not out.exists() or out.read_bytes() != data:
            out.write_bytes(data)
    for p in sorted(dest.rglob("*"), reverse=True):
        rel = p.relative_to(dest)
        try:
            if p.is_file() and rel not in new:
                p.unlink()
            elif p.is_dir() and not any(p.iterdir()):
                p.rmdir()
        except OSError:
            pass
    shutil.rmtree(tmp, ignore_errors=True)
