"""每天讀了多久、寫了多少字，和主頁「今天」要的那些：連續幾天、最近半年的熱圖、還沒做的待辦、從以前畫的線裡抽一句。

- 閱讀頁、筆記頁有在看（視窗在前面、最近一分鐘動過）的時間每分鐘報一次（web/js/common/activity.js），記在文獻庫的
  _stats/<這台電腦>.json：{"2026-12-29": {"sec": 1260, "words": 320, "p": {"<論文 id>": 900, "n:<筆記 id>": 360}}}。
  一台一個檔，雲端同步的文獻庫兩台各寫各的不會打架，看的時候加起來。
- 裝這一版之前沒有時間紀錄：用畫線、筆記留下的日期補熱圖的顏色（acts），才不會一片空白。
"""
from __future__ import annotations

import random
import re
import threading
from datetime import date, datetime, timedelta
from pathlib import Path

from . import paths
from .store import now_iso, read_json_lenient, write_json_atomic

DIR = "_stats"
KEEP_DAYS = 800
MAX_PING = 600  # 一次最多報十分鐘：時鐘跳了、電腦睡醒，不要一口氣灌進好幾個小時
_lock = threading.Lock()
_ID = re.compile(r"(?:n:)?[\w-]{4,40}")
_seen: dict[str, tuple[int, dict]] = {}  # reader.json → (改動時間, 從裡面整理出來的)


def _file(root: Path) -> Path:
    return Path(root) / DIR / f"{paths.device()['id']}.json"


def ping(root: Path, sec: float, doc: str = "", words: int = 0, day: str = "") -> dict:
    """記一筆。day：那台電腦自己的日期（跨午夜、時區不同的時候用它的）。"""
    sec = max(0, min(MAX_PING, int(sec or 0)))
    words = max(0, min(20000, int(words or 0)))
    day = day if re.fullmatch(r"20\d\d-\d\d-\d\d", day or "") else date.today().isoformat()
    if not sec and not words:
        return {}
    with _lock:
        f = _file(root)
        data = read_json_lenient(f, {})
        data = data if isinstance(data, dict) else {}
        d = data.setdefault(day, {})
        d["sec"] = int(d.get("sec") or 0) + sec
        if words:
            d["words"] = int(d.get("words") or 0) + words
        if sec and _ID.fullmatch(doc or ""):
            p = d.setdefault("p", {})
            p[doc] = int(p.get(doc) or 0) + sec
        for old in sorted(data)[:-KEEP_DAYS]:
            del data[old]
        f.parent.mkdir(exist_ok=True)
        write_json_atomic(f, data)
        return d


def _merged(root: Path) -> dict[str, dict]:
    out: dict[str, dict] = {}
    base = Path(root) / DIR
    for f in sorted(base.glob("*.json")) if base.is_dir() else []:
        data = read_json_lenient(f, {})
        for day, d in data.items() if isinstance(data, dict) else []:
            if not isinstance(d, dict) or not re.fullmatch(r"20\d\d-\d\d-\d\d", day):
                continue
            o = out.setdefault(day, {"sec": 0, "words": 0, "p": {}})
            o["sec"] += int(d.get("sec") or 0)
            o["words"] += int(d.get("words") or 0)
            for k, v in (d.get("p") or {}).items():
                o["p"][k] = o["p"].get(k, 0) + int(v or 0)
    return out


def _pages(ws):
    """一則筆記在第幾頁：直接寫著頁碼的用它；記在段落上的（有譯文的論文）從版面資料、段落反查；「page:12」就是第 12 頁。"""
    layout, blocks = ws.load("layout") or {}, {}
    if isinstance(ws.load("paper"), dict):
        blocks = {b.get("id"): b.get("page") for b in (ws.load("paper").get("blocks") or []) if isinstance(b, dict)}

    def of(n: dict) -> int:
        a = n.get("anchor")
        got = n.get("page") or (a.get("page") if isinstance(a, dict) else None)
        if not got and isinstance(a, str):
            got = a[5:] if a.startswith("page:") else (layout.get(a) or {}).get("page") if isinstance(layout.get(a), dict) else None
            got = got or blocks.get(a)
        try:
            return int(got or 0)
        except (TypeError, ValueError):
            return 0
    return of


