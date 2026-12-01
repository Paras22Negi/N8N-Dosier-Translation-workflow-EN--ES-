// n8n Code node: "Parse Review"
const item = $input.first();

// ━━━ NEW: Handle Merge Review input (already parsed) ━━━
if (item.json.review_output && item.json.review_verdict) {
  return [{
    json: {
      file_name: item.json.file_name,
      translated_text: item.json.translated_text,
      originalDocx: item.json.originalDocx,
      text_paragraphs: item.json.text_paragraphs,
      paragraph_count: item.json.paragraph_count,
      total_paragraphs: item.json.total_paragraphs,
      doc_type: item.json.doc_type,
      indexed_text: item.json.indexed_text,
      review_verdict: item.json.review_verdict,
      review_output: item.json.review_output,
      total_issues: item.json.total_issues || 0,
      retry_count: item.json.retry_count || 0,
    },
  }];
}

// ━━━ LEGACY: Parse raw AI Reviewer output ━━━
const raw = item.json.output || item.json.text || "";

let review;
try {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  review = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
} catch (e) {
  review = {
    verdict: "FIX",
    total_issues: 1,
    issues: [
      { description: "Parse failed: " + e.message, severity: "Critical" },
    ],
  };
}

let translatedText = "";
let retryCount = 0;

try {
  const fe = $("Apply Fixes1").last().json;
  translatedText = fe.translated_text || "";
  retryCount = fe.retry_count || 0;
} catch (e) {}

if (!translatedText) {
  try {
    translatedText = $("Reattach Data").first().json.translated_text || "";
  } catch (e) {}
}

if (!translatedText) {
  try {
    translatedText = $("Merge Translations").first().json.translated_text || "";
  } catch (e) {}
}

let extractData = {};
try {
  extractData = $("Extract & Route").first().json || {};
} catch (e) {}

let originalDocx = "";
let fileName = "";
let textParagraphs = "";
let paragraphCount = 0;
let totalParagraphs = 0;
let docType = "";

try {
  originalDocx = extractData.originalDocx || "";
  fileName = extractData.file_name || "";
  textParagraphs = extractData.text_paragraphs || "";
  paragraphCount = extractData.paragraph_count || 0;
  totalParagraphs = extractData.total_paragraphs || 0;
  docType = extractData.doc_type || "";
} catch (e) {}

let finalTranslatedText = translatedText;
let finalIndexedText = extractData.indexed_text || "";

try {
  const filterData = $("Filter for Retry").last().json;
  if (filterData && filterData.full_translated_text) {
    finalTranslatedText = filterData.full_translated_text;
    finalIndexedText = filterData.full_indexed_text || finalIndexedText;
  }
} catch (e) {}

return [
  {
    json: {
      file_name: fileName,
      translated_text: finalTranslatedText,
      originalDocx: originalDocx,
      text_paragraphs: textParagraphs,
      paragraph_count: paragraphCount,
      total_paragraphs: totalParagraphs,
      doc_type: docType,
      indexed_text: finalIndexedText,
      review_verdict:
        review.verdict || (review.total_issues > 0 ? "FIX" : "PASS"),
      review_output: JSON.stringify(review),
      total_issues: review.total_issues || 0,
      retry_count: retryCount,
    },
  },
];

