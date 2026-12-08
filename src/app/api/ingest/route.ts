import { NextResponse } from 'next/server';
import { chunkDocument } from '@/lib/chunker';
import { embedDocuments } from '@/lib/embeddings';
import { EnvConfigurationError, getServerEnv } from '@/lib/env';
import { slugifyFilename } from '@/lib/utils';
import { upsertChunks } from '@/lib/vectorStore';
import { IngestResponse } from '@/types';

const MAX_DOCUMENT_CHARS = 500_000;

export async function POST(request: Request) {
    const startTime = performance.now();

    try {
        getServerEnv();

        let body: unknown;
        try {
            body = await request.json();
        } catch {
            return NextResponse.json(
                { error: 'Invalid JSON request payload.' },
                { status: 400 }
            );
        }

        if (!body || typeof body !== 'object') {
            return NextResponse.json(
                { error: 'Request body must be a JSON object.' },
                { status: 400 }
            );
        }

        const { title, text, source } = body as Record<string, unknown>;

        if (typeof title !== 'string' || title.trim().length === 0) {
            return NextResponse.json(
                { error: 'Document title is required and cannot be empty.' },
                { status: 400 }
            );
        }

        if (typeof text !== 'string' || text.trim().length === 0) {
            return NextResponse.json(
                { error: 'Document text is required and cannot be empty.' },
                { status: 400 }
            );
        }

        if (text.length > MAX_DOCUMENT_CHARS) {
            return NextResponse.json(
                {
                    error: `Document exceeds maximum size of ${MAX_DOCUMENT_CHARS.toLocaleString()} characters.`,
                },
                { status: 413 }
            );
        }

        const cleanTitle = title.trim();
        const cleanSource =
            typeof source === 'string' && source.trim().length > 0
                ? source.trim()
                : slugifyFilename(cleanTitle);

        const chunks = chunkDocument({
            title: cleanTitle,
            text,
            source: cleanSource,
        });

        const embeddings = await embedDocuments(chunks.map((c) => c.text));
        await upsertChunks(chunks, embeddings);

        const elapsedMs = Math.max(1, Math.round(performance.now() - startTime));

        const responsePayload: IngestResponse = {
            success: true,
            indexedChunks: chunks.length,
            elapsedMs,
            title: cleanTitle,
            source: cleanSource,
        };

        return NextResponse.json(responsePayload, { status: 200 });
    } catch (error) {
        if (error instanceof EnvConfigurationError) {
            return NextResponse.json({ error: error.message }, { status: 503 });
        }

        const message =
            error instanceof Error ? error.message : 'Unexpected server error during document ingestion.';
        const status = message.toLowerCase().includes('rate limit') || message.includes('429') ? 429 : 500;

        console.error('[API /ingest] Error:', error);
        return NextResponse.json({ error: message }, { status });
    }
}