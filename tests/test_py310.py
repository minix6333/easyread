"""支援的最舊版本是 Python 3.10：f-string 的大括號裡不能有反斜線、不能用和外面一樣的引號、不能有註解（3.12 才可以）。
開發的電腦是新版，寫了也不會有感覺，推上去才在舊版掛掉——所以在這裡先看一遍。"""
import io
import sys
import tokenize
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def too_new(src: str) -> list[int]:
    """只有 3.12 以後讀得進去的 f-string 在第幾行。"""
    bad, stack = [], []
    for t in tokenize.generate_tokens(io.StringIO(src).readline):
        if t.type == tokenize.FSTRING_START:
            q = t.string.lstrip("rRfFbB")
            if stack and stack[-1][1] and len(stack[-1][0]) == 1 and q == stack[-1][0]:
                bad.append(t.start[0])
            stack.append([q, 0])
        elif t.type == tokenize.FSTRING_END:
            stack.pop()
        elif stack and t.type == tokenize.OP and t.string in "{}":
            stack[-1][1] += 1 if t.string == "{" else -1
        elif stack and stack[-1][1] and t.type != tokenize.FSTRING_MIDDLE:
            if "\\" in t.string or t.type == tokenize.COMMENT or (t.type == tokenize.STRING and len(stack[-1][0]) == 1 and stack[-1][0] in t.string):
                bad.append(t.start[0])
    return bad


@unittest.skipIf(sys.version_info < (3, 12), "舊版自己就會在匯入時說")
class OldPython(unittest.TestCase):
    def test_finds_them(self):
        self.assertEqual(too_new('a = f"{x}"\nb = f"{chr(10).join(y)}"\nc = f"{z!r:>4}"\n'), [])
        self.assertEqual(too_new("a = f'{\"\\\\n\".join(x)}'\nb = f\"{d[\"k\"]}\"\n"), [1, 2])

    def test_every_file_reads_on_310(self):
        bad = {}
        for folder in ("easyread", "scripts", "tests"):
            for p in sorted((ROOT / folder).rglob("*.py")):
                lines = too_new(p.read_text(encoding="utf-8"))
                if lines:
                    bad[str(p.relative_to(ROOT))] = lines
        self.assertEqual(bad, {})


if __name__ == "__main__":
    unittest.main()