def _marks(ws) -> dict:
    """這份文件的筆記整理成：每天留了幾筆、還沒做的待辦、畫過的線（抽句子用）。檔案沒變就用上次的。"""
    f = ws.reader_path
    try:
        stamp = f.stat().st_mtime_ns
    except OSError:
        return {"days": {}, "todos": [], "quotes": []}
    hit = _seen.get(str(f))
    if hit and hit[0] == stamp:
        return hit[1]
    notes = [n for n in ((ws.load("reader") or {}).get("notes") or {}).values() if isinstance(n, dict) and not n.get("deleted")]
    out: dict = {"days": {}, "todos": [], "quotes": []}
    where = _pages(ws)
    for n in notes:
        day = str(n.get("created") or "")[:10]
        if re.fullmatch(r"20\d\d-\d\d-\d\d", day):
            out["days"][day] = out["days"].get(day, 0) + 1
        ui = n.get("ui") if isinstance(n.get("ui"), dict) else {}
        body, quote = str(n.get("body") or "").strip(), str(n.get("quote") or "").strip()
        page = where(n) or None
        if ui.get("tag") == "todo" and not ui.get("done") and body:
            due = re.search(r"@(20\d\d-\d\d-\d\d)(?!\d)", body)
            out["todos"].append({"id": n.get("id"), "page": page, "text": notes_plain(re.sub(r"\s*@20\d\d-\d\d-\d\d(?!\d)", "", body.split("\n")[0]))[:160], "due": due.group(1) if due else ""})
        if 24 <= len(quote) <= 420 and n.get("kind") in ("highlight", "note"):
            out["quotes"].append({"id": n.get("id"), "page": page, "quote": " ".join(quote.split()), "body": notes_plain(body)[:200], "color": n.get("color") or "", "day": day})
    _seen[str(f)] = (stamp, out)
    return out


def glance(root: Path, ws, days: int = 28, today: date | None = None) -> dict:
    """文獻庫右側那一欄要的：這份最近每天讀多久、一共讀多久、每一頁有幾筆筆記（小地圖）、最近寫的幾則。"""
    today = today or date.today()
    log = _merged(root)
    keys = [(today - timedelta(days=n)).isoformat() for n in range(days - 1, -1, -1)]
    notes = [n for n in ((ws.load("reader") or {}).get("notes") or {}).values() if isinstance(n, dict) and not n.get("deleted")]
    pages: dict[int, list] = {}
    recent, where = [], _pages(ws)
    for n in notes:
        page = where(n)
        if page:
            c = pages.setdefault(page, [0, ""])
            c[0] += 1
            c[1] = c[1] or str(n.get("color") or "")
        body, quote = notes_plain(str(n.get("body") or "").strip()), " ".join(str(n.get("quote") or "").split())
        if body or quote:
            recent.append({"id": n.get("id"), "page": page, "kind": n.get("kind") or "note", "color": n.get("color") or "", "text": body[:180], "quote": quote[:180], "at": n.get("updated") or n.get("created") or ""})
    recent.sort(key=lambda x: str(x["at"]), reverse=True)
    return {"days": [log.get(d, {}).get("p", {}).get(ws.id, 0) for d in keys], "total_sec": sum(v["p"].get(ws.id, 0) for v in log.values()),
            "pages": {str(k): v for k, v in sorted(pages.items())}, "recent": recent[:5]}


def tick(ws, nid: str, done: bool = True) -> bool:
    """把文件上的一個待辦（分類是 todo 的頁面筆記）標成做完了。走一般的筆記操作，另一台也同步得到。"""
    note = ((ws.load("reader") or {}).get("notes") or {}).get(nid)
    if not isinstance(note, dict) or note.get("deleted"):
        return False
    note = {**note, "ui": {**(note.get("ui") or {}), "done": done}, "updated": now_iso()}
    return bool(ws.apply_reader_ops([{"op": "note", "note": note, "at": note["updated"]}], client="home").get("applied"))


