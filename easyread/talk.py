"""講稿：把一篇論文改寫成「報給教授和同學聽」的講法（js/reader/talk*.js 畫；提示詞在 talk_prompts.py）。

存在文件的 talk.json：{"talks": [講稿…]}，跟著雲端同步（兩邊以 id 聯集、留較新的，cloudsync.py）。一份講稿：
  id, lang（zh／en）, min（幾分鐘）, read（聽的人讀過沒）, kind（論文類型）, model, created, updated,
  one（一句話）, ex（貫穿的例子）,
  parts: [{id, t 段名, z（英文稿的中文段名）, ask 聽的人想知道什麼, sec, pages, cue 提示詞, cut 可以先拿掉,
           lines: [{id, t 要講的話, z 中文意思, src paper／authors／me, page, fig {p 頁, r 框, l 編號, b 現在講的那一塊}, tip}], next: {t, z}}],
  words: [{w, ipa, say, z}]（英文稿：要唸對的詞）, fixes（校對改了哪幾句）, checked, chat（討論）, quiz（模擬提問）
英文稿的 t 帶朗讀標記：「 / 」停一下、**重讀**；畫面上平常不顯示。
產生（make）是一行一個 JSON 地寫，寫好一句送一句；寫完另外請一個模型校對一次（check；有別家的模型就用別家的）。
script 區塊（討論裡改講稿的那種）由頁面自己套用，套用後整份存回來（save，base 對不上就回最新的那份，由頁面逐句合併再存）。
"""
from __future__ import annotations

import hashlib
import re
import threading
import unicodedata
from pathlib import Path
from uuid import uuid4

from . import aijson, aistream, chat, chat_models, config, docmap, engines, gallery, kinds, langs, paths, pdfwork, talk_prompts as P, tw
from .i18n import tr
from .log import log
from .prompts import localize
from .store import Workspace, now_iso

KINDS = tuple(P.OUTLINES)
SRC = ("paper", "authors", "me")
LINE = 4000          # 模型寫的一句最多幾個字（平常一到三句話）
MINE = 20000         # 讀者自己打的：不截斷（貼一整段進來也要留著）
KEEP_CHAT = 40       # 討論留幾則
KEEP_FIXES = 60


# ---------- 清理 ----------
def _s(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n].strip() if isinstance(v, (str, int, float)) else ""


def _int(v, lo: int, hi: int, d: int = 0) -> int:
    try:
        return max(lo, min(hi, int(float(v))))
    except (TypeError, ValueError):
        return d


def _new(k: str) -> str:
    return k + uuid4().hex[:9]


def _id(v, k: str) -> str:
    return v if isinstance(v, str) and re.fullmatch(k + r"[0-9a-z]{4,14}", v) else _new(k)


def _pages(v, total: int) -> list[int]:
    out = []
    for x in v if isinstance(v, list) else []:
        n = _int(x, 0, 99999)
        if 1 <= n <= total and n not in out:
            out.append(n)
    return out[:12]


def _rect(v) -> list[float] | None:
    if not isinstance(v, list) or len(v) != 4:
        return None
    try:
        r = [round(max(0.0, min(1.0, float(x))), 5) for x in v]
    except (TypeError, ValueError):
        return None
    return r if r[2] > r[0] and r[3] > r[1] else None


def _fig(v) -> dict | None:
    r = _rect(v.get("r")) if isinstance(v, dict) else None
    if not r:
        return None
    b = _rect(v.get("b"))
    return {"p": _int(v.get("p"), 1, 99999, 1), "r": r, "l": _s(v.get("l"), 40), **({"b": b} if b else {})}


def line(d, en: bool, total: int = 99999, cap: int = LINE) -> dict | None:
    """一句（頁面存回來的、模型寫的都從這裡過；頁面存回來的 cap 給 MINE）。"""
    t = _s(d.get("t"), cap) if isinstance(d, dict) else ""
    if not t:
        return None
    out = {"id": _id(d.get("id"), "l"), "t": t, "src": d.get("src") if d.get("src") in SRC else "paper"}
    if en and _s(d.get("z"), cap):
        out["z"] = _s(d["z"], cap)
    p = _int(d.get("page"), 0, 99999)
    if 1 <= p <= total:
        out["page"] = p
    f = _fig(d.get("fig"))
    if f:
        out["fig"] = f
    if _s(d.get("tip"), 120):
        out["tip"] = _s(d["tip"], 120)
    return out


def part(d, en: bool, total: int = 99999, mine: bool = False) -> dict | None:
    """一段。mine：讀者手上存回來的——不截斷，段名清空了也留著裡面的句子。"""
    if not isinstance(d, dict) or not (_s(d.get("t"), 80) or (mine and d.get("lines"))):
        return None
    nx, name, cap = d.get("next") if isinstance(d.get("next"), dict) else {}, 300 if mine else 80, MINE if mine else 400
    out = {"id": _id(d.get("id"), "p"), "t": _s(d.get("t"), name) or tr("未命名"), "ask": _s(d.get("ask"), 80), "sec": _int(d.get("sec"), 5, 3600, 60), "pages": _pages(d.get("pages"), total),
           "cue": [_s(x, 40) for x in (d.get("cue") if isinstance(d.get("cue"), list) else []) if _s(x, 40)][:6],
           "lines": [x for x in (line(y, en, total, MINE if mine else LINE) for y in (d.get("lines") if isinstance(d.get("lines"), list) else [])[:400]) if x]}
    if en and _s(d.get("z"), name):
        out["z"] = _s(d["z"], name)
    if d.get("cut"):
        out["cut"] = True
    if _s(nx.get("t"), cap):
        out["next"] = {"t": _s(nx["t"], cap), **({"z": _s(nx["z"], cap)} if en and _s(nx.get("z"), cap) else {})}
    return out


def word(d) -> dict | None:
    w = _s(d.get("w"), 60) if isinstance(d, dict) else ""
    return {"w": w, "ipa": _s(d.get("ipa"), 60), "say": _s(d.get("say"), 60), "z": _s(d.get("z"), 80)} if w else None


# ---------- 存取 ----------
def _all(data) -> list[dict]:
    return [t for t in (data.get("talks") if isinstance(data, dict) else None) or [] if isinstance(t, dict) and t.get("id")]


