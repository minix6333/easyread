"""透視一篇論文（js/common/xray.js 畫）。存在文件的 xray.json，跟著雲端同步：
- see   它到底在做什麼：一句話、像什麼、以前怎麼做／這篇換掉哪一步、換來什麼、代價、故事線（讀到第幾頁是講到哪裡）。
- new   有沒有人做過：先請 AI 挑出它說的每個貢獻和該搜尋的字，拿去 OpenAlex 查比它早的論文，再請 AI 一項一項比——
        只准引用真的查到的那幾篇（代號不在名單裡的丟掉），所以不會冒出不存在的論文。
- field 這個領域的路線圖：引用它的、它引用的、相近的分成幾條線（流派），每條線上的站是真的論文，加上該照什麼順序讀。
自己的點子也能查（idea）：同一套，只是貢獻從你寫的那段話來；存在文獻庫的 _ideas.json。
"""
from __future__ import annotations

import re
import threading
import time
import urllib.parse
import uuid
from pathlib import Path

from . import aijson, aistream, chat_models, config, docmap, kinds, langs, paths, preread, sources, starmap, tw
from .i18n import tr
from .log import log
from .prompts import localize
from .store import Workspace, dir_lock, now_iso, read_json, write_json_atomic

WHATS = ("see", "new", "field")
SYSTEM = "你是協助研究者整理論文的助理：只根據提供的內容，不誇大，只輸出要求的 JSON，不要其他文字或程式碼區塊。"  # i18n-ok 提示詞
SEE = (
    "整理{noun}《{title}》的內容，用{lang}，讀者是同領域的研究生。輸出：\n"  # i18n-ok 提示詞
    "{{\"one\": 這篇在做什麼，一到兩句（七十字以內：先說要解決的事，再說他們怎麼做；不放數字，不用論文自訂的名稱）,\n"  # i18n-ok 提示詞
    " \"stuck\": 以前的做法卡在哪裡（六十字以內）,\n"  # i18n-ok 提示詞
    " \"old\": 既有方法的三到五個步驟 [{{\"t\": 步驟名稱（八字以內，用領域慣用的說法）, \"s\": 這一步在做什麼（三十字以內）}}],\n"  # i18n-ok 提示詞
    " \"now\": 本篇方法的三到六個步驟 [{{\"t\", \"s\", \"new\": 是否為本篇新增或取代的步驟（true／false）, \"p\": 頁碼}}]；與既有方法相同的步驟，名稱必須和 old 完全一致；新的步驟一到三個,\n"  # i18n-ok 提示詞
    " \"key\": 最關鍵的改動是什麼、為什麼有用（一百一十字以內，講到沒讀過的人看得懂）,\n"  # i18n-ok 提示詞
    " \"got\": 主要結果 [{{\"t\": 指標或資料集（十四字以內）, \"from\": 先前最佳數值, \"to\": 本篇數值, \"unit\": 單位, \"up\": 數值越大越好則為 true, \"p\": 頁碼}}] 最多三個，數字必須取自內文；沒有數字則為空陣列,\n"  # i18n-ok 提示詞
    " \"cost\": 限制或未解決的問題 [四十字以內] 最多三個,\n"  # i18n-ok 提示詞
    " \"beats\": 論文結構 [{{\"t\": 段落名稱（六字以內，例如「研究問題」「相關研究」「核心想法」「方法」「實驗」「限制」）, \"s\": 該段落的重點（四十字以內）, \"p\": 起始頁碼}}] 五到七段，依頁碼排序}}\n"  # i18n-ok 提示詞
    + aistream.STYLE + "\n"
    "寫得像這樣（另一篇論文，只學說話的方式）：\n"  # i18n-ok 提示詞
    "  one：「讓影像分類網路自己判斷哪些 channel 重要。做法是在每一層後面多加一個小模組，看過整張圖再決定每個 channel 要放大還是壓低。」\n"  # i18n-ok 提示詞
    "  stuck：「一般的卷積把每個 channel 當成一樣重要，不管這張圖裡有什麼，都直接往下一層送。」\n"  # i18n-ok 提示詞
    "  key：「先把每個 channel 整張圖平均成一個數字，這個數字就代表整張圖的狀況；再用兩層很小的網路算出每個 channel 的權重，乘回原本的特徵。因為大小沒變，可以直接插進現有的網路。」\n"  # i18n-ok 提示詞
    "  步驟的 s：「把整張圖平均成一個數字，每個 channel 一個」\n"  # i18n-ok 提示詞
)
CLAIMS = (
    "以下是{what}。列出二到四個主要貢獻（具體的方法或觀點，不含「進行實驗」這類項目），並為每一個貢獻提供兩到三組英文搜尋詞，用於尋找較早發表、方法相同或相近的論文。\n"  # i18n-ok 提示詞
    "輸出 {{\"claims\": [{{\"c\": 用{lang}描述貢獻（五十字以內，說明具體怎麼做，不使用論文自訂的名稱）, \"q\": [三到七個英文字的搜尋詞，使用領域通用術語]}}]}}\n" + aistream.STYLE + "\n\n"  # i18n-ok 提示詞
)
JUDGE = (
    "以下是{what}的主要貢獻，以及學術資料庫中較早發表的論文（代號、年份、標題、摘要）。逐項比對既有研究的涵蓋程度，用{lang}。\n"  # i18n-ok 提示詞
    "輸出 {{\"verdict\": 結論（九十字以內：先說這篇的做法其實就是什麼——用領域裡通用的名稱，點出最早或最像的那一篇和年份；再說真正不同的是哪一點）, \"claims\": [照順序，每一個 {{\"lv\": \"new\"（名單中沒有相同做法）、\"part\"（部分已有研究）或 \"known\"（已有幾乎相同的研究）, "  # i18n-ok 提示詞
    "\"why\": 判斷依據（八十字以內，指出是哪一篇、怎麼做的）, \"near\": 最相近的一到三篇 [{{\"id\": 代號, \"same\": 相同處（三十字以內）, \"diff\": 差異（三十字以內）}}]}}], "  # i18n-ok 提示詞
    "\"line\": 此研究方向的發展歷程 [{{\"id\": 代號, \"w\": 該篇的貢獻（十六字以內）}}] 二到五篇，由早到晚}}\n"  # i18n-ok 提示詞
    "id 只能填名單中的代號；verdict、why、same、diff 裡提到論文時寫它的簡稱和年份（例如「RepVGG（2021）」），不要寫代號。標題相似但摘要顯示做法不同者，不可視為相同。資料不足以判斷時，說明名單中未見相同做法，不可宣稱為首創。\n" + aistream.STYLE + "\n\n"  # i18n-ok 提示詞
)
FIELD = (
    "以《{title}》（{year}）為起點，整理所屬研究領域的發展脈絡，用{lang}。以下是它的參考文獻、引用它的論文與相關論文（代號、年份、被引用次數、標題、摘要開頭）。輸出：\n"  # i18n-ok 提示詞
    "{{\"q\": 這個領域的核心問題（三十字以內，直述句）,\n"  # i18n-ok 提示詞
    " \"lines\": 三到五個研究方向 [{{\"n\": 方向名稱（十字以內，使用領域慣用術語）, \"s\": 這一派怎麼做、好處和代價（六十字以內）, \"st\": [{{\"id\": 代號, \"w\": 該篇的主要進展（十六字以內）}}] 三到七篇，由早到晚}}]，同一篇可同時屬於兩個方向,\n"  # i18n-ok 提示詞
    " \"here\": 《{title}》所屬的方向（從 0 起算，最多兩個） [數字], \"w\": 本篇在這個方向上多做了什麼（三十字以內）,\n"  # i18n-ok 提示詞
    " \"path\": 建議閱讀順序 [{{\"id\": 代號, \"why\": 為什麼先讀這篇（三十字以內）}}] 四到六篇，由基礎到進階,\n"  # i18n-ok 提示詞
    " \"open\": 待解問題 [三十字以內，直述句] 最多三個}}\n"  # i18n-ok 提示詞
    "只能使用名單中的代號，不可自行加入論文；排除與此領域無關的項目（資料集、工具、其他主題）。\n" + aistream.STYLE + "\n\n"  # i18n-ok 提示詞
)


