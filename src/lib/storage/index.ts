import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GapDiagnosis, StudyCorpus } from '../types';
import { pgGetCorpus, pgSaveAttempt, pgSaveCorpus } from './postgres-store';

interface GlobalMemoryStore {
  corpora: Map<string, StudyCorpus>;
  attempts: Map<string, GapDiagnosis[]>;
}

const globalForStore = globalThis as unknown as {
  __gapfinderStore?: GlobalMemoryStore;
};

function getMemoryStore(): GlobalMemoryStore {
  if (!globalForStore.__gapfinderStore) {
    globalForStore.__gapfinderStore = {
      corpora: new Map(),
      attempts: new Map(),
    };
  }
  return globalForStore.__gapfinderStore;
}

const DATA_DIR = path.join(process.cwd(), '.gapfinder-data');

export function isPostgresEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

async function tryReadDiskCorpus(corpusId: string): Promise<StudyCorpus | null> {
  try {
    const file = path.join(DATA_DIR, `${corpusId}.json`);
    const raw = await fs.readFile(file, 'utf-8');
    return JSON.parse(raw) as StudyCorpus;
  } catch {
    return null;
  }
}

async function tryWriteDiskCorpus(corpus: StudyCorpus): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const file = path.join(DATA_DIR, `${corpus.id}.json`);
    await fs.writeFile(file, JSON.stringify(corpus), 'utf-8');
  } catch {
    // Expected on read-only serverless filesystems like Vercel;
    // in-memory + client IndexedDB sync handles persistence cleanly.
  }
}

export async function getCorpus(corpusId: string): Promise<StudyCorpus | null> {
  if (!corpusId) return null;

  if (isPostgresEnabled()) {
    try {
      const fromPg = await pgGetCorpus(corpusId);
      if (fromPg) return fromPg;
    } catch (err) {
      console.error('Postgres getCorpus error, falling back to memory:', err);
    }
  }

  const mem = getMemoryStore();
  const cached = mem.corpora.get(corpusId);
  if (cached) return cached;

  const fromDisk = await tryReadDiskCorpus(corpusId);
  if (fromDisk) {
    mem.corpora.set(corpusId, fromDisk);
    return fromDisk;
  }

  return null;
}

export async function saveCorpus(corpus: StudyCorpus): Promise<void> {
  const mem = getMemoryStore();
  mem.corpora.set(corpus.id, corpus);

  if (isPostgresEnabled()) {
    try {
      await pgSaveCorpus(corpus);
      return;
    } catch (err) {
      console.error('Postgres saveCorpus error, falling back to disk/memory:', err);
    }
  }

  await tryWriteDiskCorpus(corpus);
}

export async function recordDiagnosis(
  corpusId: string,
  diagnosis: GapDiagnosis
): Promise<StudyCorpus | null> {
  const corpus = await getCorpus(corpusId);
  if (!corpus) return null;

  const updatedConcepts = corpus.concepts.map((concept) => {
    if (concept.id !== diagnosis.conceptId) return concept;
    return {
      ...concept,
      masteryScore: diagnosis.masteryScore,
      lastConfidence: diagnosis.confidence,
      gapType: diagnosis.gapType,
      calibrationStatus: diagnosis.calibrationStatus,
      attemptCount: concept.attemptCount + 1,
    };
  });

  const updatedCorpus: StudyCorpus = {
    ...corpus,
    concepts: updatedConcepts,
  };

  await saveCorpus(updatedCorpus);

  const mem = getMemoryStore();
  const prev = mem.attempts.get(corpusId) ?? [];
  mem.attempts.set(corpusId, [diagnosis, ...prev].slice(0, 50));

  if (isPostgresEnabled()) {
    try {
      await pgSaveAttempt(corpusId, diagnosis);
    } catch (err) {
      console.error('Postgres saveAttempt error:', err);
    }
  }

  return updatedCorpus;
}
