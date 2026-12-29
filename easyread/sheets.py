"""快速記事的紙（主頁那一疊，web/js/sheets）：開會時順手記，不用開一份筆記。

- 文獻庫裡的 _sheets/<id>.json，一張一個檔：雲端同步的文獻庫會跟著同步，兩台各寫各的幾乎不會撞到。
  兩台同時改同一張：後來的存進去，先前那一份另外變成一張新的，兩邊寫的都留著（save 的 base）。
  雲端硬碟自己留的衝突副本（「abc (1).json」）也收成一張新的。
- 內容是 Markdown（和筆記同一個編輯器）；times 是每一塊寫下的時間（開會模式的邊欄），一塊對一個。
- 位置（x、y 是視窗的比例，r 是角度，z 是疊的順序）另外記時間，挪一挪不算「改過內容」。
- 丟掉的紙留 30 天（揉成一團的那些，抽屜裡拿得回來），之後才真的刪檔。貼上去的圖在 _sheets/clips/。
"""
from __future__ import annotations

import re
import shutil
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

from . import clips, notes
from .i18n import tr
from .log import log
from .store import now_iso, read_json, write_json_atomic

DIR = "_sheets"
KEEP_DAYS = 30
MAX_TEXT = 400_000
STYLES = ("", "plain", "ruled", "grid", "dots", "legal", "kraft", "slate", "blueprint", "foil", "vellum", "receipt")
_ID = re.compile(r"[a-z0-9]{8,20}")
_TIME = re.compile(r"\d{1,2}:\d\d")
_lock = threading.RLock()


def folder(root: Path) -> Path:
    return Path(root) / DIR


def _path(root: Path, sid: str) -> Path:
    if not _ID.fullmatch(str(sid or "")):
        raise ValueError(tr("找不到這張記事"))
    return folder(root) / f"{sid}.json"


def _num(v, lo: float, hi: float, d: float) -> float:
    try:
        v = float(v)
    except (TypeError, ValueError):
        return d
    return round(max(lo, min(hi, v)), 4) if v == v else d


def _spot(v) -> float:
    """位置：0–1 是視窗的比例；負的或沒有＝還沒排過（前端自己找地方）。"""
    try:
        v = float(v)
    except (TypeError, ValueError):
        return -1
    return round(min(1, v), 4) if 0 <= v else -1


def _clean(s: dict) -> dict:
    """只收認得的欄位；值不對的用預設的。"""
    text = str(s.get("text") or "").replace("\r\n", "\n")[:MAX_TEXT]
    times = [t if isinstance(t, str) and _TIME.fullmatch(t) else "" for t in (s.get("times") if isinstance(s.get("times"), list) else [])][:2000]
    while times and not times[-1]:
        times.pop()
    out = {"id": str(s.get("id") or ""), "text": text, "times": times, "clock": bool(s.get("clock")),
           "style": s.get("style") if s.get("style") in STYLES else "", "size": s.get("size") if s.get("size") in ("s", "l") else "",
           "x": _spot(s.get("x")), "y": _spot(s.get("y")), "r": _num(s.get("r"), -40, 40, 0), "z": int(_num(s.get("z"), 0, 1e9, 0)),
           "created": str(s.get("created") or "")[:40], "updated": str(s.get("updated") or "")[:40]}
    for k in ("archived", "deleted"):
        if s.get(k):
            out[k] = str(s[k])[:40]
    return out


def _read(p: Path):
    """一張壞掉、讀不到（雲端硬碟還沒下載好、寫到一半）只跳過那一張，不要讓整疊、搜尋、主頁都打不開。"""
    try:
        return read_json(p)
    except (ValueError, OSError) as e:
        log.warning("快速記事：讀不了 %s（%s）", p.name, e)  # i18n-ok 記錄
        return None


def _load(p: Path) -> dict | None:
    d = _read(p)
    if not isinstance(d, dict):
        return None
    d["id"] = p.stem
    return _clean(d)