# ---------- 存取 ----------
def load(ws: Workspace) -> dict:
    d = read_json(ws.root / "xray.json", {})
    return d if isinstance(d, dict) else {}


def _save(ws: Workspace, what: str, data: dict) -> dict:
    with dir_lock(paths.lock_dir(ws.root)):
        d = load(ws)
        d[what] = data
        write_json_atomic(ws.root / "xray.json", d)
    return data


def _s(v, n: int, fix=lambda s: s) -> str:
    return fix(re.sub(r"\s+", " ", v).strip()[:n]) if isinstance(v, str) else ""


def _num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return v
    m = re.search(r"-?\d+(?:\.\d+)?", str(v or "").replace(",", ""))
    return float(m.group(0)) if m else None


def _ctx(ws: Workspace | None):
    meta = ((ws.load("paper") or {}).get("meta") or {}) if ws else {"target": config.load().get("target")}
    code = langs.reply_code(meta)
    zh = tw.is_tw(code)
    return meta, code, (tw.to_tw if zh else (lambda s: s)), (lambda t: localize(t if zh else tw.to_cn(t), code))


# ---------- 它到底在做什麼 ----------
def parse_see(text: str, pages: int, fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict) or not _s(g.get("one"), 200):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))

    def rows(v, keys: dict, most: int) -> list[dict]:
        out = []
        for r in v if isinstance(v, list) else []:
            if isinstance(r, dict) and _s(r.get("t"), 60):
                x = {k: _s(r.get(k), n, fix) for k, n in keys.items()}
                if isinstance(r.get("p"), int) and 1 <= r["p"] <= pages:
                    x["p"] = r["p"]
                if r.get("new") is True:
                    x["new"] = True
                out.append({k: v for k, v in x.items() if v != ""})
        return out[:most]
    got = []
    for r in g.get("got") or []:
        a, b = (_num(r.get("from")), _num(r.get("to"))) if isinstance(r, dict) else (None, None)
        if a is None or b is None or not _s(r.get("t"), 60):
            continue
        got.append({"t": _s(r["t"], 40, fix), "from": a, "to": b, "unit": _s(r.get("unit"), 10), "up": r.get("up") is not False, **({"p": r["p"]} if isinstance(r.get("p"), int) and 1 <= r["p"] <= pages else {})})
    beats = rows(g.get("beats"), {"t": 16, "s": 90}, 8)
    beats = sorted((b for b in beats if b.get("p")), key=lambda b: b["p"])
    return {**{k: _s(g.get(k), n, fix) for k, n in (("one", 120), ("stuck", 120), ("key", 200))}, "old": rows(g.get("old"), {"t": 24, "s": 80}, 6), "now": rows(g.get("now"), {"t": 24, "s": 80}, 7),
            "got": got[:3], "cost": [_s(c, 90, fix) for c in g.get("cost") or [] if _s(c, 90)][:3], "beats": beats}


