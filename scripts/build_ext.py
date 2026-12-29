"""開發用：把瀏覽器擴充功能組到指定的資料夾（預設 dist/extension），Chrome 的「載入未封裝項目」選它。
    .venv/bin/python scripts/build_ext.py [資料夾] [--lang zh-TW|en]"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from easyread import extbuild  # noqa: E402

args = [a for a in sys.argv[1:] if not a.startswith("--")]
lang = sys.argv[sys.argv.index("--lang") + 1] if "--lang" in sys.argv else "zh-TW"
if lang in args:
    args.remove(lang)
out = extbuild.build(Path(args[0]) if args else Path(__file__).resolve().parent.parent / "dist" / "extension", lang)
print(out, f"{sum(p.stat().st_size for p in out.rglob('*') if p.is_file()) / 1e6:.1f} MB", len(list(out.rglob("*"))), "files")
