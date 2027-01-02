"""英文語音：用神經網路合成（Kokoro-82M，Apache 2.0），在這台電腦上跑——不連網、不花錢、文字不會送出去。

第一次用要下載語音檔（約 92 MB，從 Hugging Face，固定版本、核對過雜湊值），放在這台的 voice/；之後離線就能用。
  status()          裝好了沒、下載到哪裡
  download()        開始下載（背景；斷線從停下來的地方接著抓）
  say(text, voice, speed) → WAV
怎麼唸在 g2p.py；唸過的存在 voice/cache，再按一次馬上就有。一陣子沒用就把模型從記憶體拿掉。
沒有 onnxruntime 的環境（精簡安裝）：supported 是 False，頁面改用系統的聲音。
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import threading
import time
import wave
from pathlib import Path

from .. import config, http
from ..i18n import tr
from ..log import log
from . import g2p

RATE = 24000
REPO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/"
MODEL = ("model.onnx", "onnx/model_quantized.onnx", 92361116, "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478")
VOICES = {  # 聲音檔：大小都一樣
    "af_heart": "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b", "af_bella": "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b",
    "am_michael": "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1", "am_fenrir": "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43",
    "bf_emma": "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73", "bm_george": "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc",
}
VOICE_SIZE = 522240
DEFAULT = "af_heart"
FILES = [MODEL] + [(f"{k}.bin", f"voices/{k}.bin", VOICE_SIZE, v) for k, v in VOICES.items()]
TOTAL = sum(f[2] for f in FILES)
MAX_TOKENS = 240        # 一次合成最多幾個音標（模型上限 510；切短一點，記憶體和等待都省）
CACHE_MB = 60
IDLE = 240              # 幾秒沒用就把模型收掉
MAX_TEXT = 4000

_lock = threading.Lock()          # 一次合成一段
_state = {"job": None, "have": 0, "error": ""}
_state_lock = threading.Lock()
_engine: dict = {"session": None, "used": 0.0, "styles": {}}


def home() -> Path:
    return Path(config.HOME) / "voice"


def supported() -> bool:
    try:
        from importlib.util import find_spec
        return find_spec("onnxruntime") is not None and find_spec("numpy") is not None
    except (ImportError, ValueError):
        return False


def _have(name: str, size: int) -> bool:
    try:
        return (home() / name).stat().st_size == size
    except OSError:
        return False


def _got(name: str, size: int) -> int:
    """這個檔抓到多少了：抓完的，或停在一半的（.part，下次接著抓）。"""
    if _have(name, size):
        return size
    try:
        return min(size, (home() / (name + ".part")).stat().st_size)
    except OSError:
        return 0


def ready() -> bool:
    return supported() and all(_have(n, s) for n, _p, s, _h in FILES)


def status() -> dict:
    job = _state["job"]
    busy = bool(job and job.is_alive())
    return {"supported": supported(), "ready": ready(), "busy": busy, "have": _state["have"] if busy else sum(_got(n, s) for n, _p, s, _h in FILES), "total": TOTAL, "error": "" if busy else _state["error"],
            "voices": list(VOICES), "voice": DEFAULT}


# ---------- 下載 ----------
RETRY = (2, 5)  # 斷線之後等幾秒再接著抓（第一次、第二次；第三次還是斷就放棄）


def _fetch(name: str, path: str, size: int, sha: str, done: int, stop: threading.Event) -> None:
    out, part = home() / name, home() / (name + ".part")
    have = part.stat().st_size if part.exists() else 0
    if have > size:
        part.unlink()
        have = 0
    if have < size:
        import urllib.request
        req = urllib.request.Request(REPO + path, headers={"User-Agent": "FOLI", **({"Range": f"bytes={have}-"} if have else {})})
        with http.urlopen(req, timeout=40) as r:
            if have and r.status != 206:  # 伺服器不接受從中間接著抓：從頭來
                have = 0
            with open(part, "ab" if have else "wb") as f:
                while not stop.is_set():
                    b = r.read(262144)
                    if not b:
                        break
                    f.write(b)
                    have += len(b)
                    _state["have"] = done + have
        if stop.is_set():
            return
        if have < size:  # 連線提早關掉時讀到的是空的、不會報錯：當成斷線，等一下從這裡接著抓（不是檔案壞了）
            raise OSError("closed early")
    h = hashlib.sha256()
    with open(part, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    if h.hexdigest() != sha:
        part.unlink(missing_ok=True)
        raise ValueError(tr("下載的語音檔不完整，請重新下載"))
    os.replace(part, out)


def download() -> dict:
    """開始下載（已經在抓就不重複）。"""
    if not supported():
        raise ValueError(tr("這個版本沒有語音元件"))
    with _state_lock:
        if _state["job"] and _state["job"].is_alive() or ready():
            return status()
        stop = threading.Event()
        _state.update(error="", have=sum(s for n, _p, s, _h in FILES if _have(n, s)), stop=stop)

        def run():
            try:
                home().mkdir(parents=True, exist_ok=True)
                done = 0
                for name, path, size, sha in FILES:
                    if not _have(name, size):
                        for k in range(len(RETRY) + 1):  # 斷線：等一下從停下來的地方接著抓
                            try:
                                _fetch(name, path, size, sha, done, stop)
                                break
                            except OSError as e:
                                log.warning("語音檔下載中斷（第 %d 次）：%s", k + 1, str(e)[:200])  # i18n-ok 記錄
                                if k == len(RETRY) or stop.wait(RETRY[k]):
                                    raise
                    if stop.is_set():
                        return
                    done += size
                    _state["have"] = done
            except Exception as e:  # noqa: BLE001
                _state["error"] = str(e) if isinstance(e, ValueError) else tr("無法下載語音檔，請檢查網路後再試一次")
                log.warning("語音檔下載失敗：%s", str(e)[:300])  # i18n-ok 記錄
        _state["job"] = threading.Thread(target=run, daemon=True, name="voice-download")
        _state["job"].start()
    return status()


def cancel() -> dict:
    if _state.get("stop"):
        _state["stop"].set()
    return status()


def remove() -> dict:
    """刪掉語音檔（只刪自己放進去的那幾個）。"""
    cancel()
    unload()
    for n, _p, _s, _h in FILES:
        for f in (home() / n, home() / (n + ".part")):
            f.unlink(missing_ok=True)
    for f in (home() / "cache").glob("*.wav"):
        f.unlink(missing_ok=True)
    return status()


# ---------- 合成 ----------
def unload() -> None:
    with _lock:
        _engine.update(session=None, styles={})


def _watch() -> None:
    while True:
        time.sleep(30)
        if _engine["session"] is None:
            return
        if time.time() - _engine["used"] > IDLE:
            unload()
            return


def _session():
    if _engine["session"] is None:
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads = max(1, min(4, (os.cpu_count() or 2) // 2))
        o.enable_cpu_mem_arena = False  # 用完就還：不然第一句長的之後一直佔著幾百 MB
        o.enable_mem_pattern = False
        o.log_severity_level = 3
        _engine["session"] = ort.InferenceSession(str(home() / MODEL[0]), o, providers=["CPUExecutionProvider"])
        _engine["vocab"] = json.loads((Path(__file__).parent / "vocab.json").read_text(encoding="utf-8"))
        threading.Thread(target=_watch, daemon=True, name="voice-idle").start()
    _engine["used"] = time.time()
    return _engine["session"]


def _style(voice: str):
    import numpy as np
    if voice not in _engine["styles"]:
        _engine["styles"][voice] = np.fromfile(home() / f"{voice}.bin", dtype="<f4").reshape(-1, 1, 256)
    return _engine["styles"][voice]


def pieces(text: str, limit: int = MAX_TOKENS) -> list[str]:
    """切成一次合成得完的幾段（給音標）：先照句子，太長的再照逗號，還是太長就照字。"""
    out: list[str] = []
    for s in re.split(r"(?<=[.!?…])\s+(?=[A-Z\"'(\d])", g2p.spoken(text)):
        p = g2p.phonemes(s)
        if not p:
            continue
        if len(p) <= limit:
            if out and len(out[-1]) + len(p) < 60:  # 很短的句子接在一起，語調比較自然
                out[-1] += " " + p
            else:
                out.append(p)
            continue
        cur = ""
        for bit in re.split(r"(?<=[,;:])\s+", p):
            for w in ([bit] if len(bit) <= limit else re.findall(rf".{{1,{limit}}}(?:\s|$)", bit)):
                if cur and len(cur) + len(w) > limit:
                    out.append(cur)
                    cur = ""
                cur = (cur + " " + w).strip()
        if cur:
            out.append(cur)
    return out


def _trim(a, head: float = .03, tail: float = .14):
    """頭尾的空白收短，再淡入淡出幾毫秒，接起來才不會啪一聲。"""
    import numpy as np
    n = 240
    e = np.abs(a[:len(a) // n * n]).reshape(-1, n).max(axis=1) if len(a) > n else np.abs(a)
    loud = np.nonzero(e > max(.008, float(e.max()) * .02))[0]
    if not len(loud):
        return a[:0]
    a = a[max(0, int(loud[0]) * n - int(head * RATE)):min(len(a), (int(loud[-1]) + 1) * n + int(tail * RATE))].copy()
    k = min(len(a) // 2, 120)
    a[:k] *= np.linspace(0, 1, k)
    a[-k:] *= np.linspace(1, 0, k)
    return a


def _run(ph: str, voice: str, speed: float):
    import numpy as np
    s = _session()
    ids = [_engine["vocab"][c] for c in ph if c in _engine["vocab"]][:508]
    if not ids:
        return np.zeros(0, dtype="<f4")
    st = _style(voice)
    out = s.run(None, {"input_ids": np.array([[0, *ids, 0]], dtype=np.int64), "style": st[min(len(ids), len(st) - 1)], "speed": np.array([speed], dtype=np.float32)})[0]
    return _trim(np.asarray(out).reshape(-1))


def _wav(a) -> bytes:
    import numpy as np
    top = float(np.abs(a).max()) if len(a) else 0
    if top > 0:
        a = a * min(2.5, .86 / top)  # 每一段差不多大聲
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(a, -1, 1) * 32767).astype("<i2").tobytes())
    return b.getvalue()


def _tidy(d: Path) -> None:
    files = sorted(((f.stat().st_mtime, f.stat().st_size, f) for f in d.glob("*.wav")), reverse=True)
    size = 0
    for _t, n, f in files:
        size += n
        if size > CACHE_MB * 1_000_000:
            f.unlink(missing_ok=True)


def say(text: str, voice: str = DEFAULT, speed: float = 1.0) -> bytes:
    """唸一段英文，回 WAV。太長的（MAX_TEXT）只唸前面；要唸很長的由頁面一句一句來。"""
    text = str(text or "")[:MAX_TEXT].strip()
    voice = voice if voice in VOICES else DEFAULT
    speed = round(max(.5, min(1.6, float(speed or 1))), 2)
    if not ready():
        raise ValueError(tr("尚未下載英文語音"))
    parts = pieces(text)
    if not parts:
        raise ValueError(tr("沒有可以朗讀的英文"))
    d = home() / "cache"
    f = d / (hashlib.sha256(f"1|{voice}|{speed}|{'|'.join(parts)}".encode()).hexdigest()[:32] + ".wav")
    try:
        b = f.read_bytes()
        os.utime(f)
        return b
    except OSError:
        pass
    import numpy as np
    gap = np.zeros(int(.16 * RATE / speed), dtype="<f4")
    with _lock:
        got = []
        for i, p in enumerate(parts):
            if i:
                got.append(gap)
            got.append(_run(p, voice, speed))
        b = _wav(np.concatenate(got))
    try:
        d.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(f".{threading.get_ident()}.tmp")
        tmp.write_bytes(b)
        os.replace(tmp, f)
        if hash(f.name) % 16 == 0:
            _tidy(d)
    except OSError:
        pass
    return b


def handle(handler, sub: str, body: dict):
    """POST /api/voice（狀態、下載、取消、刪除）和 /api/voice/say（回 WAV）。"""
    if sub == "say":
        b = say(body.get("text"), body.get("voice") or DEFAULT, body.get("speed") or 1)
        handler.send_response(200)
        handler.send_header("Content-Type", "audio/wav")
        handler.send_header("Content-Length", str(len(b)))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.wfile.write(b)
        return None
    op = {"download": download, "cancel": cancel, "remove": remove}.get(str(body.get("op") or ""), status)
    return handler._json(200, op())