def view(ws: Workspace) -> dict:
    return {"talks": sorted((t for t in _all(ws.load("talk") or {}) if not t.get("deleted")), key=lambda t: str(t.get("created") or ""))}


def get(ws: Workspace, tid) -> dict:
    t = next((x for x in _all(ws.load("talk") or {}) if x["id"] == tid and not x.get("deleted")), None)
    if t is None:
        raise ValueError(tr("找不到這份講稿"))
    return t


def _change(ws: Workspace, tid: str, fn) -> dict:
    """改一份：fn(這份) 直接改。給 AI 那幾支用——寫的時候讀者可能正在改別的地方，所以現讀現改。"""
    out = {}

    def apply(data):
        t = next((x for x in _all(data) if x["id"] == tid and not x.get("deleted")), None)
        if t is None:
            raise ValueError(tr("找不到這份講稿"))
        fn(t)
        out.update(t)
    ws.update("talk", apply)
    return out


def _put(ws: Workspace, t: dict) -> dict:
    def apply(data):
        rest = [x for x in _all(data) if x["id"] != t["id"]]
        data.clear()
        data["talks"] = rest + [t]
    ws.update("talk", apply)
    return t


FIELDS = ("one", "ex")


def save(ws: Workspace, body: dict) -> dict:
    """頁面改完存回來：只換講稿本身，討論和模擬提問不動。base 是頁面手上那份的 updated，對不上（別的視窗、另一台改過）就把最新的還給它。"""
    got, clash = body.get("talk") if isinstance(body.get("talk"), dict) else {}, {}

    def fn(t):
        if body.get("base") and body["base"] != t.get("updated"):
            clash.update(t)
            return
        en = t.get("lang") == "en"
        parts = [x for x in (part(y, en, mine=True) for y in (got.get("parts") if isinstance(got.get("parts"), list) else [])[:80]) if x]
        if parts:
            t["parts"] = parts
        for k in FIELDS:
            if k in got:
                t[k] = _s(got[k], 200)
        if isinstance(got.get("words"), list):
            t["words"] = [x for x in map(word, got["words"][:60]) if x]
        if isinstance(got.get("fixes"), list):
            ids = {str(x) for x in got["fixes"]}
            t["fixes"] = [x for x in t.get("fixes") or [] if x.get("id") in ids]
        t["updated"] = now_iso()
    out = _change(ws, str(body.get("id") or ""), fn)
    return {"conflict": True, "talk": clash} if clash else {"talk": out}


def delete(ws: Workspace, tid: str) -> dict:
    """留一筆「刪掉了」：另一台的舊資料合併過來時才不會又長回來。頁面手上還有整份，復原就是 restore。"""
    def fn(t):
        t.clear()
        t.update(id=tid, deleted=True, updated=now_iso())
    _change(ws, tid, fn)
    return view(ws)


def restore(ws: Workspace, t: dict) -> dict:
    en, tid = t.get("lang") == "en", _id(t.get("id"), "t")
    parts = [x for x in (part(y, en, mine=True) for y in (t.get("parts") if isinstance(t.get("parts"), list) else [])[:80]) if x]
    if not parts:
        raise ValueError(tr("找不到這份講稿"))
    keep = {k: t[k] for k in ("chat", "quiz", "fixes", "checked") if isinstance(t.get(k), (list, dict))}
    _put(ws, {"id": tid, "lang": "en" if en else "zh", "min": _int(t.get("min"), 3, 120, 15), "read": bool(t.get("read")), "kind": t.get("kind") if t.get("kind") in KINDS else "method",
              "model": _s(t.get("model"), 60), "created": _s(t.get("created"), 40) or now_iso(), "updated": now_iso(), "one": _s(t.get("one"), 200), "ex": _s(t.get("ex"), 200), "parts": parts,
              "words": [x for x in map(word, (t.get("words") or [])[:60]) if x], **keep})
    return view(ws)


# ---------- 共用 ----------
def _meta(ws: Workspace) -> dict:
    return (ws.load("paper") or {}).get("meta") or {}


class Doc:
    """寫提示詞要用的：論文叫什麼、回答用什麼語言、怎麼把簡體收成繁體。"""

    def __init__(self, ws: Workspace):
        m = _meta(ws)
        self.ws, self.title, self.noun = ws, m.get("title_en") or m.get("title_zh") or "", kinds.noun(kinds.of(m))
        self.code = langs.reply_code(m)
        self.lang = langs.reply_lang(m)
        self.fix = tw.to_tw if tw.is_tw(self.code) else (lambda s: s)

    def local(self, text: str) -> str:
        return localize(text if tw.is_tw(self.code) else tw.to_cn(text), self.code)

    def body(self, budget: int) -> str:
        return docmap.full_text(self.ws, budget)


def what(t: dict) -> str:
    return "英文" if t.get("lang") == "en" else "中文"  # i18n-ok 提示詞


def plain(s: str) -> str:
    """拿掉朗讀標記。"""
    return re.sub(r"\s+", " ", re.sub(r"\s/(?=\s|$)", " ", str(s or "").replace("**", ""))).strip()


def code_of(t: dict) -> tuple[str, dict, dict]:
    """講稿寫成給模型看的樣子，每一句前面有代號（2-3 = 第二段第三句）。回 (文字, 代號→句子 id, 句子 id→代號)。"""
    rows, ids = [], {}
    for i, p in enumerate(t.get("parts") or [], 1):
        rows.append(f"\n## {i}. {p['t']}（{p.get('sec') or 0} 秒；聽的人想知道：{p.get('ask') or ''}）")  # i18n-ok 提示詞
        for j, x in enumerate(p.get("lines") or [], 1):
            ids[f"{i}-{j}"] = x["id"]
            fig = (x.get("fig") or {}).get("l")
            at = "；".join(([f"p.{x['page']}"] if x.get("page") else []) + ([f"看 {fig}"] if fig else []))  # i18n-ok 標點、提示詞
            rows.append(f"[{i}-{j}] {plain(x['t'])}" + (f"（{at}）" if at else ""))  # i18n-ok 標點
        if p.get("next"):
            rows.append(f"（帶到下一段）{plain(p['next']['t'])}")  # i18n-ok 提示詞
    return "\n".join(rows).strip(), ids, {v: k for k, v in ids.items()}


