# Recall AI — Context-Aware Knowledge Assistant

A production-minded **Mini RAG (Retrieval-Augmented Generation)** application built with **Next.js App Router**, **TypeScript**, **Google Gemini**, **Qdrant Cloud**, and **Cohere Rerank**.

---

## 1. Project Overview

Recall AI enables users to upload `.txt` or `.md` documents (or paste raw text), index them idempotently into a cloud-hosted Qdrant vector database using structure-aware recursive chunking and asymmetric Gemini embeddings, and ask grounded questions with clickable inline citations and per-stage latency/cost telemetry.

## 2. Features

- **Structure-Aware Recursive Chunking:** Preserves Markdown heading hierarchies (`#` through `######`), paragraph boundaries, and sentence integrity (~900 tokens per chunk, 15% overlap).
- **Asymmetric Gemini Embeddings:** Uses `gemini-embedding-001` configured at `768` dimensions with `RETRIEVAL_DOCUMENT` at ingestion and `RETRIEVAL_QUERY` at query time.
- **Idempotent Qdrant Cloud Storage:** Generates deterministic RFC 4122 UUIDv5 IDs from `(title, chunkIndex)` and cleans up stale trailing chunks when documents are updated.
- **Two-Stage Retrieval Refinement:** Combines Qdrant cosine similarity search with **Maximal Marginal Relevance (MMR, $\lambda = 0.7$)** deduplication and **Cohere `rerank-v3.5`** cross-encoder scoring.
- **Strict Grounding & Verified Citations:** Maps inline `[1]`, `[2]` badges directly to retrieved Qdrant chunks, strips out-of-range references, and explicitly refuses when context is insufficient.
- **Live Telemetry Bar:** Displays real `Total`, `Retrieval`, `Rerank`, and `LLM` latencies, token counts, and documented cost estimates.

## 3. Technology Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript (Strict Mode), Tailwind CSS, Lucide Icons
- **Backend:** Next.js API Routes (Node.js runtime)
- **Embeddings & LLM:** Google Gemini API (`@google/genai` — `gemini-embedding-001` & `gemini-3.5-flash-lite`)
- **Reranking:** Cohere API (`cohere-ai` — `rerank-v3.5`)
- **Vector Database:** Qdrant Cloud (`@qdrant/js-client-rest`)
- **Testing:** Vitest

## 4. Architecture Diagram

```mermaid
flowchart TD
    subgraph Client ["Browser (Next.js App Router)"]
        UI_Ingest["Ingestion Panel (.txt / .md / Paste)"]
        UI_Query["Query Panel & Interactive Citations"]
    end

    subgraph API ["Server-Side API Routes"]
        Route_Ingest["POST /api/ingest"]
        Route_Query["POST /api/query"]
    end

    subgraph Core ["Core RAG Engine (src/lib/)"]
        Chunker["chunker.ts\n(~900 tok, 15% overlap)"]
        Embedder["embeddings.ts\n(gemini-embedding-001, 768d)"]
        VectorStore["vectorStore.ts\n(UUIDv5 Upsert + MMR λ=0.7)"]
        Pipeline["ragPipeline.ts\n(Cohere Rerank + Gemini Grounding)"]
    end

    subgraph External ["Cloud Services"]
        Qdrant[("Qdrant Cloud\n768d Cosine")]
        Gemini["Google Gemini API"]
        Cohere["Cohere Rerank API"]
    end

    UI_Ingest --> Route_Ingest
    Route_Ingest --> Chunker --> Embedder --> VectorStore --> Qdrant
    Embedder <--> Gemini

    UI_Query --> Route_Query
    Route_Query --> Pipeline
    Pipeline <--> Embedder
    Pipeline <--> VectorStore
    Pipeline <--> Cohere
    Pipeline <--> Gemini