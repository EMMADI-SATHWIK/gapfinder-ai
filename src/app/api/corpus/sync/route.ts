import { NextResponse } from 'next/server';
import { z } from 'zod';
import { saveCorpus } from '@/lib/storage';
import type { StudyCorpus } from '@/lib/types';

const syncSchema = z.object({
  corpus: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    subject: z.string().min(1),
    createdAt: z.string(),
    documents: z.array(z.any()),
    chunks: z.array(z.any()),
    concepts: z.array(z.any()),
  }),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = syncSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid corpus payload for synchronization.' },
        { status: 400 }
      );
    }

    const corpus = parsed.data.corpus as StudyCorpus;
    await saveCorpus(corpus);

    return NextResponse.json({
      ok: true,
      corpusId: corpus.id,
      chunkCount: corpus.chunks.length,
    });
  } catch (err) {
    console.error('Corpus sync failed:', err);
    return NextResponse.json(
      { error: 'Failed to synchronize study corpus.' },
      { status: 500 }
    );
  }
}
