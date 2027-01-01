"""阅读页右侧的“问 AI”：提示词和流式输出（回答一个字一个字流出来）。

- 用哪个模型：chat_models.py（设置里的一张短名单）。
- 对话记录：chat_store.py（每篇论文可以有多个对话）。
- 上下文：整份文件（預讀的全文筆記＋整份文字，見 _document、preread.py、docmap.py），再加论文标题、摘要、读者指着的段落和前后几段、读者引用的几处原文、术语表。
  读者的标记（按颜色分好的划线、笔记、问题）只在问题提到“标红的”“划线”“笔记”时才带上，
  提到具体颜色就只带那种颜色，所以可以问“我标红的那些公式之间有什么联系”。
  Claude Code 还能自己 Read paper.json、reader.json 看全文和全部标记。
"""
from __future__ import annotations

import json
import re
import select
import socket
import threading
from collections.abc import Iterator
from pathlib import Path

from . import paths
from . import answer_styles, claude_live, codex_live, docmap, engines, netcheck, openai_api, preread, usage, webimg, webtools
from . import kinds, langs, tw, visuals
from .i18n import tr
from .log import log
from .prompts import _block_text, localize
from .store import Workspace

HISTORY = 12  # 带上最近几轮对话
COLOR_NAMES = {"yellow": "黄", "green": "绿", "blue": "蓝", "pink": "红", "orange": "橙", "purple": "紫", "teal": "青", "gray": "灰"}  # i18n-ok
MARKS_BUDGET = 9000  # 标记部分最多带多少字
PAPER_BUDGET = 30000  # STE 问答带上正文，长论文各段取节选，保留后面的结果和结论


# ---------- 提示词 ----------
def _page_text(ws: Workspace, n) -> str:
    """原 PDF 某一頁抽取的文字（還沒整理成段落的 PDF，問 AI 時拿這個當上下文）。"""
    try:
        from . import derive  # 這台沒有這篇的抽取文字（另一台匯入的）就先重做
        from . import pagevision  # 整頁是圖的那一頁：看圖讀出來的字
        p = derive.extract(ws.root) / f"page-{int(n):03d}.txt"
        return pagevision.overlay(ws.root, int(n), p.read_text(encoding="utf-8", errors="replace") if p.exists() else "")
    except (TypeError, ValueError):
        return ""


def _context(ws: Workspace, anchor: str | None, quote: str, refs: list[dict] | None = None, page=None, whole: bool = False) -> str:
    """讀者正指著哪裡。whole：整份文字已經在提示詞裡（_document），原 PDF 的頁就只說頁碼，不再貼一次那頁的文字。"""
    paper = ws.load("paper")
    meta = paper.get("meta", {})
    blocks = paper.get("blocks", [])
    lines = [f"论文：《{meta.get('title_zh') or ''}》{meta.get('title_en') or ''}，{meta.get('authors', '')[:200]}。"]  # i18n-ok
    abstract = next((_block_text(b) for b in blocks if b.get("role") == "abstract"), "")
    if abstract:
        lines.append("摘要：" + abstract[:1500])  # i18n-ok
    idx = next((i for i, b in enumerate(blocks) if b.get("id") == anchor), None)
    if idx is None and page and whole:
        lines.append(f"读者正在看原 PDF 的第 {page} 页（这一页的文字在上面的全文里）。")  # i18n-ok
    elif idx is None and page:  # 讀者在原 PDF 上（沒對到段落，或這篇還沒整理）：給那一頁抽取的文字
        lines.append(f"读者正在看原 PDF 的第 {page} 页，这一页抽取的文字（公式和表格可能是乱的）：\n" + _page_text(ws, page)[:6000])  # i18n-ok
    if idx is not None:
        h = next((b for b in reversed(blocks[:idx + 1]) if b.get("type") == "heading"), None)
        if h:
            lines.append(f"读者正在读的章节：{h.get('num', '')} {h.get('zh') or h.get('en', '')}")  # i18n-ok
        near = blocks[max(0, idx - 3): idx + 3]
        lines.append("附近的段落（有译文用译文，没译的是原文）：\n" + "\n\n".join(f"[{b['id']}] {_block_text(b)}" for b in near))  # i18n-ok
        focus = blocks[idx]
        lines.append(f"读者指着的段落 [{focus['id']}]：\n译文：{_block_text(focus)}\n原文：{focus.get('en') or focus.get('caption_en') or focus.get('tex', '')}")  # i18n-ok
    if quote:
        lines.append(f"读者选中的原话：「{quote}」")  # i18n-ok
    extra = [r for r in (refs or []) if r.get("anchor") != anchor or (r.get("quote") or "") != quote]
    if extra:
        by_id = {b.get("id"): b for b in blocks}
        parts = []
        for r in extra[:12]:
            b = by_id.get(r.get("anchor")) or {}
            q = (r.get("quote") or "").strip()
            if not b and r.get("page"):  # PDF 上選的、沒對到段落：給原話，沒原話就給整頁文字
                parts.append(f"[原 PDF 第 {r['page']} 页] " + (f"读者选中：「{q[:800]}」" if q else "（整页，文字在上面的全文里）" if whole else "这一页的文字：\n" + _page_text(ws, r["page"])[:2000]))  # i18n-ok
                continue
            parts.append(f"[{r.get('anchor')}] " + (f"读者选中：「{q[:800]}」\n  所在段落：" if q else "") + _block_text(b)[:1200])  # i18n-ok
        lines.append("读者引用了这几处（问题可能是在问它们之间的关系）：\n" + "\n".join(parts))  # i18n-ok
    gl = paper.get("glossary", [])
    if gl:
        lines.append("术语表：" + "；".join(f"{g['en']} = {g['zh']}" for g in gl[:80]))  # i18n-ok
    from . import lexicon  # 術語與符號表（AI 整理的，lexicon.py）：回答照這份文件的記號講。lexicon 也 import chat，所以在這裡才載
    lex = lexicon.prompt_block(ws)
    if lex:
        lines.append(lex)
    return "\n\n".join(lines)


