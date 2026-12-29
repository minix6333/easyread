// 開發用：產生 css/accent.css（強調色）。  node scripts/gen_accent.cjs
//   一個強調色＝三個漸層停點 a b c＋文字用的顏色 t＋漸層上面的字 i，淺色深色各一組。漸層上的字、文字在紙上的對比都要 4.5 以上，不夠就不寫檔。
const fs = require("fs"), path = require("path");
const PICK = {   // 設定裡挑得到的；前面幾個用舊的代號（prefs 裡存的），舊版也認得
  blue: ["#4a35ff #0a5cff #0077b3 #0b55f0 #fff", "#7a86ff #38b4ff #80f5e4 #66c8ff #06101c"],          // 電光
  teal: ["#5ff0dc #2fc2e6 #7d9dff #006d88 #04141a", "#7dfbe6 #2cc4e0 #5b8dff #58d3e8 #04141a"],          // 深海
  green: ["#8df3c4 #38d79c #35c4c0 #007358 #04150f", "#a4f7cf #3fdca0 #22b5b0 #5fe3b0 #04150f"],         // 翡翠
  orange: ["#ffbd45 #ff7a42 #ff5c80 #bd340d #1f0a04", "#ffc24a #ff7a45 #ff4d7a #ff9163 #1f0a04"],        // 熔岩
  pink: ["#d81468 #b81ea8 #7a34f5 #c9166a #fff", "#ff7aa8 #ff5fd0 #b07bff #ff86bf #1d0616"],          // 霓虹
  red: ["#ffb79a #ff8073 #ee74ab #c22f45 #1f0b0b", "#ffc3a6 #ff8276 #ee6fa8 #ff9c90 #1f0b0b"],           // 珊瑚
  graphite: ["#565c68 #2a2d35 #636a78 #32363f #fff", "#ffffff #c3c9d4 #8b93a3 #dfe3ea #101216"],      // 鉻
  acid: ["#e2ff52 #b4f03e #5fe0a2 #3b7600 #0d1400", "#e6ff4f #a6f23c #3fe0a0 #c3f53c #0d1400"],       // 酸綠
  gold: ["#ffe9a8 #f3bf58 #e59f4a #855200 #1c1202", "#fff0b8 #f4bf58 #d98a3a #f2c877 #1c1202"],       // 液金
  ice: ["#e4f5ff #abdcff #93b2ff #1866ab #0a121c", "#ffffff #b9e2ff #8fb0ff #b7dcff #0a121c"],           // 冰川
  iris: ["#c92570 #7a3df0 #0b6fc0 #6a38dc #fff", "#ff8fc4 #a79bff #6fe6ff #c9b2ff #120d1f"],          // 虹彩
  uv: ["#8a22e8 #5a26f0 #2340e0 #6524e2 #fff", "#e08cff #9f7bff #6f8bff #bd97ff #120822"],            // 紫外
};
const SCENE = {  // 每一款流體底圖自己的
  metal: PICK.blue, silk: PICK.uv, spectrum: PICK.iris, dots: PICK.acid, ember: PICK.orange, caustic: PICK.teal, dawn: PICK.red, rays: PICK.ice,
  aurora: ["#93f1c6 #45d8c8 #83a8ff #006e5c #04150f", "#a4f7cf #45dcc4 #6f9bff #6fe6c6 #04150f"],
  reed: ["#2746ff #7a2ff0 #c71c57 #bd2058 #fff", "#8a9dff #c08cff #ff8fa6 #ffa6b6 #0d0b1c"],
  pearl: ["#bd3c79 #953bbb #4a63c9 #9a3681 #fff", "#ffc2d4 #dfb0ff #a5d4ff #f0b9e6 #1a0f1a"],
  ink: ["#43506a #1f2633 #56657f #2f4460 #fff", "#f5f1e8 #c3d0e0 #8a9cb8 #cbd8e8 #0e1116"],
  threads: ["#2f4bff #0067d6 #00787f #0a5fc4 #fff", "#6f96ff #3cc4ff #8effd8 #7fd0ff #06101c"],
  contour: ["#cdf08f #74da93 #43c4b4 #266c43 #07160d", "#d6f7a8 #7fe3a0 #3fc5b4 #9ce2b2 #07160d"],
};
const lin = (v) => ((v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), rgb = (h) => { h = h.slice(1); return h.length === 3 ? [...h].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lum = (h) => { const [r, g, b] = rgb(h).map(lin); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const flux = fs.readFileSync(path.join(__dirname, "../easyread/web/css/flux.css"), "utf8"), bad = [];
function papers(scene, dark) {  // 這款底圖的紙、材質、畫布
  const re = new RegExp((dark ? '\\[data-theme="dark"\\]' : "(?:^|\\n)") + '\\[data-skin="flux-' + scene + '"\\][^{]*\\{([^}]*)'), m = re.exec(flux); if (!m) throw new Error("flux.css 沒有 " + scene);
  return ["sheet", "mat", "canvas"].map((k) => new RegExp("--sk-" + k + ": (#[0-9A-Fa-f]{6})").exec(m[1])[1]);
}
function rule(name, v, sheets) {
  const [a, b, c, t, i] = v.split(" ");
  for (const x of [a, b, c]) if (ratio(x, i) < 4.5) bad.push(name + "：漸層 " + x + " 上的字只有 " + ratio(x, i).toFixed(2));
  for (const p of sheets) if (ratio(t, p) < 4.5) bad.push(name + "：文字 " + t + " 在 " + p + " 上只有 " + ratio(t, p).toFixed(2));
  return [a, b, c, t, i];
}
const L0 = ["#ffffff", "#e7e9ee", "#eff1f5"], D0 = ["#141519", "#1b1d23"], out = [];
for (const [k, [l, d]] of Object.entries(SCENE)) for (const [v, dark] of [[l, false], [d, true]]) {
  const [a, b, c, t, i] = rule(k + (dark ? " 深" : " 淺"), v, papers(k, dark)), s = '[data-skin="flux-' + k + '"]';
  out.push((dark ? '[data-theme="dark"]' + s + ', [data-theme="dark"] ' + s + ", .sk-scope" + s + '[data-mode="dark"]' : s) + " { --sk-a: " + a + "; --sk-b: " + b + "; --sk-c: " + c + "; --sk-accent: " + t + "; --sk-i: " + i + "; }");
}
const picks = [];
for (const [k, [l, d]] of Object.entries(PICK)) for (const [v, dark] of [[l, false], [d, true]]) {
  const [a, b, c, t, i] = rule(k + (dark ? " 深" : " 淺"), v, dark ? D0 : L0);
  picks.push('html[data-accent="' + k + '"]' + (dark ? '[data-theme="dark"]' : "") + ", " + (dark ? '[data-theme="dark"] ' : "") + '.ac-s[data-accent-pick="' + k + '"] { --acc-a: ' + a + "; --acc-b: " + b + "; --acc-c: " + c + "; --accent: " + t + "; --accent-ink: " + i + "; }");
}
if (bad.length) { console.error("對比不夠，沒有寫檔：\n" + bad.join("\n")); process.exit(1); }
fs.writeFileSync(path.join(__dirname, "../easyread/web/css/accent.css"), `/* 這個檔是 scripts/gen_accent.cjs 產生的，不要手改。
   FOLI · 強調色：一個顏色是三個停點的漸層（--acc-a、b、c），像會流動的液體；--accent 是同一個顏色、拿來寫字和畫線的；--accent-ink 是漸層上面的字。
   面用 --accent-fill，發光用 --accent-glow，圖示選起來用 --ic（SVG 漸層 #icg，util.js 放進每一頁）。
   底圖各有自己的（SCENE）；設定裡另外挑了就用挑的（data-accent）；原本的主題、自訂的色調從它的 --accent 推出來。這個檔排在每一頁最後。 */
${out.join("\n")}

:root, :root[data-theme="dark"], .sk-scope {
  --acc-a: var(--sk-a, oklch(from var(--accent) l c calc(h - 26))); --acc-b: var(--sk-b, var(--accent)); --acc-c: var(--sk-c, oklch(from var(--accent) l c calc(h + 30)));
  --accent-fill: linear-gradient(118deg, var(--acc-a), var(--acc-b) 52%, var(--acc-c)); --accent-line: linear-gradient(90deg, var(--acc-a), var(--acc-b) 50%, var(--acc-c));
  --accent-glow: color-mix(in srgb, var(--acc-b) 46%, transparent); --on-accent: var(--accent-ink); --ic: url(#icg); --ring: var(--accent);
  --ia: var(--acc-a); --ib: var(--acc-b); --id: var(--acc-c);
}
:root[data-skin^="flux-"][data-skin][data-skin]:not([data-accent]), .sk-scope[data-skin^="flux-"] { --accent-ink: var(--sk-i); }
/* 微調底圖的顏色：強調色跟著轉（looks.css 轉 --accent，這裡轉漸層） */
:root[data-tune][data-skin^="flux-"]:not([data-accent]) { --acc-a: oklch(from var(--sk-a) l calc(c * var(--acc-s, 1)) calc(h + var(--acc-h, 0))); --acc-b: oklch(from var(--sk-b) l calc(c * var(--acc-s, 1)) calc(h + var(--acc-h, 0))); --acc-c: oklch(from var(--sk-c) l calc(c * var(--acc-s, 1)) calc(h + var(--acc-h, 0))); }
${picks.join("\n")}
/* 圖示：淺色底上亮的漸層看不清楚，改用寫字的那個顏色推出來 */
:root[data-theme="light"], .sk-scope[data-mode="light"] { --ia: oklch(from var(--accent) l c calc(h - 24)); --ib: var(--accent); --id: oklch(from var(--accent) l c calc(h + 28)); }
/* 選字、游標也用同一個顏色 */
:root ::selection, :root[data-theme="dark"] ::selection { background: color-mix(in srgb, var(--acc-b) 34%, transparent); }
:is(input, textarea, [contenteditable]) { caret-color: var(--accent); }
`);
console.log("accent.css：底圖 " + Object.keys(SCENE).length + " 款、可以挑的 " + Object.keys(PICK).length + " 個，對比都過");
