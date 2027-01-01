"""音標：把唸音用的那一套（g2p.py）寫成字典上看得到的樣子。

- KK（台灣學校教的）：/kənˋvɝdʒ/——eɪ 寫 e、oʊ 寫 o，主重音 ˋ、次重音 ˏ
- IPA（美式）：/kənˈvɝdʒ/
兩種的重音記號都放在音節最前面；g2p 的放在母音前面，所以要往前退到這個音節開頭的子音（英文可以放在音節開頭的那幾組）。
"""
from __future__ import annotations

import re

from . import g2p

IPA = {"A": "eɪ", "I": "aɪ", "O": "oʊ", "Q": "oʊ", "W": "aʊ", "Y": "ɔɪ", "ʤ": "dʒ", "ʧ": "tʃ", "ᵊ": "ə", "ᵻ": "ɪ", "ɹ": "r", "ɡ": "ɡ", "T": "t̬", "ɾ": "t̬", "ʔ": "t", "ɜ": "ɝ", "a": "ɑ", "ɒ": "ɑ"}
KK = {**IPA, "A": "e", "O": "o", "Q": "o", "ɡ": "g", "T": "t", "ɾ": "t"}
# 可以放在一個音節開頭的子音組合（只有一個子音的，除了 ŋ 都可以）
ONSET = set("pl pɹ bl bɹ tɹ dɹ kl kɹ ɡl ɡɹ fl fɹ θɹ ʃɹ sl sm sn sp st sk sf sw tw dw kw ɡw θw hw pj bj kj fj vj mj hj nj spl spɹ stɹ skɹ skw skj spj stj".split())
VOWEL = set(g2p.VOWELS)


def _syllables(p: str) -> str:
    """ˈ、ˌ 從母音前面移到音節前面。"""
    out = []
    for word in p.split(" "):
        for mark in "ˈˌ":
            at = word.find(mark)
            while at >= 0:
                start = at
                while start > 0 and word[start - 1] not in VOWEL and word[start - 1] not in "ˈˌ":
                    cluster = word[start - 1:at]
                    if len(cluster) == 1 and cluster != "ŋ" or cluster in ONSET:
                        start -= 1
                    else:
                        break
                word = word[:start] + mark + word[start:at] + word[at + 1:]
                at = word.find(mark, at + 1)
        out.append(word)
    return " ".join(out)


def write(text: str, style: str = "kk") -> str:
    """一個字（或短短幾個字）的音標；唸不出來的（沒有英文字母）回空字串。"""
    text = str(text or "").strip()
    if not re.search(r"[A-Za-z]", text) or len(text) > 80:
        return ""
    p = re.sub(r"[^\w\sˈˌᵊᵻɾʔː]", "", g2p.phonemes(text)).strip()
    if not p:
        return ""
    words = [w for w in p.split() if w]
    if len(words) == 1 and sum(c in VOWEL for c in words[0]) == 1:  # 只有一個音節的字不標重音（字典也不標）
        words = [words[0].replace("ˈ", "").replace("ˌ", "")]
    table = KK if style == "kk" else IPA
    s = _syllables(" ".join(words)).replace("ɜɹ", "\x01").replace("əɹ", "\x02")
    s = "".join(table.get(c, c) for c in s).replace("\x01", "ɝ").replace("\x02", "ɚ")
    if style == "kk":
        s = s.replace("ˈ", "ˋ").replace("ˌ", "ˏ")
    return s
