"""一行一個 JSON 地把 AI 做的東西送回頁面（湊近看、考卷、簡報、文獻星圖都用）：頁面關掉那條連線就停，出錯送 {"error"}。"""
from __future__ import annotations

import json
import threading

from . import chat, chat_models, chat_options, config
from .log import log


# 所有「AI 讀完整理給人看」的功能共用（導讀、論文分析、頁面導覽、複習卡、測驗、簡報…）。以前只寫「專業的書面語」，字數又卡得緊，
# 寫出來像論文摘要：一句塞三四個術語、直接用這篇自己取的縮寫，沒讀過的人看不懂。範例刻意用很有名、又不是讀者正在看的論文。
STYLE = (  # i18n-ok 提示詞
    "文字要求（讀者懂基本的機器學習，但沒讀過這份文件）：\n"  # i18n-ok 提示詞
    "- 白話、直接、句子完整：說清楚做了什麼、為什麼要這樣做。一句話只講一件事，不要把好幾個名詞接成一句。\n"  # i18n-ok 提示詞
    "- 這份文件自己取的縮寫、模組名：先說它在做什麼，再附上名字；用不到名字就不要寫。領域通用的專有名詞保留英文。\n"  # i18n-ok 提示詞
    "- 一律用直述句。不要反問、比喻、口號、客套話、開場白，不要自創名詞。\n"  # i18n-ok 提示詞
    "- 不用論文腔：「透過…實現」「有效提升」「兼顧」「顯著」「驗證了…的有效性」「凸顯」「旨在」「進行」「該方法」「具備…能力」。\n"  # i18n-ok 提示詞
    "- 字數是上限，不是目標；但寧可多幾個字把話說完整，也不要省掉主詞和動詞。\n"  # i18n-ok 提示詞
    "- 寫完每一句都檢查：沒讀過的人只看這一句能不能懂。不能就改寫，例如：\n"  # i18n-ok 提示詞
    "  「以殘差映射緩解深層網路退化」改成「網路疊太深反而訓練不好，所以讓每幾層只學要補多少，再加回原本的輸入」\n"  # i18n-ok 提示詞
    "  「透過權重共享降低模型複雜度」改成「每個位置都用同一組權重，參數就少很多」\n"  # i18n-ok 提示詞
    "  「實驗驗證了注意力模組的有效性」改成「把注意力拿掉，準確率掉了兩個百分點，所以它有用」"  # i18n-ok 提示詞
)


def serve(handler, work, what: str = "") -> None:
    """work(cancel, send)：做事的那一段；送完要自己 send({"done": True, …})。"""
    handler.send_response(200)
    for k, v in (("Content-Type", "application/x-ndjson; charset=utf-8"), ("Cache-Control", "no-store"), ("Connection", "close")):
        handler.send_header(k, v)
    handler.end_headers()
    handler.close_connection = True
    cancel = threading.Event()
    watching = chat.cancel_when_gone(handler, cancel)
    lock = threading.Lock()

    def send(obj):
        with lock:
            handler.wfile.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
            handler.wfile.flush()
    try:
        work(cancel, send)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        cancel.set()
    except Exception as e:  # noqa: BLE001
        if not cancel.is_set():
            log.warning("AI %s 沒做成：%s", what, str(e)[-400:])  # i18n-ok 記錄
            try:
                send({"error": str(e)[:500]})
            except OSError:
                pass
    finally:
        watching()


def engine(model=None, effort: str = "low") -> tuple[dict, dict]:
    """這次用哪個模型；整理格式、照抄這一類不用想很久。"""
    ecfg, m = chat_models.engine_cfg(config.load(), model)
    if ecfg.get("engine") in ("claude", "codex") and effort:
        try:
            chat_options.apply(ecfg, {"reasoning_effort": effort})
        except ValueError:
            pass
    return ecfg, m


def ask(ecfg: dict, text: str, cwd, cancel, system: str = "", images=None) -> str:
    if images:  # 要看圖：讓它讀得到檔案（和「問 AI」附圖同一條路）
        return "".join(chat.stream(ecfg, (system + "\n\n" if system else "") + text, cwd, cancel, images=images))
    return "".join(chat.stream(ecfg, text, cwd, cancel, live={"tools": "", "system": system}))
