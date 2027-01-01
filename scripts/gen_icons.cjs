// 開發用：產生介面的圖示。  node scripts/gen_icons.cjs [--sheet 檔案.html]
//   來源是 Solar（480 Design，CC BY 4.0）；它沒有的幾個（字級 H1–H3、Σ、斜線這種）用 Lucide（ISC）。兩個都只在開發時需要，產生的檔案進版本庫。
//   每個圖示兩層：線條（.o）和雙色的實心（.f）。平常看到線條；滑過去、選起來的時候實心像液體一樣灌上來（css/icons.css）。
//   寫到兩個地方：util.js 裡面標好的那一段（最早就要用到的）、icons-extra.js（其他的，加上「l-」開頭給使用者挑的那一批）。
// 要加圖示：在下面的清單加名字，重跑這支。值是 Solar 的名字；「lucide:名字」用 Lucide 的。
// PICK 是給使用者挑的（資料夾、筆記的圖示），左邊的名字存進 note.json／prefs，不能改；右邊換成別的圖沒關係。
const fs = require("fs"), path = require("path"), { optimize } = require("svgo");
const ROOT = path.join(__dirname, ".."), LU = path.join(ROOT, "node_modules/lucide-static/icons"), solar = require("@iconify-json/solar/icons.json");

const BASE = {
  menu: "hamburger-menu", back: "alt-arrow-left", next: "alt-arrow-right", search: "magnifier", plus: "add", gear: "settings", star: "star", note: "sticker-square", notebook: "notebook", edit: "pen-2", en: "translate",
  page: "document", redo: "restart", copy: "copy", trash: "trash-bin-trash", pdf: "file-text", book: "book-2", panel: "columns-2", sidebar: "panel-left", sort: "sort-vertical", panelright: "panel-right", strike: "text-cross", code: "code",
  grid: "widget", upload: "upload-minimalistic", x: "close", folder: "folder-2", cloud: "cloud", marker: "highlighter", chevron: "alt-arrow-down", arrowUp: "arrow-up", stop: "stop", underline: "text-underline", more: "menu-dots",
  download: "download-minimalistic", log: "list-unordered-minimalistic", list: "list-check-minimalistic", check: "check", tag: "tag", pin: "pin", link: "link", sparkle: "stars-minimalistic", bot: "bot", question: "chat-round-question-mark",
  zoomIn: "magnifier-zoom-in", zoomOut: "magnifier-zoom-out", sun: "sun-2", moon: "moon", info: "info-circle", bulb: "lightbulb-minimalistic", region: "scanner", image: "gallery", textT: "text", type: "lucide:a-large-small", alert: "danger-triangle",
  help: "question-circle", follow: "transfer-horizontal", message: "chat-round-line", clip: "paperclip", template: "list-plus-minimalistic", bold: "text-bold", italic: "text-italic", bigger: "text-heading", sigma: "lucide:sigma", undo: "undo-left-round",
  popout: "square-arrow-right-up", dock: "panel-right-open", clock: "clock-circle", read: "book-check", cursor: "text-field-focus", quote: "quote",
};
const UI = {
  grip: "grip-vertical", h1: "lucide:heading-1", h2: "lucide:heading-2", h3: "lucide:heading-3", bullets: "list-unordered-minimalistic", numbers: "list-ordered-minimalistic", todo: "checklist-minimalistic",
  toggle: "chevrons-up-down", caret: "play", callout: "chat-square-quote", table: "table", codeblock: "code-square", formula: "variable-square", divider: "minus", minus: "minus", browser: "window-frame", home: "home-2", sheets: "notes", sprite: "own:sprite", send: "plain", wifioff: "wi-fi-off",
  flow: "workflow", up: "arrow-up", down: "arrow-down", top: "arrow-up-to-line", bottom: "arrow-down-to-line", cut: "scissors", duplicate: "copy-plus",
  newdoc: "document-add", indent: "list-indent-increase", outdent: "list-indent-decrease", pilcrow: "paragraph", highlighter: "highlighter", outline: "list-down-minimalistic",
  exportfile: "file-download", movefolder: "move-to-folder", palette: "palette-2", rename: "text-field-focus", wand: "magic-stick-3", smile: "smile-circle",
  starfill: "star", heart: "heart", calendar: "calendar-minimalistic", hash: "hashtag", layout: "panels-top-left", wide: "move-horizontal", fonts: "text", focus: "square-dashed", box: "rectangle", eye: "eye", filter: "filter", undo2: "undo-left-round", restore: "archive-up-minimalistic", inbox: "inbox",
  folderopen: "folder-open", folderplus: "add-folder", notes: "notebook-minimalistic", doc: "document-text", insert: "paragraph-spacing", textsize: "lucide:a-large-small",
  emphasis: "text-square", caption: "subtitles", check2: "check-circle", circle: "circle", history: "history", words: "text-selection", map: "map-point", globe: "global", linkout: "square-arrow-right-up", websearch: "magnifier-check",
  langs: "translate", cols2: "columns-2", sticky: "sticker-square", unread: "circle-dashed", reading: "circle-dot", chats: "dialog", layers: "layers", summary: "notes-minimalistic", brief: "text-align-left", gauge: "speedometer-middle", origtext: "book-bookmark", notepen: "pen-new-square",
  scope: "text-selection", circleask: "own:circleask", mark: "bookmark", markadd: "bookmark-plus", markon: "bookmark-check", pip: "pip", pinoff: "pin-off", chatplus: "chat-round-plus",
  pen: "pen", eraser: "eraser", shapes: "ruler-cross-pen", line: "lucide:slash", arrow2: "arrow-right-up", tri: "lucide:triangle", stamp: "verified-check", redo2: "undo-right-round", lasso: "lucide:lasso-select",
  present: "presentation-graph", play: "play", pause: "pause", sback: "skip-previous", sfwd: "skip-next", back10: "rewind-10-seconds-back", fwd10: "rewind-10-seconds-forward", stopc: "stop-circle", timer: "stopwatch", spot: "flashlight-on", pointer: "cursor",
  wall: "widget-2", rulerline: "scanner-2", speak: "soundwave", volume: "volume-loud", mic: "microphone-3", micoff: "microphone-3-off", expand: "full-screen", shrink: "quit-full-screen", captions: "subtitles",
  mind: "structure", guide: "signpost-2", gallery: "gallery-wide", tools: "widget-add", qmark: "question-circle", alertc: "danger-circle", checks: "list-check", braincircuit: "brain", compare: "mirror-left", split: "branching-paths-up",
  cols3: "columns-3", cols4: "columns-4", alignl: "text-align-left", alignc: "text-align-center", alignr: "text-align-right", crop: "crop-minimalistic", rotate: "rotate-clockwise", imgplus: "gallery-add", imgup: "gallery-edit", pages2: "file-stack", rows: "rows-3", print: "printer-minimalistic", hand: "hand",
  trend: "graph-up", kanban: "kanban", timeline: "chart-gantt", sliders: "tuning-2", bell: "bell", fire: "fire", days: "calendar", clock: "clock-circle", backlink: "link-round-angle",
  swap: "transfer-horizontal", cards: "posts-carousel-horizontal", chart: "chart-2", stackbar: "chart", hbar: "lucide:chart-bar", linechart: "graph-new", areachart: "chart-area", pie: "pie-chart-2", scatter: "chart-scatter",
  sortv: "sort-vertical", shuffle: "shuffle", progress: "speedometer-max", draw: "paint-brush", pages: "documents-minimalistic", pagebreak: "separator-horizontal", graph: "share-circle", target: "target", typewriter: "keyboard", lock: "lock-keyhole-minimalistic", unlock: "lock-keyhole-minimalistic-unlocked", eyeoff: "eye-closed",
  word: "file-type", sheet: "sheet", html: "file-code", share: "export", diamond: "lucide:diamond", oval: "ellipse", front: "layer-arrow-up", backz: "layer-arrow-down", gridlines: "grid-3x3", diff: "git-diff", camera: "camera", foldall: "chevrons-down-up", unfoldall: "chevrons-up-down",
  template: "widget-4", tagi: "tag", at: "mention-circle", percent: "percent", archive: "archive-minimalistic", fit: "maximize-square-minimalistic", dots9: "grip", linkbox: "square-share-line", listplus: "list-plus", merge: "git-merge", footer: "panel-bottom", spline: "lucide:spline", connector: "routing-2", radar: "radar-2", metro: "routing-3", xray: "scanner", talk: "own:talk", idea: "lightbulb-bolt", dna2: "dna",
  contrast: "contrast", droplets: "waterdrops", blend: "blend", sparkle1: "star-shine", caseaa: "lucide:case-sensitive", ruler: "ruler", waves: "lucide:waves",
};
/* 自己畫的（兩套裡都沒有的）：[線條, 實心] */
const OWN = {
  // 桌面精靈（自己畫的圓底燒瓶）
  sprite: ['<path d="M9.5 3h5M10.25 3v5.1a7 7 0 1 0 3.5 0V3"/><path d="M5.3 13.6c2.200-1.300 4.400 1.300 6.700 0s4.500-1.300 6.700 0"/><path d="M9.700 16.600h.01M14.300 16.600h.01"/>', '<path opacity=".5" d="M9.500 2.250a.75.75 0 0 0 0 1.500v3.900a7.750 7.750 0 1 0 5 0v-3.900a.75.75 0 0 0 0-1.500z"/><path d="M4.300 14.200c2.500-1.700 5 1.100 7.700 0s5.200-1.700 7.700 0A7.750 7.750 0 0 1 4.300 14.200Z"/>'],
  talk: ['<path d="M4 10c0-3.770 0-5.660 1.170-6.830S8.230 2 12 2s5.660 0 6.830 1.170S20 6.230 20 10v4c0 3.770 0 5.660-1.170 6.830S15.770 22 12 22s-5.660 0-6.830-1.170S4 17.770 4 14z"/><path d="M8 10.500v3"/><path d="M12 7.500v9"/><path d="M16 9.500v5"/>', '<path opacity=".5" d="M4 10c0-3.770 0-5.660 1.170-6.830S8.230 2 12 2s5.660 0 6.830 1.170S20 6.230 20 10v4c0 3.770 0 5.660-1.170 6.830S15.770 22 12 22s-5.660 0-6.830-1.170S4 17.770 4 14z"/><path d="M8.750 10.500a.75.75 0 0 0-1.500 0v3a.75.75 0 0 0 1.500 0zM12.750 7.500a.75.75 0 0 0-1.500 0v9a.75.75 0 0 0 1.500 0zM16.750 9.500a.75.75 0 0 0-1.500 0v5a.75.75 0 0 0 1.500 0z"/>'],
  circleask: ['<path d="M20.4 11.4c0 3.700-3.900 6.500-8.600 6.500S3 15 3 11s3.900-7.200 8.700-7.200c1.300 0 2.500.2 3.600.6"/><path d="M8.200 17.400c-1.700.9-2.500 2-1.900 3.100"/><path class="d" d="m19 1.900.95 2.650 2.650.95-2.650.95L19 9.100l-.95-2.650-2.650-.95 2.650-.95z"/>', '<path opacity=".5" d="M11.700 3.800C6.900 3.800 3 7 3 11s4.100 6.900 8.800 6.900 8.600-2.800 8.600-6.500c0-1.200-.3-2.300-.9-3.300L19 9.600l-1.500-3.900-3.200-1.200c-.8-.4-1.700-.7-2.600-.7"/><path d="m19 1.900.95 2.650 2.650.95-2.650.95L19 9.100l-.95-2.650-2.650-.95 2.650-.95z"/>'],
};
const PICK = [
  ["study", { "graduation-cap": "square-academic-cap", "book-open": "book-2", library: "library", "notebook-pen": "pen-new-square", "pen-line": "pen-2", pencil: "pen", highlighter: "highlighter", bookmark: "bookmark", school: "buildings", presentation: "presentation-graph", languages: "translate", quote: "quote", feather: "feather", scroll: "notes-minimalistic", newspaper: "feed", "file-text": "document-text" }],
  ["research", { "flask-conical": "test-tube-minimalistic", atom: "atom", brain: "brain", microscope: "microscope", dna: "dna", "test-tube": "test-tube", telescope: "telescope", orbit: "planet-3", sigma: "lucide:sigma", pi: "lucide:pi", calculator: "calculator", "chart-line": "graph-new", "chart-column": "chart-2", "chart-pie": "pie-chart-2", radar: "radar", ruler: "ruler" }],
  ["computer", { code: "code", terminal: "programming", cpu: "cpu", database: "database", server: "server", network: "structure", "git-branch": "git-branch", binary: "code-scan", bot: "bot", bug: "bug", boxes: "box", layers: "layers", puzzle: "puzzle", workflow: "workflow", cloud: "cloud", wifi: "wi-fi" }],
  ["ideas", { sparkles: "stars-minimalistic", lightbulb: "lightbulb-minimalistic", target: "target", rocket: "rocket", zap: "bolt", flame: "fire", star: "star", heart: "heart", flag: "flag", trophy: "cup-star", crown: "crown", gem: "diamond", compass: "compass", key: "key-minimalistic", shield: "shield", lock: "lock-keyhole-minimalistic" }],
  ["life", { home: "home-2", coffee: "cup-hot", music: "music-note-2", camera: "camera", film: "clapperboard", image: "gallery", palette: "palette-2", brush: "paint-brush", "gamepad-2": "gamepad", "dice-5": "dice", plane: "plane", car: "car", bike: "bicycle", "shopping-bag": "bag", wallet: "wallet", gift: "gift" }],
  ["work", { briefcase: "case", "building-2": "buildings-2", landmark: "bank", users: "users-group-rounded", user: "user", "message-circle": "chat-round-line", mail: "letter", calendar: "calendar-minimalistic", clock: "clock-circle", "alarm-clock": "alarm", inbox: "inbox", archive: "archive-minimalistic", tag: "tag", paperclip: "paperclip", link: "link", wrench: "wrench" }],
  ["nature", { sun: "sun-2", moon: "moon", leaf: "leaf", "tree-pine": "tree", "flower-2": "flower", mountain: "mountains", waves: "water", globe: "global", earth: "earth", map: "map", cat: "cat", dog: "dog", bird: "bird", fish: "fish", smile: "smile-circle", ghost: "ghost-smile" }],
];

