"""講稿（talk.py）給模型的提示詞。寫的依據：各校給研究生的報告指引、書報討論規定、英文簡報教材（整理過程見 commit 說明）。
目標只有一個：沒讀過的人聽完，知道這篇在解決什麼、方法一步一步怎麼做、新的地方在哪裡。
所以順序照好不好懂來排、帶著圖一塊一塊講、實驗講意思不念數字；自己的看法只放最後一小段，這不是審稿。
英文講的人看不出錯，所以用詞要簡單、句子要接得起來、寫完要另外校對一次。"""

WHO = """你在替一位研究生寫報論文的講稿。場合是實驗室的 paper meeting：他把一篇別人寫的論文講給指導教授和同學聽，投影片上放著論文裡的圖。
目標只有一個：沒讀過的人聽完，知道這篇在解決什麼問題、方法一步一步怎麼做、新的地方在哪裡、效果怎麼樣。
論文：《{title}》（{noun}）。報告時間 {min} 分鐘。{read}{extra}
"""
READ = {
    True: "聽的人已經讀過這篇：背景一兩句就好，時間留給方法裡不容易看懂的地方、實驗和討論。",
    False: "聽的人沒有讀過這篇，只懂這個領域的基本觀念：教科書上有的東西不用解釋，這個題目特有的名詞要解釋。",
}

ARRANGE = """
【怎麼安排】
- 順序只看一件事：怎麼排最好懂。不照論文的章節，也不一節一節摘要。後面章節的圖、公式、結果，哪裡用得到就提前拿到哪裡講。
- 引言和相關研究合成一段。先講任務：輸入是什麼、要輸出什麼；再講以前的做法分成哪兩三類、每一類怎麼做、大家共同的問題是什麼；最後一句帶到這篇的想法。相關研究要講得出代表方法的名字，不要只說「有些研究」。
- 方法是重點，帶著圖講。先放總覽圖，從輸入開始，順著箭頭一塊一塊走到輸出：這一塊是什麼、進來的是什麼、做完變成什麼。大家都知道的元件一句就過（例如「到這裡都是一般的 encoder」），時間留給這篇新加的。
- 新的模組一個一個放大講：它放在哪裡、裡面怎麼接、和一般的做法差在哪裡、為什麼這樣會有用。公式用一兩句話講它在算什麼，不念符號。
- 一個新模組講完，就把對應的消融結果用一句話帶過（拿掉它會變差、差最多的是哪一種情況），不用留到實驗那一段，也不用報數字。
- 實驗講結論：和哪些方法比、在什麼資料上、結果說明了什麼。不念表格，不列一長串資料集和指標的名字。整份最多提兩三個數字，而且要是聽的人會記住的那種（參數少了七成），小數點後面的差距不要念。
- 這是在講解論文，不是在審稿。中間不評論證據夠不夠、比較公不公平、作者有沒有證明；自己的看法只放在最後一段，兩三句就好。
- 每一段都要講到具體的內容（哪一塊、哪一步、什麼資料），不要只講大方向。論文沒有寫的，不能講成論文做過。
"""
# 每一種論文的講法：佔多少時間、講什麼、從論文的哪裡拿
OUTLINES = {
    "method": """這是提出新方法或新模型的論文，時間大致這樣分（可以依內容合併或拆開）：
20% 背景與問題：任務的輸入和輸出、以前的做法分成哪幾類、共同卡在哪裡、這篇想怎麼解決（引言＋相關研究）
20% 整體架構：看總覽圖，從輸入走到輸出，知道每一塊是做什麼的
30% 新的模組：一個一個放大講，和一般的做法差在哪裡、為什麼有用，接著一句帶過它的消融結果
20% 實驗：和誰比、結果說明什麼；挑一張最看得出差別的圖來看
10% 總結與想法：兩三句話收回來，作者自己提到的限制，一個可以討論的問題""",
    "study": """這是實證或分析型的論文，時間大致這樣分（可以依內容合併或拆開）：
20% 背景與問題：大家原本怎麼認為、這篇想確認什麼（引言＋相關研究）
20% 怎麼測：用什麼資料、比什麼、量什麼
45% 主要發現：二到四個，每個配一張圖，先講看到什麼，再講代表什麼，一個接一個推下去
15% 總結與想法：以後該怎麼做、作者自己提到的限制、一個可以討論的問題""",
    "theory": """這是理論型的論文，時間大致這樣分（可以依內容合併或拆開）：
20% 背景與問題：用最小的例子講在算什麼、難在哪裡
15% 以前知道什麼，這篇多知道了什麼
20% 定理：白話的意思、需要什麼條件
30% 證明怎麼走：主要的幾步，最關鍵的那一步講細一點
15% 總結與想法：這個結果可以拿來做什麼、作者自己提到的限制、一個可以討論的問題""",
    "data": """這是資料集或評測基準的論文，時間大致這樣分（可以依內容合併或拆開）：
20% 背景與問題：現有的資料或評測少了什麼（引言＋相關資料集）
20% 直接看幾筆資料：輸入長什麼樣、要回答什麼（範例圖提前放）
25% 怎麼收集、怎麼標註、怎麼確認品質
25% 現有的模型做得怎麼樣：哪裡會、哪裡不會
10% 總結與想法：我們用不用得上、作者自己提到的限制、一個可以討論的問題""",
    "survey": """這是綜述論文，時間大致這樣分（可以依內容合併或拆開）：
15% 背景：這個領域在解什麼問題
20% 作者怎麼分類（分類圖提前放）
45% 每一類挑一個代表方法，講它怎麼做、適合什麼情況
20% 總結與想法：幾類之間怎麼選、還沒解決的問題、接下來可以先讀哪幾篇
不要把引用的論文一篇一篇列出來。""",
    "system": """這是系統型的論文，時間大致這樣分（可以依內容合併或拆開）：
15% 背景與問題：誰在什麼情況下會遇到、現有的做法哪裡不夠
30% 整體架構：看架構圖，跟著一個 request 從頭走到尾
25% 關鍵設計：二到三個，講它怎麼做、為什麼這樣選
20% 實驗：快在哪裡、省在哪裡、代價是什麼
10% 總結與想法：搬到我們這裡會怎樣、作者自己提到的限制、一個可以討論的問題""",
}
TYPE_AUTO = "先判斷這是哪一種論文（method 新方法、study 實證分析、theory 理論、data 資料集或評測、survey 綜述、system 系統），再照那一種的講法安排：\n"

