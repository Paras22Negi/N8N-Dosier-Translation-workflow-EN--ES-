// n8n Code node: "Split Chunks"
// SPLIT CHUNKS — breaks large file into 120-paragraph chunks for translation loop

const items = $input.all();
const results = [];

for (const item of items) {
  const textParas = JSON.parse(item.json.text_paragraphs);
  const CHUNK_SIZE = 120;

  for (let i = 0; i < textParas.length; i += CHUNK_SIZE) {
    const chunk = textParas.slice(i, i + CHUNK_SIZE);
    const chunkIndex = Math.floor(i / CHUNK_SIZE);
    const totalChunks = Math.ceil(textParas.length / CHUNK_SIZE);

    // Context: 5 paragraphs before this chunk for continuity
    const contextBefore =
      i > 0
        ? textParas
            .slice(Math.max(0, i - 10), i)
            .map((p) => `[${p.index}] ${p.text}`)
            .join("\n")
        : "(This is the beginning of the document)";

    const chunkText = chunk.map((p) => `[${p.index}] ${p.text}`).join("\n");

    results.push({
      json: {
        file_name: item.json.file_name,
        chunk_index: chunkIndex,
        total_chunks: totalChunks,
        chunk_text: chunkText,
        chunk_size: chunk.length,
        context_before: contextBefore,
        context_summary: item.json.context_summary,
        doc_type: item.json.doc_type,
        // Pass these through for Merge + Prepare File later
        originalDocx: item.json.originalDocx,
        indexed_text: item.json.indexed_text,
        text_paragraphs: item.json.text_paragraphs,
        paragraph_count: item.json.paragraph_count,
        total_paragraphs: item.json.total_paragraphs,
      },
    });
  }
}

return results;
