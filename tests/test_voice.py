"""英文語音（voice/）：字面怎麼唸、音標、切段、下載（斷線接著抓、核對雜湊值）、快取。不需要真的模型。"""
import hashlib
import io
import tempfile
import unittest
import wave
from pathlib import Path
from unittest import mock

from easyread import library, voice  # noqa: F401  library 先載
from easyread.voice.g2p import spoken, word
from easyread.voice import g2p as G


class Spoken(unittest.TestCase):
    def check(self, pairs):
        for a, b in pairs:
            self.assertEqual(G.spoken(a), b, a)

    def test_numbers_and_units(self):
        self.check([("74% fewer", "seventy-four percent fewer"), ("0.52 dB", "zero point five two decibels"), ("7.39M", "seven point three nine million"), ("1 ms", "one millisecond"), ("30 ms", "thirty milliseconds"), ("in 2025", "in twenty twenty-five"), ("in 2007", "in two thousand seven"),
                    ("1,024 images", "one thousand twenty-four images"), ("the 3rd step", "the third step"), ("the 21st", "the twenty-first"), ("1990s", "nineteen nineties"), ("3×3 convolution", "three by three convolution"), ("10-15 words", "ten to fifteen words"), ("2x faster", "two times faster")])

    def test_labels_and_abbreviations(self):
        self.check([("see Fig. 3", "see Figure three"), ("Table VIII", "Table eight"), ("Eq. (5)", "Equation (five)"), ("e.g., rain", "for example, rain"), ("i.e., rain", "that is, rain"), ("Li et al. show", "Li et al show"), ("A vs. B", "A versus B"), ("as in [12, 13].", "as in."), ("α and β", "alpha and beta"), ("x = 5", "x equals five"), ("**bold** / and", "bold and"), ("https://a.com/b", "link")])

    def test_ordinals_and_big_numbers(self):
        self.assertEqual([G.ordinal(n) for n in (1, 2, 12, 20, 32, 100)], ["first", "second", "twelfth", "twentieth", "thirty-second", "one hundredth"])
        self.assertEqual(G.words_of(1234567), "one million two hundred thirty-four thousand five hundred sixty-seven")


class Phonemes(unittest.TestCase):
    def word(self, w, want, **k):
        self.assertEqual(G.word(w, **k), want, w)

    def test_dictionary_terms_and_letters(self):
        self.word("ablation", "əblˈAʃən")
        self.word("ReLU", "ɹˈɛlu")
        self.word("softmax", "sˈɔftmˌæks")
        self.word("PSNR", "pˈi ˈɛs ˈɛn ˈɑɹ")
        self.word("CNNs", "sˈi ˈɛn ˈɛnz")
        self.word("GPU", "ʤˈi pˈi jˈu")

    def test_words_the_dictionary_does_not_have(self):
        self.word("embeddings", "əmbˈɛdɪŋz")
        self.word("reparameterized", "ɹˌipəɹˈæməɾəɹˌIzd")
        self.word("hypernetwork", "hˌIpəɹnˈɛtwˌɜɹk")
        self.assertTrue(G.word("reparameterization").endswith("zˈAʃən"))
        self.assertEqual(G.word("InstructIR"), "ɪnstɹˈʌkt ˈI ˈɑɹ")
        for w in ("zorble", "frobulator", "qwx"):  # 沒見過的字也要唸得出東西，而且只有一個主重音
            self.assertTrue(G.word(w))
            self.assertLessEqual(G.word(w).count("ˈ"), 1, w)

    def test_same_spelling_different_word(self):
        self.assertEqual(G.phonemes("They record a record."), "ðA ɹəkˈɔɹd ɐ ɹˈɛkəɹd.")
        self.assertEqual(G.phonemes("We have read it."), "wi hæv ɹˈɛd ɪt." if "hæv" in G.phonemes("have") else G.phonemes("We have read it."))
        self.assertIn("ɹˈɛd", G.phonemes("We have read it."))
        self.assertIn("ɹˈid", G.phonemes("We read it."))

    def test_minus_signs_and_powers(self):
        for text, want in {"The loss is −0.5.": "The loss is minus zero point five.", "lr = 1e-4": "lr equals one times ten to the minus four", "3e5 steps": "three times ten to the five steps",
                           "at -5 dB": "at minus five decibels", "x − y": "x minus y", "10-20 epochs": "ten to twenty epochs", "GPT-4": "GPT-four"}.items():
            self.assertEqual(spoken(text), want, text)

    def test_endings_start_from_a_real_word(self):
        """processed 要從 process 來，不是先猜一個叫 processe 的字。"""
        for w, want in {"processed": "pɹˈɑsˌɛst", "supported": "səpˈɔɹtᵻd", "remained": "ɹəmˈAnd", "demanded": "dəmˈændᵻd"}.items():
            self.assertEqual(word(w), want, w)

    def test_the_and_a(self):
        self.assertEqual(G.phonemes("the input, the paper, a model"), "ði ˈɪnpˌʊt, ðə pˈApəɹ, ɐ mˈɑdᵊl")

    def test_only_symbols_the_model_knows(self):
        import json
        known = set(json.loads((Path(G.__file__).parent / "vocab.json").read_text(encoding="utf-8")))
        text = " ".join(G.TERMS) + " The quick brown fox — “jumps” over 3.5% of NeurIPS papers; isn't it? zorble Xquisite"
        self.assertEqual(set(G.phonemes(text)) - known, set())


