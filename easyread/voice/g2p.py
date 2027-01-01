"""英文怎麼唸：一句話 → Kokoro 用的音標（美式）。

先把字面整理成唸得出來的字（74% → seventy-four percent、3×3 → three by three、Table VIII → table eight、Fig. 3 → figure three），再一個字一個字查：
  1. 自己補的那份（TERMS：ReLU、PSNR、NeurIPS 這種字典沒有、照規則會唸錯的）
  2. 發音字典（lexicon.json.gz，約 18 萬字；同一個字詞性不同唸法不同的，看前後文選）
  3. 字尾、字首、兩個字拼起來的（embeddings、reparameterization、softmax）
  4. 全大寫的縮寫一個字母一個字母唸
  5. 都不是：照拼字規則猜
音標的寫法是 misaki 的：A=eɪ I=aɪ O=oʊ W=aʊ Y=ɔɪ，ˈ 主重音 ˌ 次重音，放在母音前面。
"""
from __future__ import annotations

import gzip
import json
import re
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).parent
VOWELS = "AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻᵊeo"
LETTERS = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ˈA bˈi sˈi dˈi ˈi ˈɛf ʤˈi ˈAʧ ˈI ʤˈA kˈA ˈɛl ˈɛm ˈɛn ˈO pˈi kjˈu ˈɑɹ ˈɛs tˈi jˈu vˈi dˈʌbᵊlju ˈɛks wˈI zˈi".split()))

