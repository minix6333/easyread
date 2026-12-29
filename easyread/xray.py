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
SYSTEM = "你是很會把論文講清楚的研究者：只根據給你的內容，不誇大、不客套，只輸出要求的 JSON，不要別的文字、不要程式碼區塊。"  # i18n-ok 提示詞
SEE = (
    "讀者想用一分鐘看懂{noun}《{title}》到底在做什麼。用{lang}，講給聰明但不是這一行的人聽：用日常的字，第一次出現的術語要順便說它是什麼。輸出：\n"  # i18n-ok 提示詞
    "{{\"one\": 一句話說它做了什麼（四十字以內，寫清楚：給它什麼、它吐出什麼、好在哪；不要寫「提出一個新框架」這種空話）,\n"  # i18n-ok 提示詞
    " \"like\": 像生活裡的什麼（四十字以內，一個具體的比喻，要抓到關鍵的那個改動）,\n"  # i18n-ok 提示詞
    " \"stuck\": 以前的做法卡在哪（四十字以內）,\n"  # i18n-ok 提示詞
    " \"old\": 以前的做法拆成三到五步 [{{\"t\": 步驟名（八字以內）, \"s\": 這一步做什麼（二十五字以內）}}],\n"  # i18n-ok 提示詞
    " \"now\": 這篇的做法拆成三到六步 [{{\"t\", \"s\", \"new\": 這一步是不是這篇新加或換掉的（true／false）, \"p\": 講這一步的頁碼}}]——和以前一樣的步驟，名字要寫得和 old 裡一模一樣，讀者才看得出換了哪裡；新的一到三步,\n"  # i18n-ok 提示詞
    " \"key\": 最關鍵的那個改動、為什麼這樣就有用（七十字以內）,\n"  # i18n-ok 提示詞
    " \"got\": 換來什麼 [{{\"t\": 比什麼（十四字以內）, \"from\": 之前最好的數字, \"to\": 這篇的數字, \"unit\": 單位, \"up\": 越大越好就 true, \"p\": 頁碼}}] 最多三個，數字照抄內文，沒有數字就給空的,\n"  # i18n-ok 提示詞
    " \"cost\": 代價、限制、沒解決的 [三十字以內] 最多三個,\n"  # i18n-ok 提示詞
    " \"beats\": 整篇的故事線 [{{\"t\": 這一段在幹嘛（六字以內，例如「問題」「以前的路」「關鍵想法」「怎麼做」「證據」「限制」）, \"s\": 一句話（三十字以內）, \"p\": 從第幾頁開始}}] 五到七段，照頁碼}}\n"  # i18n-ok 提示詞
)
CLAIMS = (
    "下面是{what}。挑出它主張的二到四個貢獻或新點子（真的有內容的，不是「做了實驗」），每一個想兩到三組英文搜尋字，用來找「比它早、想法一樣或很像」的論文。\n"  # i18n-ok 提示詞
    "輸出 {{\"claims\": [{{\"c\": 用{lang}說這個點子（四十字以內，說清楚做法，不要用它自己取的名字）, \"q\": [三到七個英文字的搜尋字，用領域裡通用的說法，不要用它自己取的名字]}}]}}\n\n"  # i18n-ok 提示詞
)
JUDGE = (
    "{what}主張了下面幾個點子。旁邊是從學術資料庫查到、比它早的論文（代號、年份、標題、摘要）。一項一項比：以前有沒有人做過一樣的事？用{lang}。\n"  # i18n-ok 提示詞
    "輸出 {{\"verdict\": 一句話結論（五十字以內：哪裡真的新、哪裡其實已經有人做過）, \"claims\": [照順序，每一個 {{\"lv\": \"new\"（查到的都沒有這樣做）、\"part\"（有人做過一部分）或 \"known\"（已經有人做過幾乎一樣的）, "  # i18n-ok 提示詞
    "\"why\": 為什麼這樣判斷（六十字以內，要講到具體的做法）, \"near\": 最像的一到三篇 [{{\"id\": 代號, \"same\": 哪裡一樣（二十五字以內）, \"diff\": 哪裡不一樣（二十五字以內）}}]}}], "  # i18n-ok 提示詞
    "\"line\": 這個點子一路怎麼長出來的 [{{\"id\": 代號, \"w\": 那一篇多走了哪一步（十六字以內）}}] 二到五篇，由早到晚}}\n"  # i18n-ok 提示詞
    "只能用名單裡的代號。看標題像、但摘要看得出做法不同的，不要說一樣。資料不夠判斷就說查到的裡面沒看到，不要說「第一個」。\n\n"  # i18n-ok 提示詞
)
FIELD = (
    "讀者剛讀到《{title}》（{year}），想從這一篇弄清楚整個領域。下面是它引用的、引用它的、內容相近的論文（代號、年份、被引用次數、標題、摘要開頭）。用{lang}畫出這個領域的路線圖：\n"  # i18n-ok 提示詞
    "{{\"q\": 這個領域一直在解的那個問題（三十字以內，白話）,\n"  # i18n-ok 提示詞
    " \"lines\": 三到五條路線，每一條是一種「解這個問題的想法」 [{{\"n\": 路線名（十字以內）, \"s\": 這條路的想法是什麼、強在哪弱在哪（四十五字以內）, \"st\": [{{\"id\": 代號, \"w\": 這一站做到什麼（十六字以內，說進步在哪）}}] 三到七站，由早到晚}}]，同一篇可以同時在兩條線上（轉乘站）,\n"  # i18n-ok 提示詞
    " \"here\": 《{title}》接在第幾條線上（從 0 數，可以兩條） [數字], \"w\": 它帶來什麼（二十字以內）,\n"  # i18n-ok 提示詞
    " \"path\": 想弄懂這個領域該照什麼順序讀 [{{\"id\": 代號, \"why\": 為什麼先讀它（二十四字以內）}}] 四到六篇，從最該先懂的開始,\n"  # i18n-ok 提示詞
    " \"open\": 還沒解決的問題 [三十字以內] 最多三個}}\n"  # i18n-ok 提示詞
    "只能用名單裡的代號，不要自己加論文。和這個領域無關的（資料集、工具、別的主題）不要放。\n\n"  # i18n-ok 提示詞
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
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))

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
    return {**{k: _s(g.get(k), n, fix) for k, n in (("one", 120), ("like", 120), ("stuck", 120), ("key", 200))}, "old": rows(g.get("old"), {"t": 24, "s": 80}, 6), "now": rows(g.get("now"), {"t": 24, "s": 80}, 7),
            "got": got[:3], "cost": [_s(c, 90, fix) for c in g.get("cost") or [] if _s(c, 90)][:3], "beats": beats}