def notes_plain(md: str) -> str:
    from . import notes
    return notes._preview(md)


def _streak(active: set[str], today: date) -> tuple[int, int]:
    """現在連續幾天（今天還沒讀不算斷）、最長連續幾天。"""
    run, d = 0, today if today.isoformat() in active else today - timedelta(days=1)
    while d.isoformat() in active:
        run, d = run + 1, d - timedelta(days=1)
    best = cur = 0
    prev = None
    for s in sorted(active):
        x = date.fromisoformat(s)
        cur = cur + 1 if prev and (x - prev).days == 1 else 1
        best, prev = max(best, cur), x
    return run, best


def home(lib, days: int = 189, today: date | None = None) -> dict:
    """主頁要的一包：每天的量、連續天數、最近 30 天讀最久的、文件上的待辦、抽一句以前畫的。"""
    today = today or date.today()
    since = (today - timedelta(days=days)).isoformat()
    log = _merged(lib.root)
    acts: dict[str, int] = {}
    todos, quotes = [], []
    for ws in lib.all():
        m = _marks(ws)
        for d, n in m["days"].items():
            acts[d] = acts.get(d, 0) + n
        todos += [{**t, "paper": ws.id} for t in m["todos"]]
        quotes += [{**q, "paper": ws.id} for q in m["quotes"]]
    active = {d for d, v in log.items() if v["sec"] >= 60} | set(acts)
    run, best = _streak(active, today)
    month = (today - timedelta(days=30)).isoformat()
    top: dict[str, int] = {}
    for d, v in log.items():
        if d >= month:
            for k, s in v["p"].items():
                top[k] = top.get(k, 0) + s
    keys = sorted({d for d in list(log) + list(acts) if d >= since})
    old = [q for q in quotes if q["day"] and q["day"] < (today - timedelta(days=6)).isoformat()] or quotes
    rnd = random.Random(today.isoformat())  # 一天抽同一句；按「換一句」由前端從 quotes 裡換
    rnd.shuffle(old)
    return {"days": {d: {"sec": log.get(d, {}).get("sec", 0), "words": log.get(d, {}).get("words", 0), "acts": acts.get(d, 0)} for d in keys},
            "streak": run, "best": best, "active": len(active), "total_sec": sum(v["sec"] for v in log.values()),
            "top": sorted(([k, s] for k, s in top.items()), key=lambda x: -x[1])[:8], "todos": todos[:120], "quotes": old[:12], "today": today.isoformat(),
            "first": min(log) if log else "", "now": datetime.now().astimezone().isoformat()}


def timeline(lib, days: int = 200, today: date | None = None) -> dict:
    """統計頁的閱讀時間軸：每一天讀了哪幾份、各幾秒、寫了幾則。開始記時間以前的日子，用那天寫的筆記和加入的日期補。"""
    since = ((today or date.today()) - timedelta(days=days)).isoformat()
    out: dict[str, dict[str, list[int]]] = {}

    def put(day: str, pid: str, sec: int, acts: int):
        if day and day >= since:
            row = out.setdefault(day, {}).setdefault(pid, [0, 0])
            row[0] += sec
            row[1] += acts
    have = set()
    for ws in lib.all():
        have.add(ws.id)
        for d, n in _marks(ws)["days"].items():
            put(d, ws.id, 0, n)
        item = ws.load("item") or {}
        for k in ("added", "last_opened"):
            day = str(item.get(k) or "")[:10]
            if day and ws.id not in out.get(day, {}):
                put(day, ws.id, 0, 0)
    for d, v in _merged(lib.root).items():
        for k, s in v["p"].items():
            if k in have and s >= 20:
                put(d, k, s, 0)
    return {"days": {d: sorted(([k, *v] for k, v in rows.items()), key=lambda x: (-x[1], -x[2], x[0]))[:12] for d, rows in sorted(out.items())}}
