/* Učení: čtení souborů v prohlížeči (PDF, DOCX, PPTX, TXT, MD). Nic se nikam neposílá. */
(function () {
  "use strict";
  const L = window.UcimLogic;

  /* ---------- ZIP (docx, pptx) bez knihovny ---------- */
  async function unzip(buf, wanted) {
    const v = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder(), out = {};
    let end = -1;
    for (let i = buf.byteLength - 22; i >= 0 && i > buf.byteLength - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error("Soubor je poškozený.");
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen)), local = v.getUint32(p + 42, true);
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (!wanted(name)) continue;
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      let data = u8.subarray(start, start + size);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      out[name] = dec.decode(data);
    }
    return out;
  }
  const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const tags = (node, name) => [...node.getElementsByTagName(name)];
  const textOf = (node, t) => tags(node, t).map((x) => x.textContent).join("").trim();

  async function docx(buf) {
    const files = await unzip(buf, (n) => n === "word/document.xml" || n === "word/styles.xml");
    if (!files["word/document.xml"]) throw new Error("Tohle není dokument Wordu.");
    const levels = {}; // id stylu -> úroveň nadpisu (funguje i v českém Wordu)
    if (files["word/styles.xml"]) for (const s of tags(xml(files["word/styles.xml"]), "w:style")) {
      const name = tags(s, "w:name")[0]?.getAttribute("w:val") || "", ol = tags(s, "w:outlineLvl")[0];
      const m = name.match(/^(?:heading|nadpis)\s*(\d)/i);
      if (m) levels[s.getAttribute("w:styleId")] = +m[1]; else if (ol) levels[s.getAttribute("w:styleId")] = +ol.getAttribute("w:val") + 1;
    }
    const items = [], plain = [];
    for (const p of tags(xml(files["word/document.xml"]), "w:p")) {
      const text = textOf(p, "w:t"); if (!text) continue;
      plain.push(text);
      const style = tags(p, "w:pStyle")[0]?.getAttribute("w:val"), ol = tags(p, "w:outlineLvl")[0];
      const level = levels[style] || (ol && +ol.getAttribute("w:val") < 6 ? +ol.getAttribute("w:val") + 1 : 0);
      if (level) items.push({ level, text });
      else if (/^(definice|věta|lemma|důsledek|tvrzení|algoritmus|konstrukce)(?![\p{L}])/iu.test(text)) items.push({ level: 9, text });
    }
    return items.length >= 3 ? L.build(items) : L.fromText(plain.join("\n"));
  }

  async function pptx(buf) {
    const files = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    const names = Object.keys(files).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
    if (!names.length) throw new Error("V souboru nejsou žádné snímky.");
    const items = [];
    for (const n of names) {
      let title = "", body = [];
      for (const sp of tags(xml(files[n]), "p:sp")) {
        const type = tags(sp, "p:ph")[0]?.getAttribute("type") || "";
        if (["sldNum", "dt", "ftr"].includes(type)) continue;
        const paras = tags(sp, "a:p").map((p) => ({ text: textOf(p, "a:t"), lvl: +(tags(p, "a:pPr")[0]?.getAttribute("lvl") || 0) })).filter((x) => x.text);
        if (/title/i.test(type) && !title) title = paras.map((x) => x.text).join(" "); else body.push(...paras);
      }
      if (!title && body.length) title = body.shift().text;
      if (!title) continue;
      items.push({ level: 1, text: title });
      for (const b of body) if (b.lvl === 0 && b.text.length > 2 && b.text.length <= 100) items.push({ level: 2, text: b.text });
    }
    return L.build(items);
  }

  async function pdf(buf) {
    const lib = await import("./vendor/pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.mjs";
    const task = lib.getDocument({ data: buf, isEvalSupported: false });
    const doc = await task.promise;
    try {
      // 1) záložky PDF jsou nejspolehlivější obsah
      const marks = await doc.getOutline();
      const walk = (list, level) => (list || []).flatMap((m) => [{ level, text: m.title }, ...walk(m.items, level + 1)]);
      const fromMarks = walk(marks, 1);
      if (fromMarks.length >= 5) return L.build(fromMarks);
      // 2) jinak podle velikosti písma
      const lines = [];
      let chars = 0;
      for (let p = 1; p <= doc.numPages; p++) {
        const { items } = await (await doc.getPage(p)).getTextContent();
        let line = null;
        for (const it of items) {
          if (!it.str) continue;
          const y = it.transform[5], size = Math.hypot(it.transform[2], it.transform[3]) || it.height;
          if (line && Math.abs(line.y - y) < Math.max(2, size * 0.45)) { line.text += it.str; if (it.str.trim()) line.size = Math.max(line.size, size); }
          else { line = { text: it.str, size, y, page: p }; lines.push(line); }
          chars += it.str.length;
        }
      }
      if (chars < 40) throw new Error("PDF je naskenované (jen obrázky). Použij „Přes Claude“.");
      return L.fromLines(lines, doc.numPages);
    } finally { task.destroy(); }
  }

  /** Vrací pole kapitol. */
  window.UcimRead = async function (file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (file.size > 60e6) throw new Error("Soubor je moc velký (nad 60 MB).");
    if (ext === "pdf") return pdf(await file.arrayBuffer());
    if (ext === "docx") return docx(await file.arrayBuffer());
    if (ext === "pptx") return pptx(await file.arrayBuffer());
    if (["txt", "md", "markdown"].includes(ext)) return L.fromText(await file.text());
    throw new Error("Umím PDF, DOCX, PPTX, TXT a MD. Fotky a starý .doc nebo .ppt dej přes Claude.");
  };
})();
