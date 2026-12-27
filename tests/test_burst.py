"""同時來很多連線也一條都不能丟（launch._Server 的 request_queue_size）。

2.1.0-tw.15 以前排隊的上限是標準庫的 5：分割視窗、一次還原好幾個分頁時，有的腳本、圖片連線被重設，那一頁就少一塊功能。
"""
import threading
import unittest
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler

from easyread.launch import _Server


class Quiet(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *a):
        pass


class Burst(unittest.TestCase):
    def test_no_connection_is_refused(self):
        self.assertGreaterEqual(_Server.request_queue_size, 128)
        httpd = _Server(("127.0.0.1", 0), Quiet)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{httpd.server_address[1]}/"

        def get(_):
            try:
                with urllib.request.urlopen(url, timeout=10) as r:
                    return r.read()
            except OSError as e:
                return repr(e)
        try:
            with ThreadPoolExecutor(96) as pool:
                got = list(pool.map(get, range(192)))
        finally:
            httpd.shutdown()
            httpd.server_close()
        self.assertEqual([g for g in got if g != b"ok"], [])


if __name__ == "__main__":
    unittest.main()
