// Groq provides chat inference, not vector embeddings. Retrieval therefore
// relies on the corpus's local BM25 token index and stores no vectors.
export function embedDocuments(texts: string[]): number[][] {
  return texts.map(() => []);
}

export function embedQuery(): number[] {
  return [];
}
