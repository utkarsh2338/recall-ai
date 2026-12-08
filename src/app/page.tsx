'use client';

import React, { useCallback, useState } from 'react';
import { IngestionPanel } from '@/components/ingestion-panel';
import { QueryPanel } from '@/components/query-panel';
import { IndexedDocumentRecord } from '@/types';

export default function HomePage() {
    const [indexedDocs, setIndexedDocs] = useState<IndexedDocumentRecord[]>([]);

    const handleDocumentIndexed = useCallback((record: IndexedDocumentRecord) => {
        setIndexedDocs((prev) => {
            const filtered = prev.filter(
                (item) => item.title.toLowerCase() !== record.title.toLowerCase()
            );
            return [record, ...filtered];
        });
    }, []);

    return (
        <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-950/20 via-zinc-950 to-zinc-950">
            <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-5">
                        <IngestionPanel indexedDocs={indexedDocs} onDocumentIndexed={handleDocumentIndexed} />
                    </div>
                    <div className="lg:col-span-7">
                        <QueryPanel />
                    </div>
                </div>
            </div>
        </div>
    );
}