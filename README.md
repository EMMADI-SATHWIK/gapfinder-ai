# GapFinder AI — RAG-Powered Knowledge Gap Diagnostics

**GapFinder AI** is an active-recall diagnostic and remediation engine built with **Next.js (App Router)** and the **Vercel AI SDK**, using **Groq** for generation and local **BM25** retrieval. RAG drives the core workflow: concepts are extracted from a student's own study materials, probes and grading use retrieved passages, and tutoring cites the source chunks used to ground each response.

---

## 1. Problem Framing & Target User

### Who the User Is
University and exam-prep students studying dense, structured material (lecture notes, textbook chapters, technical papers, PDFs) who spend hours reviewing but still get surprised on exams.

### The Core Problem: The Illusion of Competence
1. **Passive fluency feels like mastery**: Re-reading highlighted notes creates familiarity, not the ability to reconstruct mechanisms, boundary conditions, or edge cases from memory.
2. **Generic AI quizzes test the wrong distribution**: Asking a vanilla chatbot *"quiz me on Raft consensus"* or *"test me on oxidative phosphorylation"* evaluates generic internet knowledge rather than the exact theorems, terminology, exceptions, and emphasis in the student's actual course material.
3. **Unverified grading hides blind spots**: Students rarely know *which* part of their explanation was right, *which* condition they omitted, or *where* they conflated two distinct concepts.

### How GapFinder AI Solves It
GapFinder AI enforces a closed-loop **Confidence-Calibrated Active Recall** workflow grounded strictly in the student's uploaded corpus:
1. **Concept Surface Extraction**: Extracts a structured Concept Map directly anchored to chunk IDs in the student's notes.
2. **RAG-Grounded Probes**: Generates open-ended Feynman, mechanism-trace, edge-case, or contrast prompts from retrieved passages (no multiple-choice guessing).
3. **Pre-Grade Confidence Rating**: Captures self-rated confidence (`1–5`) *before* grading to plot the **Illusion of Competence Matrix** (exposing high-confidence, low-mastery **Blind Spots**).
4. **Dual-Query Claim-vs-Source Diagnosis**: Grades the student's written answer strictly against retrieved ground-truth passages, decomposing it into **Verified Claims**, **Omitted Concepts**, and **Detected Misconceptions** with verbatim quotes and chunk citations.
5. **Streaming Socratic Tutor**: Guides the student to fix their specific gap without spoiling the answer, backed by turn-level RAG and an autonomous `searchStudyNotes` tool.

---

## 2. RAG Pipeline Design & Technical Choices

RAG is not a sidebar Q&A widget here—it drives ingestion, probing, grading, and tutoring:

### Stage 1: Ingestion (`src/lib/rag/ingest.ts`)
- **Formats**: Supports **PDF** (parsed page-by-page via serverless `unpdf` so `pageNumber` metadata is preserved), **Markdown** (`.md`), **Plain Text** (`.txt`), pasted lecture notes, and **3 built-in exam-grade Sample Study Packs** (*Raft Consensus*, *ML Regularization & Bias-Variance*, *Oxidative Phosphorylation & Chemiosmosis*).
- **Grounded Concept Map Extraction**: Uses Vercel AI SDK `generateText` with `Output.object` (Zod schema) over indexed chunks to extract 4–8 testable concepts, forcing every concept to link back to valid `chunkIds`.

### Stage 2: Structure-Aware Hierarchical Chunking (`src/lib/rag/chunker.ts`)
- **Why not fixed-size character splitting?** Fixed character windows (e.g., every 500 chars) sever definitions from their preconditions, break Markdown/PDF headings, and mix adjacent subtopics.
- **What we do instead**:
  - Parses Markdown headings (`#`, `##`, `###`) and standalone numbered/uppercase PDF headings to maintain a hierarchical `sectionPath` breadcrumb (e.g., `Raft Consensus > 5. Safety Invariant: Why Leaders Never Commit Old-Term Entries Directly`).
  - Groups paragraphs within the same section up to ~210 words (max ~300 words), splitting oversized blocks only on sentence boundaries with ~40 words of sentence-aligned overlap. Never bleeds across heading boundaries.
  - Adds document, section, and page metadata to each chunk while keeping `rawText` clean for verbatim quotes. BM25 indexes the section path and raw text.

### Stage 3: Embeddings (Intentionally Not Used)
- The current pipeline generates **no vector embeddings**. Groq provides the chat model; retrieval uses the local BM25 token index and does not require an embeddings provider or a second API key.
- `embedding` arrays remain empty in the corpus type for compatibility with the existing storage schema. They are not used to rank new chunks.
- This keeps setup simple and avoids depending on a separate embedding service. The trade-off is that BM25 is lexical: it can miss relevant passages when a student's wording is a strong paraphrase of the source.

### Stage 4: BM25 Retrieval, Diversity, and Dual Queries (`src/lib/rag/retriever.ts`, `src/lib/rag/bm25.ts`)
1. **Lexical scoring**: Custom BM25 (`k1 = 1.5`, `b = 0.75`) ranks chunks using normalized terms and the section path. Acronyms, technical terms, and numbers are retained to support course-specific material.
2. **Concept anchors**: Chunks linked to the active concept receive a small ranking boost.
3. **Lexical MMR**: Maximal Marginal Relevance reranks the leading candidates using Jaccard token overlap to discourage returning near-duplicate passages. No vector cosine score is involved.
4. **Dual-query grading**: Diagnosis retrieves separately for the target concept/question and the student's answer, then merges the rankings. This helps surface both the expected explanation and the terminology or topic the student may have confused.
5. **Grounded context**: Probe, diagnosis, and tutor prompts receive retrieved raw passages with chunk IDs and source metadata. The generation instructions require answers to stay grounded in those passages.

