import { generateText, Output } from 'ai';
import { z } from 'zod';
import { getChatModel } from '../ai-provider';
import { chunkDocumentPages, type PageSectionInput } from './chunker';
import { embedDocuments } from './embeddings';
import type { ConceptNode, StudyChunk, StudyCorpus, StudyDocument } from '../types';

const conceptMapSchema = z.object({
  subject: z
    .string()
    .describe('Concise academic subject label, e.g. Distributed Systems'),
  concepts: z
    .array(
      z.object({
        name: z
          .string()
          .describe('Specific testable concept name (3-7 words)'),
        summary: z
          .string()
          .describe('1-2 sentence summary grounded strictly in the provided chunks'),
        difficulty: z.enum(['foundational', 'intermediate', 'advanced']),
        keyTerms: z
          .array(z.string())
          .min(2)
          .max(6)
          .describe('Key technical terms or mechanisms in this concept'),
        chunkIds: z
          .array(z.string())
          .min(1)
          .max(6)
          .describe('Exact chunk IDs from the provided material that cover this concept'),
      })
    )
    .min(3)
    .max(9),
});

export interface IngestInput {
  corpusId?: string;
  corpusTitle?: string;
  docTitle: string;
  sourceType: StudyDocument['sourceType'];
  pages: PageSectionInput[];
}

export async function extractPdfPages(buffer: ArrayBuffer): Promise<{
  pages: PageSectionInput[];
  totalPages: number;
}> {
  const { extractText } = await import('unpdf');
  const uint8 = new Uint8Array(buffer);
  const result = await extractText(uint8, { mergePages: false });
  const pageTexts = Array.isArray(result.text) ? result.text : [result.text];
  const pages: PageSectionInput[] = pageTexts
    .map((text, idx) => ({
      text: text.trim(),
      pageNumber: idx + 1,
    }))
    .filter((p) => p.text.length > 0);

  return { pages, totalPages: result.totalPages };
}

function slugifyId(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'doc'
  );
}

/**
 * Extracts a Concept Map grounded strictly in the document's chunks
 * so every testable concept has verifiable chunk provenance.
 */
async function extractGroundedConcepts(
  chunks: StudyChunk[],
  docTitle: string,
  existingConceptNames: string[],
  request?: Request
): Promise<{ subject: string; concepts: ConceptNode[] }> {
  // Sample/condense chunks if document is very large while preserving IDs
  const maxChunksInPrompt = 28;
  const step = Math.max(1, Math.floor(chunks.length / maxChunksInPrompt));
  const selectedChunks = chunks
    .filter((_, idx) => idx % step === 0)
    .slice(0, maxChunksInPrompt);

  const validChunkIds = new Set(chunks.map((c) => c.id));
  const chunkCatalog = selectedChunks
    .map(
      (c) =>
        `[${c.id}] (Section: ${c.sectionPath}${c.pageNumber ? `, p.${c.pageNumber}` : ''})\n${c.rawText.slice(0, 900)}`
    )
    .join('\n\n---\n\n');

  const existingNote =
    existingConceptNames.length > 0
      ? `\nExisting concepts already in this study pack (avoid exact duplicates): ${existingConceptNames.join(', ')}\n`
      : '';

  const { output } = await generateText({
    model: getChatModel(request),
    output: Output.object({ schema: conceptMapSchema }),
    system: `You are an expert curriculum designer extracting a testable Concept Map from a student's study notes.
Every concept MUST correspond to real mechanisms, theorems, distinctions, or exam-relevant edge cases present in the provided chunks.
CRITICAL: Only cite exact chunk IDs shown in square brackets (e.g., "${selectedChunks[0]?.id ?? 'doc#c0'}"). Never invent chunk IDs.`,
    prompt: `Document Title: ${docTitle}${existingNote}

Indexed Chunks:
${chunkCatalog}

Extract 4 to 8 high-value, testable concepts (prioritizing conceptual mechanisms, common exam traps, and core distinctions).`,
  });

  const concepts: ConceptNode[] = output.concepts.map((c, idx) => {
    const filteredIds = c.chunkIds.filter((id) => validChunkIds.has(id));
    const fallbackId = selectedChunks[idx % selectedChunks.length]?.id ?? chunks[0].id;
    return {
      id: `${slugifyId(c.name)}-${Math.random().toString(36).slice(2, 6)}`,
      name: c.name,
      summary: c.summary,
      difficulty: c.difficulty,
      keyTerms: c.keyTerms,
      chunkIds: filteredIds.length > 0 ? filteredIds : [fallbackId],
      masteryScore: null,
      lastConfidence: null,
      gapType: 'untested',
      calibrationStatus: null,
      attemptCount: 0,
    };
  });

  return {
    subject: output.subject,
    concepts,
  };
}

/**
 * Full ingestion pipeline:
 * 1. Structure-aware hierarchical chunking with section breadcrumbs
 * 2. Local BM25 token indexing without an external embeddings API
 * 3. Grounded Concept Map extraction via generateText + Output.object
 */
export async function ingestIntoCorpus(
  input: IngestInput,
  existingCorpus: StudyCorpus | null,
  request?: Request
): Promise<{
  corpus: StudyCorpus;
  addedDocument: StudyDocument;
  addedChunksCount: number;
  addedConceptsCount: number;
}> {
  const docId = `${slugifyId(input.docTitle)}-${Date.now().toString(36)}`;
  const rawChunks = chunkDocumentPages(docId, input.docTitle, input.pages);

  if (rawChunks.length === 0) {
    throw new Error(
      'No readable text chunks could be extracted from this material.'
    );
  }

  const embeddings = await embedDocuments(
    rawChunks.map((c) => c.contextualText)
  );

  const embeddedChunks: StudyChunk[] = rawChunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx] ?? [],
  }));

  const totalWords = embeddedChunks.reduce((acc, c) => acc + c.wordCount, 0);
  const newDoc: StudyDocument = {
    id: docId,
    title: input.docTitle,
    sourceType: input.sourceType,
    wordCount: totalWords,
    pageCount:
      input.sourceType === 'pdf' ? input.pages.length : undefined,
    createdAt: new Date().toISOString(),
  };

  const existingConceptNames = existingCorpus
    ? existingCorpus.concepts.map((c) => c.name)
    : [];

  const { subject, concepts } = await extractGroundedConcepts(
    embeddedChunks,
    input.docTitle,
    existingConceptNames,
    request
  );

  if (existingCorpus) {
    const updated: StudyCorpus = {
      ...existingCorpus,
      documents: [...existingCorpus.documents, newDoc],
      chunks: [...existingCorpus.chunks, ...embeddedChunks],
      concepts: [...existingCorpus.concepts, ...concepts],
    };
    return {
      corpus: updated,
      addedDocument: newDoc,
      addedChunksCount: embeddedChunks.length,
      addedConceptsCount: concepts.length,
    };
  }

  const newCorpus: StudyCorpus = {
    id: input.corpusId || `corpus-${Date.now().toString(36)}`,
    title: input.corpusTitle || input.docTitle,
    subject,
    createdAt: new Date().toISOString(),
    documents: [newDoc],
    chunks: embeddedChunks,
    concepts,
  };

  return {
    corpus: newCorpus,
    addedDocument: newDoc,
    addedChunksCount: embeddedChunks.length,
    addedConceptsCount: concepts.length,
  };
}
