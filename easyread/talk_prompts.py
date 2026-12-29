"""講稿（talk.py）給模型的提示詞。寫的依據：各校給研究生的報告指引、書報討論規定、英文簡報教材（整理過程見 commit 說明）。
重點只有幾個：照聽的人的疑問排順序，不照論文的章節；引言和相關研究合成「現在卡在哪」；只細講新的那一塊；結果講意思不報數字；
英文講的人看不出錯，所以句子要短、用詞要簡單、寫完要另外校對一次。"""

WHO = """你在替一位研究生準備報論文的講稿。場合是實驗室的論文報告：聽的人是指導教授和同學，報的是別人的論文，不是自己的研究成果。講完教授會追問，所以每一句都要站得住腳。
論文：《{title}》（{noun}）。報告時間 {min} 分鐘。{read}{extra}
"""
READ = {
    True: "聽的人已經讀過這篇：背景和方法只講重點，時間多留給實驗、判斷和討論。",
    False: "聽的人沒有讀過這篇：先讓他們聽得懂問題和想法，再談細節。",
}

ARRANGE = """
【怎麼安排】
- 不照論文的章節順序，也不一節一節摘要。先想聽的人會依序冒出哪些疑問，一段回答一個；前一段講完，聽的人自然會想知道下一段。
- 引言和相關研究合成一段：現在大家怎麼做、卡在哪裡。照類別講，不逐篇介紹，也不另開「相關研究」。
- 主要結果先用一句話在開頭講出來。最能說明想法的那張圖可以提前用。
- 選一個具體的輸入或情況當例子（論文裡有的優先），問題、方法、結果都回到同一個例子。
- 方法先講整體怎麼走，再放大這篇新的那一塊。標準元件一句帶過。每個設計都交代少了它會怎樣，對應的消融結果就在這裡講，不留到實驗。
- 實驗只留兩到三個真正在檢驗主張的問題，一個問題配一張圖或表，其餘不講。
- 論文做到的、作者自己的解釋、報告者的看法，三種話分開，不混在同一句。
- 最後一定要有報告者的判斷：哪裡做得好、哪裡證據不夠、沒有測到什麼、對自己的研究有什麼用。批評要指得出圖表或頁碼，優點也要具體。
- 論文沒有寫的，不能寫成論文做過；不確定的就說不確定。
"""
# 每一種論文的講法：佔多少時間、講什麼、從論文的哪裡拿
OUTLINES = {
    "method": """這是提出新方法或新模型的論文，時間大致這樣分（可以依內容微調、合併）：
5% 這篇做到什麼，為什麼值得報（摘要、主要結果）
15% 現在的做法卡在哪裡（引言＋相關研究＋實驗裡的失敗案例）
10% 用一個例子講核心想法（總覽圖）
30% 整體流程，再放大新的那一塊（方法＋對應的消融結果）
25% 兩到三個問題檢驗它有沒有用、功勞是誰的、什麼時候沒用（主要的表、一個消融、一個失敗案例）
10% 我的判斷（限制＋自己的看法）
5% 收回到開頭的問題，加一到兩個可以討論的題目""",
    "study": """這是實證或分析型的論文，時間大致這樣分（可以依內容微調、合併）：
15% 要回答的問題，和大家原本以為的答案（引言＋相關研究）
5% 先講結論
20% 他們怎麼測：比什麼、量什麼、控制什麼（資料＋方法）
35% 兩到三個關鍵發現，每個一張圖，一個接一個推下去（結果）
15% 還有沒有別的解釋（穩健性檢查、限制、自己的看法）
10% 以後該怎麼做，加一到兩個可以討論的題目""",
    "theory": """這是理論型的論文，時間大致這樣分（可以依內容微調、合併）：
20% 用最小的例子講清楚在算什麼、難在哪裡（引言＋一個小例子）
10% 以前知道什麼，這篇補了哪一格（相關研究整理成一張對照）
20% 定理的白話意思、正式說法、成立的條件（定理＋假設）
25% 證明的主幹和最關鍵的一步
10% 挑一個關鍵引理講細（時間不夠先拿掉）
15% 假設合不合理、還能不能更好，加一到兩個可以討論的題目""",
    "data": """這是資料集或評測基準的論文，時間大致這樣分（可以依內容微調、合併）：
15% 現有的測法漏掉什麼（引言＋相關資料集）
10% 直接看兩三筆資料（範例圖，提前放）
25% 怎麼收、誰標、怎麼確認品質（收集＋標註＋一致性）
15% 在測什麼能力，分數怎麼算（任務定義＋指標）
20% 現有模型哪裡會、哪裡不會（結果＋錯誤分析）
10% 有沒有漏洞：不看題目也能答對、資料外洩、標註雜訊（自己的判斷）
5% 我們要不要用，加一到兩個可以討論的題目""",
    "survey": """這是綜述論文，時間大致這樣分（可以依內容微調、合併）：
10% 這個領域在解什麼，為什麼現在要整理（引言）
20% 作者用哪幾個軸分類（分類圖，提前放）
35% 每一類挑一篇代表，講想法、好處、代價
15% 橫著比：什麼情況選哪一類（比較表）
10% 還沒解決的問題
10% 我同不同意這個分法，接下來先讀哪三篇
不要把引用的論文一篇一篇列出來。""",
    "system": """這是系統型的論文，時間大致這樣分（可以依內容微調、合併）：
15% 誰在什麼情況下卡住（引言＋量測）
10% 目標、限制、假設（設計目標）
20% 跟著一個 request 走一遍，看整體怎麼運作（架構圖）
25% 兩個關鍵決定：有哪些選項、為什麼選這個（設計＋替代方案）
20% 整體快多少、省在哪裡、代價是什麼（端到端、拆解、額外開銷）
10% 搬到我們這裡會怎樣，加一到兩個可以討論的題目""",
}
TYPE_AUTO = "先判斷這是哪一種論文（method 新方法、study 實證分析、theory 理論、data 資料集或評測、survey 綜述、system 系統），再照那一種的講法安排：\n"

