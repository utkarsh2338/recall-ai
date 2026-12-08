import { describe, expect, it } from 'vitest';
import { generateChunkUuid } from '../src/lib/utils';
import { applyMMR } from '../src/lib/vectorStore';
import { RetrievedChunk } from '../src/types';

describe('VectorStore Deterministic IDs & MMR Deduplication', () => {
    it('produces identical deterministic UUIDv5 IDs regardless of title casing or extra whitespace', () => {
        const id1 = generateChunkUuid('Machine Learning Primer', 0);
        const id2 = generateChunkUuid('  machine   learning primer  ', 0);
        const id3 = generateChunkUuid('Machine Learning Primer', 1);

        expect(id1).toBe(id2);
        expect(id1).not.toBe(id3);
    });

    it('penalizes redundant near-duplicate chunks via Maximal Marginal Relevance (lambda = 0.7)', () => {
        const candidates: RetrievedChunk[] = [
            {
                id: 'chunk-1',
                text: 'Supervised learning trains models on labeled input-output pairs.',
                vectorScore: 0.94,
                vector: [0.99, 0.14, 0.0],
                metadata: {
                    title: 'ML Guide',
                    source: 'ml.md',
                    section: 'Supervised Learning',
                    chunkIndex: 0,
                    totalChunks: 4,
                    position: 0,
                },
            },
            {
                id: 'chunk-2-duplicate',
                text: 'Supervised learning trains predictive models using labeled input-output examples.',
                vectorScore: 0.92,
                vector: [0.985, 0.17, 0.0],
                metadata: {
                    title: 'ML Guide',
                    source: 'ml.md',
                    section: 'Supervised Learning',
                    chunkIndex: 1,
                    totalChunks: 4,
                    position: 450,
                },
            },
            {
                id: 'chunk-3-diverse',
                text: 'Evaluation relies on held-out validation splits and cross-entropy loss.',
                vectorScore: 0.85,
                vector: [0.25, 0.25, 0.935],
                metadata: {
                    title: 'ML Guide',
                    source: 'ml.md',
                    section: 'Model Evaluation',
                    chunkIndex: 2,
                    totalChunks: 4,
                    position: 1200,
                },
            },
        ];

        const selected = applyMMR(candidates, 2, 0.7);

        expect(selected).toHaveLength(2);
        expect(selected[0]?.id).toBe('chunk-1');
        expect(selected[1]?.id).toBe('chunk-3-diverse');
    });
});