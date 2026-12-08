import { describe, expect, it } from 'vitest';
import { chunkDocument } from '../src/lib/chunker';

describe('chunkDocument (Structure-Aware Recursive Chunker)', () => {
    it('preserves Markdown heading hierarchy in section metadata', () => {
        const markdown = [
            '# Platform Overview',
            'Recall AI indexes technical documentation into Qdrant Cloud.',
            '',
            '## Retrieval Pipeline',
            'We apply Maximal Marginal Relevance followed by Cohere Rerank.',
            '',
            '### Latency Targets',
            'End-to-end p95 query latency remains under 1,200 milliseconds.',
        ].join('\n');

        const chunks = chunkDocument({
            title: 'Architecture Guide',
            text: markdown,
            source: 'architecture.md',
            options: { targetTokens: 60, overlapRatio: 0.15 },
        });

        expect(chunks.length).toBe(3);
        expect(chunks[0]?.metadata.section).toBe('Platform Overview');
        expect(chunks[1]?.metadata.section).toBe('Platform Overview > Retrieval Pipeline');
        expect(chunks[2]?.metadata.section).toBe(
            'Platform Overview > Retrieval Pipeline > Latency Targets'
        );
        expect(chunks.map((c) => c.metadata.chunkIndex)).toEqual([0, 1, 2]);
        expect(chunks.every((c) => c.metadata.totalChunks === 3)).toBe(true);
    });

    it('respects target chunk size (~900 tokens / 3,600 chars) and 15% overlap on long sections', () => {
        const paragraph =
            'Vector search retrieves semantically similar passages by comparing dense embeddings in high-dimensional cosine space. ';
        const longText = `# Deep Dive\n\n${Array.from({ length: 120 }, () => paragraph).join('\n\n')}`;

        const chunks = chunkDocument({
            title: 'Vector Search Manual',
            text: longText,
            source: 'vector-manual.md',
        });

        expect(chunks.length).toBeGreaterThan(2);
        for (const chunk of chunks) {
            // Allow slight tolerance for whole-paragraph/sentence boundary preservation
            expect(chunk.text.length).toBeLessThanOrEqual(4200);
            expect(chunk.metadata.section).toBe('Deep Dive');
        }

        // Verify 15% overlap carries shared trailing content into the subsequent chunk
        const firstEnd = chunks[0]!.text.slice(-200);
        expect(chunks[1]!.text).toContain(firstEnd.trim());
    });

    it('handles plain-text documents without headings and generates deterministic UUIDv5 IDs', () => {
        const plainText =
            'First paragraph explaining ingestion.\n\nSecond paragraph explaining embedding dimensions.\n\nThird paragraph explaining citations.';

        const runA = chunkDocument({
            title: 'Plain Notes',
            text: plainText,
            source: 'notes.txt',
        });
        const runB = chunkDocument({
            title: 'Plain Notes',
            text: plainText,
            source: 'notes.txt',
        });

        expect(runA).toHaveLength(1);
        expect(runA[0]?.metadata.section).toBe('Document Overview');
        expect(runA[0]?.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        );
        expect(runA[0]?.id).toBe(runB[0]?.id);
    });

    it('throws descriptive validation errors on missing title or empty text', () => {
        expect(() => chunkDocument({ title: '   ', text: 'Valid content' })).toThrow(
            /title is required/i
        );
        expect(() => chunkDocument({ title: 'Valid Title', text: '   \n  ' })).toThrow(
            /cannot be empty/i
        );
    });
});