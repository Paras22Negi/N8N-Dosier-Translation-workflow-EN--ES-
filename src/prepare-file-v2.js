// n8n Code node: "Prepare File v2"
// PREPARE FILE V2 — INDEX-BASED replacement (deterministic)
// Preserves superscript/subscript with run-aware replacement
// Preserves bold label:value pattern with colon-split replacement

let zlib;
try {
  zlib = require("zlib");
} catch (e) {
  zlib = null;
}
const items = $input.all();
const results = [];

function findEOCD(buf) {
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}
function crc32Calc(buf) {
  const table = [];
  for (let j = 0; j < 256; j++) {
    let c = j;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[j] = c;
  }
  let crc = 0xffffffff;
  for (let j = 0; j < buf.length; j++)
    crc = table[(crc ^ buf[j]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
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
    const us = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const nm = buf.slice(p + 46, p + 46 + nl).toString("utf-8");
    entries.push({
      name: nm,
      compMethod: cm,
      compSize: cs,
      uncompSize: us,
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
  if (e.compMethod === 8 && zlib) return zlib.inflateRawSync(d);
  return d;
}
function xmlEscape(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ━━━ Check if a run is ACTUALLY bold (not val="0" or val="false") ━━━
function isRunBold(runXml) {
  // Explicit bold OFF? → not bold
  if (/<w:b\s+w:val="(0|false)"/.test(runXml)) return false;
  // Has any <w:b.../> or <w:b> tag (but not <w:bCs>, <w:bdr>, etc.)
  if (/<w:b[\s\/>]/.test(runXml) || /<w:b>/.test(runXml)) return true;
  return false;
}



// ━━━ Detect mixed bold in a paragraph ━━━
function hasMixedBold(paraXml) {
  const runMatches = [...paraXml.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g)];
  let boldCount = 0, nonBoldCount = 0;
  for (const rm of runMatches) {
    const runXml = rm[0];
    if (/<w:t[^>]*>[^<]+<\/w:t>/.test(runXml)) {
      if (isRunBold(runXml)) {
        boldCount++;
      } else {
        nonBoldCount++;
      }
    }
  }
  return boldCount > 0 && nonBoldCount > 0;
}

// ━━━ Standard replacement: put all text in the first non-empty <w:t>, empty rest ━━━
function collapseToFirstRun(paraXml, translation) {
  const escapedTranslation = xmlEscape(translation);
  const tMatches = [...paraXml.matchAll(/(<w:t[^>]*>)([^<]*)(<\/w:t>)/g)];

  let targetIdx = -1;
  for (let i = 0; i < tMatches.length; i++) {
    if (tMatches[i][2].trim() !== "") { targetIdx = i; break; }
  }
  if (targetIdx === -1) targetIdx = 0;

  let idx = 0;
  return paraXml.replace(
    /(<w:t[^>]*>)([^<]*)(<\/w:t>)/g,
    (match, openTag, content, closeTag) => {
      const curIdx = idx++;
      if (curIdx === targetIdx) {
        let tag = openTag;
        if (translation.includes(" ") && !tag.includes("preserve")) {
          tag = tag.replace("<w:t", '<w:t xml:space="preserve"');
        }
        return tag + escapedTranslation + closeTag;
      }
      if (content.trim() !== "") return openTag + closeTag;
      return match;
    },
  );
}

// ━━━ Mixed-bold replacement: split translation at colon for label:value pattern ━━━
// Keeps bold on the label (e.g. "Título:") and non-bold on the value
function replaceMixedBoldParagraph(paraXml, translation) {
  // Analyze runs
  const runRegex = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
  const runInfos = [];
  let rm;
  while ((rm = runRegex.exec(paraXml)) !== null) {
    const runXml = rm[0];
    const tMatches = [...runXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)];
    const rawText = tMatches.map(m => m[1]).join("");
    const text = decodeEntities(rawText);
    runInfos.push({ text, hasText: text.length > 0, isBold: isRunBold(runXml) });
  }

  // Verify it's a label:value pattern (bold first, then non-bold)
  const textRuns = runInfos.filter(r => r.hasText);
  if (textRuns.length < 2) return null;

  // Find where bold ends and non-bold begins
  let boldEndIdx = -1;
  for (let i = 0; i < textRuns.length; i++) {
    if (textRuns[i].isBold) boldEndIdx = i;
    else break; // first non-bold after bold
  }
  if (boldEndIdx === -1) return null; // no leading bold
  if (boldEndIdx >= textRuns.length - 1) return null; // no non-bold after bold

  // Original bold text must end with colon
  const origBoldText = textRuns.slice(0, boldEndIdx + 1).map(r => r.text).join("");
  if (!/:/.test(origBoldText)) return null; // no colon in bold portion

  // Find colon split in translation
  const colonIdx = translation.indexOf(":");
  if (colonIdx === -1) return null;

  // Split: everything up to and including ":" + trailing space → bold run
  let splitPos = colonIdx + 1;
  if (translation[splitPos] === " ") splitPos++; // include space after colon
  const boldPart = translation.substring(0, splitPos);
  const nonBoldPart = translation.substring(splitPos);

  // Replace run texts
  let boldDone = false, nonBoldDone = false;
  let allIdx = 0;
  return paraXml.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (runXml) => {
    const ri = runInfos[allIdx++];
    if (!ri || !ri.hasText) return runXml;

    const newText = ri.isBold
      ? (!boldDone ? (boldDone = true, boldPart) : "")
      : (!nonBoldDone ? (nonBoldDone = true, nonBoldPart) : "");

    // Replace all <w:t> in this run
    let tCount = 0;
    return runXml.replace(/(<w:t[^>]*>)[^<]*(<\/w:t>)/g, (_, open, close) => {
      tCount++;
      if (tCount === 1) {
        let tag = open;
        if (newText.includes(" ") && !tag.includes("preserve")) {
          tag = tag.replace("<w:t", '<w:t xml:space="preserve"');
        }
        return tag + xmlEscape(newText) + close;
      }
      return open + close;
    });
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RUN-AWARE REPLACEMENT for paragraphs with superscript/subscript
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function replaceVertAlignParagraph(paraXml, translation) {
  const runRegex = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
  const runInfos = [];
  let rm;
  while ((rm = runRegex.exec(paraXml)) !== null) {
    const runXml = rm[0];
    const tMatches = [...runXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)];
    const rawText = tMatches.map(m => m[1]).join("");
    const text = decodeEntities(rawText);
    const isProtected = /<w:vertAlign\s+w:val="(superscript|subscript)"/.test(runXml) && text.length > 0;
    runInfos.push({ text, hasText: text.length > 0, isProtected });
  }

  if (!runInfos.some(r => r.isProtected) ||
      !runInfos.some(r => r.hasText && !r.isProtected)) {
    return null;
  }

  const segments = [];
  for (const ri of runInfos) {
    if (!ri.hasText) continue;
    const type = ri.isProtected ? 'P' : 'N';
    const last = segments[segments.length - 1];
    if (last && last.type === type) {
      last.text += ri.text;
      last.runCount++;
    } else {
      segments.push({ type, text: ri.text, runCount: 1 });
    }
  }

  let pat = "^";
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].type === 'P') {
      pat += escapeRegex(segments[i].text);
    } else {
      const isLastNormal = !segments.slice(i + 1).some(s => s.type === 'N');
      pat += isLastNormal ? "([\\s\\S]*)" : "([\\s\\S]*?)";
    }
  }
  pat += "$";

  let normalTexts = null;
  try {
    const m = translation.match(new RegExp(pat));
    if (m) {
      normalTexts = [];
      for (let i = 1; i < m.length; i++) normalTexts.push(m[i]);
    }
  } catch (e) { /* regex error */ }

  if (!normalTexts) return null;

  const assignments = [];
  let ngi = 0;
  for (const seg of segments) {
    if (seg.type === 'P') {
      for (let r = 0; r < seg.runCount; r++) assignments.push({ keep: true });
    } else {
      for (let r = 0; r < seg.runCount; r++) {
        assignments.push({
          keep: false,
          text: r === 0 ? (normalTexts[ngi] || "") : ""
        });
      }
      ngi++;
    }
  }

  let allIdx = 0;
  let textIdx = 0;
  return paraXml.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (runXml) => {
    const ri = runInfos[allIdx++];
    if (!ri || !ri.hasText) return runXml;

    const a = assignments[textIdx++];
    if (!a || a.keep) return runXml;

    const newText = a.text;
    let tCount = 0;
    return runXml.replace(/(<w:t[^>]*>)[^<]*(<\/w:t>)/g, (_, open, close) => {
      tCount++;
      if (tCount === 1) {
        let tag = open;
        if (newText.includes(" ") && !tag.includes("preserve")) {
          tag = tag.replace("<w:t", '<w:t xml:space="preserve"');
        }
        return tag + xmlEscape(newText) + close;
      }
      return open + close;
    });
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MAIN PROCESSING
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const extractItems = $("Extract & Route").all();
const extractByName = {};
for (const e of extractItems) {
  if (e.json.file_name) extractByName[e.json.file_name] = e.json;
}

for (let idx = 0; idx < items.length; idx++) {
  const item = items[idx];

  const itemFileName = item.json.file_name;
  const extractData =
    (itemFileName && extractByName[itemFileName]) ||
    extractItems[idx]?.json ||
    extractItems[0].json;

  const fileName =
    "MT - Spanish " + (itemFileName || extractData.file_name || "unknown");
  const originalDocx = item.json.originalDocx || extractData.originalDocx;

  if (!originalDocx) {
    results.push({
      json: {
        file_name: fileName,
        fix_status: "NO_DOCX_DATA",
        error: "originalDocx not found on input or Extract & Route",
      },
    });
    continue;
  }

  const buffer = Buffer.from(originalDocx, "base64");

  // Parse translations from AI output: "[INDEX] translation text"
  const translationsByIndex = {};
  const aiOutput =
    item.json.translated_text || item.json.output || item.json.text || "";
  const lines = aiOutput.split("\n");

  for (const line of lines) {
    const m = line.match(/^\[(\d+)\]\s*(.+)$/);
    if (m) {
      translationsByIndex[parseInt(m[1])] = m[2].trim();
    }
  }

  const translationCount = Object.keys(translationsByIndex).length;
  if (translationCount === 0) {
    results.push({
      json: {
        file_name: fileName,
        fix_status: "NO_TRANSLATIONS_PARSED",
        error: "AI output had no [INDEX] formatted lines",
      },
      binary: {
        data: {
          data: buffer.toString("base64"),
          fileName: fileName + ".docx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        },
      },
    });
    continue;
  }

  const zip = parseZip(buffer);
  if (!zip) {
    results.push({
      json: { file_name: fileName, fix_status: "ZIP_PARSE_ERROR" },
      binary: {
        data: {
          data: buffer.toString("base64"),
          fileName: fileName + ".docx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        },
      },
    });
    continue;
  }

  try {
    const modifiedData = new Map();
    const xmlPattern = /^word\/(document|header\d*|footer\d*)\.xml$/;
    let globalParaIndex = 0;

    const xmlEntries = zip.entries
      .filter((e) => xmlPattern.test(e.name))
      .sort((a, b) => {
        if (a.name === "word/document.xml") return -1;
        if (b.name === "word/document.xml") return 1;
        return a.name.localeCompare(b.name);
      });

    for (const entry of xmlEntries) {
      const origXml = extractFile(buffer, entry).toString("utf-8");
      let xml = origXml;
      let changed = false;

      // Replace paragraphs BY INDEX
      xml = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (paraXml) => {
        const currentIndex = globalParaIndex++;
        const translation = translationsByIndex[currentIndex];

        if (!translation) return paraXml;

        // Extract current text to verify it has content
        const tMatches = [...paraXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)];
        const currentText = tMatches
          .map((m) => m[1])
          .join("")
          .trim();
        if (!currentText || currentText.length < 2) return paraXml;

        // ━━━ SKIP structural elements that can't be rebuilt ━━━
        if (/<m:oMath/.test(paraXml) ||
            /<w:drawing/.test(paraXml) ||
            /<mc:AlternateContent/.test(paraXml) ||
            /<w:object/.test(paraXml)) {
          return paraXml;
        }

        // ━━━ STEP 1: Detect mixed bold ━━━
        let workingPara = paraXml;
        const mixedBold = hasMixedBold(paraXml);

        // ━━━ STEP 2: Try vertAlign-aware replacement ━━━
        if (/<w:vertAlign\s+w:val="(superscript|subscript)"/.test(workingPara)) {
          const result = replaceVertAlignParagraph(workingPara, translation);
          if (result) {
            if (result !== paraXml) changed = true;
            return result;
          }
        }

        // ━━━ STEP 2.5: Try mixed-bold label:value replacement ━━━
        if (mixedBold) {
          const boldResult = replaceMixedBoldParagraph(workingPara, translation);
          if (boldResult) {
            if (boldResult !== paraXml) changed = true;
            return boldResult;
          }
        }

        // ━━━ STEP 3: Standard fallback (collapse to first run) ━━━
        const newPara = collapseToFirstRun(workingPara, translation);

        if (newPara !== paraXml) changed = true;
        return newPara;
      });

      // Apply w/w → p/p etc.
      for (const [from, to] of [
        ["w/w", "p/p"],
        ["W/W", "P/P"],
        ["w/v", "p/v"],
        ["W/V", "P/V"],
      ]) {
        if (xml.includes(from)) {
          xml = xml.split(from).join(to);
          changed = true;
        }
      }

      // Restore table widths from original
      if (changed) {
        const origWidths = [];
        let tcwM;
        const tcwRe = /<w:tcW\s[^>]*\/>/g;
        while ((tcwM = tcwRe.exec(origXml)) !== null) origWidths.push(tcwM[0]);
        if (origWidths.length > 0) {
          let wIdx = 0;
          xml = xml.replace(/<w:tcW\s[^>]*\/>/g, () =>
            wIdx < origWidths.length ? origWidths[wIdx++] : "",
          );
        }
      }

      // SIZE SAFETY VALVE
      if (changed && xml.length > origXml.length * 2) {
        xml = origXml;
        changed = false;
      }

      if (changed) modifiedData.set(entry.name, Buffer.from(xml, "utf-8"));
    }

    if (modifiedData.size === 0) {
      results.push({
        json: {
          file_name: fileName,
          fix_status: "PASSTHROUGH_NO_CHANGE",
          translations_parsed: translationCount,
        },
        binary: {
          data: {
            data: buffer.toString("base64"),
            fileName: fileName + ".docx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        },
      });
      continue;
    }

    // === REBUILD ZIP ===
    const sortedEntries = [...zip.entries].sort(
      (a, b) => a.localOffset - b.localOffset,
    );
    const parts = [];
    let offset = 0;
    const newOffsets = {};

    for (let j = 0; j < sortedEntries.length; j++) {
      const entry = sortedEntries[j];
      const start = entry.localOffset;
      const end =
        j + 1 < sortedEntries.length
          ? sortedEntries[j + 1].localOffset
          : zip.cdOffset;
      newOffsets[entry.name] = offset;

      if (modifiedData.has(entry.name)) {
        const newXml = modifiedData.get(entry.name);
        const newCrc = crc32Calc(newXml);
        const lNameLen = buffer.readUInt16LE(start + 26);
        const lExtraLen = buffer.readUInt16LE(start + 28);
        const headerSize = 30 + lNameLen + lExtraLen;
        const newHeader = Buffer.from(buffer.slice(start, start + headerSize));
        const compMethod = buffer.readUInt16LE(start + 8);
        const newComp =
          compMethod === 0
            ? newXml
            : zlib
              ? zlib.deflateRawSync(newXml)
              : newXml;
        newHeader.writeUInt32LE(newCrc, 14);
        newHeader.writeUInt32LE(newComp.length, 18);
        newHeader.writeUInt32LE(newXml.length, 22);
        parts.push(newHeader, newComp);
        offset += newHeader.length + newComp.length;
      } else {
        const chunk = buffer.slice(start, end);
        parts.push(chunk);
        offset += chunk.length;
      }
    }

    const cdStart = offset;
    const cdParts = [];
    for (const entry of zip.entries) {
      const cd = Buffer.from(
        buffer.slice(entry.cdOffset, entry.cdOffset + entry.cdSize),
      );
      cd.writeUInt32LE(newOffsets[entry.name], 42);
      if (modifiedData.has(entry.name)) {
        const newXml = modifiedData.get(entry.name);
        const newCrc = crc32Calc(newXml);
        const compMethod = buffer.readUInt16LE(entry.localOffset + 8);
        const newComp =
          compMethod === 0
            ? newXml
            : zlib
              ? zlib.deflateRawSync(newXml)
              : newXml;
        cd.writeUInt32LE(newCrc, 16);
        cd.writeUInt32LE(newComp.length, 20);
        cd.writeUInt32LE(newXml.length, 24);
      }
      cdParts.push(cd);
    }
    const cdBuf = Buffer.concat(cdParts);
    offset += cdBuf.length;
    const eocdBuf = Buffer.from(buffer.slice(zip.eocd));
    eocdBuf.writeUInt32LE(cdBuf.length, 12);
    eocdBuf.writeUInt32LE(cdStart, 16);
    const result = Buffer.concat([...parts, cdBuf, eocdBuf]);

    results.push({
      json: {
        file_name: fileName,
        fix_status: "TRANSLATED",
        translations_parsed: translationCount,
        xml_files_modified: modifiedData.size,
      },
      binary: {
        data: {
          data: result.toString("base64"),
          fileName: fileName + ".docx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        },
      },
    });
  } catch (e) {
    results.push({
      json: {
        file_name: fileName,
        fix_status: "ERROR",
        error: String(e && e.message ? e.message : e),
      },
      binary: {
        data: {
          data: buffer.toString("base64"),
          fileName: fileName + ".docx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        },
      },
    });
  }
}

return results;