def _source(ws: Workspace, budget: int) -> str:
    full = docmap.full_text(ws, budget)
    brief = preread.text(ws, 6000)
    return (("之前讀完整份寫的筆記：\n" + brief + "\n\n") if brief else "") + "內文（按頁）：\n" + full  # i18n-ok 提示詞


def see(lib, ws: Workspace, body: dict, cancel, send) -> dict:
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
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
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
        raise ValueError(tr("連不上學術資料庫，等一下再試"))
    lanes, out, seen = [*got, ax[::2], ax[1::2]], [], set()
    for k in range(max((len(x) for x in lanes), default=0)):
        for lane in lanes:
            if k < len(lane) and starmap.norm(lane[k]["t"]) not in seen:
                seen.add(starmap.norm(lane[k]["t"]))
                out.append(lane[k])
    return out


def _rows(nodes: list[dict], n: int) -> str:
    return "\n".join(f"{x['id']}｜{x.get('y') or '?'}｜{x['t']}｜{(x.get('abs') or '')[:n]}" for x in nodes)  # i18n-ok 標點


def parse_judge(text: str, claims: list[dict], pool: dict[str, dict], fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict) or not isinstance(g.get("claims"), list):
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
    out, used = [], {}
    for c, r in zip(claims, g["claims"]):
        r = r if isinstance(r, dict) else {}
        near = []
        for x in r.get("near") or []:
            if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in near}:
                near.append({"id": x["id"], "same": _s(x.get("same"), 70, fix), "diff": _s(x.get("diff"), 70, fix)})
                used[x["id"]] = pool[x["id"]]
        lv = r.get("lv") if r.get("lv") in ("new", "part", "known") else "part"
        out.append({"c": c["c"], "q": c["q"], "lv": "new" if lv == "known" and not near else lv, "why": _s(r.get("why"), 160, fix), "near": near[:3]})  # 說有人做過卻指不出哪一篇：不算
    line = []
    for x in g.get("line") or []:
        if isinstance(x, dict) and x.get("id") in pool and x["id"] not in {y["id"] for y in line}:
            line.append({"id": x["id"], "w": _s(x.get("w"), 50, fix)})
            used[x["id"]] = pool[x["id"]]
    line.sort(key=lambda x: pool[x["id"]].get("y") or 0)
    return {"verdict": _s(g.get("verdict"), 160, fix), "claims": out, "line": line[:5], "works": used, "n": len(pool)}


