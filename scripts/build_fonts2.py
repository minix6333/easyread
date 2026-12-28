"""另外兩套中文字（設定 → 外觀 → 字：書卷、圓潤；閱讀頁 Aa 的明體、圓體）：思源宋體（Noto Serif TC）、昭源環方（Chiron GoRound TC），
配英文的 Newsreader、Nunito。都是可變字型、OFL 1.1。以前選明體、圓體是用系統的：Mac 有，Windows 沒有，兩台看起來不一樣。

照 build_fonts.py 的切法（同一份 unicode-range，從 css/fonts.css 讀出來），用到哪一段才載入。只留 400–700 的粗細、常用的那三段。
    venv/bin/python scripts/build_fonts2.py <放著 NotoSerifTC.ttf、ChironGoRoundTC.ttf、Newsreader.ttf、Nunito.ttf 和 *-OFL.txt 的資料夾>
產物：web/fonts/{serif,round}-tc-*.woff2、newsreader.woff2、nunito.woff2、css/fonts-more.css
"""
import hashlib
import re
import shutil
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT, CSS = ROOT / "easyread/web/fonts", ROOT / "easyread/web/css/fonts-more.css"
FAMILIES = [("NotoSerifTC.ttf", "serif-tc", "Foli Serif TC", (400, 700)), ("ChironGoRoundTC.ttf", "round-tc", "Foli Round TC", (400, 700))]
LATIN = [("Newsreader.ttf", "newsreader", "Newsreader", {"wght": (400, 700), "opsz": 24}), ("Nunito.ttf", "nunito", "Nunito", {"wght": (400, 700)})]
KEEP = ("a", "b", "c")  # 常用的五千多字；罕用字退回 Plex／系統字型（全部放進來兩套要 25 MB）


def points(span: str) -> list[int]:
    out: list[int] = []
    for part in span.split(","):
        a, _, b = part.strip()[2:].partition("-")
        out.extend(range(int(a, 16), int(b or a, 16) + 1))
    return out


def options():
    from fontTools import subset
    o = subset.Options()
    o.flavor, o.layout_features, o.hinting, o.notdef_outline = "woff2", ["kern", "palt", "locl", "ccmp", "liga", "calt", "mark", "mkmk"], False, True
    o.drop_tables += ["meta", "BASE", "vhea", "vmtx", "VORG", "VVAR"]
    return o


def cut(job) -> tuple[str, int]:
    from fontTools import subset
    path, out, pts = job
    o = options()
    font = subset.load_font(path, o)
    s = subset.Subsetter(o)
    s.populate(unicodes=pts)
    s.subset(font)
    subset.save_font(font, out, o)
    return Path(out).name, Path(out).stat().st_size


def slim(job) -> str:
    """先把整份字型縮到「只要這些字、只留要的粗細」，再切小段（五十 MB 的原檔切八次太慢）。"""
    from fontTools import subset
    from fontTools.varLib import instancer
    path, out, pts, axes = job
    o = options()
    o.flavor = None
    font = subset.load_font(path, o)
    s = subset.Subsetter(o)
    s.populate(unicodes=pts)
    s.subset(font)
    instancer.instantiateVariableFont(font, axes, inplace=True)
    font.save(out)
    return out


def main() -> int:
    src = Path(sys.argv[1])
    css = (ROOT / "easyread/web/css/fonts.css").read_text(encoding="utf-8")
    spans = {m.group(1): m.group(2) for m in re.finditer(r"plex-tc-500-(\w+)\.woff2[^}]*?unicode-range: ([^;]+);", css)}
    order = [k for k in spans if k in KEEP]
    wanted = sorted({p for k in order for p in points(spans[k])})
    tmp = Path(tempfile.mkdtemp(prefix="foli-fonts-", dir=src))
    lines = ["/* 書卷、圓潤兩套字（scripts/build_fonts2.py 產生，不要手改）：Noto Serif TC、Chiron GoRound TC、Newsreader、Nunito，OFL 1.1，授權文字在 /web/fonts/。用到才載入。 */"]
    total = 0
    with ProcessPoolExecutor(4) as pool:
        slims = list(pool.map(slim, [(str(src / f), str(tmp / f), wanted, {"wght": w}) for f, _, _, w in FAMILIES] + [(str(src / f), str(tmp / f), list(range(0x20, 0x2E7F)), ax) for f, _, _, ax in LATIN]))
        print("slim", [Path(s).stat().st_size // 1024 for s in slims], "KB", flush=True)
        jobs = [(str(tmp / f), str(OUT / f"{out}-{k}.woff2"), points(spans[k])) for f, out, _, _ in FAMILIES for k in order]
        jobs += [(str(tmp / f), str(OUT / f"{out}.woff2"), list(range(0x20, 0x2E7F))) for f, out, _, _ in LATIN]
        for name, size in pool.map(cut, jobs):
            total += size
            print(name, size // 1024, "KB", flush=True)
    stamp = lambda n: f"/web/fonts/{n}?v={hashlib.sha256((OUT / n).read_bytes()).hexdigest()[:8]}"
    for _, out, family, _ in LATIN:
        lines.append(f'@font-face {{ font-family: "{family}"; src: url({stamp(out + ".woff2")}) format("woff2"); font-weight: 400 700; font-display: swap; unicode-range: U+0-2013, U+2016-2024, U+2028-2E7F; }}')
    for f, out, family, _ in FAMILIES:
        for k in order:
            lines.append(f'@font-face {{ font-family: "{family}"; src: url({stamp(f"{out}-{k}.woff2")}) format("woff2"); font-weight: 400 700; font-display: swap; ascent-override: 100.5%; descent-override: 29.5%; line-gap-override: 0%; unicode-range: {spans[k]}; }}')
        shutil.copyfile(src / f.replace(".ttf", "-OFL.txt"), OUT / f.replace(".ttf", "-OFL.txt"))
    for f, *_ in LATIN:
        shutil.copyfile(src / f.replace(".ttf", "-OFL.txt"), OUT / f.replace(".ttf", "-OFL.txt"))
    CSS.write_text("\n".join(lines) + "\n", encoding="utf-8")
    shutil.rmtree(tmp)
    print("total", total // 1024, "KB; css", CSS.stat().st_size // 1024, "KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
