import { QdrantClient } from '@qdrant/js-client-rest';
import { DocumentChunk, DocumentChunkMetadata, RetrievedChunk } from '@/types';
import { EMBEDDING_DIMENSION, validateEmbeddingVector } from './embeddings';
import { getServerEnv } from './env';
import { cosineSimilarity, generateChunkUuid, withRetry, withTimeout } from './utils';

const QDRANT_TIMEOUT_MS = 20_000;
const UPSERT_BATCH_SIZE = 100;

let qdrantClient: QdrantClient | null = null;
let collectionInitialized = false;

function getQdrantClient(): QdrantClient {
    if (qdrantClient) return qdrantClient;
    const env = getServerEnv();
    qdrantClient = new QdrantClient({
        url: env.QDRANT_URL,
        apiKey: env.QDRANT_API_KEY,
    });
    return qdrantClient;
}

/**
 * Ensures the Qdrant Cloud collection exists (768-dim Cosine) along with payload indexes
 * on `title` and `chunkIndex` for fast, reliable stale-chunk cleanup on document updates.
 */
export async function initializeCollection(): Promise<void> {
    if (collectionInitialized) return;

    const env = getServerEnv();
    const client = getQdrantClient();
    const collectionName = env.QDRANT_COLLECTION;

    const { collections } = await withRetry(() =>
        withTimeout(client.getCollections(), QDRANT_TIMEOUT_MS, 'Qdrant getCollections')
    );

    const exists = collections.some((c) => c.name === collectionName);

    if (!exists) {
        await withRetry(() =>
            withTimeout(
                client.createCollection(collectionName, {
                    vectors: {
                        size: EMBEDDING_DIMENSION,
                        distance: 'Cosine',
                    },
                }),
                QDRANT_TIMEOUT_MS,
                'Qdrant createCollection'
            )
        );
    }

    try {
        await withTimeout(
            client.createPayloadIndex(collectionName, {
                field_name: 'title',
                field_schema: 'keyword',
                wait: true,
            }),
            QDRANT_TIMEOUT_MS,
            'Qdrant createPayloadIndex(title)'
        );
    } catch {
        // Ignore if index already exists
    }

    try {
        await withTimeout(
            client.createPayloadIndex(collectionName, {
                field_name: 'chunkIndex',
                field_schema: 'integer',
                wait: true,
            }),
            QDRANT_TIMEOUT_MS,
            'Qdrant createPayloadIndex(chunkIndex)'
        );
    } catch {
        // Ignore if index already exists
    }

    collectionInitialized = true;
}

/**
 * Idempotently upserts document chunks into Qdrant using deterministic UUIDv5 IDs,
 * then removes any stale trailing chunks if an updated document shrunk in chunk count.
 */
export async function upsertChunks(
    chunks: DocumentChunk[],
    embeddings: number[][]
): Promise<void> {
    if (chunks.length === 0) {
        throw new Error('Cannot upsert an empty chunk list.');
    }
    if (chunks.length !== embeddings.length) {
        throw new Error(
            `Chunk/embedding count mismatch: ${chunks.length} chunks vs ${embeddings.length} embeddings.`
        );
    }

    await initializeCollection();
    const env = getServerEnv();
    const client = getQdrantClient();
    const collectionName = env.QDRANT_COLLECTION;

    const points = chunks.map((chunk, i) => {
        const vector = validateEmbeddingVector(embeddings[i], String(i));
        const deterministicId = generateChunkUuid(chunk.metadata.title, chunk.metadata.chunkIndex);

        return {
            id: deterministicId,
            vector,
            payload: {
                text: chunk.text,
                title: chunk.metadata.title,
                source: chunk.metadata.source,
                section: chunk.metadata.section,
                chunkIndex: chunk.metadata.chunkIndex,
                totalChunks: chunk.metadata.totalChunks,
                position: chunk.metadata.position,
            },
        };
    });

    for (let offset = 0; offset < points.length; offset += UPSERT_BATCH_SIZE) {
        const batch = points.slice(offset, offset + UPSERT_BATCH_SIZE);
        await withRetry(() =>
            withTimeout(
                client.upsert(collectionName, {
                    wait: true,
                    points: batch,
                }),
                QDRANT_TIMEOUT_MS,
                'Qdrant upsert'
            )
        );
    }

    const documentTitle = chunks[0]!.metadata.title;
    const newChunkCount = chunks.length;

    await withRetry(() =>
        withTimeout(
            client.delete(collectionName, {
                wait: true,
                filter: {
                    must: [
                        {
                            key: 'title',
                            match: { value: documentTitle },
                        },
                        {
                            key: 'chunkIndex',
                            range: { gte: newChunkCount },
                        },
                    ],
                },
            }),
            QDRANT_TIMEOUT_MS,
            'Qdrant stale chunk cleanup'
        )
    );
}

