"""AI 回答裡的圖：什麼時候該畫、可以畫哪幾種、怎麼寫（頁面用 markup.js → flow.js／chart.js／viz.js／webimg.js／origfig.js 畫出來）。

以前每一題都把畫圖的語法整段附上，還要求「講到有結構的東西就配一張」，結果問一個詞也畫流程圖。讀者要的是：該有的時候才有。
所以先看問題分三種（level）：
  none  小問題（一個詞、一個符號、是不是、多少、為什麼是這個值）：不附語法，直接說這一題不用圖。提示詞短很多，也比較快開始回答
  may   要把一個方法、一段流程、幾個東西的差別講清楚：附語法，並說清楚什麼情況才值得畫
  must  讀者明講要圖，或按了「圖解」
論文自己有的圖（架構圖、結果圖）不重畫：寫 ```fig 區塊，頁面放原圖。編號由 resolve 換成頁碼和位置，存進回答裡，筆記、字卡裡也看得到。
"""
from __future__ import annotations

import re

from . import gallery
from .store import Workspace

NONE, MAY, MUST = "none", "may", "must"

_NOT_DRAW = "(?<![計计規规動动漫筆笔插油版壁國国刻描彩測测])"  # i18n-ok 計畫、規畫、動畫、漫畫、筆畫、插畫、刻畫、描繪：不是要你畫圖
_DRAW = re.compile(  # 明講要圖（i18n-ok 比對用，下同）
    _NOT_DRAW + r"[画畫繪绘](?:一|个|個|張|张|出|成|給|给|幾|几|圖|图|表|.{1,10}[圖图])|圖解|图解|(?:用|配|附|加|做|給|给|要|來|来|看)(?:我|他|你)?(?:一)?(?:張|张|個|个)?(?:示意|流程|架構|架构|關係|关系|比較|比较)?[圖图](?!\s*\d)|視覺化|可視化|可视化|"  # i18n-ok
    r"\b(?:draw|diagram|sketch|visuali[sz]e|flow ?chart|plot (?:it|this|the))\b", re.I)
_THAT = re.compile(r"(?:這|这|那|該|该|此|上|下|哪|第\s*\d+\s*)(?:一)?(?:張|张|個|个|幅)?\s*(?:\S{0,4})?[圖图]|(?:fig(?:ure)?|圖|图)\.?\s*\d", re.I)  # i18n-ok 指的是文件裡現成的圖，不是要你畫
_BIG = re.compile(  # 要講清楚一整件事
    r"怎麼(?:運作|做|走|來|跑|算出|進行|設計|實作|訓練)|怎么(?:运作|做|走|来|跑|算出|进行|设计|实现|训练)|如何|運作|运作|原理|機制|机制|流程|步驟|步骤|架構|架构|結構|结构|過程|过程|方法|整體|整体|整篇|整份|"  # i18n-ok
    r"比較|比较|差別|差别|差異|差异|不同|關係|关系|優缺點|优缺点|講解|讲解|從頭|从头|舉例|举例|幾何|几何|分佈|分布|曲線|曲线|"  # i18n-ok
    r"\b(?:how (?:does|do|is|are)|works?|pipeline|architecture|workflow|compare|comparison|differences?|versus|vs\.?|explain|walk me|relationship|trade-?offs?|geometr)", re.I)
_SMALL = re.compile(  # 一兩句話就答完
    r"什麼意思|什么意思|是什麼[？?]?\s*$|是什么[？?]?\s*$|是指|指的是|代表什麼|代表什么|意思|定義|定义|翻譯|翻译|縮寫|缩写|全名|全稱|全称|怎麼[念唸讀]|怎么[念读]|哪一?[頁页節节章行]|第幾|第几|多少|幾個|几个|"  # i18n-ok
    r"是不是|對嗎|对吗|嗎[？?]?\s*$|吗[？?]?\s*$|符號|符号|下標|下标|單位|单位|為什麼是|为什么是|為何是|为何是|有沒有|有没有|"  # i18n-ok
    r"\b(?:what(?:'s| is| are| does)|meaning|means?|define|definition|stand for|which page|how many|how much|is (?:it|this|that)|does (?:it|this|that)|translate|abbreviation)\b", re.I)
_DRAWN = re.compile(r"```(?:flow|viz|chart|pic|fig|mermaid)\b")


