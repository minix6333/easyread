"""瀏覽器擴充功能（web/ext）和程式之間。

擴充功能自己就能打開網頁上的 PDF、畫線、寫筆記（全在瀏覽器裡，不用等程式）；程式開著時多出三件事：
- 問 AI、導讀、重點句這些要模型的：第一次用到時把那份 PDF 交過來（/api/web/open），放在「暫存」裡——HOME/webdocs/<id>，
  和文獻庫裡的一份一樣的資料夾，所以原本的每一條路（/api/p/<id>/…）都能用；但不出現在文獻庫、不同步、太久沒看會清掉。
- 加入文獻庫（/api/web/add）：用一般的匯入，再把在網頁上畫的線、寫的筆記、和 AI 的對話、導讀一起接過去。
- 認得哪些已經在文獻庫裡（/api/web/doc、/api/web/known）：網頁上的連結旁邊看得到，打開就是同一份筆記。

文件的編號是 PDF 內容的 sha256 前 12 碼（library.create_from_pdf），瀏覽器裡算得出一樣的，所以兩邊對得起來。
擴充功能的編號（EXT_ID）由 manifest 裡的公開金鑰決定，裝在哪台電腦、哪個資料夾都一樣；只有這個來源收得到權杖。"""
from __future__ import annotations

import base64
import json
import re
import shutil
import threading
import time
from pathlib import Path

from . import VERSION, chat_store, config, derive, langs
from .i18n import tr
from .library import Library
from .log import log
from .store import Workspace, now_iso, read_json, snapshot_ops, write_json_atomic

EXT_ID = "dcfpahpmmhmmnbcfohndnadcddfmlbmb"
ORIGIN = f"chrome-extension://{EXT_ID}"
KEEP_DAYS = 45  # 暫存的多久沒看就清掉
# 搬進文獻庫時不照抄的：這幾個另外合併、或文獻庫那一份自己會做。其他的（導讀、重點、論文分析、記憶複習寫的字、上傳的補充資料……）全部帶走：
# 以前是列出要帶的，後來多了新功能就漏掉，而暫存那份加完就刪，等於把人寫的字丟了
OWN_FILES = {"paper.json", "item.json", "reader.json", "discussion.json", "chat.json", "job.json", "layout.json", "source.pdf"}
OWN_DIRS = {"pages", "extract", "history", "sync", "figures"}
META = ("title_en", "authors", "abstract_en", "year", "date", "venue", "arxiv", "doi", "url", "source_url", "kind")
_lock = threading.Lock()


def folder() -> Path:
    return config.HOME / "webdocs"


def ext_version() -> str:
    """擴充功能的版本：Chrome 只收一到四段數字，2.1.0-tw.17 → 2.1.0.17。"""
    m = re.match(r"(\d+)\.(\d+)\.(\d+)(?:-tw\.(\d+))?", VERSION)
    return ".".join(x for x in m.groups() if x) if m else "1.0.0"


def clean_meta(raw) -> dict:
    """網頁上抓來的標題、作者……：只收認得的欄位、都是字串、不要太長。"""
    raw = raw if isinstance(raw, dict) else {}
    out = {k: re.sub(r"\s+", " ", str(raw[k])).strip()[:6000 if k == "abstract_en" else 600] for k in META if raw.get(k)}
    if out.get("url") and not re.match(r"^https?://", out["url"]):
        out.pop("url")
    return {k: v for k, v in out.items() if v}


def header_meta(value: str | None) -> dict:
    """X-Foli-Meta：base64 的 JSON（標題有中文，標頭放不了）。"""
    try:
        return clean_meta(json.loads(base64.b64decode(value or "").decode("utf-8")))
    except (ValueError, UnicodeDecodeError):
        return {}


# ---------- 問好、查一份在哪 ----------

def hello(app) -> dict:
    from . import detect
    cfg = config.load()
    items = app.lib.all()
    tags: dict[str, int] = {}
    for ws in items:
        for t in (ws.load("item") or {}).get("tags") or []:
            tags[t] = tags.get(t, 0) + 1
    try:
        ready = detect.ready(cfg, detect.detect(cfg))
    except Exception:  # noqa: BLE001
        ready = cfg.get("engine") not in (None, "", "none")
    return {"app": "foli", "version": VERSION, "ext": ext_version(), "token": app.token, "engine": cfg.get("engine") or "none", "ready": bool(ready),
            "docs": len(items), "tags": [t for t, _ in sorted(tags.items(), key=lambda x: (-x[1], x[0]))], "status": app.location.status}


def where(lib: Library, pid: str) -> dict:
    ws = lib.own(pid)
    if ws:
        return {"where": "library", "versions": ws.versions(), "tags": (ws.load("item") or {}).get("tags") or []}
    ws = lib.guest(pid)
    return {"where": "guest", "versions": ws.versions()} if ws else {"where": ""}


