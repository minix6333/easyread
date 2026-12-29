"""看了不忘：一篇論文記得多牢（js/common/memo.js；文獻庫的封面照這個褪色）。

存在文件的 memo.json（跟著雲端同步）：{"S": 穩定度（天）, "last": 上次回想, "log": [{"at", "text", "s": 0–1, "got": [第幾點], "part": [第幾點], "say", "fix"}]}
五個重點從「透視」的看懂那一頁來（xray.py）；還沒透視過就先做。讀者憑記憶寫一段，AI 對照五個重點說抓到哪幾個、漏了什麼、哪裡記錯。
還記得多少：R = 1 / (1 + t / 9S)，剛回想完是 1，過了 S 天剩九成。記得好，S 就拉長（隔越久還想得起來，拉得越長）；想不起來就縮短。
"""
from __future__ import annotations

from datetime import datetime, timezone

from . import aijson, aistream, chat_models, paths, xray
from .i18n import tr
from .store import Workspace, dir_lock, now_iso, read_json, write_json_atomic

DUE = .84   # 掉到這裡就該回想了
GRADE = (
    "讀者在沒有看原文的情況下，憑記憶寫下他還記得的《{title}》。請對照這五個重點，看他抓到了哪些。用{lang}。\n"  # i18n-ok 提示詞
    "輸出 {{\"got\": [完全講到的是第幾點，從 0 數], \"part\": [只講到一部分的], \"wrong\": 記錯的地方（四十字以內，沒有就空字串）, \"say\": 對他說的話（六十字以內：先說他記得最好的是哪一點，再說最值得補回來的是哪一點、怎麼記比較不會忘）}}\n"  # i18n-ok 提示詞
    "意思對就算，用字不同、沒講數字沒關係；沒寫到的就是沒寫到，不要替他補。\n\n重點：\n"  # i18n-ok 提示詞
)


def load(ws: Workspace) -> dict:
    d = read_json(ws.root / "memo.json", {})
    return d if isinstance(d, dict) else {}


def points(see: dict) -> list[dict]:
    """五個重點：以前卡在哪、關鍵的改動、怎麼做、換來什麼、代價。"""
    out = []
    if see.get("stuck"):
        out.append({"t": tr("以前卡在哪"), "s": see["stuck"]})
    if see.get("key"):
        out.append({"t": tr("關鍵的改動"), "s": see["key"]})
    steps = [s for s in see.get("now") or [] if s.get("t")]
    if steps:
        out.append({"t": tr("怎麼做"), "s": " → ".join(s["t"] for s in steps)})
    got = see.get("got") or []
    if got:
        g = got[0]
        num = lambda v: str(int(v)) if float(v).is_integer() else str(v)  # noqa: E731
        out.append({"t": tr("換來什麼"), "s": f"{g['t']} {num(g['from'])} → {num(g['to'])}{g.get('unit') or ''}"})
    if see.get("cost"):
        out.append({"t": tr("代價"), "s": see["cost"][0]})
    return out[:5] or [{"t": tr("這篇在做什麼"), "s": see.get("one") or ""}]


def _days(stamp: str, now: datetime | None = None) -> float:
    try:
        at = datetime.fromisoformat(str(stamp))
    except ValueError:
        return 0.0
    now = now or datetime.now(timezone.utc)
    if at.tzinfo is None:
        at = at.astimezone()
    return max(0.0, (now - at).total_seconds() / 86400)


def left(d: dict, now: datetime | None = None) -> float:
    """現在還記得多少（0–1）；沒回想過回 0。"""
    if not d.get("last") or not d.get("S"):
        return 0.0
    return round(1 / (1 + _days(d["last"], now) / (9 * d["S"])), 4)


