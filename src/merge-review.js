// n8n Code node: "Merge Review"
// MERGE REVIEW — combines all review chunk outputs into one review
// + prepends deterministic [Auto-QA] issues
// RULE: only literal node names in $("...") — a variable forces the task runner to load ALL node data

const items = $input.all();

let allIssues = [];
let totalCritical = 0;
let totalMajor = 0;

for (const item of items) {
  try {
    const raw = item.json.output || item.json.response || "{}";
    const s = raw.indexOf("{");
    const e = raw.lastIndexOf("}");
    if (s === -1 || e <= s) continue;
    const review = JSON.parse(raw.slice(s, e + 1));
    if (Array.isArray(review.issues) && review.issues.length) {
      allIssues = allIssues.concat(review.issues);
    }
    totalCritical += review.critical_issues || 0;
    totalMajor += review.major_issues || 0;
  } catch (err) {}
}

// ━━━ Metadata + Auto-QA: large path → Merge Translations, small path → Reattach Data ━━━
let src = null;
try {
  const j = $("Merge Translations").first().json;
  if (j && j.translated_text) src = j;
} catch (err) {}
if (!src) {
  try {
    const j = $("Reattach Data").first().json;
    if (j && j.translated_text) src = j;
  } catch (err) {}
}
if (!src) throw new Error("Merge Review: no metadata from Merge Translations or Reattach Data");

let qaIssues = [];
try { qaIssues = JSON.parse(src.qa_issues || "[]"); } catch (err) {}
for (const q of qaIssues) {
  if (q.severity === "Critical") totalCritical++;
  else totalMajor++;
}
allIssues = qaIssues.concat(allIssues);
allIssues.forEach((issue, idx) => { issue.id = idx + 1; });

const mergedReview = {
  total_issues: allIssues.length,
  critical_issues: totalCritical,
  major_issues: totalMajor,
  auto_qa_issues: qaIssues.length,
  issues: allIssues,
  verdict: allIssues.length > 0 ? "FIX" : "PASS",
};

return [{
  json: {
    file_name: src.file_name || "unknown",
    translated_text: src.translated_text || "",
    indexed_text: src.indexed_text || "",
    originalDocx: src.originalDocx || "",
    text_paragraphs: src.text_paragraphs || "",
    paragraph_count: src.paragraph_count || 0,
    total_paragraphs: src.total_paragraphs || 0,
    doc_type: src.doc_type || "",
    review_verdict: mergedReview.verdict,
    review_output: JSON.stringify(mergedReview),
    total_issues: mergedReview.total_issues,
    retry_count: 0,
  },
}];

