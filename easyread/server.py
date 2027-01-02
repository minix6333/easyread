"""本地服务：只监听 127.0.0.1。文献库页、阅读页、数据接口、导入、后台任务。"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import sys
import threading
import time

from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from . import config, paths  # 先載 config（paths 也會）：chat_models 和 config 互相引用，順序反了會炸
from . import VERSION, __version__, activity, answer_styles, atlas, audio, backdrop, cards, closeup, cloudsync, covers, derive, docmap, figures, gallery, chat, chat_models, chat_store, cli_models, clips, config, detect, engines, exam, i18n, insight, kinds, langs, libask, lexicon, matrix, memo, note_export, notehelp, notes, open_link, quick, radar, paperdata, pdfout, pdfwork, peek, prefs, preread, search, settings_api, sheets, slides, sprite, spritepack, starmap, supp, talk, trash, tw, library_api, translate_api, updates, usage, visuals, voice, webext, webimg, webtools, words, wsock, xray, jobs, sync
from .log import log, tail
from .jobs import Jobs
from .library import Library
from .i18n import tr
from .store import now_iso, write_json_atomic
from .reader_files import refresh_layout as _refresh_layout, warm as _warm, reveal as _reveal, _warming

WEB = config.WEB
SPRITE_PAGES = {"/sprite": "sprite.html", "/sprite/panel": "spritepanel.html", "/sprite/region": "spriteregion.html"}
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("text/javascript", ".js")
MAX_UPLOAD = 200 * 1024 * 1024


def _tags(value) -> list[str]:
    """匯入時要放進的分類：逗號分隔的字串或陣列；每個最多 30 字、最多 8 個。"""
    items = value if isinstance(value, list) else str(value or "").split(",")
    out: list[str] = []
    for t in items:
        t = str(t).strip()[:30]
        if t and t not in out:
            out.append(t)
    return out[:8]


def _safe(base: Path, rel: str) -> Path | None:
    target = (base / rel).resolve()
    return target if target.is_relative_to(base.resolve()) and target.is_file() else None


def _derived_file(root: Path, rel: str) -> Path | None:
    """pages/… extract/… 這類可重算的檔：同步模式下在本機快取（paths.derived），路徑一樣不能跳出去。"""
    top, _, rest = rel.partition("/")
    return _safe(paths.derived(root, top), rest) if rest else None


_PREFETCH_AHEAD = 4
_prefetching: set = set()
_prefetch_lock = threading.Lock()


def _page_ranges(pages) -> str:
    """[1, 2, 3, 5] → 「1–3、5」（等的時候說在看哪幾頁）。"""
    out, run = [], []
    for n in sorted(set(int(p) for p in pages)):
        if run and n == run[-1] + 1:
            run.append(n)
            continue
        if run:
            out.append(f"{run[0]}–{run[-1]}" if len(run) > 1 else str(run[0]))
        run = [n]
    if run:
        out.append(f"{run[0]}–{run[-1]}" if len(run) > 1 else str(run[0]))
    return "、".join(out)  # i18n-ok 頁碼之間的頓號


def _prefetch_pages(root, rel: str, w: int) -> None:
    """讀者要了第 n 頁某個寬度的圖：n+1…n+4 頁同寬度的圖在背景先生成（已有的略過；pdfium 一次只做一張，排隊做完）。"""
    m = re.fullmatch(r"pages/page-(\d{3})(\.\w+)", rel)
    if not m:
        return
    n, ext = int(m.group(1)), m.group(2)
    todo = []
    pages_dir = paths.derived(root, "pages")  # 同步模式下在本機快取（以前這裡看的是論文資料夾，同步模式下永遠不預先做）
    total = derive.page_count(root)
    with _prefetch_lock:
        for k in range(n + 1, n + 1 + _PREFETCH_AHEAD):
            key = (str(root), k, w)
            nxt = f"pages/page-{k:03d}{ext}"
            if key in _prefetching or k > total or pdfwork.variant_file(root, f"page-{k:03d}{ext}", pdfwork.variant_width(w)):
                continue
            _prefetching.add(key)
            todo.append((key, nxt))
    if not todo:
        return

    def go():
        for key, nxt in todo:
            try:
                derive.page_image(root, derive.page_of(nxt))
                pdfwork.page_variant(root, nxt, w)
            except Exception:  # noqa: BLE001 —— 預先做失敗沒關係，真的要時再做
                pass
            finally:
                with _prefetch_lock:
                    _prefetching.discard(key)
    threading.Thread(target=go, daemon=True).start()


class App:
    def __init__(self, cfg: dict):
        self.lib = Library(config.library_dir(cfg))
        self.lib.guests = webext.folder()
        self.web_added: dict = {}  # 剛從瀏覽器加進來的那一份（文獻庫頁面看到就說一聲）
        self.jobs = Jobs(self.lib)
        self.token = os.urandom(12).hex()
        self.location = library_api.LibraryLocation(self)
        self.presence = None  # presence.Presence，serve() 里设
        self.focus: dict = {}  # 讀者現在在看哪一份、第幾頁、選了什麼（閱讀頁回報；給電腦上的 AI App 用，mcp_server.py 的 current）


class Handler(BaseHTTPRequestHandler):
    app: App
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if args and str(args[1]).startswith(("4", "5")):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    def handle_one_request(self):
        self._body_bytes = None  # 同一條連線會接著處理好幾個請求：每個請求自己的內容讀了沒，從頭算
        super().handle_one_request()

    def parse_request(self):
        """只回應指名這台的請求。程式只聽 127.0.0.1，但惡意網站可以把自己的網域改指過來（DNS rebinding）：瀏覽器會當成同一個網站，
        讀得到文獻庫和寫入用的權杖。那時 Host 寫的是它的網域，一看就知道不是。"""
        if not super().parse_request():
            return False
        host = (self.headers.get("Host") or "").strip().lower()
        name = host[1:].split("]")[0] if host.startswith("[") else host.split(":")[0]
        if name in ("", "127.0.0.1", "localhost", "::1") or name.endswith(".localhost"):
            return True
        self.close_connection = True
        self._json(403, {"error": "bad host"})
        return False

    def _settle_body(self):
        """回應之前，請求帶來的內容一定要處理掉。
        連線是保持著的（HTTP/1.1）：還沒讀就先回了（權杖不對、沒有這篇、路徑不認得），那段內容會留在連線上，被當成
        「下一個請求的開頭」——瀏覽器接著在同一條連線上要的東西（一支 JS、一張圖、整個頁面，什麼都可能）就拿到一個 501。
        小的讀掉丟棄、連線照用；大的（上傳被拒）不值得讀完，回完就把連線關掉。"""
        if getattr(self, "_body_bytes", None) is not None:
            return
        try:
            n = max(0, int(self.headers.get("Content-Length") or 0))
        except (TypeError, ValueError):
            n = 0
        self._body_bytes = b""
        if not n:
            return
        if n <= 1 << 20:
            try:
                self.rfile.read(n)
                return
            except OSError:
                pass
        self.close_connection = True

    # ---------- 输出 ----------
    def _send(self, code: int, body: bytes, ctype: str, cache: bool = False, etag: str = ""):
        self._settle_body()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        # 可以快取的檔案：文獻庫裡的東西（頁面的圖、封面、筆記的圖）瀏覽器留著，但每次用之前拿 ETag 來對一下（no-cache）——
        # 以前是「一天內不用問」：萬一哪一次給出去的是壞的（寫到一半的圖），那一頁一整天怎麼開都是壞的。
        # 跟著程式走的那些（cache="long"：附的程式庫、字型）不會自己變，照舊一天內不用問，開分頁才不會多幾十個請求
        self.send_header("Cache-Control", ("max-age=86400" if cache == "long" or not etag else "no-cache") if cache else "no-store")
        if etag:
            self.send_header("ETag", etag)
        if ctype.startswith("image/svg"):  # 筆記的白板：當圖用沒事；有人直接打開那個網址時不准跑任何東西
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                self._client_gone = True  # 頁面不要這個回應了（捲走、換清晰度、關掉）：do_GET／do_POST 不當成錯誤
                raise

    def _json(self, code: int, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _file(self, path: Path | None, cache=False):
        if not path:
            return self._json(404, {"error": "not found"})
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        if not cache:
            return self._send(200, path.read_bytes(), ctype)
        try:
            st = path.stat()
        except OSError:
            return self._json(404, {"error": "not found"})
        etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'  # 檔案一變（重做、換過）就不一樣
        if self.headers.get("If-None-Match") == etag:  # 瀏覽器手上那份還是對的：不用再傳一次
            self._settle_body()
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "max-age=86400" if cache == "long" else "no-cache")
            self.end_headers()
            return
        self._send(200, path.read_bytes(), ctype, cache, etag)

    def _redirect(self, location: str):
        self._settle_body()
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def _page(self, path: Path):
        self._send(200, i18n.inject(path.read_text(encoding="utf-8")).encode("utf-8"), "text/html; charset=utf-8")

    def _download(self, body: bytes, filename: str, ctype: str):
        self._settle_body()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Disposition", f"attachment; filename=\"export\"; filename*=UTF-8''{quote(filename)}")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _chat(self, ws, body: dict):
        """流式回答：一行一个 JSON，{"t": 片段} … 最后 {"done": true, "id": …} 或 {"error": …}。"""
        text = (body.get("text") or "").strip()
        if not text:
            raise ValueError(tr("问题是空的"))
        thread = chat_store.get(ws, body.get("thread"))
        style = answer_styles.parse(body.get("answer_style", (thread or {}).get("answer_style")))
        cfg = config.load()
        ecfg, m = chat_models.engine_cfg(cfg, body.get("model"))
        from . import chat_options
        options = chat_options.apply(ecfg, body.get("chat_options"))
        model = chat_models.label(m)
        tid = thread["id"] if thread else chat_store.new_id()
        refs = []
        for r in (body.get("refs") or [])[:12]:  # 引用：段落 id，或原 PDF 的頁碼（沒對到段落時）
            if not isinstance(r, dict) or not (r.get("anchor") or r.get("page")):
                continue
            try:
                page = int(r["page"]) if r.get("page") else None
            except (TypeError, ValueError):
                page = None
            refs.append({"anchor": str(r.get("anchor") or ""), "quote": str(r.get("quote") or "")[:1000], **({"page": page} if page else {})})
        first = refs[0] if refs else {}
        try:
            page = int(body.get("page") or first.get("page") or 0) or None
        except (TypeError, ValueError):
            page = None
        images = clips.resolve(ws.root, body.get("images"))  # 這次附的圖（框選的區域、貼進來的圖片）
        user = {"content": text, "anchor": body.get("anchor") or first.get("anchor"), "page": page, "quote": (body.get("quote") or first.get("quote") or "")[:1000],
                "note": body.get("note"), "refs": refs, "answer_style": style, "chat_options": options}
        if images:
            user["images"] = [clips.rel(p) for p in images]
        mode = body.get("mode") if body.get("mode") in chat.MODES or body.get("mode") == "overview" else None  # 推導、圖解、整份導讀
        if mode:
            user["mode"] = mode
        # 小視窗追問：指著之前某段回答裡的一句另外問（第一問帶 aside，之後這個對話裡的追問從對話上記的拿）
        aside_in = body.get("aside") if isinstance(body.get("aside"), dict) else (thread or {}).get("aside")
        aside = chat.aside_context(ws, aside_in)
        if aside and isinstance(body.get("aside"), dict):
            user["aside"] = {"thread": str(aside_in.get("thread")), "msg": str(aside_in.get("msg") or ""), "quote": aside["quote"]}
        past = (thread or {}).get("messages", [])
        again = bool(body.get("alt"))  # 同一題的另一個回答：頁面收完自己掛到原本那則上（chat/alt）
        if again and isinstance(body.get("upto"), int):
            past = past[:max(0, body["upto"])]
        if again:
            tid = chat_store.new_id()
            user["alt"] = True
        elif body.get("suggest") and not mode and not aside and not body.get("note"):
            user["suggest"] = True
        convo = [{"role": x["role"], "content": x["content"] + chat.images_note(x.get("images"))} for x in past] + [{"role": "user", "content": text}]
        # 可以上網查：頁面上那顆地球（每問一次都帶著）；沒帶就照設定。模型不能上網的（別家的 API）當成沒開
        web = (bool(body["web"]) if "web" in body else webtools.enabled_default()) and webtools.supported(ecfg)
        if web:
            user["web"] = True
        # 問的範圍（libask.py）：整個文獻庫、一個分類、挑的幾篇；沒送就照這個對話上次的（舊對話、追問）
        prev_scope = libask.parse((thread or {}).get("scope"))
        scope = libask.parse(body["scope"]) if "scope" in body else prev_scope
        lib_ctx, codes = ("", {})
        order = (thread or {}).get("docs") if scope and scope == prev_scope and isinstance((thread or {}).get("docs"), list) else None
        # 回應先開始（看圖讀頁要一點時間，等的時候畫面上說在做什麼）；之後組提示詞出錯就用一行 {"error"} 回
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        cancel = threading.Event()
        pieces: list[str] = []
        meter = usage.Meter(ecfg["engine"])
        watching = chat.cancel_when_gone(self, cancel)  # 讀者按停止：馬上知道（不用等到下一次送字）

        def send(obj):
            self.wfile.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
            self.wfile.flush()

        # 看圖讀頁（pagevision.py）：這一問用得到、但整頁是圖（抽不出字）、還沒看過的頁，先請模型看過再回答
        try:
            self._see_pages(ws, scope if mode != "overview" else None, order, page, text, m["id"], cancel, send)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            watching()
            return
        except Exception:  # noqa: BLE001 —— 沒看成就照原本的文字回答
            log.exception("看圖讀頁出錯 %s", ws.id)  # i18n-ok 記錄
        if cancel.is_set():
            watching()
            return
        try:
            self._chat_answer(ws, body, thread, text, style, ecfg, m, model, tid, refs, page, images, user, mode, aside, past, convo, web,
                              prev_scope, scope, order, cancel, pieces, meter, watching, send)
        finally:
            watching()

    def _see_pages(self, ws, scope, order, page, question, model_id, cancel, send):
        """這一問要用到的文件裡，整頁是圖（或抽出來是亂碼）、還沒看過的頁：先看再回答，畫面上說在看哪一份、哪幾頁、看到第幾頁。
        這一份：不多就整份，多的話是讀者正在看的那頁前後、問題裡提到的頁。問一個分類／整個文獻庫：照代號順序（最近打開的先），
        加起來不超過 NOW_PAGES 的兩倍；放不下的、背景正在看的，放到背景（看完下一問就有）。"""
        from . import pagevision
        docs = [ws] if not scope else libask.members(self.app.lib, scope, ws, order)
        now, budget, later = [], pagevision.NOW_PAGES if not scope else pagevision.NOW_PAGES * 2, 0
        for d in docs:
            if not (d.root / "source.pdf").exists() or pagevision.busy(d.root):
                continue
            want = pagevision.wanted(d.root, page, question) if d.id == ws.id else pagevision.missing(d.root)
            if want and budget >= len(want):
                now.append((d, want))
                budget -= len(want)
            elif want and later < pagevision.LATER_DOCS:  # 放不下的：背景看，一問最多排幾份（整個文獻庫幾十份都有圖片頁時，不要一次排進去吃掉額度）
                later += pagevision.start(d.root)
        if not now:
            return
        ecfg = pagevision.vision_cfg(model_id)
        if not ecfg:
            return
        for d, want in now:
            meta = d.load("paper").get("meta") or {}
            head = {"kind": "vision", "pages": _page_ranges(want), "title": (meta.get("title_en") or meta.get("title_zh") or "") if scope else ""}
            send({"status": head})
            pagevision.read(d.root, want, ecfg, cancel, workers=pagevision.NOW_WORKERS,
                            on_progress=lambda done, total, head=head: send({"status": {**head, "done": done, "total": total}}) if done < total else None)
            if cancel.is_set():
                return
            pagevision.start(d.root)  # 剩下沒看的（這一問用不到的頁）放到背景

    def _chat_answer(self, ws, body, thread, text, style, ecfg, m, model, tid, refs, page, images, user, mode, aside, past, convo, web,
                     prev_scope, scope, order, cancel, pieces, meter, watching, send):
        lib_ctx, codes = ("", {})
        try:
            prompt_text, live, codes = self._chat_prompt(ws, text, style, ecfg, tid, refs, page, images, user, mode, aside, past, convo, web, prev_scope, scope, order)
        except Exception as e:  # noqa: BLE001 —— 回應已經開始了：錯誤用一行 {"error"} 回
            log.exception("对话出错 %s", ws.id)
            try:
                send({"error": str(e)[:500]})
            except OSError:
                pass
            return
        self._chat_stream(ws, text, style, ecfg, m, model, tid, images, user, prompt_text, live, codes, web, cancel, pieces, meter, send)

    def _chat_prompt(self, ws, text, style, ecfg, tid, refs, page, images, user, mode, aside, past, convo, web, prev_scope, scope, order):
        lib_ctx, codes = ("", {})
        if scope and mode != "overview":
            user["scope"] = scope
            lib_ctx, codes = libask.context(self.app.lib, ws, scope, text, ecfg["engine"], order=order)
            user["docs"] = [codes[f"D{i}"]["id"] for i in range(1, len(codes) + 1)]  # 代號的順序記在對話上：追問時照舊（見 libask.members）
        prompt_text = chat.prompt(ws, convo, user["anchor"], user["quote"], ecfg["engine"], refs, answer_style=style, page=page,
                                  images=user.get("images"), mode=mode, aside=aside, web=web, library_ctx=lib_ctx, suggest=bool(user.get("suggest")))
        if user.get("alt"):
            return prompt_text, {}, codes
        # 模型行程还记着这个对话（claude_live / codex_live）：只送新问题；读者还指着同一处连位置上下文也省掉
        prev_turns = sum(1 for x in past if x.get("role") == "assistant")
        live = {"thread": tid, "turns": prev_turns}
        # 範圍換了（這份⇄整個文獻庫、換了分類）：模型那邊記得的是另一組文件和另一種寫法——這一輪送完整的提示詞，不走追問
        if prev_turns and chat.bound_turns(ecfg, ws, tid, web) == prev_turns and scope == prev_scope:
            prev_user = next((x for x in reversed(past) if x.get("role") == "user"), None)
            same = chat.same_spot(prev_user, user, refs, page) and not images
            pages_ctx = libask.followup(libask.context(self.app.lib, ws, scope, text, ecfg["engine"], pages_only=True, order=user.get("docs"))[0]) \
                if scope and mode != "overview" else ""
            live["followup_text"] = chat.prompt(ws, convo, user["anchor"], user["quote"], ecfg["engine"], refs, answer_style=style, page=page,
                                                images=user.get("images"), followup=True, with_context=not same, mode=mode, aside=aside, web=web,
                                                library_ctx=pages_ctx, suggest=bool(user.get("suggest")))
        return prompt_text, live, codes

    def _chat_stream(self, ws, text, style, ecfg, m, model, tid, images, user, prompt_text, live, codes, web, cancel, pieces, meter, send):
        found = webtools.Sources()  # 這一題上網碰過的網頁；回答底下列的是回答裡引用的＋真的打開讀過的（found.final）

        def on_source(url, title="", domain="", kind="result"):
            if found.add(url, title, domain, kind) and kind != "result":  # 真的打開讀過的：馬上加到回答底下；搜尋結果只是候選，最後看有沒有引用
                send({"source": found.get(url)})

        def keep_partial():  # 寫到一半被停下來：已經寫出來的留著，後面記一筆（已停止）
            if pieces and not user.get("alt"):
                text = visuals.resolve(ws, webtools.clean(chat.split_next("".join(pieces))[0]), codes, self.app.lib.ws)
                text = libask.link(text, codes) if codes else text
                chat_store.append(ws, tid, {**user, "note": None}, text + "\n\n" + tr("（已停止）"), m["id"], model, meter.snapshot(),
                                  sources=found.final(text))
        try:
            send({"model": model, "thread": tid, "answer_style": style, **({"docs": codes} if codes else {})})  # docs：出處代號對照（寫到一半就能把〔D3 p.5〕畫成連結）
            def seen(actual):
                chat_models.remember(m.get("model", ""), actual)
                if m.get("engine") == "claude":
                    send({"model": chat_models.label(m)})
            guard = tw.Stream(tw.is_tw(langs.reply_code(ws.load("paper").get("meta"))))  # 繁體保險：模型夾帶的簡體字轉掉
            t0 = time.time()
            first = 0.0
            answer = chat.stream(ecfg, prompt_text, ws.root, cancel, seen, meter, **({"images": images} if images else {}),
                                 live=live, on_live=lambda: send({"stream": "live"}),
                                 on_status=lambda st: send({"status": st}),  # 還沒出字時：重新連線、太擠自動再問、開始思考；上網查的動作隨時報
                                 web=web, on_source=on_source)
            try:
                for piece in answer:
                    piece = guard.feed(piece)
                    if piece:
                        if not pieces:  # 首字花了多久（終端機裡看得到；追問、預熱有沒有生效就看這個）
                            first = time.time() - t0
                            log.info("問 AI 首字 %.1f 秒（%s%s）", first, model, "，追問" if live.get("followup_text") else "")  # i18n-ok 終端機記錄
                        pieces.append(piece)
                        send({"t": piece})
            finally:
                if hasattr(answer, "close"):
                    answer.close()  # 讀者按了停止（送不出去了）：馬上收掉，模型那邊才會跟著停（codex_live 會送 turn/interrupt）
            tail = guard.flush()
            if tail:
                pieces.append(tail)
                send({"t": tail})
            answer_text, nexts = chat.split_next(webtools.clean("".join(pieces)))
            answer_text = visuals.resolve(ws, answer_text, codes, self.app.lib.ws)  # ```fig：補上論文原圖在哪一份、哪一頁、哪一塊
            if codes:
                answer_text = libask.link(answer_text, codes)  # 〔D3 p.5〕→ 連到那份文件那一頁
            final = found.final(answer_text)
            if final:  # 回答最後自己列的那份「Sources:」：底下已經有來源了，拿掉（先算完引用了哪些再拿）
                answer_text = webtools.strip_source_list(answer_text)
            if final or len(found):
                send({"sources": final})  # 換掉寫的時候一個個加進來的那幾個：最後的清單（引用的照文中順序）
            if user.get("alt"):
                return send({"done": True, "text": answer_text, "usage": meter.snapshot()})
            user.pop("suggest", None)
            msg = chat_store.append(ws, tid, user, answer_text, m["id"], model, meter.snapshot(), sources=final, nexts=nexts)
            # 整則花了多久、寫得多快（慢是等第一個字、還是寫得慢，看這一行就知道）
            total, snap = time.time() - t0, meter.snapshot() or {}
            log.info("問 AI 寫完 %.1f 秒（首字 %.1f 秒，%d 字，輸出 %s token，每秒約 %.0f；輸入 %s、快取 %s；%s%s）", total, first, len("".join(pieces)),  # i18n-ok 終端機記錄
                     snap.get("output", "?"), (snap.get("output") or 0) / max(0.1, total - first), snap.get("input", "?"), snap.get("cached", "?"),
                     model, ("，Fast" if (ecfg.get(ecfg.get("engine")) or {}).get("service_tier") == "fast" else "") + ("，上網查了 %d 個網頁" % len(found) if found else ""))  # i18n-ok
            send({"done": True, "id": msg["id"], "usage": msg.get("usage"), **({"next": nexts} if nexts else {}), **({"text": answer_text} if answer_text != "".join(pieces) else {})})  # 存的和寫出來的不一樣（拿掉了引用記號、來源清單）：頁面換成存的
            # 還沒讀過整份（舊論文、另一台匯入的）：答完這一問才在背景讀，下一問起就帶著全文筆記。
            # 以前是一收到問題就開始讀——兩件事同時搶同一個帳號，這一問的第一個字被拖慢（實測 30 秒以上）
            preread.auto(ws)
            if codes:  # 問的是一個分類／整個文獻庫：範圍裡還沒預讀的幾份也排進去（一次讀一份）
                later = libask.unread(self.app.lib, codes, ws)
                threading.Thread(target=lambda: [preread.auto(d) for d in later], daemon=True, name="preread-scope").start()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            cancel.set()  # 读者点了停止或关了页面
            keep_partial()
        except engines.Cancelled:
            keep_partial()
        except Exception as e:  # noqa: BLE001
            log.exception("对话出错 %s", ws.id)
            try:
                send({"error": str(e)[:500]})
            except OSError:
                pass

    def _body(self) -> bytes:
        if getattr(self, "_body_bytes", None) is not None:  # 讀過了：連線上已經沒有這段，再讀會卡住等下一個請求
            return self._body_bytes
        n = int(self.headers.get("Content-Length", "0"))
        if n > MAX_UPLOAD:
            raise ValueError(tr("文件太大"))  # 沒讀的那一大段由 _settle_body 處理（關連線）
        self._body_bytes = self.rfile.read(n) if n else b""
        return self._body_bytes

    def _import_result(self, ws, fresh, translate_after, scope, read=False, model="", target="", kind="", tags=None):
        # A failed first preparation still leaves a library entry. Re-importing
        # that PDF must retry preparation instead of silently skipping it.
        if tags:  # 匯入框裡選的分類（或正在看的那個分類）：直接放進去；已經在庫裡的也加上
            have = list((ws.load("item") or {}).get("tags") or [])
            ws.patch_item({"tags": have + [t for t in tags if t not in have]})
        paper = ws.load("paper") or {}
        active = (ws.load("job") or {}).get("state") in ("queued", "running")
        queued = fresh or (not paper.get("meta", {}).get("pages") and not active)
        if queued:
            if kinds.valid(kind):  # 匯入框裡選的文件類型；沒選就準備好頁面後自動判斷
                ws.update("paper", lambda p: p.setdefault("meta", {}).__setitem__("kind", kind))
            if translate_after and not read:
                langs.remember(ws, target)  # 导入框里选的译文语言
            self.app.jobs.enqueue(ws, translate_after=translate_after, scope=scope, read=read, model=model)
        return self._json(200, {"id": ws.id, "new": fresh, "queued": queued})

    # ---------- GET ----------
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        try:
            with self.app.location.request(self.command, self.path):
                self._get()
        except ValueError as e:
            self._json(409, {"error": str(e), "library_status": self.app.location.status})
        except Exception as e:  # noqa: BLE001
            if getattr(self, "_client_gone", False):  # 寫給頁面時斷了：頁面不要這個回應了，不是錯誤，不用一整段 traceback
                log.debug("連線斷了（捲走、換清晰度、關掉）%s", self.path)
                self.close_connection = True
                return
            log.exception("请求出错 %s", self.path)  # 別的（連 AI 服務那端斷線也是 ConnectionResetError）：照常回 500，頁面才知道
            self._json(500, {"error": f"{type(e).__name__}: {e}"})

    def _get(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        app, lib = self.app, self.app.lib
        if path in ("/", "/index.html"):  # 外殼：分頁和分割格子，文獻庫和每份文件各是裡面的一個 iframe
            return self._page(WEB / "shell.html")
        if path == "/library":
            return self._page(WEB / "library.html")
        if path.startswith("/read/"):
            return self._page(WEB / "reader.html")
        if path.startswith("/note/"):  # 獨立筆記（notes.py）
            return self._page(WEB / "note.html")
        if path == "/sheets":  # 快速記事的桌面（外殼上面的一層，或一張浮在最上面的小視窗；web/js/sheets）
            return self._page(WEB / "sheets.html")
        if path in SPRITE_PAGES:  # 桌面精靈：角色、面板、框選畫面（electron/sprite.cjs 開的小視窗）
            return self._page(WEB / SPRITE_PAGES[path])
        if path == "/api/token":  # 後端重開過、頁面手上的權杖舊了（common/util.js 的 PR.api）
            return self._json(200, {"token": app.token})
        if path == "/api/sprite":
            return self._json(200, sprite.state(app))
        if path.startswith("/sprite/pack/"):  # 匯入的角色素材：SVG 一律帶著擋腳本的 CSP（_send）
            f = spritepack.path(path[len("/sprite/pack/"):])
            return self._send(200, f.read_bytes(), spritepack.ctype(f), "long") if f else self._json(404, {"error": "not found"})
        if path == "/sprite/char":  # 自己的圖當角色
            return self._file(sprite.char_path(), cache=True)
        if path == "/api/sheets":
            v = sheets.version(lib.root)
            if parse_qs(url.query).get("v") == [v]:
                return self._json(200, {"same": True, "version": v})
            return self._json(200, {"items": sheets.listing(lib.root), "version": sheets.version(lib.root), "token": app.token})
        if path.startswith("/sheets/clips/"):
            return self._file(sheets.clip_path(lib.root, path.rsplit("/", 1)[1]), cache=True)
        if path == "/api/notes":
            return self._json(200, {"items": notes.listing(lib.root), "folders": notes.folder_styles(lib.root), "token": app.token})
        if path.startswith("/api/notes/") and path.count("/") > 3:
            bits = path.split("/")  # ['', 'api', 'notes', id, history, 版本?]
            if bits[4] == "history" and len(bits) == 5:
                return self._json(200, {"items": notes.versions(lib.root, bits[3])})
            if bits[4] == "history":
                body = notes.version(lib.root, bits[3], bits[5])
                return self._json(200, {"body": body}) if body is not None else self._json(404, {"error": tr("找不到這個版本")})
            if bits[4] == "export.zip":
                d = notes.note_dir(lib.root, bits[3])
                if not d:
                    return self._json(404, {"error": tr("沒有這份筆記")})
                n = notes.get(lib.root, bits[3])
                return self._download(note_export.markdown_zip(d, n["title"], n["body"]), (n["title"] or tr("未命名筆記")) + ".zip", "application/zip")
            return self._json(404, {"error": "not found"})
        if path.startswith("/api/notes/"):
            n = notes.get(lib.root, path.split("/")[3])
            if not n:
                return self._json(404, {"error": tr("沒有這份筆記")})
            return self._json(200, {**n, "token": app.token})
        if path.startswith("/n/"):  # 筆記裡貼的圖
            bits = path.split("/", 3)
            if len(bits) == 4 and bits[3].startswith("clips/"):
                return self._file(notes.clip_path(lib.root, bits[2], bits[3][6:]), cache=True)
            return self._json(404, {"error": "not found"})
        if path == "/open":  # 外部工具打开指定论文/段落；桌面版的 easyread://open 也转到这里 → 交給外殼開成分頁
            target = open_link.target(lib, parse_qs(url.query))
            return self._redirect("/?open=" + quote(target, safe="") if target != "/" else "/")
        if path == "/api/version":
            return self._json(200, open_link.version())
        if path.startswith("/web/"):
            return self._file(_safe(WEB, path[5:]), cache="long" if path.startswith(("/web/vendor/", "/web/fonts/")) else path.startswith("/web/flux/"))  # 字型的網址帶內容指紋（build_fonts.py），重做過就是新的網址
        if path == "/api/presence" and wsock.is_upgrade(self.headers):
            return self._presence()
        location = library_api.get(app, path)
        if location is not None:
            return self._json(200, location)
        if path == "/api/sync":  # 雲端同步的現況：哪些電腦在用這個文獻庫、收到幾批別台的修改、雲端硬碟裡有沒有別的文獻庫（cloudsync.py）
            report = cloudsync.report(lib.root, sync.status())
            if app.location.status != "idle":  # 已經換了位置、等重啟：不要再建議一次
                report.update(advice=None, restart_required=True)
            return self._json(200, report)
        if path == "/api/library":
            cfg = config.load()
            return self._json(200, {"items": lib.list(), "token": app.token, "jobs": app.jobs.small_status(),
                                    "library_status": app.location.status, "other_device": app.location.marker.other_device(),
                                    "engine": cfg.get("engine"), "engine_label": cli_models.engine_label(cfg), "auto_translate": bool(cfg.get("auto_translate")),
                                    "first_run": config.is_first_run(), "version": VERSION, "trash": len(trash.items(lib.root)),
                                    "web": app.web_added})
        if path.startswith("/api/web/"):  # 瀏覽器擴充功能（webext.py）
            return self._web_get(path, {k: v[0] for k, v in parse_qs(url.query).items()})
        if path == "/api/home":  # 主頁「今天」：每天讀多久、連續幾天、文件上的待辦、抽一句（activity.py）
            return self._json(200, {**activity.home(lib), "web": webext.recent(lib), "sheet_todos": sheets.todos(lib.root)})
        if path == "/api/timeline":  # 統計頁：每天讀了哪幾份（activity.py）
            return self._json(200, activity.timeline(lib))
        if path == "/api/atlas":  # 文獻地圖：文獻庫裡誰和誰相關、分成幾群（atlas.py）
            return self._json(200, atlas.atlas(lib))
        if path == "/api/memos":  # 每一篇還記得多少（封面褪色、「快忘了」）
            return self._json(200, memo.overview(lib))
        if path == "/api/ideas":  # 查過的點子（xray.py）
            return self._json(200, {"items": [{**x, "got": xray.mark(lib, x.get("got") or {})} for x in xray.ideas(lib.root)]})
        if path == "/api/radar":  # 新論文雷達（radar.py）
            return self._json(200, radar.view(lib, fresh=parse_qs(url.query).get("fresh") == ["1"]))
        if path == "/api/stars":  # 文獻星圖：以某一篇（OpenAlex 代號）為中心（starmap.py）
            return self._json(200, starmap.stars(lib, work=(parse_qs(url.query).get("work") or [""])[0]))
        if path == "/api/exams":  # 考卷（exam.py）
            return self._json(200, {"items": exam.listing(lib.root)})
        if path.startswith("/api/exams/"):
            return self._json(200, exam.get(lib.root, path.split("/")[3]))
        if path == "/api/cards":  # 整個文獻庫的複習卡：每份幾張、幾張到期（cards.py）
            return self._json(200, cards.overview(lib))
        if path == "/api/cards/queue":  # 現在要複習的卡（到期的），ids=只看那幾份
            ids = [x for x in (parse_qs(url.query).get("ids", [""])[0]).split(",") if x]
            return self._json(200, {"cards": cards.queue(lib, set(ids) or None)})
        if path == "/api/search":  # 全文搜尋：文件的內文、文件上自己寫的筆記、獨立筆記（search.py；外殼的 ⌘K 用）
            qs = parse_qs(url.query)
            try:
                limit = int((qs.get("limit") or ["12"])[0])
            except ValueError:
                limit = 12
            return self._json(200, search.search(lib, (qs.get("q") or [""])[0][:200], limit))
        if path == "/api/update":  # 有没有新版本（一天最多问一次 GitHub）
            return self._json(200, updates.check(force=parse_qs(url.query).get("force") == ["1"]))
        if path == "/api/trash":
            return self._json(200, {"items": trash.items(lib.root)})
        if path == "/api/config":
            return self._json(200, {"config": config.public(config.load()), "presets": config.PRESETS, "groups": config.PRESET_GROUPS})
        if path == "/api/engines":
            cfg = config.load()
            found = detect.detect(cfg, fresh=parse_qs(url.query).get("fresh") == ["1"])
            return self._json(200, {"found": found, "ready": detect.ready(cfg, found), "engine": cfg.get("engine"), "models": cli_models.listing()})
        if path == "/api/prefs":
            return self._json(200, prefs.load())
        if path == "/api/mcp":  # 設定 → 外部 AI：電腦上的 AI App 有沒有連到 FOLI（mcp_setup.py）
            from . import mcp_setup
            return self._json(200, mcp_setup.listing())
        if path == "/api/focus":  # 讀者現在在看哪一份、第幾頁、選了什麼（MCP 的 current 問這裡）
            f = dict(app.focus)
            if f.get("t"):
                f["age"] = round(time.time() - f.pop("t"))
            return self._json(200, f)
        if path in ("/backdrop.jpg", "/backdrop-s.jpg"):  # 自選的背景圖（設定 → 外觀）；網址帶 ?v=，換了圖瀏覽器才會重抓
            return self._file(backdrop.path("small" if path.endswith("-s.jpg") else "full"), cache=True)
        if path == "/api/chat/models":
            return self._json(200, chat_models.listing(config.load()))
        if path == "/api/webimg":  # 回答裡的 ```pic 區塊：到維基百科／維基共享資源找圖（webimg.py）；設定裡關掉了就回空的
            q = parse_qs(url.query)
            one = lambda k: (q.get(k) or [""])[0]  # noqa: E731
            if not webimg.enabled():
                return self._json(200, {"items": [], "off": True})
            found = webimg.find(one("article"), one("q"), one("file"))
            return self._json(200, {**found, "items": [{**it, "src": "/webimg?u=" + quote(it["src"], safe="")} for it in found["items"]]})
        if path == "/webimg":  # 那張圖本身（抓一次存在本機快取）
            return self._file(webimg.fetch((parse_qs(url.query).get("u") or [""])[0]) if webimg.enabled() else None, cache="long")
        if path == "/api/log":
            return self._json(200, {"text": tail(config.LOG_PATH, 200), "path": str(config.LOG_PATH)})
        if path == "/api/jobs":
            return self._json(200, {"jobs": app.jobs.small_status(parse_qs(url.query).get("pid", [None])[0])})
        if path.startswith("/api/p/"):
            parts = path.split("/")  # ['', 'api', 'p', id, action, name?]
            ws = lib.ws(parts[3]) if len(parts) > 4 else None
            if not ws:
                return self._json(404, {"error": tr("没有这篇论文")})
            action = parts[4]
            if action == "state":
                opened = {"last_opened": now_iso()}
                if (ws.load("item") or {}).get("status", "unread") == "unread":  # 打开过就算在读
                    opened["status"] = "reading"
                if app.location.status == "idle":
                    ws.patch_item(opened)
                    derive.ensure(ws.root, app.location)  # 另一台電腦匯入的論文：這台的頁面圖、文字要從 PDF 重做（derive.py）
                    _warm(ws.root, app.location)
                    _refresh_layout(ws)
                state = {**{n: ws.load(n) for n in ("paper", "discussion", "reader", "layout", "item")}, "job": jobs.view(ws.load("job")),
                         "versions": ws.versions(), "token": app.token, "id": ws.id, "library_status": app.location.status,
                         "engine": config.load().get("engine")}
                # 旧论文的图按定位框补截图；等内容和版本号都取完再开始，页面轮询到 paper 变了就会重画
                if app.location.status == "idle" and (state["job"] or {}).get("state") not in ("queued", "running"):
                    figures.fill_later(ws, app.location)
                return self._json(200, state)
            if action == "versions":
                return self._json(200, {**ws.versions(), "library_status": app.location.status})
            if action == "chat":
                return self._json(200, {"threads": chat_store.threads(ws), **chat_models.listing(config.load()), "limits": usage.latest()})
            if action == "brief":  # AI 讀過這份了沒（預讀的狀態、補充資料清單；preread.py）
                return self._json(200, preread.status(ws))
            if action == "glance":  # 文獻庫右側那一欄：讀了多久、筆記在哪幾頁、最近寫的（activity.py）
                return self._json(200, activity.glance(lib.root, ws))
            if action == "cards":  # 複習卡（cards.py）
                return self._json(200, {"cards": cards.items(ws)})
            if action == "lexicon":  # 術語與符號表（lexicon.py）
                return self._json(200, lexicon.load(ws))
            if action == "xray":  # 透視：它在做什麼、有沒有人做過、整個領域（xray.py）
                return self._json(200, xray.view(lib, ws))
            if action == "talk":  # 講稿（talk.py）
                return self._json(200, talk.view(ws))
            if action == "memo":  # 這一篇還記得多少（memo.py）
                return self._json(200, memo.view(ws))
            if action == "stars":  # 文獻星圖：這一篇引用了誰、誰引用它（starmap.py）
                return self._json(200, starmap.stars(lib, ws, fresh=parse_qs(url.query).get("fresh") == ["1"]))
            if action == "tours":  # 帶看過的頁（closeup.py）
                return self._json(200, closeup.tours(ws))
            if action == "insight":  # AI 做的逐頁導讀、重點句、心智圖（insight.py）：有什麼就回什麼
                return self._json(200, {k: insight.load(ws, k) for k in insight.KINDS})
            if action == "gallery":  # 整份的圖和表（圖表集；gallery.py）
                return self._json(200, {"items": gallery.items(ws)})
            if action == "audio":  # 上課錄音的清單（audio.py）；上次沒收好的先收好
                audio.recover(ws)
                return self._json(200, {"items": audio.listing(ws)})
            if action == "pagetexts":  # 每一頁抽出來的字（頁面牆找內文；docmap.py）
                if app.location.status == "idle":
                    derive.extract(ws.root)
                return self._json(200, {"pages": [t[:8000] for t in docmap.page_texts(ws)]})
            if action == "pages.pdf":  # 挑幾頁另存成一份 PDF：?p=1-3,8（pdfout.py）
                data, name = pdfout.pages(ws, (parse_qs(url.query).get("p") or [""])[0])
                return self._download(data, name, "application/pdf")
            if action == "annotated.pdf":  # 標註、手繪、筆記都寫進去的 PDF（margin=1：筆記印在旁邊那一欄）
                data, name, _done = pdfout.annotated(ws, margin=(parse_qs(url.query).get("margin") or [""])[0] == "1")
                return self._download(data, name, "application/pdf")
            if action == "links":  # PDF 自己帶的連結：引用、圖表、公式的跳轉和外部網址（peek.py），閱讀頁的預覽用
                if app.location.status == "idle":
                    derive.extract(ws.root)
                return self._json(200, peek.links(ws.root))
            if action == "log":
                return self._json(200, {"text": tail(ws.root / "job.log", 300)})
            if action == "export":
                if app.location.status != "idle":
                    raise app.location._error()
                from .build import build
                out = build(ws)
                return self._download(out.read_bytes(), out.name, "text/html; charset=utf-8")
            if action == "part" and len(parts) > 5 and parts[5] in ("paper", "discussion", "reader", "layout", "job"):
                data = ws.load(parts[5])
                return self._json(200, {"data": jobs.view(data) if parts[5] == "job" else data, "version": ws.versions()[parts[5]]})
        if path.startswith("/p/"):
            _, _, pid, rel = path.split("/", 3)
            ws = lib.ws(pid)
            if ws and rel == "cover.webp":  # 文獻庫卡片上的封面（covers.py：第一頁最上面那一塊，或自己框的）
                return self._file(covers.cover(ws.root, covers.spec_of(ws)) if app.location.status == "idle" else None, cache=True)
            if ws and app.location.status == "idle" and rel.startswith("pages/") and derive.page_of(rel):
                derive.page_image(ws.root, derive.page_of(rel))  # 這台的快取沒有這一頁：先從 PDF 做出來
            if ws and app.location.status == "idle" and rel.startswith("pages/") and "w=" in url.query:  # 原页面板用的小一号图，第一次请求时生成
                try:
                    w = int(parse_qs(url.query)["w"][0])
                except (KeyError, IndexError, ValueError):
                    w = 1000
                variant = pdfwork.page_variant(ws.root, rel, w)
                _prefetch_pages(ws.root, rel, w)  # 後面幾頁同一個寬度的圖先在背景做好，捲過去時不用等（一頁 100–240 ms）
                return self._file(variant or _derived_file(ws.root, rel), cache=True)
            if ws and rel.startswith("pages/"):  # 原頁圖（同步模式下在本機快取，見 paths.py）
                return self._file(_derived_file(ws.root, rel), cache=True)
            if ws and (rel.split("/", 1)[0] in ("figures", clips.DIR, supp.DIR) or rel == "source.pdf"):
                return self._file(_safe(ws.root, rel), cache=rel != "source.pdf")
            if ws and rel.startswith("audio/"):  # 錄音（頁面整段抓下來放，拖時間軸才順）
                return self._file(audio.file(ws, rel.split("/", 1)[1]), cache=True)
            if ws and rel.startswith("extract/") and rel.endswith((".chars.json", ".txt")):  # PDF 文字層用的字元座標
                if app.location.status == "idle":
                    derive.extract(ws.root)
                return self._file(_derived_file(ws.root, rel), cache=True)
        return self._json(404, {"error": "not found"})

    # ---------- POST ----------
    def do_POST(self):
        if self.headers.get("X-Token") != self.app.token:  # 挡住别的网页跨站写
            return self._json(403, {"error": "bad token"})
        try:
            with self.app.location.request("POST", self.path):
                self._post()
        except (ValueError, KeyError) as e:
            self._json(400, {"error": str(e)})
        except Exception as e:  # noqa: BLE001
            if getattr(self, "_client_gone", False):
                log.debug("連線斷了 %s", self.path)
                self.close_connection = True
                return
            log.exception("请求出错 %s", self.path)
            self._json(500, {"error": f"{type(e).__name__}: {e}"})

    # ---------- 瀏覽器擴充功能 ----------
    def _sheets_post(self, lib, path: str):
        bits = path.split("/")  # ['', 'api', 'sheets', id 或動作?, 動作?]
        a, act = bits[3] if len(bits) > 3 else "", bits[4] if len(bits) > 4 else ""
        if a == "clip":  # 貼上來的圖：請求體是圖片
            return self._json(200, {"src": sheets.clip(lib.root, self._body(), self.headers.get("Content-Type") or "")})
        body = json.loads(self._body() or b"{}")
        if not a:  # 存一張
            return self._json(200, {**sheets.save(lib.root, body.get("sheet") or {}, body.get("base")), "version": sheets.version(lib.root)})
        if a == "move":
            return self._json(200, {"n": sheets.move(lib.root, body.get("items") or []), "version": sheets.version(lib.root)})
        if act == "tick":
            return self._json(200, {"ok": sheets.tick(lib.root, a, int(body.get("i") or 0), str(body.get("text") or ""), body.get("done") is not False)})
        if act == "note":
            return self._json(200, sheets.to_note(lib.root, a))
        if act == "ai":  # AI 整理：和筆記同一套（notehelp.py），把這張紙當一份小筆記給它
            s = sheets.get(lib.root, a)
            if not s:
                raise ValueError(tr("找不到這張記事"))
            return notehelp.handle_note(self, body, {"id": a, "title": sheets.title(s), "body": sheets.with_times(s), "papers": []}, sheets.folder(lib.root))
        return self._json(200, {"sheet": sheets.patch(lib.root, a, body), "version": sheets.version(lib.root)})

    def _web_get(self, path: str, q: dict):
        app, lib, act = self.app, self.app.lib, path[len("/api/web/"):]
        if act == "hello":  # 擴充功能問好：版本、權杖、分類、AI 能不能用
            webext.note_seen(q.get("v", ""), q.get("b", ""))
            return self._json(200, webext.hello(app))
        if act == "doc":
            return self._json(200, webext.where(lib, q.get("id", "")))
        if act == "known":
            return self._json(200, webext.known(lib))
        if act == "list":  # 主頁：網頁上看過、還沒加進來的
            return self._json(200, {"items": webext.listing(lib)})
        if act == "thumb":
            return self._file(webext.thumb(q.get("id", "")), cache=True)
        if act == "status":  # 設定 → 瀏覽器
            return self._json(200, webext.status())
        return self._json(404, {"error": "not found"})

    def _web_post(self, path: str, q: dict):
        app, lib, act = self.app, self.app.lib, path[len("/api/web/"):]
        if act == "open":  # 請求體是 PDF：放進暫存，AI 才讀得到
            return self._json(200, webext.open_guest(lib, self._body(), q.get("name", "paper.pdf"), webext.header_meta(self.headers.get("X-Foli-Meta"))))
        if act == "add":  # 加入文獻庫：請求體是 PDF（還沒交過來的話，其他的放在標頭），或是 JSON
            if (self.headers.get("Content-Type") or "").startswith("application/pdf"):
                return self._json(200, webext.add(app, q.get("id", ""), {"tags": _tags(q.get("tags", "")), "name": q.get("name", ""), "meta": webext.header_meta(self.headers.get("X-Foli-Meta"))}, self._body()))
            body = json.loads(self._body() or b"{}")
            return self._json(200, webext.add(app, str(body.get("id") or ""), body))
        if act == "recent":  # 擴充功能送來的：在瀏覽器裡最近看的
            return self._json(200, {"n": webext.recent_save(json.loads(self._body() or b"{}").get("items"))})
        if act == "take":  # 主頁「在瀏覽器看過的」按＋
            return self._json(200, webext.take(app, str(json.loads(self._body() or b"{}").get("id") or "")))
        if act == "show":
            return self._json(200, {"ok": webext.show(str(json.loads(self._body() or b"{}").get("what") or ""))})
        if act == "forget":
            body = json.loads(self._body() or b"{}")
            return self._json(200, {"ok": webext.forget(str(body.get("id") or ""))})
        if act == "build":  # 把擴充功能放到這台（設定裡按「準備好」）
            self._body()
            webext.build()
            return self._json(200, webext.status())
        self._body()
        return self._json(404, {"error": "not found"})

    def _presence(self):
        """页面开着就一直连着这条 WebSocket；断开就是页面关了（见 presence.py）。"""
        host = self.headers.get("Host") or ""
        if self.headers.get("Origin") not in (None, f"http://{host}"):  # 别的网站不能来占着
            self.close_connection = True
            return self._json(403, {"error": "bad origin"})
        p = self.app.presence
        self.app.location.enter_page()
        try:
            wsock.accept(self)
            self.close_connection = True
            wsock.hold(self)
        finally:
            if p:
                p.leave()

    def _post(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        app, lib = self.app, self.app.lib

        if path in library_api.POST:
            return self._json(200, library_api.post(app, path, json.loads(self._body() or b"{}")))
        if path == "/api/sync/pull":  # 立即同步：馬上讀一次別台的筆記日誌、寫一次這台的心跳
            self._body()  # 請求體要讀掉：連線是保持著的，留在裡面會被當成下一個請求
            if paths.is_synced(lib.root):
                sync.pull_once(lib.root)
                cloudsync.beat(lib.root)
            cloudsync.roots(fresh=True)
            return self._json(200, cloudsync.report(lib.root, sync.status()))
        if path == "/api/sync/absorb":  # 把雲端硬碟裡走散的別的 EasyRead 文獻庫併進這一個（原資料夾不刪，留路標）
            self._body()
            if app.jobs.busy():
                raise ValueError(tr("还有翻译或 AI 任务在运行，请等任务结束再更改文献库位置"))
            advice = cloudsync.report(lib.root).get("advice") or {}
            if advice.get("kind") != "absorb":
                raise ValueError(tr("沒有需要合併的文獻庫"))
            results = [cloudsync.absorb(lib.root, Path(p)) for p in advice["paths"]]
            paths.forget()
            if paths.is_synced(lib.root):
                sync.pull_once(lib.root)
                cloudsync.beat(lib.root)
            return self._json(200, {"results": results, "copied": sum(len(r["copied"]) for r in results), "merged": sum(len(r["merged"]) for r in results),
                                    **cloudsync.report(lib.root, sync.status())})
        if path == "/api/activity":  # 閱讀頁、筆記頁每分鐘報一次：看了幾秒、寫了幾個字
            body = json.loads(self._body() or b"{}")
            activity.ping(lib.root, body.get("sec") or 0, str(body.get("doc") or ""), body.get("words") or 0, str(body.get("day") or ""))
            return self._json(200, {"ok": True})
        if path == "/api/ideas":  # 自己的點子：有沒有人做過
            return xray.idea(self, lib, json.loads(self._body() or b"{}"))
        if path == "/api/radar" or path == "/api/radar/say":
            return radar.handle_post(self, lib, path[11:].strip("/"), json.loads(self._body() or b"{}"))
        if path == "/api/exams" or path.startswith("/api/exams/"):
            return exam.handle_post(self, lib, path.split("/")[3:], json.loads(self._body() or b"{}"))
        if path == "/api/sprite":  # 桌面精靈：翻譯、解釋、單字卡…，串流（sprite.py）
            return sprite.handle(self, json.loads(self._body() or b"{}"))
        if path == "/api/sprite/act":
            return self._json(200, sprite.act(app, json.loads(self._body() or b"{}")))
        if path == "/api/sprite/pack":  # 匯入角色素材（整個 zip）
            data = self._body()
            spritepack.allow(data)
            return self._json(200, {"pack": spritepack.install(data, lib.root)})
        if path == "/api/sprite/char":
            return self._json(200, sprite.set_char(self._body(), self.headers.get("Content-Type") or ""))
        if path == f"/api/p/{words.PID}/cards":  # 單字卡：不屬於哪一份文件（words.py）
            return self._json(200, {"cards": words.change(lib.root, json.loads(self._body() or b"{}"))})
        if path == "/api/voice" or path == "/api/voice/say":  # 英文語音（voice/）
            return voice.handle(self, "say" if path.endswith("/say") else "", json.loads(self._body() or b"{}"))
        if path.startswith("/api/sheets"):  # 快速記事（sheets.py）
            return self._sheets_post(lib, path)
        if path == "/api/notes":  # 新筆記
            body = json.loads(self._body() or b"{}")
            return self._json(200, notes.create(lib.root, str(body.get("title") or ""), str(body.get("body") or ""), body.get("papers"),
                                                style={k: body[k] for k in notes.STYLE_KEYS if k in body}))
        if path == "/api/notes-folder":  # 分類改名／刪掉（from、to）：放在裡面的筆記跟著改；或設分類的圖示顏色（name、icon、color）
            body = json.loads(self._body() or b"{}")
            if "name" in body:
                return self._json(200, {"folders": notes.set_folder_style(lib.root, str(body.get("name") or ""), body.get("icon"), body.get("color"))})
            changed = notes.rename_folder(lib.root, str(body.get("from") or ""), str(body.get("to") or ""))
            return self._json(200, {"changed": changed, "folders": notes.folder_styles(lib.root)})
        if path.startswith("/api/notes/"):
            bits = path.split("/")  # ['', 'api', 'notes', id, action?]
            nid, action = bits[3], bits[4] if len(bits) > 4 else ""
            if action == "clip":  # 貼進筆記的圖：請求體是圖片
                raw = self._body()
                return self._json(200, {"src": notes.clip(lib.root, nid, raw, self.headers.get("Content-Type") or "")})
            if action == "png":  # 桌面版印好的 PDF（一整張長頁）→ 一張長圖
                return self._download(note_export.long_png(self._body()), "note.png", "image/png")
            body = json.loads(self._body() or b"{}")
            if action == "tick":  # 主頁上勾掉一個待辦
                return self._json(200, {"ok": notes.tick(lib.root, nid, int(body.get("i") or 0), str(body.get("text") or ""), body.get("done") is not False)})
            if action == "history":  # 現在留一版
                return self._json(200, {"kept": notes.keep_version(lib.root, nid)})
            if action == "docx":  # 匯出 Word：白板的 PNG 由前端先畫好帶過來
                n, d = notes.get(lib.root, nid), notes.note_dir(lib.root, nid)
                if not n:
                    raise ValueError(tr("沒有這份筆記"))
                data = note_export.docx(d, n["title"], n["body"], body.get("pngs") if isinstance(body.get("pngs"), dict) else {})
                return self._download(data, (n["title"] or tr("未命名筆記")) + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            if action == "delete":  # 挪到回收站；trash 是回收站裡的名字（復原用）
                name = notes.delete(lib.root, nid)
                return self._json(200, {"deleted": bool(name), "trash": name})
            if action == "duplicate":
                return self._json(200, notes.duplicate(lib.root, nid))
            if action == "append":  # 在最後接一段（閱讀頁的「加到筆記」）
                return self._json(200, notes.append(lib.root, nid, body.get("md") or "", body.get("paper") or ""))
            if action == "region":  # 閱讀頁圈起來的一塊：從 PDF 切好，放進這份筆記自己的圖裡
                src = lib.ws(str(body.get("paper") or ""))
                if not src:
                    raise ValueError(tr("找不到這份文件"))
                cut = src.root / clips.region(src.root, body.get("page"), body.get("rect"))
                return self._json(200, {"src": notes.clip(lib.root, nid, cut.read_bytes(), "image/png")})
            if action == "ai":  # 筆記 AI（edit / write），串流
                n = notes.get(lib.root, nid)
                if not n:
                    raise ValueError(tr("沒有這份筆記"))
                return notehelp.handle_note(self, body, n, notes.note_dir(lib.root, nid))
            if not action:
                style = {k: body[k] for k in notes.STYLE_KEYS if k in body}
                return self._json(200, notes.save(lib.root, nid, title=body.get("title") if "title" in body else None,
                                                  body=body.get("body") if "body" in body else None, papers=body.get("papers") if "papers" in body else None,
                                                  style=style or None))
            return self._json(404, {"error": "not found"})
        if path == "/api/update":  # 开关“自动检查新版本”
            config.save({"check_updates": bool(json.loads(self._body() or b"{}").get("enabled"))})
            return self._json(200, updates.check())
        if path == "/api/presence/keep":  # easyread serve 复用了关页会退出的服务：改成常驻
            if app.presence:
                app.presence.keep()
            return self._json(200, {"ok": True})
        if path.startswith("/api/web/"):  # 瀏覽器擴充功能（webext.py）
            return self._web_post(path, q)
        if path == "/api/import":  # 请求体就是 PDF 文件
            data = self._body()
            ws, fresh = lib.create_from_pdf(data, q.get("name", "paper.pdf"))
            return self._import_result(ws, fresh, q.get("translate", "1") == "1", q.get("scope"),
                                       read=q.get("read") == "1", model=q.get("model", ""), target=q.get("target", ""), kind=q.get("kind", ""), tags=_tags(q.get("tags", "")))
        if path == "/api/matrix":  # 比較表：幾份文件 × 幾個問題，一份填好送一列（matrix.py），串流
            return matrix.handle(self, lib, json.loads(self._body() or b"{}"))
        if path in ("/api/import-url", "/api/import-arxiv"):
            body = json.loads(self._body() or b"{}")
            data, name, meta = lib.fetch(body.get("ref", ""))  # sources.SourceError 是 ValueError，回 400
            ws, fresh = lib.create_from_pdf(data, name, meta)
            return self._import_result(ws, fresh, bool(body.get("translate", True)), body.get("scope"),
                                       read=bool(body.get("read")), model=str(body.get("model") or ""), target=str(body.get("target") or ""), kind=str(body.get("kind") or ""), tags=_tags(body.get("tags")))
        if path in settings_api.POST:  # 设置页：保存配置、模型名单、试一下、取模型列表
            return self._json(200, settings_api.POST[path](json.loads(self._body() or b"{}")))
        if path == "/api/prefs":
            return self._json(200, prefs.save(json.loads(self._body() or b"{}")))
        if path == "/api/mcp":  # 設定 → 外部 AI：把 FOLI 加進（或拿出）某個 AI App 的設定
            from . import mcp_setup
            return self._json(200, mcp_setup.handle(json.loads(self._body() or b"{}")))
        if path == "/api/tabs":  # 外殼：這台開著哪些分頁 → 每一份的標題封面進度、別台開著的（opentabs.py）
            from . import opentabs
            return self._json(200, opentabs.handle(lib, json.loads(self._body() or b"{}")))
        if path == "/api/focus":  # 閱讀頁回報：正在看的那一份、第幾頁、選的字（只放在記憶體，不存檔）
            body = json.loads(self._body() or b"{}")
            pid = str(body.get("id") or "")
            if pid and not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", pid):
                raise ValueError("bad id")
            app.focus = {"id": pid, "title": str(body.get("title") or "")[:300], "page": int(body.get("page") or 0) or None,
                         "pages": int(body.get("pages") or 0) or None, "sel": str(body.get("sel") or "")[:4000], "t": time.time()} if pid else {}
            return self._json(200, {"ok": True})
        if path == "/api/handoff/text":  # 給外部工具欄的 AI 附上的文字檔（漂浮小視窗附上「右邊的對話」）：放在快取的 share 資料夾
            from . import handoff
            body = json.loads(self._body() or b"{}")
            return self._json(200, handoff.share_text(str(body.get("name") or ""), str(body.get("text") or "")))
        if path == "/api/backdrop":
            return self._json(200, backdrop.save(json.loads(self._body() or b"{}")))
        if path == "/api/trash":  # 回收站：restore 恢复一篇 / purge 彻底删一篇 / empty 清空
            body = json.loads(self._body() or b"{}")
            act, name = body.get("action"), body.get("name", "")
            if act not in ("restore", "purge", "empty"):
                raise ValueError(tr("action 只能是 restore / purge / empty"))
            if act == "restore":
                return self._json(200, {"id": trash.restore(lib.root, name)})
            return self._json(200, trash.purge(lib.root, name) if act == "purge" else trash.empty(lib.root))

        if path.startswith("/api/p/"):
            parts = path.split("/")
            ws = lib.ws(parts[3]) if len(parts) > 4 else None
            if not ws:
                return self._json(404, {"error": tr("没有这篇论文")})
            action = parts[4]
            if action == "clip":  # 給模型看的圖：請求體是圖片（貼進對話的），或 JSON {page, rect}（在原 PDF 上框選的一塊）
                raw = self._body()
                if (self.headers.get("Content-Type") or "").split(";")[0].strip().lower().startswith(("image/", "audio/")):
                    return self._json(200, {"src": clips.save_upload(ws.root, raw, note=True)})
                spec = json.loads(raw or b"{}")
                return self._json(200, {"src": clips.region(ws.root, spec.get("page"), spec.get("rect"))})
            if action == "audio" and "at" in q:  # 錄音的一小段（?id=&at=前面已經有幾個位元組）
                return self._json(200, audio.append(ws, q.get("id", ""), int(q["at"]), self._body()))
            if action == "supp":  # 補充資料：請求體是 PDF（?name=檔名）就加一份；JSON {remove: 檔名} 是拿掉（supp.py）
                raw = self._body()
                if "name" in q:
                    supp.add(ws.root, raw, q.get("name", ""))
                else:
                    supp.remove(ws.root, str(json.loads(raw or b"{}").get("remove") or ""))
                preread.auto(ws)  # 補充資料變了：全文筆記重讀一次
                return self._json(200, preread.status(ws))
            body = json.loads(self._body() or b"{}")
            if action == "brief":  # 讓 AI 現在把整份讀一遍（start）、或停下來（cancel）
                if body.get("action") == "cancel":
                    preread.cancel(ws)
                else:
                    preread.start(ws, body.get("model") or None)
                return self._json(200, preread.status(ws))
            if action == "tick":  # 主頁上勾掉這份文件上的一個待辦（頁面筆記，分類是「待辦」的）
                return self._json(200, {"ok": activity.tick(ws, str(body.get("id") or ""), body.get("done") is not False)})
            if action == "chat" and len(parts) > 5:
                sub, tid = parts[5], body.get("thread", "")
                if sub == "warm":  # 讀者打開面板、開始打字：先把模型行程拉起來（claude_live / codex_live），不連網、不花額度
                    ecfg, _ = chat_models.engine_cfg(config.load(), body.get("model"))
                    chat.warm(ecfg, ws.root, web=(bool(body["web"]) if "web" in body else webtools.enabled_default()) and webtools.supported(ecfg))
                    return self._json(200, {"ok": True})
                if sub == "pin":
                    chat_store.pin(ws, tid, body.get("id", ""))
                elif sub == "mark":  # 書籤：在一則問題或回答上做記號（on＝false 拿掉）
                    try:
                        chat_store.mark(ws, tid, str(body.get("id") or ""), bool(body.get("on", True)))
                    except KeyError:
                        return self._json(404, {"error": tr("找不到這則對話")})
                elif sub == "cut":  # 改問題重問：從那一則起拿掉（後面還有對話就先另存一份）
                    chat_store.cut(ws, tid, int(body.get("index", -1)))
                elif sub == "alt":  # 同一題的另一個回答：加上、換成正式的、拿掉
                    chat_store.alt(ws, tid, str(body.get("id") or ""), body)
                elif sub == "rename":
                    chat_store.rename(ws, tid, body.get("title", ""))
                elif sub == "delete":
                    chat_store.delete(ws, tid)
                return self._json(200, {"threads": chat_store.threads(ws)})
            if action == "audio":  # 錄音：記時間點、收好、改名、刪掉
                return self._json(200, audio.change(ws, body))
            if action == "xray" and len(parts) > 5:  # 請 AI 透視這一篇（see／new／field）
                return xray.handle(self, lib, ws, parts[5], body)
            if action == "related":  # 文獻庫裡和這一頁（或選起來的字）相關的段落（atlas.py）
                return self._json(200, {"items": atlas.passages(lib, ws, int(body.get("page") or 0), str(body.get("text") or "")[:4000])})
            if action == "talk":  # 講稿：存、刪；請 AI 寫、校對、改、討論、模擬提問（talk.py）
                return talk.handle(self, ws, parts[5] if len(parts) > 5 else "", body)
            if action == "slides":  # 產生報告用的簡報：存成一份筆記（slides.py）
                return slides.handle(self, lib, ws, body)
            if action == "memo":  # 憑記憶講一遍，對照五個重點
                return memo.handle(self, lib, ws, body)
            if action == "closeup" and len(parts) > 5:  # 圈起來的一塊：抄公式和表格、拆公式；這一頁帶著看（closeup.py）
                return closeup.handle(self, ws, parts[5], body)
            if action == "insight" and len(parts) > 5:  # 請 AI 做導讀／重點句／心智圖：一段一段送回來
                return insight.handle(self, ws, parts[5], body)
            if action == "lexicon":  # 請 AI 整理術語與符號（build），或拿掉一條（delete, t）
                if body.get("action") == "delete":
                    return self._json(200, lexicon.delete(ws, str(body.get("t") or "")))
                return self._json(200, lexicon.build(self, ws, body))
            if action == "cards" and len(parts) > 5 and parts[5] == "draft":  # 請 AI 出卡（回給讀者挑，不存）
                return self._json(200, {"cards": cards.draft(self, ws, body)})
            if action == "cards":  # 加卡、改卡、刪卡、記下這次複習（排程在前端算）
                return self._json(200, {"cards": cards.change(ws, body)})
            if action == "chat":
                return self._chat(ws, body)
            if action == "notehelp":
                return notehelp.handle(self, ws, body)
            if action == "quick":
                if body.get("mode") == "warm":
                    return self._json(200, quick.warm(ws, body))
                return quick.handle(self, ws, body)
            if action == "handoff":  # 給外部 AI 的檔案、把外部 AI 的回答存回來（handoff.py：右邊的外部工具欄、MCP 都用）
                from . import handoff
                return self._json(200, handoff.handle(ws, body))
            if action == "discussion_del":
                return self._json(200, {"deleted": paperdata.delete_discussion(ws, str(body.get("id", "")))})
            if action == "ops":
                ops = body.get("ops") or []
                if not isinstance(ops, list):
                    raise ValueError(tr("ops 必须是数组"))
                res = ws.apply_reader_ops(ops, client=str(body.get("client", ""))[:40])
                res["versions"] = ws.versions()
                return self._json(200, res)
            if action == "item":
                if "cover" in body:  # 封面：{page, box} 是自己框的那一塊，其他的（null）＝恢復自動
                    body["cover"] = covers.clean(body["cover"])
                return self._json(200, ws.patch_item(body))
            if action == "translate":
                return self._json(200, translate_api.enqueue(app.jobs, ws, body))
            if action == "reveal":  # 在资源管理器 / 访达里打开这篇的文件夹
                _reveal(ws.root)
                return self._json(200, {"ok": True})
            if action == "cancel":
                app.jobs.cancel(ws.id)
                return self._json(200, {"ok": True})
            if action == "answer":
                return self._json(200, app.jobs.submit_small("answer", ws.id, note=body["note"]))
            if action == "retranslate":
                return self._json(200, app.jobs.submit_small("retranslate", ws.id, key=body["key"], hint=body.get("hint", "")))
            if action == "delete":
                app.jobs.cancel(ws.id)
                return self._json(200, {"trash": str(lib.trash(ws.id))})
        return self._json(404, {"error": "not found"})

