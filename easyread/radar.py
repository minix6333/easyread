"""新論文雷達：照訂的主題去 arXiv 找最近的論文，和文獻庫裡讀過的比一比，像的排前面（js/library/radar.js 一張一張甩）。

記在文獻庫的 _radar.json（跟著雲端同步）：{"topics": [主題], "cats": [arXiv 分類], "gone": {編號: 時間}（看過的）, "later": [稍後再看的論文]}。
arXiv 的結果放本機快取三個小時（它要求不要一直問）。只送出主題的字，不送文獻庫的內容；和你讀過的像不像是在這台電腦上算的。
"""
from __future__ import annotations

import math
import re
import time
import urllib.parse
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

from . import aistream, chat_models, config, langs, paths, sources, tw
from .i18n import tr
from .log import log
from .prompts import localize
from .store import dir_lock, read_json, write_json_atomic

FILE = "_radar.json"
API = "https://export.arxiv.org/api/query"
CATS = ["cs.CV", "cs.LG", "cs.AI", "cs.CL"]
FRESH, SHOW, KEEP_GONE = 3 * 3600, 40, 1500
_NS = {"a": "http://www.w3.org/2005/Atom", "x": "http://arxiv.org/schemas/atom"}
_WORD = re.compile(r"[a-z][a-z0-9\-]{2,}")
STOP = set("""the and for with that this from are our which can has have been was were will not but its their these those than then such into over under between via using use used uses based
we you they also more most other both each all any some new novel propose proposed present show shows results result method methods approach approaches paper work model models data training task tasks
performance state art however while where when how what why across without within towards toward through achieve achieves existing recent different various first two three one large high low better
significantly github https code available project page effective efficient demonstrate experiments extensive outperforms improve improves improved provide address problem problems framework learning deep neural network networks analysis overview study survey toward
during training-time machine computational overhead cost costs process computer artificial intelligence time number set real world end key early multiple single small order same both even still often well main full general complex simple specific important
authors university department figure table section preprint appendix powerpoint presentation microsoft word slides lecture chapter homework assignment midterm final exam solution solutions note notes copy draft untitled""".split())
SAY = (
    "用{lang}摘要這篇論文，讀者是同領域的研究生。分成四段，每段前以粗體標示：**研究問題**、**方法**、**結果**、**適用與限制**；"  # i18n-ok 提示詞
    "每段一到兩句，讓沒看過摘要的人也懂，專有名詞保留英文。只根據摘要，摘要未提及的內容不要推測。" + aistream.STYLE + "\n\n標題：{t}\n摘要：{s}"  # i18n-ok 提示詞
)


def load(root: Path) -> dict:
    d = read_json(Path(root) / FILE, {})
    d = d if isinstance(d, dict) else {}
    return {"topics": [x for x in d.get("topics") or [] if isinstance(x, str)][:12], "cats": [x for x in d.get("cats") or CATS if isinstance(x, str)][:8] or CATS,
            "gone": d.get("gone") if isinstance(d.get("gone"), dict) else {}, "later": [x for x in d.get("later") or [] if isinstance(x, dict) and x.get("id")][:200]}


def _save(root: Path, change) -> dict:
    with dir_lock(paths.lib_lock(root)):
        d = load(root)
        change(d)
        if len(d["gone"]) > KEEP_GONE:
            d["gone"] = dict(sorted(d["gone"].items(), key=lambda kv: -kv[1])[:KEEP_GONE])
        write_json_atomic(Path(root) / FILE, d)
    return d


# ---------- 和文獻庫像不像 ----------
def words(text: str) -> list[str]:
    return [w for w in _WORD.findall(str(text or "").lower()) if w not in STOP]


def suggest(papers: list[dict], n: int = 8) -> list[str]:
    """從讀過的標題、摘要裡挑常出現的兩三個字的說法（active learning、object detection…）：一篇算一次。"""
    seen: Counter = Counter()
    docs: Counter = Counter()
    titled: Counter = Counter()  # 有幾篇把它放在標題裡：真的是主題的說法，至少有一篇標題會寫
    for p in papers:
        mine, whole = set(), set()
        for part, w in ((p.get("t"), 2), (p.get("abs"), 1)):
            toks = re.findall(r"[A-Za-z][A-Za-z0-9\-]+", re.sub(r"https?://\S+|\b\S+\.(?:com|org|io)\S*", " . ", str(part or "")))
            low = [t.lower() for t in toks]
            for k in (2, 3):
                for i in range(len(low) - k + 1):
                    g = low[i:i + k]
                    heads = {"learning", "network", "networks", "model", "models", "training"}
                    if any(len(x) < 3 for x in g) or any(x in STOP and x not in heads for x in g) or g[0] in heads:
                        continue
                    mine.add((" ".join(g), w))
                    after = low[i + k] if i + k < len(low) else ""
                    if w == 2 and (len(after) < 3 or (after in STOP and after not in heads)):  # 標題裡後面還接著別的實詞的（end-to-end dynamic｜optimization）只是半截
                        whole.add(" ".join(g))
        for g, w in mine:
            seen[g] += w
        docs.update({g for g, _ in mine})
        titled.update(whole)
    out: list[str] = []
    for g, c in sorted(seen.items(), key=lambda kv: (-min(docs[kv[0]], 4), -kv[1]))[:120]:  # 好幾篇都講到的先
        if c < 3 or (not titled[g] and docs[g] < 3) or any(g in o or o in g for o in out):
            continue
        out.append(g)
        if len(out) >= n:
            break
    return out


