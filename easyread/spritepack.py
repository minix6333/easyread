"""桌面精靈的角色素材包：使用者自己的一個 zip，匯入後角色、傳送門、配色都換成它的。

- 素材是使用者的檔案，不放進程式庫：存在這台電腦的 HOME/sprite/pack/，另外放一份在文獻庫的 _sprite/pack.zip，
  共用同一個文獻庫的其他電腦會自己裝起來（sync）。
- zip 裡認得的：characters/<姿勢>.svg（至少一張）、motion/<姿勢>.svg（同名，多了眨眼和嘴形的圖層）、props/portal.png、
  tokens.json（尺寸、顏色）、states.json（每個姿勢的名字）。其他的檔案收著、不用。最外面多包一層資料夾也可以。
- 裡面的東西當成不可信的：檔名只收簡單的英數字、不能往上跳；SVG 有腳本、事件、外部連結、自訂實體（展開後可以藏東西）的整包不收；
  讀多少都有上限，不信 zip 自己寫的大小；送出去時帶著擋腳本的 CSP（server.py 的 _send），頁面放進畫面之前還會再清一次（puppet.js 的 clean）。
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import shutil
import threading
import time
import zipfile
import zlib
from pathlib import Path
from uuid import uuid4

from . import config
from .i18n import tr
from .log import log

DIR, ZIP = "_sprite", "pack.zip"
MAX_ZIP, MAX_ALL, MAX_FILES, MAX_SVG, MAX_PIC = 60_000_000, 160_000_000, 500, 3_000_000, 40_000_000
HIGH, WIDE = 88.0, 132.0  # 待機那一張站著多高（腳底才會踩在同一條線上）、最寬多寬
_REL = re.compile(r"(?:characters|motion|icons|props|background)/[A-Za-z0-9_-]{1,40}\.(?:svg|png|webp)|(?:tokens|states|iconmap)\.json|[A-Za-z0-9_-]{1,40}\.(?:md|txt)")
_BAD = re.compile(rb"<!\s*ENTITY|<!\s*DOCTYPE[^>]*\[|<\s*(?:[\w.-]+:)?(?:script|foreignObject|iframe|handler|listener)\b|\son[a-z]+\s*=|javascript:|@import|(?:href|src)\s*=\s*[\"']\s*(?!#|data:image/)|url\(\s*[\"']?\s*(?!#|data:image/)", re.I)
_TYPES = {".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json"}
_lock = threading.RLock()


def folder() -> Path:
    return config.HOME / "sprite" / "pack"


def _json(p: Path) -> dict | list:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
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
    if not infos or len(infos) > MAX_FILES or any(i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or i.flag_bits & 1 for i in infos):
        raise ValueError(tr("無法讀取這個素材包"))
    names = [i.filename.replace("\\", "/") for i in infos]
    top = names[0].split("/", 1)[0] + "/"
    strip = len(top) if "/" in names[0] and all(n.startswith(top) for n in names) and top[:-1] not in ("characters", "motion", "icons", "props", "background") else 0
    out, total = {}, 0
    for i, n in zip(infos, names):
        rel = n[strip:]
        if not _REL.fullmatch(rel):
            continue
        cap = MAX_PIC if rel.endswith((".png", ".webp")) else MAX_SVG
        try:
            with z.open(i) as f:
                raw = f.read(cap + 1)
        except (zipfile.BadZipFile, zlib.error, ValueError, OSError, EOFError, NotImplementedError, RuntimeError):
            raise ValueError(tr("無法讀取這個素材包")) from None
        total += len(raw)
        if len(raw) > cap or total > MAX_ALL:
            raise ValueError(tr("無法讀取這個素材包"))
        if rel.endswith(".svg") and (b"<svg" not in raw[:4000] or _BAD.search(raw)):
            raise ValueError(tr("素材包裡有不安全的圖檔：{name}", name=rel))
        if rel.endswith(".png") and not raw.startswith(b"\x89PNG") or rel.endswith(".webp") and raw[8:12] != b"WEBP":
            raise ValueError(tr("素材包裡有不安全的圖檔：{name}", name=rel))
        out[rel] = raw
    if not any(r.startswith("characters/") for r in out):
        raise ValueError(tr("素材包裡沒有角色（characters 資料夾的 SVG）"))
    return out


def _rename(a: Path, b: Path) -> None:
    """Windows 的防毒、檔案總管會短暫占住剛寫好的資料夾：等一下再試。"""
    for n in range(20):
        try:
            a.rename(b)
            return
        except PermissionError:
            if n == 19:
                raise
            time.sleep(0.1)


def _push(lib_root: Path, data: bytes) -> None:
    d = Path(lib_root) / DIR
    d.mkdir(exist_ok=True)
    t = d / f".{uuid4().hex[:8]}.tmp"
    try:
        t.write_bytes(data)
        t.replace(d / ZIP)
    finally:
        t.unlink(missing_ok=True)


def _later() -> Path:
    return config.HOME / "sprite" / "pack-push.zip"  # 還沒放進文獻庫的那一份（雲端硬碟剛好不能寫）


def install(data: bytes, lib_root: Path | None = None) -> dict:
    """裝起來（換掉原本的）。lib_root：同時放一份在文獻庫，其他電腦跟著有。裝到一半失敗就留著原本的。"""
    files, sha = _read(data), hashlib.sha256(data).hexdigest()
    with _lock:
        dst = folder()
        dst.parent.mkdir(parents=True, exist_ok=True)
        for x in [*dst.parent.glob("pack.*.tmp"), *dst.parent.glob("pack.*.old")]:  # 上次沒收乾淨的
            shutil.rmtree(x, ignore_errors=True)
        tmp, old = (dst.with_name(f"pack.{uuid4().hex[:8]}.{k}") for k in ("tmp", "old"))
        try:
            for rel, raw in files.items():
                f = tmp / rel
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(raw)
            (tmp / ".sha").write_text(sha, encoding="utf-8")
            if not _info(tmp):
                raise ValueError(tr("無法讀取這個素材包"))
            if dst.exists():
                _rename(dst, old)
            try:
                _rename(tmp, dst)
            except OSError:
                if old.exists():
                    _rename(old, dst)
                raise
        except OSError:
            log.warning("素材包裝不起來", exc_info=True)  # i18n-ok 記錄
            raise ValueError(tr("無法更換素材包，請稍後再試")) from None
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
            shutil.rmtree(old, ignore_errors=True)
        _later().unlink(missing_ok=True)
        if lib_root:
            try:
                _push(lib_root, data)
            except OSError:
                log.warning("素材包沒有放進文獻庫，之後再試", exc_info=True)  # i18n-ok 記錄
                _later().write_bytes(data)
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
    stamp = None
    try:
        if src and _later().is_file():  # 這台剛換的還沒放進去：先放，不要被舊的蓋回來
            _push(lib_root, _later().read_bytes())
            _later().unlink(missing_ok=True)
        if not src or not src.is_file():
            return
        st = src.stat()
        now = (st.st_size, st.st_mtime_ns)
        if _seen.get(str(src)) == now:
            return
        data = src.read_bytes()
        stamp = now  # 讀到了才算看過；讀不到（雲端硬碟還在下載）下次再來
        sha = hashlib.sha256(data).hexdigest()
        if sha not in off and sha != _sha():
            install(data)
            log.info("裝了角色素材包（%s）", src)  # i18n-ok 記錄
    except OSError as e:
        log.warning("角色素材包同步不了（%s）：%s", src, e)  # i18n-ok 記錄
    except Exception as e:  # 壞掉的素材包：不能連累精靈其他的功能
        log.warning("角色素材包裝不起來（%s）：%s", src, e)  # i18n-ok 記錄
    if stamp:
        _seen[str(src)] = stamp


def remove(lib_root: Path | None = None) -> dict:
    """移除：記住是哪一份，之後不會自己又裝回來（再匯入一次就有）。"""
    with _lock:
        sha = _sha()
        if sha:
            f = config.HOME / "sprite" / "pack-off.json"
            old = _json(f)
            f.write_text(json.dumps(sorted({*(old if isinstance(old, list) else []), sha})[-20:]), encoding="utf-8")
        shutil.rmtree(folder(), ignore_errors=True)
        _later().unlink(missing_ok=True)
        if lib_root:
            (Path(lib_root) / DIR / ZIP).unlink(missing_ok=True)
    return {"pack": None}


def allow(data: bytes) -> None:
    """使用者自己又匯入了一次以前移除過的那一份。"""
    f = config.HOME / "sprite" / "pack-off.json"
    old, sha = _json(f), hashlib.sha256(data).hexdigest()
    if isinstance(old, list) and sha in old:
        f.write_text(json.dumps([x for x in old if x != sha]), encoding="utf-8")


def _size(svg: Path) -> tuple[float, float]:
    n = r"[-+]?\d*\.?\d+(?:e[-+]?\d+)?"
    m = re.search(rf"viewBox\s*=\s*[\"']\s*{n}[\s,]+{n}[\s,]+({n})[\s,]+({n})\s*[\"']", svg.read_text(encoding="utf-8", errors="replace")[:6000], re.I)
    w, h = (float(m[1]), float(m[2])) if m else (0.0, 0.0)
    if not (1 <= w < 1e5 and 1 <= h < 1e5):
        raise ValueError("viewBox")
    return w, h


def _color(v) -> str:
    return v.lower() if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else ""


def _info(base: Path) -> dict | None:
    stills = sorted(p.stem for p in (base / "characters").glob("*.svg")) if (base / "characters").is_dir() else []
    if not stills:
        return None
    v = (base / ".sha").read_text(encoding="utf-8").strip()[:12]
    tokens, states = _json(base / "tokens.json"), _json(base / "states.json")
    color = tokens.get("color") if isinstance(tokens, dict) else None
    color = color if isinstance(color, dict) else {}
    w, h = _size(base / "characters" / f"{'idle' if 'idle' in stills else stills[0]}.svg")
    for s in stills:
        _size(base / "characters" / f"{s}.svg")
    labels = {str(x.get("id")): str(x.get("label") or "")[:20] for x in states if isinstance(x, dict)} if isinstance(states, list) else {}

    def url(rel: str) -> str:
        return f"/sprite/pack/{rel}?v={v}" if (base / rel).is_file() else ""
    return {"v": v, "unit": round(min(HIGH / h, WIDE / w), 5),
            "poses": [{"id": s, "label": labels.get(s, ""), "still": url(f"characters/{s}.svg"), "motion": url(f"motion/{s}.svg")} for s in stills],
            "portal": url("props/portal.png"), "cover": url("background/garage.png"),
            "color": {k: c for k, c in ((k, _color(color.get(k))) for k in ("portal", "ink", "night", "paper", "steel", "mint", "alert", "focus")) if c}}


def info() -> dict | None:
    """頁面要的：每個姿勢的網址、一個單位是幾像素、顏色、傳送門的圖。沒有素材包（或是壞了）就是 None。"""
    try:
        return _info(folder())
    except Exception as e:  # 檔案被動過、只剩一半：當成沒有，精靈其他的功能照常
        log.warning("素材包讀不出來：%s", e)  # i18n-ok 記錄
        return None


def path(rel: str) -> Path | None:
    """要送出去的檔案：只送認得的那幾種。"""
    return folder() / rel if _REL.fullmatch(rel or "") and (folder() / rel).is_file() and Path(rel).suffix in _TYPES else None


def ctype(p: Path) -> str:
    return _TYPES[p.suffix]
