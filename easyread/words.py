"""單字卡：不屬於任何一份文件的複習卡（桌面精靈查的字、自己收的句子），和文件的卡一起複習。

- 文獻庫裡的 _words/<id>.json，一張一個檔：雲端同步時兩台各加各的不會撞到。同一個字再加一次是更新那一張，複習進度留著。
- 格式和 cards.py 的卡一樣（q、a、srs），多了 w（那個字）和 say（按喇叭唸什麼）；刪掉的留一筆記號，合併時才不會又長回來。
- 複習頁用文件代號 words 存取：/api/p/words/cards。
"""
from __future__ import annotations

import hashlib
import re
import threading
from pathlib import Path

from . import cards
from .i18n import tr
from .log import log
from .store import now_iso, read_json, write_json_atomic

DIR, PID = "_words", "words"
_ID = re.compile(r"w[0-9a-f]{15}")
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


def _all(root: Path) -> list[dict]:
    base = folder(root)
    return [c for c in (_load(p) for p in sorted(base.glob("w*.json"))) if c] if base.is_dir() else []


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
        old = (_load(p) if p.exists() else None) or {}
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
