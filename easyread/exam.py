"""考卷：請 AI 從一份或好幾份文件出題，在紙上作答，交卷後批改（web/js/common/exam.js、css/exam.css）。

存在文獻庫的 _exams/<id>.json（跟著雲端同步，另一台打得開）：
{"id", "title", "docs": [文件 id], "level", "model", "created", "items": [題目], "answers": {題號: 作答}, "result": {題號: {"s": 得到的比例 0–1, "say": 批語}}, "score", "graded", "secs"}
題目：{"k": "choice"|"multi"|"tf"|"short", "q", "opts": [選項], "a": 正解（choice 一個數字、multi 一串數字、tf 是 true/false、short 是參考答案）,
      "pts": [short 的給分重點], "why": 為什麼, "d": 出自哪一份, "p": 第幾頁}
選擇、是非由程式改；簡答請 AI 照給分重點改，寫批語。
"""
from __future__ import annotations

import re
import uuid
from pathlib import Path

from . import aijson, aistream, cards, chat_models, docmap, insight, kinds, langs, paths, tw
from .i18n import tr
from .prompts import localize
from .store import dir_lock, now_iso, read_json, write_json_atomic

DIR = "_exams"
KINDS = ("choice", "multi", "tf", "short")
LEVELS = {
    "easy": "基礎：定義與名詞的理解",  # i18n-ok 提示詞
    "mid": "中等：比較不同方法、判斷適用情境、說明原因",  # i18n-ok 提示詞
    "hard": "進階：情境應用、結合多個觀念、簡單計算或推導",  # i18n-ok 提示詞
}
BUDGET = 42000   # 全部資料最多給幾個字
MAX_ITEMS = 30
_ID = re.compile(r"[a-z0-9]{8,20}")
SYSTEM = "你是負責命題與批改的研究所教師：只根據提供的資料，只輸出要求的 JSON，不要其他文字或程式碼區塊。"  # i18n-ok 提示詞

MAKE = (
    "根據{noun}內容，用{lang}命題：{n} 題，難度為「{level}」。題型：{types}。\n"  # i18n-ok 提示詞
    "輸出 {{\"title\": 測驗名稱（十五字以內，寫出範圍，不要包含「測驗」）, \"items\": [題目]}}，每一題：\n"  # i18n-ok 提示詞
    "- 單選 {{\"k\": \"choice\", \"q\": 題目, \"opts\": [四個選項], \"a\": 正解是第幾個（從 0 數）, \"why\": 解析, \"d\": 資料代號, \"p\": 頁碼}}\n"  # i18n-ok 提示詞
    "- 多選 {{\"k\": \"multi\", … \"a\": [正解]}}；是非 {{\"k\": \"tf\", \"q\": 待判斷的敘述, \"a\": true 或 false, …}}\n"  # i18n-ok 提示詞
    "- 簡答 {{\"k\": \"short\", \"q\": 題目, \"a\": 參考答案（三句以內）, \"pts\": [二到四個給分重點，每個十五字以內], \"why\": 常見錯誤, …}}\n"  # i18n-ok 提示詞
    "命題原則：\n"  # i18n-ok 提示詞
    "- 題目需能獨立理解：不要寫「這份講義」「作者」「上述」，要寫出具體的方法或概念。\n"  # i18n-ok 提示詞
    "- 題目六十字以內、每個選項二十四字以內，用一般人讀一遍就懂的句子；難在觀念，不要難在文字。\n"  # i18n-ok 提示詞
    "- 著重觀念，不考數字、人名、年份或章節名稱。同一個觀念不重複命題，題目平均涵蓋整份資料。\n"  # i18n-ok 提示詞
    "- 錯誤選項需合理且容易混淆，長度與正解相近，不使用「以上皆是」，正解位置要分散。\n"  # i18n-ok 提示詞
    "- why 兩句以內，說明正解的依據與最相近選項的錯誤。數學用 $TeX$。p 是資料裡標的頁碼。\n"  # i18n-ok 提示詞
    + aistream.STYLE + "題目採正式的試題寫法（例如「下列何者正確」「說明…的原因」）。\n"  # i18n-ok 提示詞
)
TYPES = {"choice": "單選", "multi": "多選", "tf": "是非", "short": "簡答"}  # i18n-ok 提示詞
GRADE = (
    "依給分重點批改簡答題，用{lang}撰寫批語。輸出一個陣列，每一題 {{\"i\": 題號, \"s\": 得分比例（0 到 1，依符合的重點給分，語意正確即可）, \"say\": 批語}}。\n"  # i18n-ok 提示詞
    "批語三十字以內，指出缺少的重點或錯誤；全對則指出正確之處。未作答給 0 分，批語提示作答方向。" + aistream.STYLE + "\n\n"  # i18n-ok 提示詞
)


