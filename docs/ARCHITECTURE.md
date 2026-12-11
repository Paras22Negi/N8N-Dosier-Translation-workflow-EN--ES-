# Architecture

Both workflows share the same core pipeline (sections 2–6). They differ in how they start (section 1) and how
they report back (section 7).

## 1. Intake

| | Library (admin) | Self-service form |
|---|---|---|
| Trigger | Deluge on a document-library record posts to the n8n webhook | Deluge `on success` of the translation form posts to the webhook |
| Payload | `record_id`, `writer_download_url`, `destination_folder` | `record_id`, `file_id`, `destination_folder`, `workdrive_link` |
| Pre-checks | Record already validated in the library | Deluge `on validate` extracts the file ID from the link and calls the WorkDrive API. Inaccessible files are rejected at submit time |

**Dedup Guard** (`src/dedup-guard.js`). Zoho can fire the same webhook twice. The guard stores each
`file_id` in workflow static data and drops repeats for 30 minutes.

## 2. Setup

- **Get Glossary:** reads the terminology Data Table and formats it into the prompt as `english → spanish | note`.
- **Token rows:** read Zoho access tokens that a separate refresher workflow keeps current. No token logic lives in this workflow.

## 3. Extract & route (`src/extract-route.js`)

1. Downloads the DOCX and unzips it in memory (`zlib`, a hand-written central-directory reader; no npm packages). On self-hosted n8n, Code nodes must be allowed the built-in module: `NODE_FUNCTION_ALLOW_BUILTIN=zlib`.
2. Reads `word/document.xml` and indexes every paragraph that contains text.
3. Detects the document type from the content (CoA, MSDS, PIL, SmPC, etc.).
4. Builds a **context summary**: the first 100 and last 30 paragraphs. Every chunk gets this summary, so a chunk in the middle of a document still knows what product and document type it belongs to.
5. Sets `is_small = paragraphs ≤ 200`.

## 4. Translate

| Path | How |
|---|---|
| Small | One agent call with all numbered lines |
| Large | `Split Chunks` makes 120-paragraph chunks. A `SplitInBatches` loop translates each chunk, with the prompt header `CHUNK n of N, expected output EXACTLY k lines`. `Reattach Chunk Data` restores the metadata the agent strips |

- **Models:** DeepSeek V4.1 Flash (primary) and Qwen 3.7 Flash (fallback), temperature 0, via OpenRouter.
- **Pacing:** `Wait3` (30 s) between chunks. `Wait2` before review scales with size: `clamp(10, ceil(paragraphs/80)×5, 60)` s.

## 5. Merge and deterministic QA (`src/merge-translations.js`, `src/reattach-data.js`)

**Reviewer-approved term fixes.** Each fix runs only if the English source contains the trigger term:
- FAQ wording
- `q.s. → c.s.p.`
- grammatical gender of drug names
- `Tablets → Comprimidos`
- `Vial → vial` (never *frasco*)
- biconvex/biconcave guard

**QA checks:**
- **A.** Restore source number formats (`100,000`, `3.00`, `0.9%`) when the model localised them.
- **B.** Restore NLT/NMT ("not less than / not more than") order when the model reversed it. This is auto-fixed and flagged.
- **C.** Flag NLT/NMT count mismatches, changed digit runs and untranslated lines. The flags are passed to the reviewer and the final report.

## 6. Review and rebuild

- **Split Review** (`src/split-review.js`): pairs English and Spanish text in 150-line blocks.
- **AI Reviewer:** Qwen primary, DeepSeek fallback. It checks meaning, terminology and omissions.
- **Merge Review** prepends the deterministic `[Auto-QA]` findings.
- **Prepare File v2** (`src/prepare-file-v2.js`): index-based replacement back into the original XML runs.
  - Run-aware, so superscript and subscript stay on the right characters.
  - Bold `Label:` / value pairs are split at the colon.
  - The document is re-zipped with the original structure.

## 7. Delivery

- Upload to the destination WorkDrive folder.
- **Library version:** updates the document-library record with the file link and review summary.
- **Form version:** updates the form record (status, translated link, completed time) and writes the reviewer findings into the record's message field, so the requester sees what to double-check. A step that would also post them as WorkDrive comments (`src/form-create-comments.js`) is in the export but switched off.