# 字典沒有、或這個領域的唸法和一般不同的。值是音標；"=…" 是「照這幾個字唸」
TERMS = {
    "relu": "ɹˈɛlu", "gelu": "ɡˈɛlu", "selu": "sˈɛlu", "elu": "ˈilu", "silu": "sˈilu", "swiglu": "swˈɪɡlu", "glu": "ɡlˈu", "softmax": "sˈɔftmˌæks", "argmax": "ˈɑɹɡmˌæks", "argmin": "ˈɑɹɡmˌɪn", "logit": "lˈOʤɪt", "logits": "lˈOʤɪts",
    "bert": "bˈɜɹt", "roberta": "ɹəbˈɜɹɾə", "llama": "lˈɑmə", "lora": "lˈɔɹə", "qlora": "kjˈu lˈɔɹə", "rope": "ɹˈOp", "moe": "=M O E", "gan": "ɡˈæn", "gans": "ɡˈænz", "vae": "=V A E", "vaes": "=V A E's", "vit": "=V I T", "vits": "=V I T's", "clip": "klˈɪp", "detr": "dˈitəɹ", "detrs": "dˈitəɹz", "yolo": "jˈOlO", "coco": "kˈOkO", "imagenet": "ˈɪmɪʤnˌɛt", "resnet": "ɹˈɛznˌɛt", "resnets": "ɹˈɛznˌɛts", "unet": "jˈunˌɛt", "densenet": "dˈɛnsnˌɛt", "vgg": "=V G G", "swin": "swˈɪn", "mamba": "mˈɑmbə",
    "psnr": "=P S N R", "ssim": "ˈɛs sˈɪm", "lpips": "ˈɛl pˈɪps", "map": "mˈæp", "miou": "=mean I O U", "iou": "=I O U", "fid": "=F I D", "bleu": "blˈu", "rouge": "ɹˈuʒ", "flops": "flˈɑps", "sota": "sˈOɾə", "ablative": "ˈæbləɾɪv", "wordnet": "wˈɜɹdnˌɛt",
    "arxiv": "ˈɑɹkIv", "neurips": "nˈʊɹɪps", "iclr": "=I C L R", "icml": "=I C M L", "cvpr": "=C V P R", "iccv": "=I C C V", "eccv": "=E C C V", "acl": "=A C L", "emnlp": "=E M N L P", "aaai": "=triple A I", "ieee": "ˈI tɹˈɪpᵊl ˈi", "siggraph": "sˈɪɡɡɹæf",
    "adam": "ˈædəm", "adamw": "ˈædəm dˈʌbᵊlju", "sgd": "=S G D", "pytorch": "pˈI tˌɔɹʧ", "tensorflow": "tˈɛnsəɹflˌO", "numpy": "nˈʌmpˌI", "cuda": "kˈudə", "github": "ɡˈɪthˌʌb", "latex": "lˈAtɛk", "gpu": "=G P U", "gpus": "=G P U's", "cpu": "=C P U", "api": "=A P I", "apis": "=A P I's", "url": "=U R L", "pdf": "=P D F", "sql": "sˈikwəl", "json": "ʤˈAsən",
    "tokenizer": "tˈOkənˌIzəɹ", "tokenizers": "tˈOkənˌIzəɹz", "tokenization": "tˌOkənəzˈAʃən", "tokenize": "tˈOkənˌIz", "denoising": "dˌinˈYzɪŋ", "denoise": "dˌinˈYz", "denoised": "dˌinˈYzd", "denoiser": "dˌinˈYzəɹ", "deraining": "dˌiɹˈAnɪŋ", "dehazing": "dˌihˈAzɪŋ", "dehaze": "dˌihˈAz", "derain": "dˌiɹˈAn", "deblurring": "dˌiblˈɜɹɪŋ", "deblur": "dˌiblˈɜɹ",
    "pretrained": "pɹˌitɹˈAnd", "pretraining": "pɹˌitɹˈAnɪŋ", "pretrain": "pɹˌitɹˈAn", "finetune": "fˈIntˌun", "finetuned": "fˈIntˌund", "finetuning": "fˈIntˌunɪŋ", "hyperparameter": "hˌIpəɹpəɹˈæməɾəɹ", "hyperparameters": "hˌIpəɹpəɹˈæməɾəɹz", "multimodal": "mˌʌltimˈOdᵊl", "unimodal": "jˌunəmˈOdᵊl", "overfit": "ˌOvəɹfˈɪt", "overfitting": "ˌOvəɹfˈɪɾɪŋ", "underfitting": "ˌʌndəɹfˈɪɾɪŋ", "backprop": "bˈækpɹˌɑp", "backpropagation": "bˌækpɹˌɑpəɡˈAʃən", "upsampling": "ˈʌpsˌæmplɪŋ", "downsampling": "dˈWnsˌæmplɪŋ", "upsample": "ˈʌpsˌæmpᵊl", "downsample": "dˈWnsˌæmpᵊl", "dataset": "dˈAɾəsˌɛt", "datasets": "dˈAɾəsˌɛts", "dataloader": "dˈAɾəlˌOdəɹ", "timestep": "tˈImstˌɛp", "timesteps": "tˈImstˌɛps",
    "gaussian": "ɡˈWsiən", "gaussians": "ɡˈWsiənz", "euler": "ˈYləɹ", "laplacian": "ləplˈɑsiən", "jacobian": "ʤəkˈObiən", "hessian": "hˈɛʃən", "bayes": "bˈAz", "bayesian": "bˈAziən", "kullback": "kˈʊlbæk", "leibler": "lˈIblɔɹ".replace("ɔɹ", "əɹ"), "wasserstein": "vˈɑsəɹstˌIn", "fourier": "fˈʊɹiˌA", "haar": "hˈɑɹ", "chebyshev": "ʧˈɛbəʃˌɛf", "nesterov": "nˈɛstəɹˌɔv", "hadamard": "hˈædəmˌɑɹd", "frobenius": "fɹObˈiniəs", "markov": "mˈɑɹkˌɔv", "poisson": "pwɑsˈɔn", "nyquist": "nˈIkwɪst", "pareto": "pəɹˈAɾO", "softplus": "sˈɔftplˌʌs", "eigenvalue": "ˈIɡənvˌælju", "eigenvalues": "ˈIɡənvˌæljuz", "eigenvector": "ˈIɡənvˌɛktəɹ", "eigenvectors": "ˈIɡənvˌɛktəɹz",
    "restormer": "ɹˈɛstˌɔɹməɹ", "nafnet": "nˈæfnˌɛt", "al": "ˈæl", "et": "ɛt", "ok": "ˌOkˈA", "xavier": "zˈAviəɹ", "kaiming": "kˈImɪŋ", "nvidia": "ɛnvˈɪdiə", "huggingface": "hˈʌɡɪŋ fˈAs", "chatgpt": "ʧˈæt ʤˈi pˈi tˈi", "openai": "ˈOpən ˈA ˈI", "anthropic": "ænθɹˈɑpɪk", "claude": "klˈɔd", "gemini": "ʤˈɛmənˌI",
}
SPELL = {"AP", "AR", "AS", "AE", "AI", "ML", "DL", "RL", "CV", "IR", "LR", "HR", "SR", "OR", "US", "UK", "IT", "ID", "IO", "OS", "PC", "TV", "VS", "LN", "BN", "GN", "IN", "MS", "MSE", "MAE", "RMSE", "CE", "KL", "JS", "PCA", "SVD", "SVM", "KNN", "EM", "MLP", "CNN", "RNN", "GNN", "GCN", "FFN", "SDE", "ODE", "TSM", "DRB", "DWT", "IDWT", "FFT", "DCT", "RGB", "HSV", "LLM", "LLMS", "VLM", "RLHF", "DPO", "PPO", "SFT", "RAG", "QA", "VQA", "OCR", "NLP", "AUC", "ROC", "TPR", "FPR", "TP", "FP", "FN", "TN", "NMS", "RPN", "FPN", "SOC", "GT", "EMA", "ETA", "DDP", "OOM", "OOD", "ID", "PE", "PSP", "UST", "VSSP", "SAC", "MDP", "TD"}

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
ORD = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}


