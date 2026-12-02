'use client';

import { useState } from 'react';
import { CheckCircle2, Database, KeyRound, X } from 'lucide-react';
import { getStoredGroqApiKey, setStoredGroqApiKey } from '@/lib/client-db';

interface SettingsModalProps {
  isOpen: boolean;
  serverStatus: {
    hasChatApiKey: boolean;
    storageMode: string;
    models: { chat: string; retrieval: string };
  } | null;
  onClose: () => void;
  onSaved: () => void;
}

export function SettingsModal({
  isOpen,
  serverStatus,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [groqApiKey, setGroqApiKey] = useState(() => getStoredGroqApiKey());

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setStoredGroqApiKey(groqApiKey);
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            AI & RAG Pipeline Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5 text-xs">
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">Groq Chat Key</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  serverStatus?.hasChatApiKey
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {serverStatus?.hasChatApiKey ? 'Available' : 'Missing'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">Vector Store Mode</span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700">
                <Database className="h-3 w-3 text-indigo-600" />
                {serverStatus?.storageMode ?? 'zero-config-hybrid'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">Chat / retrieval</span>
              <span className="font-mono text-[10px] text-slate-600">
                {serverStatus?.models.chat ?? 'openai/gpt-oss-120b'} ·{' '}
                {serverStatus?.models.retrieval ?? 'BM25 local lexical'}
              </span>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 font-semibold text-slate-800">
              <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
              Optional Browser Override: Groq Chat API Key
            </label>
            <p className="mt-1 text-[11px] text-slate-500">
              Used for chat generation when <code className="rounded bg-slate-100 px-1">GROQ_API_KEY</code> is
              not configured on the server. Stored locally in your browser.
            </p>
            <input
              type="password"
              value={groqApiKey}
              onChange={(e) => setGroqApiKey(e.target.value)}
              placeholder="gsk_..."
              className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
