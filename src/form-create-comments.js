// n8n Code node: "Create Comments"
const item = $input.first().json;
const fullComment = item.ai_review_comments || "";

// Split by issue markers — each entry starts with [Critical], [Warning], [Info], [Minor], etc.
const issuePattern = /(?=\[(Critical|Warning|Info|Minor|Suggestion)\])/g;
const issues = fullComment.split(issuePattern).map(s => s.trim()).filter(s => s.length > 0);

// If the whole thing fits in one comment, send it as-is
if (fullComment.length <= 1250) {
  return [{ json: { ...item, comment_chunk: "🤖 AI Translation Review:\n\n" + fullComment } }];
}

// Group individual issues into chunks of max 1250 chars
const chunks = [];
let currentChunk = "";

for (const issue of issues) {
  const separator = currentChunk.length > 0 ? "\n\n" : "";
  
  // If a single issue itself is > 1250 chars, force-split it at a sentence boundary
  if (issue.length > 1250) {
    if (currentChunk.trim()) {
      chunks.push(currentChunk.trim());
      currentChunk = "";
    }
    // Break the oversized issue at the last ". " before 1250 chars
    let remaining = issue;
    while (remaining.length > 1250) {
      let cutAt = remaining.lastIndexOf(". ", 1250);
      if (cutAt === -1) cutAt = 1250; // no sentence boundary, hard cut
      chunks.push(remaining.slice(0, cutAt + 1).trim());
      remaining = remaining.slice(cutAt + 1).trim();
    }
    currentChunk = remaining;
    continue;
  }

  if ((currentChunk + separator + issue).length > 1250) {
    if (currentChunk.trim()) chunks.push(currentChunk.trim());
    currentChunk = issue;
  } else {
    currentChunk += separator + issue;
  }
}
if (currentChunk.trim()) chunks.push(currentChunk.trim());

// Return one n8n item per chunk so the HTTP node loops automatically
return chunks.map((chunk, index) => ({
  json: {
    ...item,
    comment_chunk: `🤖 AI Review (Part ${index + 1}/${chunks.length}):\n\n` + chunk
  }
}));

