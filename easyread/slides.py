"""從一份論文產生報告用的簡報：請 AI 列大綱（每張的標題、重點、要放哪張圖、講稿），圖直接從 PDF 剪下來，
存成一份獨立筆記，一頁一張；筆記的放映功能就能上台講，也可以再改、匯出 PDF（note/slides.js）。
AI 一邊寫，做好的那一張就先送回頁面（畫面上一張一張發出來）。"""
from __future__ import annotations

import re
from pathlib import Path

from . import aijson, aistream, chat, clips, closeup, docmap, gallery, notes, pdfwork
from .i18n import tr
from .log import log
from .store import Workspace

SIZES = {8, 12, 16}
SPEECH = "講稿"  # i18n-ok 筆記裡收合框的標題；放映時（note/slides.js）認這個字，不放在投影片上
MAKE = (
    "依據{noun}《{title}》製作研究報告用的簡報大綱，用{lang}，共 {n} 張左右（誤差兩張以內），聽眾是同領域的研究生。\n"  # i18n-ok 提示詞
    "順序：研究問題與動機、相關研究與其限制、核心想法、方法（兩到四張，每張一個步驟）、實驗設定、主要結果（一到三張）、限制與討論、結論。\n"  # i18n-ok 提示詞
    "輸出 {{\"title\": 簡報標題（二十字以內）, \"slides\": [{{\"t\": 標題（十八字以內，直接寫出這一張的重點）, \"b\": [二到四個重點，每個三十四字以內，寫成看得懂的短句，數學用 $TeX$], "  # i18n-ok 提示詞
    "\"f\": 圖或表的代號（沒有適合的就省略）, \"p\": 主要依據的頁碼, \"say\": 講稿（三到五句，要照著唸出口的：像研究生在 meeting 上指著這一張講給同學聽，口語，用「因為」「所以」「接著」把句子接起來；有圖就說現在看圖的哪裡。不要唸上面的重點，不要用「本文」「該方法」）}}]}}\n"  # i18n-ok 提示詞
    "- 圖表只能使用清單中的代號，每個代號最多一次；方法與結果盡量搭配圖表。\n"  # i18n-ok 提示詞
    "- 數字與名稱依原文，不可推測。\n"  # i18n-ok 提示詞
    + aistream.STYLE + "\n"
)
SYSTEM = "你是協助研究者準備報告的助理：只根據提供的內容，只輸出要求的 JSON，不要其他文字或程式碼區塊。"  # i18n-ok 提示詞


