"""文獻之間的關係，全部在這台算（每份文件、每一頁一個詞的向量，TF-IDF），不用 AI、不連網：
- atlas(lib)               文獻地圖：兩兩多像、分成幾群、每一群叫什麼。
- passages(lib, ws, …)     相關段落：文獻庫裡別的文件，哪一頁哪一段和現在這一頁（或選起來的字）最相關，連位置一起給（畫面上直接剪那一塊出來）。
文字用 search.py 已經快取好的那一份；算過的詞也記在記憶體裡，文件沒變就不重算。"""
from __future__ import annotations

import math
import re
import threading
from collections import Counter, defaultdict
from pathlib import Path

from . import insight, library, paths, radar, search
from .store import read_json

_WORD = re.compile(r"[a-z][a-z\-]{2,}|[\u3400-\u9fff]{2,}")  # i18n-ok 字元範圍
_CUT = re.compile(r"(?<=[.!?。！？；])\s*(?=[A-Z0-9「『(\[\u3400-\u9fff])")  # i18n-ok 標點
STOP = radar.STOP | set("""et al fig figure figures table tables section equation eq ref references page pages chapter lecture slide slides example examples copyright university professor department email
given let denote following follows thus hence therefore since because where whose respectively case cases value values function functions point points used one two three also may must should would could
see shown consider define defined compute computed obtain obtained result results introduction conclusion related work appendix arxiv preprint published conference proceedings ieee acm springer http https www com org
alpha beta gamma delta epsilon zeta eta theta iota kappa lambda sigma tau phi chi psi omega rho mathcal mathbf mathbb mathrm operatorname boldsymbol frac sum left right begin end hat bar tilde partial nabla infty cdot times leq geq neq approx forall exists text textbf quad qquad aligned sqrt ldot ldots cdots vdots ddots dots bmatrix pmatrix matrix cases prime vec dot ell langle rangle lvert rvert lvert max min log exp arg argmax argmin""".split())
_lock = threading.Lock()
_docs: dict[str, tuple[int, list, Counter]] = {}  # 文件資料夾 → （那份頁面清單是哪一個物件, [(頁, 詞)], 整份的詞）


def words(text: str) -> list[str]:
    out = []
    for w in _WORD.findall((text or "").lower()):
        if w[0] > "\u3000":
            out += [w[i:i + 2] for i in range(len(w) - 1)]
        elif w in ("bayes", "gauss", "analysis", "series", "loss", "bias"):
            out.append(w)
        elif w not in STOP:
            w = w.strip("-")
            w = w[:-3] + "y" if w.endswith("ies") and len(w) > 5 else w[:-1] if w.endswith("s") and not w.endswith(("ss", "us", "is")) and len(w) > 4 else w
            if w not in STOP and len(w) > 2:
                out.append(w)
    return out


def _bag(root: Path) -> tuple[list, Counter]:
    pages = search._paper_pages(root)
    with _lock:
        hit = _docs.get(str(root))
        if hit and hit[0] == id(pages):
            return hit[1], hit[2]
    per = [(n, Counter(words(shown))) for n, shown, _ in pages]
    whole: Counter = Counter()
    for _, c in per:
        whole.update(c)
    if len(per) > 9 and sum(whole.values()) < 130 * len(per):  # 投影片：每一頁都印著的頁首頁尾（課名、老師、學校）不算內容
        on = Counter(w for _, c in per for w in c)
        for w in [w for w, k in on.items() if k > len(per) * .65]:
            whole.pop(w, None)
            for _, c in per:
                c.pop(w, None)
    with _lock:
        if len(_docs) > 2000:
            _docs.clear()
        _docs[str(root)] = (id(pages), per, whole)
    return per, whole