def level(ask: str, mode: str | None = None, quote: str = "") -> str:
    """這一題要不要圖。mode 是卡片上那幾顆按鈕（圖解、講解、推導…）。"""
    if mode == "diagram":
        return MUST
    s = " ".join(str(ask or "").split())
    draw = bool(_DRAW.search(s)) and not (_THAT.search(s) and not re.search(_NOT_DRAW + r"[画畫繪绘]|draw|圖解|图解|sketch", s, re.I))  # i18n-ok 比對用
    if draw:
        return MUST
    if mode in ("quiz", "derive", "solve"):
        return NONE
    if mode == "explain":
        return MAY
    small, big = bool(_SMALL.search(s)), bool(_BIG.search(s))
    if big and not (small and len(s) < 16):
        return MAY
    if small or len(s) <= 18:
        return NONE
    return MAY


# ---------- 提示詞 ----------
SKIP = "這一題用文字講清楚就好：不要畫圖，不要用程式碼區塊、符號或箭頭拼圖。論文裡剛好有對應的圖，說「見 Figure 3」就夠了。\n"  # i18n-ok 提示詞
WHEN = (
    "圖：先想要不要畫。大部分的回答不需要圖；只有沒有圖就很難講清楚時才畫，一個回答最多一張。\n"  # i18n-ok 提示詞
    "值得畫的：四個以上的部分互相連接的流程或架構；曲線、座標、幾何關係；三個以上項目的數量比較。\n"  # i18n-ok 提示詞
    "不要畫的：解釋一個詞、一個符號、一條式子、一個步驟；兩三件事的差別（用文字，或小表格）；兩三個方塊排成一列的流程（一句話就講完）；前面的回答已經畫過的同一件事。\n"  # i18n-ok 提示詞
    "畫了圖，文字就只補圖上看不出來的事，不要把圖再念一遍。\n"  # i18n-ok 提示詞
)
ASKED = (
    "圖：讀者要看圖。挑最能說明的那一種，一般一張，內容真的多才兩張；每張圖後面用一兩句話說從哪裡看起。"  # i18n-ok 提示詞
    "他說「畫」的時候就自己畫一張只講這件事的；文件的原圖裡只有一角相關時，不要拿整張原圖代替。\n"  # i18n-ok 提示詞
)
AGAIN = "前面的回答已經畫過圖：同一件事不要再畫，接著用文字講。\n"  # i18n-ok 提示詞
RULE = "圖一律用下面的程式碼區塊，頁面會畫成真的圖。不要用文字、符號或縮排拼圖（不要 ASCII 圖），也不要把流程寫成一長串箭頭。\n"  # i18n-ok 提示詞
ORIG = (
    "- 文件自己就有圖在講這件事（總覽圖、架構圖、結果的圖表）：放原圖，不要重畫。寫成\n"  # i18n-ok 提示詞
    "```fig\nFigure 3\n看：從左上角的輸入開始，沿著往下的箭頭看\n```\n"  # i18n-ok 提示詞
    "第一行照文件印的編號寫（Figure 3、Table II、圖 4）；沒有編號的投影片寫頁碼（p.12）。「看」那一行說從哪裡看起，可以省略。\n"  # i18n-ok 提示詞
)
# 範圍是好幾份文件（libask.py）：每一份都有 Figure 2，要寫清楚是哪一份的
ORIG_MANY = (
    "- 某一份文件自己就有圖在講這件事（總覽圖、架構圖、結果的圖表）：放原圖，不要重畫。寫成\n"  # i18n-ok 提示詞
    "```fig\nD3 Figure 2\n看：從左上角的輸入開始，沿著往下的箭頭看\n```\n"  # i18n-ok 提示詞
    "第一行先寫是哪一份（和引用用的代號一樣，一定要寫），再照那份文件印的編號寫（D3 Figure 2、D1 Table II、D5 圖 4）；沒有編號的投影片寫頁碼（D2 p.12）。一個區塊放一份的一張圖。「看」那一行可以省略。\n"  # i18n-ok 提示詞
)
FLOW = (
    "- 流程、架構、因果、從屬：```flow（Mermaid flowchart 的寫法）。第一行 flowchart LR（由左到右）或 flowchart TD（由上到下）；"  # i18n-ok 提示詞
    "節點 A[方框]、B(圓角)、C([輸入或輸出])、D{判斷}、E[(資料)]，文字裡有括號或引號就整段用雙引號包起來（A[\"f(x)\"]），換行用 <br>，可以寫 $TeX$；"  # i18n-ok 提示詞
    "最重要、這篇新提出的那一兩個節點後面加 :::key（A[DRMLP]:::key），會特別標出來；"  # i18n-ok 提示詞
    "連線 A --> B、A -->|說明| B、虛線 A -.-> B、粗線 A ==> B，可以連寫；分組用 subgraph enc[編碼器] … end（組裡可以寫 direction TD，也可以用組的 id 連線）。"  # i18n-ok 提示詞
    "節點的字要短（八個字以內），整張 4 到 10 個節點；先想好由上到下或由左到右的主線，旁支少一點，線才不會交叉。只有 flowchart 畫得出來，別的 Mermaid 圖種不要用。\n"  # i18n-ok 提示詞
)
CHART = (
    "- 數量比較、隨著什麼變化：```chart，一行一個。第一行「bar 標題」（長條）或「line 標題」（折線），接著是每一條的「名稱: 數值」：\n"  # i18n-ok 提示詞
    "```chart\nbar 各方法的平均 PSNR\ny: dB，越高越好\nPromptIR: 29.15\nAdaIR: 30.20\nDRNet: 30.45 *\n```\n"  # i18n-ok 提示詞
    "```chart\nline 每一輪的準確率\nx: 1, 2, 3, 4\ny: accuracy（%）\nPSP: 60, 66, 70, 77 *\nPCB: 58, 62, 66, 71\n```\n"  # i18n-ok 提示詞
    "要強調的那一條後面加 *。數字一定要是文件裡真的有的；示意用的在標題寫「示意」。最多八條長條、五條線。\n"  # i18n-ok 提示詞
)
VIZ = (
    "- 一批資料長什麼樣、矩陣、遮罩、幾種做法並排：```viz，內容是一小段 HTML，只能用這些部件：\n"  # i18n-ok 提示詞
    "<div class=\"viz\"><h4>標題</h4><div class=\"row\">　並排的 2 到 4 格\n"  # i18n-ok 提示詞
    "  <div class=\"panel\"><h5>小標題</h5><div class=\"cells\" data-map=\"10010/01001\"></div>　一排排小方塊：1 亮、0 暗、2 和 3 是另外兩種顏色、x 劃掉，/ 換行\n"  # i18n-ok 提示詞
    "  <div class=\"big\">K</div>　大字或數字　<p class=\"cap\">這一格的一句說明</p></div>\n"  # i18n-ok 提示詞
    "  <div class=\"arrow right\">說明</div>　兩格中間的箭頭（right 或 down，加 dashed 是虛線）</div>\n"  # i18n-ok 提示詞
    "<p class=\"note\">補充，例如「示意，非原文的圖」</p></div>\n"  # i18n-ok 提示詞
    "也可以用 <b>、<br>、<span class=\"tag\">、<span class=\"hl\">、<table>；文字裡可以寫 $TeX$。不能用 script、style、img、連結。\n"  # i18n-ok 提示詞
    "- 曲線、座標軸、幾何關係（決策邊界、向量、函數的形狀）：在 viz 裡放一個 <svg viewBox=\"0 0 320 160\">，"  # i18n-ok 提示詞
    "顏色用 class=\"ink\"、\"accent\"、\"muted\"、\"c2\"、\"c3\"，要塗滿加 \"fill\"、淡底色加 \"soft\"、粗線加 \"thick\"；畫簡單的就好。\n"  # i18n-ok 提示詞
)
# 網路上的圖：設定裡開著才告訴模型（config["web_images"]，webimg.py）。模型看不到實際挑到哪一張，所以圖說只能講這類圖一般怎麼看。
PIC = (
    "- 教科書裡有標準示意圖的通用概念（SVM 的最大間隔、卷積怎麼滑動、常態分佈、Transformer 的架構）：放維基百科上的圖，比自己畫準。寫成\n"  # i18n-ok 提示詞
    "```pic\n條目：Support vector machine\n找：maximum margin hyperplane\n說明：一兩句話，這類圖怎麼看、對應到你正在講的哪一點\n```\n"  # i18n-ok 提示詞
    "「條目」寫英文維基百科真的有的條目名，「找」用英文寫圖上要有的東西。你看不到實際挑到哪一張，「說明」不要描述顏色、位置。這份文件自己的內容網路上不會有，不要用這個。\n"  # i18n-ok 提示詞
)
TAIL = "圖的內容要忠於原文；自己編的例子要註明是示意。圖放在講它的那一段前面。\n"  # i18n-ok 提示詞