const raw = (n) => { let i = solar.icons[n]; for (let k = 0; !i && k < 4; k++) { const a = (solar.aliases || {})[n]; if (!a) break; n = a.parent; i = solar.icons[n]; } return i ? i.body : ""; };
const tidy = (body) => /<svg[^>]*>([\s\S]*)<\/svg>/.exec(optimize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + body + "</svg>", { floatPrecision: 2, plugins: [{ name: "preset-default", params: { overrides: { removeUnknownsAndDefaults: false, mergePaths: false } } }] }).data)[1];
/* 線條那一層：粗細、端點、顏色都交給 CSS；裡面實心的小點自己標明 */
function lines(body) {
  return tidy(body).replace(/<(path|circle|ellipse|rect|line|polyline|polygon|g)\b([^>]*?)(\/?)>/g, (m, tag, at, end) => {
    const solid = /\bfill="(?!none)[^"]+"/.test(at) && !/\bstroke="(?!none)/.test(at);
    at = at.replace(/\s(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"/g, "");
    return "<" + tag + at + (solid ? ' class="d"' : "") + end + ">";
  }).replace(/<g>([\s\S]*?)<\/g>/g, "$1");
}
/* 實心那一層：顏色交給 CSS（選起來的時候是漸層）；用線畫的（連結、箭頭）留著線 */
function solid(body) {
  return tidy(body).replace(/<(path|circle|ellipse|rect|line|polyline|polygon|g)\b([^>]*?)(\/?)>/g, (m, tag, at, end) => {
    const stroked = /\bstroke="(?!none)/.test(at);
    at = at.replace(/\sfill="currentColor"/g, "").replace(/\sstroke="currentColor"/g, "").replace(/\sstroke-linejoin="[^"]*"/g, "");
    return "<" + tag + at.replace(/\sstroke-linecap="[^"]*"/g, "") + (stroked ? ' class="s"' : "") + end + ">";
  }).replace(/<g>([\s\S]*?)<\/g>/g, "$1");
}
function make(name) {
  if (name.startsWith("own:")) { const [o, f] = OWN[name.slice(4)]; return '<g class="f">' + f + '</g><g class="o">' + o + "</g>"; }
  if (name.startsWith("lucide:")) {
    const file = path.join(LU, name.slice(7) + ".svg"); if (!fs.existsSync(file)) throw new Error("Lucide 沒有：" + name);
    return '<g class="o">' + lines(/<svg[^>]*>([\s\S]*?)<\/svg>/.exec(fs.readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, ""))[1]) + "</g>";
  }
  const o = raw(name + "-linear") || raw(name + "-outline"), f = raw(name + "-bold-duotone") || raw(name + "-bold"); if (!o) throw new Error("Solar 沒有：" + name);
  const a = lines(o), b = f ? solid(f) : "";
  return (b && !/class="s"/.test(b) ? '<g class="f">' + b + "</g>" : "") + '<g class="o">' + a + "</g>";
}
const memo = new Map(), get = (n) => { if (!memo.has(n)) memo.set(n, make(n)); return memo.get(n); };
const q = (s) => "'" + s.replace(/'/g, "\\'") + "'", row = (k, v, pad) => pad + (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ": " + q(v) + ",";

const util = path.join(ROOT, "easyread/web/js/common/util.js"), src = fs.readFileSync(util, "utf8"), i = src.indexOf("  const P = {\n"), j = src.indexOf("\n  };\n", i);
if (i < 0 || j < 0) throw new Error("util.js 裡找不到圖示那一段");
fs.writeFileSync(util, src.slice(0, i) + "  const P = {\n" + Object.entries(BASE).map(([k, v]) => row(k, get(v), "    ")).join("\n") + src.slice(j));
const extra = {}; for (const [k, v] of Object.entries(UI)) if (!BASE[k]) extra[k] = get(v); for (const [, g] of PICK) for (const [k, v] of Object.entries(g)) extra["l-" + k] = get(v);
const ver = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", p, "package.json"), "utf8")).version;
const out = "/* 這個檔是 scripts/gen_icons.cjs 產生的，不要手改。圖示來自 Solar Icon Set（480 Design，CC BY 4.0，見 web/vendor/solar.LICENSE），少數幾個來自 Lucide " + ver("lucide-static") + "（ISC，web/vendor/lucide.LICENSE）。\n" +
  "   前半是介面自己用的（PR.icon(\"grip\")…），後半「l-」開頭的是給使用者挑的那一批（資料夾、筆記的圖示，PR.PICK_ICONS 分好組）。 */\n(function (PR) {\n  \"use strict\";\n  PR.addIcons({\n" + Object.entries(extra).map(([k, v]) => row(k, v, "    ")).join("\n") + "\n  });\n  PR.PICK_ICONS = " + JSON.stringify(PICK.map(([g, m]) => [g, Object.keys(m)])) + ";\n})(window.PR);\n";
fs.writeFileSync(path.join(ROOT, "easyread/web/js/common/icons-extra.js"), out);
fs.copyFileSync(path.join(ROOT, "node_modules/lucide-static/LICENSE"), path.join(ROOT, "easyread/web/vendor/lucide.LICENSE"));
fs.writeFileSync(path.join(ROOT, "easyread/web/vendor/solar.LICENSE"), "Solar Icon Set by 480 Design\nhttps://www.figma.com/community/file/1166831539721848736\nLicensed under Creative Commons Attribution 4.0 International (CC BY 4.0)\nhttps://creativecommons.org/licenses/by/4.0/\n\nChanges: paths were simplified (coordinates rounded), colours and stroke settings moved to CSS, and the linear and bold-duotone versions of each icon were combined.\nPackaged data: @iconify-json/solar " + ver("@iconify-json/solar") + "\n");
const nof = Object.entries({ ...BASE, ...UI }).filter(([, v]) => !/class="f"/.test(get(v))).map(([k]) => k);
console.log("圖示 " + (Object.keys(BASE).length + Object.keys(extra).length) + " 個；icons-extra.js " + Math.round(out.length / 1024) + " KB，util.js " + Math.round(fs.statSync(util).size / 1024) + " KB；只有線條的 " + nof.length + " 個：" + nof.join(" "));
const at = process.argv.indexOf("--sheet");
if (at > 0) {
  const cell = (k, v) => '<div class="c"><svg viewBox="0 0 24 24">' + get(v) + '</svg><svg viewBox="0 0 24 24" class="on">' + get(v) + "</svg><small>" + k + "</small></div>", css = "body{margin:0;font:10px system-ui;background:#0d0e13;color:#e9eaf2;display:grid;grid-template-columns:repeat(auto-fill,82px);gap:2px;padding:10px}.c{display:grid;grid-template-columns:1fr 1fr;justify-items:center;gap:4px;padding:7px 2px}small{grid-column:1/3;opacity:.6;overflow:hidden;max-width:80px}svg{width:24px;height:24px}.o{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}.d{fill:currentColor;stroke:none}.f{display:none}.on .f{display:block;fill:#a9b0ff}.on .f .s{fill:none;stroke:#a9b0ff;stroke-width:1.5}.on .f+.o{display:none}";
  fs.writeFileSync(process.argv[at + 1], "<!doctype html><meta charset=utf-8><style>" + css + "</style>" + Object.entries({ ...BASE, ...UI }).map(([k, v]) => cell(k, v)).join("") + PICK.flatMap(([, g]) => Object.entries(g)).map(([k, v]) => cell("l-" + k, v)).join(""));
}