def _source(ws: Workspace, budget: int) -> str:
    full = docmap.full_text(ws, budget)
    brief = preread.text(ws, 6000)
    return (("之前讀完整份寫的筆記：\n" + brief + "\n\n") if brief else "") + "內文（按頁）：\n" + full  # i18n-ok 提示詞


def _readable(ws: Workspace) -> None:
    """掃描的、只有圖的文件抽不到字：先講清楚。不擋的話 AI 只看得到標題，會照標題編一整份出來，還存起來。"""
    if sum(len(t) for t in docmap.page_texts(ws)) < 400:
        raise ValueError(tr("無法擷取這份文件的文字"))


def see(lib, ws: Workspace, body: dict, cancel, send) -> dict:
    _readable(ws)
    meta, _code, fix, say = _ctx(ws)
    ecfg, m = aistream.engine(body.get("model"), "medium")
    send({"model": chat_models.label(m), "step": "read"})
    ask = SEE.format(noun=kinds.noun(kinds.of(meta)), title=meta.get("title_en") or meta.get("title_zh") or "", lang=langs.reply_lang(meta)) + "\n" + _source(ws, 46000)
    got = parse_see(aistream.ask(ecfg, say(ask), ws.root, cancel, say(SYSTEM)), len(docmap.page_texts(ws)), fix)
    return {**got, "at": now_iso(), "model": chat_models.label(m)}


# ---------- 有沒有人做過 ----------
def parse_claims(text: str, fix) -> list[dict]:
    g = aijson.first(text, "{[")
    rows = g.get("claims") if isinstance(g, dict) else g
    out = []
    for r in rows if isinstance(rows, list) else []:
        qs = [re.sub(r"[^\w\s\-]", " ", q).strip()[:90] for q in (r.get("q") if isinstance(r, dict) and isinstance(r.get("q"), list) else []) if isinstance(q, str) and q.strip()]
        if isinstance(r, dict) and _s(r.get("c"), 200) and qs:
            out.append({"c": _s(r["c"], 120, fix), "q": qs[:3]})
    if not out:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    return out[:4]