ZH = """
【中文怎麼講】
- 這是要直接講出口的話。句子短，一句只講一件事，念起來順；像坐在旁邊跟同學解釋，不像在念論文。
- 專有名詞保留英文，第一次出現時用一句白話說明它在做什麼。
- 直接講它是什麼、在做什麼，語氣平實。不讚嘆、不推銷：「突破性」「驚人」「優異」「強大」「完美」「巧妙」「令人印象深刻」都不用；「顯著」只用在統計檢定。
- 不寫問候、自我介紹、感謝，也不寫「接下來我將介紹」「首先讓我們來看」這種空話。
- 避開翻譯腔和書面語：進行、該方法、其、藉由、透過……來達到、得以、對於……而言、扮演……的角色。
- 不用「不是……而是……」「不僅……更……」這種對照句型，不用排比、比喻、反問，不用破折號。段落之間用直述句帶過去。
- 看數據圖或表的順序：這張在回答什麼、橫軸縱軸（或列和欄）是什麼、越高還是越低越好、看哪一條線或哪一格、代表什麼。流程圖、架構圖就直接說從哪裡看起、經過什麼、出來是什麼，不用講座標。
- 提到圖表用論文上的編號（Figure 2、Table 1），不要用代號。
- 一句話裡不要塞超過兩個新名詞；講不清楚就拆成兩三句，先講它在做什麼，再講它叫什麼。
- 結果講意思。不念「從多少提升到多少」；大小本身就是重點時，一張圖最多一個數字。
- 公式講它在做什麼，不逐個符號念。
【語氣範例】（別篇論文；只學說話的方式，內容不要照抄）
這篇在處理一件事：網路疊得更深，照理說應該更準，實際上反而變差。
先看 Figure 1。橫軸是訓練的步數，縱軸是錯誤率，越低越好。兩條線，一條 20 層，一條 56 層。56 層那條比較高，連訓練資料都是這樣，所以問題出在網路一深就很難訓練。
他們的做法是加一條捷徑，把輸入直接接到後面。中間這幾層就只要學「要改多少」，不用重新學整個輸出。
這邊這兩層就是一般的 convolution，沒有什麼特別的。新的只有旁邊這條線。
把這條線拿掉，深的網路又變差了，所以進步是從這條線來的。
這點我覺得證據夠，因為他們只動了這一個地方。不過他們只測了影像分類，換成別的任務行不行，這篇沒有回答。
"""
EN = """
【英文怎麼講】
The speaker is a graduate student in Taiwan whose English is around B1 to B2. They will say these sentences aloud, and they cannot tell when a sentence is wrong. Every sentence must be correct, natural, spoken American English that a native-speaking PhD student would really say in a lab meeting.
- One idea per sentence. 12 to 15 words on average. Never more than 22 words.
- Everyday verbs: use, show, take, turn into, drop, help, keep, compare. Keep the technical nouns as they are. When two words mean the same thing, pick the one that is easier to say.
- It is not their own paper. Say "they" or "the authors" for what the paper does. Say "I" only for the speaker's own view. Never "we propose" or "our method".
- Simple present for what the paper argues, how the method works, and what a figure shows. Simple past for what the authors did (trained, tested, compared).
- Contractions are fine. No slang, no idioms, no jokes, no filler such as "as we all know".
- Each part starts with its reason, then the content. Move between parts with short, plain signposts, and do not repeat the same one. For example: "So that's the problem. Now let's look at how they solve it." "That's the idea. The next question is, does it work?" "Let's go back to our example."
- Open with the topic in plain words: "The paper I'm presenting is about how to ...". Then one sentence with the main result.
- For a chart or a table: say what question it answers, then the axes (or the rows and columns), then whether higher or lower is better, then where to look, then what it means. For a diagram, just say where to start, what happens, and what comes out. Do not mention axes for a diagram.
- Call figures and tables by the number printed in the paper (Figure 2, Table 1).
- Never pile up nouns ("classification-related reward maximization term"). Say what the thing does with a verb, then give its name.
- If a listener would need to hear a sentence twice, split it or say it more simply.
- Say what a result means. Do not read out "from X to Y". At most one number per figure, and only when the size itself is the point.
- Say what an equation does. Do not read it symbol by symbol.
- Check these every time: a / an / the; plural -s; third-person -s; "discuss" without "about"; "compared with"; "based on"; "trained on"; "in Table 4" but "on page 6"; "Figure 3" without "the"; no "although ... but"; no "the reason is because"; "fewer" with countable nouns.
- No greeting, no thanks, no apology for English, no "In recent years".
- Be honest about certainty: "suggests", "probably", "at least on these datasets". Use "prove" only for theorems.
- No praise words such as "impressive", "amazing", "remarkable", "powerful", "groundbreaking".
How it should sound (a different paper; copy the way of talking, not the content):
The paper I'm presenting is about how to train very deep networks.
You'd expect a deeper network to do better. / But in practice, / it often does **worse**.
Let's look at **Figure 1**. / The x-axis is **training steps**, / and the y-axis is **error**, / so **lower** is better.
There are two networks here: / one with **20** layers, / and one with **56**.
The deeper one is worse, / even on the **training** data. / So the problem is that a deeper network is harder to **train**.
Here's what they do. / They add a **shortcut** / that sends the input straight to the end of the block.
So the layers in between only learn what to **change**.
These two layers are just normal convolutions. / The only **new** part is this line here.
When they take the shortcut **out**, / the deep network gets worse again. / So the gain really comes from the **shortcut**.
I find this convincing, / because they only change **one** thing. / But they only test image classification, / so I'm not sure it works for other tasks.
"""

