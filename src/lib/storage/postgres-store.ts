import { Pool } from 'pg';
import type { GapDiagnosis, StudyCorpus } from '../types';

let pool: Pool | null = null;
let initialized = false;

function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured.');
    }
    pool = new Pool({
      connectionString,
      ssl:
        connectionString.includes('localhost') ||
        connectionString.includes('127.0.0.1')
          ? undefined
          : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pool;
}

async function ensureSchema() {
  if (initialized) return;
  const db = getPool();
  await db.query(`
    CREATE EXTENSION IF NOT EXISTS vector;
    CREATE TABLE IF NOT EXISTS gapfinder_corpora (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      payload JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS gapfinder_chunks (
      id TEXT PRIMARY KEY,
      corpus_id TEXT NOT NULL REFERENCES gapfinder_corpora(id) ON DELETE CASCADE,
      doc_id TEXT NOT NULL,
      section_path TEXT NOT NULL,
      raw_text TEXT NOT NULL,
      embedding vector(768),
      tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', section_path || ' ' || raw_text)) STORED
    );
    CREATE INDEX IF NOT EXISTS idx_gapfinder_chunks_corpus ON gapfinder_chunks(corpus_id);
    CREATE INDEX IF NOT EXISTS idx_gapfinder_chunks_tsv ON gapfinder_chunks USING GIN(tsv);
    CREATE TABLE IF NOT EXISTS gapfinder_attempts (
      id TEXT PRIMARY KEY,
      corpus_id TEXT NOT NULL REFERENCES gapfinder_corpora(id) ON DELETE CASCADE,
      concept_id TEXT NOT NULL,
      mastery_score INTEGER NOT NULL,
      confidence INTEGER NOT NULL,
      gap_type TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  initialized = true;
}

export async function pgGetCorpus(corpusId: string): Promise<StudyCorpus | null> {
  await ensureSchema();
  const db = getPool();
  const res = await db.query<{ payload: StudyCorpus }>(
    'SELECT payload FROM gapfinder_corpora WHERE id = $1',
    [corpusId]
  );
  return res.rows[0]?.payload ?? null;
}

export async function pgSaveCorpus(corpus: StudyCorpus): Promise<void> {
  await ensureSchema();
  const db = getPool();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO gapfinder_corpora (id, title, subject, created_at, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         subject = EXCLUDED.subject,
         payload = EXCLUDED.payload`,
      [
        corpus.id,
        corpus.title,
        corpus.subject,
        corpus.createdAt,
        JSON.stringify(corpus),
      ]
    );

    await client.query('DELETE FROM gapfinder_chunks WHERE corpus_id = $1', [
      corpus.id,
    ]);
    for (const chunk of corpus.chunks) {
      const vecLiteral =
        chunk.embedding.length === 768
          ? `[${chunk.embedding.join(',')}]`
          : null;
      await client.query(
        `INSERT INTO gapfinder_chunks (id, corpus_id, doc_id, section_path, raw_text, embedding)
         VALUES ($1, $2, $3, $4, $5, $6::vector)`,
        [
          chunk.id,
          corpus.id,
          chunk.docId,
          chunk.sectionPath,
          chunk.rawText,
          vecLiteral,
        ]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function pgSaveAttempt(
  corpusId: string,
  diagnosis: GapDiagnosis
): Promise<void> {
  await ensureSchema();
  const db = getPool();
  await db.query(
    `INSERT INTO gapfinder_attempts (id, corpus_id, concept_id, mastery_score, confidence, gap_type, payload, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
     ON CONFLICT (id) DO NOTHING`,
    [
      diagnosis.id,
      corpusId,
      diagnosis.conceptId,
      diagnosis.masteryScore,
      diagnosis.confidence,
      diagnosis.gapType,
      JSON.stringify(diagnosis),
      diagnosis.createdAt,
    ]
  );
}
