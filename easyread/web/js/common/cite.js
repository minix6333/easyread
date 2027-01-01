/* 引用只使用已有元数据，格式化与批量排序都不访问网络。 */
(function (PR) {
  "use strict";
  const text = (v) => v == null ? "" : String(v).trim();
  const authors = (i) => text(i.authors).split(/,|\s+and\s+/i).map(text).filter(Boolean);
  const title = (i) => text(i.title_en) || text(i.title_zh);
  const chinese = (s) => /\p{Script=Han}/u.test(s);
  const surname = (name) => chinese(name) ? name : name.split(/\s+/).pop();
  const arxiv = (i) => text(i.arxiv).replace(/^arxiv:\s*/i, "").split(/\s/)[0];
  const source = (i) => text(i.venue) || (arxiv(i) ? "arXiv:" + arxiv(i) : "");
  const sentence = (s) => s ? s + (/[.!?]$/.test(s) ? "" : ".") : "";
  PR.normalizeDoi = (value) => text(value).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");

  PR.citeType = function (i) {
    const venue = text(i.venue);
    if (/^(arxiv|openreview|biorxiv|medrxiv|corr)\b/i.test(venue)) return "preprint";
    if (/\b(conference|proceedings|workshop|symposium|neurips|icml|iclr|acl|emnlp|naacl|cvpr|iccv|eccv|aaai|ijcai|kdd|sigir|www|chi|wacv|bmvc|icassp|interspeech|aistats|coling|icra|iros|miccai|advances in neural information|annual meeting)\b/i.test(venue)) return "conference";
    return !venue && arxiv(i) ? "preprint" : "journal";
  };

  function citeKey(i) {
    const latin = (s) => s.normalize("NFKD").replace(/[^A-Za-z]/g, "").toLowerCase();
    const last = latin(surname(authors(i)[0] || "anon")) || "anon";
    const word = title(i).split(/\s+/).find((w) => w.length > 3 && latin(w)) || "paper";
    return last + text(i.year).replace(/[^0-9A-Za-z]/g, "") + latin(word);
  }

  /* 姓氏前面的 van、der、de 屬於姓（Luc Van Gool、Laurens van der Maaten、Nando de Freitas）；後面的 Jr.、III 跟著姓。
     第一個字一定是名字（Di Wu 的 Di 不是姓的一部分），大寫的 Di、Da、Le 可能是名字的第二個字，只認小寫的 */
  const PARTICLE = /^(van|von|der|den|de|la|di|da|del|della|dos|du|le|ten|ter|zu|zur|af|av|bin|ibn|al|el|st\.?)$|^(Van|Von|Der|Den|De|Del|Della|Dos|Ten|Ter|Zu|Bin|Ibn|Al|El|St\.?)$/, SUFFIX = /^(Jr|Sr|II|III|IV)\.?$/i;
  function splitName(name) {
    const parts = name.split(/\s+/).filter(Boolean), last = [parts.pop()]; if (SUFFIX.test(last[0]) && parts.length > 1) last.unshift(parts.pop().replace(/,$/, ""));
    while (parts.length > 1 && PARTICLE.test(parts[parts.length - 1])) last.unshift(parts.pop()); return [parts, last.join(" ")];
  }
  function authorName(name, apa) {
    if (chinese(name)) return name;
    const [parts, last] = splitName(name);
    const initials = parts.map((p) => p.replace(/\./g, "").split("-").filter(Boolean).map((s) => s[0].toUpperCase() + (apa ? "." : "")).join("-")).join(" ");
    return (apa ? last : last.toUpperCase()) + (initials ? (apa ? ", " : " ") + initials : "");
  }

  // 同时转义字段中的花括号与反斜线，避免元数据破坏 BibTeX 结构。
  function bibEscape(value) {
    const escapes = { "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}" };
    return text(value).replace(/[\\&%$#_{}^~]/g, (c) => escapes[c] || "\\" + c);
  }

  function bibtex(i, key) {
    const type = PR.citeType(i), fields = [
      "title = {{" + bibEscape(title(i)) + "}}",
      "author = {" + authors(i).map(bibEscape).join(" and ") + "}",
      "year = {" + bibEscape(i.year) + "}",
    ];
    if (text(i.venue) && type !== "preprint") fields.push((type === "conference" ? "booktitle" : "journal") + " = {" + bibEscape(i.venue) + "}");
    if (type === "preprint") {
      if (arxiv(i)) fields.push("eprint = {" + bibEscape(arxiv(i)) + "}", "archivePrefix = {arXiv}", "eprinttype = {arxiv}");
      else if (text(i.venue)) fields.push("howpublished = {" + bibEscape(i.venue) + "}");
    }
    // DOI 和 URL 是标识符，不是 TeX 正文；转义会改变导入后的真实值。只去掉会破坏条目结构的花括号和换行。
    const ident = (s) => text(s).replace(/[{}\r\n]/g, "");
    if (ident(i.doi)) fields.push("doi = {" + ident(PR.normalizeDoi(i.doi)) + "}");
    if (ident(i.url)) fields.push("url = {" + ident(i.url) + "}");
    return "@" + ({ journal: "article", conference: "inproceedings", preprint: "misc" }[type]) + "{" + key + ",\n  " + fields.join(",\n  ") + "\n}";
  }

  /* IEEE：會議、期刊名稱要用規定的縮寫。表裡沒有的字照寫；名稱很短（CVPR、Nature）或不是英文的不動 */
  const ABBR = Object.fromEntries(("Advances:Adv. American:Amer. Analysis:Anal. Annual:Annu. Application:Appl. Applications:Appl. Applied:Appl. Artificial:Artif. Association:Assoc. Automation:Autom. Biomedical:Biomed. Circuits:Circuits Communications:Commun. Computation:Comput. Computational:Comput. Computer:Comput. Computers:Comput. Computing:Comput. " +
    "Conference:Conf. Cybernetics:Cybern. Development:Develop. Electrical:Elect. Electronic:Electron. Electronics:Electron. Engineering:Eng. European:Eur. Geoscience:Geosci. Human:Human Industrial:Ind. Informatics:Inform. Information:Inf. Intelligence:Intell. Intelligent:Intell. International:Int. Joint:Joint Journal:J. Knowledge:Knowl. Language:Lang. Learning:Learn. Letters:Lett. Linguistics:Linguist. " +
    "Machine:Mach. Magazine:Mag. Management:Manag. Mathematics:Math. Mechanical:Mech. Medical:Med. Medicine:Med. Methods:Methods National:Nat. Networks:Netw. Networking:Netw. Optics:Opt. Physics:Phys. Proceedings:Proc. Processing:Process. Recognition:Recognit. Representations:Represent. Research:Res. Review:Rev. Reviews:Rev. Robotics:Robot. Science:Sci. Sciences:Sci. Selected:Sel. Sensing:Sens. Society:Soc. " +
    "Software:Softw. Statistics:Statist. Symposium:Symp. Systems:Syst. Technical:Tech. Technology:Technol. Technologies:Technol. Theory:Theory Transactions:Trans. Vision:Vis. Visualization:Vis. Workshop:Workshop").split(" ").map((x) => x.split(":")));
  const venueIeee = (v) => (chinese(v) || v.split(/\s+/).length < 3 ? v : v.split(/\s+/).filter((w) => !/^(of|on|the|and|in|for|&)$/i.test(w)).map((w) => { const m = w.match(/^([(]?)([A-Za-z]+)([^A-Za-z]*)$/); return m && ABBR[m[2]] ? m[1] + ABBR[m[2]] + m[3].replace(/^\./, "") : w; }).join(" "));
  function ieee(i, html) {
    const names = authors(i).map((n) => { const a = authorName(n, true).split(", "); return a.length > 1 ? a[1] + " " + a[0] : a[0]; }), it = (s) => (html ? "<i>" + PR.esc(s) + "</i>" : s), pl = (s) => (html ? PR.esc(s) : s), kind = PR.citeType(i), doi = PR.normalizeDoi(i.doi), y = text(i.year);
    const who = names.length > 6 ? pl(names[0]) + " " + it("et al.") : names.length > 2 ? pl(names.slice(0, -1).join(", ") + ", and " + names[names.length - 1]) : pl(names.join(" and ")), v = text(i.venue), t = title(i), q = t ? pl("“" + t.replace(/\.$/, "") + (/[!?]$/.test(t) ? "”" : ",”")) : "";
    const bare = v.replace(/^Proc(?:eedings|\.)?\s+(?:of\s+)?(?:the\s+)?/i, "");  // 「Proc. CVPR」「Proceedings of the …」：前面那一段拿掉，下面統一加
    const where = kind === "preprint" ? (arxiv(i) ? it("arXiv preprint") + pl(" arXiv:" + arxiv(i)) : it(v)) : kind === "conference" ? pl("in ") + it((v !== bare || bare.split(/\s+/).length > 2 ? "Proc. " : "") + venueIeee(bare)) : v ? it(venueIeee(v)) : "";
    return [who ? who + "," : "", q, [where, pl(y), doi && kind !== "preprint" ? pl("doi: " + doi) : ""].filter(Boolean).join(", ")].filter(Boolean).join(" ").replace(/,?\s*$/, "") + ".";
  }

  PR.cite = function (i, style, html) {
    if (style === "bibtex") return bibtex(i, citeKey(i));
    if (style === "ieee") return ieee(i, html);
    const names = authors(i);
    if (style === "apa") {
      const formatted = names.map((n) => authorName(n, true));
      const who = names.length > 20 ? formatted.slice(0, 19).join(", ") + ", … " + formatted[formatted.length - 1] :
        formatted.length > 1 ? formatted.slice(0, -1).join(", ") + ", & " + formatted[formatted.length - 1] : formatted[0] || "";
      return [who, "(" + (text(i.year) || "n.d.") + ").", sentence(title(i)), source(i) + (text(i.url) ? (source(i) ? ". " : "") + text(i.url) : "")].filter(Boolean).join(" ");
    }
    const who = names.slice(0, 3).map((n) => authorName(n, false)).join(", ") +
      (names.length > 3 ? (names.some(chinese) ? ", 等" : ", et al.") : ""); // i18n-ok：引用按作者语言生成，不跟随界面语言
    const marker = { journal: "J", conference: "C", preprint: "EB/OL" }[PR.citeType(i)];
    return [sentence(who), title(i) + "[" + marker + "].", sentence([source(i), text(i.year)].filter(Boolean).join(", ")), sentence(text(i.url))].filter(Boolean).join(" ");
  };

  PR.citeMissing = function (i, style) {
    const missing = [];
    if (!authors(i).length) missing.push(PR.t("作者"));
    if (!text(i.year)) missing.push(PR.t("年份"));
    if (!title(i)) missing.push(PR.t("题名"));
    if (style !== "bibtex" && style !== "zotero" && !source(i)) missing.push(PR.t("出处"));
    return missing;
  };

  function compareAuthor(a, b, style) {
    const first = surname(authors(a)[0] || ""), second = surname(authors(b)[0] || "");
    if (style === "gb" && !!first !== !!second) return first ? -1 : 1;
    if (style === "gb" && chinese(first) !== chinese(second)) return chinese(first) ? 1 : -1;
    return first.localeCompare(second, chinese(first) && chinese(second) ? "zh-CN-u-co-pinyin" : "en", { sensitivity: "base" }) || title(a).localeCompare(title(b), "en");
  }

  function suffix(n) {
    let out = "";
    do { out = String.fromCharCode(97 + n % 26) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return out;
  }

  /* 複製一筆：IEEE 的期刊、會議名稱要斜體，貼到 Word、Google 文件時格式還在；貼到純文字的地方就是純文字 */
  PR.copyCite = async function (i, style) {
    const s = PR.cite(i, style);
    if (style === "ieee" && window.ClipboardItem) { try { return await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([s], { type: "text/plain" }), "text/html": new Blob([PR.cite(i, style, true)], { type: "text/html" }) })]); } catch (_) { /* 不支援就純文字 */ } }
    return navigator.clipboard.writeText(s);
  };

  /* 按第一作者排序（著者-出版年制的顺序）；导出框里选了别的顺序时传 order = "keep" 原样输出 */
  PR.citeSort = (items, style) => items.slice().sort((a, b) => compareAuthor(a, b, style));
  PR.citeBatch = function (items, style, order) {
    if (style === "zotero") return PR.citeZotero(items);
    if (style !== "bibtex") return (order === "keep" ? items.slice() : PR.citeSort(items, style))
      .map((i, n) => (style === "gb" || style === "ieee" ? "[" + (n + 1) + "] " : "") + PR.cite(i, style)).join("\n\n");
    const keys = items.map(citeKey), counts = new Map(), used = new Set(keys), next = new Map();
    keys.forEach((key) => counts.set(key, (counts.get(key) || 0) + 1));
    return items.map((i, n) => {
      const base = keys[n];
      let key = base;
      if (counts.get(base) > 1) {
        let index = next.get(base) || 0;
        do { key = base + suffix(index++); } while (used.has(key));
        next.set(base, index); used.add(key);
      }
      return bibtex(i, key);
    }).join("\n\n");
  };
})(window.PR);