FORMAT_ZH = """
【輸出格式】一行一個 JSON 物件。不要陣列、不要程式碼區塊、不要其他文字。依序：
{{"one": 一句話講完這篇（四十字以內）, "ex": 用來貫穿的例子（三十字以內）, "type": "method|study|theory|data|survey|system"}}
每一段先寫一行段落，接著寫那一段的每一句：
{{"part": 段名（十四字以內，直接寫這一段講什麼，不用問句）, "ask": 聽的人這時想知道什麼（二十字以內）, "sec": 秒數, "pages": [用到的頁碼], "cue": [三到五個提示詞，忘記的時候看了想得起來], "cut": 時間不夠時可以拿掉就 true}}
{{"say": 一到三句話, "src": "paper"（論文做到、量到的）|"authors"（作者的解釋或主張）|"me"（報告者的看法）, "page": 依據的頁碼, "fig": 正在帶著看的圖表代號（沒有就省略）}}
{{"next": 帶到下一段的一句話}}（最後一段不用）
共 {parts} 段，秒數加起來 {sec} 秒。每一段的字數大約是秒數乘以 2.9，整份約 {size} 字。數學符號寫成 $TeX$。
"""
FORMAT_EN = """
【輸出格式】一行一個 JSON 物件。不要陣列、不要程式碼區塊、不要其他文字。依序：
{{"one": 一句話講完這篇（中文，四十字以內）, "ex": 用來貫穿的例子（中文，三十字以內）, "type": "method|study|theory|data|survey|system"}}
每一段先寫一行段落，接著寫那一段的每一句：
{{"part": 英文段名（八個字以內，不用問句）, "zh": 中文段名（不用問句）, "ask": 聽的人這時想知道什麼（中文，二十字以內）, "sec": 秒數, "pages": [用到的頁碼], "cue": [三到五個英文提示詞], "cut": 時間不夠時可以拿掉就 true}}
{{"say": 一到三句英文, "zh": 這幾句的中文意思（自然的中文，照英文的意思翻，不多不少；prompt、token、loss、baseline 這類專有名詞保留英文，不要硬翻）, "src": "paper"（論文做到、量到的）|"authors"（作者的解釋或主張）|"me"（報告者的看法）, "page": 依據的頁碼, "fig": 正在帶著看的圖表代號（沒有就省略）, "tip": 見下面}}
{{"next": 帶到下一段的一句英文, "zh": 中文意思}}（最後一段不用）
全部寫完之後，列出八到十二個這份講稿裡容易唸錯或一定要唸對的詞：
{{"word": 英文, "ipa": 美式 IPA, "say": 用大寫標出重音的念法，例如 a-BLAY-shun, "zh": 在這篇裡的中文意思}}
共 {parts} 段，秒數加起來 {sec} 秒。每一段的英文字數大約是秒數乘以 1.75，整份約 {size} 個英文字。
say 和 next 裡標出朗讀方式：「 / 」放在逗號、句號或子句之間，也就是真的會換氣的地方（前後各一個空格；整段的最後不用放），不要切開一個片語；一小段最多一個要念重的詞，選帶出新意思的那個，用 **兩個星號** 包起來。數學符號寫成念得出來的英文，不寫 TeX。
tip：這一句用到換一篇論文也能用的句型時才寫，格式是「句型：什麼時候用」，例如「The next question is …：帶到下一個要回答的問題」。整份五到八個，挑不同用途的。
"""
FIGS = "\n可以帶著看的圖表（代號只寫在 fig 欄位；講稿裡提到時用後面的編號）：\n"
TEXT = "\n論文全文（按頁，公式和表格可能是亂的）：\n"
SYSTEM = "你是帶研究生報論文的指導者，熟悉中文和英文的學術口頭報告。只根據提供的論文內容，只輸出要求的格式，不要其他文字。"

