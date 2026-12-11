# LLM DOCX Translator — English → Spanish (n8n)

Production n8n pipeline that translates pharmaceutical regulatory documents (DOCX) from English to Spanish
**without breaking their formatting**, then reviews its own output with a second model and code-based QA
before handing the file back to the user.

Two entry points share one pipeline:

| Version | Who uses it | Trigger | Workflow |
|---|---|---|---|
| **Library (admin)** | Regulatory team, in bulk | Document-library record in Zoho Creator | [`workflows/admin-library-translation.json`](workflows/admin-library-translation.json) |
| **Self-service form** | Anyone in the organisation | Zoho Creator form: paste a WorkDrive link, get the Spanish file back | [`workflows/self-service-form-translation.json`](workflows/self-service-form-translation.json) |

**Demo video** (95 s: how it works, the DeepSeek → Qwen fallback, and a real production run):

https://github.com/user-attachments/assets/4f384915-a1f1-422d-b83b-60ea558681ce


---

## Results

| Metric | Value |
|---|---|
| Throughput | **196 documents in 14 days** (~400/month) |
| Model cost | **≈ US$0.07** for an 1,878-paragraph stability report (13 chunks; ~95k translation + ~57k review tokens) |
| Business impact | Replaced outsourced translation; **estimated ₹3–4 lakh/month** saved |
| Turnaround | Minutes per document instead of days |

Cost is measured from execution token usage at OpenRouter list prices (Nov 2026). The savings figure is an internal estimate.

---

## How it works

```mermaid
flowchart LR
    A[Zoho Creator<br/>record or form] -->|webhook| B[Dedup guard]
    B --> C[Load glossary + tokens<br/>n8n Data Tables]
    C --> D[Download DOCX]
    D --> E[Extract & route<br/>parse OOXML, index paragraphs]
    E -->|≤ 200 paragraphs| F[Single-call translate]
    E -->|> 200 paragraphs| G[120-paragraph chunk loop]
    F --> H[Merge + deterministic QA]
    G --> H
    H --> I[AI reviewer<br/>150-line chunks]
    I --> J[Index-based DOCX rebuild]
    J --> K[Upload to WorkDrive]
    K --> L[Callback: update record<br/>+ reviewer comments]
```

Full node-by-node walkthrough: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Techniques worth a look

**Formatting that survives translation**
- The DOCX is parsed directly as OOXML: unzip with `zlib`, then index every paragraph. No converter is used, so layout is never lost.
- The model only sees numbered lines (`[12] text`). The translated text is written back **by index** into the original runs.
- This keeps bold `Label: value` pairs, superscript/subscript (e.g. `m²`, `H₂O`) and table structure intact ([`src/prepare-file-v2.js`](src/prepare-file-v2.js)).

**Context-window control**
- Files of 200 paragraphs or fewer are translated in one call. Larger files go through a loop of 120-paragraph chunks, each with an exact expected line count.
- Every chunk also receives a shared context summary (document type plus the first 100 and last 30 paragraphs), so mid-document chunks still use the right product names and terminology.
- Waits between chunks scale with document size to respect provider rate limits.

**Guardrails against LLM errors**
- **Glossary enforcement.** A terminology table is kept in an n8n Data Table, so new terms need no workflow edit.
- **Model fallback.** DeepSeek is primary and Qwen is the fallback, all at temperature 0 via OpenRouter.
- **Deterministic QA in code** ([`src/merge-translations.js`](src/merge-translations.js)):
  - restores source number formats
  - repairs reversed NLT/NMT (not less than / not more than) limits
  - flags changed numbers, count mismatches and untranslated lines
- **Reviewer-approved term fixes.** Corrections a human reviewer has approved are applied only when the English source confirms them, e.g. *Tablets → Comprimidos*, *Vial → vial (never frasco)*, and a biconvex/biconcave guard.
- **Second-model review** of every 150-line block. Its findings are written back to the Zoho Creator record next to the translated file, so the requester sees what to double-check.
- **Dedup guard.** Workflow static data drops duplicate webhook triggers within a 30-minute window.

**Self-service intake with validation** ([`zoho-creator/`](zoho-creator/))
- A Deluge validation script extracts the WorkDrive file ID from any link format (share, Writer, external).
- It checks the file is accessible *before* accepting the submission, then hands off to n8n.
- n8n reports the result back by updating the Creator record.

---

## Repository layout

```text
workflows/       sanitized n8n exports (import into n8n)
src/             every Code node as a readable .js file (form-* = form-version differences)
prompts/         system + user prompts for the translate and review agents
zoho-creator/    Deluge scripts and form definition for the self-service version
glossary/        sample glossary in the Data Table format
docs/            architecture walkthrough and project evolution (v1 → current)
```

## Running it yourself

