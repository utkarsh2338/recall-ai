import { GoogleGenAI } from '@google/genai';
import { CohereClientV2 } from 'cohere-ai';
import { Citation, RagResponse, RerankedChunk } from '@/types';
import { embedQuery } from './embeddings';
import { getServerEnv } from './env';
import { estimateQueryCostUsd, estimateTokens, withRetry, withTimeout } from './utils';
import { applyMMR, searchChunks } from './vectorStore';

export const GENERATION_MODEL = 'gemini-3.5-flash-lite';
export const RERANK_MODEL = 'rerank-v3.5';

const INITIAL_TOP_K = 12;
const MMR_LIMIT = 6;
const MMR_LAMBDA = 0.7;
const RERANK_TOP_N = 4;
const MIN_RERANK_RELEVANCE = 0.05;
const API_TIMEOUT_MS = 30_000;

export const STRICT_GROUNDING_PROMPT = `You are a document-based question-answering assistant.
Answer the user's question using ONLY the supplied context.
Rules:
- Never use outside knowledge.
- Never invent facts, numbers, or sources.
- Every factual claim must have an appropriate citation.
- Citations must reference the actual supplied context using [1], [2], etc.
- If the context is insufficient, explicitly state that the available documents do not contain enough information.
- Do not generate fake citations.
- Be concise, accurate, and directly answer the question.`;

const INSUFFICIENT_CONTEXT_MESSAGE =
  'The available documents do not contain enough information to answer this question.';

export interface RagPipelineDeps {
  embedQueryFn?: (query: string) => Promise<number[]>;
  searchChunksFn?: typeof searchChunks;
  applyMMRFn?: typeof applyMMR;
  rerankFn?: (query: string, candidates: RerankedChunk[], topN: number) => Promise<RerankedChunk[]>;
  generateFn?: (prompt: string) => Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }>;
}

let cachedGenAi: GoogleGenAI | null = null;
let cachedCohere: CohereClientV2 | null = null;

function getDefaultGenAi(): GoogleGenAI {
  if (cachedGenAi) return cachedGenAi;
  const env = getServerEnv();
  cachedGenAi = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return cachedGenAi;
}

function getDefaultCohere(): CohereClientV2 {
  if (cachedCohere) return cachedCohere;
  const env = getServerEnv();
  cachedCohere = new CohereClientV2({ token: env.COHERE_API_KEY });
  return cachedCohere;
}

async function defaultCohereRerank(
  query: string,
  candidates: RerankedChunk[],
  topN: number
): Promise<RerankedChunk[]> {
  const cohere = getDefaultCohere();
  const response = await withRetry(() =>
    withTimeout(
      cohere.rerank({
        model: RERANK_MODEL,
        query,
        documents: candidates.map((c) => c.text),
        topN,
      }),
      API_TIMEOUT_MS,
      'Cohere rerank'
    )
  );

  return response.results
    .map((item): RerankedChunk | null => {
      const source = candidates[item.index];
      if (!source) return null;
      return {
        ...source,
        rerankScore: item.relevanceScore,
      };
    })
    .filter((item): item is RerankedChunk => item !== null)
    .sort((a, b) => b.rerankScore - a.rerankScore);
}

async function defaultGeminiGenerate(prompt: string): Promise<{
  text: string;
  inputTokens: number;
  outputTokens: number;
}> {
  const ai = getDefaultGenAi();
  const response = await withRetry(() =>
    withTimeout(
      ai.models.generateContent({
        model: GENERATION_MODEL,
        contents: prompt,
        config: {
          systemInstruction: STRICT_GROUNDING_PROMPT,
          temperature: 0.1,
        },
      }),
      API_TIMEOUT_MS,
      'Gemini generateContent'
    )
  );

  const text = (response.text ?? '').trim();
  const usage = response.usageMetadata;

  return {
    text,
    inputTokens: usage?.promptTokenCount ?? estimateTokens(STRICT_GROUNDING_PROMPT + prompt),
    outputTokens: usage?.candidatesTokenCount ?? estimateTokens(text),
  };
}

/**
 * Extracts and validates [n] inline citations from the generated answer against actual retrieved chunks.
 * Strips any out-of-range citation brackets and normalizes punctuation spacing.
 */
