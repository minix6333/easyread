"""外殼的分頁（web/js/shell.js）：這台開著哪些、每一份現在叫什麼名字讀到哪裡、別台電腦開著哪些。

- 分頁上的標題、封面、進度以文獻庫為準。以前是每一格載入之後自己回報標題：上次留下來、這次還沒點開的分頁一直顯示舊名字，
  在文獻庫改了名、別台改了名，分頁也不知道；翻譯過的論文在文獻庫是原文標題、在分頁上卻是譯文標題，兩邊對不起來。
- 每台電腦把自己開著的分頁寫進文獻庫的 .easyread-tabs/<裝置 id>.json（一個檔只有一台在寫，雲端硬碟不會產生衝突副本），
  另一台打開 FOLI 就看得到「這些在 Windows 那台開著」，點了從那一頁接著讀。
  不放在 .easyread-devices：那個資料夾裡每個 .json 都會被舊版當成一台電腦。
- 內容沒變就不寫（不讓雲端硬碟一直忙著同步一個一樣的檔）；時間只在內容變了、或超過 KEEP 沒寫過時更新。
"""
from __future__ import annotations

import re
import threading
import time
from pathlib import Path

from . import covers, notes, paths
from .library import Library, _progress
from .log import log
from .store import now_iso, read_json, write_json_atomic

FOLDER = ".easyread-tabs"
KEEP = 30 * 60          # 內容一樣時，多久才再寫一次時間
MAX_TABS = 60
STALE = 45 * 24 * 3600  # 這麼久沒動靜的電腦不列
_ID = re.compile(r"[A-Za-z0-9_\-]{4,64}")
_lock = threading.Lock()
_wrote: dict[str, tuple] = {}  # 檔案 → (內容, 寫的時間)


def _clean(tabs) -> list[dict]:
    out, seen = [], set()
    for t in tabs if isinstance(tabs, list) else []:
        if not isinstance(t, dict):
            continue
        kind, did = ("note" if t.get("kind") == "note" else "paper"), str(t.get("id") or "")
        if not _ID.fullmatch(did) or (kind, did) in seen:
            continue
        seen.add((kind, did))
        row = {"kind": kind, "id": did, "title": str(t.get("title") or "")[:200]}
        try:
            page = int(t.get("page") or 0)
        except (TypeError, ValueError):
            page = 0
        if 0 < page < 100000:
            row["page"] = page
        if t.get("pin"):
            row["pin"] = True
        out.append(row)
    return out[:MAX_TABS]


def publish(lib_root: Path, tabs, active: str = "") -> None:
    """把這台開著的分頁寫進文獻庫。內容沒變就不寫。不在同步資料夾裡的文獻庫不用寫（沒有別台會看）。"""
    if not paths.is_synced(lib_root):
        return
    me, rows = paths.device(), _clean(tabs)
    f = Path(lib_root) / FOLDER / f"{me['id']}.json"
    body = (tuple(sorted((k, str(v)) for r in rows for k, v in r.items())), tuple(r["id"] for r in rows), str(active or "")[:64])
    with _lock:
        old = _wrote.get(str(f))
        if old and old[0] == body and time.time() - old[1] < KEEP:
            return
        try:
            f.parent.mkdir(exist_ok=True)
            write_json_atomic(f, {"id": me["id"], "name": me["name"], "at": now_iso(), "active": body[2], "tabs": rows})
            _wrote[str(f)] = (body, time.time())
        except OSError:
            log.warning("寫開著的分頁失敗 %s", f, exc_info=True)


