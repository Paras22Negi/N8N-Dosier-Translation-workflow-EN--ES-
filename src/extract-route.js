// n8n Code node: "Extract & Route"
// EXTRACT & ROUTE — parses DOCX, extracts indexed paragraphs + context

const zlib = require("zlib");
const items = $input.all();
const results = [];

function findEOCD(buf) {
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}
function parseZip(buf) {
  const eocd = findEOCD(buf);
  if (eocd === -1) return null;
  const cdOff = buf.readUInt32LE(eocd + 16);
  const cnt = buf.readUInt16LE(eocd + 10);
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < cnt; i++) {
    const cm = buf.readUInt16LE(p + 10);
    const cs = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const nm = buf.slice(p + 46, p + 46 + nl).toString("utf-8");
    entries.push({
      name: nm,
      compMethod: cm,
      compSize: cs,
      localOffset: lo,
      cdOffset: p,
      cdSize: 46 + nl + el + cl,
    });
    p += 46 + nl + el + cl;
  }
  return { entries, eocd, cdOffset: cdOff };
}
function extractFile(buf, e) {
  const p = e.localOffset;
  const nl = buf.readUInt16LE(p + 26);
  const el = buf.readUInt16LE(p + 28);
  const d = buf.slice(p + 30 + nl + el, p + 30 + nl + el + e.compSize);
  if (e.compMethod === 8) return zlib.inflateRawSync(d);
  return d;
}
function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

// Document type detection
function detectDocType(texts) {
  const joined = texts.slice(0, 50).join(" ").toLowerCase();
  if (joined.includes("stability") && joined.includes("protocol"))
    return "Stability Protocol and Report";
  if (joined.includes("stability") && joined.includes("study"))
    return "Stability Study";
  if (joined.includes("certificate of analysis") || joined.includes("coa"))
    return "Certificate of Analysis";
  if (
    joined.includes("material safety") ||
    joined.includes("msds") ||
    joined.includes("safety data sheet")
  )
    return "Material Safety Data Sheet";
  if (joined.includes("specification") && joined.includes("raw material"))
    return "Raw Material Specification";
  if (joined.includes("specification")) return "Product Specification";
  if (
    joined.includes("method of analysis") ||
    joined.includes("analytical method")
  )
    return "Method of Analysis";
  if (joined.includes("validation") && joined.includes("protocol"))
    return "Validation Protocol";
  if (joined.includes("validation") && joined.includes("report"))
    return "Validation Report";
  if (joined.includes("patient information") || joined.includes("leaflet"))
    return "Patient Information Leaflet";
  if (joined.includes("packing") || joined.includes("packaging"))
    return "Packing Material Specification";
  if (joined.includes("literature review")) return "Literature Review";
  if (joined.includes("finish") && joined.includes("product"))
    return "Finished Product Document";
  if (joined.includes("excipient")) return "Excipient Document";
  return "Pharmaceutical Document";
}

for (let idx = 0; idx < items.length; idx++) {
  try {
    const item = items[idx];
    const buf = await this.helpers.getBinaryDataBuffer(idx, "data");

    // FIXED: Prioritize binary metadata fileName (set by Download DOCX),
    // then fall back to webhook body fields
    const fileName =
      item.binary?.data?.fileName?.replace(/\.docx$/i, "") ||
      item.json.file_name ||
      item.json.body?.file_name ||
      "unknown";

    // ━━━ SKIP NON-DOCX FILES (PDFs, etc.) ━━━
    const mimeType = item.binary?.data?.mimeType || "";
    const rawFileName = item.binary?.data?.fileName || "";
    if (!mimeType.includes("wordprocessingml") && !rawFileName.toLowerCase().endsWith(".docx")) {
      results.push({
        json: {
          file_name: fileName,
          error: "Unsupported file type: " + (mimeType || rawFileName) + ". Only DOCX files are supported.",
          is_small: true,
          paragraph_count: 0,
          skip: true,
        },
      });
      continue;
    }

    const base64Docx = buf.toString("base64");
    const zip = parseZip(buf);

    if (!zip) {
      results.push({
        json: {
          file_name: fileName,
          error: "Cannot parse DOCX ZIP",
          is_small: true,
          paragraph_count: 0,
        },
      });
      continue;
    }

    // Extract paragraphs from document.xml + headers + footers
    const allParagraphs = [];
    const xmlFiles = [];

    for (const entry of zip.entries) {
      if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(entry.name)) {
        xmlFiles.push(entry);
      }
    }

    // Process document.xml first, then headers/footers
    xmlFiles.sort((a, b) => {
      if (a.name === "word/document.xml") return -1;
      if (b.name === "word/document.xml") return 1;
      return a.name.localeCompare(b.name);
    });

    for (const entry of xmlFiles) {
      const xml = extractFile(buf, entry).toString("utf-8");
      const location = entry.name.includes("header")
        ? "header"
        : entry.name.includes("footer")
          ? "footer"
          : "body";

      const paraRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
      let match;

      while ((match = paraRegex.exec(xml)) !== null) {
        const paraXml = match[0];
        const tMatches = [...paraXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)];
        const text = decodeEntities(tMatches.map((m) => m[1]).join("")).trim();

        allParagraphs.push({
          index: allParagraphs.length,
          text: text,
          location: location,
          xmlFile: entry.name,
          hasText: text.length > 0,
        });
      }
    }

    // Filter to paragraphs with actual text
    const textParas = allParagraphs.filter(
      (p) => p.hasText && p.text.length > 1,
    );
    const isSmall = textParas.length <= 200;

    // Build document context (sample for large files, full for small)
    const docType = detectDocType(textParas.map((p) => p.text));
    const sampleSize = Math.min(100, textParas.length);
    const tailSize = Math.min(30, Math.max(0, textParas.length - 100));
    const contextSample = [
      ...textParas.slice(0, sampleSize),
      ...(tailSize > 0 ? textParas.slice(-tailSize) : []),
    ];

    const contextSummary =
      `DOCUMENT TYPE: ${docType}\nFILE: ${fileName}\nTOTAL PARAGRAPHS: ${textParas.length}\n\nSAMPLE CONTENT (first ${sampleSize} + last ${tailSize} paragraphs):\n` +
      contextSample.map((p) => `[${p.index}] ${p.text}`).join("\n");

    // Build full indexed text for translation
    const indexedText = textParas
      .map((p) => `[${p.index}] ${p.text}`)
      .join("\n");

    results.push({
      json: {
        file_name: fileName,
        is_small: isSmall,
        paragraph_count: textParas.length,
        total_paragraphs: allParagraphs.length,
        doc_type: docType,
        context_summary: contextSummary,
        indexed_text: indexedText,
        text_paragraphs: JSON.stringify(textParas),
        originalDocx: base64Docx,
      },
    });
  } catch (err) {
    results.push({
      json: {
        file_name: items[idx].json?.file_name || items[idx].binary?.data?.fileName?.replace(/\.docx$/i, "") || "unknown",
        error: String(err.message || err),
        stack: String(err.stack || "").slice(0, 500),
        is_small: true,
        paragraph_count: 0,
      },
    });
  }
}

return results;
