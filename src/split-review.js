// n8n Code node: "Split Review"
// SPLIT REVIEW — breaks English + Spanish text into chunks for AI Reviewer
// Keeps each chunk under ~12,000 tokens (~500 lines per chunk)

const LINES_PER_CHUNK = 150;
const item = $input.first().json;

const englishLines = (item.indexed_text || "").split("\n").filter(l => l.trim());
const spanishLines = (item.translated_text || "").split("\n").filter(l => l.trim());

const totalLines = Math.max(englishLines.length, spanishLines.length);
const totalChunks = Math.ceil(totalLines / LINES_PER_CHUNK);

const chunks = [];
for (let i = 0; i < totalChunks; i++) {
  const start = i * LINES_PER_CHUNK;
  const end = Math.min(start + LINES_PER_CHUNK, totalLines);
  
  chunks.push({
    json: {
      english_chunk: englishLines.slice(start, end).join("\n"),
      spanish_chunk: spanishLines.slice(start, end).join("\n"),
      chunk_index: i,
      total_review_chunks: totalChunks,
      chunk_range: `lines ${start}-${end} of ${totalLines}`,
      // Pass through all metadata
      file_name: item.file_name,
      translated_text: item.translated_text,
      indexed_text: item.indexed_text,
      originalDocx: item.originalDocx,
      text_paragraphs: item.text_paragraphs,
      paragraph_count: item.paragraph_count,
      total_paragraphs: item.total_paragraphs,
      doc_type: item.doc_type,
    },
  });
}

return chunks;

