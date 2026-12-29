"""只回應指名這台的請求：惡意網站把網域改指到 127.0.0.1（DNS rebinding）也讀不到文獻庫。  python -m unittest tests.test_host"""
import http.client
import os
import tempfile
import threading
import unittest

from easyread import launch, server


class HostTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        os.environ["EASYREAD_LIBRARY"] = cls.tmp.name
        cls.app = server.App(server.config.load())
        server.Handler.app = cls.app
        cls.httpd = launch._Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        os.environ.pop("EASYREAD_LIBRARY", None)
        cls.tmp.cleanup()

    def ask(self, host, method="GET", token=""):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.putrequest(method, "/api/notes", skip_host=True)
        c.putheader("Host", host)
        if token:
            c.putheader("X-Token", token)
        c.putheader("Content-Length", "2" if method == "POST" else "0")
        c.endheaders(b"{}" if method == "POST" else None)
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body

    def test_this_computer(self):
        for h in (f"127.0.0.1:{self.port}", f"localhost:{self.port}", f"[::1]:{self.port}", "LOCALHOST"):
            self.assertEqual(self.ask(h)[0], 200, h)

    def test_other_names(self):
        for h in ("evil.example", f"evil.example:{self.port}", "127.0.0.1.evil.example", "localhost.evil.example", "[2001:db8::1]:80"):
            status, body = self.ask(h)
            self.assertEqual(status, 403, h)
            self.assertNotIn(self.app.token.encode(), body)

    def test_writing_needs_both(self):
        self.assertEqual(self.ask("evil.example", "POST", self.app.token)[0], 403)
        self.assertNotEqual(self.ask(f"127.0.0.1:{self.port}", "POST", self.app.token)[0], 403)


if __name__ == "__main__":
    unittest.main()
