import { NextResponse } from 'next/server';
import { EnvConfigurationError, getServerEnv } from '@/lib/env';
import { runRagQuery } from '@/lib/ragPipeline';

export async function POST(request: Request) {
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

        const { query } = body as Record<string, unknown>;

        if (typeof query !== 'string' || query.trim().length === 0) {
            return NextResponse.json(
                { error: 'Query string is required and cannot be empty.' },
                { status: 400 }
            );
        }

        const result = await runRagQuery(query);
        return NextResponse.json(result, { status: 200 });
    } catch (error) {
        if (error instanceof EnvConfigurationError) {
            return NextResponse.json({ error: error.message }, { status: 503 });
        }

        const message =
            error instanceof Error ? error.message : 'Unexpected server error during query execution.';
        const status =
            message.includes('cannot be empty') || message.includes('exceeds maximum')
                ? 400
                : message.toLowerCase().includes('rate limit') || message.includes('429')
                    ? 429
                    : 500;

        console.error('[API /query] Error:', error);
        return NextResponse.json({ error: message }, { status });
    }
}