def _adopt_conflicts(base: Path) -> None:
    """雲端硬碟留的衝突副本：內容和原本那張不一樣就收成一張新的，一樣就收掉。"""
    for p in list(base.glob("*.json")):
        m = re.match(r"([a-z0-9]{8,20})[^a-z0-9].*$", p.stem)
        if not m or _ID.fullmatch(p.stem):
            continue
        d, own = _read(p), base / f"{m.group(1)}.json"
        if d is None:
            continue
        if isinstance(d, dict):
            now = _load(own) if own.exists() else None
            if str(d.get("text") or "").strip() and (not now or now["text"] != str(d.get("text") or "")):
                new = _clean({**d, "id": uuid4().hex[:12], "r": _num(d.get("r"), -40, 40, 0) + 6})
                write_json_atomic(base / f"{new['id']}.json", new)
        try:
            p.unlink()
        except OSError:
            pass


def _old(stamp: str) -> bool:
    try:
        return datetime.now().astimezone() - datetime.fromisoformat(stamp) > timedelta(days=KEEP_DAYS)
    except (ValueError, TypeError):
        return False


def listing(root: Path) -> list[dict]:
    """全部的紙，最近改的在前。桌上的、收起來的（archived）、丟掉的（deleted）都在，前端自己分。"""
    base = folder(root)
    if not base.is_dir():
        return []
    out = []
    with _lock:
        _adopt_conflicts(base)
        for p in base.glob("*.json"):
            if not _ID.fullmatch(p.stem):
                continue
            s = _load(p)
            if not s:
                continue
            if s.get("deleted") and _old(s["deleted"]):
                p.unlink(missing_ok=True)
                continue
            out.append(s)
    out.sort(key=lambda s: s["updated"] or s["created"], reverse=True)
    return out


def version(root: Path) -> str:
    """有沒有變（前端輪詢用）：幾個檔、最後動的時間。"""
    try:
        st = [p.stat() for p in folder(root).glob("*.json")]
    except OSError:
        return "0"
    return f"{len(st)}-{max((s.st_mtime_ns for s in st), default=0):x}-{sum(s.st_size for s in st):x}"


def get(root: Path, sid: str) -> dict | None:
    p = _path(root, sid)
    return _load(p) if p.exists() else None


def save(root: Path, s: dict, base: str | None = None) -> dict:
    """存一張（沒有就新的）。base：前端手上那一份的 updated；和現在的不一樣，而且內容也不同，代表別處先改過了——
    那一份另外變成一張新的（回傳的 other），這一張照前端的存。"""
    if len(str(s.get("text") or "")) > MAX_TEXT:  # 不能默默切掉後面
        raise ValueError(tr("內容過長，無法儲存"))
    s = _clean(s)
    p = _path(root, s["id"])
    with _lock:
        p.parent.mkdir(parents=True, exist_ok=True)
        old, other = _load(p) if p.exists() else None, None
        if p.exists() and old is None:  # 原本那份讀不了：先留著再寫，之後還救得回來
            p.replace(p.with_name(f"{p.stem}.broken-{int(time.time())}.json"))
        if old and base is not None and old["updated"] != base and old["text"].strip() and old["text"] != s["text"]:
            other = _clean({**old, "id": uuid4().hex[:12], "r": max(-40, min(40, old["r"] + 7)), "x": min(1, max(0, old["x"]) + .04), "y": min(1, max(0, old["y"]) + .04)})
            write_json_atomic(folder(root) / f"{other['id']}.json", other)
        now = now_iso()
        s["created"] = (old or {}).get("created") or s["created"] or now
        s["updated"] = now if not old or old["text"] != s["text"] or old["times"] != s["times"] else old["updated"]
        write_json_atomic(p, s)
    return {"sheet": s, **({"other": other} if other else {})}


PATCH = ("x", "y", "r", "z", "style", "size", "clock", "archived", "deleted")


def patch(root: Path, sid: str, fields: dict) -> dict:
    """挪位置、換紙、收起來、丟掉、拿回來：不動內容，也不算改過。archived／deleted 給 true 記現在的時間，給 false 拿掉。"""
    p = _path(root, sid)
    with _lock:
        s = _load(p) if p.exists() else None
        if not s:
            raise ValueError(tr("找不到這張記事"))
        for k in PATCH:
            if k in fields:
                s[k] = (now_iso() if fields[k] else "") if k in ("archived", "deleted") else fields[k]
        s = _clean(s)
        write_json_atomic(p, s)
    return s