class Taste:
    """文獻庫的口味：每一篇一個詞的向量（TF-IDF），新論文跟最像的那一篇比。"""

    def __init__(self, papers: list[dict]):
        self.papers = [p for p in papers if len(words(f"{p.get('t')} {p.get('abs')}")) > 3]
        df: Counter = Counter()
        bags = []
        for p in self.papers:
            bag = Counter(words(f"{p.get('t')} {p.get('t')} {p.get('abs')}"))
            bags.append(bag)
            df.update(bag.keys())
        self.n = max(1, len(bags))
        self.df = df
        self.vecs = [self._vec(b) for b in bags]

    def _vec(self, bag: Counter) -> dict[str, float]:
        v = {w: (1 + math.log(c)) * math.log(1 + self.n / (1 + self.df.get(w, 0))) for w, c in bag.items()}
        size = math.sqrt(sum(x * x for x in v.values())) or 1
        return {w: x / size for w, x in v.items()}

    def score(self, p: dict) -> tuple[float, dict | None]:
        v = self._vec(Counter(words(f"{p.get('t')} {p.get('t')} {p.get('abs')}")))
        best, who = 0.0, None
        for q, u in zip(self.papers, self.vecs):
            s = sum(x * u.get(w, 0) for w, x in v.items())
            if s > best:
                best, who = s, q
        return best, who


# ---------- arXiv ----------
def parse(xml: bytes) -> list[dict]:
    out = []
    for e in ET.fromstring(xml).findall("a:entry", _NS):
        get = lambda k: re.sub(r"\s+", " ", (e.findtext(f"a:{k}", "", _NS) or "")).strip()  # noqa: E731,B023
        m = sources.ARXIV_RE.search(get("id"))
        if not m or not get("title"):
            continue
        names = [re.sub(r"\s+", " ", (a.findtext("a:name", "", _NS) or "")).strip() for a in e.findall("a:author", _NS)]
        cats = [c.get("term") or "" for c in e.findall("a:category", _NS)]
        out.append({"id": re.sub(r"v\d+$", "", m.group(1)), "t": get("title"), "abs": get("summary")[:2600], "a": names[:4] + (["…"] if len(names) > 4 else []), "na": len(names), "at": get("published")[:10],
                    "c": [c for c in cats if re.fullmatch(r"[a-z\-]+(\.[A-Za-z\-]+)?", c)][:3], "note": re.sub(r"\s+", " ", e.findtext("x:comment", "", _NS) or "").strip()[:120]})
    return out


def query(topics: list[str], cats: list[str]) -> str:
    clean = [re.sub(r"[^\w\s\-]", " ", x).strip() for x in topics if x.strip()]
    q = " OR ".join(f'abs:"{x}"' for x in clean)
    c = " OR ".join(f"cat:{x}" for x in cats if re.fullmatch(r"[a-z\-]+(\.[A-Za-z\-]+)?", x))
    return f"({q}) AND ({c})" if q and c else (q or c)


def _fetch(root: Path, topics: list[str], cats: list[str], fresh: bool) -> tuple[list[dict], int]:
    f = paths.cache_dir(Path(root)) / "radar.json"
    q = query(topics, cats)
    d = read_json(f, {}) or {}
    if not fresh and d.get("q") == q and time.time() - d.get("at", 0) < FRESH:
        return d.get("items") or [], int(d["at"])
    try:
        xml, _, _ = sources._get(f"{API}?{urllib.parse.urlencode({'search_query': q, 'sortBy': 'submittedDate', 'sortOrder': 'descending', 'max_results': 120})}", "application/atom+xml", 40, 8_000_000)
        items = parse(xml)
    except (sources.SourceError, ET.ParseError) as e:
        log.info("雷達：arXiv 沒回來 %s", e)  # i18n-ok 記錄
        if d.get("items"):
            return d["items"], int(d.get("at", 0))
        raise ValueError(tr("無法連線到 arXiv，請稍後再試")) from e
    f.parent.mkdir(parents=True, exist_ok=True)
    write_json_atomic(f, {"q": q, "at": int(time.time()), "items": items})
    return items, int(time.time())