def loose(s: str) -> dict | None:
    """一行壞掉的 JSON（句子裡的引號沒有跳脫，像 a 13" laptop）：照鍵的位置切開，還是讀得出來。"""
    s = s.strip().rstrip(",").strip()
    keys = list(re.finditer(r'(?:^\{|,)\s*"(\w+)"\s*:\s*', s)) if s[:1] == "{" and s[-1:] == "}" else []
    if not keys or keys[0].start():
        return None
    out = {}
    for m, after in zip(keys, [*keys[1:], None]):
        v = s[m.end():after.start() if after else -1].strip()
        if len(v) > 1 and v[0] == v[-1] == '"':
            v = '"' + re.sub(r'(?<!\\)"', r'\\"', v[1:-1]) + '"'
        got = aijson.first('{"v":' + v + "}", "{")  # 反斜線（TeX）也在那裡補
        if isinstance(got, dict) and "v" in got:
            out[m[1]] = got["v"]
    return out or None


def objects(text: str, at: int = 0, last: bool = False):
    """從 at 往後，一個一個完整的 {…}：一行一個、包在陣列裡、縮排排開的都收。給 (物件, 結束的位置)。
    句子裡有沒跳脫的引號時，引號會配錯、後面的整份都收不到：字串裡換行、下一行又是一個新的 {" 開頭，就是上一行壞了，救那一行再從這裡重來。
    last：全部寫完了——最後一行壞掉的也救一次。"""
    if last:
        text += '\n{"'
    depth, start, quote, skip = 0, -1, False, False
    for i in range(at, len(text)):
        c = text[i]
        if c == "\n" and quote and re.match(r'\s*,?\s*\{\s*"', text[i:i + 40]):
            got = loose(text[start:i])
            depth, quote, skip = 0, False, False
            if got:
                yield got, i
            continue
        if skip:
            skip = False
        elif c == "\\":
            skip = quote
        elif c == '"' and depth:
            quote = not quote
        elif quote:
            continue
        elif c == "{":
            depth += 1
            if depth == 1:
                start = i
        elif c == "}" and depth:
            depth -= 1
            if depth == 0:
                got = aijson.first(text[start:i + 1], "{")
                got = got if isinstance(got, dict) else loose(text[start:i + 1])
                if got:
                    yield got, i + 1


def _ask(ecfg, text: str, ws: Workspace, cancel, system: str, pics=()) -> str:
    return "".join(chat.stream(ecfg, text, ws.root, cancel, images=[str(f) for _g, f in pics], live={"tools": "", "system": system}))


def _shown(ws: Workspace, t: dict, ids=None, most: int = 6) -> list[tuple[dict, Path]]:
    """講稿（或其中幾句）正在帶著看的那幾張圖：校對、改寫、討論的時候一起給模型看，才不會照字面猜圖。"""
    want: list[str] = []
    for p in t.get("parts") or []:
        for x in p.get("lines") or []:
            k = number((x.get("fig") or {}).get("l")) if ids is None or x["id"] in ids else ""
            if k and k not in want:
                want.append(k)
    return pictures(ws, [g for g in _figures(ws) if number(g["code"]) in want[:most]]) if want else []


def other(model) -> str | None:
    """校對用另一家的模型：同一個模型看不出自己的錯。沒有別家的就回 None（用原來那個）。"""
    cfg = config.load()
    mine = chat_models.find(cfg, model)
    ready = [m for m in chat_models.listing(cfg)["models"] if m.get("ready") and m.get("engine") != mine.get("engine")]
    ready.sort(key=lambda m: {"claude": 0, "codex": 0, "openai": 1}.get(m.get("engine"), 2))
    return ready[0]["id"] if ready else None


# ---------- 圖表 ----------
OVERVIEW = re.compile(r"overview|architecture|framework|pipeline|overall|structure|workflow|illustrat|diagram|總覽|架構|流程|示意", re.I)  # i18n-ok 比對用
ABLATION = re.compile(r"ablat|component|contribution|消融", re.I)  # i18n-ok 比對用
ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50}
PICTURE = 1500  # 附給模型的圖最多幾個像素寬（字看得清楚就好，再大只是慢）


def _arabic(s: str) -> str:
    """IEEE 的表用羅馬數字（TABLE VIII）：換成阿拉伯數字才比對得起來。不是羅馬數字就照原樣。"""
    s = s.lower()
    if not re.fullmatch(r"[ivxl]+", s):
        return s
    n = [ROMAN[c] for c in s]
    return str(sum(-a if a < b else a for a, b in zip(n, [*n[1:], 0])))


_HAN_NUM = {c: i for i, c in enumerate("一二三四五六七八九", 1)}  # i18n-ok 比對用
_NUMBER = re.compile(r"\s*(fig(?:ure)?s?\b\.?|圖|图|tab(?:le)?s?\b\.?|表)\s*"  # i18n-ok 比對用
                     r"([A-Za-z]?[.\-–]?[\d０-９]+(?:\s?[-–—－.．]\s?[\d０-９]+)*|[一二三四五六七八九十]{1,3}(?![般個个張张些樣样旦直定種种部起])|[IVXLivxl]+\b|[A-Za-z]\b)", re.I)  # i18n-ok 比對用


def _han(s: str) -> str:
    """一～九十九。"""
    if "十" not in s:  # i18n-ok 比對用
        return str(_HAN_NUM.get(s[0], 0))
    a, b = s.split("十", 1)  # i18n-ok 比對用
    return str((_HAN_NUM.get(a, 1) if a else 1) * 10 + (_HAN_NUM.get(b, 0) if b else 0))


def number(label) -> str:
    """圖表的編號，比對用：Figure 2、Fig. 2、圖 2、圖二都是 f2；Table VIII、表 8 都是 t8；Table A.1 是 ta.1；
    照章節編號的圖 3-5、圖 3.5 都是 f3.5（不能只看前面的 3，不然整章的圖都變成同一張）。看不出來回空的。"""
    m = _NUMBER.match(str(label or ""))
    if not m:
        return ""
    n = m[2]
    n = _han(n) if n[0] in "一二三四五六七八九十" else re.sub(r"\s?[-–—－．.]\s?", ".", _arabic(unicodedata.normalize("NFKC", n)))  # i18n-ok 比對用
    return ("f" if m[1][0] in "fF圖图" else "t") + n  # i18n-ok 比對用