_ax_lock, _ax_last = threading.Lock(), [0.0]


def _arxiv(queries: list[str], before: str = "") -> list[dict]:
    """拿幾組字去 arXiv 查（它要求三秒最多一次，所以兩三組併成一次問）。節點的代號是 A＋arXiv 編號。"""
    from . import radar
    out, seen = [], set()
    span = f" AND submittedDate:[199001010000 TO {before.replace('-', '')}2359]" if before else ""
    for k in range(0, min(len(queries), 8), 2):
        parts = []
        for q in queries[k:k + 2]:
            ws = [w for w in dict.fromkeys(re.findall(r"[A-Za-z][A-Za-z0-9\-]{2,}", q)) if w.lower() not in radar.STOP] or re.findall(r"[A-Za-z]{3,}", q)
            if ws:
                parts.append("(" + " AND ".join(f"all:{w}" for w in ws[:4]) + ")")
        if not parts:
            continue
        with _ax_lock:
            time.sleep(max(0.0, 3.1 - (time.time() - _ax_last[0])))
            _ax_last[0] = time.time()
            try:
                xml, _, _ = sources._get(f"{radar.API}?{urllib.parse.urlencode({'search_query': '(' + ' OR '.join(parts) + ')' + span, 'sortBy': 'relevance', 'max_results': 22})}", "application/atom+xml", 30, 6_000_000)
                got = radar.parse(xml)
            except Exception as e:  # noqa: BLE001
                log.info("查有沒有人做過：arXiv 沒回來 %s", e)  # i18n-ok 記錄
                continue
        for p in got:
            if p["id"] not in seen:
                seen.add(p["id"])
                out.append({"id": "A" + p["id"], "t": p["t"], "y": int(p["at"][:4]) if p["at"][:4].isdigit() else None, "c": 0, "a": p["a"][:3] + (["…"] if p["na"] > 3 else []), "v": "arXiv", "arxiv": p["id"], "abs": p["abs"][:1800]})
    return out


def search(queries: list[str], before: str = "") -> list[dict]:
    """拿幾組字去查；before（YYYY-MM-DD）：只要比它早的。先問 OpenAlex；它在限流、或查到的太少，就（再）問 arXiv。每組交錯排，同一篇只留一個。"""
    before = before if re.fullmatch(r"\d{4}-\d{2}-\d{2}", before or "") else ""
    f = f"&filter=to_publication_date:{before}" if before else ""

    def one(q):
        d = sources._json(f"{starmap.OA}?search={urllib.parse.quote(q)}{f}&per-page=14&select={starmap.FIELDS}")
        return [n for n in (starmap.node(w) for w in d.get("results") or []) if n and n.get("abs")]
    got: list = []
    for q in queries:  # 一組一組來：問太快整批會被擋
        try:
            got.append(one(q))
        except sources.SourceError as e:
            log.info("查有沒有人做過：OpenAlex 沒給 %s %s", q, str(e)[-80:])  # i18n-ok 記錄
            break
    found = sum(len(g) for g in got)
    ax = _arxiv(queries, before) if len(got) < len(queries) or found < 16 else []
    if not found and not ax:
        raise ValueError(tr("無法連線到學術資料庫，請稍後再試"))
    lanes, out, seen = [*got, ax[::2], ax[1::2]], [], set()
    for k in range(max((len(x) for x in lanes), default=0)):
        for lane in lanes:
            if k < len(lane) and starmap.norm(lane[k]["t"]) not in seen:
                seen.add(starmap.norm(lane[k]["t"]))
                out.append(lane[k])
    return out


def _rows(nodes: list[dict], n: int) -> str:
    return "\n".join(f"{x['id']}｜{x.get('y') or '?'}｜{x['t']}｜{(x.get('abs') or '')[:n]}" for x in nodes)  # i18n-ok 標點


