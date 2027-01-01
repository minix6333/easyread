# 英文語音用到的東西

- `lexicon.json.gz`：發音字典，整理自 [misaki](https://github.com/hexgrad/misaki) 的 `us_gold.json`、`us_silver.json`（Apache License 2.0）。這裡合成一份、拿掉空的條目，內容沒有改。
- `vocab.json`：音標和編號的對照，來自 [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)（Apache License 2.0）。
- 語音模型和聲音檔不在這個程式庫裡：第一次使用時，讀者按下載，從 [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)（Apache License 2.0）抓固定的版本並核對雜湊值。
- 執行模型用 [ONNX Runtime](https://github.com/microsoft/onnxruntime)（MIT License）。

Apache License 2.0 全文：https://www.apache.org/licenses/LICENSE-2.0