def known(lib: Library) -> dict:
    """文獻庫裡有哪些：{"ids": […], "arxiv": {編號: id}, "doi": {…}}。網頁上的論文連結旁邊標「已在文獻庫」用。"""
    out: dict = {"ids": [], "arxiv": {}, "doi": {}, "urls": {}}
    for ws in lib.all():
        m = (ws.load("paper") or {}).get("meta", {})
        out["ids"].append(ws.id)
        a = re.search(r"(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?/\d{7})", str(m.get("arxiv") or m.get("url") or ""))
        if a:
            out["arxiv"][a.group(1)] = ws.id
        if m.get("doi"):
            out["doi"][str(m["doi"]).lower()] = ws.id
        if m.get("source_url"):
            out["urls"][str(m["source_url"])] = ws.id
    return out


def listing(lib: Library) -> list[dict]:
    """暫存裡的（主頁「網頁上看過的」）：新的在前。"""
    root = folder()
    out = []
    for d in root.iterdir() if root.is_dir() else []:
        if not (d / "paper.json").exists():
            continue
        try:
            row = lib.summary(Workspace(d))
        except Exception:  # noqa: BLE001  寫到一半、壞掉的：跳過
            log.exception("暫存的文件讀不了 %s", d)
            continue
        row["source_url"] = ((read_json(d / "paper.json") or {}).get("meta") or {}).get("source_url", "")
        out.append(row)
    return sorted(out, key=lambda r: r.get("last_opened") or r.get("added") or "", reverse=True)


# ---------- 交一份過來、加入文獻庫 ----------

def open_guest(lib: Library, data: bytes, name: str, meta: dict) -> dict:
    """要用 AI 了：把這份 PDF 放進暫存（已經在文獻庫或暫存裡就用那一份）。文字抽好才回，AI 接著就讀得到。"""
    from .library import sha256_bytes
    pid = sha256_bytes(data)[:12]
    if lib.own(pid):
        return {"id": pid, **where(lib, pid)}
    with _lock:
        ws, fresh = Library(folder()).create_from_pdf(data, name or "paper.pdf", {k: v for k, v in meta.items() if k != "kind"})
        if fresh or not ((ws.load("paper") or {}).get("meta") or {}).get("pages"):
            _light(ws, meta.get("kind", ""))
        ws.patch_item({"last_opened": now_iso(), "status": "reading"})
    return {"id": pid, **where(lib, pid)}


def _light(ws: Workspace, kind: str = "") -> None:
    """暫存的只要頁數、大小和文字（給 AI 讀），不畫整份的頁面圖：網頁那邊自己畫，這裡畫是白花時間。"""
    from contextlib import closing

    from . import kinds, pdfwork
    pages = []
    with pdfwork.open_pdf(ws.root / "source.pdf") as doc:
        for i in range(len(doc)):
            with closing(doc[i]) as page:
                w, h = page.get_size()
            pages.append({"n": i + 1, "w": round(w, 2), "h": round(h, 2), "img": f"pages/page-{i + 1:03d}.webp"})
    text = derive.extract(ws.root)
    kind = kinds.valid(kind) or kinds.detect(pages, text)

    def apply(p):
        p.setdefault("meta", {}).update({"pages": pages, "page_count": len(pages), "kind": kind})
    ws.update("paper", apply)
    ws.update("job", lambda j: j.update(state="done", type="prepare", message="", updated=now_iso()))


_adding = threading.Lock()


def add(app, pid: str, body: dict, data: bytes | None = None) -> dict:
    with _adding:  # 同一篇同時按兩次、兩個分頁一起加：排隊，後面那個看得到前面加好的
        return _add(app, pid, body, data)


