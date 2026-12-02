'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  History,
  Layers,
  Loader2,
  MessageSquareText,
  Plus,
  Settings,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import {
  buildApiHeaders,
  fetchWithCorpusSync,
  loadAllCorpora,
  loadDiagnosesForCorpus,
  persistCorpus,
  persistDiagnosis,
  removeCorpus,
} from '@/lib/client-db';
import { SAMPLE_PACKS } from '@/lib/sample-packs';
import type {
  ConceptNode,
  DiagnosticProbe,
  GapDiagnosis,
  ProbeType,
  RetrievalHit,
  StudyCorpus,
} from '@/lib/types';
import { CalibrationMatrix } from './CalibrationMatrix';
import { CorpusUploadModal } from './CorpusUploadModal';
import { DiagnosisReport } from './DiagnosisReport';
import { SettingsModal } from './SettingsModal';
import { SocraticTutor } from './SocraticTutor';
import { SourceInspector } from './SourceInspector';

const STATUS_DOT: Record<ConceptNode['gapType'], string> = {
  untested: 'bg-slate-300',
  mastered: 'bg-emerald-500',
  incomplete_recall: 'bg-amber-400',
  surface_familiarity: 'bg-orange-500',
  conceptual_misconception: 'bg-rose-500',
};

const CONFIDENCE_LABELS = [
  { value: 1, label: '1 · Guessing' },
  { value: 2, label: '2 · Shaky' },
  { value: 3, label: '3 · Somewhat sure' },
  { value: 4, label: '4 · Confident' },
  { value: 5, label: '5 · Exam-ready' },
];