def _papers(lib) -> list[dict]:
    out = []
    for ws in lib.all():
        m = (ws.load("paper") or {}).get("meta") or {}
        if m.get("title_en") and (m.get("arxiv") or m.get("doi") or m.get("abstract_en")):
            out.append({"id": ws.id, "t": m.get("title_en"), "abs": m.get("abstract_en") or "", "s": m.get("short_zh") or "", "arxiv": str(m.get("arxiv") or "")})
    return out


def view(lib, fresh: bool = False) -> dict:
    st, mine = load(lib.root), _papers(lib)
    ideas = suggest(mine)
    topics = st["topics"] or ideas[:4]
    base = {"topics": st["topics"], "using": topics, "cats": st["cats"], "suggest": [x for x in ideas if x not in st["topics"]], "later": st["later"]}
    if not topics:
        return {**base, "items": [], "at": 0}
    items, at = _fetch(lib.root, topics, st["cats"], fresh)
    have = {re.sub(r"v\d+$", "", m.group(1)) for m in (sources.ARXIV_RE.search(p["arxiv"]) for p in mine) if m}
    later = {x["id"] for x in st["later"]}
    taste, out = Taste(mine), []
    for i, p in enumerate(items):
        if p["id"] in st["gone"] or p["id"] in have or p["id"] in later:
            continue
        s, who = taste.score(p)
        low = f"{p['t']} {p['abs']}".lower()
        out.append({**p, "s": round(s, 3), "hit": [x for x in topics if x.lower() in low][:3], **({"like": {"id": who["id"], "t": who["s"] or str(who["t"]).split(": ")[0][:60]}} if who and s > .13 else {}), "_": s + .16 * (1 - i / max(1, len(items)))})
    out.sort(key=lambda p: -p["_"])
    return {**base, "at": at, "left": len(out), "items": [{k: v for k, v in p.items() if k != "_"} for p in out[:SHOW]]}


def change(lib, body: dict) -> dict:
    op, now = body.get("op"), int(time.time())
    pid = str(body.get("id") or (body.get("item") or {}).get("id") or "")
    if op not in ("topics", "topic") and not sources.ARXIV_RE.fullmatch(pid):
        raise ValueError(tr("找不到這篇論文"))

    def do(d):
        if op == "topic":  # 加一個、拿掉一個。還沒自己選過主題時，畫面上用的是建議的那幾個（using）：從那裡開始改
            one = re.sub(r"\s+", " ", str(body.get("topic") or "")).strip()[:60]
            have = d["topics"] or [x for x in body.get("using") or [] if isinstance(x, str) and x.strip()]
            d["topics"] = [x for x in have if x != one][:12] if body.get("off") else list(dict.fromkeys([*have, one]))[:12] if one else have[:12]
        elif op == "topics":
            if isinstance(body.get("topics"), list):
                d["topics"] = list(dict.fromkeys(re.sub(r"\s+", " ", x).strip()[:60] for x in body["topics"] if isinstance(x, str) and x.strip()))[:12]
            if isinstance(body.get("cats"), list):
                d["cats"] = [x for x in body["cats"] if isinstance(x, str) and re.fullmatch(r"[a-z\-]+(\.[A-Za-z\-]+)?", x)][:8] or CATS
        elif op == "skip":
            d["gone"][pid] = now
            d["later"] = [x for x in d["later"] if x["id"] != pid]
        elif op == "later":
            it = body.get("item") or {}
            keep = {k: it.get(k) for k in ("id", "t", "abs", "a", "at", "c", "like") if it.get(k)}
            d["later"] = [keep] + [x for x in d["later"] if x["id"] != pid]
        elif op == "undo":
            d["gone"].pop(pid, None)
            d["later"] = [x for x in d["later"] if x["id"] != pid]
        else:
            raise ValueError(tr("不認得的種類"))
    d = _save(lib.root, do)
    return {"topics": d["topics"], "cats": d["cats"], "later": d["later"]}


def say(lib, body: dict, cancel, send) -> None:
    code = config.load().get("target") or "zh-TW"
    zh = tw.is_tw(code)
    lang = langs.reply_lang({"target": code})
    ecfg, m = aistream.engine(body.get("model"), "low")
    send({"model": chat_models.label(m)})
    text = SAY.format(lang=lang, t=str(body.get("t") or "")[:400], s=str(body.get("abs") or "")[:3000])
    got = aistream.ask(ecfg, localize(text if zh else tw.to_cn(text), code), lib.root, cancel, "")
    if not cancel.is_set():
        send({"done": True, "data": {"md": tw.to_tw(got) if zh else got}})


def handle_post(handler, lib, what: str, body: dict) -> None:
    if what == "say":
        return aistream.serve(handler, lambda cancel, send: say(lib, body, cancel, send), "radar")
    return handler._json(200, change(lib, body))
