"""AI 把整份讀過之後做成的三樣東西，都存在文件的資料夾裡（跟著雲端同步，另一台不用再做一次）：
- guide.json 逐頁導讀：{"v", "at", "model", "one": 整份一句話, "pre": [先備知識], "parts": [{"t", "a", "b", "s"}],
  "pages": [{"p", "t": 小標題, "s": 這頁在講什麼, "w": 和前後怎麼接, "k": 種類, "q": 讀完答得出來的問題, "m": 記住這句}]}
- skim.json 重點句：{"items": [{"id", "p", "k": 種類, "q": 原文一字不差的那一句, "w": 重要程度 1–3}]}——
  只看這些句子就抓得到整份在講什麼（Semantic Reader 的 Scim 那種用法）。句子一定要在那一頁真的找得到，找不到的丟掉，不會畫錯地方。
- gist.json 每段一句話（文章模式的「精簡檢視」）：{"items": {"段落 id": "這一段在說什麼"}}
- map.json 心智圖：{"root": {"t", "s", "p", "c": [同樣的…]}}；某一支可以再請 AI 往下展開（grow）。

長的文件切成幾段同時做（一次三段），做好一段就先給頁面看一段；中途停下來，做好的那幾頁留著，下次接著做沒做完的。
頁面收到的是一行一個 JSON：{"total"} → {"part": …} … → {"done": true, "data": 整份} 或 {"error"}。
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed

from . import aijson, aistream, chat, chat_models, chat_options, config, docmap, kinds, langs, paths, preread, tw
from .i18n import tr
from .log import log
from .prompts import localize
from .store import Workspace, dir_lock, now_iso, read_json, write_json_atomic

KINDS = ("guide", "skim", "map", "gist")
WORKERS = 3
CHUNK_CHARS, CHUNK_PAGES = 26000, 24
PAGE_KINDS = ("idea", "def", "method", "example", "result", "figure", "exercise", "admin")
FACETS = ("idea", "def", "how", "res", "eg", "care")
SYSTEM = "你在幫讀者讀懂一份文件：只根據給你的內容，只輸出要求的 JSON，不要別的文字、不要程式碼區塊。"  # i18n-ok 提示詞


def load(ws: Workspace, kind: str) -> dict:
    data = read_json(ws.root / f"{kind}.json", {}) if kind in KINDS else {}
    return data if isinstance(data, dict) else {}


def _save(ws: Workspace, kind: str, data: dict) -> None:
    with dir_lock(paths.lock_dir(ws.root)):
        write_json_atomic(ws.root / f"{kind}.json", data)


def forget(ws: Workspace, kind: str) -> dict:
    if kind in KINDS:
        (ws.root / f"{kind}.json").unlink(missing_ok=True)
    return {}


# ---------- 給 AI 的話 ----------
def _head(ws: Workspace) -> tuple[str, str, str]:
    meta = (ws.load("paper") or {}).get("meta") or {}
    return kinds.noun(kinds.of(meta)), langs.reply_lang(meta), meta.get("title_en") or meta.get("title_zh") or ""


def _finish(ws: Workspace, text: str) -> str:
    code = langs.reply_code((ws.load("paper") or {}).get("meta") or {})
    return localize(text if tw.is_tw(code) else tw.to_cn(text), code)


def _pages_text(texts: list[str], nums: list[int]) -> str:
    return "\n\n".join(f"[第 {n} 頁]\n{texts[n - 1].strip()[:6000] or '（這一頁抽不出文字，多半是圖）'}" for n in nums)  # i18n-ok 提示詞


GUIDE = (
    "為{noun}《{title}》的第 {a}–{b} 頁撰寫逐頁導讀，讀者是第一次接觸這個主題的研究生。每一頁都要有，欄位如下：\n"  # i18n-ok 提示詞
    "- p：頁碼（數字）\n"  # i18n-ok 規則、標點
    "- t：本頁重點，{lang}，16 個字以內（說明內容，不要只抄頁面標題）\n"  # i18n-ok 提示詞
    "- s：本頁在講什麼，兩到四句，像學長坐在旁邊解釋給你聽，淺顯但正確。公式需說明用途與各項意義；圖表需指出觀察位置與結論\n"  # i18n-ok 提示詞
    "- w：與前一頁的關係，一句話；封面、目錄、過場頁留空字串\n"  # i18n-ok 提示詞
    "- k：種類，只能是 idea（觀念）、def（定義）、method（方法、推導）、example（例子）、result（結果、數據）、figure（主要是圖表）、exercise（練習、討論題）、admin（封面、目錄、行政）\n"  # i18n-ok 提示詞
    "- q：讀完本頁應能說明的內容，寫成直述的要求，例如「說明梯度下降收斂的條件」（著重理解，不考記憶）；admin 頁留空字串\n"  # i18n-ok 提示詞
    "- m：看完要記得的一件事，一個完整的句子，36 個字以內；admin 頁留空字串\n"  # i18n-ok 提示詞
    "不要用「本頁介紹」「作者指出」開頭；數字、符號依原文；行內公式寫 $TeX$。\n" + aistream.STYLE + "\n"  # i18n-ok 提示詞
    '只輸出一個 JSON 陣列：[{{"p": 3, "t": "…", "s": "…", "w": "…", "k": "idea", "q": "…", "m": "…"}}]\n\n'  # i18n-ok 提示詞
)
WHOLE = (
    "整理{noun}《{title}》的整體內容（{lang}）：\n"  # i18n-ok 提示詞
    "- one：這份文件在做什麼，一到兩句，65 個字以內；先說要解決的事，再說怎麼做，不用文件自訂的縮寫\n"  # i18n-ok 提示詞
    "- pre：閱讀前需具備的知識，2 到 5 項，每項 12 個字以內\n"  # i18n-ok 提示詞
    "- parts：全文分成幾個部分（3 到 9 個，頁碼連續並涵蓋第 1 頁到第 {n} 頁）：t 名稱（10 個字以內）、a 起始頁、b 結束頁、s 這一部分講了什麼（一到兩句，80 個字以內）\n"  # i18n-ok 提示詞
    + aistream.STYLE + "\n"
    '只輸出一個 JSON 物件：{{"one": "…", "pre": ["…"], "parts": [{{"t": "…", "a": 1, "b": 6, "s": "…"}}]}}\n\n'  # i18n-ok 提示詞
)
SKIM = (
    "從{noun}《{title}》的第 {a}–{b} 頁挑出最重要的句子，讓讀者只看這些句子就能掌握全文重點。每一句給：\n"  # i18n-ok 提示詞
    "- p：頁碼\n"  # i18n-ok 提示詞
    "- q：原文的句子，一字不差照抄（用原文的語言，不要翻譯、不要改寫、不要自己接上下兩行沒有的字）。太長就抄最關鍵的那個子句，8 到 40 個英文字（或 12 到 70 個中文字）\n"  # i18n-ok 提示詞
    "- k：種類，只能是 idea（主張、重點）、def（定義）、how（方法、步驟）、res（結果、數字）、eg（例子）、care（限制、前提、容易誤解之處）\n"  # i18n-ok 提示詞
    "- w：重要程度，3 是全文最關鍵的（不超過四分之一）、2 是重要、1 是補充\n"  # i18n-ok 提示詞
    "平均一頁 0 到 3 句：封面、目錄、只有圖的頁不用挑；條列的投影片挑整條、不要挑標題。\n"  # i18n-ok 提示詞
    '只輸出一個 JSON 陣列：[{{"p": 3, "q": "…", "k": "idea", "w": 3}}]\n\n'  # i18n-ok 提示詞
)
MAP = (
    "將{noun}《{title}》整理成心智圖，呈現觀念之間的關聯（{lang}；術語可保留英文）。\n"  # i18n-ok 提示詞
    "- 最多四層：中心是全文主題，第一層 3 到 7 個主要分支，每個分支再有 2 到 5 個。整張 30 到 60 個節點\n"  # i18n-ok 提示詞
    "- 依觀念分類，不是依頁碼抄目錄；同一層的項目要屬於同一個層次\n"  # i18n-ok 提示詞
    "- 每個節點：t 名稱（12 個字以內），s 說明（32 個字以內，一個完整的句子），p 說明最完整的頁碼（數字），c 下層節點（沒有就不寫）\n"  # i18n-ok 提示詞
    + aistream.STYLE + "\n"
    '只輸出一個 JSON 物件：{{"t": "…", "s": "…", "c": [{{"t": "…", "s": "…", "p": 3, "c": [{{"t": "…", "s": "…", "p": 4}}]}}]}}\n\n'  # i18n-ok 提示詞
)
GROW = (
    "為{noun}《{title}》心智圖的節點「{node}」（位置：{path}）新增下層節點。"  # i18n-ok 提示詞
    "已有的下層節點：{have}。再給 3 到 6 個（不可重複，也不可屬於其他分支；{lang}），每個有 t、s、p。\n" + aistream.STYLE + "\n"  # i18n-ok 提示詞
    '只輸出一個 JSON 陣列：[{{"t": "…", "s": "…", "p": 3}}]\n\n'  # i18n-ok 提示詞
)


GIST = (
    "以下是{noun}《{title}》的段落，每段前面有編號。為每一段寫一句摘要，連續閱讀時能掌握全文脈絡。\n"  # i18n-ok 提示詞
    "- {lang}，每句 14 到 46 個字，直接說這一段講了什麼（主張、方法或結果），不要用「本段介紹」「作者指出」開頭\n"  # i18n-ok 提示詞
    "- 前後句子要連貫；數字、名稱依原文；行內公式寫 $TeX$\n" + aistream.STYLE + "\n"  # i18n-ok 提示詞
    '只輸出一個 JSON 物件，key 是編號：{{"p1-2": "…", "p1-3": "…"}}\n\n'  # i18n-ok 提示詞
)


def _paras(ws: Workspace) -> list[tuple[str, str]]:
    """文章裡要寫一句話的段落：[(id, 文字)]。太短的（一句話而已）不用。"""
    out = []
    for b in (ws.load("paper") or {}).get("blocks") or []:
        if b.get("type") == "para":
            t = str(b.get("zh") or b.get("en") or "")
        elif b.get("type") == "list":
            t = " / ".join(str(i.get("zh") or i.get("en") or "") for i in (b.get("items") or []) if isinstance(i, dict))
        else:
            continue
        if b.get("id") and len(t.strip()) > (60 if re.search(r"[\u3400-\u9fff]", t) else 160):
            out.append((str(b["id"]), t.strip()))
    return out


def _run_gist(ws, body, ecfg, label, fill, fix, cancel, send):
    paras, old = _paras(ws), {} if body.get("redo") else load(ws, "gist")
    if not paras:
        raise ValueError(tr("尚未產生文章內容"))
    items = dict(old.get("items") or {})
    want, groups, used = [p for p in paras if p[0] not in items], [], 0
    for pid, t in want:
        if not groups or used + len(t) > 14000 or len(groups[-1]) >= 30:
            groups.append([])
            used = 0
        groups[-1].append((pid, t))
        used += len(t)
    data = {"v": 1, "at": now_iso(), "model": label, "items": items}
    send({"total": len(groups), "model": label, "data": data})

    def one(g):
        ask = GIST.format(**fill) + "\n\n".join(f"[{pid}] {t[:2400]}" for pid, t in g)
        got = aijson.first(_ask(ws, ecfg, ask, cancel), "{") or {}
        ids = {pid for pid, _ in g}
        return {k: fix(_s(v, 160)) for k, v in got.items() if k in ids and _s(v, 5)} if isinstance(got, dict) else {}

    errors, done = [], 0
    with ThreadPoolExecutor(WORKERS, thread_name_prefix="insight") as pool:
        for f in as_completed([pool.submit(one, g) for g in groups]):
            done += 1
            try:
                got = f.result()
            except Exception as e:  # noqa: BLE001
                errors.append(str(e))
                send({"n": done, "failed": True})
                continue
            if cancel.is_set():
                return None
            items.update(got)
            _save(ws, "gist", data)
            send({"n": done, "part": {"gists": got}})
    if not items:
        raise ValueError(errors[0] if errors else tr("AI 回應格式不正確，請重試或更換模型"))
    return send({"done": True, "data": data, **({"error": errors[0], "partial": True} if errors else {})})


def chunks(texts: list[str], want: list[int]) -> list[list[int]]:
    """要做的頁切成幾段：連續、一段不超過 CHUNK_PAGES 頁也不超過 CHUNK_CHARS 字。"""
    out: list[list[int]] = []
    used = 0
    for n in want:
        size = min(6000, len(texts[n - 1])) + 20
        if not out or len(out[-1]) >= CHUNK_PAGES or used + size > CHUNK_CHARS or n != out[-1][-1] + 1:
            out.append([])
            used = 0
        out[-1].append(n)
        used += size
    return out


# ---------- 收 AI 回的東西 ----------
def _s(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def _page(v, total: int) -> int:
    try:
        n = int(re.sub(r"\D", "", str(v)) or 0)
    except (TypeError, ValueError):
        return 0
    return n if 1 <= n <= total else 0


def parse_guide(text: str, nums: list[int], fix) -> list[dict]:
    data, out = aijson.first(text, "[") or [], {}
    for raw in data if isinstance(data, list) else []:
        if not isinstance(raw, dict):
            continue
        p = _page(raw.get("p"), 99999)
        if p not in nums or p in out or not _s(raw.get("s"), 10):
            continue
        k = raw.get("k") if raw.get("k") in PAGE_KINDS else "idea"
        out[p] = {"p": p, "t": fix(_s(raw.get("t"), 60)), "s": fix(_s(raw.get("s"), 900)), "w": fix(_s(raw.get("w"), 300)), "k": k,
                  "q": "" if k == "admin" else fix(_s(raw.get("q"), 200)), "m": "" if k == "admin" else fix(_s(raw.get("m"), 160))}
    return [out[p] for p in sorted(out)]


def parse_whole(text: str, total: int, fix) -> dict:
    data = aijson.first(text, "{") or {}
    if not isinstance(data, dict):
        return {}
    parts, last = [], 0
    for raw in data.get("parts") or []:
        if not isinstance(raw, dict):
            continue
        a, b = _page(raw.get("a"), total) or last + 1, _page(raw.get("b"), total) or total
        a = max(a, last + 1)
        if a > total or not _s(raw.get("t"), 5):
            continue
        b = max(a, b)
        if parts and a > last + 1:  # 中間漏掉的頁併進前一部分：每一頁都要屬於某一部分
            parts[-1]["b"] = a - 1
        parts.append({"t": fix(_s(raw.get("t"), 40)), "a": a, "b": b, "s": fix(_s(raw.get("s"), 300))})
        last = b
    if parts:
        parts[0]["a"], parts[-1]["b"] = 1, total
    return {"one": fix(_s(data.get("one"), 160)), "pre": [fix(_s(x, 40)) for x in (data.get("pre") or [])[:6] if _s(x, 40)], "parts": parts[:12]}


def norm(s: str) -> str:
    """比對用：全形半形、連字（ﬁ）、大小寫、空白、連字號、軟斷字都不管（前端 insight.js 的 quoteAt 是同一套規則）。"""
    return re.sub(r"[\s\-‐‑‒–—\u00ad\u0002]+", "", unicodedata.normalize("NFKC", s or "")).lower()


def parse_skim(text: str, texts: list[str], nums: list[int]) -> list[dict]:
    data, out, seen = aijson.first(text, "[") or [], [], set()
    cache: dict[int, str] = {}

    def has(p: int, q: str) -> bool:
        if not 1 <= p <= len(texts):
            return False
        if p not in cache:
            cache[p] = norm(texts[p - 1])
        return q in cache[p]
    for raw in data if isinstance(data, list) else []:
        if not isinstance(raw, dict):
            continue
        q, p = _s(raw.get("q"), 600).strip("“”\"'「」"), _page(raw.get("p"), len(texts))  # i18n-ok 規則、標點
        n = norm(q)
        if len(n) < 6 or n in seen:
            continue
        spot = next((x for x in (p, p + 1, p - 1, *nums) if has(x, n)), 0)  # 頁碼差一頁很常見：前後找找
        if not spot or (len(n) < 90 and sum(has(x, n) for x in range(1, min(len(texts), 40) + 1)) > 2):  # 找不到，或每頁都有的頁首頁尾
            continue
        seen.add(n)
        try:
            w = max(1, min(3, int(raw.get("w") or 1)))
        except (TypeError, ValueError):
            w = 1
        out.append({"id": hashlib.sha1(f"{spot}|{n}".encode()).hexdigest()[:10], "p": spot, "k": raw.get("k") if raw.get("k") in FACETS else "idea", "q": q, "w": w})
    return out


def parse_node(raw, total: int, fix, depth: int = 0, left: list | None = None) -> dict | None:
    left = left if left is not None else [140]
    if not isinstance(raw, dict) or not _s(raw.get("t"), 5) or left[0] <= 0:
        return None
    left[0] -= 1
    node = {"t": fix(_s(raw.get("t"), 60))}
    if _s(raw.get("s"), 5):
        node["s"] = fix(_s(raw.get("s"), 160))
    p = _page(raw.get("p"), total)
    if p:
        node["p"] = p
    kids = [parse_node(c, total, fix, depth + 1, left) for c in (raw.get("c") or raw.get("children") or []) if depth < 5] if isinstance(raw.get("c") or raw.get("children"), list) else []
    kids = [k for k in kids if k]
    if kids:
        node["c"] = kids
    return node


# ---------- 做 ----------
def _engine(body: dict):
    ecfg, m = chat_models.engine_cfg(config.load(), body.get("model"))
    if ecfg.get("engine") in ("claude", "codex"):
        try:
            chat_options.apply(ecfg, {"reasoning_effort": "low"})
        except ValueError:
            pass
    return ecfg, m


def _ask(ws: Workspace, ecfg: dict, text: str, cancel) -> str:
    return "".join(chat.stream(ecfg, _finish(ws, text), ws.root, cancel, live={"tools": "", "system": _finish(ws, SYSTEM)}))


def _find(root: dict, path: list[str]) -> dict | None:
    node = root
    for t in path[1:]:
        node = next((c for c in node.get("c") or [] if c.get("t") == t), None)
        if node is None:
            return None
    return node


def run(ws: Workspace, kind: str, body: dict, cancel, send) -> None:
    """send(dict)：送一行給頁面。redo：整份重做；沒有就只做還沒做的頁。"""
    if kind not in KINDS:
        raise ValueError(tr("不認得的種類"))
    ecfg, m = _engine(body)
    noun, lang, title = _head(ws)
    meta = (ws.load("paper") or {}).get("meta") or {}
    zh = tw.is_tw(langs.reply_code(meta))
    fix = tw.to_tw if zh else (lambda s: s)
    texts = docmap.page_texts(ws)
    total = len(texts)
    if not total or not any(t.strip() for t in texts):
        raise ValueError(tr("無法擷取這份文件的文字"))
    fill = {"noun": noun, "lang": lang, "title": title}
    label = chat_models.label(m)
    if kind == "gist":
        return _run_gist(ws, body, ecfg, label, fill, fix, cancel, send)
    if kind == "map":
        return _run_map(ws, body, ecfg, label, fill, texts, fix, cancel, send)
    old = {} if body.get("redo") else load(ws, kind)
    have = {x["p"] for x in old.get("pages") or []} if kind == "guide" else set(old.get("read") or [])
    want = [n for n in range(1, total + 1) if n not in have]
    if kind == "guide":  # 沒有字的頁也要有一格（AI 會說這頁是圖）；重點句只看有字的頁
        jobs = [("whole", [])] if not old.get("one") else []
    else:
        want, jobs = [n for n in want if len(texts[n - 1].strip()) > 40], []
    near = body.get("page") if isinstance(body.get("page"), int) else 1
    jobs += [("part", c) for c in sorted(chunks(texts, want), key=lambda c: (abs((c[0] + c[-1]) / 2 - near)))]  # 讀者正在看的附近先做
    data = {"v": 1, "at": now_iso(), "model": label, **({"one": old.get("one", ""), "pre": old.get("pre", []), "parts": old.get("parts", []), "pages": list(old.get("pages") or [])} if kind == "guide"
            else {"items": list(old.get("items") or []), "read": sorted(have)})}
    send({"total": len(jobs), "model": label, "data": data})
    if not jobs:
        return send({"done": True, "data": data})
    brief = preread.text(ws, 7000)
    lock, errors = threading.Lock(), []

    def one(job):
        what, nums = job
        if cancel.is_set():
            return None
        if what == "whole":
            src = brief or docmap.outline(ws)[:16000] or "\n".join(f"[第 {i + 1} 頁] {t.strip()[:300]}" for i, t in enumerate(texts))[:16000]  # i18n-ok 提示詞
            return what, parse_whole(_ask(ws, ecfg, WHOLE.format(**fill, n=total) + src, cancel), total, fix)
        ask = (GUIDE if kind == "guide" else SKIM).format(**fill, a=nums[0], b=nums[-1])
        ctx = ("整份的筆記（知道這幾頁在整份裡的位置用）：\n" + brief[:3500] + "\n\n") if brief and len(chunks(texts, want)) > 1 else ""  # i18n-ok 提示詞
        got = _ask(ws, ecfg, ask + ctx + "內容：\n" + _pages_text(texts, nums), cancel)  # i18n-ok 提示詞
        return what, (parse_guide(got, nums, fix) if kind == "guide" else parse_skim(got, texts, nums)), nums

    with ThreadPoolExecutor(WORKERS, thread_name_prefix="insight") as pool:
        futures = [pool.submit(one, j) for j in jobs]
        done = 0
        for f in as_completed(futures):
            done += 1
            try:
                got = f.result()
            except Exception as e:  # noqa: BLE001  一段失敗，其他段照做；全部失敗才算失敗
                errors.append(str(e))
                log.warning("AI 導讀有一段沒做成 %s：%s", ws.id, str(e)[-300:])  # i18n-ok 記錄
                send({"n": done, "failed": True})
                continue
            if not got or cancel.is_set():
                continue
            with lock:
                if got[0] == "whole":
                    data.update({k: v for k, v in got[1].items() if v})
                    part = {k: data[k] for k in ("one", "pre", "parts")}
                elif kind == "guide":
                    data["pages"] = sorted([p for p in data["pages"] if p["p"] not in {x["p"] for x in got[1]}] + got[1], key=lambda x: x["p"])
                    part = {"pages": got[1]}
                else:
                    ids = {x["id"] for x in data["items"]}
                    data["items"] = sorted(data["items"] + [x for x in got[1] if x["id"] not in ids], key=lambda x: x["p"])
                    data["read"] = sorted(set(data["read"]) | set(got[2]))
                    part = {"items": got[1]}
                _save(ws, kind, data)
            send({"n": done, "part": part})
    if cancel.is_set():
        return
    if not (data.get("pages") or data.get("items")):
        raise ValueError(errors[0] if errors else tr("AI 回應格式不正確，請重試或更換模型"))
    send({"done": True, "data": data, **({"error": errors[0], "partial": True} if errors else {})})


def _run_map(ws, body, ecfg, label, fill, texts, fix, cancel, send):
    total, data = len(texts), load(ws, "map")
    path = [str(x)[:80] for x in body.get("path") or []][:8]
    if body.get("op") == "grow":
        node = _find(data.get("root") or {}, path) if path else None
        if node is None:
            raise ValueError(tr("找不到這個節點"))
        send({"total": 1})
        have = [c.get("t", "") for c in node.get("c") or []]
        near = docmap.nearby(ws, " ".join(path[-2:] + [node.get("s", "")]), skip=(), k=4)
        pages = ([node["p"]] if node.get("p") else []) + [p for p in (node.get("p", 0) + 1,) if 1 < p <= total]
        ask = GROW.format(**fill, node=node.get("t", ""), path=" → ".join(path), have="、".join(have) or "（還沒有）")  # i18n-ok 提示詞
        got = aijson.first(_ask(ws, ecfg, ask + "相關的內容：\n" + _pages_text(texts, pages) + "\n\n" + near, cancel), "[") or []  # i18n-ok 提示詞
        fresh = [n for n in (parse_node(x, total, fix, 4) for x in got if isinstance(x, dict)) if n and n["t"] not in have] if isinstance(got, list) else []
        if not fresh:
            raise ValueError(tr("沒有更多內容"))
        with dir_lock(paths.lock_dir(ws.root)):
            data = load(ws, "map")  # 這中間別的分支可能也長好了：讀最新的那份再接上去
            node = _find(data.get("root") or {}, path)
            if node is not None:
                node.setdefault("c", []).extend(fresh)
                write_json_atomic(ws.root / "map.json", data)
        return send({"done": True, "data": data, "path": path})
    if data.get("root") and not body.get("redo"):
        return send({"done": True, "data": data})
    send({"total": 1})
    brief = preread.text(ws)
    whole = docmap.full_text(ws, 60000) if docmap.size(ws) <= 60000 or not brief else docmap.outline(ws)[:20000]
    ask = MAP.format(**fill) + (("整份的筆記：\n" + brief + "\n\n") if brief else "") + "內容（按頁）：\n" + whole  # i18n-ok 提示詞
    root = parse_node(aijson.first(_ask(ws, ecfg, ask, cancel), "{"), total, fix)
    if cancel.is_set():
        return None
    if not root or not root.get("c"):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    data = {"v": 1, "at": now_iso(), "model": label, "root": root}
    _save(ws, "map", data)
    return send({"done": True, "data": data})


def handle(handler, ws: Workspace, kind: str, body: dict) -> None:
    """POST /api/p/<id>/insight/<kind>：一行一個 JSON，做好一段送一段。讀者關掉那條連線就停。"""
    if body.get("op") == "forget":
        return handler._json(200, forget(ws, kind))
    handler.send_response(200)
    handler.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Connection", "close")
    handler.end_headers()
    handler.close_connection = True
    cancel = threading.Event()
    watching = chat.cancel_when_gone(handler, cancel)

    def send(obj):
        handler.wfile.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
        handler.wfile.flush()
    try:
        run(ws, kind, body, cancel, send)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        cancel.set()
    except Exception as e:  # noqa: BLE001
        if not cancel.is_set():
            log.warning("AI 導讀沒做成 %s %s：%s", ws.id, kind, str(e)[-400:])  # i18n-ok 記錄
            try:
                send({"error": str(e)})
            except OSError:
                pass
    finally:
        watching()
