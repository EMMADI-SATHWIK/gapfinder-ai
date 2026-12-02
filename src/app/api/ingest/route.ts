import { NextResponse } from 'next/server';
import { MissingApiKeyError } from '@/lib/ai-provider';
import { extractPdfPages, ingestIntoCorpus } from '@/lib/rag/ingest';
import { SAMPLE_PACKS } from '@/lib/sample-packs';
import { getCorpus, saveCorpus } from '@/lib/storage';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') || '';

    let corpusId: string | undefined;
    let corpusTitle: string | undefined;
    let docTitle = 'Study Notes';
    let sourceType: 'pdf' | 'markdown' | 'text' | 'sample' = 'text';
    let pages: Array<{ text: string; pageNumber?: number }> = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      corpusId = formData.get('corpusId')?.toString() || undefined;
      corpusTitle = formData.get('corpusTitle')?.toString() || undefined;
      const customTitle = formData.get('docTitle')?.toString()?.trim();

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: 'Missing uploaded file.' },
          { status: 400 }
        );
      }

      if (file.size > 10 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'File exceeds 10 MB limit.' },
          { status: 400 }
        );
      }

      docTitle = customTitle || file.name.replace(/\.[^.]+$/, '');
      const lower = file.name.toLowerCase();

      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        sourceType = 'pdf';
        const buffer = await file.arrayBuffer();
        const extracted = await extractPdfPages(buffer);
        pages = extracted.pages;
      } else {
        sourceType = lower.endsWith('.md') || lower.endsWith('.markdown')
          ? 'markdown'
          : 'text';
        const text = await file.text();
        pages = [{ text }];
      }
    } else {
      const body = (await request.json()) as {
        corpusId?: string;
        corpusTitle?: string;
        docTitle?: string;
        text?: string;
        samplePackId?: string;
      };

      corpusId = body.corpusId;
      corpusTitle = body.corpusTitle;

      if (body.samplePackId) {
        const pack = SAMPLE_PACKS.find((p) => p.id === body.samplePackId);
        if (!pack) {
          return NextResponse.json(
            { error: 'Sample pack not found.' },
            { status: 404 }
          );
        }
        docTitle = pack.title;
        corpusTitle = corpusTitle || pack.title;
        sourceType = 'sample';
        pages = [{ text: pack.content }];
      } else if (body.text?.trim()) {
        docTitle = body.docTitle?.trim() || 'Pasted Lecture Notes';
        sourceType = body.text.includes('#') ? 'markdown' : 'text';
        pages = [{ text: body.text }];
      } else {
        return NextResponse.json(
          { error: 'Provide either study text, a file upload, or a samplePackId.' },
          { status: 400 }
        );
      }
    }

    const existingCorpus = corpusId ? await getCorpus(corpusId) : null;
    const result = await ingestIntoCorpus(
      {
        corpusId,
        corpusTitle,
        docTitle,
        sourceType,
        pages,
      },
      existingCorpus,
      request
    );

    await saveCorpus(result.corpus);

    return NextResponse.json({
      ok: true,
      corpus: result.corpus,
      addedDocument: result.addedDocument,
      addedChunksCount: result.addedChunksCount,
      addedConceptsCount: result.addedConceptsCount,
    });
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        { code: 'MISSING_API_KEY', error: err.message },
        { status: 400 }
      );
    }
    console.error('Ingestion failed:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to ingest study material.',
      },
      { status: 500 }
    );
  }
}
