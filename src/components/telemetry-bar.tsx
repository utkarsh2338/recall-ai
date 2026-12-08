'use client';

import React from 'react';
import { Activity, Coins, Cpu, Database, Sparkles } from 'lucide-react';
import { RagMetrics } from '@/types';

interface TelemetryBarProps {
    metrics: RagMetrics;
}

export function TelemetryBar({ metrics }: TelemetryBarProps) {
    return (
        <div
            aria-label="Request Telemetry Metrics"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 py-2.5 font-mono text-xs shadow-inner"
        >
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-zinc-200">
                <Activity className="h-3.5 w-3.5 text-indigo-400" />
                <span className="text-zinc-400">Total:</span>
                <span className="font-semibold text-zinc-100">{metrics.totalMs.toLocaleString()}ms</span>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-zinc-200">
                <Database className="h-3.5 w-3.5 text-sky-400" />
                <span className="text-zinc-400">Retrieval:</span>
                <span className="font-semibold text-sky-300">{metrics.retrievalMs.toLocaleString()}ms</span>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-zinc-200">
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                <span className="text-zinc-400">Rerank:</span>
                <span className="font-semibold text-violet-300">{metrics.rerankMs.toLocaleString()}ms</span>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-zinc-200">
                <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-zinc-400">LLM:</span>
                <span className="font-semibold text-emerald-300">{metrics.llmMs.toLocaleString()}ms</span>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-zinc-200">
                <span className="text-zinc-400">Tokens:</span>
                <span className="font-semibold text-zinc-100">
                    {metrics.inputTokens.toLocaleString()} in / {metrics.outputTokens.toLocaleString()} out
                </span>
            </div>

            <div
                title="Estimated using documented Gemini & Cohere API pricing"
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-amber-200"
            >
                <Coins className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300/80">Est. Cost:</span>
                <span className="font-semibold text-amber-200">${metrics.estimatedCost.toFixed(4)}</span>
            </div>
        </div>
    );
}   