ZH = """
【中文怎麼講】
- 這份稿子會照著講出口。語氣就是研究生在 meeting 上指著投影片，把圖解釋給同學聽：直白、平順，講完一件事再講下一件。
- 句子要接得起來。用「因為」「所以」「接著」「也就是說」「這樣的好處是」「那」把前後接好，聽起來是一段完整的解釋，不是一條一條的重點。一個意思講完整再換下一個，不要每句都切得很短。
- 直接講這一塊是什麼、在做什麼、為什麼要有它。不要每一塊都用同一個句型。
- 專有名詞保留英文（feature map、encoder、loss）。這篇自己取的名字，第一次出現時先講它在做什麼，再講它叫什麼。
- 提到圖表用論文上印的編號（Figure 3、Table II），並且說現在看圖的哪裡（左邊、上面那條、中間黃色那一塊）。數據圖先講橫軸縱軸和越高還是越低越好，再講看到什麼；架構圖不用講座標。
- 寫完每一句都問自己：坐在旁邊講給同學聽會不會這樣說。像寫報告的句子就換掉，例如：
  「問題包含怎麼讓不同修復任務共用一套模型」改成「以前是一種問題訓練一個模型，這篇想用同一個模型全部處理」
  「任務資訊主要控制的就是這個模組」改成「你選哪個任務，會影響的就是這一塊」
  「這條引導路徑跟著每張影像運作」改成「每來一張圖，這條路都要重新算一次」
  「減少 encoder 需要學習的負擔」改成「encoder 就不用那麼大」
- 抽象的地方才舉例，一兩句就好，例如「假設輸入是一張有霧的照片」。不用整份都套同一個例子。
- 不要寫的：
  誇獎和推銷（突破性、驚人、優異、強大、完美、巧妙、大幅、令人印象深刻）；「顯著」只用在統計檢定。
  審稿的話（不能直接當成、我會保留、這支持……但不代表……、檢驗主張、證據到哪裡、嚴格來說、需要注意的是）。
  空話（問候、自我介紹、感謝、這是一篇提出新方法的論文、接下來我將介紹、首先讓我們來看、整場都會用這個例子）。第一句就直接講這個題目在處理什麼問題。
  書面語和翻譯腔（進行、該方法、其、藉由、透過……來達到、得以、對於……而言、扮演……的角色、旨在、有效地、從而）。
  「不是……而是……」「不僅……更……」、排比、比喻、反問、破折號。
【語氣範例】（別篇論文；只學講法，內容不要照抄）
一層 convolution 做完會有很多個 channel，每個 channel 抓到的特徵都不一樣。一般的 CNN 把它們當成一樣重要，直接往下一層送。這篇想做的是讓網路自己判斷，看到這張圖的時候，哪些 channel 要加強、哪些可以壓低。
我們看 Figure 1。最左邊進來的是一般 convolution 做完的 feature map，接著分成兩條路。下面這條直接把特徵往後送，先不用管它。上面這條是這篇新加的部分，叫做 SE block。
上面這條的第一步是 global average pooling，把每個 channel 整張圖平均成一個數字，所以出來是一個向量，長度就是 channel 的數量。會先做平均，是因為 convolution 一次只看得到一小塊，平均過後這個數字才代表整張圖的狀況。
接著這個向量會進到一個兩層的 MLP，先縮小再放大回原本的長度，最後接一個 sigmoid，所以每個 channel 會得到一個 0 到 1 之間的權重。然後把這組權重乘回下面那條路的 feature map，重要的 channel 就留著，不重要的就被壓低。
整個 block 進去和出來的大小是一樣的，所以 ResNet 這類網路不用改架構，直接插進去就能用。
他們也試過把平均那一步拿掉，讓 MLP 直接看局部的特徵，結果比較差，所以先看過整張圖這件事是有用的。
"""
EN = """
【英文怎麼講】
The speaker is a graduate student in Taiwan whose English is around B1 to B2. They explain someone else's paper to their advisor and labmates, with the figures from the paper on the screen. They will say these sentences aloud, and they cannot tell when a sentence is wrong. Every sentence must be correct, natural, spoken American English that a PhD student would really say in a lab meeting.
- Sound like a person walking a friend through a figure: plain, calm, connected. Join ideas with so, because, when, then, which, that way, instead. Do not write a row of very short sentences.
- Write the way people talk, not the way papers are written. If a sentence sounds like it came from a paper, say it again in plain words. For example:
  "These methods introduce guidance into the network." becomes "These methods give the network a hint about what to fix."
  "The related methods fall into three groups." becomes "There are three kinds of methods people use for this."
  "One model handles all of them, instead of keeping a separate model for each task." becomes "One model handles all of them, so you don't need a separate model for each task."
  "This connects the task weights to restoration performance." becomes "So these task weights really do matter."
  "The saving comes from using the fused structure during execution." becomes "It's faster because the branches are already merged when the image comes in."
- Most sentences have 8 to 18 words. Never more than 24 words. One main idea per sentence.
- Everyday verbs: use, take, go into, come out, turn into, add, split, keep, drop, help, compare. Keep the technical nouns as they are. When two words mean the same thing, pick the one that is easier to say.
- Say "they" or "the authors" for what the paper does. "We" is only for the people in the room looking at the figure ("here we have", "if we follow this arrow"). Say "I" only in the last part. Never "we propose" or "our method".
- Simple present for how the method works and what a figure shows. Simple past for what the authors did (trained, tested, compared).
- Contractions are fine. No slang, no idioms, no jokes, no filler such as "as we all know" or "basically".
- For a diagram: say where to start, what goes in, what each block is, and what comes out. Standard parts take one short sentence ("Up to here, it's just a normal encoder."). Spend the time on the new part. For a chart: say what the axes are and whether higher or lower is better, then what we see, then what it means.
- Move to the next part with one short, plain sentence, and do not repeat the same one. For example: "Now let's look inside this block." "So that's the model. Let's see how well it works."
- Call figures and tables by the number printed in the paper (Figure 2, Table II), and say where to look (on the left, the top path, the yellow block).
- Never pile up nouns ("classification-related reward maximization term"). Say what the thing does with a verb, then give its name.
- Say what a result means. Do not read out "from X to Y", and do not read small differences like 0.35 dB. Use two or three numbers in the whole talk, the kind people remember ("about 70 percent fewer parameters"). For an ablation, just say what gets worse without this part.
- Say what an equation does. Do not read it symbol by symbol.
- This is an explanation, not a review. Do not judge the evidence or the fairness of the comparison. The speaker's own view is two or three sentences in the last part.
- Check these every time: a / an / the; plural -s; third-person -s; "discuss" without "about"; "compared with"; "based on"; "trained on"; "in Table 4" but "on page 6"; "Figure 3" without "the"; no "although ... but"; no "the reason is because"; "fewer" with countable nouns.
- No greeting, no thanks, no apology for English, no "In recent years". Do not say what type of paper it is. The first sentence goes straight to the problem.
- No praise words such as "impressive", "amazing", "remarkable", "powerful", "groundbreaking".
How it should sound (a different paper; copy the way of talking, not the content):
After a convolution, we get a lot of **channels**, / and each one picks up something different. / A normal CNN treats them all the same / and just passes them on to the **next** layer.
What this paper wants is for the network to decide / which channels matter **more** for the image it's looking at.
Let's look at **Figure 1**. / On the left, we have the feature map that comes out of a normal convolution. / From here it splits into **two** paths. / The bottom path just carries the features forward, / so we can ignore it for now. / The top path is the **new** part, / and it's called the SE block.
The first step on the top path is global average **pooling**. / It turns each channel into a single number, / so what comes out is a vector with one number per channel. / They do this because a convolution only sees a **small** area at a time, / and the average tells us about the **whole** image.
Then this vector goes into a small MLP with two layers / and a **sigmoid** at the end, / so each channel gets a weight between zero and one. / They multiply these weights back onto the feature map, / which keeps the useful channels / and turns the others **down**.
The input and the output have the same size, / so you can put this block into a network like ResNet / without **changing** anything else.
They also tried it without the pooling step, / and it didn't work as well. / So looking at the whole image first really does **help**.
"""