def match(items: list[dict], name, key=lambda g: g.get("label")) -> dict | None:
    """照編號找那一張。「Figures 3-5」這種範圍沒有整個對得上的，就拿第一張。"""
    want = number(name)
    got = next((g for g in items if want and number(key(g)) == want), None)
    return got or (next((g for g in items if number(key(g)) == want.split(".")[0]), None) if "." in want else None)


def sees(ecfg: dict) -> bool:
    """這個模型看不看得到圖。API 模型沒有勾「能看圖」的，圖不會送出去，提示詞也不能說附了圖。"""
    return ecfg.get("engine") != "openai" or bool((ecfg.get("openai") or {}).get("vision"))


def _figures(ws: Workspace) -> list[dict]:
    """講稿可以帶著看的圖表；code 是模型用的代號，就是論文上印的編號，沒有編號的叫 x1、x2…。"""
    out, n = [], 0
    for g in gallery.items(ws):
        if len(g.get("rect") or []) != 4:
            continue
        label = " ".join((g.get("label") or "").split())
        if not label:
            n += 1
        out.append({**g, "code": label or f"x{n}"})
    return out[:40]


def pick(figs: list[dict], texts: list[str], most: int = 6, tables: int = 2) -> list[dict]:
    """附給模型看的是哪幾張：總覽圖、架構圖優先，再來看內文提到幾次；表最多兩張（消融優先）。照出現的順序排。"""
    said: dict[str, int] = {}
    for m in re.finditer(r"(?:Figs?\.?|Figures?|Tables?|Tab\.|[圖图表])\s*(?:[A-Za-z]?\d+(?:[-–.]\d+)*|[一二三四五六七八九十]{1,3}|[IVXL]+\b)", "\n".join(texts)):  # i18n-ok 比對用
        k = number(m[0])
        said[k] = said.get(k, 0) + 1

    def score(g):
        cap, r = g.get("text") or "", g["rect"]
        return min(said.get(number(g["code"]), 0), 8) + 2 * ((r[2] - r[0]) * (r[3] - r[1]) > .1) + (6 if OVERVIEW.search(cap) else 0) - g["page"] * .15
    pics = sorted((g for g in figs if g["kind"] != "table"), key=score, reverse=True)[:most]
    grid = sorted((g for g in figs if g["kind"] == "table"), key=lambda g: score(g) + 9 * bool(ABLATION.search(g.get("text") or "")), reverse=True)[:tables]
    return [g for g in figs if g in pics or g in grid]


def pictures(ws: Workspace, figs: list[dict]) -> list[tuple[dict, Path]]:
    """把這幾張圖從 PDF 截下來（放在這台電腦的快取，下次同一張不用再截）。截不了的就少一張。"""
    root, out = Path(ws.root), []
    try:
        st = (root / "source.pdf").stat()
        d = paths.derived(root, "talk")
        d.mkdir(parents=True, exist_ok=True)
    except OSError:
        return out
    for g in figs:
        f = d / (hashlib.sha1(f"{g['page']}{g['rect']}{st.st_size}{int(st.st_mtime)}{PICTURE}".encode()).hexdigest()[:16] + ".jpg")
        try:
            if not f.is_file():
                im = pdfwork.cut(root, g["page"], g["rect"], PICTURE)
                pdfwork.save_image(im, f, "JPEG", quality=88)
            out.append((g, f))
        except Exception:  # noqa: BLE001 —— 少一張圖不影響寫講稿
            log.debug("講稿：截圖失敗 第 %s 頁", g["page"])  # i18n-ok 記錄
    return out


def _seen(d, pics) -> str:
    return d.local(P.SEEN.format(names="、".join(g["code"] for g, _f in pics))) if pics else ""  # i18n-ok 標點


# ---------- 產生 ----------
def n_parts(minutes: int) -> str:
    return "三到四" if minutes <= 6 else "四到五" if minutes <= 11 else "五到七" if minutes <= 21 else "六到八" if minutes <= 35 else "八到十"  # i18n-ok 提示詞


def make_prompt(d: Doc, body: dict, figs: list[dict], pics=(), budget: int = 62000) -> str:
    en, minutes, kind = body.get("lang") == "en", _int(body.get("min"), 3, 120, 15), body.get("kind")
    extra = _s(body.get("extra"), 600)
    head = P.WHO.format(title=d.title, noun=d.noun, min=minutes, read=P.READ[bool(body.get("read"))], extra=("\n特別要求：" + extra) if extra else "")  # i18n-ok 提示詞
    shape = P.OUTLINES[kind] if kind in P.OUTLINES else P.TYPE_AUTO + "\n\n".join(f"[{k}] {v}" for k, v in P.OUTLINES.items())
    sec = minutes * 60
    fmt = (P.FORMAT_EN if en else P.FORMAT_ZH).format(parts=n_parts(minutes), sec=sec, size=int(sec * (1.75 if en else 2.9)), at=P.AT if pics else "")
    list_ = P.FIGS + "\n".join(f"{g['code']}：p.{g['page']} {' '.join((g.get('title') or g.get('text') or '').split())[:160]}" for g in figs) + "\n" if figs else ""  # i18n-ok 提示詞
    return d.local(head + P.ARRANGE + "\n【時間分配】\n" + shape + "\n" + (P.EN if en else P.ZH) + fmt) + d.local(list_) + _seen(d, pics) + d.local(P.TEXT) + d.body(budget)  # i18n-ok 提示詞


