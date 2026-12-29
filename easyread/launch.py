"""启动本地服务：只监听 127.0.0.1，记下地址给命令行复用；start.cmd / start.sh 启动时页面都关了就退出。"""
from __future__ import annotations

import os
import threading
import time
import webbrowser
from http.server import ThreadingHTTPServer

from . import VERSION, cloudsync, config, detect, sync, trash, webext
from .log import log, setup as setup_log
from .presence import Presence
from .server import App, Handler
from .store import now_iso, read_json, write_json_atomic


class _Server(ThreadingHTTPServer):
    # Windows 上 SO_REUSEADDR 会让两个进程同时占住 8765，浏览器随机连到其中一个（比如旧版本）
    allow_reuse_address = os.name != "nt"
    # 還沒輪到處理的連線可以排多少。標準庫只給 5：分割視窗、一次還原好幾個分頁、問 AI 的獨立視窗同時要東西時，
    # 多出來的連線被直接重設（實測同時 240 條有四成被拒），那一頁少載了一支腳本就整個怪怪的——而且時好時壞
    request_queue_size = 256


def serve(port: int | None = None, open_browser: bool = False, path: str = "/", exit_on_close: bool = False):
    """exit_on_close：start.cmd / start.sh 启动时为真，页面都关了、后台任务也做完了就退出。"""
    setup_log(config.LOG_PATH)
    started = time.monotonic()
    cfg = config.load()
    cfg = cloudsync.startup(cfg)  # 文獻庫被另一台電腦併到別的資料夾了：跟著路標換過去（cloudsync.py）
    log.info("startup config-ready +%.0fms", (time.monotonic() - started) * 1000)
    app = App(cfg)
    log.info("startup library-jobs-ready +%.0fms", (time.monotonic() - started) * 1000)
    Handler.app = app
    detect.warm(cfg)
    port = cfg["port"] if port is None else port
    try:
        httpd = _Server(("127.0.0.1", port), Handler)
    except OSError:
        httpd = _Server(("127.0.0.1", 0), Handler)
    url = f"http://127.0.0.1:{httpd.server_address[1]}"
    log.info("startup http-bound +%.0fms", (time.monotonic() - started) * 1000)
    app.shutdown = httpd.shutdown
    app.location.marker.start()
    app.sync = sync.Puller(app.lib.root)  # 文獻庫在同步資料夾：背景合併別台電腦的筆記（不是就什麼都不做）
    app.sync.start()
    trash.later(app.lib.root)  # 上次徹底刪除時被別的程式開著、沒清乾淨的檔案：開好之後在背景清掉（trash.py）
    threading.Thread(target=lambda: (webext.sweep(), webext.refresh_if_installed()), daemon=True, name="webext").start()  # 太久沒看的暫存清掉；擴充功能換成這一版的
    app.presence = Presence(app.jobs.busy, httpd.shutdown, exit_on_close)
    if not config.temp_library():
        write_json_atomic(config.SERVER_INFO, {"url": url, "pid": os.getpid(), "started": now_iso()})
    log.info("EasyRead %s 已启动：%s  文献库：%s", VERSION, url, app.lib.root)
    print(f"EasyRead 已启动：{url}  文献库：{app.lib.root}", flush=True)  # i18n-ok Electron 和 smoke_backend 用正则匹配这行
    if open_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url + path)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        app.location.marker.close()
        httpd.server_close()
        if not config.temp_library() and (read_json(config.SERVER_INFO, {}) or {}).get("pid") == os.getpid():
            config.SERVER_INFO.unlink(missing_ok=True)  # 下次 easyread 命令不会去连一个已经关掉的服务
