'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    Database,
    FileText,
    Layers,
    Loader2,
    RefreshCw,
    Sparkles,
    UploadCloud,
} from 'lucide-react';
import { IndexedDocumentRecord, IngestResponse } from '@/types';

interface IngestionPanelProps {
    indexedDocs: IndexedDocumentRecord[];
    onDocumentIndexed: (record: IndexedDocumentRecord) => void;
}

const ALLOWED_EXTENSIONS = ['.txt', '.md'];
const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

function generateDefaultSource(title: string): string {
    const slug = title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${slug || 'untitled-document'}.md`;
}

export function IngestionPanel({ indexedDocs, onDocumentIndexed }: IngestionPanelProps) {
    const [title, setTitle] = useState('');
    const [source, setSource] = useState('');
    const [sourceManuallyEdited, setSourceManuallyEdited] = useState(false);
    const [text, setText] = useState('');
    const [isDragging, setIsDragging] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [lastResult, setLastResult] = useState<IngestResponse | null>(null);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const stats = useMemo(() => {
        const charCount = text.length;
        const estTokens = Math.ceil(charCount / 4);
        const estChunks = charCount === 0 ? 0 : Math.max(1, Math.ceil(estTokens / 765));
        return { charCount, estTokens, estChunks };
    }, [text]);

    const handleTitleChange = (value: string) => {
        setTitle(value);
        if (!sourceManuallyEdited) {
            setSource(value.trim() ? generateDefaultSource(value) : '');
        }
    };

    const handleFileLoad = useCallback(
        async (file: File) => {
            setErrorMsg(null);
            const lowerName = file.name.toLowerCase();
            const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

            if (!hasValidExt) {
                setErrorMsg('Unsupported file format. Please upload a .txt or .md file.');
                return;
            }

            if (file.size > MAX_FILE_SIZE_BYTES) {
                setErrorMsg('File exceeds the 2 MB limit. Please upload a smaller text or Markdown file.');
                return;
            }

            try {
                const content = await file.text();
                if (!content.trim()) {
                    setErrorMsg('The selected file is empty.');
                    return;
                }

                setText(content);
                setSource(file.name);
                setSourceManuallyEdited(true);

                if (!title.trim()) {
                    const baseTitle = file.name
                        .replace(/\.(txt|md)$/i, '')
                        .replace(/[-_]+/g, ' ')
                        .replace(/\b\w/g, (ch) => ch.toUpperCase());
                    setTitle(baseTitle);
                }
            } catch {
                setErrorMsg('Failed to read file contents from disk.');
            }
        },
        [title]
    );

    const onDrop = useCallback(
        (e: React.DragEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) {
                void handleFileLoad(file);
            }
        },
        [handleFileLoad]
    );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;

        setErrorMsg(null);
        setLastResult(null);

        const cleanTitle = title.trim();
        const cleanText = text.trim();

        if (!cleanTitle) {
            setErrorMsg('Please enter a document title before indexing.');
            return;
        }
        if (!cleanText) {
            setErrorMsg('Please upload a file or paste document content before indexing.');
            return;
        }

        setIsSubmitting(true);
        try {
            const response = await fetch('/api/ingest', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: cleanTitle,
                    text: cleanText,
                    source: source.trim() || generateDefaultSource(cleanTitle),
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data?.error || `Indexing failed with status ${response.status}.`);
            }

            const ingestRes = data as IngestResponse;
            const isUpdate = indexedDocs.some(
                (d) => d.title.toLowerCase() === ingestRes.title.toLowerCase()
            );

            setLastResult(ingestRes);
            onDocumentIndexed({
                title: ingestRes.title,
                source: ingestRes.source,
                indexedChunks: ingestRes.indexedChunks,
                elapsedMs: ingestRes.elapsedMs,
                indexedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                isUpdate,
            });
        } catch (err) {
            setErrorMsg(
                err instanceof Error ? err.message : 'Network error occurred while indexing document.'
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <aside className="flex flex-col gap-5 rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-5 shadow-xl shadow-black/30 backdrop-blur-sm sm:p-6">
            {/* Brand Header */}
            <div className="flex items-start justify-between border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 shadow-inner">
                        <Sparkles className="h-5 w-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-base font-semibold tracking-tight text-zinc-100">Recall AI</h1>
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-emerald-300">
                                RAG v1
                            </span>
                        </div>
                        <p className="text-xs text-zinc-400">Context-Aware Knowledge Assistant</p>
                    </div>
                </div>
                <div
                    title="Vector Store: Qdrant Cloud (768d Cosine)"
                    className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-[11px] text-zinc-400"
                >
                    <Database className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Qdrant</span>
                </div>
            </div>

            {/* Ingestion Form */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="doc-title" className="text-xs font-medium text-zinc-300">
                            Document Title <span className="text-rose-400">*</span>
                        </label>
                        <input
                            id="doc-title"
                            type="text"
                            value={title}
                            onChange={(e) => handleTitleChange(e.target.value)}
                            disabled={isSubmitting}
                            placeholder="e.g., System Architecture Spec"
                            className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="doc-source" className="text-xs font-medium text-zinc-300">
                            Source Filename
                        </label>
                        <input
                            id="doc-source"
                            type="text"
                            value={source}
                            onChange={(e) => {
                                setSource(e.target.value);
                                setSourceManuallyEdited(true);
                            }}
                            disabled={isSubmitting}
                            placeholder="architecture-spec.md"
                            className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 font-mono text-xs text-zinc-200 placeholder-zinc-500 outline-none transition focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
                        />
                    </div>
                </div>

                {/* Drag and Drop Area */}
                <div
                    onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={onDrop}
                    onClick={() => !isSubmitting && fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            fileInputRef.current?.click();
                        }
                    }}
                    className={`group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition ${isDragging
                        ? 'border-indigo-400 bg-indigo-500/10'
                        : 'border-zinc-700/80 bg-zinc-950/50 hover:border-zinc-600 hover:bg-zinc-900/80'
                        } ${isSubmitting ? 'pointer-events-none opacity-60' : ''}`}
                >
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,.md,text/plain,text/markdown"
                        className="hidden"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleFileLoad(file);
                            e.target.value = '';
                        }}
                    />
                    <div className="rounded-full border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition group-hover:border-indigo-500/40 group-hover:text-indigo-300">
                        <UploadCloud className="h-5 w-5" />
                    </div>
                    <div className="space-y-0.5">
                        <p className="text-xs font-medium text-zinc-200">
                            Drop a <span className="font-mono text-indigo-300">.md</span> or{' '}
                            <span className="font-mono text-indigo-300">.txt</span> file here, or click to browse
                        </p>
                        <p className="text-[11px] text-zinc-500">
                            Structure-aware recursive chunking (~900 tokens, 15% overlap)
                        </p>
                    </div>
                </div>

                {/* Text Paste Area */}
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <label htmlFor="doc-content" className="text-xs font-medium text-zinc-300">
                            Document Content <span className="text-rose-400">*</span>
                        </label>
                        {text.length > 0 && (
                            <button
                                type="button"
                                onClick={() => {
                                    setText('');
                                    setLastResult(null);
                                    setErrorMsg(null);
                                }}
                                disabled={isSubmitting}
                                className="text-[11px] text-zinc-400 transition hover:text-zinc-200 disabled:opacity-50"
                            >
                                Clear text
                            </button>
                        )}
                    </div>
                    <textarea
                        id="doc-content"
                        rows={8}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        disabled={isSubmitting}
                        placeholder="Paste Markdown or plain-text knowledge base content here..."
                        className="resize-y rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 font-mono text-xs leading-relaxed text-zinc-200 placeholder-zinc-600 outline-none transition focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                        <span>
                            {stats.charCount.toLocaleString()} chars · ~{stats.estTokens.toLocaleString()} tokens
                        </span>
                        <span className="flex items-center gap-1 text-zinc-400">
                            <Layers className="h-3 w-3 text-indigo-400" />
                            Est. {stats.estChunks} {stats.estChunks === 1 ? 'chunk' : 'chunks'}
                        </span>
                    </div>
                </div>

                {/* Submit Button */}
                <button
                    type="submit"
                    disabled={isSubmitting || !title.trim() || !text.trim()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-950/50 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400/50 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 disabled:shadow-none"
                >
                    {isSubmitting ? (
                        <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Chunking, Embedding & Upserting...</span>
                        </>
                    ) : (
                        <>
                            <Database className="h-4 w-4" />
                            <span>Index Document</span>
                        </>
                    )}
                </button>
            </form>

            {/* Error Feedback */}
            {errorMsg && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-xs text-rose-200"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <p className="leading-relaxed">{errorMsg}</p>
                </div>
            )}

            {/* Success Status Banner */}
            {lastResult && (
                <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3.5 text-xs">
                    <div className="flex items-center gap-2 font-medium text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>Indexed into Qdrant Cloud</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-emerald-500/20 bg-zinc-950/60 p-2 font-mono text-[11px]">
                        <div>
                            <span className="block text-[10px] text-zinc-500">CHUNKS</span>
                            <span className="font-semibold text-zinc-100">{lastResult.indexedChunks}</span>
                        </div>
                        <div>
                            <span className="block text-[10px] text-zinc-500">LATENCY</span>
                            <span className="font-semibold text-zinc-100">{lastResult.elapsedMs}ms</span>
                        </div>
                        <div className="truncate">
                            <span className="block text-[10px] text-zinc-500">SOURCE</span>
                            <span className="font-semibold text-zinc-100" title={lastResult.source}>
                                {lastResult.source}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {/* Indexed Session History */}
            <div className="flex flex-col gap-2 border-t border-zinc-800/80 pt-4">
                <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Session Knowledge Base ({indexedDocs.length})
                    </h2>
                    <span className="text-[11px] text-zinc-500">Idempotent UUIDv5</span>
                </div>

                {indexedDocs.length === 0 ? (
                    <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/40 px-3.5 py-4 text-center text-xs text-zinc-500">
                        No documents indexed in this session yet. Upload a file or paste text above to populate
                        your Qdrant vector store.
                    </div>
                ) : (
                    <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
                        {indexedDocs.map((doc) => (
                            <li
                                key={`${doc.title}-${doc.indexedAt}`}
                                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-xs"
                            >
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <FileText className="h-4 w-4 shrink-0 text-indigo-400" />
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <p className="truncate font-medium text-zinc-200">{doc.title}</p>
                                            {doc.isUpdate && (
                                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                                                    <RefreshCw className="h-2.5 w-2.5" />
                                                    Updated
                                                </span>
                                            )}
                                        </div>
                                        <p className="truncate font-mono text-[11px] text-zinc-500">{doc.source}</p>
                                    </div>
                                </div>
                                <div className="shrink-0 text-right font-mono text-[11px] text-zinc-400">
                                    <div>{doc.indexedChunks} chunks</div>
                                    <div className="text-[10px] text-zinc-500">{doc.elapsedMs}ms</div>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </aside>
    );
}