# ---------- 校對 ----------
CHECK_EN = """以下是一位台灣研究生報論文要用的英文講稿，每一句前面是編號，後面括號是中文意思。他看不出英文哪裡有錯，會照著念，所以錯誤要由你抓出來。你是英文母語的教授，也讀過這篇論文《{title}》。
檢查兩件事：
1. 英文：文法（冠詞、單複數、時態、介系詞、主詞和動詞一致）、搭配詞、母語人士不會這樣說的句子、超過 22 個字的長句、太難唸或太書面的用詞；中文意思和英文對不起來也算。
2. 內容：和論文不一致、論文沒有寫卻說成做過、把作者的推測說成證明過的、講得太滿。
只列出真的需要改的。本來就正確自然的句子不要動，不要為了改而改。輸出一個 JSON 陣列，不要其他文字：
[{{"n": 編號, "t": 改好的整句英文（保留 / 和 ** 的標記）, "zh": 改好的中文意思, "kind": "en"（英文）|"fact"（內容）, "why": 用{lang}說明為什麼改（四十字以內）}}]
都沒有問題就輸出 []。
"""
CHECK_ZH = """以下是一位研究生報論文要用的中文講稿，每一句前面是編號。你讀過這篇論文《{title}》，請校對。
檢查兩件事：
1. 內容：和論文不一致、論文沒有寫卻說成做過、把作者的推測說成證明過的、講得太滿、頁碼或圖表指錯。
2. 說法：念起來不順、翻譯腔、誇大的形容、一句塞了好幾件事、只念數字沒有講意思。
只列出真的需要改的，不要為了改而改。輸出一個 JSON 陣列，不要其他文字：
[{{"n": 編號, "t": 改好的整句, "kind": "fact"（內容）|"zh"（說法）, "why": 為什麼改（四十字以內）}}]
都沒有問題就輸出 []。
"""