def _named(s: str, pool: dict) -> str:
    """文字裡漏出來的資料庫代號（W3167976421）換成看得懂的名字：冒號前面的簡稱，沒有就用標題前幾個字，加上年份。"""
    def name(m):
        n = pool.get(m.group(1))
        if not n:
            return ""
        head = re.split(r"[:：]\s", n.get("t") or "", maxsplit=1)[0]  # i18n-ok 標點
        head = head if len(head) <= 28 else " ".join(head.split()[:5])
        return f"{head}（{n['y']}）" if n.get("y") else head  # i18n-ok 標點
    s = re.sub(r"\b(W\d{6,})\b(?:\s*[（(]\d{4}[)）])?", name, s)  # i18n-ok 標點
    return re.sub(r"（(?:、|,|\s)*）", "", s).strip()  # i18n-ok 標點


def parse_judge(text: str, claims: list[dict], pool: dict[str, dict], fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict) or not isinstance(g.get("claims"), list):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    out, used = [], {}
    for c, r in zip(claims, g["claims"]):
        r = r if isinstance(r, dict) else {}
        near = []
        for x in r.get("near") or []:
            if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in near}:
                near.append({"id": x["id"], "same": _s(x.get("same"), 70, fix), "diff": _s(x.get("diff"), 70, fix)})
                used[x["id"]] = pool[x["id"]]
        lv = r.get("lv") if r.get("lv") in ("new", "part", "known") else "part"
        out.append({"c": c["c"], "q": c["q"], "lv": "new" if lv == "known" and not near else lv, "why": _s(r.get("why"), 200, fix), "near": near[:3]})  # 說有人做過卻指不出哪一篇：不算
    line = []
    for x in g.get("line") or []:
        if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in line}:
            line.append({"id": x["id"], "w": _s(x.get("w"), 50, fix)})
            used[x["id"]] = pool[x["id"]]
    line.sort(key=lambda x: pool[x["id"]].get("y") or 0)
    for c in out:
        c["why"] = _named(c["why"], pool)
    return {"verdict": _named(_s(g.get("verdict"), 220, fix), pool), "claims": out, "line": line[:5], "works": used, "n": len(pool)}


def _slim(n: dict) -> dict:
    return {**{k: v for k, v in n.items() if k != "lib"}, "abs": (n.get("abs") or "")[:900]}


def _itself(meta: dict, center: dict):
    """資料庫裡的這一篇自己。只看代號不夠：預印本和正式版各有一筆、OpenAlex 忙線改查 arXiv 時代號也不同，
    那樣會把論文自己當成「更早就有人做過」的證據。代號、arXiv 編號、標題有一個相同就是它。"""
    num = lambda s: re.sub(r"v\d+$", "", str(s or "")).lower()  # noqa: E731
    ax = sources.ARXIV_RE.search(str(meta.get("arxiv") or ""))
    nums = {x for x in (num(ax.group(1)) if ax else "", num(center.get("arxiv"))) if x}
    names = {n for n in (starmap.norm(t) for t in (meta.get("title_en"), meta.get("title_zh"), center.get("t"))) if len(n) > 11}
    return lambda n: n.get("id") == center.get("id") or num(n.get("arxiv")) in nums or num(str(n.get("id"))[1:]) in nums or starmap.norm(n.get("t")) in names


def _compare(what: str, claims_from: str, before: str, me, extra: list[dict], ecfg, m, cwd, fix, say, lang, cancel, send) -> dict:
    send({"model": chat_models.label(m), "step": "claims"})
    claims = parse_claims(aistream.ask(ecfg, say(CLAIMS.format(what=what, lang=lang) + claims_from), cwd, cancel, say(SYSTEM)), fix)
    send({"step": "search", "claims": [c["c"] for c in claims], "q": [q for c in claims for q in c["q"]]})
    hits = search([q for c in claims for q in c["q"]], before)
    nodes, seen = [], set()
    for n in hits[:34] + sorted(extra, key=lambda x: -x["c"])[:14]:
        if n["id"] not in seen and n.get("abs") and not (me and me(n)):
            seen.add(n["id"])
            nodes.append(n)
    if not nodes:
        raise ValueError(tr("找不到相關論文"))
    send({"step": "judge", "n": len(nodes)})
    ask = JUDGE.format(what=what, lang=lang) + "它的點子：\n" + "\n".join(f"{i + 1}. {c['c']}" for i, c in enumerate(claims)) + "\n\n查到的論文：\n" + _rows(nodes, 620)  # i18n-ok 提示詞
    pool = {n["id"]: _slim(n) for n in nodes}
    return {**parse_judge(aistream.ask(ecfg, say(ask), cwd, cancel, say(SYSTEM)), claims, pool, fix), "at": now_iso(), "model": chat_models.label(m)}


