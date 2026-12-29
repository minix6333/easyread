/* 講稿用的資料（要用到才載，talk.js）：英文報告常用的說法（依用途分類，附中文和使用時機）、中文的承接說法、學術報告常唸錯的詞。
   英文句子依 PolyU、Portsmouth、Oxford University Press 等校的口頭報告講義所列的功能自行撰寫；音標依 Wiktionary（美式）。
   PR.TALK_EN：[[分類, [[英文, 中文, 什麼時候用]…]]…]　PR.TALK_ZH：[[分類, [[說法, 什麼時候用]…]]…]　PR.TALK_WORDS：[[詞, 音標, 念法, 中文]…] */
(function (PR) {
  "use strict";
  PR.TALK_EN = [
    ["open",[["The paper I'm presenting today is about how to train very deep networks.","今天要講的這篇在處理怎麼訓練很深的網路。","第一句，直接講主題"],["In one sentence, this paper shows that depth helps if you add shortcuts.","一句話講完：加上捷徑，網路深一點就真的有用。","緊接著第一句，先給結論"],["I picked this paper because it's close to what we're doing.","我選這篇，是因為跟我們在做的很接近。","先回答一定會被問的「為什麼選這篇」"],["Before the details, here's the big picture.","講細節之前，先看整體。","放總覽圖的時候"],["There are two things you need to know before we start.","開始之前，要先知道兩件事。","補背景知識，限定數量"],["If you only remember one thing, remember this.","如果只記得一件事，就記這個。","說出整場最重要的一句之前"],["Feel free to stop me if something isn't clear.","哪裡不清楚可以直接打斷我。","lab meeting 開頭"]]],  // i18n-ok 說法
    ["problem",[["The problem they're trying to solve is this.","他們要解決的問題是這個。","進入問題，後面停一下"],["Here's why this is hard.","這件事難在這裡。","說明為什麼不簡單"],["The usual way to do this is to label everything by hand. The trouble is that it's slow.","一般的做法是全部用人工標，麻煩的是很慢。","把 intro 和 related work 合成兩句"],["Existing methods fall into two groups.","現有的方法大致分兩類。","不逐篇介紹，用分類帶過"],["Both have the same weakness: they need a lot of data.","兩類有同一個弱點：需要很多資料。","帶出缺口"],["So the question is, can we do this with less data?","所以問題是，資料少一點也做得到嗎？","把問題收成一句"],["According to the authors, nobody had tested this before.","作者說之前沒有人測過這件事。","轉述新穎性，保留是作者說的"],["This matters because doctors can't label thousands of images.","這件事重要，是因為醫師不可能標幾千張影像。","說誰會受影響"]]],  // i18n-ok 說法
    ["back",[["Remember the problem I mentioned at the start? This is how they fix it.","還記得一開始的問題嗎？他們就是這樣解的。","方法對回問題"],["Let's go back to our example.","回到剛剛的例子。","重複使用同一個例子"],["It's the same idea as before, just applied to images.","跟前面是同一個想法，只是用在影像上。","省掉重複說明"],["This is the weakness we saw earlier.","這就是剛剛看到的那個弱點。","讓聽眾把兩段接起來"],["I'll come back to this when we get to the results.","這點等講到結果再回來看。","先放著，不打斷主線"]]],  // i18n-ok 說法
    ["move",[["So that's the problem. Now let's look at how they solve it.","問題就是這樣，接著看他們怎麼解。","問題到方法"],["So that's the idea. The next question is, does it work?","想法就這樣，接下來的問題是有沒有用。","方法到實驗"],["Now that we know what goes in and what comes out, let's look inside.","知道輸入和輸出之後，來看裡面。","總覽到細節"],["Let's move on to the experiments.","接著看實驗。","簡單換段"],["We need one more piece before the results make sense.","要看懂結果，還需要先知道一件事。","插入必要的定義"],["I'll skip the details here, but I'm happy to come back to them later.","細節我先跳過，想聽等一下可以再回來講。","略過但不迴避"],["Before I move on, any questions so far?","往下講之前，到這裡有問題嗎？","每一大段結束"],["That brings me to the main result.","這就帶到最主要的結果。","準備講重點"]]],  // i18n-ok 說法
    ["figure",[["Let's look at Figure 3.","來看圖三。","換圖，前面不加 the"],["First, let me explain how to read this.","我先說這張圖怎麼看。","圖比較複雜時"],["The x-axis is the amount of data, and the y-axis is accuracy.","橫軸是資料量，縱軸是準確率。","每張圖都要講"],["Each row is a method, and each column is a dataset.","每一列是一種方法，每一欄是一個資料集。","表格"],["For this metric, lower is better.","這個指標越低越好。","指標方向不明顯時"],["Look at the gap between the blue line and the orange line.","看藍線跟橘線之間的差距。","指定看哪裡"],["Don't worry about the other rows. Just look at the last one.","其他列先不用管，看最後一列就好。","大表格"],["As you can see, the two lines start to separate here.","可以看到，兩條線從這裡開始分開。","後面一定要接具體看到什麼"],["What stands out is that the small model does better.","最明顯的是小模型反而比較好。","指出意外的地方"],["Notice what happens when there's less data.","注意資料變少的時候會怎樣。","引導看趨勢"]]],  // i18n-ok 說法
    ["arch",[["Let me walk you through this from left to right.","我從左到右帶大家看一次。","架構圖開頭"],["The input is an image, and the output is a label.","輸入是影像，輸出是標籤。","先講頭尾"],["This block is just an MLP.","這一塊就是一個 MLP。","標準元件一句帶過"],["The only new part is this box here.","真正新的只有這一格。","把注意力拉到貢獻"],["The image goes in here, gets cut into patches, and comes out as a list of vectors.","影像從這裡進去，切成小塊，出來是一串向量。","描述資料怎麼流動"],["Everything else is standard.","其他都是標準做法。","說明哪些不用管"],["This equation looks complicated, but the idea is simple.","這個式子看起來複雜，意思其實很簡單。","式子出現的第一句"],["The loss has two terms. The first one keeps the output accurate, and the second one keeps it smooth.","loss 有兩項，第一項讓輸出準，第二項讓輸出平滑。","逐項講意思，不唸符號"],["This term pulls similar pairs together.","這一項把相似的拉近。","用動作解釋數學"],["Lambda controls how much the second term counts.","lambda 決定第二項要算多重。","解釋係數"],["Without this step, the model would just copy its input.","少了這一步，模型就只會照抄輸入。","說明為什麼需要這塊"]]],  // i18n-ok 說法
    ["example",[["Let me give you a concrete example.","舉個具體的例子。","抽象說明之後"],["Say you have a photo of a dog.","假設你有一張狗的照片。","say 在這裡是「假設」"],["Take this sentence, for example.","拿這句話當例子。","指著畫面上的例子"],["In this case, the right answer is \"dog.\"","這時候正確答案是「狗」。","說明期望的輸出"],["If you try the same thing with a longer sentence, it breaks.","同樣的做法換成長一點的句子就不行了。","用反例帶出限制"]]],  // i18n-ok 說法
    ["contrast",[["The main difference is that this one doesn't need labels.","最大的差別是這個不需要標註。","跟舊方法比"],["Earlier methods compare every pair. This one only compares neighbors.","以前的方法每一對都比，這個只比附近的。","兩個短句對照"],["On the one hand, it's faster. On the other hand, it needs more memory.","一方面比較快，另一方面比較吃記憶體。","有好有壞"],["In contrast, the old model fails on long inputs.","相較之下，舊模型遇到長的輸入就不行。","兩者不同，不要用 on the contrary"],["It looks a lot like BERT, but the goal is different.","看起來很像 BERT，但目的不一樣。","避免聽眾混淆"],["The trade-off is that training takes longer.","代價是訓練比較久。","說明犧牲了什麼"]]],  // i18n-ok 說法
    ["reason",[["The reason is that the labels are noisy.","原因是標註有雜訊。","正式一點的說法"],["They do this because it saves memory.","他們這樣做是為了省記憶體。","解釋設計選擇"],["That's why they need a second network.","所以才需要第二個網路。","原因講完，接結論"],["This works because nearby pixels look alike.","這行得通，是因為附近的像素長得很像。","解釋為什麼有效"],["The intuition is that easy examples teach you less.","直覺上，簡單的例子能學到的比較少。","還沒證明，先給感覺"]]],  // i18n-ok 說法
    ["simple",[["Put simply, it learns what to ignore.","簡單講，它在學哪些東西不用看。","一句話版本"],["In other words, the model is guessing.","換句話說，模型是用猜的。","換個說法再講一次"],["You can think of it as a filter.","可以把它想成一個濾網。","打比方"],["All this means is that the two vectors should be close.","這只是在說兩個向量要靠近。","式子或定義講完之後"],["The details don't matter much here. What matters is the order.","細節在這裡不太重要，重要的是順序。","告訴聽眾該記什麼"]]],  // i18n-ok 說法
    ["meaning",[["What this tells us is that size isn't everything.","這告訴我們，大小不是唯一的因素。","看完圖的下一句"],["So most of the gain comes from the data, not the model.","所以進步主要來自資料，不是模型。","說明功勞是誰的"],["The harder the task, the bigger the gap.","任務越難，差距越大。","描述趨勢，不報數字"],["When they take this part out, performance drops a lot. So it really does matter.","拿掉這塊，表現掉很多，所以它真的有用。","消融實驗"],["The improvement is small, but it shows up on every dataset.","進步不大，但每個資料集都有。","小而穩定"],["It helps on long inputs, but not on short ones.","對長的輸入有幫助，短的沒有。","說明適用範圍"],["It's about as accurate as the baseline, but much cheaper to run.","跟 baseline 差不多準，但跑起來便宜很多。","重點在成本"],["This is the key result, because it tests their main claim directly.","這是關鍵結果，因為它直接檢驗他們的主張。","告訴聽眾哪個實驗最重要"]]],  // i18n-ok 說法
    ["hedge",[["This suggests that the model is using color, not shape.","這看起來表示模型是看顏色，不是形狀。","有證據但不算證明"],["It's probably because of the small test set, but they don't check that.","大概是測試集太小，不過他們沒有確認。","自己的推測"],["At least on these datasets, it works well.","至少在這幾個資料集上效果不錯。","限定範圍"],["The authors argue that this is due to the new loss.","作者主張這是新的 loss 帶來的。","作者的說法，不代表你同意"],["I'd be careful with this number, because they only ran it once.","這個數字我會保守看，因為他們只跑一次。","提醒可信度"],["As far as I can tell, they don't use any extra data.","就我看到的，他們沒有用額外的資料。","大致確定，但留餘地"]]],  // i18n-ok 說法
    ["critique",[["What I like about this paper is how simple it is.","我喜歡這篇的地方是它很簡單。","評論先講優點"],["One thing I'm not fully convinced by is the comparison.","有一點我沒有完全被說服，就是這個比較。","提出疑點"],["My main concern is that they only test on one dataset.","我最在意的是他們只測一個資料集。","最重要的一個缺點"],["I would have liked to see a comparison with a simpler method.","我會希望看到跟更簡單的方法比。","指出缺少的實驗"],["They don't say how they tuned the baselines.","他們沒有交代 baseline 怎麼調。","陳述事實，不指責"],["To be fair to the authors, this is hard to measure.","替作者說句公道話，這本來就不好量。","批評之後平衡一下"],["The comparison is fair in terms of model size, but not in terms of data.","就模型大小來說比較是公平的，就資料來說不是。","精確指出哪裡不公平"],["This may not hold for smaller models.","換成小一點的模型，這可能就不成立。","質疑能不能推廣"]]],  // i18n-ok 說法
    ["sum",[["Let me sum up.","我總結一下。","提示要結束了"],["There are two things to take away from this paper.","這篇要帶走的有兩點。","結尾，數量要對"],["So, back to the question we started with.","回到一開始的問題。","首尾呼應"],["The short answer is yes, but only when there's enough data.","簡單說是可以，但要有足夠的資料。","回答開頭的問題"],["For our own work, the useful part is the sampling trick.","對我們來說，有用的是取樣的技巧。","連回實驗室"]]],  // i18n-ok 說法
    ["answer",[["That's everything I wanted to cover. I'm happy to take questions.","我要講的就這些，歡迎提問。","取代 That's all"],["Thanks for the question.","謝謝你的提問。","用一兩次就好，不要每題都說"],["The short answer is no, and here's why.","簡單說是沒有，原因是這樣。","先答再解釋"],["Let me go back to that slide.","我回到那一頁。","需要看圖回答"],["It's on page 6, in Table 4.","在第 6 頁的表 4。","指出證據，注意 on / in"],["Does that answer your question?","這樣有回答到你的問題嗎？","回答完確認"]]],  // i18n-ok 說法
    ["time",[["Let me think about that for a second.","讓我想一下。","說完就安靜地想，不用填補聲"],["Let me check the paper.","我看一下論文。","事實類的問題"],["There are two parts to that question. Let me start with the first one.","這個問題有兩部分，我先答第一個。","問題很長時"],["That's a fair point. I hadn't thought about it that way.","有道理，我之前沒有這樣想過。","對方提出好的反駁"]]],  // i18n-ok 說法
    ["clarify",[["Do you mean during training, or at test time?","你是指訓練的時候，還是測試的時候？","給兩個選項最好答"],["Are you asking why they chose this dataset?","你是問他們為什麼選這個資料集嗎？","用自己的話複述"],["Sorry, could you say that again?","不好意思，可以再說一次嗎？","沒聽到，取代 Pardon?"],["Sorry, I didn't catch the last part.","不好意思，最後那段沒聽到。","只漏掉一部分"],["Let me make sure I understand the question.","我先確認我有聽懂問題。","後面接你的複述"]]],  // i18n-ok 說法
    ["unsure",[["I'm not sure, but my guess is that it's too slow.","我不確定，我猜是太慢了。","有想法但沒把握"],["The paper doesn't say.","論文沒有寫。","你確定讀過、真的沒有"],["I don't know. I'd have to check the appendix.","我不知道，要查附錄。","可能有寫但你沒注意"],["They didn't test that.","他們沒有測這個。","沒有證據可以回答"],["I'll look it up and get back to you.","我查完再回覆你。","說了就要做到"],["One way to find out would be to train it on less data.","要知道的話，可以用少一點的資料訓練看看。","不知道，但有辦法驗證"],["I had the same question when I read it.","我讀的時候也有同樣的疑問。","真的有想過才說"]]],  // i18n-ok 說法
    ["repair",[["I see it a little differently.","我的看法有點不一樣。","客氣地不同意"],["Let me correct that. I said \"precision,\" but I meant \"recall.\"","更正一下，我剛剛說 precision，其實是 recall。","口誤"],["Let me say that again more clearly.","我重講一次，講清楚一點。","句子講壞了，直接重來"]]],  // i18n-ok 說法
    ["types",[["Roughly, the theorem says that more data always helps.","大致上，這個定理說資料多一定有幫助。","理論：先白話"],["They assume that the samples are independent.","他們假設樣本之間是獨立的。","理論：講條件"],["The proof has three steps. I'll only show the second one, because that's the new part.","證明有三步，我只講第二步，因為新的在那裡。","理論：控制範圍"],["If you drop this assumption, the proof no longer works.","拿掉這個假設，證明就不成立了。","理論：說明假設的作用"],["Here are two examples from the dataset.","這是資料集裡的兩個例子。","資料集：先看實物"],["Three people label each image, and the final label is chosen by majority vote.","每張圖由三個人標註，最後的標籤用多數決決定。","資料集：標註方式"],["People find this easy, but current models don't.","人覺得簡單，現在的模型還不行。","資料集：說明難度"],["A model might get this right without even looking at the image.","模型可能不用看圖就答對。","資料集：指出漏洞"],["Let's follow one request through the system.","我們跟著一個 request 走一遍。","系統：講架構"],["The bottleneck is memory, not compute.","卡住的是記憶體，不是運算。","系統：指出瓶頸"],["They had two options here, and they chose the simpler one.","這裡有兩個選擇，他們選了比較簡單的。","系統：設計決定"],["It scales well up to eight GPUs, and then it levels off.","到八張 GPU 都還不錯，之後就上不去了。","系統：擴展性"],["The authors sort the papers by how much supervision they need.","作者用需要多少標註來分類。","survey：講分類軸"],["If you only read one paper from this group, read this one.","這一類如果只讀一篇，就讀這篇。","survey：代表作"],["The field has moved from hand-made rules to learned ones.","這個領域從人工寫規則，走到讓模型自己學。","survey：講演變"]]],  // i18n-ok 說法
  ];
  PR.TALK_ZH = [
    ["open",[["這篇在處理一件事：","第一句，直接講問題"],["一句話講完，就是…","先給結論"],["我選這篇，是因為它跟我們在做的…很接近。","先回答為什麼報這篇"],["聽完只要記得一件事：","說出整場最重要的一句之前"]]],  // i18n-ok 說法
    ["problem",[["現在大家的做法是…","把引言和相關研究合成一段"],["大致可以分成兩類。","照類別講，不逐篇介紹"],["這兩類卡在同一個地方：","帶出缺口"],["照理說應該…，實際上…","點出和預期不一樣的地方"]]],  // i18n-ok 說法
    ["move",[["問題就是這樣，接著看他們怎麼解。","問題到方法"],["想法就這樣，接著看它怎麼做出來。","核心想法到方法"],["講到這裡都還是設計，有沒有用要看實驗。","方法到實驗"],["數據支持他們的說法，不過有兩個地方我會保留。","實驗到評論"],["回到一開始的問題。","收尾"]]],  // i18n-ok 說法
    ["back",[["回到剛剛那個例子。","重複使用同一個例子"],["這就是前面說的那個弱點。","把方法接回問題"],["這點等講到結果再回來看。","先放著，不打斷主線"]]],  // i18n-ok 說法
    ["figure",[["先看 Figure 2。橫軸是…，縱軸是…，越低越好。","每張數據圖都先講怎麼看"],["這張只看最後一列就好。","大表格"],["重點看這兩條線的差距。","指定看哪裡"],["這代表…","講完看到什麼，接著講意思"],["從左邊開始看，…進去，出來是…","流程圖、架構圖"]]],  // i18n-ok 說法
    ["arch",[["這邊這一塊就是一個 MLP。","標準元件一句帶過"],["新的只有這一格。","把注意力拉到貢獻"],["這個式子在做的事情是…","講意思，不逐個符號念"],["這塊拿掉就會…","說明為什麼需要它"]]],  // i18n-ok 說法
    ["meaning",[["簡單的題目大家都會，差別在難的題目上。","說明差距出現在哪裡"],["拿掉這塊就回到舊方法的水準，所以進步是它帶來的。","消融結果"],["進步不大，但每個資料集都有。","小而穩定"],["準確度差不多，省的是運算。","重點在成本"]]],  // i18n-ok 說法
    ["hedge",[["作者認為是…，但沒有直接驗證。","把作者的解釋和證據分開"],["至少在這幾個資料集上是這樣。","限定範圍"],["論文沒有寫，我的推測是…","自己的推測要說明"],["這個數字我會保守看，因為…","提醒可信度"]]],  // i18n-ok 說法
    ["critique",[["我覺得做得好的地方是…","評論先講優點，要具體"],["我比較有疑問的是…","提出疑點"],["這裡少一個對照：…","指出缺少的實驗"],["換成別的資料行不行，這篇沒有回答。","能不能推廣"]]],  // i18n-ok 說法
    ["answer",[["您是問…，對嗎？","先確認問題，也爭取思考時間"],["有測，在 Table 4，結果是…","先回答，再指出依據"],["論文沒有寫這個。","確定讀過、真的沒有"],["這一步我也沒有完全看懂，我理解到…","誠實說明卡在哪裡"],["我查完再回覆。","可能寫在附錄"]]],  // i18n-ok 說法
  ];
  PR.TALK_WORDS = [
    ["parameter","/pəˈræmətər/","pa-RAM-e-ter","參數"],  // i18n-ok 念法
    ["algorithm","/ˈælɡərɪðəm/","AL-ga-ri-thm","演算法"],  // i18n-ok 念法
    ["analysis","/əˈnælɪsɪs/","a-NAL-i-sis","分析"],  // i18n-ok 念法
    ["analyses","/əˈnælɪsiːz/","a-NAL-i-seez","分析（複數）"],  // i18n-ok 念法
    ["hypothesis","/haɪˈpɑθəsɪs/","hy-POTH-e-sis","假設"],  // i18n-ok 念法
    ["hypotheses","/haɪˈpɑθəˌsiz/","hy-POTH-e-seez","假設（複數）"],  // i18n-ok 念法
    ["architecture","/ˈɑrkɪˌtɛktʃər/","AR-ki-tec-cher","架構"],  // i18n-ok 念法
    ["hierarchy","/ˈhaɪərɑrki/","HI-er-ar-kee","階層"],  // i18n-ok 念法
    ["hierarchical","/ˌhaɪˈrɑrkɪkəl/","hi-RAR-ki-kl","階層式的"],  // i18n-ok 念法
    ["variance","/ˈvɛriəns/","VAIR-ee-ans","變異數"],  // i18n-ok 念法
    ["variable","/ˈvɛriəbəl/","VAIR-ee-a-bl","變數"],  // i18n-ok 念法
    ["matrix","/ˈmeɪtrɪks/","MAY-triks","矩陣"],  // i18n-ok 念法
    ["matrices","/ˈmeɪtrɪsiːz/","MAY-tri-seez","矩陣（複數）"],  // i18n-ok 念法
    ["heuristic","/hjuˈrɪstɪk/","hyoo-RIS-tik","啟發式"],  // i18n-ok 念法
    ["stochastic","/stəˈkæstɪk/","sta-KAS-tik","隨機的"],  // i18n-ok 念法
    ["asymptotic","/ˌæsəmpˈtɑtɪk/","a-simp-TOT-ik","漸近的"],  // i18n-ok 念法
    ["Gaussian","/ˈɡaʊsiən/","GOW-see-an","高斯"],  // i18n-ok 念法
    ["Euclidean","/juˈklɪdiən/","yoo-KLID-ee-an","歐幾里得"],  // i18n-ok 念法
    ["Bayesian","/ˈbeɪziən/ /ˈbeɪʒən/","BAY-zee-an","貝氏"],  // i18n-ok 念法
    ["epoch","美 /ˈɛpək/　英 /ˈiːpɒk/","EP-uk","一輪訓練"],  // i18n-ok 念法
    ["determine","/dɪˈtɜrmɪn/","di-TER-min","決定"],  // i18n-ok 念法
    ["estimate","/ˈɛstəmət/（名詞）　/ˈɛstəˌmeɪt/（動詞）","ES-ti-mit／ES-ti-mate","估計"],  // i18n-ok 念法
    ["component","/kəmˈpoʊnənt/","kum-POH-nent","元件"],  // i18n-ok 念法
    ["robust","/roʊˈbʌst/","roh-BUST","穩健的"],  // i18n-ok 念法
    ["ablation","/əˈbleɪʃən/","a-BLAY-shun","消融（實驗）"],  // i18n-ok 念法
    ["inference","/ˈɪnfərəns/","IN-fer-ens","推論"],  // i18n-ok 念法
    ["infer","/ɪnˈfɜr/","in-FER","推論（動詞）"],  // i18n-ok 念法
    ["preference","/ˈprɛfərəns/","PREF-er-ens","偏好"],  // i18n-ok 念法
    ["prefer","/prɪˈfɜr/","pri-FER","偏好（動詞）"],  // i18n-ok 念法
    ["interpret","/ɪnˈtɜrprɪt/","in-TER-prit","解讀"],  // i18n-ok 念法
    ["alternative","/ɔlˈtɜrnətɪv/","all-TER-na-tiv","替代方案"],  // i18n-ok 念法
    ["develop","/dɪˈvɛləp/","di-VEL-up","發展"],  // i18n-ok 念法
    ["technique","/tɛkˈniːk/","tek-NEEK","技術"],  // i18n-ok 念法
    ["mechanism","/ˈmɛkənɪzəm/","MEK-a-niz-um","機制"],  // i18n-ok 念法
    ["category","/ˈkætəˌɡɔri/","KAT-a-gor-ee","類別"],  // i18n-ok 念法
    ["coefficient","/ˌkoʊəˈfɪʃənt/","koh-a-FISH-ent","係數"],  // i18n-ok 念法
    ["image","/ˈɪmɪdʒ/","IM-ij","影像"],  // i18n-ok 念法
    ["cache","/kæʃ/","cash（和 cash 同音）","快取"],  // i18n-ok 念法
    ["query","/ˈkwɪri/","KWEER-ee","查詢"],  // i18n-ok 念法
    ["linear","/ˈlɪniər/","LIN-ee-er","線性的"],  // i18n-ok 念法
    ["residual","/rɪˈzɪdʒuəl/","ri-ZIJ-oo-al","殘差"],  // i18n-ok 念法
    ["causal","/ˈkɔzəl/","KAW-zl","因果的"],  // i18n-ok 念法
    ["casual","/ˈkæʒuəl/","KAZH-oo-al","隨意的"],  // i18n-ok 念法
    ["threshold","/ˈθrɛʃoʊld/","THRESH-ohld","門檻"],  // i18n-ok 念法
    ["height","/haɪt/","hite","高度"],  // i18n-ok 念法
    ["width","/wɪdθ/","width（字尾的 th 要發出來）","寬度"],  // i18n-ok 念法
    ["length","/lɛŋθ/","length（字尾的 th 要發出來）","長度"],  // i18n-ok 念法
    ["pseudo","/ˈsudoʊ/","SOO-doh","偽"],  // i18n-ok 念法
  ];
})(window.PR = window.PR || {});
