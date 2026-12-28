"""上課錄音：存在文件資料夾的 audio/，一段錄音兩個檔：<id>.webm（聲音）、<id>.json（什麼時候錄的、多長、什麼時候翻到第幾頁）。

錄的時候先寫在這台電腦的快取（cache_dir/audio），停了才搬進文件資料夾——雲端硬碟才不會每四秒同步一次半個檔。
頁面一小段一小段送（append），每段帶著「前面已經有幾個位元組」：斷線重送不會重複也不會漏。
中途關掉視窗、當機：聲音和翻頁的時間點都已經在快取裡，下次打開這份文件時自動收好（recover），不會不見。
"""
from __future__ import annotations

import re
import shutil
import time
from pathlib import Path

from . import paths
from .i18n import tr
from .store import Workspace, now_iso, read_json, write_json_atomic

DIR = "audio"
_ID = re.compile(r"[a-z0-9]{6,24}")
MAX = 400 * 1024 * 1024
STALE = 120  # 這麼多秒沒有新的聲音進來：當作中斷了


def _live(ws: Workspace) -> Path:
    return paths.cache_dir(ws.root) / DIR


def _check(rid: str) -> str:
    if not _ID.fullmatch(str(rid or "")):
        raise ValueError(tr("不認得這段錄音"))
    return str(rid)


def _clean(meta: dict) -> dict:
    marks = []
    for m in (meta.get("marks") or [])[:5000]:
        try:
            marks.append([round(max(0.0, float(m[0])), 1), int(m[1])])
        except (TypeError, ValueError, IndexError):
            continue
    clock = []
    for m in (meta.get("clock") or [])[:500]:  # [現在幾點（毫秒）, 那時錄到第幾秒]：暫停過也對得回去，筆記才知道是講到哪裡時寫的
        try:
            clock.append([int(m[0]), round(float(m[1]), 1)])
        except (TypeError, ValueError, IndexError):
            continue
    try:
        dur = round(max(0.0, float(meta.get("dur") or 0)), 1)
    except (TypeError, ValueError):
        dur = 0.0
    return {"name": " ".join(str(meta.get("name") or "").split())[:80], "at": str(meta.get("at") or now_iso())[:40], "dur": dur, "marks": marks, "clock": clock,
            "stars": [round(float(x), 1) for x in (meta.get("stars") or [])[:300] if isinstance(x, (int, float))]}


def append(ws: Workspace, rid: str, at: int, data: bytes) -> dict:
    """接一段聲音。at：頁面以為已經存了多少；對不上就回實際的大小，請它從那裡重送。"""
    p = _live(ws) / f"{_check(rid)}.webm"
    p.parent.mkdir(parents=True, exist_ok=True)
    size = p.stat().st_size if p.exists() else 0
    if at != size:
        return {"size": size, "again": True}
    if size + len(data) > MAX:
        raise ValueError(tr("這段錄音太長了，先停下來再開新的一段"))
    with open(p, "ab") as f:
        f.write(data)
    return {"size": size + len(data)}


def note(ws: Workspace, rid: str, meta: dict) -> dict:
    """錄到一半先把時間點記下來（當機也不會不見）。"""
    p = _live(ws) / f"{_check(rid)}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    write_json_atomic(p, _clean(meta))
    return {"ok": True}


def finish(ws: Workspace, rid: str, meta: dict) -> list[dict]:
    src = _live(ws) / f"{_check(rid)}.webm"
    if src.exists() and src.stat().st_size > 0:
        out = ws.root / DIR
        out.mkdir(parents=True, exist_ok=True)
        write_json_atomic(out / f"{rid}.json", _clean(meta))
        shutil.move(str(src), str(out / f"{rid}.webm"))
    (_live(ws) / f"{rid}.json").unlink(missing_ok=True)
    src.unlink(missing_ok=True)
    return listing(ws)


def recover(ws: Workspace) -> None:
    d = _live(ws)
    if not d.is_dir():
        return
    for p in d.glob("*.webm"):
        try:
            if time.time() - p.stat().st_mtime > STALE and _ID.fullmatch(p.stem):
                finish(ws, p.stem, read_json(p.with_suffix(".json"), {}) or {})
        except OSError:
            continue


def listing(ws: Workspace) -> list[dict]:
    d, out = ws.root / DIR, []
    if not d.is_dir():
        return out
    for p in d.glob("*.webm"):
        if not _ID.fullmatch(p.stem):
            continue
        meta = read_json(p.with_suffix(".json"), {})
        try:
            out.append({**_clean(meta if isinstance(meta, dict) else {}), "id": p.stem, "size": p.stat().st_size})
        except OSError:
            continue
    return sorted(out, key=lambda x: x["at"], reverse=True)


def change(ws: Workspace, body: dict) -> dict:
    op, rid = body.get("op"), body.get("id")
    if op == "note":
        return note(ws, rid, body.get("meta") or {})
    if op == "finish":
        return {"items": finish(ws, rid, body.get("meta") or {})}
    path = ws.root / DIR / f"{_check(rid)}.json"
    if op == "rename":
        meta = read_json(path, {}) or {}
        write_json_atomic(path, {**_clean(meta), "name": " ".join(str(body.get("name") or "").split())[:80]})
    elif op == "delete":
        path.with_suffix(".webm").unlink(missing_ok=True)
        path.unlink(missing_ok=True)
    elif op == "cancel":
        for ext in (".webm", ".json"):
            (_live(ws) / f"{rid}{ext}").unlink(missing_ok=True)
    else:
        raise ValueError(tr("不認得的操作"))
    return {"items": listing(ws)}


def file(ws: Workspace, name: str) -> Path | None:
    p = ws.root / DIR / name
    return p if name.endswith(".webm") and _ID.fullmatch(p.stem) and p.is_file() else None
