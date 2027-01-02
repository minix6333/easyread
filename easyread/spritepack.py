"""桌面精靈的角色素材包：使用者自己的一個 zip，匯入後角色、傳送門、配色都換成它的。

- 素材是使用者的檔案，不放進程式庫：存在這台電腦的 HOME/sprite/pack/，另外放一份在文獻庫的 _sprite/pack.zip，
  共用同一個文獻庫的其他電腦會自己裝起來（sync）。
- zip 裡認得的：characters/<姿勢>.svg（至少一張）、motion/<姿勢>.svg（同名，多了眨眼和嘴形的圖層）、props/portal.png、
  tokens.json（尺寸、顏色）、states.json（每個姿勢的名字）。其他的檔案收著、不用。最外面多包一層資料夾也可以。
- 裡面的東西當成不可信的：檔名只收簡單的英數字、不能往上跳；SVG 有腳本、事件、外部連結的整包不收；送出去時帶著擋腳本的 CSP（server.py 的 _send）。
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import shutil
import threading
import zipfile
from pathlib import Path
from uuid import uuid4

from . import config
from .i18n import tr
from .log import log

DIR, ZIP = "_sprite", "pack.zip"
MAX_ZIP, MAX_ALL, MAX_FILES, MAX_SVG = 60_000_000, 160_000_000, 500, 3_000_000
_REL = re.compile(r"(?:characters|motion|icons|props|background)/[A-Za-z0-9_-]{1,40}\.(?:svg|png|webp)|(?:tokens|states|iconmap)\.json|[A-Za-z0-9_-]{1,40}\.(?:md|txt)")
_BAD = re.compile(rb"<\s*script|<\s*foreignObject|<\s*iframe|\son[a-z]+\s*=|javascript:|@import|(?:href|src)\s*=\s*[\"']\s*(?!#|data:image/)|url\(\s*[\"']?\s*(?!#|data:image/)", re.I)
_TYPES = {".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json"}
_lock = threading.RLock()


def folder() -> Path:
    return config.HOME / "sprite" / "pack"


def _json(p: Path) -> dict | list:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _read(data: bytes) -> dict[str, bytes]:
    """zip → {相對路徑: 內容}。有一個不對就整包不收。"""
    if not data or len(data) > MAX_ZIP:
        raise ValueError(tr("無法讀取這個素材包"))
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        infos = [i for i in z.infolist() if not i.is_dir() and "__MACOSX/" not in i.filename and not i.filename.rsplit("/", 1)[-1].startswith(".")]
    except (zipfile.BadZipFile, ValueError, OSError):
        raise ValueError(tr("無法讀取這個素材包")) from None
    if not infos or len(infos) > MAX_FILES or sum(i.file_size for i in infos) > MAX_ALL:
        raise ValueError(tr("無法讀取這個素材包"))
    names = [i.filename.replace("\\", "/") for i in infos]
    top = names[0].split("/", 1)[0] + "/"
    strip = len(top) if "/" in names[0] and all(n.startswith(top) for n in names) and top[:-1] not in ("characters", "motion", "icons", "props", "background") else 0
    out = {}
    for i, n in zip(infos, names):
        rel = n[strip:]
        if not _REL.fullmatch(rel):
            continue
        raw = z.read(i)
        if rel.endswith(".svg") and (len(raw) > MAX_SVG or b"<svg" not in raw[:2000] or _BAD.search(raw)):
            raise ValueError(tr("素材包裡有不安全的圖檔：{name}", name=rel))
        if rel.endswith(".png") and not raw.startswith(b"\x89PNG") or rel.endswith(".webp") and raw[8:12] != b"WEBP":
            raise ValueError(tr("素材包裡有不安全的圖檔：{name}", name=rel))
        out[rel] = raw
    if not any(r.startswith("characters/") for r in out):
        raise ValueError(tr("素材包裡沒有角色（characters 資料夾的 SVG）"))
    return out


def install(data: bytes, lib_root: Path | None = None) -> dict:
    """裝起來（換掉原本的）。lib_root：同時放一份在文獻庫，其他電腦跟著有。"""
    files, sha = _read(data), hashlib.sha256(data).hexdigest()
    with _lock:
        dst = folder()
        tmp = dst.with_name(f"pack.{uuid4().hex[:8]}.tmp")
        for rel, raw in files.items():
            f = tmp / rel
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(raw)
        (tmp / ".sha").write_text(sha, encoding="utf-8")
        if dst.exists():
            old = dst.with_name(f"pack.{uuid4().hex[:8]}.old")
            dst.rename(old)
            tmp.rename(dst)
            shutil.rmtree(old, ignore_errors=True)
        else:
            tmp.rename(dst)
        if lib_root:
            try:
                d = Path(lib_root) / DIR
                d.mkdir(exist_ok=True)
                t = d / f".{uuid4().hex[:8]}.tmp"
                t.write_bytes(data)
                t.replace(d / ZIP)
            except OSError:
                log.warning("素材包沒有放進文獻庫（只有這台有）", exc_info=True)  # i18n-ok 記錄
    return info() or {}


def _sha() -> str:
    try:
        return (folder() / ".sha").read_text(encoding="utf-8").strip()
    except OSError:
        return ""


_seen: dict[str, tuple] = {}


def sync(lib_root: Path | None) -> None:
    """文獻庫裡有別台放的素材包，這台還沒有：裝起來。同一份不重複裝，移除過的不再裝回來。"""
    off = _json(config.HOME / "sprite" / "pack-off.json")
    off = set(off) if isinstance(off, list) else set()
    src = Path(lib_root) / DIR / ZIP if lib_root else None
    try:
        if not src or not src.is_file():
            return
        s = src.stat()
        stamp = (s.st_size, s.st_mtime_ns)
        if _seen.get(str(src)) == stamp:
            return
        _seen[str(src)] = stamp
        data = src.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        if sha in off or sha == _sha():
            return
        install(data)
        log.info("裝了角色素材包（%s）", src)  # i18n-ok 記錄
    except (OSError, ValueError) as e:
        log.warning("角色素材包裝不起來（%s）：%s", src, e)  # i18n-ok 記錄


def remove(lib_root: Path | None = None) -> dict:
    """移除：記住是哪一份，之後不會自己又裝回來（再匯入一次就有）。"""
    with _lock:
        sha = _sha()
        if sha:
            f = config.HOME / "sprite" / "pack-off.json"
            old = _json(f)
            f.write_text(json.dumps(sorted({*(old if isinstance(old, list) else []), sha})[-20:]), encoding="utf-8")
        shutil.rmtree(folder(), ignore_errors=True)
        if lib_root:
            (Path(lib_root) / DIR / ZIP).unlink(missing_ok=True)
    return {"pack": None}


def allow(data: bytes) -> None:
    """使用者自己又匯入了一次以前移除過的那一份。"""
    f = config.HOME / "sprite" / "pack-off.json"
    old, sha = _json(f), hashlib.sha256(data).hexdigest()
    if isinstance(old, list) and sha in old:
        f.write_text(json.dumps([x for x in old if x != sha]), encoding="utf-8")


def _height(svg: Path) -> float:
    m = re.search(r"viewBox\s*=\s*[\"']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+[\d.]+[\s,]+([\d.]+)", svg.read_text(encoding="utf-8", errors="replace")[:3000])
    return float(m[1]) if m else 100.0


def _color(v) -> str:
    return v.lower() if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else ""


def info() -> dict | None:
    """頁面要的：每個姿勢的網址、一個單位是幾像素、顏色、傳送門的圖。沒有素材包就是 None。"""
    base = folder()
    stills = sorted(p.stem for p in (base / "characters").glob("*.svg")) if (base / "characters").is_dir() else []
    if not stills:
        return None
    v = _sha()[:12]
    tokens, states = _json(base / "tokens.json"), _json(base / "states.json")
    tokens = tokens if isinstance(tokens, dict) else {}
    px, color = (tokens.get(k) if isinstance(tokens.get(k), dict) else {} for k in ("px", "color"))
    try:
        high = min(200.0, max(40.0, float(px.get("idleH") or 88)))
    except (TypeError, ValueError):
        high = 88.0
    first = "idle" if "idle" in stills else stills[0]
    labels = {str(s.get("id")): str(s.get("label") or "")[:20] for s in states if isinstance(s, dict)} if isinstance(states, list) else {}

    def url(rel: str) -> str:
        return f"/sprite/pack/{rel}?v={v}" if (base / rel).is_file() else ""
    return {"v": v, "unit": round(high / max(1.0, _height(base / "characters" / f"{first}.svg")), 5), "high": high,
            "poses": [{"id": s, "label": labels.get(s, ""), "still": url(f"characters/{s}.svg"), "motion": url(f"motion/{s}.svg")} for s in stills],
            "portal": url("props/portal.png"), "cover": url("background/garage.png"),
            "color": {k: c for k, c in ((k, _color(color.get(k))) for k in ("portal", "ink", "night", "paper", "steel", "mint", "alert", "focus")) if c}}


def path(rel: str) -> Path | None:
    """要送出去的檔案：只送認得的那幾種。"""
    return folder() / rel if _REL.fullmatch(rel or "") and (folder() / rel).is_file() and Path(rel).suffix in _TYPES else None


def ctype(p: Path) -> str:
    return _TYPES[p.suffix]
