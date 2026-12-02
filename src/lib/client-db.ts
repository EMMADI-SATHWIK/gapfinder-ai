'use client';

import type { GapDiagnosis, StudyCorpus } from './types';

const DB_NAME = 'gapfinder-ai-db';
const DB_VERSION = 1;
const STORE_CORPORA = 'corpora';
const STORE_DIAGNOSES = 'diagnoses';
const GROQ_API_KEY_STORAGE = 'gapfinder_groq_api_key';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CORPORA)) {
        db.createObjectStore(STORE_CORPORA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DIAGNOSES)) {
        db.createObjectStore(STORE_DIAGNOSES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllCorpora(): Promise<StudyCorpus[]> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CORPORA, 'readonly');
    const store = tx.objectStore(STORE_CORPORA);
    const req = store.getAll();
    req.onsuccess = () => {
      const list = (req.result as StudyCorpus[]) || [];
      list.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function persistCorpus(corpus: StudyCorpus): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CORPORA, 'readwrite');
    tx.objectStore(STORE_CORPORA).put(corpus);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeCorpus(corpusId: string): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CORPORA, 'readwrite');
    tx.objectStore(STORE_CORPORA).delete(corpusId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDiagnosesForCorpus(
  corpusId: string
): Promise<Array<GapDiagnosis & { corpusId: string }>> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DIAGNOSES, 'readonly');
    const req = tx.objectStore(STORE_DIAGNOSES).getAll();
    req.onsuccess = () => {
      const all = (req.result as Array<GapDiagnosis & { corpusId: string }>) || [];
      resolve(
        all
          .filter((d) => d.corpusId === corpusId)
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function persistDiagnosis(
  corpusId: string,
  diagnosis: GapDiagnosis
): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DIAGNOSES, 'readwrite');
    tx.objectStore(STORE_DIAGNOSES).put({ ...diagnosis, corpusId });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function getStoredGroqApiKey(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(GROQ_API_KEY_STORAGE) || '';
}

export function setStoredGroqApiKey(key: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = key.trim();
  if (trimmed) {
    window.localStorage.setItem(GROQ_API_KEY_STORAGE, trimmed);
  } else {
    window.localStorage.removeItem(GROQ_API_KEY_STORAGE);
  }
}

export function buildApiHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const groqKey = getStoredGroqApiKey();
  if (groqKey) {
    headers.set('x-groq-api-key', groqKey);
  }
  return headers;
}

export async function syncCorpusToServer(corpus: StudyCorpus): Promise<void> {
  await fetch('/api/corpus/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ corpus }),
  });
}

/**
 * Calls an API route and transparently re-hydrates the active corpus on the
 * server if a serverless cold start evicted in-memory state.
 */
export async function fetchWithCorpusSync(
  url: string,
  init: RequestInit,
  corpus: StudyCorpus | null
): Promise<Response> {
  const headers = buildApiHeaders(init.headers);
  const res = await fetch(url, { ...init, headers });

  if (res.status === 404 && corpus) {
    const cloned = res.clone();
    try {
      const payload = (await cloned.json()) as { code?: string };
      if (payload.code === 'CORPUS_NOT_FOUND') {
        await syncCorpusToServer(corpus);
        return fetch(url, { ...init, headers });
      }
    } catch {
      // Ignore parse failures and return original response
    }
  }

  return res;
}

export async function fetchWithIdbCorpusSync(
  url: string,
  init: RequestInit,
  corpusId: string
): Promise<Response> {
  const headers = buildApiHeaders(init.headers);
  const res = await fetch(url, { ...init, headers });

  if (res.status === 404 && corpusId) {
    const cloned = res.clone();
    try {
      const payload = (await cloned.json()) as { code?: string };
      if (payload.code === 'CORPUS_NOT_FOUND') {
        const all = await loadAllCorpora();
        const found = all.find((c) => c.id === corpusId);
        if (found) {
          await syncCorpusToServer(found);
          return fetch(url, { ...init, headers });
        }
      }
    } catch {
      // Ignore parse failures and return original response
    }
  }

  return res;
}