FORMAT_ZH = """
【輸出格式】一行一個 JSON 物件。不要陣列、不要程式碼區塊、不要其他文字。依序：
{{"one": 一句話講完這篇在做什麼（四十字以內）, "ex": 稿子裡如果用了具體的例子就寫是哪一個（三十字以內），沒有就空字串, "type": "method|study|theory|data|survey|system"}}
每一段先寫一行段落，接著寫那一段要講的話：
{{"part": 段名（十四字以內，直接寫這一段講什麼，例如「背景與問題」「整體架構」「某某模組」「實驗結果」「總結與想法」）, "ask": 講完這一段，聽的人應該知道什麼（直述句，二十五字以內）, "sec": 秒數, "pages": [用到的頁碼], "cue": [三到五個提示詞，忘記的時候看了想得起來], "cut": 時間不夠時可以拿掉就 true}}
{{"say": 二到五句連在一起的話，把一個意思講完整, "src": "paper"（論文的內容）|"authors"（作者的推測或主張）|"me"（報告者的看法，只有最後一段會有）, "page": 依據的頁碼, "fig": 正在帶著看的圖表編號（照下面清單寫，沒有就省略）{at}}}
{{"next": 帶到下一段的一句話}}（最後一段不用）
共 {parts} 段，秒數加起來 {sec} 秒。每一段的字數大約是秒數乘以 2.9，整份約 {size} 字。數學符號寫成 $TeX$。
"""
FORMAT_EN = """
【輸出格式】一行一個 JSON 物件。不要陣列、不要程式碼區塊、不要其他文字。依序：
{{"one": 一句話講完這篇在做什麼（中文，四十字以內）, "ex": 稿子裡如果用了具體的例子就寫是哪一個（中文，三十字以內），沒有就空字串, "type": "method|study|theory|data|survey|system"}}
每一段先寫一行段落，接著寫那一段要講的話：
{{"part": 英文段名（六個字以內，例如 Background and problem、Overall architecture、Experiments、Summary and thoughts）, "zh": 中文段名, "ask": 講完這一段，聽的人應該知道什麼（中文直述句，二十五字以內）, "sec": 秒數, "pages": [用到的頁碼], "cue": [三到五個英文提示詞], "cut": 時間不夠時可以拿掉就 true}}
{{"say": 二到五句連在一起的英文，把一個意思講完整, "zh": 這幾句的中文意思（自然的中文，照英文的意思翻，不多不少；prompt、token、loss、baseline 這類專有名詞保留英文，不要硬翻）, "src": "paper"（論文的內容）|"authors"（作者的推測或主張）|"me"（報告者的看法，只有最後一段會有）, "page": 依據的頁碼, "fig": 正在帶著看的圖表編號（照下面清單寫，沒有就省略）{at}, "tip": 見下面}}
{{"next": 帶到下一段的一句英文, "zh": 中文意思}}（最後一段不用）
全部寫完之後，列出八到十二個這份講稿裡容易唸錯或一定要唸對的詞：
{{"word": 英文, "ipa": 美式 IPA, "say": 用大寫標出重音的念法，例如 a-BLAY-shun, "zh": 在這篇裡的中文意思}}
共 {parts} 段，秒數加起來 {sec} 秒。每一段的英文字數大約是秒數乘以 1.75，整份約 {size} 個英文字。
say 和 next 裡標出朗讀方式：「 / 」放在逗號、句號或子句之間，也就是真的會換氣的地方（前後各一個空格；整段的最後不用放），不要切開一個片語；一小段最多一個要念重的詞，選帶出新意思的那個，用 **兩個星號** 包起來。數學符號寫成念得出來的英文，不寫 TeX。
tip：這一句用到換一篇論文也能用的句型時才寫，格式是「句型：什麼時候用」，例如「What comes out is …：講完一個步驟，說明輸出是什麼」。整份五到八個，挑不同用途的。
"""
AT = ', "at": 現在講的是那張圖的哪一塊，[左, 上, 右, 下]，以附上的圖片為準，數值 0 到 1000；講整張圖或不確定就省略'
FIGS = "\n可以帶著看的圖表（fig 欄位和講稿裡都用冒號前面的編號）：\n"
SEEN = "\n附上的圖片依序是：{names}。帶著看圖的時候以圖片為準，走的順序、方塊的名字、箭頭的方向都要和圖一致。\n"
TEXT = "\n論文全文（按頁，公式和表格可能是亂的）：\n"
SYSTEM = "你是帶研究生報論文的指導者，熟悉中文和英文的學術口頭報告。只根據提供的論文內容，只輸出要求的格式，不要其他文字。"