1. Import a workflow JSON into n8n (v1.x).
2. Create the credentials it references: an OpenAI-compatible key (OpenRouter), plus Zoho OAuth for WorkDrive and Creator.
3. Create the n8n Data Tables:
   - `Translation Glossary` (`english`, `spanish`, `description`); seed it from [`glossary/glossary.sample.csv`](glossary/glossary.sample.csv)
   - `Tokens` (Zoho access tokens, refreshed by a separate workflow)
4. Replace the placeholders (`YOUR-N8N-HOST`, `YOUR_OWNER/YOUR_APP`, `YOUR_DATA_TABLE_ID`, `WORKDRIVE_ID`).
5. For the self-service version, create the Creator form from [`zoho-creator/form-definition.md`](zoho-creator/form-definition.md) and paste in the two Deluge scripts.

## Project history

Started as a Flask + MyMemory prototype and went through four architectures before the current one.
See [docs/EVOLUTION.md](docs/EVOLUTION.md) for what changed at each step and why.

## Side note: experience and pathway

**First approach**
- The Flask prototype (Feb 2026) showed me how much DOCX formatting lives outside the text. Table borders were defined only in the Word table style, empty paragraphs split neighbouring tables apart, cell widths drifted as text length changed, and a plain text replace dropped run formatting. I fixed each of these in code. The free machine-translation API stayed the weak point: it sometimes echoed text back in English, handled short fragments such as table headers badly, and did not know pharma terms. Adding every mistranslated term to the glossary would have been whack-a-mole, so I moved to an LLM.
- The early LLM version (Mar 2026) was built around one product's dossier: 78 files across patient leaflets, product-characteristics summaries, literature reviews and safety data sheets.
- That version wrote translations back by matching text. It used a multi-pass replacement engine (exact, normalised, substring, then direct `<w:t>` edits), backed by a hard-coded "safety net" of 150+ headings, drug names and product titles. Word often splits one phrase across several runs, so matches kept failing. Index-based write-back (v3) replaced both the engine and the dictionary.

**What broke in testing**
- In a 5-file comparison against human-approved translations (7 Mar 2026), 3 files still failed. The model had left whole product titles in English and left "and" between drug names that were already in Spanish, and some paragraphs went missing. The automatic fix step could not repair this: it searched the XML for the exact English phrase, the phrase was split across runs, and so the fix was never applied.

**Tried and dropped**
- In March I designed and built an automatic re-translation loop. The reviewer returned the line numbers it flagged, only those lines were re-translated and then re-checked, with up to 3 retries before the file went to a human-review folder. In practice it made results worse: re-translating a flagged line often turned a translation that was already correct into something different. The loop is gone from the 14 Apr 2026 version, and since then the reviewer only reports. Lesson: a second pass by the same kind of model is not automatically a correction.
- I also costed fine-tuning a smaller model (12 Mar 2026). The plan was to train on approved translations paired with their English source. It never went live. The workflow still runs general models, steered by the prompt, the glossary table and the code checks.

**Trade-offs I chose**
- To cut cost, I compressed the prompts (compact glossary, no repeated rules) by about 40% (12 Mar 2026). I also made the system prompts fully static and moved everything that changes per file (glossary, document type, chunk details, the numbered lines) into the user message, so provider prompt caching could apply.
- The library version downloads the source through the pre-authenticated document link that Zoho already sends. Adding `?directDownload=true` makes it return the file instead of a preview page, so that step needs no OAuth. An earlier plan had Deluge download the file and push it to the webhook; I dropped it. The self-service form downloads differently: from WorkDrive by file ID, with an OAuth token.
- I added fixed 25–60 s waits between AI calls to avoid rate-limit errors while the workflow ran on OpenAI models. The library version still has them. The self-service form already runs with two of them switched off.

**What I learned**
- Even with no npm packages, the workflow needs one server setting. On self-hosted n8n, the hand-written zip reader only runs once Code nodes are allowed the built-in `zlib` module (`NODE_FUNCTION_ALLOW_BUILTIN=zlib`).
- This was my first workflow, and its prompt style held up. In Dec 2026 I reversed the translate prompt (indexed lines, locked glossary) to Spanish → English to produce the English reading copy in my artwork generation workflow, and it worked on the first test.

**Where it could go next**
- Bring the self-service form up to the library version's model setup. It still runs a single model (Qwen) with no fallback, and its large-file translate step has no retry.
- Revisit the March fine-tuning plan, using approved translations paired with their English source as training data.

## Note on this repository

These workflows run in production at a pharmaceutical company.
- **Removed or replaced with placeholders:** company names, hosts, record and file IDs, credentials and internal data.
- **Changed:** the glossary is a small sample of general pharmaceutical terminology.

---

**Author:** Paras Negi, AI Automation Engineer · [LinkedIn](https://www.linkedin.com/in/paras-negi-43268919a) · [GitHub](https://github.com/Paras22Negi)
