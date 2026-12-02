import { generateText, Output } from 'ai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MissingApiKeyError, getChatModel } from '@/lib/ai-provider';
import { retrieveHybrid } from '@/lib/rag/retriever';
import { getCorpus } from '@/lib/storage';
import type { ConceptNode, ProbeType } from '@/lib/types';

export const maxDuration = 45;

const probeRequestSchema = z.object({
  corpusId: z.string().min(1),
  conceptId: z.string().optional(),
  preferredProbeType: z
    .enum(['feynman', 'edge_case', 'contrast', 'mechanism'])
    .optional(),
});

const probeOutputSchema = z.object({
  probeType: z.enum(['feynman', 'edge_case', 'contrast', 'mechanism']),
  question: z
    .string()
    .describe(
      'An open-ended diagnostic prompt that tests genuine mechanistic understanding rather than rote trivia'
    ),
  whyThisMatters: z
    .string()
    .describe('1 concise sentence explaining what exam skill or trap this probe targets'),
  hint: z
    .string()
    .describe('A gentle nudge without giving away the core answer'),
  targetCriteria: z
    .array(z.string())
    .min(2)
    .max(4)
    .describe('Key conceptual checkpoints grounded in the retrieved chunks'),
});

function pickPriorityConcept(concepts: ConceptNode[]): ConceptNode {
  const scored = [...concepts].sort((a, b) => {
    const priority = (c: ConceptNode) => {
      if (c.calibrationStatus === 'overconfident_blind_spot') return 0;
      if (c.gapType === 'conceptual_misconception') return 1;
      if (c.gapType === 'untested') return 2;
      if (c.gapType === 'surface_familiarity') return 3;
      if (c.gapType === 'incomplete_recall') return 4;
      return 5;
    };
    const pDiff = priority(a) - priority(b);
    if (pDiff !== 0) return pDiff;
    return (a.masteryScore ?? 0) - (b.masteryScore ?? 0);
  });
  return scored[0];
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = probeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid probe request payload.' },
        { status: 400 }
      );
    }

    const corpus = await getCorpus(parsed.data.corpusId);
    if (!corpus) {
      return NextResponse.json(
        {
          code: 'CORPUS_NOT_FOUND',
          error: 'Study corpus not loaded on server; sync required.',
        },
        { status: 404 }
      );
    }

    const concept = parsed.data.conceptId
      ? corpus.concepts.find((c) => c.id === parsed.data.conceptId)
      : pickPriorityConcept(corpus.concepts);

    if (!concept) {
      return NextResponse.json(
        { error: 'Target concept not found in study corpus.' },
        { status: 404 }
      );
    }

    const queryText = `${concept.name}: ${concept.summary}. Key terms: ${concept.keyTerms.join(', ')}`;
    const retrievedChunks = await retrieveHybrid(corpus, queryText, {
      topK: 5,
      boostChunkIds: concept.chunkIds,
      queryOrigin: 'concept',
      request,
    });

    const contextBlock = retrievedChunks
      .map(
        (hit) =>
          `[${hit.chunkId}] (${hit.docTitle} > ${hit.sectionPath}${hit.pageNumber ? `, p.${hit.pageNumber}` : ''})\n${hit.rawText}`
      )
      .join('\n\n---\n\n');

    const requestedType: ProbeType | undefined =
      parsed.data.preferredProbeType ??
      (concept.gapType === 'conceptual_misconception'
        ? 'edge_case'
        : concept.gapType === 'surface_familiarity'
          ? 'contrast'
          : undefined);

    const { output } = await generateText({
      model: getChatModel(request),
      output: Output.object({ schema: probeOutputSchema }),
      system: `You are GapFinder AI's diagnostic examiner. Your goal is to expose the Illusion of Competence by asking ONE focused, open-ended active-recall prompt grounded strictly in the student's retrieved study notes.
Rules:
- Never ask multiple-choice questions or yes/no trivia.
- Probe causal mechanisms, "why" behind rules, edge cases, or contrasts between easily confused ideas present in the retrieved chunks.
- Never reference facts not contained in the retrieved chunks.
- Keep the question clear and answerable in 3-6 sentences.`,
      prompt: `Target Concept: ${concept.name}
Concept Summary: ${concept.summary}
Current Student Status: ${concept.gapType}${concept.masteryScore !== null ? ` (last score: ${concept.masteryScore}/100)` : ''}
${requestedType ? `Preferred Probe Style: ${requestedType}` : 'Choose the most illuminating probeType (feynman, edge_case, contrast, or mechanism).'}

Retrieved Authoritative Source Chunks:
${contextBlock}`,
    });

    return NextResponse.json({
      ok: true,
      probe: {
        conceptId: concept.id,
        conceptName: concept.name,
        ...output,
        retrievedChunks,
      },
    });
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        { code: 'MISSING_API_KEY', error: err.message },
        { status: 400 }
      );
    }
    console.error('Probe generation failed:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate diagnostic probe.',
      },
      { status: 500 }
    );
  }
}