def folder(root: Path) -> Path:
    return Path(root) / DIR


def _path(root: Path, eid: str) -> Path:
    if not _ID.fullmatch(str(eid or "")):
        raise ValueError(tr("找不到這份測驗"))
    return folder(root) / f"{eid}.json"


def get(root: Path, eid: str) -> dict:
    d = read_json(_path(root, eid), None)
    if not isinstance(d, dict) or not isinstance(d.get("items"), list):
        raise ValueError(tr("找不到這份測驗"))
    return d


def _write(root: Path, d: dict) -> dict:
    folder(root).mkdir(parents=True, exist_ok=True)
    with dir_lock(paths.lib_lock(root)):
        write_json_atomic(_path(root, d["id"]), d)
    return d


def _change(root: Path, eid: str, fn) -> dict:
    """讀、改、寫在同一把鎖裡：邊寫邊存和提交同時到時，晚寫的那個不會拿舊的內容蓋掉剛改好的分數。fn 回 None 就是不用寫。"""
    with dir_lock(paths.lib_lock(root)):
        d = get(root, eid)
        new = fn(d)
        if new is None:
            return d
        write_json_atomic(_path(root, new["id"]), new)
    return new


def listing(root: Path) -> list[dict]:
    out = []
    for p in folder(root).glob("*.json") if folder(root).is_dir() else []:
        d = read_json(p, None)
        if isinstance(d, dict) and _ID.fullmatch(p.stem) and isinstance(d.get("items"), list):
            out.append({k: d.get(k) for k in ("id", "title", "docs", "level", "created", "graded", "score", "secs")} | {"id": p.stem, "n": len(d["items"]), "done": len(d.get("answers") or {})})
    return sorted(out, key=lambda x: str(x.get("created") or ""), reverse=True)


def delete(root: Path, eid: str) -> dict:
    _path(root, eid).unlink(missing_ok=True)
    return {"deleted": True}


def answer(root: Path, eid: str, body: dict) -> dict:
    """存作答（邊寫邊存）。交過卷的要先「再考一次」才能改。"""
    return _change(root, eid, lambda d: _answered(d, body))


def _answered(d: dict, body: dict) -> dict | None:
    if body.get("again"):  # 再考一次：全部重寫，或只留錯的
        if body["again"] == "wrong" and d.get("result"):
            bad = [q for i, q in enumerate(d["items"]) if (d["result"].get(str(i)) or {}).get("s", 0) < 1]
            if bad:
                d = {**d, "id": _new(), "created": now_iso(), "items": bad, "title": _again(d.get("title") or "")}
        for k in ("answers", "result", "score", "graded", "secs"):
            d.pop(k, None)
        return d
    if d.get("graded"):
        return None
    got = body.get("answers")
    if isinstance(got, dict):
        d["answers"] = {str(k): v for k, v in got.items() if str(k).isdigit() and int(k) < len(d["items"]) and isinstance(v, (int, bool, str, list))}
    if isinstance(body.get("secs"), (int, float)):
        d["secs"] = int(max(0, min(86400, body["secs"])))
    return d


def _again(title: str) -> str:
    tail = tr("（錯題）")
    return title if title.endswith(tail) else title + tail


def _new() -> str:
    return uuid.uuid4().hex[:12]


