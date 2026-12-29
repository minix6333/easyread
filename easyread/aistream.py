"""一行一個 JSON 地把 AI 做的東西送回頁面（湊近看、考卷、簡報、文獻星圖都用）：頁面關掉那條連線就停，出錯送 {"error"}。"""
from __future__ import annotations

import json
import threading

from . import chat, chat_models, chat_options, config
from .log import log


STYLE = "文字要求：用自然、專業的書面語，一律用直述句；不要反問、比喻、口號、客套話或開場白，不要自創名詞或縮寫，每一句都要有具體內容。"  # i18n-ok 提示詞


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