def figures(pics: bool = True, head: str = ASKED, many: bool = False) -> str:
    """畫圖那一段提示詞；pics＝可不可以放網路上的圖。head 換成 WHEN 就是「先判斷要不要畫」。many＝範圍是好幾份文件。"""
    return head + RULE + (ORIG_MANY if many else ORIG) + FLOW + CHART + VIZ + (PIC if pics else "") + TAIL


def block(ask: str, mode: str | None = None, quote: str = "", pics: bool = True, before: str = "", many: bool = False) -> str:
    """這一題的提示詞裡，圖的那一段。before：這個對話前面的回答（畫過了就不要再畫）。"""
    lv = level(ask, mode, quote)
    if lv == NONE:
        return SKIP
    return figures(pics, ASKED if lv == MUST else WHEN + (AGAIN if _DRAWN.search(before or "") else ""), many)


# ---------- 論文原圖 ----------
_FIG = re.compile(r"```fig[ \t]*\n([\s\S]*?)\n?```")
_PAGE = re.compile(r"^(?:p\.?|page|第)\s*(\d{1,4})\s*[頁页]?$", re.I)  # i18n-ok 比對用


def find(ws: Workspace, name: str, total: int) -> dict | None:
    """編號 → {page, rect, label}；p.12 是整頁。找不到就 None。"""
    name = " ".join(str(name or "").split())
    m = _PAGE.match(name)
    if m:
        n = int(m[1])
        return {"page": n, "rect": [0, 0, 1, 1], "label": f"p.{n}"} if 1 <= n <= max(total, 1) else None
    from . import talk  # 圖表編號的比對（Figure 3、圖 3-5、TABLE II）和講稿用同一套
    g = talk.match(gallery.items(ws), name)
    return {"page": g["page"], "rect": g["rect"], "label": g["label"]} if g else None