def _all(lib) -> list[tuple]:
    """[(ws, 標題, 摘要, 分類, 每頁的詞, 整份的詞)]：沒有抽取文字的只看標題和摘要。"""
    out = []
    for ws in lib.all():
        m = {**((ws.load("paper") or {}).get("meta") or {}), **{k: v for k, v in ((ws.load("item") or {}).get("meta_override") or {}).items() if v}}
        t, a = library.nice_title(str(m.get("title_en") or m.get("title_zh") or ""), str(m.get("source") or "")), str(m.get("abstract_en") or m.get("abstract_zh") or "")
        per, whole = _bag(Path(ws.root))
        c = Counter(whole)
        for w in words(t):
            c[w] += 6
        for w in words(a):
            c[w] += 2
        out.append((ws, t, a, per, c))
    return out


def _idf(bags: list[Counter]) -> dict[str, float]:
    df: Counter = Counter()
    for c in bags:
        df.update(c.keys())
    n = len(bags)
    return {w: math.log((n + 1) / (d + .4)) for w, d in df.items()}


def _vec(c: Counter, idf: dict, top: int = 0) -> dict[str, float]:
    v = {w: (1 + math.log(k)) * idf.get(w, 0) for w, k in c.items() if idf.get(w, 0) > .12}
    if top and len(v) > top:
        v = dict(sorted(v.items(), key=lambda kv: -kv[1])[:top])
    size = math.sqrt(sum(x * x for x in v.values())) or 1
    return {w: x / size for w, x in v.items()}


def _pairs(vecs: list[dict]) -> dict[tuple[int, int], float]:
    where = defaultdict(list)
    for i, v in enumerate(vecs):
        for w, x in v.items():
            where[w].append((i, x))
    out: dict = defaultdict(float)
    for rows in where.values():
        if len(rows) > 90:
            continue
        for a in range(len(rows)):
            i, x = rows[a]
            for j, y in rows[a + 1:]:
                out[(i, j)] += x * y
    return out


def groups(n: int, links: list[tuple[int, int, float]]) -> list[int]:
    """標籤傳播：每個點跟連得最重的那一群走，穩定了就停。順序固定，同樣的資料每次分出來都一樣。"""
    near = defaultdict(list)
    for i, j, w in links:
        near[i].append((j, w))
        near[j].append((i, w))
    tag, order = list(range(n)), sorted(range(n), key=lambda i: (-sum(w for _, w in near[i]), i))
    for _ in range(40):
        moved = False
        for i in order:
            if not near[i]:
                continue
            score: dict = defaultdict(float)
            for j, w in near[i]:
                score[tag[j]] += w
            best = max(sorted(score), key=lambda k: (score[k], k == tag[i], -k))
            if best != tag[i] and score[best] > score.get(tag[i], 0) + 1e-9:
                tag[i], moved = best, True
        if not moved:
            break
    return tag


def atlas(lib) -> dict:
    rows = _all(lib)
    n = len(rows)
    if not n:
        return {"nodes": [], "links": [], "groups": []}
    bags = [r[4] for r in rows]
    idf = _idf(bags)
    vecs = [_vec(c, idf, 160) for c in bags]
    near = defaultdict(list)
    cats = {r[0].id: [t for t in (r[0].load("item") or {}).get("tags") or []] for r in rows}
    pair = _pairs(vecs)
    for i in range(n):  # 自己放在同一個分類的，本來就覺得是一類：拉近一點
        for j in range(i + 1, n):
            if set(cats[rows[i][0].id]) & set(cats[rows[j][0].id]):
                pair[(i, j)] = pair.get((i, j), 0) + .06
    for (i, j), s in pair.items():
        if s > .066:
            near[i].append((s, j))
            near[j].append((s, i))
    keep = {}
    for i, xs in near.items():
        for s, j in sorted(xs, reverse=True)[:4]:  # 每一份最多連四條，圖才看得清楚
            if s < max(xs)[0] * .3:
                break
            keep[(min(i, j), max(i, j))] = round(s, 4)
    links = [(i, j, s) for (i, j), s in sorted(keep.items())]
    tag = groups(n, links)
    teams = defaultdict(list)
    for i, k in enumerate(tag):
        teams[k].append(i)
    lead: dict[str, int] = {}
    for k in sorted(teams, key=lambda k: -len(teams[k])):  # 同一個分類被分成好幾群的，接回大的那一群
        top = Counter(t for i in teams[k] for t in cats[rows[i][0].id]).most_common(1)
        if not top or top[0][1] < len(teams[k]) * .7 or len(teams[k]) < 2:
            continue
        if top[0][0] in lead:
            teams[lead[top[0][0]]] += teams.pop(k)
        else:
            lead[top[0][0]] = k
    out, used = [], set()
    for k, ids in sorted(teams.items(), key=lambda kv: -len(kv[1])):
        if len(ids) < 2:
            continue
        name = _name([rows[i] for i in ids], [vecs[i] for i in ids], cats, used)
        used.add(name.lower())
        out.append({"name": name, "ids": [rows[i][0].id for i in ids]})
    return {"nodes": [r[0].id for r in rows], "links": [[rows[i][0].id, rows[j][0].id, s, _shared(vecs[i], vecs[j], rows[i][3], rows[j][3])] for i, j, s in links], "groups": out}