# ---------- 出題 ----------
def _source(ws, tag: str, budget: int) -> str:
    """一份文件拿什麼出題：整份放得下就全部給；放不下就每一頁都給一點（重點句、導讀在的話先給），免得只考到前面。"""
    meta = (ws.load("paper") or {}).get("meta") or {}
    texts = docmap.page_texts(ws)
    head = f"【資料 {tag}】{kinds.noun(kinds.of(meta))}《{meta.get('title_en') or meta.get('title_zh') or ''}》\n"  # i18n-ok 提示詞
    full = "\n\n".join(f"[第 {i} 頁]\n{t.strip()}" for i, t in enumerate(texts, 1) if t.strip())  # i18n-ok 提示詞
    marks = cards._marks(ws, 24)
    extra = ("\n讀者自己畫線、寫筆記的地方（這些優先考）：\n" + marks[:3000]) if marks else ""  # i18n-ok 提示詞
    if len(full) <= budget:
        return head + full + extra
    skim = {}
    for x in insight.load(ws, "skim").get("items") or []:
        skim.setdefault(x.get("p"), []).append(str(x.get("q") or ""))
    guide = {x.get("p"): f"{x.get('t', '')}：{x.get('s', '')}" for x in insight.load(ws, "guide").get("pages") or []}  # i18n-ok 標點
    use = [i for i, t in enumerate(texts, 1) if len(t.strip()) > 40]
    per = max(140, budget // max(1, len(use)))
    rows = []
    for i in use:
        t = "\n".join(filter(None, [guide.get(i, ""), *skim.get(i, []), re.sub(r"\s+", " ", texts[i - 1]).strip()]))
        rows.append(f"[第 {i} 頁]\n{t[:per]}")  # i18n-ok 提示詞
    return head + "\n\n".join(rows)[:budget + 2000] + extra


def _s(v, n: int) -> str:
    return v.strip()[:n] if isinstance(v, str) else ""


def parse(text: str, docs: list[tuple[str, str, int]], fix) -> tuple[str, list[dict]]:
    """docs：[(代號, 文件 id, 頁數)]。不合格的題目（選項不是四個、正解不在選項裡、重複的）丟掉。"""
    got = aijson.first(text, "{[")
    rows = got.get("items") if isinstance(got, dict) else got
    title = fix(_s(got.get("title"), 40)) if isinstance(got, dict) else ""
    by, out, seen = {t: (i, n) for t, i, n in docs}, [], set()
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict) or r.get("k") not in KINDS:
            continue
        q = {"k": r["k"], "q": fix(_s(r.get("q"), 1200)), "why": fix(_s(r.get("why"), 600))}
        flat = re.sub(r"\W+", "", q["q"]).lower()
        if len(flat) < 4 or flat in seen:
            continue
        a = r.get("a")
        if q["k"] in ("choice", "multi"):
            opts = [fix(_s(o, 500)) for o in r.get("opts") or [] if isinstance(o, str) and o.strip()]
            opts = [re.sub(r"^\s*[（(]?[A-Da-d][)）.、:：]\s*", "", o) for o in opts]  # i18n-ok 規則
            idx = [i for i in (a if isinstance(a, list) else [a]) if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(opts)]
            if not 3 <= len(opts) <= 6 or len(set(opts)) != len(opts) or not idx or (q["k"] == "choice" and len(idx) != 1):
                continue
            q.update(opts=opts, a=idx[0] if q["k"] == "choice" else sorted(set(idx)))
        elif q["k"] == "tf":
            if not isinstance(a, bool):
                continue
            q["a"] = a
        else:
            if not _s(a, 1200):
                continue
            q.update(a=fix(_s(a, 1200)), pts=[fix(_s(p, 80)) for p in r.get("pts") or [] if _s(p, 80)][:5])
        tag = re.search(r"(?<![A-Z])[A-Z](?![A-Z])", str(r.get("d") or "").upper())  # 有時會寫成「資料 B」「(B)」
        did, pages = by.get(tag.group(0) if tag else "", (docs[0][1], docs[0][2])) if docs else ("", 0)
        q["d"] = did
        if isinstance(r.get("p"), int) and 1 <= r["p"] <= pages:
            q["p"] = r["p"]
        seen.add(flat)
        out.append(q)
    return title, out[:MAX_ITEMS]


def make(lib, body: dict, cancel, send) -> None:
    ids = [i for i in body.get("docs") or [] if isinstance(i, str)][:12]
    spaces = [w for w in (lib.ws(i) for i in ids) if w]
    if not spaces:
        raise ValueError(tr("找不到這份文件"))
    spaces = [w for w in spaces if sum(len(t) for t in docmap.page_texts(w)) >= 200]  # 掃描的抽不到字：只給標題的話，AI 會自己編題目
    if not spaces:
        raise ValueError(tr("無法擷取這份文件的文字"))
    meta = (spaces[0].load("paper") or {}).get("meta") or {}
    code = langs.reply_code(meta)
    fix = tw.to_tw if tw.is_tw(code) else (lambda s: s)
    n = max(3, min(MAX_ITEMS, int(body.get("n") or 10)))
    types = [k for k in body.get("kinds") or [] if k in KINDS] or ["choice", "tf", "short"]
    level = body.get("level") if body.get("level") in LEVELS else "mid"
    per = BUDGET // len(spaces)
    tags = [(chr(65 + i), w.id, len(docmap.page_texts(w))) for i, w in enumerate(spaces)]
    text = MAKE.format(lang=langs.reply_lang(meta), noun=kinds.noun(kinds.of(meta)), n=n, level=LEVELS[level], types="、".join(TYPES[k] for k in types))  # i18n-ok
    if body.get("focus"):
        text += "\n學生特別想考的：" + str(body["focus"])[:300] + "\n"  # i18n-ok 提示詞
    text += "\n" + "\n\n".join(_source(w, t[0], per) for w, t in zip(spaces, tags))
    ecfg, m = aistream.engine(body.get("model"), "medium")
    send({"model": chat_models.label(m), "docs": len(spaces)})
    say = lambda s: localize(s if tw.is_tw(code) else tw.to_cn(s), code)  # noqa: E731
    title, items = parse(aistream.ask(ecfg, say(text), spaces[0].root, cancel, say(SYSTEM)), tags, fix)
    if cancel.is_set():
        return
    if not items:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    first = meta.get("short_zh") or meta.get("title_zh") or meta.get("title_en") or ""
    d = {"id": _new(), "title": title or first[:40], "docs": [w.id for w in spaces], "level": level, "model": chat_models.label(m), "created": now_iso(), "items": items}
    send({"done": True, "data": _write(lib.root, d)})


