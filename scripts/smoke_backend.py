"""Exercise PDF import and HTTP image resizing in the actual frozen artifact."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path


def probe_pdf() -> bytes:
    # A real text page, generated without importing the dependencies that the
    # artifact is supposed to contain. This catches missing pdfium / Pillow.
    content = b"BT /F1 18 Tf 72 700 Td (EasyRead packaging smoke test.) Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
    ]
    data = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(data)
    data.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets[1:]:
        data.extend(f"{offset:010} 00000 n \n".encode())
    data.extend(f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(data)


def new_parts(url: str) -> None:
    """桌面精靈的頁面和後端、英文語音的元件有沒有一起打包。語音模型要另外下載，這裡只看元件載不載得起來；
    FOLI_VOICE_DIR 指到下載好的資料夾時真的合成一句。"""
    def post(path, body):
        req = urllib.request.Request(url + path, json.dumps(body).encode(), {"Content-Type": "application/json", "X-Token": token})
        with urllib.request.urlopen(req, timeout=60) as response:
            return response.read()
    with urllib.request.urlopen(url + "/api/sprite", timeout=10) as response:
        token = json.loads(response.read())["token"]
    for page in ("/sprite", "/sprite/panel", "/sprite/region", "/web/js/sprite/kelvin.js", "/web/js/sprite/stage.js", "/web/js/sprite/fx.js", "/web/css/lab.css", "/web/css/kelvin.css", "/web/js/sprite/tent.js", "/web/img/sprite-icons.webp"):
        with urllib.request.urlopen(url + page, timeout=10) as response:
            assert response.status == 200 and len(response.read()) > 300, page
    assert json.loads(post("/api/sprite/act", {"op": "say", "text": "converge"}))["kk"] == "kənˋvɝdʒ", "pronunciation dictionary missing"
    voice = json.loads(post("/api/voice", {}))
    assert voice["supported"], "onnxruntime did not load in the packaged backend"
    if voice["ready"]:
        wav = post("/api/voice/say", {"text": "The model converges.", "voice": voice["voice"], "speed": 1})
        assert wav[:4] == b"RIFF" and len(wav) > 30000, "speech synthesis failed"
        print("PASS: speech synthesised in the packaged backend", len(wav) // 1024, "KB")


def selection_module(root: Path) -> None:
    """讀選取文字的元件（selection-hook）有沒有一起打包。它在 package.json 裡是可省略的：Linux 的打包機裝不起來就略過。
    Windows 和 macOS 少了它不會有任何錯誤訊息，只是桌面精靈讀不到選取的字，所以在這裡擋下來。"""
    if sys.platform not in ("win32", "darwin"):
        return
    apps = [*root.glob("dist/electron/win*-unpacked/resources"), *root.glob("dist/electron/mac*/FOLI.app/Contents/Resources")]
    assert apps or not os.environ.get("GITHUB_ACTIONS"), "packaged app not found"
    for app in apps:
        assert list(app.glob(f"app.asar.unpacked/node_modules/selection-hook/prebuilds/{sys.platform}-*/*.node")), f"selection-hook missing in {app}"
        print("PASS: text selection module packaged in", app.relative_to(root).parts[2])


def main():
    root = Path(__file__).resolve().parents[1]
    selection_module(root)
    name = "easyread-backend.exe" if os.name == "nt" else "easyread-backend"
    built = root / "build" / "backend"
    exe = Path(sys.argv[1]) if len(sys.argv) > 1 else (built / "easyread-backend" / name if (built / "easyread-backend").is_dir() else built / name)  # 目錄版優先
    with tempfile.TemporaryDirectory(prefix="easyread-frozen-smoke-") as tmp:
        home = Path(tmp)
        pdf = home / "probe.pdf"
        pdf.write_bytes(probe_pdf())
        env = dict(os.environ, EASYREAD_HOME=str(home), EASYREAD_LIBRARY=str(home / "library"), PYTHONUTF8="1")
        (home / "config.json").write_text(json.dumps({"engine": "none"}), encoding="utf-8")
        if os.environ.get("FOLI_VOICE_DIR"):
            (home / "voice").symlink_to(os.environ["FOLI_VOICE_DIR"], target_is_directory=True)
        imported = subprocess.run([str(exe), "import", str(pdf), "--no-translate"], env=env, capture_output=True, text=True, timeout=120)
        if imported.returncode:
            raise RuntimeError(imported.stderr or imported.stdout)
        ws = next((home / "library").iterdir())
        paper = json.loads((ws / "paper.json").read_text(encoding="utf-8"))
        assert len(paper["meta"]["pages"]) == 1, paper
        text = (ws / "extract" / "page-001.txt").read_text(encoding="utf-8")
        assert "EasyRead packaging smoke test" in text, text
        chars = json.loads((ws / "extract" / "page-001.chars.json").read_text(encoding="utf-8"))
        assert chars, "PDFium did not extract coordinates"
        output = home / "serve.log"
        with output.open("w", encoding="utf-8") as log:
            proc = subprocess.Popen([str(exe), "serve", "--port", "0"], env=env, stdout=log, stderr=log)
            try:
                import re
                url = None
                for _ in range(100):
                    if proc.poll() is not None:
                        raise RuntimeError(output.read_text(encoding="utf-8"))
                    match = re.search(r"EasyRead 已启动：(http://127\.0\.0\.1:\d+)", output.read_text(encoding="utf-8"))
                    if match:
                        url = match[1]
                        break
                    time.sleep(0.1)
                assert url, "frozen service failed to start"
                with urllib.request.urlopen(url, timeout=10) as response:
                    assert b"FOLI" in response.read()  # 外殼頁的標題（產品名）
                new_parts(url)
                rel = paper["meta"]["pages"][0]["img"]
                for width in (1000, 1200, 1400, 1600):
                    with urllib.request.urlopen(f"{url}/p/{ws.name}/{rel}?w={width}", timeout=15) as response:
                        assert response.status == 200
                        data = response.read()
                        # 縮放的那幾張存成 JPEG（2.1.0-tw.13 起）；和原圖差不到 5% 的直接給原圖（WebP）
                        assert data[:3] == b"\xff\xd8\xff" or (data[:4] == b"RIFF" and data[8:12] == b"WEBP"), data[:80]
                    # 612 pt 的頁照 2.4 倍畫出來是 1469 像素寬。小的另外縮一張（Pillow）、大的從 PDF 重新畫一張（pdfium），
                    # 都存在 pages/x<寬>/（2.1.0-tw.19 起；以前是 w<寬>/）；和原圖差不到 5% 的（1400）直接給原圖，不另外做一張幾乎一樣的（2.1.0-tw.9 起）
                    made = any((ws / "pages" / f"{k}{width}" / f"page-001.{ext}").is_file() for k in "xw" for ext in ("jpg", "webp"))
                    if width == 1400:
                        assert not made, "a near-identical copy of the page image was made"
                    else:
                        assert made, "resizing did not run"
            finally:
                if os.name == "nt":  # onefile 在 Windows 上是两层进程，只杀外层的话里层还占着 easyread.log，临时目录删不掉
                    subprocess.run(["taskkill", "/pid", str(proc.pid), "/t", "/f"], capture_output=True)
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
        print("PASS: frozen PDF render, text, character coordinates, Web UI, desktop sprite, speech runtime, page images at 1000/1200 (downscaled), 1400 (original), 1600 (re-rendered)")


if __name__ == "__main__":
    main()