_DOC = re.compile(r"^[〔\[(]?\s*(D\d{1,3})\s*[〕\])]?\s*[,，:：的]?\s*(.*)$")  # i18n-ok 比對用


def _pages(ws: Workspace) -> int:
    return int(((ws.load("paper") or {}).get("meta") or {}).get("page_count") or 0)


def resolve(ws: Workspace, text: str, codes: dict | None = None, open_ws=None) -> str:
    """回答寫完：把 ```fig 裡的編號補上「哪一份、第幾頁、哪一塊」，之後放在哪裡都畫得出來。
    codes、open_ws：範圍是好幾份文件時（libask.py），編號前面的 D3 是哪一份、怎麼打開它。沒寫是哪一份就不猜。
    找不到那張圖：不放圖，留下是哪一張和「看」那一句。"""
    if "```fig" not in (text or ""):
        return text
    zh = bool(re.search(r"[一-鿿]", text))  # i18n-ok 比對用

    def one(m):
        rows = [r.strip() for r in m[1].split("\n") if r.strip()]
        name, look = (rows[0] if rows else ""), next((re.sub(r"^看[:：]\s*", "", r) for r in rows[1:] if re.match(r"看[:：]", r)), "")  # i18n-ok 規則、標點
        if any(re.match(r"@[0-9a-f]{6,40} ", r) for r in rows):  # 已經補過了
            return m[0]
        at, who, said = ws, "", name
        if codes:
            d = _DOC.match(name)
            doc = codes.get(d[1]) if d else None
            at, name = (open_ws(doc["id"]) if doc and open_ws else None), (d[2] if d else name)
            who, said = (f"（{doc['who']}）" if doc and doc.get("who") else ""), (f"〔{d[1]}〕 {name}" if doc else name)  # i18n-ok 標點
        g = find(at, name, _pages(at)) if at else None
        if g is None:
            if not name or _PAGE.match(name):
                return look
            ref = ("見" + ("" if re.match(r"[圖图表]", said) else " ") if zh else "See ") + said  # i18n-ok 回答的文字
            return ref + (("：" if zh else ": ") + look if look else ("。" if zh else "."))  # i18n-ok 標點
        return "```fig\n" + g["label"] + who + (f"\n看：{look}" if look else "") + f"\n@{at.id} {g['page']} {','.join(f'{v:.4f}' for v in g['rect'])}\n```"  # i18n-ok 提示詞
    return re.sub(r"\n{3,}", "\n\n", _FIG.sub(one, text))