/**
 * Performs top-k cosine similarity search in Qdrant using the Query API
 * and returns chunks with vectors and metadata.
 */
export async function searchChunks(
    queryEmbedding: number[],
    topK = 12
): Promise<RetrievedChunk[]> {
    validateEmbeddingVector(queryEmbedding, 'searchQuery');
    await initializeCollection();

    const env = getServerEnv();
    const client = getQdrantClient();

    const queryResponse = await withRetry(() =>
        withTimeout(
            client.query(env.QDRANT_COLLECTION, {
                query: queryEmbedding,
                limit: topK,
                with_payload: true,
                with_vector: true,
            }),
            QDRANT_TIMEOUT_MS,
            'Qdrant query'
        )
    );

    return queryResponse.points
        .map((hit): RetrievedChunk | null => {
            const payload = (hit.payload ?? {}) as Record<string, unknown>;
            const text = typeof payload.text === 'string' ? payload.text : '';
            if (!text) return null;

            const metadata: DocumentChunkMetadata = {
                title: typeof payload.title === 'string' ? payload.title : 'Untitled Document',
                source: typeof payload.source === 'string' ? payload.source : 'unknown',
                section: typeof payload.section === 'string' ? payload.section : 'General',
                chunkIndex: typeof payload.chunkIndex === 'number' ? payload.chunkIndex : 0,
                totalChunks: typeof payload.totalChunks === 'number' ? payload.totalChunks : 1,
                position: typeof payload.position === 'number' ? payload.position : 0,
            };

            const vector = Array.isArray(hit.vector) ? (hit.vector as number[]) : undefined;

            return {
                id: String(hit.id),
                text,
                vectorScore: typeof hit.score === 'number' ? hit.score : 0,
                vector,
                metadata,
            };
        })
        .filter((item): item is RetrievedChunk => item !== null);
}

function lexicalJaccardSimilarity(textA: string, textB: string): number {
    const tokensA = new Set(textA.toLowerCase().split(/\W+/).filter(Boolean));
    const tokensB = new Set(textB.toLowerCase().split(/\W+/).filter(Boolean));
    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let intersection = 0;
    for (const token of tokensA) {
        if (tokensB.has(token)) intersection++;
    }
    const union = tokensA.size + tokensB.size - intersection;
    return union === 0 ? 0 : intersection / union;
}

function chunkSimilarity(a: RetrievedChunk, b: RetrievedChunk): number {
    if (a.vector && b.vector && a.vector.length === b.vector.length && a.vector.length > 0) {
        return Math.max(0, cosineSimilarity(a.vector, b.vector));
    }
    return lexicalJaccardSimilarity(a.text, b.text);
}

/**
 * Applies Maximal Marginal Relevance (MMR) to reduce redundant overlapping chunks
 * while preserving query relevance:
 *   MMR(d_i) = lambda * Sim(d_i, q) - (1 - lambda) * max_{d_j in S} Sim(d_i, d_j)
 */
export function applyMMR(
    results: RetrievedChunk[],
    limit = 6,
    lambda = 0.7
): RetrievedChunk[] {
    if (results.length <= 1 || limit <= 0) {
        return results.slice(0, Math.max(0, limit));
    }

    const clampedLambda = Math.min(1, Math.max(0, lambda));
    const sorted = [...results].sort((a, b) => b.vectorScore - a.vectorScore);
    const targetCount = Math.min(limit, sorted.length);

    const selected: RetrievedChunk[] = [sorted[0]!];
    const remaining = sorted.slice(1);

    while (selected.length < targetCount && remaining.length > 0) {
        let bestIdx = 0;
        let bestMmrScore = -Infinity;

        for (let i = 0; i < remaining.length; i++) {
            const candidate = remaining[i]!;
            let maxSimToSelected = 0;

            for (const alreadySelected of selected) {
                const sim = chunkSimilarity(candidate, alreadySelected);
                if (sim > maxSimToSelected) {
                    maxSimToSelected = sim;
                }
            }

            const mmrScore =
                clampedLambda * candidate.vectorScore - (1 - clampedLambda) * maxSimToSelected;

            if (mmrScore > bestMmrScore) {
                bestMmrScore = mmrScore;
                bestIdx = i;
            }
        }

        const [chosen] = remaining.splice(bestIdx, 1);
        if (chosen) {
            selected.push(chosen);
        }
    }

    return selected;
}

export function resetVectorStoreStateForTests(): void {
    qdrantClient = null;
    collectionInitialized = false;
}