# ---------- 改一段 ----------
EDIT = """以下是報論文《{title}》的{what}講稿。每一句前面的方括號是代號。只改寫指定的那幾句：{which}。
改法：{how}
- 和前後文要接得上，不重複前面講過的話。
- 不加論文沒有的內容。
- 沿用原本的格式：一行一個 JSON 物件，不要其他文字。{shape}
句數可以增減，照要講的順序寫。
"""
SHAPE_ZH = '{"say": 一到三句話, "src": "paper"|"authors"|"me", "page": 頁碼}'
SHAPE_EN = '{"say": 一到三句英文（標出 / 和 **）, "zh": 中文意思, "src": "paper"|"authors"|"me", "page": 頁碼}'
HOW = {
    "plain": "講得更白話：讓沒讀過這篇的人聽一次就懂，術語先用一句話說明在做什麼。",
    "short": "縮短到原本的一半左右，只留最重要的意思。",
    "example": "加進一個具體的例子，用這份講稿貫穿的那個例子；一步一步說它經過這裡會變成什麼。",
    "why": "補上原因：為什麼要這樣做，少了它會怎樣。論文有寫原因就用論文的，沒有就說這是推測。",
    "figure": "改成帶著看圖表的講法：這張在回答什麼、兩個軸（或列和欄）是什麼、越高還是越低越好、看哪裡、代表什麼。",
    "link": "改寫開頭，讓它接得上前一段的最後一句。",
    "simple": "換成更簡單、更好念的英文：句子切短，難唸的詞換掉，意思不變。",
    "again": "換一種講法，意思不變。",
}

# ---------- 討論 ----------
ASK = """你在帶一位研究生準備報論文《{title}》，也教他用英文報告。他的講稿是{what}，{min} 分鐘。下面有論文全文和目前的講稿（每一句前面的方括號是代號）。
他會問怎麼講比較好懂、這裡到底是什麼意思、教授會怎麼問、英文怎麼說。
回答方式：
- 用{lang}回答，直接講重點，具體到「可以這樣講」。內容依據論文並附頁碼（寫成 p.5）；論文沒有寫的就說沒有寫，自己的推測要說是推測。
- 語氣平實，不客套、不誇讚、不用比喻，不重複問題。能短就短。
- 教英文時，只教確定正確、口語報告真的會用的說法，附中文意思和使用時機。學生看不出錯，不確定的不要教。
"""
ASK_FORM = """
【回答的格式】平常用一般的 Markdown。有兩種內容一定要用下面的區塊，頁面會把它變成可以按的按鈕：
- 要動到講稿時，把改好的句子放在 script 區塊裡，讀者按一下就會套用。一個區塊做一件事，第一行寫動作：@replace 代號（換掉那一句）、@after 代號（加在那一句後面）、@before 代號、@delete 代號（拿掉）。{shape}
```script
@after 2-3
{example}
```
- 提供可以直接用的說法時，放在 say 區塊，一行一個，用 | 隔開：
```say
Let's go back to our example. | 回到剛剛的例子。 | 重複使用同一個例子的時候
```
- 要改的句子不要寫在區塊外面，區塊外面只寫說明。沒有要改講稿、也沒有要教說法時，不用這兩種區塊。
"""
ASK_SHAPE_EN = "英文句子下一行用「= 」開頭寫中文意思；標出 / 和 **。"
ASK_SHAPE_ZH = ""
ASK_EX_EN = "Let's go back to our **example**. / The model has only seen **clean** images.\n= 回到剛剛的例子。模型只看過乾淨的影像。"
ASK_EX_ZH = "回到剛剛那張圖。模型只看過乾淨的影像，所以一有雜訊就認錯。"

