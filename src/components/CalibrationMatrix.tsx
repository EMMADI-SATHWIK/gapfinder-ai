'use client';

import type { ConceptNode } from '@/lib/types';

interface CalibrationMatrixProps {
  concepts: ConceptNode[];
  selectedConceptId: string | null;
  onSelectConcept: (conceptId: string) => void;
}

export function CalibrationMatrix({
  concepts,
  selectedConceptId,
  onSelectConcept,
}: CalibrationMatrixProps) {
  const tested = concepts.filter(
    (c) => c.masteryScore !== null && c.lastConfidence !== null
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-xs font-semibold tracking-wider text-slate-800 uppercase">
            Illusion of Competence Matrix
          </h3>
          <p className="text-xs text-slate-500">
            Self-rated confidence vs. RAG-verified mastery
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
          {tested.length}/{concepts.length} probed
        </span>
      </div>

      <div className="relative h-44 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70">
        {/* Quadrant backgrounds */}
        <div className="grid h-full w-full grid-cols-2 grid-rows-2">
          <div className="border-r border-b border-dashed border-slate-300/80 bg-rose-50/50 p-1.5">
            <span className="text-[10px] font-semibold tracking-tight text-rose-700">
              BLIND SPOTS
            </span>
            <p className="text-[9px] text-rose-600/80">High conf · Low mastery</p>
          </div>
          <div className="border-b border-dashed border-slate-300/80 bg-emerald-50/50 p-1.5 text-right">
            <span className="text-[10px] font-semibold tracking-tight text-emerald-700">
              CALIBRATED MASTERY
            </span>
            <p className="text-[9px] text-emerald-600/80">High conf · High mastery</p>
          </div>
          <div className="border-r border-dashed border-slate-300/80 bg-slate-100/60 p-1.5 flex flex-col justify-end">
            <span className="text-[10px] font-semibold tracking-tight text-slate-600">
              KNOWN UNKNOWNS
            </span>
            <p className="text-[9px] text-slate-500">Low conf · Low mastery</p>
          </div>
          <div className="bg-sky-50/50 p-1.5 text-right flex flex-col justify-end">
            <span className="text-[10px] font-semibold tracking-tight text-sky-700">
              UNDERCONFIDENT
            </span>
            <p className="text-[9px] text-sky-600/80">Low conf · High mastery</p>
          </div>
        </div>

        {/* Plotted concept dots */}
        {tested.map((c) => {
          const xPct = Math.min(93, Math.max(7, c.masteryScore ?? 50));
          const confNorm = (((c.lastConfidence ?? 3) - 1) / 4) * 100;
          const yPct = Math.min(88, Math.max(12, 100 - confNorm));
          const isSelected = c.id === selectedConceptId;

          const colorClass =
            c.calibrationStatus === 'overconfident_blind_spot'
              ? 'bg-rose-600 ring-rose-200'
              : c.masteryScore !== null && c.masteryScore >= 75
                ? 'bg-emerald-600 ring-emerald-200'
                : 'bg-amber-500 ring-amber-200';

          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectConcept(c.id)}
              title={`${c.name} — Confidence: ${c.lastConfidence}/5, Mastery: ${c.masteryScore}%`}
              style={{ left: `${xPct}%`, top: `${yPct}%` }}
              className={`group absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform hover:scale-125 focus:outline-none ${
                isSelected ? 'z-20 scale-125 ring-4' : 'z-10 ring-2'
              } ${colorClass} h-3.5 w-3.5`}
            >
              <span className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-white shadow group-hover:block">
                {c.name} ({c.masteryScore}%)
              </span>
            </button>
          );
        })}

        {tested.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-md bg-white/90 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-xs border border-slate-200">
              Complete your first probe to plot confidence vs. mastery
            </span>
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
        <span>← 0% Mastery</span>
        <span>Mastery Score (RAG-verified)</span>
        <span>100% Mastery →</span>
      </div>
    </div>
  );
}