class Builder:
    """把模型一行一個送來的東西疊成一份講稿；每疊一個就回一個要送給頁面的事件。"""

    def __init__(self, talk: dict, figs: list[dict], total: int, fix):
        self.t, self.figs, self.total, self.fix, self.en = talk, figs, total, fix, talk["lang"] == "en"

    def _zh(self, v, n: int) -> str:
        return self.fix(_s(v, n))

    def _say(self, v, n: int) -> str:
        return _s(v, n) if self.en else self._zh(v, n)

    def take(self, o: dict) -> dict | None:
        t, en = self.t, self.en
        if "one" in o and "part" not in o:
            t["one"], t["ex"] = self._zh(o.get("one"), 200), self._zh(o.get("ex"), 200)
            if o.get("type") in KINDS and t.get("kind") not in KINDS:
                t["kind"] = o["type"]
            return {"meta": {k: t.get(k) for k in ("one", "ex", "kind")}}
        if "part" in o:
            p = part({"t": self._say(o["part"], 80), "z": self._zh(o.get("zh"), 60), "ask": self._zh(o.get("ask"), 80), "sec": o.get("sec"), "pages": o.get("pages"), "cut": bool(o.get("cut")),
                      "cue": [self._say(x, 40) for x in o.get("cue") if isinstance(x, str)] if isinstance(o.get("cue"), list) else []}, en, self.total)
            if p is None:
                return None
            t["parts"].append(p)
            return {"part": p}
        if "word" in o:
            w = word({"w": o["word"], "ipa": o.get("ipa"), "say": o.get("say"), "z": self._zh(o.get("zh"), 80)})
            if w is None or not en:
                return None
            t["words"].append(w)
            return {"word": w}
        if not t["parts"]:
            return None
        p = t["parts"][-1]
        if "next" in o:
            s = self._say(o["next"], 400)
            if not s:
                return None
            p["next"] = {"t": s, **({"z": self._zh(o.get("zh"), 400)} if en and o.get("zh") else {})}
            return {"next": p["next"], "in": p["id"]}
        if "say" in o:
            x = self.line(o)
            if x is None:
                return None
            p["lines"].append(x)
            return {"line": x, "in": p["id"]}
        return None

    def figure(self, v) -> dict | None:
        """模型指的是哪一張圖：論文上的編號（Figure 2、Fig. 2、圖 2 都算），沒有編號的是 x1。"""
        s = _s(v, 40)
        x = re.match(r"[\[(]?\s*(x\d+)\b", s, re.I)
        return next((g for g in self.figs if g.get("code") == x[1].lower()), None) if x else match(self.figs, s)

    def line(self, o: dict) -> dict | None:
        g = self.figure(o.get("fig"))
        fig = {"p": g["page"], "r": g["rect"], "l": g.get("label") or ""} if g else None
        b = where(g["rect"], o.get("at")) if g and g.get("seen") else None  # 沒附圖給它看的，指的位置是猜的
        if b:
            fig["b"] = b
        return line({"t": self._say(o.get("say"), LINE), "z": self._zh(o.get("zh"), LINE), "src": o.get("src"), "page": o.get("page") or (g or {}).get("page"), "tip": self._zh(o.get("tip"), 120), "fig": fig}, self.en, self.total)


def where(r: list[float], at) -> list[float] | None:
    """模型說的「圖的哪一塊」（0–1000，相對那張圖）換成頁面上的位置。幾乎是整張圖、或小得像一個點的不要。"""
    try:
        x0, y0, x1, y1 = (max(0.0, min(1000.0, float(v))) / 1000 for v in at)
    except (TypeError, ValueError):
        return None
    w, h = x1 - x0, y1 - y0
    if w < .02 or h < .02 or w * h > .8:
        return None
    return [round(r[0] + x0 * (r[2] - r[0]), 5), round(r[1] + y0 * (r[3] - r[1]), 5), round(r[0] + x1 * (r[2] - r[0]), 5), round(r[1] + y1 * (r[3] - r[1]), 5)]


def fit(t: dict) -> None:
    """秒數照實際寫出來的長度算：模型報的秒數常常和字數對不上，練習時的計時要準（和前端 talk-core.js 的 talkPartSec 同一個算法）。"""
    for p in t["parts"]:
        s = [plain(x["t"]) for x in p["lines"]] + ([plain(p["next"]["t"])] if p.get("next") else [])
        x = sum(len(y.split()) / 1.75 if t["lang"] == "en" else speak_len(y) / 2.9 for y in s)
        p["sec"] = max(5, int(x / 5 + .5) * 5)


def speak_len(s: str) -> float:
    """中文稿念起來多長（以中文字計）：英文字一個算兩個字。"""
    return len(re.findall(r"[㐀-鿿]", s)) + 2 * len(re.findall(r"[A-Za-z][A-Za-z\-']*|\d[\d.,%]*", s))  # i18n-ok 比對用


def make(ws: Workspace, body: dict, cancel, send) -> None:
    texts = docmap.page_texts(ws)
    if sum(len(x) for x in texts) < 400:
        raise ValueError(tr("無法擷取這份文件的文字"))
    d, figs = Doc(ws), _figures(ws)
    ecfg, m = aistream.engine(body.get("model"), "medium")
    label, stamp = m.get("label") or chat_models.label(m), now_iso()
    talk = {"id": _new("t"), "lang": "en" if body.get("lang") == "en" else "zh", "min": _int(body.get("min"), 3, 120, 15), "read": bool(body.get("read")),
            "kind": body.get("kind") if body.get("kind") in KINDS else "", "model": label, "created": stamp, "updated": stamp, "one": "", "ex": "", "parts": [], "words": []}
    send({"step": "read", "model": label, "id": talk["id"]})
    pics = pictures(ws, pick(figs, texts)) if sees(ecfg) else []
    for g, _f in pics:
        g["seen"] = True
    b, raw, at, began = Builder(talk, figs, len(texts), d.fix), "", 0, False
    try:
        for piece in chat.stream(ecfg, make_prompt(d, body, figs, pics), ws.root, cancel, images=[str(f) for _g, f in pics], live={"tools": "", "system": d.local(P.SYSTEM)}):
            if cancel.is_set():
                return
            raw += piece
            if "}" not in piece:
                continue
            for o, end in objects(raw, at):
                at = end
                ev = b.take(o)
                if ev:
                    if not began:
                        began = True
                        send({"step": "write"})
                    send(ev)
        for o, _end in objects(raw, at, last=True):
            ev = b.take(o)
            if ev:
                send(ev)
    except engines.EngineError as e:  # 寫到一半斷線：已經寫好的那幾段先留著
        if len(talk["parts"]) < 2:
            raise
        log.warning("講稿寫到一半中斷：%s", str(e)[-300:])  # i18n-ok 記錄
        talk["partial"] = True
    if cancel.is_set():
        return
    talk["parts"] = [p for p in talk["parts"] if p["lines"]]
    if len(talk["parts"]) < 2:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    talk["kind"] = talk["kind"] or "method"
    fit(talk)
    _put(ws, talk)
    send({"done": True, "data": talk})


