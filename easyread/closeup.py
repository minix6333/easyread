"""湊近看：讀者在頁面上圈起來的一塊、或正在看的這一頁，請 AI 做一件事。POST /api/p/<id>/closeup/<哪一件>，一行一個 JSON 送回來（aistream.py）。

- copy  抄下來：公式變 TeX、表格變 Markdown 表格、其他是文字。看的是那一塊的圖（從原 PDF 重新渲染，clips.region），抽得到的字一起給，兩邊對照。
        回 {"kind": "tex"|"table"|"text"|"mixed", "md": …}
- parts 拆公式：一條公式拆成幾個有意義的部分，每一部分叫什麼、管什麼。回 {"tex": 整條, "say": 一句話, "parts": [{"tex", "name", "say"}]}——
        parts 的 tex 接起來就是整條（前端照順序上色）；接不起來的話 "tex" 照樣給，只是不上色。
- tour  帶看：這一頁最值得看的三到六個地方，一站一站講。每一站指著頁面上的一句話（q，一字不差、伺服器核對過）、一張圖（rect）或整頁。
        做過的存在 tour.json {"pages": {"12": {"at", "model", "stops": [{"t", "s", "q" | "rect"}]}}}，另一台不用再做一次。
"""
from __future__ import annotations

import re

from . import aijson, aistream, chat_models, clips, docmap, gallery, insight, kinds, langs, pagevision, paths, tw
from .i18n import tr
from .prompts import localize
from .store import Workspace, dir_lock, now_iso, read_json, write_json_atomic

WHATS = ("copy", "parts", "tour")
SYSTEM = "你在幫讀者看清楚一份文件上的一小塊：只根據給你的內容，只輸出要求的 JSON，不要別的文字、不要程式碼區塊。"  # i18n-ok 提示詞

COPY = (
    "附圖是{noun}《{title}》第 {page} 頁上的一塊。把圖裡的內容照實抄下來，輸出 {{\"kind\": …, \"md\": …}}：\n"  # i18n-ok 提示詞
    "- 整塊是一條或幾條公式：kind 是 \"tex\"，md 只放 TeX（不要加 $ 號；好幾條就用 \\\\begin{{aligned}} 對齊；公式編號不要抄）。\n"  # i18n-ok 提示詞
    "- 整塊是一張表：kind 是 \"table\"，md 是 Markdown 表格。有合併儲存格就把值補進每一格；數字照抄，粗體用 **。\n"  # i18n-ok 提示詞
    "- 整塊是文字：kind 是 \"text\"，md 是照原文的字，不要翻譯，段落保留；行內數學用 $…$。\n"  # i18n-ok 提示詞
    "- 混在一起：kind 是 \"mixed\"，md 是 Markdown，獨立的公式用 $$…$$。\n"  # i18n-ok 提示詞
    "只抄看得到的，看不清楚的字寫 □，不要補內容、不要解釋。TeX 裡的反斜線在 JSON 字串裡要寫成兩條。\n"  # i18n-ok 提示詞
)
PARTS = (
    "讀者想弄懂{noun}《{title}》第 {page} 頁上的這條公式。把它拆成幾個有意義的部分，用{lang}講給沒學過這條公式的人聽。\n"  # i18n-ok 提示詞
    "輸出 {{\"tex\": 整條公式的 TeX, \"say\": 一句話說整條公式在做什麼（二十五字以內，說意思，不要唸符號）, \"parts\": [{{\"tex\": 這一部分的 TeX, \"name\": 名字（八字以內）, \"say\": 這一部分管什麼、為什麼要有它（四十字以內）}}]}}。\n"  # i18n-ok 提示詞
    "- parts 照公式裡由左到右的順序，三到八個；每一個的 tex 接起來要剛好等於整條公式（等號、加號這種連接的也要算進某一個部分裡），不要重複、不要漏。\n"  # i18n-ok 提示詞
    "- 一個部分要自己就能排版（括號要成對；\\\\frac、\\\\sum 這種結構整個放在同一個部分）。\n"  # i18n-ok 提示詞
    "- 說明要接著這份文件的脈絡：這個符號在這裡代表什麼。文件裡沒說的，就說一般的意思。TeX 裡的反斜線在 JSON 字串裡要寫成兩條。\n"  # i18n-ok 提示詞
)
TOUR = (
    "你站在讀者旁邊，用手指著{noun}《{title}》第 {page} 頁（共 {n} 頁），帶他把這一頁看懂。挑三到六個最值得停下來的地方，照看的順序，用{lang}說。\n"  # i18n-ok 提示詞
    "輸出 {{\"stops\": [{{\"q\": …, \"f\": …, \"t\": …, \"s\": …}}]}}：\n"  # i18n-ok 提示詞
    "- q：指著的那句話，從下面的頁面文字裡一字不差地抄（一句或半句，6 到 160 個字元，公式也可以）；指著圖或表就不要 q，用 f 填它的代號。\n"  # i18n-ok 提示詞
    "- t：這一站的小標題，八字以內。s：像坐在旁邊講給同學聽，一到三句、九十字以內：這裡在說什麼、為什麼重要、怎麼看（圖要說先看哪裡、比什麼）。不要唸原文，不要「這一站」「我們來看」。\n"  # i18n-ok 提示詞
    "- 最後一站要讓前面幾站接起來：這一頁到底要你記住什麼。\n"  # i18n-ok 提示詞
)


