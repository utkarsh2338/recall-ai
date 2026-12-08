import { GoogleGenAI } from '@google/genai';
import { getServerEnv } from './env';
import { withRetry, withTimeout } from './utils';

/**
 * Compatibility Decision:
 * Google's `gemini-embedding-001` model natively outputs 3072-dimensional vectors and supports
 * Matryoshka Representation Learning (MRL) truncation via `outputDimensionality: 768`.
 * In `@google/genai`, asymmetric task types are passed as string literals
 * (`'RETRIEVAL_DOCUMENT'` and `'RETRIEVAL_QUERY'`) in `config.taskType`.
 */
export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSION = 768;
export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

const EMBED_BATCH_SIZE = 32;
const EMBED_TIMEOUT_MS = 30_000;

let genaiClient: GoogleGenAI | null = null;

function getGenAiClient(): GoogleGenAI {
  if (genaiClient) return genaiClient;
  const env = getServerEnv();
  genaiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return genaiClient;
}

/**
 * Validates that an embedding vector is non-empty, strictly 768-dimensional, finite, and non-zero.
 */
export function validateEmbeddingVector(vector: unknown, indexLabel = '0'): number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSION) {
    const actualLen = Array.isArray(vector) ? vector.length : typeof vector;
    throw new Error(
      `Invalid embedding at index ${indexLabel}: expected ${EMBEDDING_DIMENSION} dimensions, received ${actualLen}.`
    );
  }

  let normSquared = 0;
  for (let i = 0; i < vector.length; i++) {
    const val = vector[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(
        `Corrupt embedding value at index ${indexLabel}[${i}]: expected finite number.`
      );
    }
    normSquared += val * val;
  }

  if (normSquared === 0) {
    throw new Error(`Invalid zero-norm embedding vector received at index ${indexLabel}.`);
  }

  return vector as number[];
}

/**
 * Generates 768-dimensional document embeddings using `RETRIEVAL_DOCUMENT`.
 */
export async function embedDocuments(texts: string[]): Promise<number[][]> {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error('embedDocuments requires at least one non-empty text string.');
  }

  const sanitized = texts.map((t, idx) => {
    const trimmed = t.trim();
    if (!trimmed) {
      throw new Error(`Document chunk at index ${idx} is empty and cannot be embedded.`);
    }
    return trimmed;
  });

  const ai = getGenAiClient();
  const allEmbeddings: number[][] = [];
  const taskType: EmbeddingTaskType = 'RETRIEVAL_DOCUMENT';

  for (let offset = 0; offset < sanitized.length; offset += EMBED_BATCH_SIZE) {
    const batch = sanitized.slice(offset, offset + EMBED_BATCH_SIZE);

    const response = await withRetry(() =>
      withTimeout(
        ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: batch,
          config: {
            taskType,
            outputDimensionality: EMBEDDING_DIMENSION,
          },
        }),
        EMBED_TIMEOUT_MS,
        'Gemini embedDocuments'
      )
    );

    const returned = response.embeddings;
    if (!returned || returned.length !== batch.length) {
      throw new Error(
        `Gemini embedding count mismatch: sent ${batch.length} chunks, received ${returned?.length ?? 0}.`
      );
    }

    for (let i = 0; i < returned.length; i++) {
      const validated = validateEmbeddingVector(returned[i]?.values, String(offset + i));
      allEmbeddings.push(validated);
    }
  }

  return allEmbeddings;
}

/**
 * Generates a 768-dimensional query embedding using `RETRIEVAL_QUERY`.
 */
export async function embedQuery(query: string): Promise<number[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error('Query cannot be empty.');
  }

  const ai = getGenAiClient();
  const taskType: EmbeddingTaskType = 'RETRIEVAL_QUERY';

  const response = await withRetry(() =>
    withTimeout(
      ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: trimmed,
        config: {
          taskType,
          outputDimensionality: EMBEDDING_DIMENSION,
        },
      }),
      EMBED_TIMEOUT_MS,
      'Gemini embedQuery'
    )
  );

  const vector = response.embeddings?.[0]?.values;
  return validateEmbeddingVector(vector, 'query');
}