# ---------- 校對 ----------
def check(ws: Workspace, body: dict, cancel, send) -> None:
    """整份讀一遍，只改真的有問題的句子。改之前的留在 fixes，頁面上看得到改了什麼、可以改回去。"""
    t = get(ws, str(body.get("id") or ""))
    d, en, asked = Doc(ws), t["lang"] == "en", body.get("model")
    only = {str(x) for x in body.get("only") or []}  # 只看讀者剛改過的那幾句
    rows, back = [], []
    for p in t["parts"]:
        for x in p["lines"] + ([{**p["next"], "id": p["id"] + ":next"}] if p.get("next") else []):
            if only and x["id"] not in only:
                continue
            back.append((x["id"], x["t"]))
            rows.append(f"{len(back)}. {x['t']}" + (f"（{x.get('z') or ''}）" if en else "") + (f" [p.{x['page']}]" if x.get("page") else ""))  # i18n-ok 標點
    if not back:
        send({"done": True, "data": {"fixes": []}})
        return
    paper = docmap.pages_block(ws, sorted({x["page"] for p in t["parts"] for x in p["lines"] if x["id"] in only and x.get("page")})[:3], 3500) if only else d.body(48000)
    pics = _shown(ws, t, only or None, 2 if only else 6)
    text = d.local((P.CHECK_EN if en else P.CHECK_ZH).format(title=d.title, lang=d.lang)) + _seen(d, pics) + d.local("\n講稿：\n") + "\n".join(rows) + (d.local(P.TEXT) + paper if paper else "")  # i18n-ok 提示詞
    raw, used = "", ""
    for mid in dict.fromkeys([other(asked) if not body.get("same") else None, asked]):
        if mid is None and raw:
            continue
        ecfg, m = aistream.engine(mid or asked, "low" if only else "medium")
        used = m.get("label") or chat_models.label(m)
        send({"step": "check", "model": used, "n": len(back)})
        try:
            raw = _ask(ecfg, text, ws, cancel, d.local(P.SYSTEM), pics)
            break
        except engines.EngineError as e:  # 另一家沒登入、額度用完：改用原來那個
            if mid == asked or mid is None:
                raise
            log.warning("講稿校對：%s 不能用，改用原本的模型（%s）", used, str(e)[-200:])  # i18n-ok 記錄
    if cancel.is_set():
        return
    fixes = []
    for o, _end in objects(raw, last=True):
        n, s = _int(o.get("n"), 0, 99999), re.sub(r"\s*[\[(（]pp?\.\s*\d[^\])）]{0,16}[\])）]\s*$", "", _s(o.get("t"), MINE))  # 有時候把後面標的頁碼也抄回來（i18n-ok 標點）
        if not 1 <= n <= len(back) or not s:
            continue
        lid, was = back[n - 1]
        s = s if en else d.fix(s)
        if plain(s) != plain(was):
            fixes.append({"id": lid, "was": was, "t": s, "z": d.fix(_s(o.get("zh"), MINE)) if en else "", "why": d.fix(_s(o.get("why"), 160)), "kind": "fact" if o.get("kind") == "fact" else "en" if en else "zh"})
    if only:  # 讀者自己改的句子：只回建議，要不要用由他決定
        send({"done": True, "data": {"fixes": fixes}})
        return

    def fn(cur):
        done = []
        for p in cur["parts"]:
            for x in p["lines"] + ([p["next"]] if p.get("next") else []):
                lid = x.get("id") or p["id"] + ":next"
                f = next((y for y in fixes if y["id"] == lid), None)
                if f and x["t"] == f["was"]:  # 校對的時候讀者自己改過的，以讀者的為準
                    done.append({**f, "was_z": x.get("z") or ""})
                    x["t"] = f["t"]
                    if f["z"]:
                        x["z"] = f["z"]
        cur["fixes"] = done[-KEEP_FIXES:]
        cur["checked"] = {"model": used, "at": now_iso(), "n": len(done)}
        cur["updated"] = now_iso()
    send({"done": True, "data": _change(ws, t["id"], fn)})


# ---------- 改一段、改幾句 ----------
def edit(ws: Workspace, body: dict, cancel, send) -> None:
    """只回改好的句子，不存：頁面套用上去（可以復原）再整份存。"""
    t = get(ws, str(body.get("id") or ""))
    d, en = Doc(ws), t["lang"] == "en"
    text, _ids, back = code_of(t)
    codes = [back[x] for x in body.get("lines") or [] if x in back]
    if not codes:
        raise ValueError(tr("找不到這份講稿"))
    how = P.HOW.get(str(body.get("how") or "")) or _s(body.get("text"), 800)
    if not how:
        raise ValueError(tr("請輸入要怎麼修改"))
    pages = sorted({x["page"] for p in t["parts"] for x in p["lines"] if x["id"] in (body.get("lines") or []) and x.get("page")} | {n for p in t["parts"] if any(x["id"] in (body.get("lines") or []) for x in p["lines"]) for n in p["pages"]})[:6]
    ask = P.EDIT.format(title=d.title, what=what(t), which="、".join(codes), how=how, shape=P.SHAPE_EN if en else P.SHAPE_ZH)  # i18n-ok 標點
    ecfg, _m = aistream.engine(body.get("model"), "low")
    pics = _shown(ws, t, set(body.get("lines") or []), 2) if sees(ecfg) else []
    raw = _ask(ecfg, d.local(ask + (P.EN if en else P.ZH)) + _seen(d, pics) + d.local("\n講稿：\n") + text + d.local("\n論文相關頁的文字：\n") + docmap.pages_block(ws, pages or [1], 3500), ws, cancel, d.local(P.SYSTEM), pics)  # i18n-ok 提示詞
    if cancel.is_set():
        return
    b, out = Builder({"lang": t["lang"], "parts": [], "words": []}, _figures(ws), len(docmap.page_texts(ws)), d.fix), []
    for o, _end in objects(raw, last=True):
        x = b.line(o) if "say" in o else None
        if x:
            out.append(x)
    if not out:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    keep_figs([x for p in t["parts"] for x in p["lines"] if x["id"] in back and back[x["id"]] in codes], out)
    send({"done": True, "data": {"lines": out}})


