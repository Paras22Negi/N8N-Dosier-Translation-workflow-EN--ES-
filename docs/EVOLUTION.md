# Project evolution

| Version | Period | Approach | Why it changed |
|---|---|---|---|
| v1 | Feb 2026 | Flask service (`python-docx`) + MyMemory free translation API, list of protected terms | Generic MT mistranslated pharma terms and broke run-level formatting |
| v2 | Mar 2026 | n8n + GPT-4o agent, dynamic glossary/context node, JSON validation loop that retried chunks with missing keys | One huge static prompt was slow and costly; JSON keys still went missing on long files |
| v2-eval | Mar 2026 | Separate comparison workflow scoring machine output against human-approved translations; error patterns fed into prompt rules | Needed evidence of quality, not opinions; focused on critical errors rather than synonyms |
| v3 | Mar 2026 | Size routing (single call vs chunk loop), **index-based** DOCX replacement, AI review loop | Index-based write-back removed the last formatting failures; review caught omissions |
| v3.1 | Apr 2026 | Cost-compressed unified system prompt (GPT-4.1 translate, 4.1-mini review), Zoho Creator self-service form + Deluge validation | Cut tokens per file; let anyone in the organisation request translations |
| Current | Jun–Nov 2026 | DeepSeek / Qwen via OpenRouter with fallback models, deterministic QA layer, reviewer-approved term fixes, dedup guard, glossary and tokens in n8n Data Tables | Lower cost per document; issues the reviewer kept finding were turned into deterministic code checks |

## Lessons

1. **Never let the model touch the XML.** Send numbered plain text, then write it back by index. This one decision fixed most formatting bugs.
2. **Exact line counts are a contract.** Every chunk prompt states the expected count, and the merge step checks it.
3. **Recurring reviewer findings become code.** When a correction appears repeatedly (e.g. *Comprimidos*, NLT/NMT order), it moves from the prompt into a deterministic fix guarded by the English source.
4. **Keep config out of the workflow.** Glossary and tokens live in Data Tables, so non-developers can update terminology safely.
