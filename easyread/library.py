"""文献库：一个目录里放多篇论文，每篇一个子目录（目录名就是 id，取 PDF 的 SHA-256 前 12 位）。"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from . import covers, paths
from . import sources
from .i18n import tr
from .log import log
from .store import SCHEMA, Workspace, empty_discussion, empty_reader, now_iso, file_version, read_json, write_json_atomic



def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _progress(p: dict, pages: int) -> float:
    """讀到多少（0–1）。文章優先時記的是譯文捲到的比例；PDF 優先時譯文沒在捲（比例一直是 0），用讀到第幾頁算。"""
    ratio = float(p.get("ratio") or 0)
    page = int(p.get("page") or 0)
    if pages and page > 1:
        ratio = max(ratio, min(1.0, page / pages))
    return round(ratio, 2)


class Library:
    def __init__(self, root: Path):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._seen: dict[Path, tuple] = {}  # 列表摘要：資料夾 → (檔案版本, 上次的摘要)

    guests: Path | None = None  # 瀏覽器擴充功能交過來、還沒加入文獻庫的文件放這裡（webext.py）；/api/p/<id>/… 一樣找得到

    def ws(self, pid: str) -> Workspace | None:
        return self.own(pid) or self.guest(pid)

    def own(self, pid: str) -> Workspace | None:
        """真的在文獻庫裡的。"""
        return self._at(self.root, pid)

    def guest(self, pid: str) -> Workspace | None:
        return self._at(self.guests, pid) if self.guests else None

    @staticmethod
    def _at(root: Path, pid: str) -> Workspace | None:
        if not re.fullmatch(r"[A-Za-z0-9_\-]{4,64}", pid or ""):
            return None
        p = root / pid
        return Workspace(p) if (p / "paper.json").exists() else None

    def all(self) -> list[Workspace]:
        return [Workspace(p) for p in sorted(self.root.iterdir()) if p.is_dir() and not p.name.startswith(".") and (p / "paper.json").exists()]

    # ---------- 列表摘要 ----------
    def summary(self, ws: Workspace) -> dict:
        """列表上的一筆。四個檔案都沒動過就用上次讀的（三百份文件要讀一千多個檔案，在雲端硬碟上更慢）；工作狀態和封面每次都重看。
        剛寫過的（三秒內）不留：有些檔案系統的時間不夠細，同一刻改兩次、大小又一樣時會看不出來。"""
        files = (ws.paper_path, ws.item_path, ws.reader_path, ws.discussion_path)
        stamp, seen = tuple(file_version(p) for p in files), self._seen
        hit = seen.get(ws.root)
        if not hit or hit[0] != stamp:
            hit = (stamp, *self._summary(ws))
            if all(time.time() - int(v.split("-")[0], 16) / 1e9 > 3 for v in stamp if v != "0"):
                seen[ws.root] = hit
            else:
                seen.pop(ws.root, None)
        base, cover = hit[1], hit[2]
        return {**base, "tags": list(base["tags"]), "meta_override": dict(base["meta_override"]), **self._live(ws, cover)}

    def _summary(self, ws: Workspace) -> tuple[dict, dict | None]:
        paper = ws.load("paper") or {}
        meta = dict(paper.get("meta", {}))
        item = ws.load("item") or {}
        meta.update({k: v for k, v in (item.get("meta_override") or {}).items() if v or k == "doi"})
        reader = ws.load("reader") or {}
        disc = ws.load("discussion") or {}
        tr = paper.get("translation", {})
        notes = [n for n in reader.get("notes", {}).values() if not n.get("deleted")]
        replied = {e.get("reply_to") for e in disc.get("entries", []) if e.get("reply_to")}
        abstract = next((b.get("zh") or b.get("en") for b in paper.get("blocks", []) if b.get("role") == "abstract"), "") or meta.get("abstract_en", "")
        return {
            "id": ws.id,
            "title_zh": meta.get("title_zh", ""), "title_en": nice_title(meta.get("title_en", ""), meta.get("source", "")), "short_zh": meta.get("short_zh", ""), "target": meta.get("target", ""),
            "kind": meta.get("kind", ""),
            "authors": meta.get("authors", ""), "affiliation": meta.get("affiliation", ""),
            "year": meta.get("year") or _year(meta.get("date", "")), "date": meta.get("date", ""),
            "venue": meta.get("venue", ""), "arxiv": meta.get("arxiv", ""), "url": _link(meta), "doi": meta.get("doi", ""),
            "pages": meta.get("page_count", 0), "done_pages": len(tr.get("done_pages", [])), "en_pages": len(tr.get("en_pages", [])),
            "abstract": abstract,
            "meta_override": item.get("meta_override") or {},
            "tags": item.get("tags", []), "status": item.get("status", "unread"), "starred": bool(item.get("starred")),
            "added": item.get("added", ""), "last_opened": item.get("last_opened", ""),
            "progress": _progress(reader.get("progress") or {}, meta.get("page_count", 0)),
            "notes": len([n for n in notes if n.get("kind") != "highlight"]),
            "highlights": len([n for n in notes if n.get("kind") == "highlight"]),
            "open_questions": len([n for n in notes if n.get("kind") == "question" and n["id"] not in replied]),
            "discussions": len(disc.get("entries", [])),
            "has_paper_note": bool((reader.get("paper_note") or {}).get("body")),
        }, covers.clean(item.get("cover"))

    def _live(self, ws: Workspace, cover) -> dict:
        """工作狀態和封面的圖：不在那四個檔案裡，每次都看。cover：自己挑的封面（covers.clean 過的）。"""
        from . import jobs as _jobs  # 延後 import：jobs 也 import 這個模組
        job = _jobs.view(ws.load("job")) or {}
        return {
            "job": {k: job.get(k) for k in ("type", "state", "message", "done", "total", "updated", "error", "failed", "scope", "read", "model", "target", "pages", "cap_check", "page_cap", "usage", "usage_total")} if job else None,
            # 這台的快取還沒有第一頁的圖（另一台匯入的論文）也給網址：伺服器收到請求時從 PDF 做出來（derive.py）
            # 卡片上的封面（covers.py 裁好的橫圖）；c 是版本，封面換了網址就變。清單那種小縮圖還是用整頁（thumb）
            "cover": f"/p/{ws.id}/cover.webp?c={covers.stamp(ws.root, cover)}" if (ws.root / "source.pdf").exists() or (paths.derived(ws.root, "pages") / "page-001.webp").exists() else "",
            "cover_custom": bool(cover),
            "thumb": f"/p/{ws.id}/pages/page-001.webp?v=2" if (paths.derived(ws.root, "pages") / "page-001.webp").exists() or (ws.root / "source.pdf").exists() else "",
        }

    def list(self) -> list[dict]:
        return [self.summary(ws) for ws in self.all()]

    # ---------- 导入 ----------
    def create_from_pdf(self, data: bytes, filename: str, meta: dict | None = None) -> tuple[Workspace, bool]:
        """建目录、落 PDF 和空数据文件。渲染原页、抽文字放到后台任务里做。返回 (目录, 是否新建)。"""
        if not data.startswith(b"%PDF"):
            raise ValueError(tr("不是 PDF 文件"))
        digest = sha256_bytes(data)
        pid = digest[:12]
        ws = Workspace(self.root / pid)
        if (ws.root / "paper.json").exists():
            return ws, False
        ws.root.mkdir(parents=True, exist_ok=True)
        (ws.root / "source.pdf").write_bytes(data)
        base_meta = {"title_zh": "", "title_en": "", "authors": "", "source": filename, "source_sha256": digest, "pdf": "source.pdf"}
        base_meta.update(meta or {})
        if not base_meta.get("title_en"):
            pdf = ws.root / "source.pdf"
            base_meta["title_en"] = nice_title(_pdf_title(pdf)) or nice_title(filename) or _page_title(pdf) or Path(filename).stem
        write_json_atomic(ws.paper_path, {
            "schema": SCHEMA, "meta": base_meta,
            "translation": {"scope": "未开始", "done_pages": [], "note": ""},  # i18n-ok 存进 paper.json
            "glossary": [], "references": [], "blocks": [],
        })
        write_json_atomic(ws.discussion_path, empty_discussion())
        write_json_atomic(ws.reader_path, empty_reader())
        write_json_atomic(ws.item_path, {"added": now_iso(), "tags": [], "status": "unread", "starred": False})
        return ws, True

    def fetch(self, ref: str) -> tuple[bytes, str, dict]:
        """链接、arXiv 编号、DOI、标题 → (PDF, 文件名, 元数据)。见 sources.py。"""
        try:
            return sources.fetch(ref)
        except sources.SourceError as e:
            log.warning("导入失败 %s：%s", ref[:200], e)  # 用户说“某个链接导不进来”时能查到原因
            raise

    def trash(self, pid: str) -> Path:
        ws = self.own(pid)
        if not ws:
            raise KeyError(pid)
        dest = self.root / ".trash" / f"{pid}-{datetime.now():%Y%m%d%H%M%S}"
        dest.parent.mkdir(exist_ok=True)
        # 只整体改名，不用 shutil.move：改名失败时它会退回“复制再删”，删到一半出错就剩半个目录。
        # 刚取消的翻译要零点几秒才停下（Claude Code 进程的工作目录就在这里），多等几次
        for attempt in range(20):
            try:
                ws.root.rename(dest)
                return dest
            except PermissionError:
                if attempt == 19:
                    raise ValueError(tr("这篇论文的文件还被占用着（可能正在翻译或生成图片），等几秒再删")) from None
                time.sleep(0.25)
        return dest

    def find_by_sha(self, digest: str) -> Workspace | None:
        return self.own(digest[:12])


def _year(date: str) -> str:
    m = re.search(r"(19|20)\d{2}", date or "")
    return m.group(0) if m else ""


_JUNK_TITLE = re.compile(r"^(?:(?:microsoft )?powerpoint(?: (?:presentation|簡報|演示文稿))?|(?:microsoft )?word(?: document)?|presentation\d*|slides?|document\d*|untitled.*|無標題.*|title|標題|new|temp|download|file|paper|pdf|\d+|\W*)$", re.I)  # i18n-ok 比對
_MAKER = re.compile(r"^\s*microsoft (?:powerpoint|word|excel)\s*-\s*", re.I)
_TAIL = re.compile(r"(?:\.(?:pdf|pptx?|docx?|key|dvi|tex|odp|odt))+$|\s*-\s*(?:copy|複製|副本)$|\s*\(\d+\)$", re.I)  # i18n-ok 比對


def nice_title(title: str, filename: str = "") -> str:
    """PDF 裡寫的標題常常是「PowerPoint 簡報」「Microsoft PowerPoint - L8.ppt」：前後多的拿掉，整個沒有意義就用檔名。"""
    def trim(s: str) -> str:
        s = _MAKER.sub("", " ".join(str(s or "").split()))
        for _ in range(3):
            s = _TAIL.sub("", s).strip()
        return s
    t = trim(title)
    if t and not _JUNK_TITLE.match(t):
        return t
    return (trim(Path(filename).name.replace("_", " ")) or t) if filename else ""


def _page_title(path: Path) -> str:
    """第一頁最大的那行字：投影片、講義的標題多半就是它。"""
    try:
        from pypdfium2 import raw

        from . import pdfwork
        with pdfwork.open_pdf(path) as doc:  # 一定要經過這裡：PDFium 不能好幾條執行緒一起用（旁邊正在畫頁面時會整個程式當掉）
            tp = doc[0].get_textpage()
            n = min(tp.count_chars(), 1500)
            text = tp.get_text_range(0, n)
            sizes = [round(raw.FPDFText_GetFontSize(tp.raw, i) * 2) / 2 for i in range(len(text[:n]))]
        runs = []
        for size, ch in zip(sizes, text):
            if ch.isspace():
                if runs:
                    runs[-1][1] += " "
                continue
            if runs and abs(runs[-1][0] - size) <= 1:
                runs[-1][1] += ch
            else:
                runs.append([size, ch])
    except Exception:  # noqa: BLE001 —— 加密的、壞的：用檔名
        return ""
    good = [(s, " ".join(t.split())) for s, t in runs if sum(c.isalpha() for c in t) >= 4]
    top = max(good, key=lambda r: r[0], default=(0, ""))
    return top[1][:120] if 4 <= len(top[1]) <= 160 and top[0] >= 14 else ""


def _pdf_title(path: Path) -> str:
    try:
        import pypdf
        t = (pypdf.PdfReader(str(path)).metadata or {}).get("/Title", "") or ""
        return str(t).strip()
    except Exception:  # noqa: BLE001
        return ""


def migrate_folder(src: Path, lib: Library) -> Workspace:
    """把旧版技能生成的“xxx-共读”目录搬进文献库。"""
    src = Path(src)
    data = (src / "source.pdf").read_bytes()
    pid = sha256_bytes(data)[:12]
    dest = lib.root / pid
    if not dest.exists():
        shutil.copytree(src, dest, ignore=shutil.ignore_patterns("server.json", "*.html", "打开共读.cmd", ".write.lock"))  # i18n-ok 旧版文件名
    ws = Workspace(dest)
    if not ws.item_path.exists():
        write_json_atomic(ws.item_path, {"added": now_iso(), "tags": [], "status": "reading", "starred": False})
    reader = read_json(ws.reader_path, {}) or {}
    reader.setdefault("paper_note", {})
    write_json_atomic(ws.reader_path, reader)
    return ws



def _link(meta: dict) -> str:
    """论文主页链接：填了就用；否则由 arXiv 编号或 DOI 推出来。"""
    if meta.get("url"):
        return meta["url"]
    m = sources.ARXIV_RE.search(meta.get("arxiv") or meta.get("source") or "")
    if m and (meta.get("arxiv") or re.fullmatch(r"\d{4}\.\d{4,5}(v\d+)?\.pdf", meta.get("source") or "")):
        aid = re.sub(r"v\d+$", "", m.group(1))  # f-string 里不能有反斜杠（Python 3.10/3.11）
        return f"https://arxiv.org/abs/{aid}"
    return f"https://doi.org/{meta['doi']}" if meta.get("doi") else ""

if __name__ == "__main__":  # 调试用：打印库摘要
    import sys
    print(json.dumps(Library(Path(sys.argv[1])).list(), ensure_ascii=False, indent=1))