### Stage 5: Structured & Streaming Generation (Vercel AI SDK v7)
- **Probing (`/api/probe`)**: `generateText` + `Output.object` generates a focused diagnostic question, hint, and target criteria grounded in retrieved chunks.
- **Claim-vs-Source Grading (`/api/diagnose`)**: `generateText` + `Output.object` outputs typed `verifiedClaims`, `missingConcepts`, `misconceptions`, `masteryScore`, and `gapType`, each validated against `validChunkIds` from the retrieval pass.
- **Socratic Tutor (`/api/tutor`)**: `streamText` + `convertToModelMessages` + `toUIMessageStreamResponse()` paired with `@ai-sdk/react` `useChat` and `DefaultChatTransport`. Every turn performs BM25 retrieval and exposes a `searchStudyNotes` tool (`stepCountIs(3)`) so the tutor can retrieve additional passages for follow-up questions.

---

## 3. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Next.js App Router Frontend (src/components/GapFinderApp.tsx)           │
│  ├── Concept Map & Mastery Sidebar                                      │
│  ├── Diagnostic Lab (Probe + Confidence 1-5 + DiagnosisReport)          │
│  ├── Socratic Tutor (useChat + DefaultChatTransport + clickable [chunk])│
│  ├── Calibration Matrix (Confidence vs. Mastery Quadrant)               │
│  ├── RAG Evidence & Trace Panel (BM25 matches and source chunks)        │
│  └── Client IndexedDB Persistence + Transparent Cold-Start Sync         │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ REST / UIMessage Stream
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Next.js Route Handlers (src/app/api/*)                                  │
│  ├── POST /api/ingest      -> unpdf / MD chunking + BM25 + Groq concepts│
│  ├── POST /api/probe       -> BM25 retrieval + Output.object probe      │
│  ├── POST /api/diagnose    -> Dual-query BM25 + Output.object grading   │
│  ├── POST /api/tutor       -> BM25 retrieval + streamText + search tool │
│  └── POST /api/corpus/sync -> Re-hydrates serverless cache from IDB     │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Dual-Mode Storage Layer (src/lib/storage/)                              │
│  ├── Default: Zero-Config Hybrid Store (in-memory + disk JSON + IDB)    │
│  └── Optional: PostgreSQL persistence (DATABASE_URL)                   │
└─────────────────────────────────────────────────────────────────────────┘
```

### Storage and Persistence
- The browser stores corpora and diagnoses in IndexedDB. API calls transparently sync a corpus to the server if a serverless cold start has lost its in-memory copy.
- Without `DATABASE_URL`, the server uses an in-memory cache and best-effort local JSON files. Local JSON persistence is not durable on Vercel's ephemeral filesystem.
- Setting `DATABASE_URL` enables the optional PostgreSQL persistence adapter. BM25 retrieval currently runs in application code; PostgreSQL/pgvector is not used for vector search.

---

## 4. Trade-offs, Limitations & Future Improvements

### Trade-offs & Current Limitations
1. **Lexical retrieval only**: BM25 is fast and explainable, but it does not understand semantic paraphrases as well as embeddings. This build intentionally avoids a separate embedding service; adding local or hosted embeddings is the clearest retrieval improvement.
2. **Single-user persistence model**: IndexedDB supports local study sessions but does not provide authentication, cross-device sync, or shared workspaces.
3. **Serverless persistence**: In-memory state and local JSON files are not durable across Vercel instances. The browser sync path helps restore a corpus per request, but production use should configure PostgreSQL and user-scoped storage.
4. **PDF extraction**: `unpdf` extracts text page-by-page, but scanned image-only PDFs and complex diagrams need OCR or multimodal processing.
5. **LLM-as-judge variance**: Citation checks and structured output validation constrain grading, but partial-credit decisions can still vary across runs.

### What We Would Improve Next
1. **Spaced Repetition Scheduler (SM-2 / FSRS)**: Schedule automatic re-probing of repaired blind spots at 1-day, 3-day, and 7-day intervals to verify long-term retention.
2. **Add semantic embeddings**: Evaluate a local embedding model or a separately configured embedding provider, then compare retrieval quality against BM25 on paraphrased answers.
3. **Multimodal ingestion**: Add OCR or image understanding for diagrams, scanned notes, and handwritten equations.
4. **Authentication and multi-device workspaces**: Add user accounts and user-scoped PostgreSQL persistence.

---

## 5. Local Setup & Vercel Deployment

### Local Development
```bash
npm install
# Copy .env.example to .env.local, then set GROQ_API_KEY
npm run dev
```
On PowerShell, use `Copy-Item .env.example .env.local`. Alternatively, enter a Groq key in Settings; that override is stored in the current browser. The default chat model is `openai/gpt-oss-120b`; `GROQ_CHAT_MODEL` can override it. No Gemini key is required. Open `http://localhost:3000`.

### Deploying to Vercel
1. Push this repository to GitHub.
2. Import the repository in **Vercel** (`vercel.com/new`).
3. Add environment variable `GROQ_API_KEY` in Vercel Project Settings. Optionally add `GROQ_CHAT_MODEL` or `DATABASE_URL`.
4. Deploy!

### Submission Links
- **Vercel deployment**: https://gapfinder-pc6jx5jlf-emmadi-sathwik.vercel.app
- **GitHub source repository**: https://github.com/EMMADI-SATHWIK/gapfinder-ai