def _add(app, pid: str, body: dict, data: bytes | None = None) -> dict:
    """加入文獻庫。data 是 PDF（沒交過來過的話要有）；body：tags、meta、kind、reader（網頁上的筆記，和 reader.json 一樣的樣子）、name。"""
    lib: Library = app.lib
    if app.location.status != "idle":
        raise ValueError(tr("文獻庫移動中，請稍後再試"))
    guest = lib.guest(pid)
    if data is None:
        own = lib.own(pid)
        src = (own or guest).root / "source.pdf" if (own or guest) else None
        if not src or not src.exists():
            raise ValueError(tr("尚未收到 PDF"))
        data = src.read_bytes()
    meta = clean_meta(body.get("meta"))
    kind = meta.pop("kind", "") or str(body.get("kind") or "")
    if guest:
        old = (guest.load("paper") or {}).get("meta") or {}
        meta = {**{k: old[k] for k in META if old.get(k) and k != "kind"}, **meta}
        kind = kind or old.get("kind", "")
    ws, fresh = lib.create_from_pdf(data, str(body.get("name") or "paper.pdf")[:200], meta)
    if ws.id != pid:
        raise ValueError(tr("PDF 內容與編號不符"))
    tags = [str(t).strip()[:60] for t in body.get("tags") or [] if str(t).strip()][:12]
    have = (ws.load("item") or {}).get("tags") or []
    ws.patch_item({"tags": have + [t for t in tags if t not in have], "from_web": now_iso()} if tags else {"from_web": now_iso()})
    if guest:
        _carry(guest, ws)
    reader = body.get("reader") if isinstance(body.get("reader"), dict) else {}
    ops = snapshot_ops(reader)
    if ops:
        ws.apply_reader_ops(ops, client="web")
    if fresh:
        if kind:
            from . import kinds
            if kinds.valid(kind):
                ws.update("paper", lambda p: p.setdefault("meta", {}).__setitem__("kind", kind))
        app.jobs.enqueue(ws, translate_after=False)
    if guest:
        forget(pid)
    app.web_added = {"id": pid, "at": time.time(), "title": meta.get("title_en") or ((ws.load("paper") or {}).get("meta") or {}).get("title_en", ""), "new": fresh,
                     "notes": sum(1 for o in ops if o.get("op") == "note")}
    return {"id": pid, "new": fresh, **where(lib, pid)}


def _carry(guest: Workspace, ws: Workspace) -> None:
    """暫存那一份的筆記、對話、AI 做的導讀和重點、貼進去的圖 → 文獻庫那一份。文獻庫已經有的不蓋掉。"""
    ops = snapshot_ops(guest.load("reader") or {})
    if ops:
        ws.apply_reader_ops(ops, client="web")
    threads = [t for t in chat_store._normalize(guest.load("chat"))["threads"] if t.get("messages")]
    if threads:
        def merge(c):
            mine = chat_store._normalize(c)["threads"]
            ids = {t.get("id") for t in mine}
            mine.extend(t for t in threads if t.get("id") not in ids)
        ws.update("chat", merge)
    entries = (guest.load("discussion") or {}).get("entries") or []
    if entries:
        def merge_d(d):
            mine = d.setdefault("entries", [])
            ids = {e.get("id") for e in mine}
            mine.extend(e for e in entries if e.get("id") not in ids)
        ws.update("discussion", merge_d)
    for f in sorted(guest.root.rglob("*")):
        rel = f.relative_to(guest.root)
        if not f.is_file() or rel.parts[0] in OWN_FILES or rel.parts[0] in OWN_DIRS or f.name.startswith(".") or f.suffix in (".lock", ".tmp"):
            continue
        to = ws.root / rel
        if not to.exists():
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, to)


# ---------- 瀏覽器裡最近看的（主頁「在瀏覽器看過的」） ----------

def recent_save(items) -> int:
    """擴充功能把最近看的清單送過來（標題、網址、讀到哪、幾則筆記、一張小圖）。只留清單，PDF 在瀏覽器那邊。"""
    root = folder()
    (root / "thumbs").mkdir(parents=True, exist_ok=True)
    rows = []
    for d in items if isinstance(items, list) else []:
        pid = str((d or {}).get("id") or "")
        if not re.fullmatch(r"[0-9a-f]{12}", pid) or not re.match(r"^https?://", str(d.get("url") or "")):
            continue
        rows.append({"id": pid, "url": str(d["url"])[:2000], "title": str(d.get("title") or "")[:400], "authors": str(d.get("authors") or "")[:400], "year": str(d.get("year") or "")[:12],
                     "opened": int(d.get("opened") or 0), "page": int(d.get("page") or 1), "pages": int(d.get("pages") or 0), "notes": int(d.get("notes") or 0)})
        thumb = str(d.get("thumb") or "")
        if thumb and len(thumb) < 400_000:
            try:
                raw = base64.b64decode(thumb)
            except ValueError:
                raw = b""
            if raw[:2] == b"\xff\xd8":
                (root / "thumbs" / f"{pid}.jpg").write_bytes(raw)
    write_json_atomic(root / "recent.json", {"items": rows[:60], "at": now_iso()})
    keep = {r["id"] for r in rows}
    for f in (root / "thumbs").glob("*.jpg"):
        if f.stem not in keep:
            f.unlink(missing_ok=True)
    return len(rows)


def recent(lib: Library) -> list[dict]:
    rows = (read_json(folder() / "recent.json") or {}).get("items") or []
    return [{**r, "thumb": (folder() / "thumbs" / f"{r['id']}.jpg").exists()} for r in rows if not lib.own(r["id"])]


def thumb(pid: str) -> Path | None:
    p = folder() / "thumbs" / f"{pid}.jpg"
    return p if re.fullmatch(r"[0-9a-f]{12}", pid or "") and p.exists() else None