def _shared(a: dict, b: dict, pa: list, pb: list) -> list[str]:
    """兩份都有、最能說明它們相關的詞。只在圖裡、例子裡出現過一次的不算（至少兩頁都提到）。"""
    def often(w: str, pages: list) -> bool:
        return len(pages) < 4 or sum(w in c for _, c in pages) > 1
    got = []
    for w, _ in sorted(((w, x * b[w]) for w, x in a.items() if w in b and (len(w) > 3 or w[0] > "\u3000")), key=lambda kv: -kv[1])[:14]:
        if often(w, pa) and often(w, pb):
            got.append(w)
        if len(got) > 1:
            break
    return got


def _name(rows: list, vecs: list[dict], cats: dict, used: set) -> str:
    """一群的名稱：大部分是同一個分類就用分類名；不然用標題裡大家都有的說法；再不然用最有代表性的兩個詞。"""
    mine = Counter(t for r in rows for t in cats.get(r[0].id, []))
    for t, k in mine.most_common(2):
        if k >= len(rows) * .7 and t.lower() not in used:
            return t
    for g in radar.suggest([{"t": r[1], "abs": r[2]} for r in rows], 3):
        if g.lower() not in used:
            return g[:1].upper() + g[1:]
    if len(rows) < 3:
        return ""  # 兩份而已，也沒有共同的說法：不硬取名稱
    both: Counter = Counter()
    for v in vecs:
        both.update(v)
    pick = [w for w, _ in both.most_common(30) if w[0] > "\u3000" or (len(w) > 4 and re.search(r"[aeiouy]", w))]
    return " · ".join(pick[:2])