def keep_figs(old: list[dict], new: list[dict]) -> None:
    """改寫回來的句子沒寫對著哪張圖：照順序對回原本的那一句，圖和指著的位置留著。換了一張圖的不動它。"""
    for i, x in enumerate(new):
        was = old[min(len(old) - 1, i * len(old) // max(1, len(new)))].get("fig") if old else None
        if not was:
            continue
        now = x.get("fig")
        if not now or (now["p"] == was["p"] and now["r"] == was["r"] and not now.get("b")):
            x["fig"] = was


# ---------- 討論 ----------
def ask(ws: Workspace, body: dict, cancel, send) -> None:
    t = get(ws, str(body.get("id") or ""))
    q = str(body.get("q") or "").strip()[:4000]
    if not q:
        raise ValueError(tr("請輸入問題"))
    d, en = Doc(ws), t["lang"] == "en"
    text, ids, back = code_of(t)
    send({"map": ids})
    sel = [back[x] for x in body.get("lines") or [] if x in back]
    system = d.local(P.ASK.format(title=d.title, what=what(t), min=t.get("min") or 15, lang=d.lang) + "\n改寫時守著這份講稿的寫法：\n" + (P.EN if en else P.ZH))  # i18n-ok 提示詞
    form = d.local(P.ASK_FORM.format(shape=P.ASK_SHAPE_EN if en else P.ASK_SHAPE_ZH, example=P.ASK_EX_EN if en else P.ASK_EX_ZH))  # 放在最後面：前面的全文很長，寫在開頭的格式會被忘掉
    shown = _shown(ws, t, set(body.get("lines") or []), 2)
    past = "".join(f"\n學生：{x['q'][:1200]}\n你：{x['a'][:2400]}\n" for x in (t.get("chat") or [])[-6:] if x.get("a"))  # i18n-ok 提示詞
    ecfg, m = aistream.engine(body.get("model"), "low")
    pics = shown if sees(ecfg) else []
    send({"model": m.get("label") or chat_models.label(m)})
    prompt = (d.local(P.TEXT) + d.body(56000) + d.local("\n\n目前的講稿：\n") + text + (d.local("\n\n前面聊過的：") + past if past else "")  # i18n-ok 提示詞
              + (d.local("\n\n他正在看的句子：") + "、".join(sel) if sel else "")  # i18n-ok 提示詞
              + (d.local("\n他選起來的字：「") + _s(body.get("quote"), 600) + "」" if body.get("quote") else "") + "\n" + _seen(d, pics) + form + d.local("\n學生：") + q)  # i18n-ok 提示詞
    out = ""
    for piece in chat.stream(ecfg, prompt, ws.root, cancel, images=[str(f) for _g, f in pics], live={"tools": "", "system": system}):
        if cancel.is_set():
            break
        out += piece
        send({"t": piece})
    out = out.strip()
    if not out:
        if cancel.is_set():
            return
        raise ValueError(tr("AI 沒有回答"))
    row = {"id": _new("m"), "q": q, "a": out if en else d.fix(out), "at": now_iso(), "map": {k: v for k, v in ids.items() if re.search(rf"(?<!\d){k}(?!\d)", out)}, "model": m.get("label") or ""}

    def fn(cur):
        cur["chat"] = ((cur.get("chat") or []) + [row])[-KEEP_CHAT:]
    _change(ws, t["id"], fn)
    send({"done": True, "data": row})


def forget(ws: Workspace, body: dict) -> dict:
    """清掉討論（全部，或只清一則）。"""
    mid = body.get("msg")

    def fn(cur):
        cur["chat"] = [x for x in cur.get("chat") or [] if mid and x.get("id") != mid]
    return {"talk": _change(ws, str(body.get("id") or ""), fn)}


# ---------- 模擬提問 ----------
def _answers(o: dict, en: bool, fix) -> list[dict]:
    out = []
    for k in ("short", "full", "unsure"):
        s = _s(o.get(k), 1600)
        if s:
            out.append({"k": k, "t": s if en else fix(s), **({"z": fix(_s(o.get(k + "_zh"), 1600))} if en else {})})
    return out


def quiz(ws: Workspace, body: dict, cancel, send) -> None:
    t = get(ws, str(body.get("id") or ""))
    d, en, n = Doc(ws), t["lang"] == "en", _int(body.get("n"), 3, 15, 8)
    first = P.FIRST.get(t.get("kind"), P.FIRST["method"]).split()
    order = [k for k in ([body.get("focus")] if body.get("focus") in P.ASKING else first + [k for k in P.ASKING if k not in first])]
    kinds_ = "\n".join(f"  {k}：{P.ASKING[k]}" for k in order)  # i18n-ok 提示詞
    text, _ids, _back = code_of(t)
    asked = [x["q"] for x in t.get("quiz") or []]
    prompt = (d.local(P.QUIZ.format(title=d.title, n=n, what=what(t), kinds="\n" + kinds_, shape=P.QUIZ_EN if en else P.QUIZ_ZH)) + d.local(P.EN if en else P.ZH)
              + (d.local("\n已經問過、不要重複的：\n") + "\n".join("- " + x for x in asked[-24:]) if asked and body.get("more") else "")  # i18n-ok 提示詞
              + d.local("\n\n他的講稿：\n") + text + d.local(P.TEXT) + d.body(56000))  # i18n-ok 提示詞
    ecfg, m = aistream.engine(body.get("model"), "low")
    send({"step": "write", "model": m.get("label") or chat_models.label(m)})
    raw, at, out, total = "", 0, [], len(docmap.page_texts(ws))

    def take(o):
        q, a = _s(o.get("q"), 600), _answers(o, en, d.fix)
        if not q or not a:
            return
        p = _int(o.get("page"), 0, 99999)
        x = {"id": _new("q"), "q": plain(q) if en else d.fix(q), "kind": o.get("kind") if o.get("kind") in P.ASKING else "", "why": d.fix(_s(o.get("why"), 80)), "a": a, **({"z": d.fix(_s(o.get("q_zh"), 600))} if en else {}), **({"page": p} if 1 <= p <= total else {})}
        out.append(x)
        send({"q": x})
    for piece in chat.stream(ecfg, prompt, ws.root, cancel, live={"tools": "", "system": d.local(P.SYSTEM)}):
        if cancel.is_set():
            return
        raw += piece
        if "}" not in piece:
            continue
        for o, end in objects(raw, at):
            at = end
            take(o)
    for o, _end in objects(raw, at, last=True):
        take(o)
    if cancel.is_set():
        return
    if not out:
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))

    def fn(cur):
        cur["quiz"] = (((cur.get("quiz") or []) if body.get("more") else []) + out)[-40:]
    send({"done": True, "data": _change(ws, t["id"], fn).get("quiz")})


