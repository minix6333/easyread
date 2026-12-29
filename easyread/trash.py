"""回收站：删掉的论文整个文件夹挪到 文献库/.trash/<id>-<时间>，可以恢复、彻底删除、清空。
獨立筆記（notes.py）刪掉時也進這裡，名字是 note-<id>-<時間>；復原時放回 _notes/<id>。

徹底刪除一定要「按了就沒有」。Windows 上檔案被別的程式開著（雲端硬碟正在上傳、防毒正在掃）或是唯讀的就刪不掉，
以前整個動作因此失敗、那一項一直留在回收站裡。現在先在資料夾裡放一個記號（GONE）——清單馬上不再列它、別台電腦同步到也一樣——
刪得掉的當場刪，刪不掉的在背景隔一段時間再試（later），下次打開程式也會再清一次（sweep）。"""
from __future__ import annotations

import os
import re
import shutil
import stat
import threading
import time
from datetime import datetime
from pathlib import Path

from . import library
from .i18n import tr
from .log import log
from .store import read_json

_NAME = re.compile(r"^(note-)?([0-9a-f]{12})-(\d{14})$")
GONE = ".purged"  # 記號檔：已經徹底刪除，只剩被占用的檔案還沒清掉
RETRY = (3, 10, 30, 120, 600)  # 背景重試：隔幾秒
_running: set[str] = set()
_guard = threading.Lock()


def _dir(root: Path) -> Path:
    return root / ".trash"


def _entries(root: Path) -> list[Path]:
    return [p for p in _dir(root).glob("*") if _NAME.match(p.name) and p.is_dir()] if _dir(root).is_dir() else []


def _entry(root: Path, name: str) -> Path:
    p = _dir(root) / name if _NAME.match(name or "") else None
    if not p or not p.is_dir() or (p / GONE).exists():
        raise ValueError(tr("回收站里没有这一项"))
    return p


def items(root: Path) -> list[dict]:
    out = []
    for p in _entries(root):
        m = _NAME.match(p.name)
        if (p / GONE).exists():
            continue
        deleted = datetime.strptime(m.group(3), "%Y%m%d%H%M%S").isoformat(timespec="seconds")
        if m.group(1):  # 筆記
            note = read_json(p / "note.json", {}) or {}
            out.append({"name": p.name, "id": m.group(2), "kind": "note", "title": note.get("title") or "", "title_zh": "", "title_en": "", "authors": "",
                        "icon": note.get("icon") or "", "color": note.get("color") or "", "deleted": deleted})
            continue
        meta = (read_json(p / "paper.json", {}) or {}).get("meta", {})
        out.append({"name": p.name, "id": m.group(2), "kind": "paper", "title_zh": meta.get("title_zh", ""), "title_en": library.nice_title(meta.get("title_en", ""), meta.get("source", "")),
                    "authors": meta.get("authors", ""), "deleted": deleted})
    return sorted(out, key=lambda x: x["deleted"], reverse=True)


def restore(root: Path, name: str) -> str:
    src = _entry(root, name)
    m = _NAME.match(name)
    pid = m.group(2)
    if m.group(1):  # 筆記放回 _notes/<id>
        dest = root / "_notes" / pid
        if dest.exists():
            raise ValueError(tr("已經有一份同樣的筆記了"))
        dest.parent.mkdir(exist_ok=True)
        shutil.move(str(src), dest)
        return pid
    if (root / pid).exists():
        raise ValueError(tr("文献库里已经有这篇论文了（可能后来又导入过一次）"))
    shutil.move(str(src), root / pid)
    return pid


# ---------- 徹底刪除 ----------
def _remove(fn, path: str) -> bool:
    """刪一個檔案或空資料夾。唯讀的先解開再刪；已經不在了算刪好。"""
    for again in (False, True):
        try:
            fn(path)
            return True
        except FileNotFoundError:
            return True
        except PermissionError:
            if again:
                return False
            try:
                os.chmod(path, stat.S_IRWXU)
            except OSError:
                return False
        except OSError:  # 資料夾裡又冒出東西（同步程式放的 desktop.ini）、正忙：下一輪再來
            return False
    return False


def _wipe(p: Path) -> bool:
    """把整個資料夾刪掉，刪不掉的跳過、其他的照刪。記號檔留到最後：還有東西沒刪掉時它要一直在。"""
    clean, mark = True, str(p / GONE)
    for base, dirs, files in os.walk(p, topdown=False):
        for f in files:
            path = os.path.join(base, f)
            if path != mark:
                clean = _remove(os.unlink, path) and clean
        for d in dirs:
            path = os.path.join(base, d)
            clean = _remove(os.unlink if os.path.islink(path) else os.rmdir, path) and clean
    return clean and _remove(os.unlink, mark) and _remove(os.rmdir, str(p))


def _purge(p: Path, wait: float) -> bool:
    try:
        (p / GONE).write_text(datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
    except OSError as e:  # 連記號都放不進去：照樣盡量刪
        log.warning("回收站：放不了記號 %s：%s", p.name, e)
    end = time.monotonic() + wait
    while not _wipe(p):
        if time.monotonic() >= end:
            return False
        time.sleep(0.2)
    return True


def purge(root: Path, name: str) -> dict:
    """彻底删掉回收站里的一篇。busy：還有檔案被別的程式開著，之後在背景清掉（清單上已經沒有它了）。"""
    done = _purge(_entry(root, name), 1.2)
    if not done:
        later(root)
    return {"deleted": 1, "busy": 0 if done else 1}


def empty(root: Path) -> dict:
    """清空回收站，返回删掉了几篇。"""
    targets = [p for p in _entries(root) if not (p / GONE).exists()]
    busy = sum(not _purge(p, 0.2) for p in targets)
    if busy:
        later(root)
    return {"deleted": len(targets), "busy": busy}


def sweep(root: Path) -> int:
    """清掉上次沒刪乾淨的（有記號的），回還剩幾項。"""
    return sum(not _wipe(p) for p in _entries(root) if (p / GONE).exists())


def later(root: Path) -> None:
    """在背景隔幾秒再清一次，一直清不掉就等下次打開程式。同一個文獻庫同時只跑一個。"""
    key = str(root)
    with _guard:
        if key in _running:
            return
        _running.add(key)

    def run():
        try:
            for s in RETRY:
                time.sleep(s)
                if not sweep(root):
                    return
            log.info("回收站：還有檔案被占用，下次打開再清 %s", root)
        except OSError as e:  # 文獻庫剛好搬走、雲端硬碟沒掛上
            log.info("回收站：這次沒清成 %s", e)
        finally:
            with _guard:
                _running.discard(key)

    threading.Thread(target=run, name="trash-sweep", daemon=True).start()