# ---------- 批改 ----------
def mark(q: dict, got) -> float | None:
    """程式改得了的（選擇、是非）：得到的比例；簡答回 None。多選：多選一個扣一個，最低 0。"""
    if q["k"] == "choice":
        return 1.0 if isinstance(got, int) and not isinstance(got, bool) and got == q["a"] else 0.0
    if q["k"] == "tf":
        return 1.0 if isinstance(got, bool) and got == q["a"] else 0.0
    if q["k"] == "multi":
        have = {i for i in got if isinstance(i, int)} if isinstance(got, list) else set()
        right = set(q["a"])
        return round(max(0.0, (len(have & right) - len(have - right)) / len(right)), 2)
    return None


def parse_grade(text: str, want: list[int], fix) -> dict[int, dict]:
    rows, out = aijson.first(text, "["), {}
    for r in rows if isinstance(rows, list) else []:
        if isinstance(r, dict) and r.get("i") in want and isinstance(r.get("s"), (int, float)):
            out[r["i"]] = {"s": round(max(0.0, min(1.0, float(r["s"]))), 2), "say": fix(_s(r.get("say"), 200))}
    return out


def grade(lib, eid: str, body: dict, cancel, send) -> None:
    root = lib.root
    d = answer(root, eid, {k: v for k, v in body.items() if k in ("answers", "secs")})
    if d.get("graded"):
        return send({"done": True, "data": d})
    ans, result, shorts = d.get("answers") or {}, {}, []
    for i, q in enumerate(d["items"]):
        s = mark(q, ans.get(str(i)))
        if s is None:
            text = str(ans.get(str(i)) or "").strip()
            if text:
                shorts.append(i)
            result[str(i)] = {"s": 0.0, "say": ""}
        else:
            result[str(i)] = {"s": s}
    send({"part": {k: v for k, v in result.items() if int(k) not in shorts}})  # 選擇、是非：馬上看得到
    if shorts:
        ws = next((w for w in (lib.ws(i) for i in d.get("docs") or []) if w), None)
        meta = ((ws.load("paper") or {}).get("meta") or {}) if ws else {}
        code = langs.reply_code(meta)
        fix = tw.to_tw if tw.is_tw(code) else (lambda s: s)
        rows = [f"第 {i} 題（題號 {i}）：{d['items'][i]['q']}\n參考答案：{d['items'][i]['a']}\n給分重點：{'；'.join(d['items'][i].get('pts') or []) or '抓到主要的意思'}\n學生寫的：{str(ans[str(i)])[:1500]}" for i in shorts]  # i18n-ok 提示詞
        ecfg, m = aistream.engine(body.get("model"), "low")
        send({"model": chat_models.label(m)})
        say = lambda s: localize(s if tw.is_tw(code) else tw.to_cn(s), code)  # noqa: E731
        got = parse_grade(aistream.ask(ecfg, say(GRADE.format(lang=langs.reply_lang(meta)) + "\n\n".join(rows)), ws.root if ws else root, cancel, say(SYSTEM)), shorts, fix)
        if cancel.is_set():
            return
        if len(got) < len(shorts):
            raise ValueError(tr("簡答題批改未完成，請重新提交"))
        result.update({str(i): v for i, v in got.items()})
    score = round(sum(v["s"] for v in result.values()) / max(1, len(d["items"])) * 100)
    send({"done": True, "data": _change(root, eid, lambda cur: {**cur, "answers": ans, "result": result, "graded": now_iso(), "score": score})})


def handle_post(handler, lib, parts: list[str], body: dict) -> None:
    """parts：/api/exams 後面那幾段。"""
    if not parts:
        return aistream.serve(handler, lambda cancel, send: make(lib, body, cancel, send), "exam")
    if len(parts) > 1 and parts[1] == "grade":
        return aistream.serve(handler, lambda cancel, send: grade(lib, parts[0], body, cancel, send), "exam grade")
    if len(parts) > 1 and parts[1] == "delete":
        return handler._json(200, delete(lib.root, parts[0]))
    return handler._json(200, answer(lib.root, parts[0], body))


