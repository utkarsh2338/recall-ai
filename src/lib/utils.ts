import { createHash } from 'node:crypto';

/**
 * Fixed RFC 4122 DNS namespace UUID used for deterministic chunk ID generation.
 */
const CHUNK_UUID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

function uuidToBytes(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, '');
  if (hex.length !== 32) {
    throw new Error(`Invalid UUID format: ${uuid}`);
  }
  return Buffer.from(hex, 'hex');
}

function bytesToUuid(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/**
 * Generates a deterministic RFC 4122 UUIDv5 from a namespace and name string.
 */
export function uuidv5(name: string, namespace: string = CHUNK_UUID_NAMESPACE): string {
  const nsBytes = uuidToBytes(namespace);
  const nameBytes = Buffer.from(name, 'utf8');
  const hash = createHash('sha1').update(nsBytes).update(nameBytes).digest();

  const bytes = Buffer.from(hash.subarray(0, 16));
  // Set version 5 (0101xxxx)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  // Set RFC 4122 variant (10xxxxxx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  return bytesToUuid(bytes);
}

/**
 * Generates a deterministic point ID for Qdrant from document title and chunk index.
 * Normalizes title casing/whitespace so re-indexing the same document produces identical IDs.
 */
export function generateChunkUuid(title: string, chunkIndex: number): string {
  const normalizedTitle = title.trim().toLowerCase().replace(/\s+/g, ' ');
  return uuidv5(`${normalizedTitle}::${chunkIndex}`);
}

/**
 * Approximates token count using ~4 characters per token for English technical text.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Computes cosine similarity between two equal-length numeric vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

/**
 * Documented model pricing constants (USD) for transparent telemetry estimates:
 * - gemini-embedding-001: $0.15 per 1M input tokens
 * - gemini-2.5-flash: $0.15 per 1M input tokens, $0.60 per 1M output tokens
 * - cohere rerank-v3.5: $2.00 per 1,000 search requests ($0.002 per query)
 */
export const MODEL_PRICING = {
  EMBEDDING_INPUT_PER_1M: 0.15,
  LLM_INPUT_PER_1M: 0.075,
  LLM_OUTPUT_PER_1M: 0.30,
  COHERE_RERANK_PER_CALL: 0.002,
} as const;

export function estimateQueryCostUsd(params: {
  queryTokens: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  rerankCalled: boolean;
}): number {
  const embeddingCost = (params.queryTokens / 1_000_000) * MODEL_PRICING.EMBEDDING_INPUT_PER_1M;
  const llmInputCost = (params.llmInputTokens / 1_000_000) * MODEL_PRICING.LLM_INPUT_PER_1M;
  const llmOutputCost = (params.llmOutputTokens / 1_000_000) * MODEL_PRICING.LLM_OUTPUT_PER_1M;
  const rerankCost = params.rerankCalled ? MODEL_PRICING.COHERE_RERANK_PER_CALL : 0;

  const total = embeddingCost + llmInputCost + llmOutputCost + rerankCost;
  return Number(total.toFixed(6));
}

export class TimeoutError extends Error {
  constructor(operation: string, timeoutMs: number) {
    super(`${operation} timed out after ${timeoutMs}ms`);
    this.name = 'TimeoutError';
  }
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(operation, timeoutMs)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isRetryableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { status?: number; code?: number | string; message?: string };
  if (err.status === 429 || err.status === 503 || err.status === 502 || err.status === 504) {
    return true;
  }
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('resource exhausted') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('econnreset')
  );
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts || !isRetryableError(error)) {
        throw error;
      }
      const jitter = Math.floor(Math.random() * 150);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export function slugifyFilename(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'document'}.md`;
}