def move(root: Path, items: list) -> int:
    """一次挪好幾張（攤開、收攏）。"""
    n = 0
    for it in items[:400] if isinstance(items, list) else []:
        if isinstance(it, dict):
            try:
                patch(root, str(it.get("id") or ""), {k: it[k] for k in ("x", "y", "r", "z") if k in it})
                n += 1
            except ValueError:
                continue
    return n


def tick(root: Path, sid: str, i: int, text: str = "", done: bool = True) -> bool:
    """勾掉第 i 個待辦（主頁「要做的」、紙上直接點）。text 對不上就照字找。"""
    s = get(root, sid)
    if not s:
        raise ValueError(tr("找不到這張記事"))
    items = list(re.finditer(r"^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$", s["text"], flags=re.M))
    same = lambda m: not text or notes._preview(re.sub(r"\s*@20\d\d-\d\d-\d\d(?!\d)", "", m.group(4)))[:160] == text  # noqa: E731
    hit = items[i] if 0 <= i < len(items) and same(items[i]) else next((m for m in items if text and same(m)), None)
    if not hit:
        return False
    save(root, {**s, "text": s["text"][:hit.start(2)] + ("x" if done else " ") + s["text"][hit.end(2):]})
    return True


def title(s: dict) -> str:
    """一張紙的名字：第一行有字的。"""
    for line in s["text"].split("\n"):
        t = notes._preview(line)
        if t:
            return t[:60]
    return ""


def todos(root: Path) -> list[dict]:
    """桌上的紙裡還沒做的（主頁「要做的」）。"""
    out = []
    for s in listing(root):
        if s.get("archived") or s.get("deleted"):
            continue
        name = title(s)
        for t in notes.facts(s["text"])["todos"]:
            out.append({**t, "sheet": s["id"], "from": name if name != t["text"] else ""})
    return out[:120]


def clip(root: Path, data: bytes, ctype: str = "") -> str:
    """貼上來的圖：放 _sheets/clips/，回 clips/檔名。"""
    base = folder(root)
    base.mkdir(parents=True, exist_ok=True)
    return clips.save_upload(base, data, note=True)


def clip_path(root: Path, name: str) -> Path | None:
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", name or "") or ".." in name:
        return None
    p = folder(root) / "clips" / name
    return p if p.is_file() else None


def to_note(root: Path, sid: str) -> dict:
    """變成一份正式的筆記：第一行當標題，圖一起過去；開會模式記的時間寫在每一段前面。這張紙收起來。"""
    s = get(root, sid)
    if not s:
        raise ValueError(tr("找不到這張記事"))
    text, name = with_times(s), title(s)
    lines = text.split("\n")
    first = next((i for i, x in enumerate(lines) if x.strip()), None)
    if first is not None and re.match(r"^#{1,3}\s", lines[first]):  # 第一行本來就是標題：不用再寫一次
        lines = lines[first + 1:]
    n = notes.create(root, name, "\n".join(lines).strip("\n") + "\n")
    d = notes.folder(root) / n["id"]
    for f in set(re.findall(r"\]\(clips/([A-Za-z0-9._-]{1,80})\)", text)):
        p = clip_path(root, f)
        if p:
            (d / "clips").mkdir(exist_ok=True)
            shutil.copy2(p, d / "clips" / f)
    patch(root, sid, {"archived": True})
    return notes.get(root, n["id"])


def with_times(s: dict) -> str:
    """把邊欄的時間寫進字裡（給筆記、給 AI 看）。一塊一個時間：空白行分開的一段，或清單的一項。"""
    if not any(s["times"]):
        return s["text"]
    out, k, fence, prev = [], -1, False, ""
    for line in s["text"].split("\n"):
        head = re.match(r"^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+)", line)
        starts = bool(line.strip()) and not fence and (bool(head) or not prev.strip() or bool(re.match(r"^\s*(?:[-*+]|\d+[.)])\s|^#{1,6}\s", prev)))
        if starts:
            k += 1
        if line.strip().startswith("```"):
            fence = not fence
        at = s["times"][k] if starts and k < len(s["times"]) else ""
        cut = head.end() if head else 0
        out.append(line[:cut] + f"**{at}** " + line[cut:] if at else line)
        prev = line
    return "\n".join(out)

