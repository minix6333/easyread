"""“问 AI”的对话记录：每篇论文一个 chat.json，里面可以有多个对话（像聊天客户端那样新建、切换、删除）。

{"threads": [{"id", "title", "model", "answer_style", "created", "updated",
              "messages": [{"role": "user", "content", "anchor", "quote", "note", "at"},
                           {"role": "assistant", "id", "content", "model", "answer_style", "anchor", "note", "at"}]}]}
旧版只有一个顶层 "messages"，读的时候当成第一个对话。
"""
from __future__ import annotations

from uuid import uuid4

from .i18n import tr
from . import answer_styles
from .paperdata import add_discussion
from .store import Workspace, now_iso


def _normalize(chat: dict) -> dict:
    if chat is None:
        chat = {}
    threads = chat.setdefault("threads", [])
    legacy = chat.pop("messages", None)
    if legacy:
        threads.insert(0, {"id": "t-first", "title": _title(legacy[0].get("content", "")), "model": "",
                           "created": legacy[0].get("at", ""), "updated": legacy[-1].get("at", ""), "messages": legacy})
    for t in threads:
        t.setdefault("answer_style", answer_styles.DEFAULT)
        for m in t.get("messages", []):
            m.setdefault("answer_style", answer_styles.DEFAULT)
    return chat


def _title(q: str) -> str:
    q = " ".join((q or "").split())
    return (q[:22] + "…") if len(q) > 22 else (q or tr("新对话"))


def threads(ws: Workspace) -> list[dict]:
    """最近用过的在前。"""
    return sorted(_normalize(ws.load("chat")).get("threads", []), key=lambda t: t.get("updated", ""), reverse=True)


def get(ws: Workspace, tid: str | None) -> dict | None:
    return next((t for t in threads(ws) if t["id"] == tid), None) if tid else None


def new_id() -> str:
    return "t" + uuid4().hex


def append(ws: Workspace, tid: str, user: dict, answer: str, model_id: str, model_name: str, used: dict | None = None,
           sources: list[dict] | None = None, nexts: list[str] | None = None) -> dict:
    """存一问一答；对话不存在就新建（标题取第一个问题）。回答页边笔记里的问题时，同时写成那条笔记的回复。
    sources：這一題上網查到、打開過的網頁（webtools.Sources），存在回答上，頁面顯示在回答底下。"""
    stamp = now_iso()
    style = answer_styles.parse(user.get("answer_style"))
    msg = {"id": "m" + uuid4().hex, "role": "assistant", "content": answer, "at": stamp,
           "model": model_name, "anchor": user.get("anchor"), "note": user.get("note"), "answer_style": style}
    if used and used.get("calls"):
        msg["usage"] = used  # 这条回答的 token 用量（usage.Meter 的快照）
    if nexts:
        msg["next"] = [str(x)[:60] for x in nexts[:3]]  # 接著可以問的（模型在回答最後一行給的，見 chat.NEXT）
    if sources:
        msg["sources"] = [{k: str(x.get(k) or "")[:2000] for k in ("url", "title", "domain")} for x in sources[:12] if isinstance(x, dict) and x.get("url")]

    def apply(chat):
        _normalize(chat)
        t = next((x for x in chat["threads"] if x["id"] == tid), None)
        if not t:
            t = {"id": tid, "title": _title(user["content"]), "created": stamp, "messages": []}
            if user.get("mode") == "overview":
                t["title"] = tr("整份導讀")
            if isinstance(user.get("aside"), dict):  # 小視窗追問：記著它接在哪段回答、哪一句，標題用那一句
                t["aside"] = dict(user["aside"])
                t["title"] = "↳ " + _title(user["aside"].get("quote") or user["content"])
            chat["threads"].append(t)
        t["messages"] += [{**{k: v for k, v in user.items() if k != "docs"}, "role": "user", "at": stamp, "answer_style": style}, msg]
        t.update(updated=stamp, model=model_id, answer_style=style, chat_options=user.get("chat_options", {}))
        if user.get("scope"):  # 問的範圍（整個文獻庫、一個分類、挑的幾篇；libask.py）：記在對話上，下次打開這串還是這個範圍
            t["scope"] = user["scope"]
            if user.get("docs"):  # 出處代號 D1、D2… 對到哪幾份：追問時照這個順序，代號才不會換（libask.members）
                t["docs"] = list(user["docs"])
        else:
            t.pop("scope", None)
            t.pop("docs", None)
    ws.update("chat", apply)
    note_id = user.get("note")
    if note_id and answer.strip():
        disc = ws.load("discussion").get("entries", [])
        old = next((d for d in disc if d.get("reply_to") == note_id and d.get("kind") == "reply" and d.get("live")), None)
        entry = {"reply_to": note_id, "kind": "reply", "body": answer.strip(), "by": model_name, "live": True}
        if old:
            entry["id"] = old["id"]
        add_discussion(ws, [entry])
    return msg