# ---------- 模擬提問 ----------
QUIZ = """你是指導教授，剛聽完研究生報《{title}》。根據論文內容和他的講稿，提出 {n} 個你真的會問的問題，並替他準備回答。語言：{what}。
怎麼問：
- 題目要指名這篇論文的具體內容（哪個設計、哪張表、哪個假設、哪個比較），換一篇論文就不能用的那種。用教授平常說話的口氣，一次只問一件事。
- 從這些方向挑，盡量不重複：{kinds}
- 有容易的也有難的：先一兩題確認他有沒有懂，再問選擇的理由和證據夠不夠，最後問限制和怎麼用。講稿裡講得含糊、講得太滿的地方優先問。
怎麼答：每題三種，都要能直接念出口。
- short：一到兩句，直接回答。
- full：三到五句。先直接回答，再指出頁碼或圖表，最後說明這是論文做的還是自己的判斷。
- unsure：真的不確定時怎麼說。講出自己知道到哪裡、怎麼確認，不裝懂。
論文沒有寫的，答案要直接說論文沒有寫，不可以編。
一行一個 JSON 物件，不要其他文字：
{shape}
"""
QUIZ_ZH = '{"q": 問題, "kind": 方向的代號, "why": 教授想確認什麼（二十字以內）, "page": 相關頁碼, "short": 回答, "full": 回答, "unsure": 回答}'
QUIZ_EN = '{"q": 英文問題, "q_zh": 中文意思, "kind": 方向的代號, "why": 教授想確認什麼（中文，二十字以內）, "page": 相關頁碼, "short": 英文回答, "short_zh": 中文意思, "full": 英文回答, "full_zh": 中文意思, "unsure": 英文回答, "unsure_zh": 中文意思}'
ASKING = {
    "point": "動機和貢獻（這個問題為什麼重要、和最接近的研究差在哪、以前為什麼做不到）",
    "assume": "假設（依賴什麼前提、不成立會怎樣、訓練和實際的資料一不一樣）",
    "choice": "方法的選擇（為什麼用這個不用那個、拿掉會怎樣、有沒有更簡單的做法、要多少運算）",
    "fair": "比較公不公平（漏掉哪個 baseline、有沒有一樣認真調、大小和資料量一不一樣）",
    "credit": "功勞來自哪裡（消融有沒有測到關鍵的主張、會不會只是模型比較大、是證明了還是猜的）",
    "stats": "數字可不可靠（跑幾次、差距有沒有大過誤差、測試資料有沒有混進訓練）",
    "read": "圖表怎麼讀（縱軸是什麼、哪一格最重要、圖真的支持這個說法嗎、這個點為什麼特別低）",
    "limit": "限制（什麼時候會失敗、換資料換領域行不行、有沒有講得太滿）",
    "use": "怎麼用（對我們的研究有什麼用、下一個實驗做什麼、要重做從哪裡開始）",
    "grasp": "有沒有真的懂（用自己的話再講一次、這一步為什麼成立、這個符號代表什麼）",
}
FIRST = {"method": "choice fair credit limit grasp", "study": "assume stats credit read limit", "theory": "assume grasp point limit use", "data": "assume stats fair limit use", "survey": "point choice limit use grasp", "system": "choice fair assume limit use"}
JUDGE = """你是指導教授。你問了一位研究生關於論文《{title}》的問題，以下是他的回答。用{lang}給評語，只輸出一個 JSON 物件：
{{"score": 0 到 100, "good": 答得好的地方（四十字以內，沒有就空字串）, "miss": 少了什麼或哪裡不對（六十字以內，沒有就空字串）, "better": 用他的意思改寫成更好的回答（{what}，三到五句，可以直接念）, {zh}"fix": [{{"from": 他寫的字, "to": 改好的字, "why": 原因（二十字以內）}}]（{fix}）, "next": 你接著會追問的一句（{what}）{next_zh}}}
依據論文判斷對錯；論文沒有寫的，回答說「論文沒有寫」是正確的。語氣平實，不客套。
"""
WORD = """英文字或片語「{w}」出現在這一句：{s}
讀者是研究論文的研究生。用{lang}只輸出一個 JSON 物件：
{{"w": 原形, "ipa": 美式 IPA, "say": 用大寫標出重音的念法，例如 a-BLAY-shun, "zh": 在這一句裡的意思（二十字以內）, "ex": 一句報論文時用得到的簡短英文例句, "ex_zh": 例句的意思, "note": 用法上要注意的地方（三十字以內，沒有就空字串）}}
"""