def _meta(ws: Workspace) -> dict:
    return (ws.load("paper") or {}).get("meta") or {}


def _fill(ws: Workspace, page: int) -> dict:
    meta = _meta(ws)
    return {"noun": kinds.noun(kinds.of(meta)), "lang": langs.reply_lang(meta), "title": meta.get("title_en") or meta.get("title_zh") or "", "page": page}


def _local(ws: Workspace, text: str) -> str:
    code = langs.reply_code(_meta(ws))
    return localize(text if tw.is_tw(code) else tw.to_cn(text), code)


def _fix(ws: Workspace):
    return tw.to_tw if tw.is_tw(langs.reply_code(_meta(ws))) else (lambda s: s)


def _page(body: dict) -> int:
    try:
        n = int(body.get("page"))
    except (TypeError, ValueError):
        raise ValueError(tr("沒有這一頁"))
    return n


def _s(v, n: int) -> str:
    return re.sub(r"\s+", " ", v).strip()[:n] if isinstance(v, str) else ""


# ---------- 抄下來 ----------
def _strip_tex(s: str) -> str:
    s = s.strip()
    for a, b in (("$$", "$$"), ("\\[", "\\]"), ("\\(", "\\)"), ("$", "$")):
        if s.startswith(a) and s.endswith(b) and len(s) > len(a) + len(b):
            return s[len(a):-len(b)].strip()
    return s


def parse_copy(text: str) -> dict:
    """模型的回答 → {"kind", "md"}；沒照格式就整段當文字（字還是有用的）。"""
    got = aijson.first(text, "{")
    if not isinstance(got, dict) or not isinstance(got.get("md"), str):
        raw = re.sub(r"^\s*```\w*\s*|\s*```\s*$", "", text or "").strip()
        if not raw:
            raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
        got = {"kind": "mixed" if "$" in raw or "|" in raw else "text", "md": raw}
    kind, md = got.get("kind"), got["md"].strip()
    if kind not in ("tex", "table", "text", "mixed"):
        kind = "table" if re.search(r"^\s*\|?\s*:?-{3,}", md, re.M) else "text"
    if kind == "tex":
        md = _strip_tex(md)
    if not md:
        raise ValueError(tr("這一塊沒有抄到東西"))
    return {"kind": kind, "md": md[:20000]}


def copy(ws: Workspace, body: dict, cancel, send) -> None:
    page = _page(body)
    ecfg = pagevision.vision_cfg(body.get("model"))
    if not ecfg:
        raise ValueError(tr("現在用的模型看不了圖，換一個看得了圖的再試"))
    image = ws.root / clips.region(ws.root, page, body.get("rect"))
    near = str(body.get("text") or "").strip()[:4000]
    text = COPY.format(**_fill(ws, page)) + ("\n從 PDF 抽出來的字（順序、上下標可能是亂的，拿來核對用，以圖為準）：\n" + near if near else "")  # i18n-ok 提示詞
    _, m = aistream.engine(body.get("model"))
    send({"model": chat_models.label(m)})
    got = parse_copy(aistream.ask(ecfg, SYSTEM + "\n\n" + text, ws.root, cancel, images=[image]))
    if not cancel.is_set():
        send({"done": True, "data": got})


# ---------- 拆公式 ----------
def _bare(s: str) -> str:
    return re.sub(r"\\(?:left|right|displaystyle|,|;|!|quad|qquad)|[\s{}]", "", s)


def balanced(s: str) -> bool:
    """這一段自己排得出來嗎：大括號成對、\\left 有 \\right、環境有頭有尾。"""
    depth = 0
    for c in re.sub(r"\\[{}\\]", "", s):
        depth += (c == "{") - (c == "}")
        if depth < 0:
            return False
    return depth == 0 and len(re.findall(r"\\left\b", s)) == len(re.findall(r"\\right\b", s)) and s.count("\\begin") == s.count("\\end") and not re.search(r"(?:\\frac|\\sqrt|[_^])\s*$", s)


def parse_parts(text: str, fix) -> dict:
    got = aijson.first(text, "{")
    if not isinstance(got, dict):
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
    parts = []
    for p in got.get("parts") or []:
        if not isinstance(p, dict):
            continue
        tex, say = _strip_tex(p["tex"]) if isinstance(p.get("tex"), str) else "", fix(_s(p.get("say"), 160))
        if tex and say:
            parts.append({"tex": tex[:600], "name": fix(_s(p.get("name"), 24)), "say": say})
    whole = _strip_tex(got["tex"]) if isinstance(got.get("tex"), str) else ""
    if not parts:
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
    joined = " ".join(p["tex"] for p in parts)
    fits = all(balanced(p["tex"]) for p in parts) and (not whole or _bare(whole) == _bare(joined))
    return {"tex": (whole or joined)[:4000], "say": fix(_s(got.get("say"), 120)), "parts": parts[:12], "fits": fits}