def words_of(n: int) -> str:
    if n < 0:
        return "minus " + words_of(-n)
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("-" + ONES[n % 10] if n % 10 else "")
    if n < 1000:
        return ONES[n // 100] + " hundred" + (" " + words_of(n % 100) if n % 100 else "")
    for v, name in ((10 ** 12, "trillion"), (10 ** 9, "billion"), (10 ** 6, "million"), (1000, "thousand")):
        if n >= v:
            return words_of(n // v) + " " + name + (" " + words_of(n % v) if n % v else "")
    return str(n)


def year(n: int) -> str:
    a, b = divmod(n, 100)
    if 2000 <= n < 2010:
        return words_of(n)
    return words_of(a) + " " + ("hundred" if b == 0 else ("oh " if b < 10 else "") + words_of(b))


def number(s: str) -> str:
    s = s.replace(",", "")
    whole, _, frac = s.partition(".")
    out = words_of(int(whole or 0)) if len(whole) < 16 else " ".join(ONES[int(c)] for c in whole)
    return out + (" point " + " ".join(ONES[int(c)] for c in frac) if frac else "")


def ordinal(n: int) -> str:
    w = words_of(n)
    head, sep, last = w.rpartition("-") if "-" in w.split(" ")[-1] else w.rpartition(" ")
    last = ORD.get(last) or (last[:-1] + "ieth" if last.endswith("y") else last + "th")
    return head + sep + last


def roman(s: str) -> int:
    v = {"I": 1, "V": 5, "X": 10, "L": 50}
    n = [v[c] for c in s]
    return sum(-a if a < b else a for a, b in zip(n, [*n[1:], 0]))


GREEK = dict(zip("αβγδεζηθικλμνξπρστυφχψωΔΣΩΦΨΛΓΘ", "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi kai psi omega delta sigma omega phi psi lambda gamma theta".split()))
UNITS = {"ms": "milliseconds", "s": "seconds", "db": "decibels", "gb": "gigabytes", "mb": "megabytes", "kb": "kilobytes", "ghz": "gigahertz", "mhz": "megahertz", "hz": "hertz", "px": "pixels", "fps": "frames per second", "k": "thousand", "m": "million", "b": "billion", "x": "times", "cm": "centimeters", "mm": "millimeters", "nm": "nanometers", "kg": "kilograms", "w": "watts", "h": "hours", "min": "minutes", "d": "D"}
ONE = {"milliseconds": "millisecond", "seconds": "second", "decibels": "decibel", "pixels": "pixel", "hours": "hour", "minutes": "minute"}


def spoken(text: str) -> str:
    """把字面整理成唸得出來的字。句子的標點留著（停頓和語調靠它）。"""
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    s = re.sub(r"(\d)\s?[eE]\s?[-−–]\s?(\d+)\b", r"\1 times ten to the minus \2", s)  # 1e-4
    s = re.sub(r"(\d)[eE]\+?(\d{1,2})\b", r"\1 times ten to the \2", s)
    s = re.sub(r"\s*−\s*(?=[\d.A-Za-z(])", " minus ", s)  # 數學的減號
    s = re.sub(r"(?<![\w.)\]])-(?=\.?\d)", " minus ", s)  # 前面不是字也不是數：負號，不是範圍（10-20）也不是名稱（GPT-4）
    s = s.replace("’", "'").replace("‘", "'").replace("–", "-").replace("−", "-").replace("\u00ad", "")
    s = re.sub(r"https?://\S+|www\.\S+", "link", s)
    s = re.sub(r"\*\*|__|`|\\(?=[a-zA-Z(\[])|\$", "", s)
    s = re.sub(r"\s+/\s+", " ", s)
    s = re.sub(r"\[\d+(?:\s*[,-]\s*\d+)*\]", "", s)  # 引用編號不唸
    for a, b in ((r"\be\.g\.,?", "for example,"), (r"\bi\.e\.,?", "that is,"), (r"\betc\.", "et cetera"), (r"\bet al\.", "et al"), (r"\bvs\.?(?=\s)", "versus"), (r"\bw\.r\.t\.?", "with respect to"), (r"\bapprox\.", "approximately"), (r"\bDr\.", "Doctor"), (r"\bMr\.", "Mister"), (r"\bMs\.", "Miz"), (r"\bProf\.", "Professor")):
        s = re.sub(a, b, s, flags=re.I)
    s = re.sub(r"\bFigs?\.?\s*(?=\d)", "Figure ", s)
    s = re.sub(r"\bEqs?\.?\s*(?=\(?\d)", "Equation ", s)
    s = re.sub(r"\bSecs?\.?\s*(?=\d)", "Section ", s)
    s = re.sub(r"\bTab\.?\s*(?=\d)", "Table ", s)
    s = re.sub(r"\b(Table|Figure|Section|Part|Chapter|Appendix|Phase|Type|Stage)\s+([IVXL]{1,6})\b", lambda m: m[1] + " " + words_of(roman(m[2])), s)
    s = re.sub(r"(\d)\s*[×xX]\s*(?=\d)", r"\1 by ", s)
    s = re.sub(r"\b([A-Z])×(?=[A-Z]\b)", r"\1 by ", s)
    s = re.sub(r"(?<=\d)\s*-\s*(?=\d)", " to ", s)
    for a, b in (("×", " times "), ("±", " plus or minus "), ("≈", " approximately "), ("≤", " less than or equal to "), ("≥", " greater than or equal to "), ("→", " to "), ("&", " and "), ("~", " about "), ("=", " equals "), ("+", " plus "), ("<", " less than "), (">", " greater than "), ("@", " at "), ("∞", " infinity "), ("°", " degrees ")):
        s = s.replace(a, b)
    s = "".join(f" {GREEK[c]} " if c in GREEK else c for c in s)

    s = re.sub(r"\b(1[89]\d\d|20\d\d)s\b", lambda m: year(int(m[1]))[:-1] + "ies" if year(int(m[1])).endswith("y") else year(int(m[1])) + "s", s)

    def unit(m):
        n, u = m[1], m[2]
        name = UNITS.get(u.lower())
        if u == "%":
            return number(n) + " percent"
        if not name or (len(u) == 1 and (u in "mbdh" or u.isupper() and u not in "KMB")):  # 7.39M 是百萬，5 m 是公尺（不猜）
            return m[0]
        return number(n) + " " + (ONE.get(name, name) if n == "1" else name)
    s = re.sub(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(%|[A-Za-z]{1,3})\b(?<!%)|(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(%)", lambda m: unit(m) if m[1] else number(m[3]) + " percent", s)
    s = re.sub(r"\b(\d+)(st|nd|rd|th)\b", lambda m: ordinal(int(m[1])), s)
    s = re.sub(r"(?<![\w.,])(1[89]\d\d|20\d\d)(?![\w%]|\.\d|,\d)", lambda m: year(int(m[1])), s)
    s = re.sub(r"(?<![A-Za-z])(\d[\d,]*(?:\.\d+)?)", lambda m: number(m[1]) + " ", s)
    s = re.sub(r"([A-Za-z])(\d+)", lambda m: m[1] + " " + number(m[2]) + " ", s)
    s = re.sub(r"[\[\]{}|^_#*\"“”]", " ", s)
    s = re.sub(r"\s+([,.;:!?)])", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()


# ---------- 一個字 ----------
@lru_cache(maxsize=1)
def lexicon() -> dict:
    return json.loads(gzip.decompress((HERE / "lexicon.json.gz").read_bytes()))


def _pick(v, prev: str, nxt: str, prev2: str = ""):
    """同一個字不同詞性唸法不同（record、read、use、close）：看前面的字猜。"""
    if isinstance(v, str) or v is None:
        return v
    have = {"have", "has", "had", "been", "be", "is", "are", "was", "were", "being", "'ve", "'s", "get", "got"}
    modal = {"to", "will", "can", "could", "should", "would", "may", "might", "must", "do", "does", "did", "don't", "doesn't", "didn't", "can't", "cannot", "won't", "we", "they", "i", "you", "let's", "let", "not", "who", "which", "that", "and"}
    det = {"the", "a", "an", "this", "that", "these", "those", "our", "their", "its", "his", "her", "my", "your", "each", "every", "no", "any", "some", "of", "in", "on", "with", "for", "by", "from", "new", "first", "full"}
    past = v.get("VBN") or v.get("VBD")
    if past and (prev in have or (prev == "not" and prev2 in have)):
        return past
    if "VERB" in v and prev in modal and prev not in {"that", "which", "and", "who"}:
        return v["VERB"]
    if "VERB" in v and prev in {"they", "we", "authors", "which", "that", "and", "who", "it"} and nxt in det:
        return v["VERB"]
    if "NOUN" in v and prev in det:
        return v["NOUN"]
    if "ADJ" in v and prev in {"is", "are", "was", "very", "so", "too", "as", "more"}:
        return v["ADJ"]
    return v.get("DEFAULT") or next((x for x in v.values() if x), None)


def _look(w: str, prev="", nxt="", prev2=""):
    lx = lexicon()
    for k in (w, w.lower(), w.capitalize()):
        if k in lx:
            return _pick(lx[k], prev, nxt, prev2)
    return None


def _weaker(p: str) -> str:
    """兩個字拼起來時，後面那個字的主重音降成次重音。"""
    return p.replace("ˈ", "ˌ")


def _unstress(p: str) -> str:
    return p.replace("ˌ", "").replace("ˈ", "ˌ")


def _end(p: str, kind: str) -> str:
    last = p[-1]
    if kind == "s":
        return p + ("ᵻz" if last in "szʃʒʧʤ" else "s" if last in "ptkfθ" else "z")
    if kind == "d":
        return p + ("ᵻd" if last in "tdɾ" else "t" if last in "pkfθsʃʧ" else "d")
    return p


PREFIX = {"re": "ɹˌi", "de": "dˌi", "un": "ˌʌn", "non": "nˌɑn", "pre": "pɹˌi", "multi": "mˌʌlti", "sub": "sˌʌb", "super": "sˌupəɹ", "inter": "ˌɪntəɹ", "intra": "ˌɪntɹə", "auto": "ˌɔɾO", "hyper": "hˌIpəɹ", "meta": "mˌɛɾə", "semi": "sˌɛmi", "self": "sˌɛlf", "cross": "kɹˌɔs", "over": "ˌOvəɹ", "under": "ˌʌndəɹ", "co": "kˌO", "anti": "ˌænti", "post": "pˌOst", "pseudo": "sˌudO", "quasi": "kwˌɑzi", "spatio": "spˌAʃiO", "micro": "mˌIkɹO", "macro": "mˌækɹO", "down": "dˌWn", "up": "ˌʌp", "out": "ˌWt", "mis": "mˌɪs", "dis": "dˌɪs", "bi": "bˌI", "tri": "tɹˌI", "mono": "mˌɑnO", "poly": "pˌɑli", "en": "ɪn", "im": "ˌɪm", "in": "ˌɪn", "ir": "ˌɪɹ", "trans": "tɹˌænz", "counter": "kˌWntəɹ", "equi": "ˌikwə", "hetero": "hˌɛɾəɹO", "homo": "hˌOmO", "photo": "fˌOɾO", "geo": "ʤˌiO", "bio": "bˌIO", "neuro": "nˌʊɹO", "electro": "ɪlˌɛktɹO", "thermo": "θˌɜɹmO", "nano": "nˌænO"}


def _morph(w: str, depth: int = 0):
    """字典沒有的字：拆字尾、字首、兩個字拼起來的。"""
    if depth > 3 or len(w) < 3:
        return None
    known = lambda x: TERMS.get(x) if x in TERMS and not TERMS[x].startswith("=") else _look(x)  # noqa: E731
    get = lambda x: known(x) or (_morph(x, depth + 1) if len(x) > 5 else None)  # noqa: E731
    # 去掉字尾有好幾種切法：字典裡真的有的先試，都沒有才用猜的（不然 processed 會先拿「processe」去猜）
    first = lambda xs: sorted(xs, key=lambda x: not known(x))  # noqa: E731
    if w.endswith("'s"):
        b = get(w[:-2])
        return b and _end(b, "s")
    if w.endswith("s") and not w.endswith(("ss", "us", "is")):
        for b in first(([w[:-3] + "y"] if w.endswith("ies") else []) + ([w[:-2]] if w.endswith("es") and w[-3] in "sxzh" else []) + [w[:-1]]):
            p = get(b)
            if p:
                return _end(p, "s")
    if w.endswith("ed") and len(w) > 4:
        for b in first(([w[:-3] + "y"] if w.endswith("ied") else []) + [w[:-1], w[:-2]] + ([w[:-3]] if w[-3] == w[-4] else [])):
            p = get(b)
            if p:
                return _end(p, "d")
    if w.endswith("ing") and len(w) > 5:
        for b in first([w[:-3] + "e", w[:-3]] + ([w[:-4]] if w[-4] == w[-5] else [])):
            p = get(b)
            if p:
                return re.sub(r"t$", "ɾ", p) + "ɪŋ" if re.search(f"[{VOWELS}ɹ]t$", p) else p + "ɪŋ"
    for end, tail, back in (("ization", "əzˈAʃən", "ize"), ("isation", "əzˈAʃən", "ise"), ("izations", "əzˈAʃənz", "ize")):
        if w.endswith(end):
            p = get(w[:-len(end)] + back) or get(w[:-len(end)])
            if p:
                return _unstress(re.sub(r"[ˈˌ]?Iz$", "", p)) + tail
    for end, tail in (("izes", "ˌIzᵻz"), ("izing", "ˌIzɪŋ"), ("ized", "ˌIzd"), ("izer", "ˌIzəɹ"), ("izers", "ˌIzəɹz"), ("ize", "ˌIz"), ("able", "əbᵊl"), ("ness", "nəs"), ("less", "ləs"), ("ful", "fᵊl"), ("ment", "mənt"), ("ments", "mənts"), ("wise", "wˌIz"), ("like", "lˌIk"), ("ism", "ˌɪzəm"), ("ist", "ɪst"), ("er", "əɹ"), ("ers", "əɹz"), ("or", "əɹ"), ("ly", "li"), ("al", "ᵊl"), ("y", "i")):
        if w.endswith(end) and len(w) - len(end) >= 3:
            for b in first((w[:-len(end)], w[:-len(end)] + "e") + ((w[:-len(end) - 1],) if w[-len(end) - 1] == w[-len(end) - 2] else ())):
                p = get(b) if len(b) > 2 else None
                if p:
                    return p + tail
    for pre, pp in sorted(PREFIX.items(), key=lambda kv: -len(kv[0])):
        if w.startswith(pre) and len(w) - len(pre) >= 3:
            p = get(w[len(pre):].lstrip("-"))
            if p:
                return pp + p
    for i in range(len(w) - 3, 2, -1):  # 兩個字拼起來：前面那個越長越好
        a, b = _look(w[:i]), _look(w[i:])
        if a and b and len(w[:i]) > 2 and len(w[i:]) > 2:
            return a + _weaker(b)
    return None


# 照拼字猜：由長到短比對（不求全對，聽得懂就好）
SOUND = [("tion", "ʃən"), ("sion", "ʒən"), ("ough", "O"), ("augh", "ɔ"), ("igh", "I"), ("tch", "ʧ"), ("sch", "sk"), ("dge", "ʤ"), ("eau", "O"), ("ch", "ʧ"), ("sh", "ʃ"), ("th", "θ"), ("ph", "f"), ("wh", "w"), ("ck", "k"), ("ng", "ŋ"), ("qu", "kw"), ("kn", "n"), ("wr", "ɹ"), ("ee", "i"), ("ea", "i"), ("oo", "u"), ("ou", "W"), ("ow", "W"), ("oi", "Y"), ("oy", "Y"), ("ai", "A"), ("ay", "A"), ("ei", "A"), ("ey", "i"), ("ie", "i"), ("au", "ɔ"), ("aw", "ɔ"), ("oa", "O"), ("eu", "u"), ("ew", "u"), ("ui", "u"), ("ar", "ɑɹ"), ("er", "əɹ"), ("ir", "ɜɹ"), ("or", "ɔɹ"), ("ur", "ɜɹ"), ("x", "ks"), ("a", "æ"), ("b", "b"), ("c", "k"), ("d", "d"), ("e", "ɛ"), ("f", "f"), ("g", "ɡ"), ("h", "h"), ("i", "ɪ"), ("j", "ʤ"), ("k", "k"), ("l", "l"), ("m", "m"), ("n", "n"), ("o", "ɑ"), ("p", "p"), ("q", "k"), ("r", "ɹ"), ("s", "s"), ("t", "t"), ("u", "ʌ"), ("v", "v"), ("w", "w"), ("y", "i"), ("z", "z")]


def guess(w: str) -> str:
    w = re.sub(r"[^a-z]", "", w.lower())
    out, i = [], 0
    if re.search(r"[^aeiou][aiou][^aeiouwxy]e$", w):  # …a_e：長音，最後的 e 不發音
        w = w[:-1]
        long_ = len(w) - 2
    else:
        long_ = -1
        if len(w) > 3 and w.endswith("e") and not w.endswith("ee"):
            w = w[:-1]
    while i < len(w):
        if i == long_:
            out.append({"a": "A", "i": "I", "o": "O", "u": "u"}[w[i]])
            i += 1
            continue
        if w[i] == "c" and w[i + 1:i + 2] in ("e", "i", "y"):
            out.append("s")
            i += 1
            continue
        if i and w[i] == w[i - 1] and w[i] not in "aeiou":
            i += 1
            continue
        k, p = next((k, p) for k, p in SOUND if w.startswith(k, i))
        out.append(p)
        i += len(k)
    s = "".join(out)
    m = re.search(f"[{VOWELS}]", s)
    return s[:m.start()] + "ˈ" + s[m.start():] if m else s


def spell(w: str) -> str:
    return " ".join(LETTERS[c] for c in w.upper() if c in LETTERS)


def word(w: str, prev: str = "", nxt: str = "", prev2: str = "", last: bool = False) -> str:
    """一個字的音標。prev、nxt 是前後的字（小寫），last 是不是這一段的最後一個字。"""
    low = w.lower()
    if low == "the":
        return "ði" if re.match(r"[aeiou]", nxt or "") and not re.match(r"(?:u[nst]i|eu|one\b)", nxt or "") else "ðə"
    if low == "a" and (w == "a" or (w == "A" and nxt and not prev)):
        return "ɐ"
    if low == "to" and nxt:
        return "tʊ" if re.match(r"[aeiou]", nxt) else "tə"
    if low == "an":
        return "ɐn"
    if w == "I":
        return "ˌI"
    caps = w.isupper() and len(w) > 1
    if low in TERMS and not (w in ("MAP",)):
        t = TERMS[low]
        return " ".join(spell(x[:-2]) + "z" if x.endswith("'s") else (LETTERS[x] if len(x) == 1 and x.isupper() else word(x)) for x in t[1:].split()) if t[0] == "=" else t
    if len(w) == 1 and w.isalpha():
        return LETTERS[w.upper()]
    if caps and (w in SPELL or len(w) < 6 and (not _look(w) or not re.search("[AEIOU]", w))):
        return spell(w)
    m = re.fullmatch(r"([A-Z]{2,5})(s|'s)", w)  # CNNs、MLP's
    if m and m[1] not in ("AS",):
        return spell(m[1]) + ("z" if LETTERS[m[1][-1]][-1] not in "s" else "ᵻz")
    p = _look(w, prev, nxt, prev2)
    if p:
        return p
    if re.search(r"[a-z][A-Z]", w) and not w.isupper():  # InstructIR、PromptIR、DeiT：大小寫交界切開
        bits = re.findall(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+", w)
        if len(bits) > 1:
            return " ".join(word(b) for b in bits)
    return _morph(low) or guess(low)


def phonemes(text: str) -> str:
    """一句話 → 音標（字和字之間空一格，標點留著）。"""
    s, out = spoken(text), []
    toks = re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?|[,.;:!?()…—]", s.replace("-", " "))
    words = [t for t in toks if t[0].isalpha()]
    k = -1
    for i, t in enumerate(toks):
        if not t[0].isalpha():
            out.append(t)
            continue
        k += 1
        after = toks[i + 1] if i + 1 < len(toks) else ""
        out.append(word(t, words[k - 1].lower() if k else "", words[k + 1].lower() if k + 1 < len(words) and after[:1].isalpha() else "", words[k - 2].lower() if k > 1 else "", not after or not after[0].isalpha()))
    r = ""
    for t in out:
        r += t if not r or t in ",.;:!?)…" else ("" if r.endswith("(") else " ") + t
    return r
