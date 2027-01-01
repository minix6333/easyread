"""單字卡：不屬於任何一份文件的複習卡（桌面精靈查的字、自己收的句子），和文件的卡一起複習。

- 文獻庫裡的 _words/<id>.json，一張一個檔：雲端同步時兩台各加各的不會撞到。同一個字再加一次是更新那一張，複習進度留著。
- 兩台在同步之前都動過同一張，雲端硬碟會留衝突副本（「w… (1).json」）：併回原本那張（內容留較新的、複習進度留較晚複習的），副本收掉。
- 讀不到的檔（雲端硬碟還沒下載好、寫到一半）不當成「沒有這張」：先挪到一旁再寫，不會直接蓋掉。
- 格式和 cards.py 的卡一樣（q、a、srs），多了 w（那個字）和 say（按喇叭唸什麼）；刪掉的留一筆記號，合併時才不會又長回來。
- 複習頁用文件代號 words 存取：/api/p/words/cards。
"""
from __future__ import annotations

import hashlib
import re
import threading
import time
from datetime import datetime
from pathlib import Path

from . import cards
from .i18n import tr
from .log import log
from .store import now_iso, read_json, write_json_atomic

DIR, PID = "_words", "words"
_ID = re.compile(r"w[0-9a-f]{15}")
_COPY = re.compile(r"(w[0-9a-f]{15})[^0-9a-zA-Z].*")  # 雲端硬碟的衝突副本：原本的檔名後面多一段
_lock = threading.RLock()


def folder(root: Path) -> Path:
    return Path(root) / DIR


def key(text: str) -> str:
    """同一個字（不分大小寫、頭尾空白）永遠是同一張。"""
    return "w" + hashlib.sha256(" ".join(str(text or "").lower().split()).encode("utf-8")).hexdigest()[:15]


def _load(p: Path) -> dict | None:
    try:
        d = read_json(p)
    except (ValueError, OSError) as e:
        log.warning("單字卡：讀不了 %s（%s）", p.name, e)  # i18n-ok 記錄
        return None
    return {**d, "id": p.stem} if isinstance(d, dict) and _ID.fullmatch(p.stem) else None


def _ts(iso) -> float:
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return 0.0


def merged(a: dict, b: dict) -> dict:
    """同一張卡的兩份：內容（和刪除）照較晚改的；複習進度照較晚複習的，兩邊的努力都不白費。"""
    new, old = (a, b) if _ts(a.get("updated")) >= _ts(b.get("updated")) else (b, a)
    if new.get("deleted"):
        return new
    out, sa, sb = dict(new), a.get("srs") or {}, b.get("srs") or {}
    srs = sa if _ts(sa.get("last")) >= _ts(sb.get("last")) and sa else sb or sa
    if srs:
        out["srs"] = srs
    first = [c["created"] for c in (a, b) if c.get("created")]
    if first:
        out["created"] = min(first, key=_ts)
    return out


def _adopt(base: Path) -> None:
    """衝突副本併回原本那張。副本讀不到就留著，下次再說。"""
    for p in list(base.glob("w*.json")):
        m = _COPY.fullmatch(p.stem)
        if not m or ".broken-" in p.stem:
            continue
        own = base / f"{m.group(1)}.json"
        try:
            d = read_json(p)
        except (ValueError, OSError):
            continue
        now = _load(own) if own.exists() else None
        if own.exists() and now is None:
            continue
        if isinstance(d, dict):
            d = {**d, "id": m.group(1)}
            best = merged(now, d) if now else d
            if best != now:
                write_json_atomic(own, best)
        try:
            p.unlink()
        except OSError:
            pass


def _all(root: Path) -> list[dict]:
    base = folder(root)
    if not base.is_dir():
        return []
    with _lock:
        _adopt(base)
        return [c for c in (_load(p) for p in sorted(base.glob("w*.json")) if _ID.fullmatch(p.stem)) if c]


def items(root: Path) -> list[dict]:
    return sorted((c for c in _all(root) if not c.get("deleted")), key=lambda c: c.get("created") or "", reverse=True)


def due(root: Path) -> list[dict]:
    return cards.due_of(items(root))


def add(root: Path, w: str, a: str, q: str = "") -> dict:
    """收一個字（或一句話）。已經有的換成新的內容，複習進度不動。"""
    w = " ".join(str(w or "").split())[:300]
    card = cards._clean({"q": q or w, "a": a})
    if not w or not card:
        raise ValueError(tr("問題和答案都要有字"))
    cid, now = key(w), now_iso()
    with _lock:
        p = folder(root) / f"{cid}.json"
        if folder(root).is_dir():
            _adopt(folder(root))
        old = _load(p) if p.exists() else {}
        if old is None:  # 原本那份讀不到：先留著再寫，之後還救得回來
            p.replace(p.with_name(f"{cid}.broken-{int(time.time())}.json"))
            old = {}
        new = {"id": cid, "w": w, **card, "created": old.get("created") if not old.get("deleted") and old.get("created") else now, "updated": now}
        if old.get("srs") and not old.get("deleted"):
            new["srs"] = old["srs"]
        folder(root).mkdir(parents=True, exist_ok=True)
        write_json_atomic(p, new)
    return new


def change(root: Path, body: dict) -> list[dict]:
    """和 cards.change 同樣的 op（複習頁不用分是哪一種卡）：add／update／review／delete。"""
    op = body.get("op")
    if op == "add":
        for c in (body.get("cards") or [])[:50]:
            if isinstance(c, dict):
                add(root, c.get("w") or c.get("q") or "", c.get("a") or "", c.get("q") or "")
        return items(root)
    cid = str(body.get("id") or "")
    if op not in ("update", "review", "delete"):
        raise ValueError(tr("op 只能是 add / update / review / delete"))
    with _lock:
        p = folder(root) / f"{cid}.json"
        card = _load(p) if _ID.fullmatch(cid) and p.exists() else None
        if not card or card.get("deleted"):
            raise ValueError(tr("沒有這張卡"))
        if op == "delete":
            card = {"id": cid, "deleted": True}
        elif op == "update":
            fields = cards._clean({**card, **{k: v for k, v in (body.get("fields") or {}).items() if k in ("q", "a")}})
            if not fields:
                raise ValueError(tr("問題和答案都要有字"))
            card.update(fields)
        else:
            srs = cards._srs(body.get("srs"))
            if not srs:
                raise ValueError(tr("複習的狀態不對"))
            card["srs"] = srs
        card["updated"] = now_iso()
        write_json_atomic(p, card)
    return items(root)
