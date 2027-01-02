"""文獻庫裡不屬於任何一份文件的資料：獨立筆記、快速記事、單字卡、測驗、閱讀時間（底線開頭的那幾個資料夾）。

更改文獻庫位置（cloudlib.move）和合併走散的文獻庫（cloudsync.absorb）時，這些也要跟著走——以前只複製文件，
換了位置以後筆記和快速記事都留在舊的資料夾裡，看起來像不見了。

- units：一份一份列出來（一份筆記是一個資料夾，其他的一張一個檔），目標沒有的就和文件一起複製、一起核對。
- merge：剩下的是兩邊都有的。一樣的略過；不一樣的兩份都留（筆記、記事、測驗另外變成一份新的）；
  單字卡併成一張（words.merged）；閱讀時間一天取多的那一邊（同一台電腦的紀錄複製過再各自用下去，相加會重複算）。
  只增加、不刪除，來源原封不動。
"""
from __future__ import annotations

import shutil
from pathlib import Path
from uuid import uuid4

from . import words
from .i18n import tr
from .log import log
from .store import read_json, write_json_atomic

NOTES, SHEETS, WORDS, EXAMS, STATS, SPRITE = "_notes", "_sheets", "_words", "_exams", "_stats", "_sprite"
FOLDERS = (NOTES, SHEETS, WORDS, EXAMS, STATS, SPRITE)
SKIP = (".tmp", ".lock")


def units(root: Path) -> list[Path]:
    """相對路徑：_notes/<id>（資料夾）、_notes/_folders.json、_sheets/<id>.json、_sheets/clips/<檔名>…"""
    out = []
    for name in FOLDERS:
        base = Path(root) / name
        if not base.is_dir():
            continue
        for p in sorted(base.iterdir()):
            if p.name.startswith(".") or p.name.endswith(SKIP):
                continue
            if name == SHEETS and p.is_dir():  # 貼上去的圖：一張一張算，兩邊都有 clips/ 時才補得齊
                out += [Path(name) / p.name / f.name for f in sorted(p.iterdir()) if f.is_file() and not f.name.startswith(".")]
            elif p.is_dir() if name == NOTES and not p.name.endswith(".json") else p.is_file():
                out.append(Path(name) / p.name)
    return out


def _json(p: Path) -> dict | None:
    try:
        d = read_json(p, None)
    except (OSError, ValueError):
        return None
    return d if isinstance(d, dict) else None


def _text(p: Path) -> str | None:
    try:
        return p.read_text(encoding="utf-8")
    except (OSError, ValueError):
        return None


def _same(a: Path, b: Path) -> bool:
    try:
        return a.stat().st_size == b.stat().st_size and a.read_bytes() == b.read_bytes()
    except OSError:
        return False


def _fill(src: Path, dst: Path) -> None:
    """資料夾裡 dst 沒有的檔案補過去（貼的圖、舊版本）。"""
    for f in src.rglob("*"):
        if f.is_file() and not f.name.startswith("."):
            to = dst / f.relative_to(src)
            if not to.exists():
                to.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, to)


def _note(src: Path, dst: Path) -> bool:
    """同一份筆記兩邊都有：內容一樣就補齊附件；不一樣另外放成一份，標題註明是副本。"""
    a, b = _text(src / "note.md"), _text(dst / "note.md")
    if a is None or not (src / "note.json").is_file():
        return False
    if a == b:
        for name in ("clips", "history"):
            if (src / name).is_dir():
                _fill(src / name, dst / name)
        return False
    nid = uuid4().hex[:12]
    tmp = dst.parent / f".{nid}.tmp"
    shutil.copytree(src, tmp)
    meta = _json(tmp / "note.json") or {}
    meta["id"] = nid
    meta["title"] = tr("{title}（副本）", title=meta.get("title") or tr("未命名"))
    write_json_atomic(tmp / "note.json", meta)
    tmp.rename(dst.parent / nid)
    return True


def _sheet(src: Path, dst: Path) -> bool:
    a, b = _json(src), _json(dst)
    if not a or not str(a.get("text") or "").strip() or (b and str(b.get("text") or "") == str(a.get("text") or "")):
        return False
    sid = uuid4().hex[:12]
    write_json_atomic(dst.parent / f"{sid}.json", {**a, "id": sid})
    return True


def _word(src: Path, dst: Path) -> bool:
    a, b = _json(src), _json(dst)
    if not a:
        return False
    if b is None and dst.exists():  # 目標那一份現在讀不到：不動它
        return False
    best = words.merged(b, a) if b else a
    if best == b:
        return False
    write_json_atomic(dst, best)
    return True


def _exam(src: Path, dst: Path) -> bool:
    a = _json(src)
    if not a or not isinstance(a.get("items"), list) or _same(src, dst):
        return False
    eid = uuid4().hex[:12]
    write_json_atomic(dst.parent / f"{eid}.json", {**a, "id": eid, "title": tr("{title}（副本）", title=a.get("title") or tr("未命名"))})
    return True


def _most(a: dict, b: dict) -> dict:
    """一天的紀錄取多的那一邊，欄位各自比。"""
    out = dict(b)
    for k in ("sec", "words"):
        v = max(int(a.get(k) or 0), int(b.get(k) or 0))
        if v or k in b:
            out[k] = v
    p = {k: max(int((a.get("p") or {}).get(k) or 0), int((b.get("p") or {}).get(k) or 0)) for k in {**(a.get("p") or {}), **(b.get("p") or {})}}
    if p:
        out["p"] = p
    return out


def _stat(src: Path, dst: Path) -> bool:
    a, b = _json(src), _json(dst)
    if not a or b is None:
        return False
    out = dict(b)
    for day, d in a.items():
        if isinstance(d, dict):
            out[day] = _most(d, out[day]) if isinstance(out.get(day), dict) else d
    if out == b:
        return False
    write_json_atomic(dst, out)
    return True


def _folders(src: Path, dst: Path) -> bool:
    """筆記分類的圖示和顏色：目標沒有的分類才補。"""
    a, b = _json(src) or {}, _json(dst)
    if b is None or not {k for k in a if k not in b}:
        return False
    write_json_atomic(dst, {**a, **b})
    return True


def merge(src: Path, dst: Path) -> dict:
    """把 src 的這些資料併進 dst，回傳每一種新增或更新了幾份。一份出錯只略過那一份。"""
    src, dst = Path(src), Path(dst)
    done: dict[str, int] = {}
    for rel in units(src):
        a, b = src / rel, dst / rel
        try:
            if not b.exists():
                b.parent.mkdir(parents=True, exist_ok=True)
                if a.is_dir():
                    tmp = b.parent / f".{uuid4().hex[:12]}.tmp"
                    shutil.copytree(a, tmp)
                    tmp.rename(b)
                else:
                    shutil.copy2(a, b)
                changed = True
            elif rel.parts[0] == NOTES:
                changed = _folders(a, b) if b.is_file() else _note(a, b)
            elif len(rel.parts) > 2:  # 記事裡貼的圖：檔名是隨機的，兩邊都有就是同一張
                changed = False
            else:
                changed = {SHEETS: _sheet, WORDS: _word, EXAMS: _exam, STATS: _stat, SPRITE: lambda _a, _b: False}[rel.parts[0]](a, b)  # 桌面精靈的素材包：兩邊都有就用目標的
        except (OSError, ValueError):
            log.warning("合併 %s 失敗，略過這一份", rel, exc_info=True)  # i18n-ok 記錄
            continue
        if changed and len(rel.parts) == 2:
            done[rel.parts[0]] = done.get(rel.parts[0], 0) + 1
    return done