def new(lib, ws: Workspace, body: dict, cancel, send) -> dict:
    _readable(ws)
    meta, _code, fix, say = _ctx(ws)
    lang = langs.reply_lang(meta)
    ecfg, m = aistream.engine(body.get("model"), "medium")
    around, date = {}, ""
    try:
        around = starmap.stars(lib, ws)
        w = around["center"]
        date = str(meta.get("date") or "")[:10] if re.match(r"\d{4}-\d{2}-\d{2}", str(meta.get("date") or "")) else (f"{w['y']}-12-31" if w.get("y") else "")
    except ValueError as e:  # 資料庫還沒收錄這一篇：照樣可以查別人
        log.info("查有沒有人做過：星圖沒有這一篇 %s", e)  # i18n-ok 記錄
    ax = sources.ARXIV_RE.search(str(meta.get("arxiv") or ""))
    if ax and re.match(r"\d{4}\.", ax.group(1)):  # arXiv 編號就是第一次放上去的年月，比期刊的日期準
        date = f"20{ax.group(1)[:2]}-{ax.group(1)[2:4]}-28"
    what = f"{kinds.noun(kinds.of(meta))}《{meta.get('title_en') or meta.get('title_zh') or ''}》的內容"  # i18n-ok 提示詞
    src = "\n\n".join(filter(None, [preread.text(ws, 5000), docmap.full_text(ws, 16000)]))
    return _compare(what, src, date, _itself(meta, around.get("center") or {}), around.get("refs") or [], ecfg, m, ws.root, fix, say, lang, cancel, send)


# ---------- 整個領域 ----------
def parse_field(text: str, pool: dict[str, dict], fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    lines, used = [], {}
    for ln in g.get("lines") or []:
        st = []
        for x in (ln.get("st") if isinstance(ln, dict) else None) or []:
            if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in st}:
                st.append({"id": x["id"], "w": _s(x.get("w"), 50, fix)})
        if len(st) >= 2 and _s(ln.get("n"), 40):
            st.sort(key=lambda x: (pool[x["id"]].get("y") or 0, -(pool[x["id"]].get("c") or 0)))
            lines.append({"n": _s(ln["n"], 24, fix), "s": _s(ln.get("s"), 120, fix), "st": st[:7]})
            used.update({x["id"]: pool[x["id"]] for x in st[:7]})
    if len(lines) < 2:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    lines = lines[:5]
    path = []
    for x in g.get("path") or []:
        if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in path}:
            path.append({"id": x["id"], "why": _s(x.get("why"), 70, fix)})
            used[x["id"]] = pool[x["id"]]
    here = [i for i in (g.get("here") if isinstance(g.get("here"), list) else [g.get("here")]) if isinstance(i, int) and 0 <= i < len(lines)][:2]
    return {"q": _s(g.get("q"), 90, fix), "lines": lines, "here": here or [0], "w": _s(g.get("w"), 60, fix), "path": path[:6], "open": [_s(x, 90, fix) for x in g.get("open") or [] if _s(x, 90)][:3], "works": used}


