'use client';

import React from 'react';
import { BookOpen, ChevronDown, ChevronRight, FileCode2, Hash } from 'lucide-react';
import { Citation } from '@/types';

interface SourceAccordionProps {
    citations: Citation[];
    expandedNumbers: Set<number>;
    highlightedNumber: number | null;
    onToggle: (citationNumber: number) => void;
    onExpandAll: () => void;
    onCollapseAll: () => void;
}

export function SourceAccordion({
    citations,
    expandedNumbers,
    highlightedNumber,
    onToggle,
    onExpandAll,
    onCollapseAll,
}: SourceAccordionProps) {
    if (citations.length === 0) {
        return null;
    }

    return (
        <section aria-label="Retrieved Source Citations" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-indigo-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        Verified Source Snippets ({citations.length})
                    </h3>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                    <button
                        type="button"
                        onClick={onExpandAll}
                        className="text-zinc-400 transition hover:text-zinc-200"
                    >
                        Expand all
                    </button>
                    <span className="text-zinc-700">|</span>
                    <button
                        type="button"
                        onClick={onCollapseAll}
                        className="text-zinc-400 transition hover:text-zinc-200"
                    >
                        Collapse all
                    </button>
                </div>
            </div>

            <div className="flex flex-col gap-2.5">
                {citations.map((citation) => {
                    const isExpanded = expandedNumbers.has(citation.number);
                    const isHighlighted = highlightedNumber === citation.number;

                    return (
                        <div
                            key={citation.chunkId}
                            id={`citation-card-${citation.number}`}
                            className={`overflow-hidden rounded-xl border transition-all duration-300 ${isHighlighted
                                ? 'border-indigo-400 bg-indigo-950/20 ring-2 ring-indigo-500/30'
                                : 'border-zinc-800/90 bg-zinc-900/60 hover:border-zinc-700'
                                }`}
                        >
                            <button
                                type="button"
                                onClick={() => onToggle(citation.number)}
                                aria-expanded={isExpanded}
                                className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left"
                            >
                                <div className="flex min-w-0 items-start gap-3">
                                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-indigo-500/40 bg-indigo-500/15 font-mono text-xs font-semibold text-indigo-300">
                                        [{citation.number}]
                                    </span>

                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="truncate text-sm font-medium text-zinc-100">
                                                {citation.title}
                                            </span>
                                            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                                                <FileCode2 className="h-3 w-3 text-zinc-500" />
                                                {citation.source}
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                                            <span className="truncate text-indigo-300/90">
                                                Section: {citation.section}
                                            </span>
                                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-500">
                                                <Hash className="h-3 w-3" />
                                                Chunk {citation.chunkIndex + 1} of {citation.totalChunks}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-3">
                                    <div className="hidden flex-col items-end font-mono text-[11px] sm:flex">
                                        <span className="text-sky-300">
                                            Vector: {citation.vectorScore.toFixed(4)}
                                        </span>
                                        <span className="text-violet-300">
                                            Rerank: {citation.rerankScore.toFixed(4)}
                                        </span>
                                    </div>
                                    {isExpanded ? (
                                        <ChevronDown className="h-4 w-4 text-zinc-400" />
                                    ) : (
                                        <ChevronRight className="h-4 w-4 text-zinc-400" />
                                    )}
                                </div>
                            </button>

                            {isExpanded && (
                                <div className="border-t border-zinc-800/80 bg-zinc-950/80 px-4 py-3.5">
                                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                                        <span>Chunk ID: {citation.chunkId}</span>
                                        <div className="flex items-center gap-3 sm:hidden">
                                            <span className="text-sky-300">
                                                Vector: {citation.vectorScore.toFixed(4)}
                                            </span>
                                            <span className="text-violet-300">
                                                Rerank: {citation.rerankScore.toFixed(4)}
                                            </span>
                                        </div>
                                    </div>
                                    <pre className="whitespace-pre-wrap break-words rounded-lg border border-zinc-800/70 bg-zinc-900/70 p-3 font-mono text-xs leading-relaxed text-zinc-300">
                                        {citation.text}
                                    </pre>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}