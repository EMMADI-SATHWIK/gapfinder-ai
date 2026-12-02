'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isToolUIPart } from 'ai';
import { Loader2, Search, Send, Sparkles, User } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fetchWithIdbCorpusSync } from '@/lib/client-db';
import type { ConceptNode, GapDiagnosis, StudyCorpus } from '@/lib/types';

interface SocraticTutorProps {
  corpus: StudyCorpus;
  activeConcept: ConceptNode | null;
  activeDiagnosis: GapDiagnosis | null;
  onInspectCitation: (chunkId: string) => void;
}

function renderTextWithCitations(
  text: string,
  validChunkIds: Set<string>,
  onInspectCitation: (chunkId: string) => void
) {
  const parts = text.split(/(\[[a-zA-Z0-9_-]+#c\d+\])/g);
  return parts.map((segment, idx) => {
    const match = segment.match(/^\[([a-zA-Z0-9_-]+#c\d+)\]$/);
    if (match && validChunkIds.has(match[1])) {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onInspectCitation(match[1])}
          className="mx-0.5 inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-800 transition hover:bg-indigo-600 hover:text-white"
        >
          {match[1]}
        </button>
      );
    }
    return <span key={idx}>{segment}</span>;
  });
}

export function SocraticTutor({
  corpus,
  activeConcept,
  activeDiagnosis,
  onInspectCitation,
}: SocraticTutorProps) {
  const [input, setInput] = useState('');

  const validChunkIds = useMemo(
    () => new Set(corpus.chunks.map((c) => c.id)),
    [corpus.chunks]
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/tutor',
        fetch: (url, init) =>
          fetchWithIdbCorpusSync(
            typeof url === 'string' ? url : url.toString(),
            init ?? {},
            corpus.id
          ),
      }),
    [corpus.id]
  );

  const chatId = `${corpus.id}:${activeConcept?.id ?? 'general'}:${activeDiagnosis?.id ?? 'none'}`;
  const { messages, sendMessage, status, error } = useChat({
    id: chatId,
    transport,
  });

  const isStreaming = status === 'submitted' || status === 'streaming';

  const requestBody = useMemo(() => {
    const diagSummary = activeDiagnosis
      ? `Concept: ${activeDiagnosis.conceptName} | Mastery: ${activeDiagnosis.masteryScore}% (${activeDiagnosis.gapType}) | Misconceptions: ${
          activeDiagnosis.misconceptions
            .map((m) => `"${m.studentStatement}" -> ${m.correction}`)
            .join('; ') || 'None'
        } | Omitted: ${activeDiagnosis.missingConcepts.map((m) => m.concept).join(', ') || 'None'}`
      : undefined;

    return {
      corpusId: corpus.id,
      conceptId: activeConcept?.id,
      activeDiagnosisSummary: diagSummary,
    };
  }, [corpus.id, activeConcept?.id, activeDiagnosis]);

  const triggerMessage = async (text: string) => {
    await sendMessage({ text }, { body: requestBody });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    await triggerMessage(trimmed);
  };

  const quickPrompts = activeDiagnosis
    ? [
        'Walk me through my misconception without giving the full answer yet.',
        'Why does the detail I missed matter in practice?',
        'Give me a quick follow-up scenario to test if I fixed this gap.',
      ]
    : [
        `Quiz me step-by-step on ${activeConcept?.name ?? corpus.title}.`,
        'What is the most common exam trap in this section?',
        'Connect this concept to the rest of my study notes.',
      ];

  return (
    <div className="flex h-[540px] flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Socratic RAG Remediation Tutor
          </h3>
          <p className="text-[11px] text-slate-500">
            Grounded per turn via Hybrid RRF + autonomous{' '}
            <code className="rounded bg-slate-100 px-1 font-mono text-[10px]">
              searchStudyNotes
            </code>{' '}
            tool
          </p>
        </div>
        {activeConcept && (
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
            {activeConcept.name}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-medium text-slate-800">
              {activeDiagnosis
                ? `Ready to repair your gap in "${activeDiagnosis.conceptName}" (${activeDiagnosis.masteryScore}% mastery).`
                : `Ask a question or start a Socratic walkthrough grounded in "${corpus.title}".`}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Every response retrieves fresh passages from your notes and renders
              clickable chunk citations.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {quickPrompts.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => triggerMessage(q)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  isUser
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {msg.parts.map((part, pIdx) => {
                  if (part.type === 'text') {
                    return (
                      <div key={pIdx} className="whitespace-pre-wrap">
                        {isUser
                          ? part.text
                          : renderTextWithCitations(
                              part.text,
                              validChunkIds,
                              onInspectCitation
                            )}
                      </div>
                    );
                  }
                  if (isToolUIPart(part)) {
                    return (
                      <div
                        key={pIdx}
                        className="my-1.5 flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 font-mono text-[10px] text-indigo-800"
                      >
                        <Search className="h-3 w-3 shrink-0" />
                        <span>
                          RAG tool search:{' '}
                          {typeof part.input === 'object' &&
                          part.input !== null &&
                          'query' in part.input
                            ? String((part.input as { query?: unknown }).query)
                            : 'study corpus'}
                        </span>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>

              {isUser && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-700">
                  <User className="h-3.5 w-3.5" />
                </div>
              )}
            </div>
          );
        })}

        {isStreaming && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            Retrieving chunks and composing Socratic response...
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error.message}
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-200 p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Explain your reasoning or ask why a mechanism works..."
          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={!input.trim() || isStreaming}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
