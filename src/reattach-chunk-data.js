// n8n Code node: "Reattach Chunk Data"
// REATTACH CHUNK DATA — inside Chunk Loop, after Large Translate
const item = $input.first();
const chunkData = $("Chunk Loop").first().json;

return [
  {
    json: {
      file_name: chunkData.file_name,
      chunk_index: chunkData.chunk_index,
      // DO NOT include originalDocx/text_paragraphs — too large for loop!
      paragraph_count: chunkData.paragraph_count,
      total_paragraphs: chunkData.total_paragraphs,
      doc_type: chunkData.doc_type,
      output: item.json.output || item.json.text || "",
    },
  },
];