export function GapFinderApp() {
  const [corpora, setCorpora] = useState<StudyCorpus[]>([]);
  const [activeCorpusId, setActiveCorpusId] = useState<string | null>(null);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [diagnoses, setDiagnoses] = useState<GapDiagnosis[]>([]);

  const [activeTab, setActiveTab] = useState<'lab' | 'tutor' | 'calibration'>('lab');
  const [probe, setProbe] = useState<DiagnosticProbe | null>(null);
  const [probeTypePref, setProbeTypePref] = useState<ProbeType | 'auto'>('auto');
  const [showHint, setShowHint] = useState(false);
  const [studentAnswer, setStudentAnswer] = useState('');
  const [confidence, setConfidence] = useState<number>(3);
  const [activeDiagnosis, setActiveDiagnosis] = useState<GapDiagnosis | null>(null);

  const [retrievedHits, setRetrievedHits] = useState<RetrievalHit[]>([]);
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>(null);
  const [highlightedQuote, setHighlightedQuote] = useState<string | null>(null);

  const [loadingProbe, setLoadingProbe] = useState(false);
  const [loadingGrade, setLoadingGrade] = useState(false);
  const [loadingQuickSample, setLoadingQuickSample] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showInspectorMobile, setShowInspectorMobile] = useState(false);
  const [serverStatus, setServerStatus] = useState<{
    hasChatApiKey: boolean;
    storageMode: string;
    models: { chat: string; retrieval: string };
  } | null>(null);

  const activeCorpus = useMemo(
    () => corpora.find((c) => c.id === activeCorpusId) ?? null,
    [corpora, activeCorpusId]
  );

  const activeConcept = useMemo(() => {
    if (!activeCorpus) return null;
    return (
      activeCorpus.concepts.find((c) => c.id === selectedConceptId) ??
      activeCorpus.concepts[0] ??
      null
    );
  }, [activeCorpus, selectedConceptId]);

  const refreshHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health', { headers: buildApiHeaders() });
      if (res.ok) {
        const data = await res.json();
        setServerStatus(data);
      }
    } catch {
      // Ignore transient offline error
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/health', { headers: buildApiHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setServerStatus(data);
      })
      .catch(() => {});

    loadAllCorpora().then((loaded) => {
      if (!active) return;
      setCorpora(loaded);
      if (loaded.length > 0) {
        setActiveCorpusId(loaded[0].id);
        setSelectedConceptId(loaded[0].concepts[0]?.id ?? null);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!activeCorpusId) return;
    let active = true;
    loadDiagnosesForCorpus(activeCorpusId).then((list) => {
      if (active) setDiagnoses(list);
    });
    return () => {
      active = false;
    };
  }, [activeCorpusId]);

  const handleCorpusIngested = async (corpus: StudyCorpus) => {
    await persistCorpus(corpus);
    setCorpora((prev) => {
      const exists = prev.some((c) => c.id === corpus.id);
      return exists
        ? prev.map((c) => (c.id === corpus.id ? corpus : c))
        : [corpus, ...prev];
    });
    setActiveCorpusId(corpus.id);
    setSelectedConceptId(corpus.concepts[0]?.id ?? null);
    setProbe(null);
    setActiveDiagnosis(null);
    setRetrievedHits([]);
    setActiveTab('lab');
  };

  const handleDeleteCorpus = async (corpusId: string) => {
    await removeCorpus(corpusId);
    setCorpora((prev) => {
      const next = prev.filter((c) => c.id !== corpusId);
      if (activeCorpusId === corpusId) {
        setActiveCorpusId(next[0]?.id ?? null);
        setSelectedConceptId(next[0]?.concepts[0]?.id ?? null);
        setProbe(null);
        setActiveDiagnosis(null);
        setRetrievedHits([]);
      }
      return next;
    });
  };

  const handleQuickLoadSample = async (samplePackId: string) => {
    setErrorMsg(null);
    setLoadingQuickSample(samplePackId);
    try {
      const res = await fetch('/api/ingest', {
        method: 'POST',
        headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ samplePackId }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'MISSING_API_KEY') setSettingsOpen(true);
        throw new Error(data.error || 'Failed to load sample pack.');
      }
      await handleCorpusIngested(data.corpus as StudyCorpus);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load sample pack.');
    } finally {
      setLoadingQuickSample(null);
    }
  };

  const generateProbe = async (targetConceptId?: string) => {
    if (!activeCorpus) return;
    setErrorMsg(null);
    setLoadingProbe(true);
    setShowHint(false);
    setActiveDiagnosis(null);
    setStudentAnswer('');
    try {
      const res = await fetchWithCorpusSync(
        '/api/probe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            corpusId: activeCorpus.id,
            conceptId: targetConceptId,
            preferredProbeType:
              probeTypePref === 'auto' ? undefined : probeTypePref,
          }),
        },
        activeCorpus
      );
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'MISSING_API_KEY') setSettingsOpen(true);
        throw new Error(data.error || 'Failed to generate probe.');
      }
      const nextProbe = data.probe as DiagnosticProbe;
      setProbe(nextProbe);
      setSelectedConceptId(nextProbe.conceptId);
      setRetrievedHits(nextProbe.retrievedChunks);
      setHighlightedChunkId(nextProbe.retrievedChunks[0]?.chunkId ?? null);
      setHighlightedQuote(null);
      setActiveTab('lab');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not generate probe.'
      );
    } finally {
      setLoadingProbe(false);
    }
  };

  const submitAnswerForDiagnosis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCorpus || !probe || studentAnswer.trim().length < 5) return;
    setErrorMsg(null);
    setLoadingGrade(true);
    try {
      const res = await fetchWithCorpusSync(
        '/api/diagnose',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            corpusId: activeCorpus.id,
            conceptId: probe.conceptId,
            question: probe.question,
            studentAnswer: studentAnswer.trim(),
            confidence,
          }),
        },
        activeCorpus
      );
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'MISSING_API_KEY') setSettingsOpen(true);
        throw new Error(data.error || 'Diagnosis failed.');
      }
      const diagnosis = data.diagnosis as GapDiagnosis;
      const updatedCorpus = (data.corpus as StudyCorpus | null) ?? activeCorpus;

      await persistDiagnosis(activeCorpus.id, diagnosis);
      await persistCorpus(updatedCorpus);

      setCorpora((prev) =>
        prev.map((c) => (c.id === updatedCorpus.id ? updatedCorpus : c))
      );
      setDiagnoses((prev) => [diagnosis, ...prev]);
      setActiveDiagnosis(diagnosis);
      setRetrievedHits(diagnosis.retrievedChunks);
      setHighlightedChunkId(diagnosis.retrievedChunks[0]?.chunkId ?? null);
      setHighlightedQuote(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Diagnosis failed.');
    } finally {
      setLoadingGrade(false);
    }
  };

  const handleInspectCitation = (chunkId: string, quote?: string) => {
    setHighlightedChunkId(chunkId);
    setHighlightedQuote(quote ?? null);
    setShowInspectorMobile(true);
  };

  const corpusStats = useMemo(() => {
    if (!activeCorpus) {
      return { avgMastery: 0, testedCount: 0, blindSpots: 0 };
    }
    const tested = activeCorpus.concepts.filter((c) => c.masteryScore !== null);
    const avgMastery =
      tested.length > 0
        ? Math.round(
            tested.reduce((sum, c) => sum + (c.masteryScore ?? 0), 0) /
              tested.length
          )
        : 0;
    const blindSpots = activeCorpus.concepts.filter(
      (c) =>
        c.calibrationStatus === 'overconfident_blind_spot' ||
        c.gapType === 'conceptual_misconception'
    ).length;
    return { avgMastery, testedCount: tested.length, blindSpots };
  }, [activeCorpus]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <BrainCircuit className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-slate-900">
                  GapFinder AI
                </span>
                <span className="hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 sm:inline-block">
                  RAG Diagnostic Study Engine
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-500 md:block">
                Find what you don&apos;t actually know before the exam does
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeCorpus && (
              <button
                type="button"
                onClick={() => setShowInspectorMobile((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 xl:hidden"
              >
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                Evidence ({retrievedHits.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Study Material
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="AI & Pipeline Settings"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Settings</span>
              {serverStatus && !serverStatus.hasChatApiKey && (
                <span className="h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {!activeCorpus ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-10">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              Powered by Groq AI + BM25 Local Retrieval
            </span>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Stop confusing familiarity with mastery.
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
              Upload your lecture notes or textbook chapters. GapFinder AI builds a
              grounded Concept Map, probes you with active-recall questions,
              compares your explanation against retrieved source chunks, and exposes
              high-confidence blind spots.
            </p>
          </div>

          {errorMsg && (
            <div className="mx-auto mt-6 flex max-w-2xl items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* How RAG drives every step */}
          <div className="mt-8 grid gap-3 sm:grid-cols-4">
            {[
              {
                step: '01 · Structure-Aware Index',
                desc: 'Chunks notes along headings and indexes their terms for local BM25 retrieval.',
              },
              {
                step: '02 · Calibrated Probe',
                desc: 'Retrieves core mechanisms & edge cases to ask targeted Feynman or flaw-spotting questions.',
              },
              {
                step: '03 · Dual-Query Grading',
                desc: 'Retrieves chunks matching both the concept AND your answer to catch cross-topic confusion.',
              },
              {
                step: '04 · Socratic Repair',
                desc: 'Streams citation-backed guidance with an autonomous searchStudyNotes retrieval tool.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <span className="font-mono text-[11px] font-semibold text-indigo-600">
                  {item.step}
                </span>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>

          {/* 1-Click Sample Packs */}
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Start immediately with an exam-grade Sample Study Pack
                </h2>
                <p className="text-xs text-slate-500">
                  Or upload your own PDF, Markdown, or lecture notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Upload PDF / Paste Notes
              </button>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {SAMPLE_PACKS.map((pack) => {
                const isBusy = loadingQuickSample === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={loadingQuickSample !== null}
                    onClick={() => handleQuickLoadSample(pack.id)}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 text-left transition hover:border-indigo-400 hover:bg-indigo-50/30 disabled:opacity-60"
                  >
                    <div>
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {pack.subject}
                      </span>
                      <h3 className="mt-2 text-sm font-semibold text-slate-900">
                        {pack.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {pack.description}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs font-semibold text-indigo-600">
                      <span>
                        {isBusy ? 'Indexing RAG corpus...' : 'Load & Start Diagnostic'}
                      </span>
                      {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </main>
      ) : (
        <div className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)_380px]">
          {/* Left Sidebar: Corpus & Concept Map */}
          <aside className="border-b border-slate-200 bg-white p-4 lg:border-r lg:border-b-0">
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Active Study Pack
                </label>
                <div className="mt-1 flex items-center gap-1.5">
                  <select
                    value={activeCorpus.id}
                    onChange={(e) => {
                      const next = corpora.find((c) => c.id === e.target.value);
                      if (next) {
                        setActiveCorpusId(next.id);
                        setSelectedConceptId(next.concepts[0]?.id ?? null);
                        setProbe(null);
                        setActiveDiagnosis(null);
                        setRetrievedHits([]);
                      }
                    }}
                    className="w-full truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  >
                    {corpora.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleDeleteCorpus(activeCorpus.id)}
                    title="Delete study pack"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {activeCorpus.subject} · {activeCorpus.documents.length} doc ·{' '}
                  {activeCorpus.chunks.length} chunks
                </p>
              </div>

              {/* Mastery Summary Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-600">
                    Verified Mastery
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {corpusStats.avgMastery}%
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${corpusStats.avgMastery}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {corpusStats.testedCount}/{activeCorpus.concepts.length} tested
                  </span>
                  {corpusStats.blindSpots > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-rose-600">
                      <Flame className="h-3 w-3" />
                      {corpusStats.blindSpots} gap{corpusStats.blindSpots > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>

              {/* Concept Map List */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                    Concept Map ({activeCorpus.concepts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => generateProbe(undefined)}
                    disabled={loadingProbe}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Auto-pick Gap →
                  </button>
                </div>

                <div className="space-y-1.5">
                  {activeCorpus.concepts.map((c) => {
                    const isSelected = activeConcept?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedConceptId(c.id);
                          setActiveDiagnosis(null);
                          setProbe(null);
                        }}
                        className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50/60'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[c.gapType]}`}
                            />
                            <span className="text-xs font-semibold leading-snug text-slate-800">
                              {c.name}
                            </span>
                          </div>
                          {c.masteryScore !== null && (
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-600">
                              {c.masteryScore}%
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center justify-between pl-4 text-[10px] text-slate-500">
                          <span className="capitalize">
                            {c.gapType.replace('_', ' ')}
                          </span>
                          <span>{c.chunkIds.length} chunks</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Center Stage */}
          <main className="flex min-w-0 flex-col p-4 sm:p-6">
            {/* Workspace Tabs */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('lab')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === 'lab'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Target className="h-3.5 w-3.5" />
                  Diagnostic Lab
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tutor')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === 'tutor'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                  Socratic Tutor
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('calibration')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === 'calibration'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  Calibration & History ({diagnoses.length})
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* TAB 1: Diagnostic Lab */}
            {activeTab === 'lab' && activeConcept && (
              <div className="space-y-4">
                {/* Active Concept Banner */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="max-w-xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 uppercase">
                          {activeConcept.difficulty}
                        </span>
                        {activeConcept.keyTerms.slice(0, 4).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-slate-900">
                        {activeConcept.name}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {activeConcept.summary}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={probeTypePref}
                        onChange={(e) =>
                          setProbeTypePref(e.target.value as ProbeType | 'auto')
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="auto">Auto Probe Style</option>
                        <option value="feynman">Feynman Explain</option>
                        <option value="mechanism">Mechanism Trace</option>
                        <option value="edge_case">Edge-Case Trap</option>
                        <option value="contrast">Contrast Distinction</option>
                      </select>

                      <button
                        type="button"
                        disabled={loadingProbe}
                        onClick={() => generateProbe(activeConcept.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {loadingProbe ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <BookOpenCheck className="h-3.5 w-3.5" />
                        )}
                        {probe ? 'New Probe' : 'Generate RAG Probe'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Probe + Answer Form */}
                {probe ? (
                  <div className="rounded-xl border border-indigo-200 bg-white p-5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 uppercase">
                        {probe.probeType.replace('_', ' ')} probe
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Grounded in {probe.retrievedChunks.length} retrieved chunks
                      </span>
                    </div>

                    <p className="mt-3 text-base font-semibold leading-snug text-slate-900">
                      {probe.question}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-500">
                      Why this matters: {probe.whyThisMatters}
                    </p>

                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                    >
                      {showHint ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      {showHint ? 'Hide hint' : 'Need a small nudge?'}
                    </button>
                    {showHint && (
                      <div className="mt-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-xs text-indigo-900">
                        {probe.hint}
                      </div>
                    )}

                    {!activeDiagnosis && (
                      <form
                        onSubmit={submitAnswerForDiagnosis}
                        className="mt-4 space-y-4 border-t border-slate-100 pt-4"
                      >
                        <div>
                          <label className="block text-xs font-semibold text-slate-800">
                            Your Explanation (without peeking at the Evidence panel)
                          </label>
                          <textarea
                            rows={5}
                            value={studentAnswer}
                            onChange={(e) => setStudentAnswer(e.target.value)}
                            placeholder="Explain the mechanism, conditions, and edge cases in your own words..."
                            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-800">
                            Rate Your Confidence Before Grading (tracks Illusion of Competence)
                          </label>
                          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                            {CONFIDENCE_LABELS.map((item) => (
                              <button
                                key={item.value}
                                type="button"
                                onClick={() => setConfidence(item.value)}
                                className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                                  confidence === item.value
                                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="submit"
                            disabled={
                              loadingGrade || studentAnswer.trim().length < 5
                            }
                            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {loadingGrade && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            {loadingGrade
                              ? 'Running Dual-Query RAG Diagnosis...'
                              : 'Verify Against Study Material'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                    <Target className="mx-auto h-7 w-7 text-indigo-500" />
                    <h3 className="mt-2 text-sm font-semibold text-slate-900">
                      Ready to test &ldquo;{activeConcept.name}&rdquo;
                    </h3>
                    <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                      Click &ldquo;Generate RAG Probe&rdquo; to retrieve the
                      relevant passages from your study pack and test whether you
                      can explain the underlying mechanism.
                    </p>
                    <button
                      type="button"
                      disabled={loadingProbe}
                      onClick={() => generateProbe(activeConcept.id)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      {loadingProbe && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Start Active-Recall Probe
                    </button>
                  </div>
                )}

                {activeDiagnosis && (
                  <DiagnosisReport
                    diagnosis={activeDiagnosis}
                    onInspectCitation={handleInspectCitation}
                    onOpenTutor={() => setActiveTab('tutor')}
                    onNextProbe={() => generateProbe(undefined)}
                  />
                )}
              </div>
            )}

            {/* TAB 2: Socratic Tutor */}
            {activeTab === 'tutor' && (
              <SocraticTutor
                corpus={activeCorpus}
                activeConcept={activeConcept}
                activeDiagnosis={activeDiagnosis}
                onInspectCitation={(chunkId) => handleInspectCitation(chunkId)}
              />
            )}

            {/* TAB 3: Calibration & Attempt History */}
            {activeTab === 'calibration' && (
              <div className="space-y-4">
                <CalibrationMatrix
                  concepts={activeCorpus.concepts}
                  selectedConceptId={activeConcept?.id ?? null}
                  onSelectConcept={(cid) => {
                    setSelectedConceptId(cid);
                    generateProbe(cid);
                  }}
                />

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-800 uppercase">
                    <History className="h-4 w-4 text-indigo-600" />
                    Diagnostic Attempt History ({diagnoses.length})
                  </h3>

                  {diagnoses.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      No diagnostic attempts recorded for this study pack yet.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {diagnoses.map((d) => (
                        <div
                          key={d.id}
                          onClick={() => {
                            setSelectedConceptId(d.conceptId);
                            setActiveDiagnosis(d);
                            setProbe({
                              conceptId: d.conceptId,
                              conceptName: d.conceptName,
                              probeType: 'feynman',
                              question: d.question,
                              whyThisMatters: '',
                              hint: '',
                              targetCriteria: [],
                              retrievedChunks: d.retrievedChunks,
                            });
                            setRetrievedHits(d.retrievedChunks);
                            setActiveTab('lab');
                          }}
                          className="cursor-pointer rounded-lg border border-slate-200 p-3 transition hover:border-indigo-300 hover:bg-indigo-50/30"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {d.conceptName}
                            </span>
                            <span className="font-mono text-xs font-bold text-indigo-600">
                              {d.masteryScore}% (Conf {d.confidence}/5)
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                            {d.summaryFeedback}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </main>

          {/* Right Panel: RAG Evidence & Trace */}
          <div
            className={`${
              showInspectorMobile
                ? 'fixed inset-y-0 right-0 z-40 w-full max-w-md shadow-2xl'
                : 'hidden'
            } xl:static xl:block xl:h-[calc(100vh-3.5rem)] xl:sticky xl:top-14`}
          >
            {showInspectorMobile && (
              <button
                type="button"
                onClick={() => setShowInspectorMobile(false)}
                className="absolute top-3 right-3 z-50 rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white xl:hidden"
              >
                Close
              </button>
            )}
            <SourceInspector
              retrievedHits={retrievedHits}
              allChunks={activeCorpus.chunks}
              highlightedChunkId={highlightedChunkId}
              highlightedQuote={highlightedQuote}
              onSelectChunk={(chunkId) => {
                setHighlightedChunkId(chunkId);
                setHighlightedQuote(null);
              }}
            />
          </div>
        </div>
      )}

      <CorpusUploadModal
        isOpen={uploadOpen}
        existingCorpusId={activeCorpus?.id}
        onClose={() => setUploadOpen(false)}
        onIngested={handleCorpusIngested}
        onNeedApiKey={() => setSettingsOpen(true)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        serverStatus={serverStatus}
        onClose={() => setSettingsOpen(false)}
        onSaved={refreshHealth}
      />
    </div>
  );
}