def rename(ws: Workspace, tid: str, title: str) -> None:
    def apply(chat):
        for t in _normalize(chat)["threads"]:
            if t["id"] == tid:
                t["title"] = (title or "").strip()[:60] or t["title"]
    ws.update("chat", apply)


def delete(ws: Workspace, tid: str) -> None:
    ws.update("chat", lambda chat: _normalize(chat).update(threads=[t for t in chat["threads"] if t["id"] != tid]))


def mark(ws: Workspace, tid: str, mid: str, on: bool) -> None:
    """書籤：在一則問題或回答上做記號（mark＝做記號的時間），聊到後面可以從書籤清單跳回來。
    問題沒有 id，用「它後面那則回答的 id ＋ ?」指它（頁面上問題泡泡帶的就是這個）。"""
    stamp = now_iso()

    def apply(chat):
        for t in _normalize(chat)["threads"]:
            if t["id"] != tid:
                continue
            msgs = t.get("messages", [])
            for k, m in enumerate(msgs):
                hit = m.get("id") == mid or (mid.endswith("?") and m.get("role") == "user" and k + 1 < len(msgs) and msgs[k + 1].get("id") == mid[:-1])
                if not hit:
                    continue
                if on:
                    m["mark"] = stamp
                else:
                    m.pop("mark", None)
                return
            raise KeyError(mid)
        raise KeyError(tid)
    ws.update("chat", apply)


def cut(ws: Workspace, tid: str, index: int, keep: bool = True) -> None:
    """改問題重問：把第 index 則（要是讀者問的那一則）和它後面的都拿掉。keep：後面還有別的對話時，原本整串另存一份，不會不見。"""
    stamp = now_iso()

    def apply(chat):
        for t in _normalize(chat)["threads"]:
            if t["id"] != tid:
                continue
            msgs = t.get("messages", [])
            if not 0 <= index < len(msgs) or msgs[index].get("role") != "user":
                raise KeyError(str(index))
            if keep and len(msgs) - index > 2:
                old = {**t, "id": new_id(), "title": ("↩ " + t.get("title", ""))[:60], "messages": [dict(m) for m in msgs]}
                chat["threads"].append(old)
            t["messages"] = msgs[:index]
            t["updated"] = stamp
            return
        raise KeyError(tid)
    ws.update("chat", apply)


def alt(ws: Workspace, tid: str, mid: str, body: dict) -> None:
    """同一題的另一個回答（換一個模型再答一次、兩個模型一起答）：掛在原本那則回答上（alts），不算進對話裡。
    body：{"alt": {model, content, usage}} 加一個；{"use": i} 把第 i 個換成正式的回答（之後追問接著它）；{"drop": i} 拿掉。"""
    stamp = now_iso()

    def apply(chat):
        for t in _normalize(chat)["threads"]:
            m = next((m for m in t.get("messages", []) if t["id"] == tid and m.get("id") == mid and m.get("role") == "assistant"), None)
            if not m:
                continue
            alts = m.setdefault("alts", [])
            if isinstance(body.get("alt"), dict) and str(body["alt"].get("content") or "").strip():
                a = body["alt"]
                alts.append({"model": str(a.get("model") or "")[:80], "content": str(a["content"])[:60000], "at": stamp, **({"usage": a["usage"]} if isinstance(a.get("usage"), dict) else {})})
                del alts[:-4]
            elif isinstance(body.get("use"), int) and 0 <= body["use"] < len(alts):
                a, now = alts[body["use"]], {"model": m.get("model", ""), "content": m.get("content", ""), "at": m.get("at", ""), **({"usage": m["usage"]} if m.get("usage") else {})}
                m.update(content=a["content"], model=a.get("model", ""))
                m.pop("usage", None)
                if a.get("usage"):
                    m["usage"] = a["usage"]
                alts[body["use"]] = now
            elif isinstance(body.get("drop"), int) and 0 <= body["drop"] < len(alts):
                alts.pop(body["drop"])
            if not alts:
                m.pop("alts", None)
            return
        raise KeyError(mid)
    ws.update("chat", apply)


def pin(ws: Workspace, tid: str, mid: str) -> None:
    """把一条回答放到页边，成为那段旁边的一条 AI 讨论。"""
    t = get(ws, tid)
    msgs = (t or {}).get("messages", [])
    i = next((k for k, m in enumerate(msgs) if m.get("id") == mid and m.get("role") == "assistant"), None)
    if i is None:
        raise KeyError(mid)
    ans, q = msgs[i], (msgs[i - 1] if i and msgs[i - 1].get("role") == "user" else {})
    blocks = {b.get("id") for b in ws.load("paper").get("blocks", [])}
    entry = {"kind": "qa", "q": q.get("content", ""), "body": ans["content"], "by": ans.get("model", "")}
    if ans.get("anchor") in blocks:
        entry["anchor"] = ans["anchor"]
    add_discussion(ws, [entry])
