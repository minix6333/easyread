"""介面字型（科技感那一套）：英文、數字 Geist，等寬 Geist Mono，中文 IBM Plex Sans TC。產物：easyread/web/fonts/*.woff2 和 easyread/web/css/fonts.css。

中文一種粗細就有 2.5 MB、四種十幾 MB，不能每開一頁都整份讀：常用字依字頻切成 a、b、c 三段（字頻照 Noto Sans TC 網頁版的分段順序，
介面上會出現的字全部放進 a），一般的頁面只會用到前一兩段；其餘的罕用字照編碼順序切成幾塊（range 寫一段連續的就好，樣式表才不會太大）。

三套都是 OFL 1.1（授權文字一起放在 fonts/）。要重做時：
    npm pack geist @ibm/plex-sans-tc @fontsource-variable/noto-sans-tc   # 各自解開到一個資料夾
    python -m venv v && v/bin/pip install fonttools brotli
    v/bin/python scripts/build_fonts.py <那個資料夾>
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT, CSS = ROOT / "easyread" / "web" / "fonts", ROOT / "easyread" / "web" / "css" / "fonts.css"
DASHES = (0x2014, 0x2015, 0x2025, 0x2026, 0x2027)  # 破折號、刪節號、間隔號：中文的是滿格、兩個連在一起不會斷，要用中文字型的（Geist 那邊把它們讓出來）
WEIGHTS = [("Light", 300), ("Regular", 400), ("Medium", 500), ("SemiBold", 600)]
TIERS = [("a", 1, 7), ("b", 8, 22), ("c", 23, 58)]  # 每一段包含 Noto 分段的第幾到第幾號
BLOCKS = [("r1", 0x2E80, 0x5BFF), ("r2", 0x5C00, 0x6BFF), ("r3", 0x6C00, 0x79FF), ("r4", 0x7A00, 0x87FF), ("r5", 0x8800, 0x9FFF), ("r6", 0xA000, 0x3FFFF)]  # 罕用字


def ranges(text: str) -> set[int]:
    out: set[int] = set()
    for part in text.split(","):
        a, _, b = part.strip()[2:].partition("-")
        out.update(range(int(a, 16), int(b or a, 16) + 1))
    return out


def compact(points: list[int]) -> str:
    runs: list[list[int]] = []
    for p in sorted(points):
        if runs and p == runs[-1][1] + 1:
            runs[-1][1] = p
        else:
            runs.append([p, p])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in runs)


def find(src: Path, pattern: str) -> Path:
    hits = sorted(p for p in src.rglob(pattern) if "hinted" not in p.as_posix() or "/hinted/" in p.as_posix())
    if not hits:
        raise SystemExit(f"找不到 {pattern}")
    return hits[0]


def cut(job):
    from fontTools import subset
    path, out, points = job
    opt = subset.Options()
    opt.flavor, opt.layout_features, opt.hinting, opt.notdef_outline, opt.drop_tables = "woff2", ["kern", "palt", "vert", "locl", "ccmp"], True, True, opt.drop_tables + ["meta"]
    font = subset.load_font(path, opt)
    s = subset.Subsetter(opt)
    s.populate(unicodes=points)
    s.subset(font)
    subset.save_font(font, out, opt)
    return Path(out).name, len(points), Path(out).stat().st_size


def main() -> int:
    from concurrent.futures import ProcessPoolExecutor

    from fontTools.ttLib import TTFont
    src = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    noto = next(p for p in src.rglob("index.css") if "noto-sans-tc" in p.as_posix()).read_text(encoding="utf-8")
    order: dict[int, set[int]] = {}
    for m in re.finditer(r"url\(\./files/([^)]+)\).*?unicode-range: ([^;]+);", noto, re.S):
        n = re.search(r"-(\d+)\.woff2$", m.group(1))
        if n:
            order[int(n.group(1))] = ranges(m.group(2))
    ui = {ord(c) for v in json.loads((ROOT / "easyread/web/i18n/zh-TW.json").read_text(encoding="utf-8")).values() for c in v}
    have = set(TTFont(find(src, "complete/woff2/hinted/IBMPlexSansTC-Regular.woff2")).getBestCmap())
    have = {c for c in have if c >= 0x2E80 or c in DASHES}  # 英文、數字、一般標點用 Geist 的
    left, parts = set(have), []
    for name, lo, hi in TIERS:
        want = set().union(*[v for k, v in order.items() if lo <= k <= hi])
        if name == "a":
            want |= ui | set(DASHES) | set(range(0x3000, 0x3040)) | set(range(0x3100, 0x3130)) | set(range(0xFF01, 0xFF66))  # 全形標點、注音
        got = sorted(want & left)
        left -= set(got)
        parts.append((name, got, compact(got)))
    rare = [(name, sorted(c for c in left if lo <= c <= hi), f"U+{lo:X}-{hi:X}") for name, lo, hi in BLOCKS]
    parts = [p for p in rare if p[1]] + parts[::-1]  # 後面寫的優先：罕用字的那幾塊範圍寫得寬，常用的三段寫在後面蓋過去

    css = ["/* 介面字型（scripts/build_fonts.py 產生，不要手改）：Geist、Geist Mono、IBM Plex Sans TC，都是 OFL 1.1，授權文字在 /web/fonts/。",
           "   中文照字頻切成五段，用到才載入；行高的數字跟 Geist 對齊（原檔的行距是一個字高，混排會把行撐開）。 */"]
    for file, family, pat in (("geist.woff2", "Geist", "Geist-Variable.woff2"), ("geist-mono.woff2", "Geist Mono", "GeistMono-Variable.woff2")):
        shutil.copyfile(find(src, pat), OUT / file)
        face = f'src: url(/web/fonts/{file}) format("woff2"); font-weight: 100 900; font-display: block;'
        css.append(f'@font-face {{ font-family: "{family}"; {face} unicode-range: U+0-2013, U+2016-2024, U+2028-2E7F; }}')
        css.append(f'@font-face {{ font-family: "{family} Latin"; {face} }}')  # 英文介面用這個：破折號、刪節號也是 Geist 的
    only = sys.argv[2] if len(sys.argv) > 2 else ""  # 只重做某一段（例如 a）
    jobs = []
    for style, weight in WEIGHTS:
        path = find(src, f"complete/woff2/hinted/IBMPlexSansTC-{style}.woff2")
        for name, points, span in parts:
            out = OUT / f"plex-tc-{weight}-{name}.woff2"
            if not only or name == only:
                jobs.append((str(path), str(out), points))
            css.append(f'@font-face {{ font-family: "Plex TC"; src: url(/web/fonts/{out.name}) format("woff2"); font-weight: {weight}; font-display: block; '
                       f'ascent-override: 100.5%; descent-override: 29.5%; line-gap-override: 0%; unicode-range: {span}; }}')
    total = 0
    with ProcessPoolExecutor(6) as pool:
        for name, n, size in pool.map(cut, jobs):
            total += size
            print(name, n, size // 1024, "KB", flush=True)
    stamp = lambda m: f"url(/web/fonts/{m[1]}?v={hashlib.sha256((OUT / m[1]).read_bytes()).hexdigest()[:8]})"  # 內容指紋：瀏覽器可以一直留著，重做過網址就不一樣
    CSS.write_text(re.sub(r"url\(/web/fonts/([^)]+)\)", stamp, "\n".join(css)) + "\n", encoding="utf-8")
    shutil.copyfile(next(p for p in src.rglob("LICENSE.txt") if "geist" in p.as_posix()), OUT / "Geist-LICENSE.txt")
    shutil.copyfile(next(p for p in src.rglob("LICENSE.txt") if "ibm-plex-sans-tc" in p.as_posix()), OUT / "IBM-Plex-LICENSE.txt")
    print("total", total // 1024, "KB; css", CSS.stat().st_size // 1024, "KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