def judge(ws: Workspace, body: dict, cancel, send) -> None:
    t = get(ws, str(body.get("id") or ""))
    q = next((x for x in t.get("quiz") or [] if x.get("id") == body.get("q")), None)
    mine = str(body.get("text") or "").strip()[:4000]
    if q is None or len(mine) < 2:
        raise ValueError(tr("請先輸入回答"))
    d, en = Doc(ws), t["lang"] == "en"
    prompt = d.local(P.JUDGE.format(title=d.title, lang=d.lang, what=what(t), zh='"better_zh": 中文意思, ' if en else "", fix="英文的錯誤，最多五個；他用中文回答就給空陣列" if en else "用詞不當的地方，最多三個", next_zh=', "next_zh": 中文意思' if en else ""))  # i18n-ok 提示詞
    prompt += d.local("\n問題：") + q["q"] + d.local("\n參考回答：") + " ".join(a["t"] for a in q["a"][:2]) + d.local("\n他的回答：") + mine + d.local(P.TEXT) + docmap.pages_block(ws, [q["page"]] if q.get("page") else [1], 5000)  # i18n-ok 提示詞
    ecfg, _m = aistream.engine(body.get("model"), "low")
    o = aijson.first(_ask(ecfg, prompt, ws, cancel, d.local(P.SYSTEM)), "{")
    if cancel.is_set():
        return
    if not isinstance(o, dict) or not (o.get("good") or o.get("miss") or o.get("better")):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    keep = (lambda s: s) if en else d.fix
    got = {"text": mine, "score": _int(o.get("score"), 0, 100, 0), "good": d.fix(_s(o.get("good"), 200)), "miss": d.fix(_s(o.get("miss"), 300)), "better": keep(_s(o.get("better"), 1600)), "better_z": d.fix(_s(o.get("better_zh"), 1600)) if en else "",
           "fix": [{"from": _s(x.get("from"), 200), "to": _s(x.get("to"), 200), "why": d.fix(_s(x.get("why"), 100))} for x in (o.get("fix") if isinstance(o.get("fix"), list) else [])[:5] if isinstance(x, dict) and _s(x.get("to"), 200)],
           "next": keep(_s(o.get("next"), 400)), "next_z": d.fix(_s(o.get("next_zh"), 400)) if en else "", "at": now_iso()}

    def fn(cur):
        for x in cur.get("quiz") or []:
            if x.get("id") == q["id"]:
                x["mine"] = got
    _change(ws, t["id"], fn)
    send({"done": True, "data": got})


def look(ws: Workspace, body: dict, cancel, send) -> None:
    """查一個英文字：音標、念法、在這一句裡的意思、例句。"""
    w, s = _s(body.get("w"), 80), _s(body.get("s"), 600)
    if not w:
        raise ValueError(tr("請先選取要查的字"))
    d = Doc(ws)
    ecfg, _m = aistream.engine(body.get("model"), "low")
    o = aijson.first(_ask(ecfg, d.local(P.WORD.format(w=w, s=plain(s), lang=d.lang)), ws, cancel, d.local(P.SYSTEM)), "{")
    if not isinstance(o, dict) or not o.get("zh"):
        raise ValueError(tr("AI 回應格式不正確，請重試或更換模型"))
    send({"done": True, "data": {"w": _s(o.get("w"), 80) or w, "ipa": _s(o.get("ipa"), 60), "say": _s(o.get("say"), 60), "z": d.fix(_s(o.get("zh"), 80)), "ex": _s(o.get("ex"), 300), "ex_z": d.fix(_s(o.get("ex_zh"), 300)), "note": d.fix(_s(o.get("note"), 160))}})


WORK = {"make": make, "check": check, "edit": edit, "ask": ask, "quiz": quiz, "judge": judge, "word": look}
_busy: set[tuple[str, str]] = set()
_lock = threading.Lock()


def handle(handler, ws: Workspace, sub: str, body: dict):
    """POST /api/p/<id>/talk（存、刪、復原）和 /talk/<做什麼>（請 AI，一行一個 JSON 送回來）。"""
    if not sub:
        op = body.get("op")
        if op == "save":
            return handler._json(200, save(ws, body))
        if op == "delete":
            return handler._json(200, delete(ws, str(body.get("id") or "")))
        if op == "restore":
            return handler._json(200, restore(ws, body.get("talk") if isinstance(body.get("talk"), dict) else {}))
        if op == "forget":
            return handler._json(200, forget(ws, body))
        raise ValueError(tr("找不到這份講稿"))
    fn = WORK.get(sub)
    if fn is None:
        raise ValueError(tr("找不到這份講稿"))
    key = (ws.id, sub)
    if sub in ("make", "quiz") or (sub == "check" and not body.get("only")):  # 同一份文件同一件事一次一個：連按兩下不要寫出兩份
        with _lock:
            if key in _busy:
                raise ValueError(tr("正在產生中"))
            _busy.add(key)
    try:
        aistream.serve(handler, lambda cancel, send: fn(ws, body, cancel, send), "talk/" + sub)
    finally:
        with _lock:
            _busy.discard(key)
