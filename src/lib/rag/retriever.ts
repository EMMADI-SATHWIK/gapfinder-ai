import { cosineSimilarity } from 'ai';
import { scoreBm25 } from './bm25';
import { embedQuery } from './embeddings';
import type { RetrievalHit, StudyChunk, StudyCorpus } from '../types';

const RRF_K = 60;

function tokenOverlap(leftTokens: string[], rightTokens: string[]): number {
  const left = new Set(leftTokens);
  const right = new Set(rightTokens);
  if (left.size === 0 || right.size === 0) return 0;

  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  return intersection / (left.size + right.size - intersection);
}

export interface RetrieveOptions {
  topK?: number;
  mmrLambda?: number;
  boostChunkIds?: string[];
  queryOrigin?: RetrievalHit['queryOrigin'];
  request?: Request;
}

interface ScoredCandidate {
  chunk: StudyChunk;
  denseScore: number;
  bm25Score: number;
  rrfScore: number;
  matchedTerms: string[];
  queryOrigin: RetrievalHit['queryOrigin'];
}

function rankHybridCandidates(
  chunks: StudyChunk[],
  queryText: string,
  queryEmbedding: number[],
  boostSet: Set<string>,
  queryOrigin: RetrievalHit['queryOrigin']
): ScoredCandidate[] {
  if (chunks.length === 0) return [];

  const denseList = queryEmbedding.length
    ? chunks
        .filter((chunk) => chunk.embedding.length === queryEmbedding.length)
        .map((chunk) => ({
          id: chunk.id,
          score: cosineSimilarity(queryEmbedding, chunk.embedding),
        }))
    : [];

  const denseSorted = [...denseList].sort((a, b) => b.score - a.score);
  const denseRankMap = new Map<string, number>();
  const denseScoreMap = new Map<string, number>();
  denseSorted.forEach((item, idx) => {
    denseRankMap.set(item.id, idx + 1);
    denseScoreMap.set(item.id, item.score);
  });

  const bm25Results = scoreBm25(
    queryText,
    chunks.map((c) => ({ id: c.id, tokens: c.tokens }))
  );
  const bm25Sorted = Array.from(bm25Results.values()).sort(
    (a, b) => b.score - a.score
  );
  const bm25RankMap = new Map<string, number>();
  bm25Sorted.forEach((item, idx) => {
    bm25RankMap.set(item.id, idx + 1);
  });

  return chunks
    .map((chunk) => {
      const denseRank = denseRankMap.get(chunk.id);
      const bm25Entry = bm25Results.get(chunk.id);
      const bm25Score = bm25Entry?.score ?? 0;
      const bm25Rank =
        bm25Score > 0
          ? (bm25RankMap.get(chunk.id) ?? chunks.length)
          : chunks.length + 25;

      // Reciprocal Rank Fusion + gentle concept-anchor prior
      const rrfBase =
        (denseRank ? 1 / (RRF_K + denseRank) : 0) +
        1 / (RRF_K + bm25Rank);
      const conceptPrior = boostSet.has(chunk.id) ? 0.004 : 0;

      return {
        chunk,
        denseScore: denseScoreMap.get(chunk.id) ?? 0,
        bm25Score,
        rrfScore: rrfBase + conceptPrior,
        matchedTerms: bm25Entry?.matchedTerms ?? [],
        queryOrigin,
      };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore);
}

/**
 * Applies Maximal Marginal Relevance (MMR) over top RRF candidates so
 * retrieved context covers distinct facets rather than redundant paragraphs.
 */
function selectWithMmr(
  candidates: ScoredCandidate[],
  topK: number,
  lambda = 0.78
): RetrievalHit[] {
  if (candidates.length === 0) return [];
  const poolSize = Math.min(candidates.length, Math.max(topK * 3, 12));
  const pool = candidates.slice(0, poolSize);

  const maxRrf = Math.max(...pool.map((c) => c.rrfScore), 1e-6);
  const minRrf = Math.min(...pool.map((c) => c.rrfScore), 0);
  const range = Math.max(maxRrf - minRrf, 1e-6);

  const selected: ScoredCandidate[] = [];
  const remaining = [...pool];

  while (selected.length < topK && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const normRelevance = (cand.rrfScore - minRrf) / range;

      let maxRedundancy = 0;
      for (const picked of selected) {
        const similarity = tokenOverlap(cand.chunk.tokens, picked.chunk.tokens);
        if (similarity > maxRedundancy) maxRedundancy = similarity;
      }

      const mmrScore = lambda * normRelevance - (1 - lambda) * maxRedundancy;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    selected.push(chosen);
  }

  return selected.map((item, index) => ({
    chunkId: item.chunk.id,
    docTitle: item.chunk.docTitle,
    sectionPath: item.chunk.sectionPath,
    pageNumber: item.chunk.pageNumber,
    rawText: item.chunk.rawText,
    denseScore: Number(item.denseScore.toFixed(4)),
    bm25Score: Number(item.bm25Score.toFixed(4)),
    rrfScore: Number(item.rrfScore.toFixed(5)),
    mmrRank: index + 1,
    matchedTerms: item.matchedTerms,
    queryOrigin: item.queryOrigin,
  }));
}

/**
 * Single-query retrieval uses the local BM25 token index.
 */
export async function retrieveHybrid(
  corpus: StudyCorpus,
  query: string,
  options: RetrieveOptions = {}
): Promise<RetrievalHit[]> {
  const topK = options.topK ?? 5;
  const mmrLambda = options.mmrLambda ?? 0.78;
  const boostSet = new Set(options.boostChunkIds ?? []);
  const queryOrigin = options.queryOrigin ?? 'concept';

  const queryVec = await embedQuery();
  const candidates = rankHybridCandidates(
    corpus.chunks,
    query,
    queryVec,
    boostSet,
    queryOrigin
  );

  return selectWithMmr(candidates, topK, mmrLambda);
}

/**
 * Dual-Query Hybrid Retrieval for Misconception Detection:
 * Query 1 targets the authoritative concept/question.
 * Query 2 targets the student's own written answer so confused/adjacent
 * concepts referenced by the student are also retrieved for side-by-side comparison.
 */
export async function retrieveDualQuery(
  corpus: StudyCorpus,
  conceptQuery: string,
  studentAnswer: string,
  options: RetrieveOptions = {}
): Promise<RetrievalHit[]> {
  const topK = options.topK ?? 6;
  const mmrLambda = options.mmrLambda ?? 0.76;
  const boostSet = new Set(options.boostChunkIds ?? []);

  const [conceptVec, answerVec] = await Promise.all([
    embedQuery(),
    embedQuery(),
  ]);

  const conceptCandidates = rankHybridCandidates(
    corpus.chunks,
    conceptQuery,
    conceptVec,
    boostSet,
    'concept'
  );
  const answerCandidates = rankHybridCandidates(
    corpus.chunks,
    studentAnswer,
    answerVec,
    new Set(),
    'student_answer'
  );

  // Merge by chunk ID, combining RRF scores when retrieved by both queries
  const merged = new Map<string, ScoredCandidate>();
  for (const cand of conceptCandidates) {
    merged.set(cand.chunk.id, { ...cand });
  }

  for (const cand of answerCandidates.slice(0, Math.max(topK * 2, 10))) {
    const existing = merged.get(cand.chunk.id);
    if (existing) {
      const mergedTerms = Array.from(
        new Set([...existing.matchedTerms, ...cand.matchedTerms])
      );
      merged.set(cand.chunk.id, {
        ...existing,
        denseScore: Math.max(existing.denseScore, cand.denseScore),
        bm25Score: Math.max(existing.bm25Score, cand.bm25Score),
        rrfScore: existing.rrfScore * 0.65 + cand.rrfScore * 0.45,
        matchedTerms: mergedTerms,
        queryOrigin: 'both',
      });
    } else {
      merged.set(cand.chunk.id, { ...cand, rrfScore: cand.rrfScore * 0.85 });
    }
  }

  const sortedMerged = Array.from(merged.values()).sort(
    (a, b) => b.rrfScore - a.rrfScore
  );
  return selectWithMmr(sortedMerged, topK, mmrLambda);
}
