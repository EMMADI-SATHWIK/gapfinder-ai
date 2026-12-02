'use client';

import { useState } from 'react';
import { BookOpen, Layers, Search, Sparkles } from 'lucide-react';
import type { RetrievalHit, StudyChunk } from '@/lib/types';

interface SourceInspectorProps {
  retrievedHits: RetrievalHit[];
  allChunks: StudyChunk[];
  highlightedChunkId: string | null;
  highlightedQuote: string | null;
  onSelectChunk: (chunkId: string) => void;
}

function renderWithHighlight(text: string, quote: string | null) {
  if (!quote || quote.trim().length < 6) {
    return <span>{text}</span>;
  }
  const idx = text.toLowerCase().indexOf(quote.toLowerCase());
  if (idx === -1) {
    return <span>{text}</span>;
  }
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + quote.length);
  const after = text.slice(idx + quote.length);
  return (
    <>
      <span>{before}</span>
      <mark className="rounded bg-amber-200/80 px-0.5 text-slate-950 font-medium">
        {match}
      </mark>
      <span>{after}</span>
    </>
  );
}

const ORIGIN_LABELS: Record<RetrievalHit['queryOrigin'], { label: string; style: string }> = {
  concept: {
    label: 'Concept Query',
    style: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  student_answer: {
    label: 'Student Claim Query',
    style: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  both: {
    label: 'Dual-Query Match',
    style: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  tutor_query: {
    label: 'Tutor Turn Retrieval',
    style: 'bg-teal-50 text-teal-700 border-teal-200',
  },
};

export function SourceInspector({
  retrievedHits,
  allChunks,
  highlightedChunkId,
  highlightedQuote,
  onSelectChunk,
}: SourceInspectorProps) {
  const [tab, setTab] = useState<'retrieved' | 'all'>('retrieved');
  const [filter, setFilter] = useState('');

  const filteredChunks = allChunks.filter((c) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      c.rawText.toLowerCase().includes(q) ||
      c.sectionPath.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q)
    );
  });

  return (
    <aside className="flex h-full flex-col border-l border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              RAG Evidence & Trace
            </h2>
          </div>
          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
            BM25 + MMR
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500">
          BM25-ranked passages grounding every probe and grade
        </p>

        <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setTab('retrieved')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === 'retrieved'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Retrieved ({retrievedHits.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              tab === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Chunks ({allChunks.length})
          </button>
        </div>
      </div>

      {tab === 'all' && (
        <div className="border-b border-slate-200 px-3 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter chunks or sections..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {tab === 'retrieved' && retrievedHits.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-5 text-center">
            <Sparkles className="mx-auto mb-2 h-5 w-5 text-slate-400" />
            <p className="text-xs font-medium text-slate-700">
              No active retrieval trace yet
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Generate a diagnostic probe or submit an answer to inspect the exact
              Hybrid RRF chunks and similarity scores.
            </p>
          </div>
        )}

        {tab === 'retrieved' &&
          retrievedHits.map((hit) => {
            const isHighlighted = highlightedChunkId === hit.chunkId;
            const origin = ORIGIN_LABELS[hit.queryOrigin];
            return (
              <div
                key={hit.chunkId}
                onClick={() => onSelectChunk(hit.chunkId)}
                className={`cursor-pointer rounded-lg border p-3 transition ${
                  isHighlighted
                    ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                    #{hit.mmrRank} · {hit.chunkId}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${origin.style}`}
                  >
                    {origin.label}
                  </span>
                </div>

                <p className="mt-1.5 text-[11px] font-semibold text-slate-800">
                  {hit.sectionPath}
                  {hit.pageNumber ? ` · p.${hit.pageNumber}` : ''}
                </p>

                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-500">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    BM25: {hit.bm25Score.toFixed(2)}
                  </span>
                </div>

                {hit.matchedTerms.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-slate-400">Lexical:</span>
                    {hit.matchedTerms.slice(0, 5).map((term) => (
                      <span
                        key={term}
                        className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800"
                      >
                        {term}
                      </span>
                    ))}
                  </div>
                )}

                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                  {renderWithHighlight(
                    hit.rawText,
                    isHighlighted ? highlightedQuote : null
                  )}
                </p>
              </div>
            );
          })}

        {tab === 'all' &&
          filteredChunks.map((chunk) => {
            const isHighlighted = highlightedChunkId === chunk.id;
            return (
              <div
                key={chunk.id}
                onClick={() => onSelectChunk(chunk.id)}
                className={`cursor-pointer rounded-lg border p-3 transition ${
                  isHighlighted
                    ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-white">
                    {chunk.id}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {chunk.wordCount} words
                    {chunk.pageNumber ? ` · p.${chunk.pageNumber}` : ''}
                  </span>
                </div>
                <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                  <BookOpen className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate">{chunk.sectionPath}</span>
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
                  {renderWithHighlight(
                    chunk.rawText,
                    isHighlighted ? highlightedQuote : null
                  )}
                </p>
              </div>
            );
          })}
      </div>
    </aside>
  );
}
