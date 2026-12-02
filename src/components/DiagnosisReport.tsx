'use client';

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSearch,
  MessageSquareText,
  XCircle,
} from 'lucide-react';
import type { GapDiagnosis } from '@/lib/types';

interface DiagnosisReportProps {
  diagnosis: GapDiagnosis;
  onInspectCitation: (chunkId: string, quote?: string) => void;
  onOpenTutor: () => void;
  onNextProbe: () => void;
}

const GAP_BADGE: Record<
  GapDiagnosis['gapType'],
  { label: string; className: string }
> = {
  mastered: {
    label: 'Verified Mastery',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  incomplete_recall: {
    label: 'Incomplete Recall',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  surface_familiarity: {
    label: 'Surface Familiarity',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  conceptual_misconception: {
    label: 'Conceptual Misconception',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export function DiagnosisReport({
  diagnosis,
  onInspectCitation,
  onOpenTutor,
  onNextProbe,
}: DiagnosisReportProps) {
  const badge = GAP_BADGE[diagnosis.gapType];
  const scoreColor =
    diagnosis.masteryScore >= 75
      ? 'text-emerald-600'
      : diagnosis.masteryScore >= 50
        ? 'text-amber-600'
        : 'text-rose-600';

  const calibrationStyle =
    diagnosis.calibrationStatus === 'overconfident_blind_spot'
      ? 'border-rose-200 bg-rose-50 text-rose-900'
      : diagnosis.calibrationStatus === 'underconfident'
        ? 'border-sky-200 bg-sky-50 text-sky-900'
        : 'border-emerald-200 bg-emerald-50 text-emerald-900';

  return (
    <div className="space-y-4">
      {/* Score & Calibration Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
              <span className="text-xs text-slate-500">
                Confidence: {diagnosis.confidence}/5
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-900">
              {diagnosis.conceptName}
            </h3>
            <p className="text-sm leading-relaxed text-slate-700">
              {diagnosis.summaryFeedback}
            </p>
          </div>

          <div className="flex flex-col items-end rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
            <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              Verified Mastery
            </span>
            <span className={`text-3xl font-bold tabular-nums ${scoreColor}`}>
              {diagnosis.masteryScore}%
            </span>
          </div>
        </div>

        <div
          className={`mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${calibrationStyle}`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <span className="font-semibold">Calibration Check: </span>
            {diagnosis.calibrationNote}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenTutor}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Repair Gap with Socratic Tutor
          </button>
          <button
            type="button"
            onClick={onNextProbe}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Probe Next Priority Concept
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Detected Misconceptions */}
      {diagnosis.misconceptions.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-white p-4 shadow-xs">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-rose-700 uppercase">
            <XCircle className="h-4 w-4" />
            Detected Misconceptions ({diagnosis.misconceptions.length})
          </h4>
          <div className="mt-3 space-y-3">
            {diagnosis.misconceptions.map((m, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-rose-100 bg-rose-50/40 p-3 text-xs"
              >
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="rounded border border-rose-200/80 bg-white p-2.5">
                    <span className="text-[10px] font-semibold text-rose-700 uppercase">
                      What You Wrote
                    </span>
                    <p className="mt-1 text-slate-800">{m.studentStatement}</p>
                  </div>
                  <div className="rounded border border-emerald-200/80 bg-white p-2.5">
                    <span className="text-[10px] font-semibold text-emerald-700 uppercase">
                      What Your Notes Establish
                    </span>
                    <p className="mt-1 text-slate-800">{m.correction}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="italic text-slate-600">
                    “{m.quote}”
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectCitation(m.chunkId, m.quote)}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-white hover:bg-indigo-600"
                  >
                    <FileSearch className="h-3 w-3" />
                    {m.chunkId}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Missing Concepts */}
      {diagnosis.missingConcepts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-amber-800 uppercase">
            <AlertTriangle className="h-4 w-4" />
            Omitted Ideas from Your Notes ({diagnosis.missingConcepts.length})
          </h4>
          <div className="mt-3 space-y-2.5">
            {diagnosis.missingConcepts.map((m, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-amber-100 bg-amber-50/40 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {m.concept}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      m.importance === 'critical'
                        ? 'bg-amber-200/80 text-amber-950'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {m.importance}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{m.explanation}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="italic text-slate-600">“{m.quote}”</span>
                  <button
                    type="button"
                    onClick={() => onInspectCitation(m.chunkId, m.quote)}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-white hover:bg-indigo-600"
                  >
                    <FileSearch className="h-3 w-3" />
                    {m.chunkId}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Verified Claims */}
      {diagnosis.verifiedClaims.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-emerald-800 uppercase">
            <CheckCircle2 className="h-4 w-4" />
            Verified Against Source Material ({diagnosis.verifiedClaims.length})
          </h4>
          <div className="mt-3 space-y-2">
            {diagnosis.verifiedClaims.map((v, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-medium text-slate-900">{v.claim}</p>
                  <p className="mt-0.5 italic text-slate-600">“{v.quote}”</p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectCitation(v.chunkId, v.quote)}
                  className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-0.5 font-mono text-[10px] text-white hover:bg-emerald-800"
                >
                  <FileSearch className="h-3 w-3" />
                  {v.chunkId}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