export function extractAndValidateCitations(
  rawAnswer: string,
  selectedChunks: RerankedChunk[]
): { cleanedAnswer: string; citations: Citation[] } {
  const referencedNumbers = new Set<number>();

  const cleanedAnswer = rawAnswer.replace(/\[(\d+)\]/g, (_match, numStr: string) => {
    const num = Number.parseInt(numStr, 10);
    if (Number.isInteger(num) && num >= 1 && num <= selectedChunks.length) {
      referencedNumbers.add(num);
      return `[${num}]`;
    }
    return '';
  });

  const sortedNumbers = Array.from(referencedNumbers).sort((a, b) => a - b);
  const citations: Citation[] = sortedNumbers.map((num) => {
    const chunk = selectedChunks[num - 1]!;
    return {
      number: num,
      chunkId: chunk.id,
      title: chunk.metadata.title,
      source: chunk.metadata.source,
      section: chunk.metadata.section,
      chunkIndex: chunk.metadata.chunkIndex,
      totalChunks: chunk.metadata.totalChunks,
      vectorScore: Number(chunk.vectorScore.toFixed(4)),
      rerankScore: Number(chunk.rerankScore.toFixed(4)),
      text: chunk.text,
    };
  });

  return {
    cleanedAnswer: cleanedAnswer
      .replace(/\s+([.,;:!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim(),
    citations,
  };
}

function detectInsufficientAnswer(answer: string): boolean {
  const lower = answer.toLowerCase();
  return (
    lower.includes('do not contain enough information') ||
    lower.includes('does not contain enough information') ||
    lower.includes('insufficient information') ||
    lower.includes('not mentioned in the provided') ||
    lower.includes('not provided in the context') ||
    lower.includes('cannot be answered from the provided')
  );
}

/**
 * Executes the full RAG pipeline:
 * 1. Query validation
 * 2. Asymmetric query embedding (RETRIEVAL_QUERY)
 * 3. Top-12 Qdrant cosine search
 * 4. MMR redundancy filtering (lambda = 0.7 -> Top-6)
 * 5. Cohere rerank-v3.5 scoring (-> Top-4)
 * 6. Grounded Gemini generation + verified inline citations + stage telemetry
 */
export async function runRagQuery(
  query: string,
  deps: RagPipelineDeps = {}
): Promise<RagResponse> {
  const totalStart = performance.now();
  const cleanQuery = query.trim();

  if (!cleanQuery) {
    throw new Error('Query cannot be empty.');
  }
  if (cleanQuery.length > 2000) {
    throw new Error('Query exceeds maximum allowed length of 2,000 characters.');
  }

  const embedFn = deps.embedQueryFn ?? embedQuery;
  const searchFn = deps.searchChunksFn ?? searchChunks;
  const mmrFn = deps.applyMMRFn ?? applyMMR;
  const rerankFn = deps.rerankFn ?? defaultCohereRerank;
  const generateFn = deps.generateFn ?? defaultGeminiGenerate;

  const queryTokens = estimateTokens(cleanQuery);

  // Stage 1: Retrieval (Query Embedding + Qdrant Search + MMR)
  const retrievalStart = performance.now();
  const queryEmbedding = await embedFn(cleanQuery);
  const rawRetrieved = await searchFn(queryEmbedding, INITIAL_TOP_K);
  const mmrFiltered = mmrFn(rawRetrieved, MMR_LIMIT, MMR_LAMBDA);
  const retrievalMs = Math.max(1, Math.round(performance.now() - retrievalStart));

  if (mmrFiltered.length === 0) {
    const totalMs = Math.max(1, Math.round(performance.now() - totalStart));
    return {
      answer:
        'The knowledge base currently has no indexed documents matching your query. Upload and index a .txt or .md document first.',
      citations: [],
      noAnswer: true,
      metrics: {
        totalMs,
        retrievalMs,
        rerankMs: 0,
        llmMs: 0,
        inputTokens: queryTokens,
        outputTokens: 0,
        estimatedCost: estimateQueryCostUsd({
          queryTokens,
          llmInputTokens: 0,
          llmOutputTokens: 0,
          rerankCalled: false,
        }),
      },
    };
  }

  // Stage 2: Cohere Reranking
  const rerankStart = performance.now();
  const rerankCandidates: RerankedChunk[] = mmrFiltered.map((c) => ({
    ...c,
    rerankScore: 0,
  }));
  const reranked = await rerankFn(
    cleanQuery,
    rerankCandidates,
    Math.min(RERANK_TOP_N, rerankCandidates.length)
  );
  const relevantChunks = reranked.filter((c) => c.rerankScore >= MIN_RERANK_RELEVANCE);
  const rerankMs = Math.max(1, Math.round(performance.now() - rerankStart));

  if (relevantChunks.length === 0) {
    const totalMs = Math.max(1, Math.round(performance.now() - totalStart));
    return {
      answer: INSUFFICIENT_CONTEXT_MESSAGE,
      citations: [],
      noAnswer: true,
      metrics: {
        totalMs,
        retrievalMs,
        rerankMs,
        llmMs: 0,
        inputTokens: queryTokens,
        outputTokens: 0,
        estimatedCost: estimateQueryCostUsd({
          queryTokens,
          llmInputTokens: 0,
          llmOutputTokens: 0,
          rerankCalled: true,
        }),
      },
    };
  }

  // Stage 3: Grounded Answer Synthesis with Gemini
  const contextBlocks = relevantChunks
    .map(
      (chunk, idx) =>
        `[${idx + 1}] Document: "${chunk.metadata.title}" | Section: "${chunk.metadata.section}" | Source: ${chunk.metadata.source}\n${chunk.text}`
    )
    .join('\n\n---\n\n');

  const userPrompt = `Supplied Context:\n${contextBlocks}\n\nUser Question: ${cleanQuery}\n\nGrounded Answer (cite sources using [1], [2], etc.):`;

  const llmStart = performance.now();
  const generation = await generateFn(userPrompt);
  const llmMs = Math.max(1, Math.round(performance.now() - llmStart));

  const { cleanedAnswer, citations } = extractAndValidateCitations(
    generation.text || INSUFFICIENT_CONTEXT_MESSAGE,
    relevantChunks
  );

  const isInsufficient = detectInsufficientAnswer(cleanedAnswer) || citations.length === 0;
  const totalMs = Math.max(1, Math.round(performance.now() - totalStart));

  return {
    answer: cleanedAnswer || INSUFFICIENT_CONTEXT_MESSAGE,
    citations: isInsufficient ? [] : citations,
    noAnswer: isInsufficient,
    metrics: {
      totalMs,
      retrievalMs,
      rerankMs,
      llmMs,
      inputTokens: generation.inputTokens,
      outputTokens: generation.outputTokens,
      estimatedCost: estimateQueryCostUsd({
        queryTokens,
        llmInputTokens: generation.inputTokens,
        llmOutputTokens: generation.outputTokens,
        rerankCalled: true,
      }),
    },
  };
}