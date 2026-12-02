const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'by', 'can',
  'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'he',
  'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is',
  'it', 'its', 'just', 'may', 'might', 'more', 'most', 'must', 'my', 'no',
  'not', 'of', 'on', 'or', 'our', 'out', 'over', 'said', 'same', 'she',
  'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
  'under', 'up', 'very', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'while', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

/**
 * Tokenizes academic text into normalized lowercase terms, preserving
 * technical identifiers and numbers (e.g. "l2", "atp", "raft", "h2o").
 */
export function tokenizeForBm25(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9]+(?:[-_][a-z0-9]+)*/g);
  if (!matches) return [];
  const tokens: string[] = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/^[-_]+|[-_]+$/g, '');
    if (cleaned.length < 2 && !/^\d$/.test(cleaned)) continue;
    if (!STOPWORDS.has(cleaned)) {
      tokens.push(cleaned);
    }
    // Also index sub-parts of hyphenated terms (e.g. "bias-variance" -> "bias", "variance")
    if (cleaned.includes('-') || cleaned.includes('_')) {
      for (const part of cleaned.split(/[-_]+/)) {
        if (part.length >= 2 && !STOPWORDS.has(part)) {
          tokens.push(part);
        }
      }
    }
  }
  return tokens;
}

export interface Bm25Document {
  id: string;
  tokens: string[];
}

export interface Bm25Result {
  id: string;
  score: number;
  matchedTerms: string[];
}

/**
 * Computes BM25 lexical relevance scores (k1 = 1.5, b = 0.75) for a query
 * across pre-tokenized chunks.
 */
export function scoreBm25(
  query: string,
  documents: Bm25Document[],
  k1 = 1.5,
  b = 0.75
): Map<string, Bm25Result> {
  const queryTerms = Array.from(new Set(tokenizeForBm25(query)));
  const results = new Map<string, Bm25Result>();

  if (documents.length === 0 || queryTerms.length === 0) {
    for (const doc of documents) {
      results.set(doc.id, { id: doc.id, score: 0, matchedTerms: [] });
    }
    return results;
  }

  const N = documents.length;
  let totalLength = 0;
  const termMaps = new Map<string, Map<string, number>>();
  const docFreq = new Map<string, number>();

  for (const doc of documents) {
    totalLength += doc.tokens.length;
    const tf = new Map<string, number>();
    for (const tok of doc.tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    termMaps.set(doc.id, tf);
    for (const term of queryTerms) {
      if (tf.has(term)) {
        docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      }
    }
  }

  const avgDl = totalLength / Math.max(N, 1);

  for (const doc of documents) {
    const tf = termMaps.get(doc.id)!;
    const dl = doc.tokens.length;
    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      const freq = tf.get(term) ?? 0;
      if (freq === 0) continue;
      matchedTerms.push(term);
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const numerator = freq * (k1 + 1);
      const denominator = freq + k1 * (1 - b + b * (dl / Math.max(avgDl, 1)));
      score += idf * (numerator / denominator);
    }

    results.set(doc.id, { id: doc.id, score, matchedTerms });
  }

  return results;
}
