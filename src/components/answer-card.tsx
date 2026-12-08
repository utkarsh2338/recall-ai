'use client';

import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Quote } from 'lucide-react';
import { Citation } from '@/types';

interface AnswerCardProps {
    answer: string;
    citations: Citation[];
    noAnswer: boolean;
    onSelectCitation: (citationNumber: number) => void;
}

export function AnswerCard({
    answer,
    citations,
    noAnswer,
    onSelectCitation,
}: AnswerCardProps) {
    const citationMap = useMemo(() => {
        const map = new Map<number, Citation>();
        for (const c of citations) {
            map.set(c.number, c);
        }
        return map;
    }, [citations]);

    const renderedParagraphs = useMemo(() => {
        const paragraphs = answer.split(/\n{2,}/);
        return paragraphs.map((paragraph, pIdx) => {
            const tokens = paragraph.split(/(\[\d+\])/g);
            return (
                <p key={pIdx} className="leading-7 text-zinc-200">
                    {tokens.map((part, tIdx) => {
                        const match = /^\[(\d+)\]$/.exec(part);
                        if (!match) {
                            return <React.Fragment key={tIdx}>{part}</React.Fragment>;
                        }

                        const num = Number.parseInt(match[1]!, 10);
                        const citation = citationMap.get(num);

                        if (!citation) {
                            return <React.Fragment key={tIdx}>{part}</React.Fragment>;
                        }

                        return (
                            <button
                                key={tIdx}
                                type="button"
                                onClick={() => onSelectCitation(num)}
                                title={`Jump to source [${num}]: ${citation.title} — ${citation.section}`}
                                className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-200 transition hover:border-indigo-400 hover:bg-indigo-500/35 focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                            >
                                {num}
                            </button>
                        );
                    })}
                </p>
            );
        });
    }, [answer, citationMap, onSelectCitation]);

    return (
        <div
            className={`rounded-2xl border p-5 shadow-lg transition ${noAnswer
                ? 'border-amber-500/35 bg-amber-950/15'
                : 'border-zinc-800/90 bg-zinc-900/75'
                }`}
        >
            <div className="mb-3.5 flex items-center justify-between border-b border-zinc-800/80 pb-3">
                <div className="flex items-center gap-2">
                    {noAnswer ? (
                        <>
                            <AlertTriangle className="h-4 w-4 text-amber-400" />
                            <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                                Insufficient Context
                            </span>
                        </>
                    ) : (
                        <>
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                                Grounded Answer
                            </span>
                        </>
                    )}
                </div>

                {!noAnswer && citations.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                        <Quote className="h-3.5 w-3.5 text-indigo-400" />
                        {citations.length} {citations.length === 1 ? 'source cited' : 'sources cited'}
                    </span>
                )}
            </div>

            <div className="space-y-3 text-sm">{renderedParagraphs}</div>

            {noAnswer && (
                <p className="mt-3 rounded-lg border border-amber-500/20 bg-zinc-950/60 px-3 py-2 text-xs text-amber-200/80">
                    Recall AI strictly enforces context grounding and will not extrapolate or fabricate facts
                    beyond indexed documents.
                </p>
            )}
        </div>
    );
}