def field(lib, ws: Workspace, body: dict, cancel, send) -> dict:
    meta, _code, fix, say = _ctx(ws)
    ecfg, m = aistream.engine(body.get("model"), "medium")
    send({"model": chat_models.label(m), "step": "stars"})
    title = meta.get("title_en") or meta.get("title_zh") or ""
    try:
        d = starmap.stars(lib, ws)
    except ValueError as e:  # 資料庫還沒收錄這一篇（剛放上 arXiv 的）：改用標題和摘要裡的說法去查相近的
        from . import radar
        mine = {"t": title, "abs": meta.get("abstract_en") or docmap.page_texts(ws)[0][:1800]}
        qs = [" ".join(dict.fromkeys(radar.words(title)))[:80], *radar.suggest([{**mine, "t": f"{title} {title}"}], 3)]
        near = search([q for q in qs if len(q) > 6])
        if len(near) < 6:
            raise ValueError(str(e)) from e
        d = {"center": {"id": "me", "t": title, "y": int(str(meta.get("year"))[:4]) if str(meta.get("year") or "")[:4].isdigit() else None, "c": 0, "abs": mine["abs"]}, "refs": near[:60], "cites": [], "near": []}
    refs = d["refs"]
    late = sorted(refs, key=lambda n: -(n.get("y") or 0))[:22]  # 只看被引用最多的會漏掉最近的
    nodes, seen = [], {d["center"]["id"]}
    for n in refs[:40] + late + d["cites"][:26] + d["near"]:
        if n["id"] not in seen:
            seen.add(n["id"])
            nodes.append(n)
    if len(nodes) < 6:
        raise ValueError(tr("相關論文太少，無法建立脈絡圖"))
    send({"step": "lines", "n": len(nodes)})
    ask = FIELD.format(title=title, year=d["center"].get("y") or meta.get("year") or "", lang=langs.reply_lang(meta)) + f"《{title}》的摘要：{(d['center'].get('abs') or meta.get('abstract_en') or '')[:1200]}\n\n名單：\n" + "\n".join(f"{x['id']}｜{x.get('y') or '?'}｜{x['c']}｜{x['t'][:150]}｜{(x.get('abs') or '')[:230]}" for x in nodes)  # i18n-ok 提示詞
    got = parse_field(aistream.ask(ecfg, say(ask), ws.root, cancel, say(SYSTEM)), {n["id"]: _slim(n) for n in nodes}, fix)
    return {**got, "me": {k: d["center"].get(k) for k in ("id", "t", "y", "c")}, "at": now_iso(), "model": chat_models.label(m)}


def mark(lib, data: dict) -> dict:
    """文獻庫裡已經有的論文標出來（works 裡的每一篇）。"""
    works = {k: dict(v) for k, v in (data.get("works") or {}).items()}
    if works:
        idx = starmap.library_index(lib)
        for x in works.values():
            hit = idx.get(str(x.get("arxiv") or "").lower()) or idx.get(str(x.get("doi") or "").lower()) or idx.get(starmap.norm(x.get("t")))
            if hit:
                x["lib"] = hit
    return {**data, "works": works} if works else data


def view(lib, ws: Workspace) -> dict:
    d = load(ws)
    return {k: mark(lib, d[k]) for k in WHATS if isinstance(d.get(k), dict)}


def handle(handler, lib, ws: Workspace, what: str, body: dict) -> None:
    if what not in WHATS:
        raise ValueError(tr("不認得的種類"))

    def work(cancel, send):
        have = load(ws).get(what)
        if have and not body.get("redo"):
            return send({"done": True, "data": mark(lib, have)})
        got = {"see": see, "new": new, "field": field}[what](lib, ws, body, cancel, send)
        if not cancel.is_set():
            send({"done": True, "data": mark(lib, _save(ws, what, got))})
    aistream.serve(handler, work, "xray " + what)


# ---------- 自己的點子 ----------
def ideas(root: Path) -> list[dict]:
    d = read_json(Path(root) / "_ideas.json", {})
    return [x for x in (d.get("items") if isinstance(d, dict) else None) or [] if isinstance(x, dict) and x.get("id")]


def _ideas(root: Path, change) -> list[dict]:
    with dir_lock(paths.lib_lock(root)):
        items = change(ideas(root))[:60]
        write_json_atomic(Path(root) / "_ideas.json", {"items": items})
    return items


def idea(handler, lib, body: dict) -> None:
    if body.get("op") == "delete":
        return handler._json(200, {"items": _ideas(lib.root, lambda xs: [x for x in xs if x["id"] != body.get("id")])})
    text = str(body.get("text") or "").strip()[:3000]
    if len(text) < 8:
        raise ValueError(tr("內容太短，請補充主題與方法"))

    def work(cancel, send):
        meta, _code, fix, say = _ctx(None)
        ecfg, m = aistream.engine(body.get("model"), "medium")
        got = _compare("一個還沒做的研究點子", "點子：\n" + text, "", None, [], ecfg, m, lib.root, fix, say, langs.reply_lang(meta), cancel, send)  # i18n-ok 提示詞
        if cancel.is_set():
            return
        it = {"id": uuid.uuid4().hex[:10], "text": text, "at": now_iso(), "got": got}
        _ideas(lib.root, lambda xs: [it, *xs])
        send({"done": True, "data": {**it, "got": mark(lib, got)}})
    aistream.serve(handler, work, "idea")