def _s(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def done_so_far(text: str) -> list[dict]:
    """還在寫的 JSON 裡，已經完整的那幾張：從 "slides": [ 往後，一個一個大括號配對。"""
    m = re.search(r'"slides"\s*:\s*\[', text)
    if not m:
        return []
    out, depth, start, quote, skip = [], 0, -1, False, False
    for i in range(m.end(), len(text)):
        c = text[i]
        if skip:
            skip = False
        elif c == "\\":
            skip = quote
        elif c == '"':
            quote = not quote
        elif quote:
            continue
        elif c == "{":
            depth += 1
            if depth == 1:
                start = i
        elif c == "}":
            depth -= 1
            if depth == 0 and start >= 0:
                got = aijson.first(text[start:i + 1], "{")
                if isinstance(got, dict):
                    out.append(got)
        elif c == "]" and depth == 0:
            break
    return out


def clean(rows: list, figs: list[dict], pages: int, fix) -> list[dict]:
    out, used = [], set()
    for r in rows:
        if not isinstance(r, dict) or not _s(r.get("t"), 60):
            continue
        s = {"t": fix(_s(r["t"], 60)), "b": [fix(_s(x, 160)) for x in (r.get("b") if isinstance(r.get("b"), list) else []) if _s(x, 160)][:5], "say": fix(_s(r.get("say"), 700))}
        k = ord(str(r.get("f") or " ").strip()[:1].upper() or " ") - 65
        if 0 <= k < len(figs) and k not in used:
            used.add(k)
            s["f"] = k
        try:
            p = int(r.get("p") or 0)
        except (TypeError, ValueError):
            p = 0
        if 1 <= p <= pages:
            s["p"] = p
        if s["b"] or "f" in s:
            out.append(s)
    return out[:24]


def markdown(slides: list[dict], figs: list[dict], pics: dict[int, str], source: str) -> str:
    """一張一頁。橫的圖放在重點下面整排寬，直的、方的放在旁邊。"""
    out = []
    for s in slides:
        body = "\n".join("- " + b for b in s["b"])
        pic = pics.get(s.get("f", -1))
        if pic:
            g = figs[s["f"]]
            image = f"![{g.get('label') or ''}]({pic})"
            wide = g.get("aspect", 1) > 2.1
            body = f"{body}\n\n{image}" if wide or not body else f"::: cols 1 1.15\n\n{body}\n\n::: next\n\n{image}\n\n::: end"
        link = f"[{tr('第 {page} 頁', page=s['p'])}]({source}#page={s['p']})" if s.get("p") else ""  # i18n-ok 標點
        say = "\n> ".join(t for t in (s.get("say") or "", link) if t)
        say = f"\n\n> [!toggle] {SPEECH}\n> {say}" if say else ""
        name = s["t"].replace("-->", "—")
        out.append(f"<!-- page: {name} -->\n\n{body}{say}")
    return "\n\n".join(out) + "\n"


def make(lib, ws: Workspace, body: dict, cancel, send) -> None:
    texts = docmap.page_texts(ws)
    if sum(len(t) for t in texts) < 400:
        raise ValueError(tr("無法擷取這份文件的文字"))
    n = int(body.get("n") or 12)
    ecfg, m = aistream.engine(body.get("model"), "low")
    fill, fix = closeup._fill(ws, 1), closeup._fix(ws)
    send({"step": "read", "model": m.get("label") or m.get("model") or ""})
    figs = [dict(g) for g in gallery.items(ws) if len(g.get("rect") or []) == 4][:22]
    ratio = _ratio(ws) if figs else 1.35
    for g in figs:
        x0, y0, x1, y1 = g["rect"]
        g["aspect"] = (x1 - x0) / max(.01, (y1 - y0) * ratio)
    text = MAKE.format(n=n if n in SIZES else 12, **{k: fill[k] for k in ("noun", "title", "lang")})
    if figs:
        text += "\n可使用的圖表：\n" + "\n".join(f"{chr(65 + i)}：第 {g['page']} 頁，{(g.get('label') or '')} {(g.get('title') or '')[:150]}" for i, g in enumerate(figs)) + "\n"  # i18n-ok 提示詞
    if str(body.get("focus") or "").strip():
        text += "\n特別著重：" + str(body["focus"])[:300] + "\n"  # i18n-ok 提示詞
    text += "\n全文：\n" + docmap.full_text(ws, 60000)  # i18n-ok 提示詞
    send({"step": "write"})
    raw, sent = "", 0
    for piece in chat.stream(ecfg, closeup._local(ws, text), ws.root, cancel, live={"tools": "", "system": closeup._local(ws, SYSTEM)}):
        if cancel.is_set():
            return
        raw += piece
        if "}" in piece:
            ready = clean(done_so_far(raw), figs, len(texts), fix)
            for s in ready[sent:]:
                send({"slide": {"t": s["t"], "fig": "f" in s}, "i": sent})
                sent += 1
    slides = clean(done_so_far(raw), figs, len(texts), fix)
    if len(slides) < 3:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    send({"step": "figs"})
    whole = aijson.first(raw, "{")
    title = fix(_s((whole or {}).get("title") if isinstance(whole, dict) else "", 60)) or fill["title"]
    note = notes.create(lib.root, title=title, body="", papers=[ws.id], style={"icon": "presentation"})
    pics = {}
    for s in slides:
        k = s.get("f")
        if k is None or cancel.is_set():
            continue
        try:
            rel = clips.region(ws.root, figs[k]["page"], figs[k]["rect"])
            pics[k] = notes.clip(lib.root, note["id"], (Path(ws.root) / rel).read_bytes(), "image/png")
        except (OSError, ValueError) as e:  # 這張圖剪不下來：那一張就只有文字
            log.warning("簡報：剪圖失敗 %s", e)  # i18n-ok 記錄
    notes.save(lib.root, note["id"], body=markdown(slides, figs, pics, f"/read/{ws.id}"))
    send({"done": True, "note": note["id"], "title": title, "n": len(slides)})


def _ratio(ws: Workspace) -> float:
    """頁面的高／寬：圖的框是照頁寬、頁高各自算的，要乘回去才知道橫的還是直的。"""
    try:
        with pdfwork.open_pdf(Path(ws.root) / "source.pdf") as doc:  # 一定要經過這裡：PDFium 不能好幾條執行緒一起用，會整個程式當掉
            w, h = doc[0].get_size()
        return h / max(1, w)
    except Exception:  # noqa: BLE001
        return 1.35


def handle(handler, lib, ws: Workspace, body: dict) -> None:
    aistream.serve(handler, lambda cancel, send: make(lib, ws, body, cancel, send), "slides")