def _paper_context(ws: Workspace) -> str:
    """跨段或全文问题也能读到后面的结果；明确标出未提供的内容。"""
    paper = ws.load("paper")
    blocks = paper.get("blocks", [])
    parts = []
    for b in blocks:
        text = b.get("en") or b.get("caption_en") or _block_text(b)
        if b.get("type") == "list":
            text = "\n".join("- " + (it.get("en") or it.get("zh", "")) for it in b.get("items", []))
        elif b.get("type") == "table":
            rows = b.get("head", []) + b.get("rows", [])
            text += "\n" + "\n".join(" | ".join(str(cell) for cell in row) for row in rows)
        if text:
            page = f"第 {b['page']} 页" if b.get("page") else ""  # i18n-ok
            parts.append(f"[{b.get('id', '')}] {page}\n{text}")
    if not parts:
        return "论文正文尚未提供；只能依据摘要、引用和当前段落回答。"  # i18n-ok
    complete = sum(map(len, parts)) + 2 * (len(parts) - 1) <= PAPER_BUDGET
    if not complete:
        limit = max(0, PAPER_BUDGET // len(parts) - 2)
        marker = "\n…（本段节选）…\n"  # i18n-ok
        clipped = []
        for part in parts:
            if len(part) > limit:
                room = max(0, limit - len(marker))
                head = (room + 1) // 2
                tail = room - head
                part = (part[:head] + marker + (part[-tail:] if tail else "")) if room else part[:limit]
            clipped.append(part)
        parts = clipped
    label = "当前已导入的正文" if complete else "正文节选（长文超出上下文预算，各段只保留部分内容）"  # i18n-ok
    total = paper.get("meta", {}).get("page_count")
    done = paper.get("translation", {}).get("done_pages")
    if total and done is not None and len(set(done)) < total:
        label += f"（只完成整理 {len(set(done))} / {total} 页）"  # i18n-ok
    return label + "；没有提供的页面和省略部分不能视为已读：\n\n" + "\n\n".join(parts)  # i18n-ok


def _marks(ws: Workspace, colors: set[str] | None = None) -> str:
    """读者的全部标记，按颜色分组；每处带上所在段落的译文（含 $TeX$），这样问“红色那些公式”也答得上。"""
    paper = ws.load("paper")
    blocks = {b.get("id"): b for b in paper.get("blocks", [])}
    order = {b.get("id"): i for i, b in enumerate(paper.get("blocks", []))}
    notes = [n for n in (ws.load("reader").get("notes") or {}).values() if not n.get("deleted")]
    if not notes:
        return ""
    notes.sort(key=lambda n: order.get(n.get("anchor"), 1e9))
    kinds = {"highlight": "划线", "note": "筆記", "question": "问题"}  # i18n-ok
    groups: dict[str, list[str]] = {}
    named, means = color_names(), {}
    shown: set[str] = set()
    for n in notes:
        color = COLOR_NAMES.get(n.get("color") or "yellow", "黄") if n.get("quote") else "无颜色"  # i18n-ok
        means.setdefault(color, named.get(n.get("color") or "yellow", ""))
        if colors and color not in colors:
            continue
        b = blocks.get(n.get("anchor")) or {}
        kind = "手绘" if n.get("ink") and n.get("kind") != "question" else kinds.get(n.get("kind"), "筆記")  # i18n-ok
        line = f"- [{n.get('anchor')}] {kind}"  # i18n-ok
        if n.get("quote"):
            line += f"：「{n['quote']}」" + ("（英文原文）" if n.get("side") == "en" else "")  # i18n-ok 发给模型的上下文
        if n.get("body"):
            line += f"；读者写道：{n['body'][:300]}"  # i18n-ok
        if b and b.get("id") not in shown:
            shown.add(b["id"])
            line += f"\n  所在段落：{_block_text(b)[:600]}"  # i18n-ok
        groups.setdefault(color, []).append(line)
    parts, used = [], 0
    for color in ["红", "黄", "绿", "蓝", "橙", "紫", "青", "灰", "无颜色"]:  # i18n-ok
        for line in groups.get(color, []):
            if used > MARKS_BUDGET:
                break
            if not parts or not parts[-1].startswith(f"【{color}"):  # i18n-ok 发给模型的上下文
                parts.append((f"【{color}色" + (f"，读者用它标「{means[color]}」" if means.get(color) else "") + "】") if color != "无颜色" else "【没有颜色的笔记和问题】")  # i18n-ok
            parts.append(line)
            used += len(line)
    return ("读者在译文上做的标记（按颜色分组，读者说“红的”“黄色那些”就是指这里；每处附所在段落译文，行内公式是 $TeX$）：\n"  # i18n-ok
            + "\n".join(parts) + ("\n（标记太多，只列了一部分；Claude Code 可以 Read reader.json 看全部）" if used > MARKS_BUDGET else ""))  # i18n-ok


MARK_WORDS = re.compile(r"标[红黄绿蓝橙紫青灰记了过的出注]|划线|划过|划的|画线|画过|画的|高亮|涂|颜色|[红黄绿蓝橙紫青灰][色的]|笔记|批注|标记|我的问题|highlight", re.I)  # i18n-ok


def wants_marks(text: str) -> tuple[bool, set[str] | None]:
    """问题里提到“标红的”“划线”“我的笔记”这类词，才把读者的标记带上；提到具体颜色就只带那几种。
    讀者用繁體問（「標紅的」「畫線」「筆記」）：先轉成簡體再比對。"""
    text = tw.to_cn(text or "")
    if not MARK_WORDS.search(text):
        return False, None
    colors = {c for c in "红黄绿蓝橙紫青灰" if re.search(c + "[色的]|标" + c, text)}  # i18n-ok
    return True, (colors | {"无颜色"} if colors and re.search(r"笔记|问题|批注", text) else colors or None)  # i18n-ok


def _marks_summary(ws: Workspace) -> str:
    notes = [n for n in (ws.load("reader").get("notes") or {}).values() if not n.get("deleted")]
    if not notes:
        return ""
    counts: dict[str, int] = {}
    for n in notes:
        k = COLOR_NAMES.get(n.get("color") or "yellow", "黄") + "色" if n.get("quote") else "无颜色笔记"  # i18n-ok
        counts[k] = counts.get(k, 0) + 1
    return "读者在论文上做过 " + str(len(notes)) + " 处标记（" + "、".join(f"{k} {v}" for k, v in counts.items()) + "），这次问题没提到，就没附上。"  # i18n-ok


def images_note(images) -> str:
    """對話記錄裡，之前某一問附過圖：在那句後面記一筆（Claude Code 需要時可以再 Read 一次）。"""
    names = [str(x) for x in (images or []) if x]
    return ("\n（这一问附了图片：" + "、".join(names) + "）") if names else ""  # i18n-ok 提示词


def _images_hint(images, engine: str) -> str:
    """這次提問附了圖（在原 PDF 上框選的區域、貼進來的圖片）：告訴模型圖在哪。
    Claude Code 走 claude_live 時圖直接放在訊息裡（和 Codex、API 一樣，少一個 Read 來回）；舊版才要它自己 Read。"""
    names = [str(x) for x in (images or []) if x]
    if not names:
        return ""
    if engine == "claude" and not claude_live.enabled():
        return ("\n\n读者这次附了 " + str(len(names)) + " 张图片，先用 Read 工具把每一张都看过再回答（路径相对当前目录）：\n"  # i18n-ok
                + "\n".join("- " + n for n in names)
                + "\n以图片里看到的内容为准；图里的公式、表格、坐标轴、图例都要读仔细。")  # i18n-ok
    return ("\n\n读者这次附了 " + str(len(names)) + " 张图片（就在这条消息的附件里），先看图再回答；"  # i18n-ok
            "图里的公式、表格、坐标轴、图例都要读仔细。")  # i18n-ok


# 整份導讀：上課（或讀）之前先知道每個部分在講什麼、要懂什麼。整份文字都附上（docmap.full_text）。
OVERVIEW = (
    "读者准备上课（或读这份之前）想先知道它会讲什么、要先会什么。请按文件自己的结构分部分"  # i18n-ok 提示词
    "（论文按章节；投影片按连续的几页一组，一组讲一个主题），每个部分写：\n"  # i18n-ok
    "- 页码范围和主题（一句话）\n"  # i18n-ok
    "- 要懂的观念：每个观念一句话说它是什么、在这里扮演什么角色\n"  # i18n-ok
    "- 先备知识：读这部分前要会什么（具体到定理、方法或概念的名字）\n"  # i18n-ok
    "- 用到的数学：哪些工具；核心的一两条式子写出来，说明符号\n"  # i18n-ok
    "- 容易卡住的地方\n"  # i18n-ok
    "开头先用一小段讲整份的主线（它在解决什么问题、各部分怎么接起来）；最后给一张「上课前先复习」的清单"  # i18n-ok
    "（按重要性排，每项说为什么要先会）。用小标题和清单，简短、具体，标出页码；不要空泛的话。"  # i18n-ok
    "内容照文件写；文件没讲到的先备知识可以补，但要标明是补充。\n"  # i18n-ok
)

# 一般的寫法。2.1.0-tw.10 以前是一套固定的格式（每節「出發點→粗體的關鍵觀念→例子→式子」、標題要寫成結論、最後「一句話記住」），
# 回答因此每一則都長得一樣、每一節都擺一句粗體口號，小問題也被寫成一篇。讀者要的是：好吸收、自然、講得出道理，而且不要綁住模型。
# 所以這裡只講原則（像人在講解、要講出為什麼、用平常的話、長度跟著問題），不規定格式。
_STYLE_HEAD = (
    "寫法——像一位很會教的學長姐坐在旁邊講給他聽，不是在寫報告：\n"  # i18n-ok 提示詞
    "1. 先回答他問的事，第一兩句就講到重點。問題小（一個詞、一個事實、是不是、這一步怎麼來的）就幾句話講完；要把一段內容、一個方法講懂時才展開。"  # i18n-ok 提示詞
    "長度跟著問題走，不要為了看起來完整，把每個問題都寫成一篇。\n"  # i18n-ok 提示詞
    "2. 講道理，不要只丟結論。讓他看得到每個結論是怎麼來的：從什麼出發、中間經過哪一步、為什麼可以這樣推；需要用到他可能還不知道的東西，就先補那一塊再往下。"  # i18n-ok 提示詞
    "句子和句子要接得上（因為…所以…、但是…、這樣一來…），不要寫成一串各講各的條列，也不要用口號式的句子代替說明。\n"  # i18n-ok 提示詞
)
# 用詞和語氣。讀者明講過：不要「人類根本不常用的講法跟用詞」。台灣的講法只在回答是繁體中文時才要求；別的語言只講原則。
TONE_TW = (
    "用平常講話會用的詞和句子：台灣的學生上課、討論時怎麼講，就怎麼寫。不要翻譯腔、公文腔和套話——「進行…」「透過…來…」「基於…」「是一個…的…」"  # i18n-ok 提示詞
    "「值得注意的是」「扮演…的角色」「至關重要」「綜上所述」這類都換成直接的講法；也不要每一段都用「也就是說」「換句話說」「白話說」起頭。"  # i18n-ok 提示詞
    "用詞照台灣課堂上的習慣：參數、函數、機率、演算法、資料、迴歸、變異數、最佳化；矩陣的「列」是 row、「行」是 column。"  # i18n-ok 提示詞
    "台灣人平常就直接講英文的詞（token、batch、dropout、loss、overfitting、embedding…）直接寫英文，不要硬翻成沒人在講的中文；"  # i18n-ok 提示詞
    "有通用中文說法的術語，第一次出現時寫「中文（English）」，之後一直用同一個說法。"  # i18n-ok 提示詞
)
TONE_ANY = (
    "用平常講話會用的詞和句子：學生上課、討論時怎麼講，就怎麼寫。不要翻譯腔、公文腔和套話，也不要每一段都用同一種開頭。"  # i18n-ok 提示詞
    "術語用這個語言裡通用的說法；大家平常就直接講英文的詞直接寫英文，其餘的第一次出現時附上英文原文，之後一直用同一個說法。"  # i18n-ok 提示詞
)
_STYLE_TAIL = (
    "4. 例子比抽象的描述好懂：能舉就舉一個有對象、有數字的小例子，而且盡量同一個例子用到底。式子寫出來之後接著講它在說什麼；"  # i18n-ok 提示詞
    "第一次出現的符號要交代，講過的不用再講一次。\n"  # i18n-ok 提示詞
    "5. 版面為內容服務：短的回答就是幾段話，不用標題；長到需要分段時才用「## 標題」，標題寫那一段在講的事（不要「背景」「說明」「總結」這種空標題，"  # i18n-ok 提示詞
    "也不要每一節都套同一個結構）。粗體只留給真的要他記住的一兩處；真的並列的東西才用條列。\n"  # i18n-ok 提示詞
    "這些是為了好讀，不是要你少講：該嚴謹的地方照樣嚴謹，需要深入就深入。\n"  # i18n-ok 提示詞
)


def tone(code: str) -> str:
    """用詞和語氣那一段（筆記的提示詞也用）：回答是繁體中文才要求台灣的講法。"""
    return TONE_TW if tw.is_tw(code) else TONE_ANY


def style(code: str) -> str:
    """一般的寫法（整段，繁體；回答不是繁體時由 prompt 轉成簡體）。"""
    return _STYLE_HEAD + "3. " + tone(code) + "\n" + _STYLE_TAIL


STYLE = style(tw.CODE)  # 繁體回答用的那一份（測試、文件裡引用）

# 提問的幾種專門寫法（卡片上的小按鈕：推導、圖解）。key 由頁面隨問題送來（body.mode），沒有就照一般寫法。
MODES = {
    "quiz": (
        "這次讀者要你考他（以下要求優先）：像一位好老師做小考。一次只出一題，不要一次出很多題；題目考理解、不考死背——"  # i18n-ok 提示詞
        "為什麼、和什麼的差別、怎麼用、式子每一項的意思、給一個小情境讓他判斷。題目後面不要附答案。\n"  # i18n-ok
        "讀者回答之後：先說對不對、哪裡對、哪裡不完整（具體指出），再補上關鍵的一兩句解釋和依據在第幾頁；接著出下一題，難度跟著他的表現調整。"  # i18n-ok
        "他說不知道就先給提示、不要直接給答案；連續答錯就退回更基礎的觀念。範圍以整份文件為準；讀者指著某一處時以那裡為主。\n"  # i18n-ok
    ),
    "explain": (
        "這次讀者要你把這裡完整講懂（以下要求優先）：照上面的寫法，從頭帶他走一遍——先講這裡在做什麼、為什麼需要它，再一步一步講它是怎麼運作的，"  # i18n-ok 提示詞
        "用一個具體的例子帶著走；有式子就把式子講清楚；沒有圖很難懂的地方才配圖。"  # i18n-ok 提示詞
        "講的是選中的這一處，但要放回整份文件裡看：它前面接什麼、後面拿它做什麼。最後用一兩句話收尾，講這一段最該記住的是什麼。\n"  # i18n-ok 提示詞
    ),
    "derive": (
        "这次读者要看的是推导（以下要求优先于上面的一般写法）。像一位认真的教授在黑板上边写边讲：\n"  # i18n-ok 提示词
        "1. 先交代：从什么出发（已知条件、定义、假设），要推到什么（目标式子），会用到哪些记号。\n"  # i18n-ok
        "2. 一步一步推，不跳步。每一步先写式子（行间公式；连续几步用 aligned 环境把等号对齐），紧接着用一两句话讲清这一步为什么可以这样写："  # i18n-ok
        "用了哪个定义、定理、恒等式或假设，做的是哪一种数学操作（例如“对 c 求导并令导数为 0”“$a^Tb$ 是标量，所以等于 $b^Ta$”）。"  # i18n-ok
        "不许写“显然”“易得”“同理可得”。\n"  # i18n-ok
        "3. 整个推导里最关键的那一步（想法所在）要特别点出来：它在做什么，直觉是什么。\n"  # i18n-ok
        "4. 最后写出结果，再用两三句话说明：结果的含义、成立的条件、容易弄错的地方。\n"  # i18n-ok
        "严谨优先：记号前后一致；维度、定义域、取等条件、哪些量被当作常数都写清楚。页面上的推导跳了步就补上；页面有错就指出来；"  # i18n-ok
        "页面没有给推导，就根据页面的定义自己推，并说明哪些步骤是你补的。讲解的话要直白，让学生跟得上，但不能为了好懂而牺牲正确性。\n"  # i18n-ok
    ),
    "solve": (
        "这次读者要的是把选中的题目完整解出来（以下要求优先于上面的一般写法）。像一位认真的助教写标准解答：\n"  # i18n-ok 提示词
        "1. 先用一两句话复述题目要求什么、已知什么（图里、框里的条件都要读进去；有几小题就逐题解）。\n"  # i18n-ok
        "2. 解题过程完整写出来：每一步的算式用行间公式（连续几步用 aligned 环境把等号对齐），式子旁边一句话说明依据——"  # i18n-ok
        "用了哪个定义、定理或公式，为什么可以这样做。不跳步，不写“显然”；数值计算把代入的数字写出来，单位一起带着。\n"  # i18n-ok
        "3. 最后把答案单独写出来：用 **答：** 开头，公式或数值答案放进 $\\boxed{…}$；有几小题就逐题给答案。\n"  # i18n-ok
        "4. 答完检查一遍：单位或量纲、取值范围、特殊情况、答案是否合理，有问题就改正。题目条件不够或有歧义时，说明你补了什么假设。\n"  # i18n-ok
        "5. 有更简洁的解法时，最后用两三句话点一下。\n"  # i18n-ok
        "题目里的符号照用；不要只给答案不给过程，也不要为了简短省掉关键步骤。\n"  # i18n-ok
    ),
    "diagram": (
        "這次讀者想用圖看懂這裡（以下要求優先於上面的一般寫法）：主要靠圖，文字只當圖說。\n"  # i18n-ok 提示詞
        "- 先看文件自己有沒有圖在講這件事：有就放原圖（fig），需要時再補一張把重點拉出來的圖；沒有才自己畫。一共一到兩張。\n"  # i18n-ok 提示詞
        "- 挑最能說明的那一種：步驟、資料怎麼流動、由哪些部分組成用 flow；數量比較用 chart；資料長什麼樣、幾種做法並排用 viz；通用概念用 pic（有開放時）。\n"  # i18n-ok 提示詞
        "- 每張圖下面用一兩句話說從哪裡看起、關鍵在哪裡。不要大段文字，不要把圖裡已經有的內容再用文字重複一遍。\n"  # i18n-ok 提示詞
        "- 圖的內容忠於原文，不要為了畫圖簡化到失真；原文的術語、符號照用。\n"  # i18n-ok 提示詞
    ),
}


# 接著可以問的：請模型在回答最後一行順手給三個，頁面做成按鈕（不用多問一次）。整行不算回答的內容，存之前拿掉（split_next）。
NEXT = ("回答寫完之後，最後另起一行，列出三個延伸提問（承接這次的內容、具體，用直述的要求寫，例如「說明學習率的選擇依據」，不要用問句，每個 18 個字以內，不要編號），格式固定：\n"  # i18n-ok 提示詞
        "@@next 提問一｜提問二｜提問三\n")  # i18n-ok 提示詞
_NEXT = re.compile(r"\n*[ \t]*`{0,3}@@next[:：]?[ \t]*([^\n]*)[\s\S]*$", re.I)  # i18n-ok 規則、標點


def split_next(text: str) -> tuple[str, list[str]]:
    """回答裡最後那一行 @@next → (拿掉那一行的回答, 三個問題)。"""
    m = _NEXT.search(text or "")
    if not m:
        return text, []
    qs = [re.sub(r"^\s*(?:\d+[.、)]|[-•])\s*|[`*]+", "", q).strip() for q in re.split(r"[｜|]", m[1])]  # i18n-ok 規則、標點
    body = text[:m.start()].rstrip()
    if body.endswith("```") and body.count("```") % 2:  # 模型把那一行包進程式碼區塊：開頭的 ``` 一起拿掉（真的程式碼的結尾不動）
        body = body[:-3].rstrip()
    return body, [q[:60] for q in qs if len(q) > 1][:3]


def color_names() -> dict[str, str]:
    """讀者給畫線顏色取的意思（黃＝重點、藍＝定義…；存在這台的 prefs.json）：顏色代號 → 意思。"""
    from . import prefs
    names = (prefs.load().get("ui") or {}).get("hl_names")
    return {str(k): str(v).strip()[:20] for k, v in names.items() if str(v or "").strip()} if isinstance(names, dict) else {}


def noun_of(ws: Workspace) -> str:
    return kinds.noun(kinds.of(ws.load("paper").get("meta")))


def aside_context(ws: Workspace, aside: dict | None) -> dict | None:
    """小視窗追問：讀者指著之前某段回答裡的一句話另外問。找出那段回答和它回答的問題，給提示詞用。"""
    if not isinstance(aside, dict) or not aside.get("thread"):
        return None
    from . import chat_store
    t = chat_store.get(ws, str(aside.get("thread")))
    msgs = (t or {}).get("messages", [])
    i = next((k for k, m in enumerate(msgs) if m.get("id") == aside.get("msg") and m.get("role") == "assistant"), None)
    if i is None:
        return None
    q = msgs[i - 1].get("content", "") if i and msgs[i - 1].get("role") == "user" else ""
    return {"answer": msgs[i].get("content", ""), "question": q, "quote": str(aside.get("quote") or "")[:600]}


def _aside_text(aside: dict | None) -> str:
    if not aside:
        return ""
    return ("读者正在看你之前的一段回答" + (f"（他当时问的是「{aside['question'][:300]}」）" if aside.get("question") else "") + "：\n"  # i18n-ok
            + aside.get("answer", "")[:3500] + "\n\n"
            + (f"他指着回答里这一句，想把它弄懂：「{aside['quote']}」。围绕这一句回答，需要时才引用文件。" if aside.get("quote") else "")).rstrip()  # i18n-ok


def same_spot(prev: dict | None, user: dict, refs, page) -> bool:
    """追問時讀者還指著上一問那一處（同一段、同一頁、同一句、同幾處引用）：位置上下文不用再送一遍。"""
    if not prev:
        return False
    keys = lambda rs: [((r.get("anchor") or ""), (r.get("quote") or ""), (r.get("page") or 0)) for r in (rs or [])]  # noqa: E731
    return ((prev.get("anchor") or "") == (user.get("anchor") or "") and (prev.get("page") or None) == (page or None)
            and (prev.get("quote") or "") == (user.get("quote") or "") and keys(prev.get("refs")) == keys(refs))


def prompt(ws: Workspace, messages: list[dict], anchor: str | None, quote: str, engine: str, refs: list[dict] | None = None,
           answer_style: str = answer_styles.DEFAULT, page=None, images=None, followup: bool = False, with_context: bool = True,
           mode: str | None = None, aside: dict | None = None, pics: bool | None = None, web: bool = False, library_ctx: str = "", suggest: bool = False) -> str:
    """pics：可不可以放網路上的圖（None＝照設定）。web：這一題可以上網查（webtools.PROMPT 那一段）。followup：這個對話的模型行程還活著、記著前面幾輪（claude_live / codex_live），只送新問題，不再重發說明和對話記錄；
    with_context=False 表示讀者還指著同一處（same_spot），位置上下文也省掉。mode：這一問的專門寫法（MODES 的 key：推導、圖解；
    overview 是整份導讀）。aside：小視窗追問（aside_context 的結果）。
    整份文件（_document）：預讀寫的全文筆記＋整份文字（本文和補充資料，不超過 whole_budget 時）；更長的帶筆記＋全文地圖，
    再按問題的關鍵詞找最相關的幾頁；Claude／Codex 還能自己去讀別頁。"""
    answer_style = answer_styles.parse(answer_style)
    history = messages[-HISTORY:]
    convo = "\n\n".join(("读者" if m["role"] == "user" else "你") + "：" + m["content"] for m in history[:-1])  # i18n-ok
    ask = history[-1]["content"] if history else ""
    meta = ws.load("paper").get("meta") or {}
    # 這個分支新寫的提示詞（STYLE、VIZ、講解）是繁體；回答不是繁體時轉成簡體，和其餘（上游的簡體提示詞）一致
    cn = (lambda t: t) if tw.is_tw(langs.reply_code(meta)) else tw.to_cn
    special = cn(MODES.get(mode or "", ""))
    draw = cn(visuals.block(ask, mode, quote, webimg.enabled() if pics is None else pics, "\n".join(m["content"] for m in history[:-1][-4:] if m["role"] != "user"), many=bool(library_ctx)))  # 這一題要不要圖、可以畫哪幾種
    total = int(meta.get("page_count") or 0)
    files = f"（一页一个文件，page-001.txt 到 page-{total:03d}.txt）" if total else "（一页一个文件）"  # i18n-ok
    # 上下文够用就别让模型去读文件：Opus / Fable 一读 paper.json 就是十几秒、上万 token（实测首字 2 秒变 13 秒）
    extract_dir = str(paths.derived(ws.root, "extract"))
    # Codex 在對話裡不給讀檔、執行指令的工具（codex_lean.thread_config），只有 Claude Code 能自己去讀別的頁
    tool = ("下面给的内容一般就够了，直接回答。确实需要别的页时，用 Read 工具读 "  # i18n-ok
            + extract_dir + " 里那一页抽取的文字" + files + "；不要整本读 paper.json。读者的全部标记在 reader.json 的 notes 里，问到标记时才去看。\n"  # i18n-ok
            if engine == "claude" else "")
    want, colors = wants_marks(ask)
    said = tw.to_cn(ask)
    called = {COLOR_NAMES[k] for k, v in color_names().items() if k in COLOR_NAMES and len(v) > 1 and tw.to_cn(v) in said and re.search(r"[标標画画]|线|線|颜色", said)}  # i18n-ok 「我標定義的那些」：照讀者自己取的名字找
    if called:
        want, colors = True, (colors or set()) | called
    marks = _marks(ws, colors) if want else ("" if followup else _marks_summary(ws))
    seen = {page} | {r.get("page") for r in (refs or []) if r.get("page")}
    # 整份文件：預讀寫的全文筆記＋整份文字（放得下時）；放不下就是筆記＋全文地圖，再按問題找最相關的幾頁
    doc, has_all = ("", False) if library_ctx else _document(ws, engine)
    near_text = "" if has_all or mode == "overview" or library_ctx else docmap.nearby(ws, ask, skip=seen, k=3, per=2400 if followup else docmap.PAGE_BUDGET)
    aside_text = _aside_text(aside)
    if mode == "overview" and not followup:  # 導讀的追問走一般的追問（行程記得整份文字）
        brief = preread.text(ws)
        text = (f"你在陪读者读一篇{noun_of(ws)}《{meta.get('title_zh') or meta.get('title_en') or ''}》。"  # i18n-ok
                + "用" + langs.reply_lang(meta) + "。" + OVERVIEW + cn(tone(langs.reply_code(meta))) + "\n"  # i18n-ok
                + "行内公式只用 $TeX$，行间公式只用 $$TeX$$（$$ 单独占一行）。只输出内容本身，不要客套。\n\n"  # i18n-ok
                + (("你之前读完整份后写的全文笔记：\n" + brief + "\n\n") if brief else "")  # i18n-ok
                + "整份文件的文字（按页；公式和表格可能是乱的）：\n" + docmap.full_text(ws)  # i18n-ok
                + f"\n\n读者现在问：{ask}")  # i18n-ok
        return localize(text, langs.reply_code(meta))
    if followup:
        text = ((_context(ws, anchor, quote, refs, page, whole=has_all and not library_ctx) + "\n\n") if with_context else "读者还指着刚才那一处。\n\n")  # i18n-ok
        text += (library_ctx + "\n\n") if library_ctx else ""  # 問整個文獻庫的追問：libask.followup 寫好的那一段
        text += (marks + "\n\n") if marks else ""
        hint = _images_hint(images, engine).strip()
        text += (hint + "\n\n") if hint else ""
        text += ("问题可能涉及的其他页：\n" + near_text + "\n\n") if near_text and not library_ctx else ""  # i18n-ok
        text += (aside_text + "\n\n") if aside_text else ""
        text += draw + "\n" if answer_style != answer_styles.STE100 else ""
        text += (special + "\n") if special else ""
        text += cn(NEXT) + "\n" if suggest else ""
        text += f"读者接着问：{ask}"  # i18n-ok
        return localize(text, langs.reply_code(meta))
    ste = answer_style == answer_styles.STE100
    style_text = (answer_styles.STE100_INSTRUCTIONS if ste else "用" + langs.reply_lang(meta) + "。" + cn(style(langs.reply_code(meta))))  # i18n-ok
    whole = _paper_context(ws) if ste and not has_all else ""
    noun = noun_of(ws)
    fmt = ("区分“文件里写了什么”和“你的补充解释”，文件里没有的内容不要说成是文件说的。"  # i18n-ok
           "行内公式只用 $TeX$，行间公式只用 $$TeX$$。"  # i18n-ok
           r"不要用 \(\) 或 \[\]，不要把公式放进反引号或代码块。"  # i18n-ok
           "行间公式的 $$ 单独占一行。公式内部可以换行，但不要在公式中插入空行；多行推导使用 aligned 环境。"  # i18n-ok
           "保留完整的上下标、括号和单位。提到原文位置时说“式 5”“第 4 页那段”，不要写 [p4-5] 这类内部编号。只输出回答本身，不要客套，不要重复问题。\n")  # i18n-ok
    if library_ctx:  # 問整個文獻庫（libask.py）：範圍裡每份的總覽、相關幾份的全文筆記、相關幾頁原文；讀者指著的地方在 D1
        from . import libask
        text = ("你在陪读者读文献，回答他边读边冒出来、要看好几份文件的问题。\n" + style_text + cn(libask.RULES) + fmt  # i18n-ok
                + ("" if ste else draw) + (cn(webtools.PROMPT) if web else "")
                + "\n\n" + library_ctx
                + "\n\n读者现在开着的是 D1，他指着的地方：\n" + _context(ws, anchor, quote, refs, page, whole=False)  # i18n-ok
                + ("\n\n" + marks if marks else "")
                + (f"\n\n之前的对话：\n{convo}" if convo else "")  # i18n-ok
                + _images_hint(images, engine)
                + ("\n\n" + aside_text if aside_text else "")
                + ("\n\n" + special.rstrip() if special else "")
                + ("\n\n" + cn(NEXT).rstrip() if suggest else "")
                + f"\n\n读者现在问：{ask}")  # i18n-ok
        return localize(text, langs.reply_code(meta))
    # 順序：不變的在前（說明、整份文件），會變的在後（讀者指著哪、對話、問題）——同一份文件接著問時前面那一大段吃得到快取
    text = (f"你在陪读者读一篇{noun}，回答他边读边冒出来的问题。你已经把整份{noun}读完了（下面有全文），回答时要放在整份里看，不要只看读者指着的那一小段。\n" + style_text  # i18n-ok
            + fmt
            + tool + (cn(webtools.PROMPT) if web else "")
            + doc
            + "\n\n" + _context(ws, anchor, quote, refs, page, whole=has_all)
            + (("\n\n问题可能涉及的其他页（按问题里的关键词找到的）：\n" + near_text) if near_text else "")  # i18n-ok
            + ("\n\n" + whole if whole else "")
            + ("\n\n" + marks if marks else "")
            + (f"\n\n之前的对话：\n{convo}" if convo else "")  # i18n-ok
            + _images_hint(images, engine)
            + ("\n\n" + aside_text if aside_text else "")
            + ("" if ste else "\n\n" + draw.rstrip())
            + ("\n\n" + special.rstrip() if special else "")
            + ("\n\n" + cn(NEXT).rstrip() if suggest else "")
            + f"\n\n读者现在问：{ask}")  # i18n-ok
    # 回答語言是繁體時整段提示詞轉成繁體，模型才不會跟著提示詞寫簡體（讀者的問題、原文和 TeX 不受影響）
    return localize(text, langs.reply_code(meta))


def whole_budget(engine: str) -> int:
    """整份文字不超過多少字就每個對話都帶上。按量計費的 API 門檻低一半（每一問都要重送一次）。"""
    return preread.WHOLE if engine in ("claude", "codex") else preread.WHOLE // 2


def _document(ws: Workspace, engine: str) -> tuple[str, bool]:
    """提示詞裡「整份文件」那一段，和整份文字是不是都在裡面。
    放得下：全文筆記（預讀寫的，有就帶）＋整份文字（本文和補充資料）。放不下：全文筆記＋全文地圖（每頁一行），相關頁由 prompt 另外找。"""
    brief = preread.text(ws)
    size = docmap.size(ws)
    has_all = 0 < size <= whole_budget(engine)
    parts = []
    if brief:
        parts.append("你之前把整份读完后写的全文笔记（每个部分讲什么、东西在哪一页；回答整体性的问题先看这里）：\n" + brief)  # i18n-ok
    if has_all:
        parts.append("整份文件的文字（按页，补充资料接在后面；公式和表格抽出来可能是乱的，以上下文为准）：\n" + docmap.full_text(ws, whole_budget(engine)))  # i18n-ok
    else:
        nav = docmap.outline(ws)
        if nav:
            parts.append("全文地图（每页在讲什么；问到别处时按页码去找）：\n" + nav)  # i18n-ok
    return ("\n\n" + "\n\n".join(parts)) if parts else "", has_all


# ---------- 流式输出 ----------
def cancel_when_gone(handler, cancel: threading.Event):
    """讀者按了停止（瀏覽器把這條連線關了）就馬上設 cancel；回傳收尾用的函式（答完叫一下）。
    以前要等到「下一次送字送不出去」才知道連線沒了——等第一個字的那二三十秒裡按停止，模型其實還在那邊想、額度照扣，
    一直到它吐出第一個字為止。請求的內容已經讀完、對方不會再送東西，所以這條連線變成「可讀」只有一種情況：對方關了。"""
    sock = getattr(handler, "connection", None)
    if sock is None:
        return lambda: None
    done = threading.Event()

    def watch():
        while not done.wait(0.3):
            try:
                readable, _, _ = select.select([sock], [], [], 0)
                if readable and sock.recv(1, socket.MSG_PEEK) == b"":
                    cancel.set()
                    return
            except (OSError, ValueError):  # 連線已經收掉了
                cancel.set()
                return
    threading.Thread(target=watch, daemon=True, name="chat-gone").start()
    return done.set


def stream(ecfg: dict, text: str, cwd: Path, cancel: threading.Event, on_model=None, meter=None, images=None, live=None,
           on_live=None, on_status=None, web: bool = False, on_source=None) -> Iterator[str]:
    """on_model(实际模型名)：Claude Code 开头会报它实际用的模型。meter：传了就记下这次回答的 token 用量。
    images：這次附的圖片檔，直接放進訊息（舊版 Claude Code 退回讓它自己 Read，提示詞裡寫了路徑）。
    live：{"thread", "turns", "followup_text", "tools", "system"}——接著哪個對話問；模型行程還記著前面幾輪時只送 followup_text
    （見 claude_live / codex_live）。on_live()：Codex 真的在逐字串流時叫一下（頁面就不用提示「寫完才會一次顯示」）。
    on_status(dict)：還沒出字時發生了什麼（Codex 重新連線、太擠自動再問、開始思考），頁面顯示在等待的那三個點旁邊；
    上網查的動作（{"kind": "search"|"open"|"find"}）什麼時候都報。web：可以上網查（模型不支援時當成沒開）；on_source(url, title, domain)：查到的網頁。"""
    e = ecfg.get("engine")
    images = list(images or [])
    live = dict(live or {})
    bad = netcheck.quick_problem(ecfg)  # 不等探测：每问一次都等 0.1–0.6 秒太慢，连不上时引擎自己会报
    if bad:
        raise engines.EngineError(bad)
    web = bool(web) and webtools.supported(ecfg)
    try:
        if e == "claude":
            yield from _stream_claude(ecfg["claude"], text, cwd, cancel, on_model, meter, images, live, web, on_status, on_source)
        elif e == "openai":
            yield from openai_api.stream(ecfg["openai"], text, cancel, meter, images, web=web, on_status=on_status, on_source=on_source)
        else:
            yield from _stream_codex(ecfg, text, cwd, cancel, meter, images, live, on_live, on_status, web, on_source)
    except engines.EngineError as err:
        msg = netcheck.explain(ecfg, str(err))
        if images and e == "openai" and tr("（此模型可能不支援圖片，請更換模型或移除圖片）") not in msg:
            msg += "\n" + tr("（此模型可能不支援圖片，請更換模型或移除圖片）")
        raise engines.EngineError(msg) from None


def read_dirs(cwd: Path) -> tuple[str, ...]:
    """Claude Code 在對話裡可以讀的資料夾：這份文件的資料夾、抽取文字的資料夾（雲端同步時放在本機快取，不在文件資料夾裡）。"""
    return tuple(dict.fromkeys([str(Path(cwd)), str(paths.derived(Path(cwd), "extract"))]))


def warm(ecfg: dict, cwd: Path, tools: str | None = "Read", system: str | None = None, web: bool = False) -> None:
    """讀者打開面板、開始打字、選了字：先把模型行程拉起來，按送出時少等一秒（不連網、不花額度）。"""
    e = ecfg.get("engine")
    if e == "claude":
        if tools == "Read" and web:
            tools = claude_live.WEB_TOOLS
        claude_live.warm(ecfg["claude"], cwd, tools, system, read_dirs(cwd) if tools and "Read" in tools else None)
    elif e == "codex":
        codex_live.warm(engines.for_translation(ecfg)["codex"])


def bound_turns(ecfg: dict, ws: Workspace, thread: str | None, web: bool = False) -> int | None:
    """這個對話的模型行程還活著、記著幾輪；沒有回 None（server 用它決定要不要只送追問）。上網的開關換了就不算（工具不一樣，要開新的）。"""
    e = ecfg.get("engine")
    web = bool(web) and webtools.supported(ecfg)
    if e == "claude":
        n = claude_live.bound_turns(thread)
        return n if n is not None and claude_live.bound_tools(thread) == (claude_live.WEB_TOOLS if web else "Read") else None
    if e == "codex":
        return codex_live.bound_turns(ws.id, thread, ecfg["codex"].get("model") or "", ws.root, web)
    return None


def _stream_codex(ecfg: dict, text: str, cwd: Path, cancel, meter, images, live: dict, on_live, on_status=None, web=False, on_source=None) -> Iterator[str]:
    """先走 app-server（逐字串流、記著對話）；起不來、或還沒出字就斷了，退回 codex exec 整段給。
    两条路都不拉起用户的 MCP 和用不到的功能（见 codex_lean）。"""
    lean = engines.for_translation(ecfg)
    if codex_live.enabled():
        got = False
        try:
            for piece in codex_live.stream(lean["codex"], text, cwd, cancel, meter, images, live.get("thread"), live.get("turns"),
                                           live.get("followup_text"), on_live, on_status, web, on_source):
                got = True
                yield piece
            return
        except codex_live.Unavailable as e:
            if got:
                raise
            log.warning("Codex app-server 用不了，这次改用 codex exec：%s", str(e)[-300:])
    yield engines.run(lean, text, cwd, images or None, cancel, meter)  # 一次性的 codex exec 不給上網（只有 app-server 那條路有）


def _stream_claude(c: dict, text: str, cwd: Path, cancel, on_model=None, meter=None, images=None, live=None, web=False,
                   on_status=None, on_source=None) -> Iterator[str]:
    """先走常駐行程（claude_live：預先啟動、記著對話、圖直接附上）；這版 Claude Code 不認那些參數就退回一次性呼叫。
    一次性呼叫只给 Read 一个工具（--tools Read）：其余内置工具的定义每问一次都要发，约 2.7 万 token。
    这版 Claude Code 不认 --tools、还没输出任何字时，去掉它再问一次。"""
    live = dict(live or {})
    images = list(images or [])
    if web and live.get("tools", "Read") == "Read":
        live["tools"] = claude_live.WEB_TOOLS
    tools = live.get("tools", "Read")
    dirs = read_dirs(cwd) if tools and "Read" in tools else None
    lean = True
    if claude_live.enabled():
        try:
            yield from _stream_live(c, text, cwd, cancel, on_model, meter, images, live, dirs, on_status, on_source)
            return
        except claude_live.Unsupported as e:
            log.warning("Claude Code 不认 --input-format stream-json，改用一次性调用：%s", str(e)[-300:])
            claude_live.disable()
            if images:  # 提示词是按“图在消息里”写的：补一句让它自己 Read
                text += _images_hint(images, "claude")
            lean = not (engines.option_unknown(e) and "--tools" in str(e))
    exe = engines.claude_path(c)
    if not exe:
        raise engines.EngineError(tr("找不到 Claude Code 命令，請先安裝並登入"))
    args = [exe, "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]
    if c.get("model"):
        args += ["--model", c["model"]]
    if c.get("reasoning_effort"):
        args += ["--effort", c["reasoning_effort"]]
    allow = ["--allowedTools", *claude_live.allow_rules(tools or "Read", dirs)]  # 放在最後：--allowedTools 後面的參數都會被它吃掉
    if not lean:
        yield from _stream_once(args + allow, text, cwd, cancel, on_model, meter, on_status, on_source)
        return
    said = []
    try:
        for piece in _stream_once(args + ["--tools", tools or "Read"] + allow, text, cwd, cancel, on_model, meter, on_status, on_source):
            said.append(piece)
            yield piece
    except engines.EngineError as e:
        if said or not engines.option_unknown(e):
            raise
        log.warning("Claude Code 不认 --tools，照旧调用：%s", str(e)[-300:])
        yield from _stream_once(args + allow, text, cwd, cancel, on_model, meter, on_status, on_source)


def _stream_live(c: dict, text: str, cwd: Path, cancel, on_model, meter, images: list, live: dict, dirs=None,
                 on_status=None, on_source=None) -> Iterator[str]:
    """常駐行程：綁著這個對話、輪數對得上的就接著問（只送 followup_text）；否則拿預熱好的或現開一個，送完整提示詞。"""
    tools = live.get("tools", "Read")
    system = live.get("system")
    thread = live.get("thread")
    s = claude_live.acquire(c, cwd, tools, system, thread, live.get("turns"), dirs)
    follow = live.get("followup_text") if s.turns > 0 else None
    if s.model and on_model:
        on_model(s.model)  # 追問時 init 事件不會再來一次
    ok = False
    try:
        for piece in s.turn(claude_live.content(follow or text, images), cancel, on_model, meter, None, on_status, on_source):
            yield piece
        ok = True
    finally:
        claude_live.release(s, keep=ok and bool(thread))


def _stream_once(args: list[str], text: str, cwd: Path, cancel, on_model=None, meter=None, on_status=None, on_source=None) -> Iterator[str]:
    proc = engines._popen(args, cwd)
    proc.stdin.write(text)
    proc.stdin.close()
    done = threading.Event()

    def kill_on_cancel():
        while not done.wait(0.2):
            if cancel.is_set():
                if proc.poll() is None:
                    proc.kill()
                return

    threading.Thread(target=kill_on_cancel, daemon=True).start()
    got = False
    rate = None
    try:
        for line in proc.stdout:
            if cancel.is_set():
                raise engines.Cancelled()
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("type") == "system" and ev.get("subtype") == "init" and ev.get("model") and on_model:
                on_model(ev["model"])
            if ev.get("type") == "stream_event":
                d = (ev.get("event") or {}).get("delta") or {}
                if d.get("type") == "text_delta" and d.get("text"):
                    got = True
                    yield d["text"]
            elif ev.get("type") == "rate_limit_event":
                rate = ev
            elif ev.get("type") in ("assistant", "user"):
                claude_live.web_events(ev, on_status, on_source)
            elif ev.get("type") == "result":
                if meter is not None:
                    meter.add(**usage.from_claude(ev, rate))
                if ev.get("is_error"):
                    raise engines.EngineError(tr("Claude Code 出错：{detail}", detail=str(ev.get("result") or ev.get("subtype"))))
                if not got and ev.get("result"):
                    yield ev["result"]
                return
        err = proc.stderr.read()[-400:]
        if not got:
            raise engines.EngineError(err or tr("Claude Code 没有输出"))
    finally:
        if proc.poll() is None:
            proc.kill()
        done.set()  # 让 kill_on_cancel 线程退出
