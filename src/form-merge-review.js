// n8n Code node: "Merge Review"
// MERGE REVIEW — combines all review chunk outputs into one review

const items = $input.all();

let allIssues = [];
let totalCritical = 0;
let totalMajor = 0;

for (const item of items) {
  try {
    const raw = item.json.output || item.json.response || "{}";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) continue;

    const review = JSON.parse(jsonMatch[0]);
    if (review.issues && review.issues.length > 0) {
      allIssues = allIssues.concat(review.issues);
    }
    totalCritical += review.critical_issues || 0;
    totalMajor += review.major_issues || 0;
  } catch (e) {}
}

allIssues.forEach((issue, idx) => { issue.id = idx + 1; });

const mergedReview = {
  total_issues: allIssues.length,
  critical_issues: totalCritical,
  major_issues: totalMajor,
  issues: allIssues,
  verdict: allIssues.length > 0 ? "FIX" : "PASS",
};

// GET METADATA — Split Review (after Wait2), fallback to loop items
let src;
try {
  src = $("Split Review").first().json;
} catch (e) {
  src = items[0].json;
}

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