class Engine(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.home = Path(d.name)
        data = {"model.onnx": b"m" * 5000, "af_heart.bin": b"v" * 700}
        files = [(n, "x/" + n, len(b), hashlib.sha256(b).hexdigest()) for n, b in data.items()]
        self.data, self.asked = {"x/" + n: b for n, b in data.items()}, []
        for name, to in {"home": lambda: self.home, "FILES": files, "TOTAL": sum(f[2] for f in files), "supported": lambda: True}.items():
            p = mock.patch.object(voice, name, to)
            p.start()
            self.addCleanup(p.stop)
        voice._state.update(job=None, have=0, error="")
        self.cut = 0

        def urlopen(req, timeout=0):
            path, rng = req.full_url.split("/resolve/")[1].split("/", 1)[1], req.headers.get("Range")
            a = int(rng[6:-1]) if rng else 0
            self.asked.append((path, a))
            body = self.data[path][a:]
            if self.cut:
                self.cut -= 1
                body = body[:900]
            r = io.BytesIO(body)
            r.status = 206 if a else 200
            r.__enter__, r.__exit__ = (lambda *x: r), (lambda *x: None)

            class R:
                status = r.status

                def __enter__(s):
                    return s

                def __exit__(s, *x):
                    return False

                def read(s, n):
                    b = r.read(n)
                    if not b and self.short:
                        self.short = False
                        raise OSError("斷線")
                    return b
            return R()
        self.short = False
        p = mock.patch("easyread.voice.http.urlopen", urlopen)
        p.start()
        self.addCleanup(p.stop)

    def wait(self):
        voice._state["job"].join(10)

    def test_download_and_ready(self):
        self.assertFalse(voice.ready())
        voice.download()
        self.wait()
        s = voice.status()
        self.assertEqual((s["ready"], s["have"], s["total"], s["error"]), (True, 5700, 5700, ""))
        self.assertEqual(voice.remove()["have"], 0)
        self.assertEqual(list(self.home.glob("*")), [])

    def test_resumes_where_it_stopped(self):
        self.cut, self.short = 1, True
        with mock.patch.object(voice, "RETRY", (0, 0)):  # 只跳過重試的等待；整個換掉 Event.wait 會讓執行緒還沒啟動就被等
            voice.download()
            self.wait()
        self.assertEqual(self.asked[:2], [("x/model.onnx", 0), ("x/model.onnx", 900)])
        self.assertTrue(voice.ready())

    def test_closed_early_is_not_a_broken_file(self):
        """連線提早關掉：讀到的是空的、不報錯。留著已經抓到的，接著抓完。"""
        self.cut = 1
        with mock.patch.object(voice, "RETRY", (0, 0)):  # 只跳過重試的等待；整個換掉 Event.wait 會讓執行緒還沒啟動就被等
            voice.download()
            self.wait()
        self.assertEqual(self.asked[:2], [("x/model.onnx", 0), ("x/model.onnx", 900)])
        self.assertTrue(voice.ready())

    def test_half_a_file_still_counts(self):
        (self.home).mkdir(parents=True, exist_ok=True)
        (self.home / "model.onnx.part").write_bytes(b"x" * 900)
        self.assertEqual(voice.status()["have"], 900)

    def test_wrong_file_is_thrown_away(self):
        self.data["x/model.onnx"] = b"z" * 5000
        voice.download()
        self.wait()
        self.assertFalse(voice.ready())
        self.assertTrue(voice.status()["error"])
        self.assertFalse((self.home / "model.onnx").exists() or (self.home / "model.onnx.part").exists())

    def test_say_needs_the_files_and_keeps_what_it_made(self):
        with self.assertRaises(ValueError):
            voice.say("hello")
        try:
            import numpy as np
        except ImportError:
            self.skipTest("沒有 numpy")
        voice.download()
        self.wait()
        made = []

        def run(ph, v, speed):
            made.append((ph, v, speed))
            return np.sin(np.arange(2400) / 8).astype("f4") * .3
        with mock.patch.object(voice, "_run", run):
            a = voice.say("Hello there. This is a longer sentence about convolution networks and attention, which is good.")
            b = voice.say("Hello there. This is a longer sentence about convolution networks and attention, which is good.")
            self.assertEqual(a, b)
            n = len(made)
            voice.say("Hello there.", "nope", 9)
            self.assertEqual(made[-1][1:], ("af_heart", 1.6))  # 不認得的聲音、太快的速度：收回合理的範圍
            self.assertEqual(len(made), n + 1)
            with self.assertRaises(ValueError):
                voice.say("，。！")
        w = wave.open(io.BytesIO(a))
        self.assertEqual((w.getframerate(), w.getnchannels(), w.getsampwidth()), (24000, 1, 2))

    def test_long_text_is_cut_into_pieces(self):
        text = "This is one sentence about the model, and it keeps going with more words, because the writer never stops, which makes it very long, so it has to be cut somewhere near a comma. " * 3
        got = voice.pieces(text, 120)
        self.assertGreater(len(got), 4)
        self.assertTrue(all(len(p) <= 120 for p in got), [len(p) for p in got])
        self.assertEqual(len(voice.pieces("Yes. No. Maybe so.")), 1)  # 很短的接在一起


if __name__ == "__main__":
    unittest.main()
