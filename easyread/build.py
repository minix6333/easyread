"""把阅读页和一篇论文打成单个 HTML：离线打开、发给别人看。

单文件里的修改存在浏览器；在页面“说明”里导出后，用 `easyread merge ID --from 导出.json` 并回文献库。
"""
from __future__ import annotations

import base64
import html as htmllib
import json
import re
from pathlib import Path

from . import derive, i18n, paths
from .config import WEB
from .store import Workspace

_LINK = re.compile(r'<link rel="stylesheet" href="/web/([^"?]+)(?:\?[^"]*)?"\s*/?>')
_SCRIPT = re.compile(r'<script src="/web/([^"?]+)(?:\?[^"]*)?"></script>')  # ?v=3：換版本時讓瀏覽器重新拿的記號，不是檔名的一部分


def _data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def _inline_css(rel: str) -> str:
    if rel == "css/fonts.css":
        return ""  # 介面字型十幾 MB，不塞進匯出的單一檔案：那裡用系統的字型
    path = WEB / rel
    css = path.read_text(encoding="utf-8")
    if "katex" in rel:  # 字体转成 data URI，离线也能显示公式
        css = re.sub(r"url\((fonts/[^)]+\.woff2)\)", lambda m: f"url({_data_uri(path.parent / m.group(1), 'font/woff2')})", css)
        css = re.sub(r",\s*url\(fonts/[^)]+\.(woff|ttf)\) format\(\"(woff|truetype)\"\)", "", css)
    return f"<style>{css}</style>"


def _script(rel: str) -> str:
    js = (WEB / rel).read_text(encoding="utf-8").replace("</script", "<\\/script")
    return f"<script>{js}</script>"


def build(ws: Workspace, out: Path | None = None, assets: Path | None = None, extra: dict | None = None, lang: str | None = None) -> Path:
    """assets：图片不内嵌、另存到这个目录（放到网站上时页面小很多，图按需加载）；extra：额外写进页面数据的内容；lang：界面语言，默认跟当前设置。"""
    page = i18n.inject((WEB / "reader.html").read_text(encoding="utf-8"), lang)
    page = _LINK.sub(lambda m: _inline_css(m.group(1)), page)
    page = _SCRIPT.sub(lambda m: _script(m.group(1)), page)
    page = page.replace('<link rel="icon" type="image/png" href="/web/favicon.png">', f'<link rel="icon" type="image/png" href="{_data_uri(WEB / "favicon.png", "image/png")}">')
    paper = ws.load("paper")
    images = {}
    rels = [p["img"] for p in paper.get("meta", {}).get("pages", [])] + [b["src"] for b in paper.get("blocks", []) if b.get("src")]
    for rel in rels:
        src = ws.root / rel
        if not src.exists():  # 文獻庫在雲端硬碟：頁面圖是本機快取（paths.derived），不在文件的資料夾裡；快取沒有就現做
            m = re.search(r"page-(\d+)\.", rel)
            src = derive.page_image(ws.root, int(m.group(1))) if m else None
        if not src or not src.exists():
            continue
        if assets:
            dst = assets / rel.replace("/", "-")
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(src.read_bytes())
            images[rel] = f"{assets.name}/{dst.name}"
        else:
            images[rel] = _data_uri(src, "image/webp")
    # 貼在筆記裡的圖片（clips/）：筆記、各頁筆記、整篇筆記裡提到的都帶上
    mimes = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"}
    for rel in sorted(set(re.findall(r"clips/[\w.\-]+", json.dumps(ws.load("reader"), ensure_ascii=False)))):
        src = ws.root / rel
        if not src.is_file() or src.suffix.lstrip(".").lower() not in mimes:
            continue
        if assets:
            dst = assets / rel.replace("/", "-")
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(src.read_bytes())
            images[rel] = f"{assets.name}/{dst.name}"
        else:
            images[rel] = _data_uri(src, mimes[src.suffix.lstrip(".").lower()])
    data = {n: ws.load(n) for n in ("discussion", "reader", "layout", "item")}
    # PDF 文字層用的字元座標：單檔版內嵌；放到網站上時另存成檔案按需載入
    chars = {}
    for p in paper.get("meta", {}).get("pages", []):
        f = paths.derived(ws.root, "extract") / f"page-{p['n']:03d}.chars.json"
        if not f.exists():
            continue
        if assets:
            dst = assets / f"chars-{p['n']:03d}.json"
            dst.write_bytes(f.read_bytes())
            chars[str(p["n"])] = f"{assets.name}/{dst.name}"
        else:
            chars[str(p["n"])] = json.loads(f.read_text(encoding="utf-8"))
    data.update({"paper": paper, "images": images, "chars": chars}, **(extra or {}))
    payload = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    page = page.replace("<!--PR:DATA-->", f'<script id="pr-data" type="application/json">{payload}</script>')
    title = paper.get("meta", {}).get("title_zh") or paper.get("meta", {}).get("title_en") or i18n.tr("论文")
    page = re.sub(r"<title>.*?</title>", f"<title>{htmllib.escape(title)}</title>", page, count=1)
    stem = re.sub(r'[\\/:*?"<>|]', "", paper.get("meta", {}).get("short_zh") or ws.id)
    out = out or ws.root / i18n.tr("{name}-离线版.html", name=stem)
    out.write_text(page, encoding="utf-8")
    return out