# ---------- 相關段落 ----------
def _where(root: Path, page: int, text: str, seen: list[str] = ()) -> tuple[list[float], list[list[float]]] | None:
    """這段字在頁面上的位置（0–1）和裡面對上的詞各在哪：抽取時存的每個字的框，照順序接起來找。"""
    try:
        chars = read_json(paths.derived(root, "extract") / f"page-{page:03d}.chars.json", None)
    except ValueError:
        return None
    if not isinstance(chars, list):
        return None
    flat, at = [], []
    for i, c in enumerate(chars):
        for x in insight.norm(str(c[0])) if isinstance(c, list) and len(c) == 5 else "":
            flat.append(x)
            at.append(i)
    whole, want = "".join(flat), insight.norm(text)
    for probe in (want, want[:60], want[len(want) // 3:len(want) // 3 + 40]):
        i = whole.find(probe) if len(probe) > 11 else -1
        if i >= 0:
            j = min(len(at) - 1, i + (len(want) if probe is want else max(len(probe), len(want))) - 1)
            return _box(chars[at[i]:at[j] + 1]), _marks(whole, at, chars, i, j, seen)
    return None


def _box(cs: list) -> list[float]:
    return [round(min(c[1] for c in cs), 4), round(min(c[2] for c in cs), 4), round(max(c[3] for c in cs), 4), round(max(c[4] for c in cs), 4)]


def _marks(whole: str, at: list[int], chars: list, i: int, j: int, seen) -> list[list[float]]:
    """對上的詞在這一段裡的框（一個詞跨兩行就兩個框）。"""
    out = []
    for w in seen:
        k = whole.find(insight.norm(w), i, j + 1)
        for _ in range(3):
            if k < 0 or len(out) > 15:
                break
            cs, line = chars[at[k]:at[min(len(at) - 1, k + len(insight.norm(w)) - 1)] + 1], []
            for c in cs:
                if line and abs(c[2] - line[-1][2]) > .012:
                    out.append(_box(line))
                    line = []
                line.append(c)
            if line:
                out.append(_box(line))
            k = whole.find(insight.norm(w), k + 1, j + 1)
    return out


def _best(shown: str, q: dict[str, float]) -> tuple[str, list[str]]:
    """一頁裡最對得上的那一小段（兩三句、四十個字詞上下），還有對上的詞。"""
    cut = [s for s in _CUT.split(shown) if s.strip()] or [shown]
    parts = []
    for s in cut:  # 沒有標點的投影片、很長的句子：切成大約三十個詞一段
        w = s.split(" ")
        parts += [" ".join(w[i:i + 34]) for i in range(0, len(w), 34)] if len(w) > 52 else [s]
    best = (0.0, "", [])
    for i in range(len(parts)):
        text = ""
        for j in range(i, min(len(parts), i + 3)):
            text = (text + " " + parts[j]).strip()
            seen = {w for w in words(text) if w in q}
            dull = min(.6, sum(c.isdigit() for c in text) / max(1, len(text)) * 2.4)  # 整段都是數字的多半是表格裡的一列
            score = (1 - dull) * sum(q[w] for w in seen) / math.sqrt(max(24, len(text.split(" ")) + sum(c > "\u3000" for c in text) / 2))
            if score > best[0] and len(text) <= 420:
                best = (score, text, sorted(seen, key=lambda w: -q[w]))
    return best[1] or shown[:300], best[2][:8]


def passages(lib, ws, page: int, sel: str = "", limit: int = 5) -> list[dict]:
    rows = _all(lib)
    idf = _idf([r[4] for r in rows] or [Counter()])
    per, _ = _bag(Path(ws.root))
    ask = Counter(words(sel)) if len((sel or "").strip()) > 3 else next((c for n, c in per if n == page), Counter())
    fresh = {w: math.log(len(rows) + 1.5) for w in ask if w not in idf}  # 這份不在文獻庫裡（擴充功能開的）時，它自己的詞可能沒有權重
    q = _vec(ask, {**idf, **fresh}, 48)
    if len(q) < (1 if sel else 4):
        return []
    found = []
    for other, title, _, pages, _ in rows:
        if other.id == ws.id:
            continue
        top = (0.0, 0)
        for n, c in pages:
            hit = [w for w in q if w in c]
            if len(hit) < (1 if sel else 3):
                continue
            size = math.sqrt(sum(((1 + math.log(k)) * idf.get(w, 0)) ** 2 for w, k in c.items())) or 1
            s = sum(q[w] * (1 + math.log(c[w])) * idf.get(w, 0) for w in hit) / size
            if s > top[0]:
                top = (s, n)
        if top[1]:
            found.append((top[0], top[1], other, title))
    found.sort(key=lambda x: -x[0])
    out = []
    for s, n, other, title in found[:limit]:
        if s < (.05 if sel else .1) or s < found[0][0] * .34:
            break
        shown = next((t for p, t, _ in search._paper_pages(Path(other.root)) if p == n), "")
        text, seen = _best(shown, q)
        spot = _where(Path(other.root), n, text, seen)
        out.append({"id": other.id, "title": title, "page": n, "text": text, "words": seen, "rect": spot[0] if spot else None, "marks": spot[1] if spot else [], "score": round(s, 3)})
    return out
