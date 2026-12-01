// n8n Code node: "Prepare Callback"
// PREPARE CALLBACK — get file info + AI review comments for Creator
const uploadData = $input.first().json;

// Get webhook data
let webhookData = {};
try { webhookData = $("Webhook").first().json.body || {}; } catch(e) {}

// Get file ID from upload response
const permalink = uploadData?.data?.[0]?.attributes?.Permalink 
  || uploadData?.data?.attributes?.Permalink 
  || uploadData?.Permalink || "";
const fileId = permalink.split("/file/")[1] || permalink.split("/").pop() || "";

// Get AI review comments from Parse Review
let aiReviewComments = "No issues found";
try {
  const parseReview = $("Parse Review").first().json;
  if (parseReview && parseReview.review_output) {
    const review = JSON.parse(parseReview.review_output);
    if (review.total_issues > 0 && review.issues && review.issues.length > 0) {
      aiReviewComments = review.issues.map(issue => 
        `[${issue.severity}] Line ${issue.line_index}: ${issue.description}` +
        (issue.suggested_fix ? `\nSuggested fix: ${issue.suggested_fix}` : "")
      ).join("\n\n");
    }
  }
} catch(e) {
  // If Parse Review can't be accessed, keep default
}

return [{
  json: {
    translated_file_id: fileId,
    translated_file_url: permalink,
    translated_download_url:
      "https://workdrive.zoho.com/api/v1/download/" + fileId,
    ai_review_comments: aiReviewComments,
    record_id: webhookData.record_id,
    status: "completed"
  }
}];

