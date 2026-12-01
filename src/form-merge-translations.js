// n8n Code node: "Merge Translations"
// MERGE TRANSLATIONS — combines all chunk translations into one map
// + POST-PROCESSING: fixes known stubborn AI translation patterns
// + LINE COUNT VALIDATION: detects and fills missing lines

const items = $input.all();

// All items share the same file metadata — take from first
const first = items[0].json;

// Get the English source for cross-referencing
let indexedText = "";
try {
  indexedText = first.indexed_text || $("Extract & Route").first().json.indexed_text || "";
} catch(e) {}

// Build English source lookup: { index: "english text" }
const englishMap = {};
for (const line of indexedText.split("\n")) {
  const m = line.match(/^\[(\d+)\]\s(.*)$/);
  if (m) englishMap[m[1]] = m[2];
}

// Combine all AI outputs into one translation text
let allTranslations = items
  .sort((a, b) => (a.json.chunk_index || 0) - (b.json.chunk_index || 0))
  .map((item) => item.json.output || item.json.response || "")
  .join("\n");

// ━━━ POST-PROCESSING: Fix human-reviewer-approved term corrections ━━━
// Each fix checks the English source before replacing (safe, no false positives)

allTranslations = allTranslations.split("\n").map(line => {
  const m = line.match(/^\[(\d+)\]\s(.*)$/);
  if (!m) return line;

  const idx = m[1];
  let spanishText = m[2];
  const englishText = englishMap[idx] || "";

  // Fix 1: "Frequently Asked Questions" → "Preguntas frecuentes" (NOT "Muy frecuentes")
  if (/Frequently Asked Questions/i.test(englishText) && /Muy frecuentes/i.test(spanishText)) {
    return `[${idx}] Preguntas frecuentes`;
  }

  // Fix 2: QS/Q.S./q.s. → c.s.p.
  if (/\bq\.?s\.?\b/i.test(englishText)) {
    spanishText = spanishText.replace(/\bc\.s\.(?!p\.)/g, "c.s.p.");
    spanishText = spanishText.replace(/\bq\.s\.\b/gi, "c.s.p.");
    spanishText = spanishText.replace(/\bQS\b/g, "c.s.p.");
  }

  // Fix 3: Albendazole gender — "La albenzola" → "El albendazol"
  if (/albendazol/i.test(englishText)) {
    spanishText = spanishText.replace(/\bLa albenzola\b/gi, "El albendazol");
    spanishText = spanishText.replace(/\bla albenzola\b/gi, "el albendazol");
    spanishText = spanishText.replace(/\bLa albendazol\b/gi, "El albendazol");
    spanishText = spanishText.replace(/\bla albendazol\b/gi, "el albendazol");
    spanishText = spanishText.replace(/\balbenzola\b/gi, "albendazol");
  }

  // Fix 4: Dry orange flavor → Aroma de naranja en polvo
  if (/dry orange flavor/i.test(englishText)) {
    spanishText = spanishText.replace(/sabor de naranja seco/gi, "Aroma de naranja en polvo");
  }

  // Fix 5: Pellets → Pellets o microgránulos
  if (/\bpellets\b/i.test(englishText) && /\bpellets\b/i.test(spanishText) && !/microgránulos/i.test(spanishText)) {
    spanishText = spanishText.replace(/\bpellets\b/gi, "Pellets o microgránulos");
  }

  // Fix 6: Tablets → Comprimidos (never "tabletas")
  if (/\btablets?\b/i.test(englishText)) {
    spanishText = spanishText.replace(/\btabletas\b/gi, "comprimidos");
    spanishText = spanishText.replace(/\btableta\b/gi, "comprimido");
  }

  if (spanishText !== m[2]) return `[${idx}] ${spanishText}`;
  return line;
}).join("\n");

// ━━━ LINE COUNT VALIDATION ━━━
// Detect which [INDEX] lines from English are missing in Spanish
const expectedIndices = Object.keys(englishMap).map(Number).sort((a, b) => a - b);
const translatedIndices = new Set();
for (const line of allTranslations.split("\n")) {
  const m = line.match(/^\[(\d+)\]/);
  if (m) translatedIndices.add(Number(m[1]));
}

const missingIndices = expectedIndices.filter(i => !translatedIndices.has(i));
const missingCount = missingIndices.length;
const totalExpected = expectedIndices.length;
const coveragePercent = totalExpected > 0
  ? Math.round(((totalExpected - missingCount) / totalExpected) * 100)
  : 100;

// If lines are missing, append original English as fallback (better than blank)
if (missingCount > 0 && missingCount <= 50) {
  const fallbackLines = missingIndices.map(i => `[${i}] ${englishMap[i]}`);
  allTranslations = allTranslations + "\n" + fallbackLines.join("\n");
}

return [
  {
    json: {
      file_name: first.file_name,
      translated_text: allTranslations,
      indexed_text: indexedText,
      originalDocx: first.originalDocx,
      text_paragraphs: first.text_paragraphs,
      paragraph_count: first.paragraph_count,
      total_paragraphs: first.total_paragraphs,
      doc_type: first.doc_type,
      translation_coverage: coveragePercent + "%",
      missing_line_count: missingCount,
      missing_lines: missingIndices.slice(0, 20).join(", "),
    },
  },
];