def others(lib_root: Path) -> list[dict]:
    """別台電腦開著的分頁，最近有動靜的在前：[{id, name, at, active, tabs}]。"""
    me, out = paths.device()["id"], []
    try:
        files = sorted((Path(lib_root) / FOLDER).glob("*.json"))
    except OSError:
        return []
    for f in files:
        if f.stem == me:
            continue
        try:
            d = read_json(f, None)
            age = time.time() - f.stat().st_mtime
        except (OSError, ValueError):  # 雲端硬碟寫到一半：下一輪再看
            continue
        if not isinstance(d, dict) or not _ID.fullmatch(str(d.get("id") or "")) or d["id"] == me or age > STALE:
            continue
        tabs = _clean(d.get("tabs"))
        if tabs:
            out.append({"id": d["id"], "name": str(d.get("name") or d["id"])[:80], "at": str(d.get("at") or ""), "active": str(d.get("active") or ""), "tabs": tabs})
    return sorted(out, key=lambda x: x["at"], reverse=True)


def doc(lib: Library, pid: str) -> dict | None:
    """分頁上要用的那幾樣（比 Library.summary 輕：不看翻譯、任務、摘要）。文件不在了回 None。"""
    ws = lib.ws(pid)
    if not ws:
        return None
    meta = dict((ws.load("paper") or {}).get("meta", {}))
    item, reader = ws.load("item") or {}, ws.load("reader") or {}
    meta.update({k: v for k, v in (item.get("meta_override") or {}).items() if v})
    pages, prog = int(meta.get("page_count") or len(meta.get("pages") or []) or 0), reader.get("progress") or {}
    live = [n for n in (reader.get("notes") or {}).values() if not n.get("deleted")]
    has_cover = (ws.root / "source.pdf").exists() or (paths.derived(ws.root, "pages") / "page-001.webp").exists()
    return {"kind": "paper", "title_en": meta.get("title_en", ""), "title_zh": meta.get("title_zh", ""), "short_zh": meta.get("short_zh", ""), "doc": meta.get("kind", ""),
            "authors": meta.get("authors", ""), "year": str(meta.get("year") or ""), "venue": meta.get("venue", ""),
            "pages": pages, "page": int(prog.get("page") or 0), "progress": _progress(prog, pages), "notes": len(live), "opened": item.get("last_opened", ""),
            "cover": f"/p/{ws.id}/cover.webp?c={covers.stamp(ws.root, covers.clean(item.get('cover')))}" if has_cover else ""}


def handle(lib: Library, body: dict) -> dict:
    """POST /api/tabs {tabs: [{kind, id, page, title, pin}], active, want: [id…]}
    → {docs: {id: {…}}, missing: [id…], others: […]}。want：另外想知道的文件（總覽裡別台開著的、最近關掉的）。"""
    tabs = _clean(body.get("tabs"))
    publish(lib.root, tabs, str(body.get("active") or ""))
    far = others(lib.root)
    ask = {(t["kind"], t["id"]) for t in tabs} | {(t["kind"], t["id"]) for d in far for t in d["tabs"]} | {("paper", str(x)) for x in (body.get("want") or [])[:60] if _ID.fullmatch(str(x))}
    by_note = {n["id"]: n for n in notes.listing(lib.root)} if any(k == "note" for k, _ in ask) or body.get("want") else {}
    docs: dict[str, dict] = {}
    for kind, did in ask:
        n = by_note.get(did)
        if n and (kind == "note" or not lib.ws(did)):
            docs[did] = {"kind": "note", "title": n.get("title") or "", "icon": n.get("icon") or "", "color": n.get("color") or "", "updated": n.get("updated") or "", "chars": n.get("chars") or 0}
        elif kind == "paper":
            try:
                d = doc(lib, did)
            except (OSError, ValueError):  # 檔案正被雲端硬碟換掉：這一輪先不說，留著分頁上原本的
                continue
            if d:
                docs[did] = d
    # 整個文獻庫暫時讀不到（雲端硬碟還沒掛上）時每一份都「不在」：那不算刪掉
    try:
        alive = any(p.is_dir() and not p.name.startswith(".") for p in lib.root.iterdir())
    except OSError:
        alive = False
    gone = [t["id"] for t in tabs if t["id"] not in docs and alive and not (lib.root / t["id"]).exists() and not (lib.root / "_notes" / t["id"]).exists()]
    return {"docs": docs, "missing": gone, "others": far, "device": paths.device()["name"]}
