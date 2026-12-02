import { generateText, Output } from 'ai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { MissingApiKeyError, getChatModel } from '@/lib/ai-provider';
import { retrieveDualQuery } from '@/lib/rag/retriever';
import { getCorpus, recordDiagnosis } from '@/lib/storage';
import type { CalibrationStatus, GapDiagnosis } from '@/lib/types';

export const maxDuration = 60;

const diagnoseRequestSchema = z.object({
  corpusId: z.string().min(1),
  conceptId: z.string().min(1),
  question: z.string().min(5),
  studentAnswer: z.string().min(3),
  confidence: z.number().int().min(1).max(5),
});

const diagnosisOutputSchema = z.object({
  masteryScore: z
    .number()
    .int()
    .min(0)
    .max(100)
    .describe('0-100 strict rubric score based solely on retrieved source evidence'),
  gapType: z.enum([
    'mastered',
    'incomplete_recall',
    'surface_familiarity',
    'conceptual_misconception',
  ]),
  summaryFeedback: z
    .string()
    .describe('2-3 crisp sentences summarizing what the student grasps vs where the gap lies'),
  verifiedClaims: z
    .array(
      z.object({
        claim: z.string().describe('Accurate point the student stated'),
        chunkId: z.string().describe('Exact chunkId supporting this point'),
        quote: z
          .string()
          .describe('Short verbatim quote (8-25 words) from that chunk'),
      })
    )
    .max(5),
  missingConcepts: z
    .array(
      z.object({
        concept: z.string().describe('Important point missing from student answer'),
        importance: z.enum(['critical', 'supporting']),
        explanation: z.string().describe('Why this omission matters for understanding'),
        chunkId: z.string().describe('Exact chunkId containing this concept'),
        quote: z
          .string()
          .describe('Short verbatim quote (8-25 words) from that chunk'),
      })
    )
    .max(5),
  misconceptions: z
    .array(
      z.object({
        studentStatement: z
          .string()
          .describe('The inaccurate or confused claim from the student answer'),
        correction: z
          .string()
          .describe('Clear explanation of what the study notes actually establish'),
        chunkId: z.string().describe('Exact chunkId disproving/clarifying the claim'),
        quote: z
          .string()
          .describe('Short verbatim quote (8-25 words) from that chunk'),
      })
    )
    .max(4),
  nextDrillFocus: z
    .string()
    .describe('Actionable 1-sentence recommendation for the next Socratic drill'),
});

function computeCalibration(
  confidence: number,
  masteryScore: number
): { status: CalibrationStatus; note: string } {
  // Confidence 1..5 maps roughly to 20, 40, 60, 80, 100 expected mastery
  if (confidence >= 4 && masteryScore < 65) {
    return {
      status: 'overconfident_blind_spot',
      note: `High-risk blind spot: You rated confidence ${confidence}/5, but verified mastery against your notes was ${masteryScore}%.`,
    };
  }
  if (confidence <= 2 && masteryScore >= 75) {
    return {
      status: 'underconfident',
      note: `Underconfident mastery: You rated confidence ${confidence}/5, yet demonstrated ${masteryScore}% accuracy against your notes.`,
    };
  }
  return {
    status: 'well_calibrated',
    note: `Well-calibrated self-assessment: Your ${confidence}/5 confidence aligns with ${masteryScore}% verified mastery.`,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = diagnoseRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid diagnosis request payload.' },
        { status: 400 }
      );
    }

    const { corpusId, conceptId, question, studentAnswer, confidence } =
      parsed.data;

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

    const concept = corpus.concepts.find((c) => c.id === conceptId);
    if (!concept) {
      return NextResponse.json(
        { error: 'Target concept not found in corpus.' },
        { status: 404 }
      );
    }

    // Dual-query RAG: retrieve chunks matching BOTH the authoritative concept/question
    // AND the student's own answer (to catch cross-concept confusion!)
    const conceptQuery = `${concept.name}: ${question}`;
    const retrievedChunks = await retrieveDualQuery(
      corpus,
      conceptQuery,
      studentAnswer,
      {
        topK: 6,
        boostChunkIds: concept.chunkIds,
        request,
      }
    );

    const validChunkIds = new Set(retrievedChunks.map((h) => h.chunkId));
    const fallbackChunkId = retrievedChunks[0]?.chunkId ?? corpus.chunks[0].id;

    const evidenceBlock = retrievedChunks
      .map(
        (hit) =>
          `[${hit.chunkId}] (Section: ${hit.sectionPath} | Retrieved via: ${hit.queryOrigin})\n${hit.rawText}`
      )
      .join('\n\n---\n\n');

    const { output } = await generateText({
      model: getChatModel(request),
      output: Output.object({ schema: diagnosisOutputSchema }),
      system: `You are GapFinder AI's Claim-vs-Source Diagnostic Engine.
Your job is to compare a student's free-response explanation STRICTLY against the retrieved chunks from their own study material.

Calibration Rules for gapType:
- "conceptual_misconception": Student states a mechanism, direction, cause, or distinction that directly contradicts the retrieved notes (or conflates two distinct concepts).
- "surface_familiarity": Student uses buzzwords/jargon from the notes without explaining the causal mechanism or conditions.
- "incomplete_recall": Student's stated facts are accurate, but key conditions, steps, or edge cases from the notes are missing.
- "mastered": Student explains the core mechanism, conditions, and nuances accurately (score >= 82 and no misconceptions).

Citation Rules:
- Every verifiedClaim, missingConcept, and misconception MUST cite an exact chunkId from the list below and include a verbatim substring quote from that chunk.
- Never invent chunk IDs or grade against external facts absent from the retrieved evidence.`,
      prompt: `Target Concept: ${concept.name}
Diagnostic Question: ${question}
Student's Self-Rated Confidence: ${confidence}/5

Student's Answer:
"""
${studentAnswer}
"""

Retrieved Source Evidence:
${evidenceBlock}`,
    });

    const sanitizeChunkId = (id: string) =>
      validChunkIds.has(id) ? id : fallbackChunkId;

    const calibration = computeCalibration(confidence, output.masteryScore);

    const diagnosis: GapDiagnosis = {
      id: `diag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      conceptId: concept.id,
      conceptName: concept.name,
      question,
      studentAnswer,
      confidence,
      masteryScore: output.masteryScore,
      gapType: output.gapType,
      calibrationStatus: calibration.status,
      calibrationNote: calibration.note,
      summaryFeedback: output.summaryFeedback,
      verifiedClaims: output.verifiedClaims.map((v) => ({
        ...v,
        chunkId: sanitizeChunkId(v.chunkId),
      })),
      missingConcepts: output.missingConcepts.map((m) => ({
        ...m,
        chunkId: sanitizeChunkId(m.chunkId),
      })),
      misconceptions: output.misconceptions.map((m) => ({
        ...m,
        chunkId: sanitizeChunkId(m.chunkId),
      })),
      nextDrillFocus: output.nextDrillFocus,
      retrievedChunks,
      createdAt: new Date().toISOString(),
    };

    const updatedCorpus = await recordDiagnosis(corpusId, diagnosis);

    return NextResponse.json({
      ok: true,
      diagnosis,
      corpus: updatedCorpus,
    });
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        { code: 'MISSING_API_KEY', error: err.message },
        { status: 400 }
      );
    }
    console.error('Diagnosis failed:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to evaluate student answer.',
      },
      { status: 500 }
    );
  }
}