def next_s(d: dict, s: float, now: datetime | None = None) -> float:
    """這次回想的結果 → 新的穩定度（天）。"""
    if not d.get("S"):
        return round(1.2 + 5.3 * s, 2)
    if s < .4:
        return round(max(1.0, d["S"] * .5), 2)
    return round(min(400.0, d["S"] * (1 + 1.5 * s * (1 + 4 * (1 - left(d, now))))), 2)


def wait(sd: float) -> int:
    """S 天的穩定度，幾天後該再問一次。"""
    return max(1, round(9 * sd * (1 / DUE - 1)))


def view(ws: Workspace) -> dict:
    d, see = load(ws), xray.load(ws).get("see")
    return {"pts": points(see) if see else [], "S": d.get("S"), "last": d.get("last"), "r": left(d), "next": wait(d["S"]) if d.get("S") else None, "log": [x for x in d.get("log") or [] if isinstance(x, dict)][-12:]}


def overview(lib) -> dict:
    """整個文獻庫：回想過的每一篇還記得多少；透視過的每一篇那一句話。"""
    out, ones = {}, {}
    for ws in lib.all():
        if (ws.root / "xray.json").exists():
            one = (xray.load(ws).get("see") or {}).get("one")
            if one:
                ones[ws.id] = one
        if (ws.root / "memo.json").exists():
            d = load(ws)
            if d.get("last") and d.get("S"):
                out[ws.id] = {"S": d["S"], "last": d["last"], "r": left(d), "n": len(d.get("log") or [])}
    return {"items": out, "ones": ones, "due": DUE}


def parse(text: str, n: int, fix) -> dict:
    g = aijson.first(text, "{")
    if not isinstance(g, dict) or not isinstance(g.get("got"), list):
        raise ValueError(tr("AI 沒有照格式回答，再試一次或換一個模型"))
    pick = lambda k: sorted({i for i in g.get(k) or [] if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < n})  # noqa: E731
    got = pick("got")
    part = [i for i in pick("part") if i not in got]
    return {"got": got, "part": part, "s": round((len(got) + .5 * len(part)) / max(1, n), 2), "say": xray._s(g.get("say"), 200, fix), "fix": xray._s(g.get("wrong"), 140, fix)}


def recall(lib, ws: Workspace, body: dict, cancel, send) -> None:
    text = str(body.get("text") or "").strip()[:4000]
    if len(text) < 4:
        raise ValueError(tr("寫一點你還記得的，一句也可以"))
    see = xray.load(ws).get("see")
    if not see:
        see = xray.see(lib, ws, body, cancel, send)
        if cancel.is_set():
            return
        xray._save(ws, "see", see)
    pts = points(see)
    meta, _code, fix, say = xray._ctx(ws)
    ecfg, m = aistream.engine(body.get("model"), "low")
    send({"model": chat_models.label(m), "step": "grade"})
    from . import langs
    ask = GRADE.format(title=meta.get("title_en") or meta.get("title_zh") or "", lang=langs.reply_lang(meta)) + "\n".join(f"{i}. {p['t']}：{p['s']}" for i, p in enumerate(pts)) + "\n\n讀者寫的：\n" + text  # i18n-ok 提示詞
    got = parse(aistream.ask(ecfg, say(ask), ws.root, cancel, say(xray.SYSTEM)), len(pts), fix)
    if cancel.is_set():
        return
    with dir_lock(paths.lock_dir(ws.root)):
        d = load(ws)
        d["S"] = next_s(d, got["s"])
        d["last"] = now_iso()
        d["log"] = ([x for x in d.get("log") or [] if isinstance(x, dict)] + [{"at": d["last"], "text": text, **got}])[-40:]
        write_json_atomic(ws.root / "memo.json", d)
    send({"done": True, "data": {**view(ws), "now": got}})


def handle(handler, lib, ws: Workspace, body: dict) -> None:
    if body.get("op") == "forget":
        (ws.root / "memo.json").unlink(missing_ok=True)
        return handler._json(200, view(ws))
    aistream.serve(handler, lambda cancel, send: recall(lib, ws, body, cancel, send), "memo")