def _slim(n: dict) -> dict:
    return {**{k: v for k, v in n.items() if k != "lib"}, "abs": (n.get("abs") or "")[:900]}


def _compare(what: str, claims_from: str, before: str, me: str, extra: list[dict], ecfg, m, cwd, fix, say, lang, cancel, send) -> dict:
    send({"model": chat_models.label(m), "step": "claims"})
    claims = parse_claims(aistream.ask(ecfg, say(CLAIMS.format(what=what, lang=lang) + claims_from), cwd, cancel, say(SYSTEM)), fix)
    send({"step": "search", "claims": [c["c"] for c in claims], "q": [q for c in claims for q in c["q"]]})
    hits = search([q for c in claims for q in c["q"]], before)
    nodes, seen = [], {me}
    for n in hits[:34] + sorted(extra, key=lambda x: -x["c"])[:14]:
        if n["id"] not in seen and n.get("abs"):
            seen.add(n["id"])
            nodes.append(n)
    if not nodes:
        raise ValueError(tr("學術資料庫裡沒查到相關的論文"))
    send({"step": "judge", "n": len(nodes)})
    ask = JUDGE.format(what=what, lang=lang) + "它的點子：\n" + "\n".join(f"{i + 1}. {c['c']}" for i, c in enumerate(claims)) + "\n\n查到的論文：\n" + _rows(nodes, 620)  # i18n-ok 提示詞
    pool = {n["id"]: _slim(n) for n in nodes}
    return {**parse_judge(aistream.ask(ecfg, say(ask), cwd, cancel, say(SYSTEM)), claims, pool, fix), "at": now_iso(), "model": chat_models.label(m)}


def new(lib, ws: Workspace, body: dict, cancel, send) -> dict:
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
    return _compare(what, src, date, (around.get("center") or {}).get("id") or "", around.get("refs") or [], ecfg, m, ws.root, fix, say, lang, cancel, send)


# ---------- 整個領域 ----------
def parse_field(text: str, pool: dict[str, dict], fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict):
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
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
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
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
        raise ValueError(tr("查得到的相關論文太少，畫不出路線圖"))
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
    with dir_lock(paths.lock_dir(Path(root))):
        items = change(ideas(root))[:60]
        write_json_atomic(Path(root) / "_ideas.json", {"items": items})
    return items


def idea(handler, lib, body: dict) -> None:
    if body.get("op") == "delete":
        return handler._json(200, {"items": _ideas(lib.root, lambda xs: [x for x in xs if x["id"] != body.get("id")])})
    text = str(body.get("text") or "").strip()[:3000]
    if len(text) < 8:
        raise ValueError(tr("再多寫幾個字：想做什麼、打算怎麼做"))

    def work(cancel, send):
        meta, _code, fix, say = _ctx(None)
        ecfg, m = aistream.engine(body.get("model"), "medium")
        got = _compare("一個還沒做的研究點子", "點子：\n" + text, "", "", [], ecfg, m, lib.root, fix, say, langs.reply_lang(meta), cancel, send)  # i18n-ok 提示詞
        if cancel.is_set():
            return
        it = {"id": uuid.uuid4().hex[:10], "text": text, "at": now_iso(), "got": got}
        _ideas(lib.root, lambda xs: [it, *xs])
        send({"done": True, "data": {**it, "got": mark(lib, got)}})
    aistream.serve(handler, work, "idea")


