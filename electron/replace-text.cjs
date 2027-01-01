// 桌面精靈的「取代原文」：把前面那個程式選取的字換成 text。
// 放進剪貼簿 → 送一次「貼上」→ 等它貼完 → 剪貼簿原本的內容放回去。整段交給外面的小幫手做：
// Electron 的剪貼簿只備份得了文字和圖，使用者如果剛複製了檔案，放回去就變成檔名。
// - macOS：自己的小幫手（native/winhelper.swift --replace，文字從 stdin 進去），每一項、每一種格式都備份
// - Windows：系統內建的 PowerShell，同樣每一種格式都備份
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$text = (New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)).ReadToEnd()
$board = [System.Windows.Forms.Clipboard]
$keep = $null
try {
  $now = $board::GetDataObject()
  if ($now) {
    foreach ($f in $now.GetFormats($false)) {
      try { $v = $now.GetData($f, $false); if ($null -ne $v) { if ($null -eq $keep) { $keep = New-Object System.Windows.Forms.DataObject }; $keep.SetData($f, $false, $v) } } catch { }
    }
  }
} catch { }
$board::SetText($text)
[System.Windows.Forms.SendKeys]::SendWait('^v')
Start-Sleep -Milliseconds 600
try { if ($board::GetText() -ceq $text) { if ($keep) { $board::SetDataObject($keep, $true, 5, 60) } else { $board::Clear() } } } catch { }
`;

/* 給 Windows 的那一段：-EncodedCommand 收 UTF-16 的 base64，不用管引號怎麼跳脫 */
const windowsArgs = () => ["-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")];

function replaceText(text, { execFile, helper, platform = process.platform }) {
  return new Promise((done) => {
    const win = platform === "win32", [cmd, args] = win ? ["powershell.exe", windowsArgs()] : [helper, ["--replace"]];
    if (!win && platform !== "darwin") return void done(false);
    let child = null;
    try { child = execFile(cmd, args, { windowsHide: true, timeout: 9000 }, (err) => done(!err)); } catch (_) { return void done(false); }
    if (!child || !child.stdin) return;
    child.stdin.on("error", () => 0);
    child.stdin.end(win ? String(text).replace(/\r?\n/g, "\r\n") : String(text), "utf8");
  });
}
module.exports = { replaceText, windowsArgs, SCRIPT };