def take(app, pid: str) -> dict:
    """在主頁按「＋」：交過來過的直接加；不然照網址抓。網頁上寫的筆記，擴充功能下次對齊時會送過來（docs.js 的 align）。"""
    if app.lib.guest(pid):
        return add(app, pid, {})
    row = next((r for r in (read_json(folder() / "recent.json") or {}).get("items") or [] if r["id"] == pid), None)
    if not row:
        raise ValueError(tr("找不到這篇論文"))
    data, name, meta = app.lib.fetch(row["url"])
    ws, fresh = app.lib.create_from_pdf(data, name, {**{"title_en": row["title"], "authors": row["authors"], "year": row["year"]}, **{k: v for k, v in meta.items() if v}})
    ws.patch_item({"from_web": now_iso()})
    if fresh:
        app.jobs.enqueue(ws, translate_after=False)
    return {"id": ws.id, "new": fresh, "where": "library"}


def show(what: str) -> bool:
    """打開擴充功能的資料夾，或叫出瀏覽器（一個新視窗，游標已經在網址列）。找不到那個瀏覽器回 False。
    chrome://extensions 只能自己在網址列打：從外面給的網址，瀏覽器會擋掉，變成空白分頁——所以前端先把它放進剪貼簿。"""
    import os
    import subprocess
    import sys

    from .reader_files import reveal
    if what == "show":
        reveal(home())
        return True
    edge = what == "edge"
    if sys.platform == "darwin":
        exe = Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" if edge else "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        tries = [exe, Path.home() / str(exe).lstrip("/")]
    elif sys.platform.startswith("win"):
        rel = r"Microsoft\Edge\Application\msedge.exe" if edge else r"Google\Chrome\Application\chrome.exe"
        tries = [Path(os.environ[k]) / rel for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA") if os.environ.get(k)]
    else:
        from shutil import which
        hit = which("microsoft-edge" if edge else "google-chrome")
        tries = [Path(hit)] if hit else []
    for p in tries:
        if p.exists():
            subprocess.Popen([str(p)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, start_new_session=True)
            return True
    return False


def forget(pid: str) -> bool:
    d = folder() / pid
    if not re.fullmatch(r"[0-9a-f]{12}", pid or "") or not d.is_dir():
        return False
    shutil.rmtree(d, ignore_errors=True)
    return not d.exists()


def sweep(days: int = KEEP_DAYS) -> int:
    """太久沒看的暫存清掉（開程式時一次）。"""
    root, n = folder(), 0
    for d in root.iterdir() if root.is_dir() else []:
        if not re.fullmatch(r"[0-9a-f]{12}", d.name):
            continue
        # 照資料夾裡最後動過的那個檔案算。last_opened 只有第一次用 AI 時寫，之後天天在問的也會被當成很久沒看
        try:
            old = (time.time() - max((f.stat().st_mtime for f in d.rglob("*") if f.is_file()), default=d.stat().st_mtime)) / 86400
        except OSError:
            continue
        if old > days:
            n += forget(d.name)
    return n


# ---------- 放一份擴充功能到這台電腦（Chrome 從資料夾載入） ----------

def home() -> Path:
    return config.HOME / "extension"


def build(dest: Path | None = None) -> Path:
    from .extbuild import build as make
    return make(dest or home())


def status() -> dict:
    """設定 → 瀏覽器：放好了沒、是不是這一版的、上次擴充功能來問好是什麼時候。"""
    d = home()
    have = (read_json(d / "manifest.json") or {}).get("version", "") if d.is_dir() else ""
    return {"path": str(d), "have": have, "version": ext_version(), "seen": seen.get("at", 0), "seen_version": seen.get("version", ""), "browser": seen.get("browser", "")}


seen: dict = {}  # 擴充功能上次來問好：{at, version, browser}（只在記憶體：程式開著的期間）


def note_seen(version: str, browser: str) -> None:
    """只收看得懂的：這條路不用權杖，任何網站都打得到，它寫什麼這裡就記什麼的話，設定頁會把別人的內容畫出來。"""
    if browser in ("Chrome", "Edge") and re.fullmatch(r"[\d.]{1,20}", version or ""):
        seen.update(at=time.time(), version=version, browser=browser)


def refresh_if_installed() -> None:
    """程式更新了：這台裝過擴充功能的話，把資料夾裡的換成新的（擴充功能問好時發現有新版，會自己重新載入）。"""
    try:
        s = status()
        if s["have"] and s["have"] != s["version"]:
            build()
            log.info("瀏覽器擴充功能換成 %s", s["version"])
    except Exception:  # noqa: BLE001  換不成不影響程式
        log.exception("更新擴充功能的資料夾失敗")


