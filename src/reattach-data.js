// n8n Code node: "Reattach Data"
// REATTACH DATA — re-adds file metadata stripped by AI Agent
// + POST-PROCESSING: fixes known stubborn AI translation patterns
// + DETERMINISTIC QA: number formats, NLT/NMT, changed numbers, untranslated lines
const items = $input.all();
const extractItems = $("Extract & Route").all();

// Filter to only small items (is_small === true)
const smallItems = extractItems.filter(e => e.json.is_small === true);

return items.map((item, itemIdx) => {
  const smallData = smallItems[itemIdx]?.json || {};
  let allTranslations = item.json.output || item.json.text || "";

  // Build English source lookup for post-processing
  const englishMap = {};
  const indexedText = smallData.indexed_text || "";
  for (const line of indexedText.split("\n")) {
    const m = line.match(/^\[(\d+)\]\s(.*)$/);
    if (m) englishMap[m[1]] = m[2];
  }

  // ━━━ POST-PROCESSING: Fix human-reviewer-approved term corrections ━━━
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

  // Fix 7: Vial(s) → vial / viales (never "frasco(s)" — frasco = bottle)
  if (/\bvials?\b/i.test(englishText) && !/\bbottles?\b/i.test(englishText)) {
    const keepCase = (src, out) => (src[0] === src[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out);
    spanishText = spanishText.replace(/\bfrascos[ -]ampolla\b/gi, (w) => keepCase(w, "viales"));
    spanishText = spanishText.replace(/\bfrasco[ -]ampolla\b/gi, (w) => keepCase(w, "vial"));
    spanishText = spanishText.replace(/\bfrascos\b/gi, (w) => keepCase(w, "viales"));
    spanishText = spanishText.replace(/\bfrasco\b/gi, (w) => keepCase(w, "vial"));
  }

  // Fix 8: Biconvex ↔ biconcave guard (opposite tablet geometry)
  if (/\bbiconvex/i.test(englishText) && !/\bbiconcav/i.test(englishText)) {
    spanishText = spanishText.replace(/bicóncav([oa]s?)/gi, (w, g) => (w[0] === "B" ? "Biconvex" : "biconvex") + g);
  }
  if (/\bbiconcav/i.test(englishText) && !/\bbiconvex/i.test(englishText)) {
    spanishText = spanishText.replace(/biconvex([oa]s?)/gi, (w, g) => (w[0] === "B" ? "Bicóncav" : "bicóncav") + g);
  }

    if (spanishText !== m[2]) return `[${idx}] ${spanishText}`;
    return line;
  }).join("\n");

// ━━━ DETERMINISTIC QA (runs after term fixes) ━━━
// A. Restores source number formats (100.000 → 100,000 | 3,00 → 3.00 | "0,9 %" → "0.9%")
// B. Restores NLT/NMT token order when the translator reversed them (auto-fix + flag)
// C. Flags NLT/NMT count mismatches, changed numbers, untranslated lines
const qaIssues = [];
const QA_NUM = /\d+(?:[.,]\d+)*/g;
const qaSwapSep = (s) => s.replace(/[.,]/g, (c) => (c === "." ? "," : "."));
const qaEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const QA_SUP = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9" };
// compares digit runs only, so separator style / list spacing ("12,18" vs "12, 18") is not flagged
const qaNums = (s) => (s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g, (c) => QA_SUP[c]).match(/\d+/g) || []).slice().sort().join(" | ");
const QA_LIM = /\b(NLT|NMT)\b|\bno menos de\b|\bno más de\b/gi;
const qaLimTok = (t) => (/^NLT$|^no menos de$/i.test(t) ? "NLT" : "NMT");

allTranslations = allTranslations.split("\n").map((line) => {
  const m = line.match(/^\[(\d+)\]\s(.*)$/);
  if (!m) return line;
  const idx = m[1];
  const en = englishMap[idx];
  if (en === undefined) return line;
  const before = m[2];
  let es = before;

  // A. Number format restore — only swaps a number the source actually contains
  for (const n of new Set(en.match(QA_NUM) || [])) {
    if (!/[.,]/.test(n)) continue;
    const v = qaSwapSep(n);
    if (v === n || en.includes(v)) continue;
    es = es.replace(new RegExp("(?<![\\d.,])" + qaEsc(v) + "(?![.,]?\\d)", "g"), n);
  }
  if (/\d%/.test(en) && !/\d %/.test(en)) es = es.replace(/(\d) %/g, "$1%");

  // B/C. NLT / NMT
  const enT = en.match(/\b(NLT|NMT)\b/g) || [];
  let esT = es.match(/\b(NLT|NMT)\b/g) || [];
  // Spelled-out limits ("No menos de"/"No más de") in the SAME direction as source → restore tokens
  if (enT.length && esT.length < enT.length) {
    const seq = (es.match(QA_LIM) || []).map(qaLimTok);
    if (seq.join() === enT.join()) {
      es = es.replace(QA_LIM, (t) => qaLimTok(t));
      esT = es.match(/\b(NLT|NMT)\b/g) || [];
    }
  }
  if (enT.length && enT.length === esT.length && enT.join() !== esT.join()) {
    let k = 0;
    es = es.replace(/\b(NLT|NMT)\b/g, () => enT[k++]);
    qaIssues.push({
      severity: "Major", category: "Terminology Error", line_index: Number(idx),
      english_text: en, spanish_text: before,
      description: "[Auto-QA] NLT/NMT reversed by translator — auto-corrected to match source. Verify line.",
      suggested_fix: es,
    });
  } else if (enT.length !== esT.length) {
    qaIssues.push({
      severity: "Critical", category: "Terminology Error", line_index: Number(idx),
      english_text: en, spanish_text: es,
      description: `[Auto-QA] NLT/NMT count mismatch (source ${enT.length}, translation ${esT.length}) — limit may be reversed, dropped or spelled out. Manual check required.`,
      suggested_fix: "Copy NLT/NMT exactly as in source",
    });
  }

  // C. Numbers must match source after format restore
  const nEn = qaNums(en), nEs = qaNums(es);
  if (nEn !== nEs) {
    qaIssues.push({
      severity: "Major", category: "Translation Error", line_index: Number(idx),
      english_text: en, spanish_text: es,
      description: `[Auto-QA] Numbers differ from source. EN: [${nEn}] ES: [${nEs}]`,
      suggested_fix: "Numbers must be identical to source",
    });
  }

  // C. Untranslated line (identical to English and contains real English words)
  if (es.trim() === en.trim() && !/https?:\/\/|www\./i.test(en) && (en.match(/\b[a-z]{3,}\b/g) || []).length >= 3) {
    qaIssues.push({
      severity: "Major", category: "Missing Content", line_index: Number(idx),
      english_text: en, spanish_text: es,
      description: "[Auto-QA] Line left untranslated (identical to English source).",
      suggested_fix: "Translate line",
    });
  }

  return es !== before ? `[${idx}] ${es}` : line;
}).join("\n");
const qaIssuesCapped = qaIssues.slice(0, 100);

  return {
    json: {
      ...smallData,
      translated_text: allTranslations,
      qa_issue_count: qaIssues.length,
      qa_issues: JSON.stringify(qaIssuesCapped),
    }
  };
});

