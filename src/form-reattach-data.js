// n8n Code node: "Reattach Data"
// REATTACH DATA — re-adds file metadata stripped by AI Agent
// + POST-PROCESSING: fixes known stubborn AI translation patterns
const items = $input.all();
const extractItems = $("Extract & Route").all();

// Filter to only small items (is_small === true)
const smallItems = extractItems.filter(e => e.json.is_small === true);

return items.map((item, idx) => {
  const smallData = smallItems[idx]?.json || {};
  let translatedText = item.json.output || item.json.text || "";

  // Build English source lookup for post-processing
  const englishMap = {};
  const indexedText = smallData.indexed_text || "";
  for (const line of indexedText.split("\n")) {
    const m = line.match(/^\[(\d+)\]\s(.*)$/);
    if (m) englishMap[m[1]] = m[2];
  }

  // ━━━ POST-PROCESSING: Fix human-reviewer-approved term corrections ━━━
  translatedText = translatedText.split("\n").map(line => {
    const m = line.match(/^\[(\d+)\]\s(.*)$/);
    if (!m) return line;

    const lineIdx = m[1];
    let spanishText = m[2];
    const englishText = englishMap[lineIdx] || "";

    // Fix 1: "Frequently Asked Questions" → "Preguntas frecuentes"
    if (/Frequently Asked Questions/i.test(englishText) && /Muy frecuentes/i.test(spanishText)) {
      return `[${lineIdx}] Preguntas frecuentes`;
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

    if (spanishText !== m[2]) return `[${lineIdx}] ${spanishText}`;
    return line;
  }).join("\n");

  return {
    json: {
      ...smallData,
      translated_text: translatedText,
    }
  };
});

