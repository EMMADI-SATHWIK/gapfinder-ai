'use client';

import { useState } from 'react';
import {
  BookMarked,
  FileText,
  FileUp,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { buildApiHeaders } from '@/lib/client-db';
import { SAMPLE_PACKS } from '@/lib/sample-packs';
import type { StudyCorpus } from '@/lib/types';

interface CorpusUploadModalProps {
  isOpen: boolean;
  existingCorpusId?: string;
  onClose: () => void;
  onIngested: (corpus: StudyCorpus) => void;
  onNeedApiKey: () => void;
}

export function CorpusUploadModal({
  isOpen,
  existingCorpusId,
  onClose,
  onIngested,
  onNeedApiKey,
}: CorpusUploadModalProps) {
  const [tab, setTab] = useState<'samples' | 'upload' | 'paste'>('samples');
  const [appendToCurrent, setAppendToCurrent] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleResponse = async (res: Response) => {
    const data = await res.json();
    if (!res.ok) {
      if (data.code === 'MISSING_API_KEY') {
        onNeedApiKey();
      }
      throw new Error(data.error || 'Failed to ingest material.');
    }
    onIngested(data.corpus as StudyCorpus);
    onClose();
  };

  const ingestSample = async (samplePackId: string) => {
    setError(null);
    setLoading(true);
    setStageText('Chunking sections, indexing with BM25 & building Concept Map...');
    try {
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          samplePackId,
          corpusId: appendToCurrent ? existingCorpusId : undefined,
        }),
      });
      await handleResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ingestion failed.');
    } finally {
      setLoading(false);
      setStageText('');
    }
  };

  const ingestFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setError(null);
    setLoading(true);
    setStageText('Parsing document, chunking & indexing notes...');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (docTitle.trim()) formData.append('docTitle', docTitle.trim());
      if (appendToCurrent && existingCorpusId) {
        formData.append('corpusId', existingCorpusId);
      }
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: buildApiHeaders(),
        body: formData,
      });
      await handleResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setLoading(false);
      setStageText('');
    }
  };

  const ingestPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim()) return;
    setError(null);
    setLoading(true);
    setStageText('Chunking notes, indexing with BM25 & building Concept Map...');
    try {
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          docTitle: docTitle.trim() || 'Lecture Notes',
          text: pastedText,
          corpusId: appendToCurrent ? existingCorpusId : undefined,
        }),
      });
      await handleResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ingestion failed.');
    } finally {
      setLoading(false);
      setStageText('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Add Study Material to RAG Index
            </h2>
            <p className="text-xs text-slate-500">
              Hierarchical chunking · Local BM25 retrieval · Groq Concept Map
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {existingCorpusId && (
            <label className="mb-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={appendToCurrent}
                onChange={(e) => setAppendToCurrent(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Append to my currently active Study Pack (instead of starting a new pack)
            </label>
          )}

          <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab('samples')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                tab === 'samples'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Sample Packs
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                tab === 'upload'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              Upload PDF / MD
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                tab === 'paste'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Paste Notes
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/40 py-12 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Building Hybrid RAG Index...
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-600">{stageText}</p>
            </div>
          ) : (
            <>
              {tab === 'samples' && (
                <div className="space-y-2.5">
                  {SAMPLE_PACKS.map((pack) => (
                    <div
                      key={pack.id}
                      className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-3.5 transition hover:border-indigo-300 hover:bg-indigo-50/20"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {pack.subject}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            ~{pack.estimatedMinutes} min diagnostic
                          </span>
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-slate-900">
                          {pack.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {pack.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => ingestSample(pack.id)}
                        className="shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600"
                      >
                        Load & Index
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'upload' && (
                <form onSubmit={ingestFile} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Document Title (optional)
                    </label>
                    <input
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="e.g., Week 5: Virtual Memory & Page Tables"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center transition hover:border-indigo-400 hover:bg-indigo-50/30">
                    <BookMarked className="h-7 w-7 text-slate-400" />
                    <span className="mt-2 text-xs font-semibold text-slate-800">
                      {selectedFile
                        ? selectedFile.name
                        : 'Click to choose a PDF, Markdown (.md), or TXT file'}
                    </span>
                    <span className="mt-1 text-[11px] text-slate-500">
                      Up to 10 MB · Page numbers & headings preserved
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.md,.markdown,.txt,application/pdf,text/plain,text/markdown"
                      onChange={(e) =>
                        setSelectedFile(e.target.files?.[0] ?? null)
                      }
                      className="hidden"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={!selectedFile}
                    className="w-full rounded-lg bg-indigo-600 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Index Document into RAG Store
                  </button>
                </form>
              )}

              {tab === 'paste' && (
                <form onSubmit={ingestPaste} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Topic / Chapter Title
                    </label>
                    <input
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="e.g., Lecture 7: Dynamic Programming & Memoization"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Study Notes / Markdown Content
                    </label>
                    <textarea
                      rows={8}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder="Paste your lecture notes, textbook excerpt, or Markdown summary here..."
                      className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={pastedText.trim().length < 40}
                    className="w-full rounded-lg bg-indigo-600 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Index Notes & Build Concept Map
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