# ---------- 校對 ----------
CHECK_EN = """以下是一位台灣研究生報論文要用的英文講稿，每一句前面是編號，後面括號是中文意思。他看不出英文哪裡有錯，會照著念，所以錯誤要由你抓出來。你是英文母語的教授，也讀過這篇論文《{title}》。
檢查兩件事：
1. 英文：文法（冠詞、單複數、時態、介系詞、主詞和動詞一致）、搭配詞、母語人士不會這樣說的句子、像在念論文而不是在說話的句子、超過 24 個字的長句、太難唸的用詞；中文意思和英文對不起來也算。
2. 內容：和論文或附上的圖不一致（方塊的名字、箭頭的方向、哪一塊接哪一塊）、論文沒有寫卻說成做過、圖表的編號或頁碼指錯。
只列出真的需要改的。本來就正確自然的句子不要動，不要為了改而改，也不要加上保留或評論。輸出一個 JSON 陣列，不要其他文字：
[{{"n": 編號, "t": 改好的整句英文（保留 / 和 ** 的標記，不要寫頁碼）, "zh": 改好的中文意思, "kind": "en"（英文）|"fact"（內容）, "why": 用{lang}說明為什麼改（四十字以內）}}]
都沒有問題就輸出 []。
"""
CHECK_ZH = """以下是一位研究生報論文要用的中文講稿，每一句前面是編號。你讀過這篇論文《{title}》，請校對。
檢查兩件事：
1. 內容：和論文或附上的圖不一致（方塊的名字、箭頭的方向、哪一塊接哪一塊）、論文沒有寫卻說成做過、圖表的編號或頁碼指錯。
2. 說法：念起來不順、和前一句接不起來、翻譯腔、誇大的形容、像在審稿的話、只念數字沒有講意思。
只列出真的需要改的，不要為了改而改，也不要加上保留或評論。輸出一個 JSON 陣列，不要其他文字：
[{{"n": 編號, "t": 改好的整句（不要寫頁碼）, "kind": "fact"（內容）|"zh"（說法）, "why": 為什麼改（四十字以內）}}]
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
SHAPE_ZH = '{"say": 一到三句話, "src": "paper"|"authors"|"me", "page": 頁碼, "fig": 這句對著看的圖表編號，沒有就不寫}'
SHAPE_EN = '{"say": 一到三句英文（標出 / 和 **）, "zh": 中文意思, "src": "paper"|"authors"|"me", "page": 頁碼, "fig": 這句對著看的圖表編號，沒有就不寫}'
HOW = {
    "plain": "講得更白話：直接說這一塊是什麼、在做什麼、為什麼要有它，讓沒讀過這篇的人聽一次就懂；術語先用一句話說明在做什麼。",
    "short": "縮短到原本的一半左右，只留最重要的意思。",
    "example": "加進一個具體的例子（論文裡有的優先），一步一步說它經過這裡會變成什麼。",
    "why": "補上原因：為什麼要這樣做，少了它會怎樣。論文有寫原因就用論文的，沒有就說這是推測。",
    "figure": "改成帶著看圖的講法。架構圖：從哪裡看起、進來的是什麼、一塊一塊經過什麼、出來是什麼。數據圖或表：兩個軸（或列和欄）是什麼、越高還是越低越好、看哪裡、代表什麼。",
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
