import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  tool,
  type UIMessage,
} from 'ai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MissingApiKeyError, getChatModel } from '@/lib/ai-provider';
import { retrieveHybrid } from '@/lib/rag/retriever';
import { getCorpus } from '@/lib/storage';

export const maxDuration = 60;

interface TutorRequestBody {
  messages: UIMessage[];
  corpusId: string;
  conceptId?: string;
  activeDiagnosisSummary?: string;
}

function extractLastUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'user') {
      const textParts = msg.parts
        .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join(' ');
      if (textParts.trim()) return textParts.trim();
    }
  }
  return '';
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TutorRequestBody;
    const { messages, corpusId, conceptId, activeDiagnosisSummary } = body;

    if (!corpusId || !Array.isArray(messages)) {
      return NextResponse.json(
        { error: 'Missing corpusId or messages.' },
        { status: 400 }
      );
    }

    const corpus = await getCorpus(corpusId);
    if (!corpus) {
      return NextResponse.json(
        {
          code: 'CORPUS_NOT_FOUND',
          error: 'Study corpus not loaded on server; sync required.',
        },
        { status: 404 }
      );
    }

    const activeConcept = conceptId
      ? corpus.concepts.find((c) => c.id === conceptId)
      : undefined;

    const lastUserText = extractLastUserText(messages);
    const retrievalQuery = [
      activeConcept?.name,
      lastUserText,
      activeDiagnosisSummary,
    ]
      .filter(Boolean)
      .join(' — ');

    // Turn-level Hybrid RAG retrieval
    const retrievedHits = await retrieveHybrid(
      corpus,
      retrievalQuery || corpus.title,
      {
        topK: 4,
        boostChunkIds: activeConcept?.chunkIds,
        queryOrigin: 'tutor_query',
        request,
      }
    );

    const evidenceContext = retrievedHits
      .map(
        (hit) =>
          `[${hit.chunkId}] (${hit.docTitle} > ${hit.sectionPath})\n${hit.rawText}`
      )
      .join('\n\n---\n\n');

    const result = streamText({
      model: getChatModel(request),
      system: `You are GapFinder AI's Socratic Remediation Tutor.
Your job is to help a student repair their specific knowledge gaps using ONLY their uploaded study material.

Pedagogical Rules:
1. Be Socratic, concise, and encouraging: confirm what the student gets right, pinpoint the exact contradiction or missing link, and end with ONE targeted check-for-understanding question (unless the student explicitly asks for a full summary).
2. Cite exact chunk IDs inline in square brackets like [chunkId] (e.g., [${retrievedHits[0]?.chunkId ?? 'doc#c0'}]) whenever you reference facts from the study notes so the student can click and inspect the source passage.
3. If the student brings up a different subtopic or prerequisite not fully covered in the pre-retrieved context below, invoke the \`searchStudyNotes\` tool to retrieve additional passages first.
4. Never fabricate details outside the student's study corpus. If something isn't in their notes, say so clearly.

Active Concept: ${activeConcept ? `${activeConcept.name} (${activeConcept.gapType})` : corpus.title}
${activeDiagnosisSummary ? `Active Gap Diagnosis Context:\n${activeDiagnosisSummary}\n` : ''}
Pre-Retrieved Study Evidence for This Turn:
${evidenceContext}`,
      messages: await convertToModelMessages(messages),
      tools: {
        searchStudyNotes: tool({
          description:
            'Search the student study corpus with local BM25 retrieval to verify claims or pull prerequisite passages.',
          inputSchema: z.object({
            query: z
              .string()
              .describe('Specific concept, term, or question to retrieve from the study notes'),
          }),
          execute: async ({ query }) => {
            const hits = await retrieveHybrid(corpus, query, {
              topK: 4,
              queryOrigin: 'tutor_query',
              request,
            });
            return hits.map((h) => ({
              chunkId: h.chunkId,
              sectionPath: h.sectionPath,
              denseScore: h.denseScore,
              bm25Score: h.bm25Score,
              excerpt: h.rawText,
            }));
          },
        }),
      },
      stopWhen: stepCountIs(3),
    });

    return result.toUIMessageStreamResponse();
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        { code: 'MISSING_API_KEY', error: err.message },
        { status: 400 }
      );
    }
    console.error('Socratic tutor stream error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate tutor response.',
      },
      { status: 500 }
    );
  }
}