def parts(ws: Workspace, body: dict, cancel, send) -> None:
    page = _page(body)
    ecfg, m = aistream.engine(body.get("model"), "medium")
    tex = str(body.get("tex") or "").strip()[:3000]
    text, images = PARTS.format(**_fill(ws, page)), None
    if tex:
        text += "\n公式：\n" + tex + "\n"  # i18n-ok 提示詞
    else:
        see = pagevision.vision_cfg(body.get("model"))
        if not see:
            raise ValueError(tr("現在用的模型看不了圖，換一個看得了圖的再試"))
        images = [ws.root / clips.region(ws.root, page, body.get("rect"))]
        text += "\n公式就是附圖裡的那一條。\n"  # i18n-ok 提示詞
    texts = docmap.page_texts(ws)
    if 1 <= page <= len(texts):
        text += "\n這一頁的文字（知道符號代表什麼用）：\n" + texts[page - 1][:5000]  # i18n-ok 提示詞
    send({"model": chat_models.label(m)})
    got = parse_parts(aistream.ask(ecfg, _local(ws, text), ws.root, cancel, _local(ws, SYSTEM), images), _fix(ws))
    if not cancel.is_set():
        send({"done": True, "data": got})


# ---------- 帶看 ----------
def tours(ws: Workspace) -> dict:
    data = read_json(ws.root / "tour.json", {})
    return data if isinstance(data, dict) and isinstance(data.get("pages"), dict) else {"pages": {}}


def parse_tour(text: str, page_text: str, figs: list[dict], fix) -> list[dict]:
    """核對每一站：q 要在這一頁真的找得到（找不到就當成指著整頁），f 要是真的有的圖；沒說話的丟掉。"""
    got = aijson.first(text, "{[")
    rows = got.get("stops") if isinstance(got, dict) else got
    flat, out = insight.norm(page_text), []
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict):
            continue
        say = fix(_s(r.get("s"), 260))
        if not say:
            continue
        stop = {"t": fix(_s(r.get("t"), 24)), "s": say}
        f, q = r.get("f"), _s(r.get("q"), 240)
        fig = next((x for i, x in enumerate(figs) if isinstance(f, str) and f.strip().upper() == chr(65 + i)), None)
        if fig:
            stop["rect"] = fig["rect"]
        elif q and len(insight.norm(q)) >= 4 and insight.norm(q) in flat:
            stop["q"] = q
        out.append(stop)
    if not out:
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
    return out[:7]


def tour(ws: Workspace, body: dict, cancel, send) -> None:
    page = _page(body)
    have = tours(ws)["pages"].get(str(page))
    if have and not body.get("redo"):
        return send({"done": True, "data": have})
    texts = docmap.page_texts(ws)
    if not 1 <= page <= len(texts):
        raise ValueError(tr("沒有這一頁"))
    ecfg, m = aistream.engine(body.get("model"), "medium")
    figs = [g for g in gallery.items(ws) if g.get("page") == page][:8]
    text = TOUR.format(**_fill(ws, page), n=len(texts))
    if figs:
        text += "\n這一頁的圖和表：\n" + "\n".join(f"{chr(65 + i)}：{(g.get('title') or g.get('label') or '沒有標題')[:200]}" for i, g in enumerate(figs)) + "\n"  # i18n-ok 提示詞
    if page > 1:
        text += "\n前一頁的文字（知道講到哪裡用，不要指著它）：\n" + texts[page - 2][:1500] + "\n"  # i18n-ok 提示詞
    text += "\n這一頁的文字：\n" + texts[page - 1][:9000]  # i18n-ok 提示詞
    images = None
    if figs or len(texts[page - 1].strip()) < 200:  # 有圖、或字很少：給它看整頁
        see = pagevision.vision_cfg(body.get("model"))
        if see:
            images = [ws.root / clips.region(ws.root, page, [0, 0, 1, 1])]
            text += "\n\n附圖是這一整頁。"  # i18n-ok 提示詞
    send({"model": chat_models.label(m)})
    stops = parse_tour(aistream.ask(ecfg, _local(ws, text), ws.root, cancel, _local(ws, SYSTEM), images), texts[page - 1], figs, _fix(ws))
    if cancel.is_set():
        return
    got = {"at": now_iso(), "model": chat_models.label(m), "stops": stops}
    with dir_lock(paths.lock_dir(ws.root)):
        data = tours(ws)
        data["pages"][str(page)] = got
        write_json_atomic(ws.root / "tour.json", data)
    send({"done": True, "data": got})


def handle(handler, ws: Workspace, what: str, body: dict) -> None:
    if what not in WHATS:
        raise ValueError(tr("不認得的種類"))
    work = {"copy": copy, "parts": parts, "tour": tour}[what]
    aistream.serve(handler, lambda cancel, send: work(ws, body, cancel, send), "closeup " + what)
