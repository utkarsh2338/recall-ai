'use client';

import React, { useCallback, useState } from 'react';
import {
    AlertCircle,
    ArrowUpRight,
    Compass,
    Loader2,
    MessageSquareText,
    Send,
} from 'lucide-react';
import { RagResponse } from '@/types';
import { AnswerCard } from './answer-card';
import { SourceAccordion } from './source-accordion';
import { TelemetryBar } from './telemetry-bar';

const EXAMPLE_QUERIES = [
    'What are the core architectural components described in the indexed documents?',
    'Summarize the key quantitative limits, thresholds, or metrics mentioned.',
    'How do the different sections compare on reliability and error handling?',
];

export function QueryPanel() {
    const [query, setQuery] = useState('');
    const [isQuerying, setIsQuerying] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [ragResponse, setRagResponse] = useState<RagResponse | null>(null);
    const [expandedCitations, setExpandedCitations] = useState<Set<number>>(new Set([1]));
    const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);

    const executeQuery = useCallback(
        async (questionText: string) => {
            if (isQuerying) return;
            const clean = questionText.trim();
            if (!clean) {
                setErrorMsg('Please enter a question to search your knowledge base.');
                return;
            }

            setErrorMsg(null);
            setIsQuerying(true);
            setHighlightedCitation(null);

            try {
                const res = await fetch('/api/query', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ query: clean }),
                });

                const data = await res.json();
                if (!res.ok) {
                    throw new Error(data?.error || `Query request failed with status ${res.status}.`);
                }

                const parsed = data as RagResponse;
                setRagResponse(parsed);
                if (parsed.citations.length > 0) {
                    setExpandedCitations(new Set([parsed.citations[0]!.number]));
                } else {
                    setExpandedCitations(new Set());
                }
            } catch (err) {
                setErrorMsg(
                    err instanceof Error ? err.message : 'Network error occurred while querying documents.'
                );
            } finally {
                setIsQuerying(false);
            }
        },
        [isQuerying]
    );

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        void executeQuery(query);
    };

    const handleSelectCitation = useCallback((citationNumber: number) => {
        setExpandedCitations((prev) => {
            const next = new Set(prev);
            next.add(citationNumber);
            return next;
        });
        setHighlightedCitation(citationNumber);

        const element = document.getElementById(`citation-card-${citationNumber}`);
        if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        setTimeout(() => {
            setHighlightedCitation((current) => (current === citationNumber ? null : current));
        }, 2200);
    }, []);

    const handleToggleCitation = useCallback((citationNumber: number) => {
        setExpandedCitations((prev) => {
            const next = new Set(prev);
            if (next.has(citationNumber)) {
                next.delete(citationNumber);
            } else {
                next.add(citationNumber);
            }
            return next;
        });
    }, []);

    return (
        <main className="flex flex-col gap-5 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 shadow-xl shadow-black/30 backdrop-blur-sm sm:p-6">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-indigo-400">
                        <MessageSquareText className="h-4 w-4" />
                    </div>
                    <div>
                        <h2 className="text-base font-semibold text-zinc-100">Grounded Knowledge Query</h2>
                        <p className="text-xs text-zinc-400">
                            Qdrant Cosine → MMR (λ=0.7) → Cohere Rerank → Gemini Grounded Synthesis
                        </p>
                    </div>
                </div>
            </div>

            {/* Query Form */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <div className="relative">
                    <textarea
                        rows={3}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                e.preventDefault();
                                void executeQuery(query);
                            }
                        }}
                        disabled={isQuerying}
                        placeholder="Ask a question grounded in your indexed documents... (Ctrl/Cmd + Enter to ask)"
                        className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5 pr-28 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
                    />
                    <button
                        type="submit"
                        disabled={isQuerying || !query.trim()}
                        className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-md transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400/50 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                        {isQuerying ? (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>Searching</span>
                            </>
                        ) : (
                            <>
                                <Send className="h-3.5 w-3.5" />
                                <span>Ask</span>
                            </>
                        )}
                    </button>
                </div>

                {/* Suggested Example Queries */}
                <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
                        <Compass className="h-3.5 w-3.5 text-zinc-400" />
                        Try:
                    </span>
                    {EXAMPLE_QUERIES.map((sample) => (
                        <button
                            key={sample}
                            type="button"
                            disabled={isQuerying}
                            onClick={() => {
                                setQuery(sample);
                                void executeQuery(sample);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/80 px-3 py-1 text-left text-[11px] text-zinc-300 transition hover:border-indigo-500/40 hover:bg-zinc-900 hover:text-indigo-200 disabled:opacity-50"
                        >
                            <span className="line-clamp-1 max-w-[260px] sm:max-w-[320px]">{sample}</span>
                            <ArrowUpRight className="h-3 w-3 shrink-0 text-zinc-500" />
                        </button>
                    ))}
                </div>
            </form>

            {/* Error State */}
            {errorMsg && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-950/30 p-3.5 text-xs text-rose-200"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <p className="leading-relaxed">{errorMsg}</p>
                </div>
            )}

            {/* Loading State */}
            {isQuerying && (
                <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-5">
                    <div className="flex items-center gap-2.5 text-xs font-medium text-indigo-300">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>
                            Retrieving Qdrant vectors, applying MMR diversity filter, reranking with Cohere &
                            synthesizing grounded answer...
                        </span>
                    </div>
                    <div className="space-y-2.5 pt-1">
                        <div className="h-3.5 w-3/4 animate-pulse rounded bg-zinc-800/80" />
                        <div className="h-3.5 w-full animate-pulse rounded bg-zinc-800/80" />
                        <div className="h-3.5 w-5/6 animate-pulse rounded bg-zinc-800/80" />
                    </div>
                </div>
            )}

            {/* Results View */}
            {!isQuerying && ragResponse && (
                <div className="flex flex-col gap-4">
                    <TelemetryBar metrics={ragResponse.metrics} />

                    <AnswerCard
                        answer={ragResponse.answer}
                        citations={ragResponse.citations}
                        noAnswer={ragResponse.noAnswer}
                        onSelectCitation={handleSelectCitation}
                    />

                    <SourceAccordion
                        citations={ragResponse.citations}
                        expandedNumbers={expandedCitations}
                        highlightedNumber={highlightedCitation}
                        onToggle={handleToggleCitation}
                        onExpandAll={() =>
                            setExpandedCitations(new Set(ragResponse.citations.map((c) => c.number)))
                        }
                        onCollapseAll={() => setExpandedCitations(new Set())}
                    />
                </div>
            )}

            {/* Empty Initial State */}
            {!isQuerying && !ragResponse && !errorMsg && (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800/80 bg-zinc-950/30 px-6 py-12 text-center">
                    <div className="mb-3 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-3 text-indigo-400">
                        <MessageSquareText className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-medium text-zinc-200">Ready for Grounded Retrieval</h3>
                    <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
                        Index one or more documents on the left panel, then ask any question above. Every
                        factual statement is verified against retrieved Qdrant chunks with clickable inline
                        citations and real latency telemetry.
                    </p>
                </div>
            )}
        </main>
    );
}