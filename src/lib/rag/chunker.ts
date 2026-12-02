import { tokenizeForBm25 } from './bm25';
import type { StudyChunk } from '../types';

export interface PageSectionInput {
  text: string;
  pageNumber?: number;
}

export interface ChunkingOptions {
  targetWords?: number;
  maxWords?: number;
  overlapWords?: number;
}

interface RawSegment {
  sectionPath: string;
  pageNumber?: number;
  text: string;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function splitIntoSentences(text: string): string[] {
  // Split on sentence boundaries while keeping abbreviations/decimals mostly intact
  const parts = text
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(\["'`])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text.trim()];
}

function takeTrailingOverlap(text: string, overlapWords: number): string {
  if (overlapWords <= 0) return '';
  const sentences = splitIntoSentences(text);
  const picked: string[] = [];
  let words = 0;
  for (let i = sentences.length - 1; i >= 0; i--) {
    const s = sentences[i];
    const w = countWords(s);
    if (picked.length > 0 && words + w > overlapWords * 1.4) break;
    picked.unshift(s);
    words += w;
    if (words >= overlapWords) break;
  }
  return picked.join(' ').trim();
}

/**
 * Extracts hierarchical section-aware segments from Markdown or plain text.
 * Preserves heading breadcrumbs (e.g. "Module 2 > Raft > Leader Election").
 */
function parseStructuredSegments(
  pages: PageSectionInput[],
  docTitle: string
): RawSegment[] {
  const segments: RawSegment[] = [];
  const headingStack: Array<{ level: number; title: string }> = [];

  const getPath = () =>
    headingStack.length > 0
      ? headingStack.map((h) => h.title).join(' > ')
      : docTitle;

  for (const page of pages) {
    const lines = page.text.replace(/\r\n/g, '\n').split('\n');
    let buffer: string[] = [];

    const flushBuffer = () => {
      const content = buffer.join('\n').trim();
      if (content.length > 0) {
        segments.push({
          sectionPath: getPath(),
          pageNumber: page.pageNumber,
          text: content,
        });
      }
      buffer = [];
    };

    for (const line of lines) {
      const mdHeading = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
      if (mdHeading) {
        flushBuffer();
        const level = mdHeading[1].length;
        const title = mdHeading[2].trim();
        while (
          headingStack.length > 0 &&
          headingStack[headingStack.length - 1].level >= level
        ) {
          headingStack.pop();
        }
        headingStack.push({ level, title });
        continue;
      }

      // Detect numbered/uppercase standalone section headings in plain text/PDFs
      const trimmed = line.trim();
      const looksLikePlainHeading =
        trimmed.length >= 4 &&
        trimmed.length <= 80 &&
        !trimmed.endsWith('.') &&
        !trimmed.endsWith(',') &&
        (/^(?:\d+(?:\.\d+)*\.?\s+[A-Z][A-Za-z0-9\s:–—-]+)$/.test(trimmed) ||
          (/^[A-Z][A-Z0-9\s:–—-]{3,}$/.test(trimmed) && /[A-Z]{2,}/.test(trimmed)));

      if (looksLikePlainHeading && buffer.length === 0) {
        while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= 2) {
          headingStack.pop();
        }
        headingStack.push({ level: 2, title: trimmed });
        continue;
      }

      if (trimmed === '') {
        flushBuffer();
      } else {
        buffer.push(line);
      }
    }
    flushBuffer();
  }

  return segments;
}

/**
 * Structure-aware hierarchical chunker:
 * 1. Groups paragraphs within the same section up to targetWords.
 * 2. Splits oversized paragraphs on sentence boundaries.
 * 3. Carries sentence-aligned overlap within the same section.
 * 4. Prepends section breadcrumb metadata to contextualText for indexing.
 */
export function chunkDocumentPages(
  docId: string,
  docTitle: string,
  pages: PageSectionInput[],
  options: ChunkingOptions = {}
): Omit<StudyChunk, 'embedding'>[] {
  const targetWords = options.targetWords ?? 210;
  const maxWords = options.maxWords ?? 300;
  const overlapWords = options.overlapWords ?? 40;

  const segments = parseStructuredSegments(pages, docTitle);
  const chunks: Omit<StudyChunk, 'embedding'>[] = [];

  let currentText = '';
  let currentSection = segments[0]?.sectionPath ?? docTitle;
  let currentPage = segments[0]?.pageNumber;

  const pushChunk = (rawText: string, sectionPath: string, pageNumber?: number) => {
    const cleaned = rawText.replace(/\n{3,}/g, '\n\n').trim();
    if (!cleaned || countWords(cleaned) < 8) return;

    const chunkIndex = chunks.length;
    const pageLabel = pageNumber ? ` | Page ${pageNumber}` : '';
    const contextualText = `[Document: ${docTitle} | Section: ${sectionPath}${pageLabel}]\n${cleaned}`;

    chunks.push({
      id: `${docId}#c${chunkIndex}`,
      docId,
      docTitle,
      chunkIndex,
      sectionPath,
      pageNumber,
      rawText: cleaned,
      contextualText,
      wordCount: countWords(cleaned),
      tokens: tokenizeForBm25(`${sectionPath} ${cleaned}`),
    });
  };

  for (const seg of segments) {
    // If section changed, flush accumulated text without cross-section bleed
    if (seg.sectionPath !== currentSection && currentText.trim()) {
      pushChunk(currentText, currentSection, currentPage);
      currentText = '';
    }
    currentSection = seg.sectionPath;
    if (currentPage === undefined || currentText === '') {
      currentPage = seg.pageNumber;
    }

    const segWords = countWords(seg.text);

    // If a single paragraph exceeds maxWords, split by sentences first
    if (segWords > maxWords) {
      if (currentText.trim()) {
        pushChunk(currentText, currentSection, currentPage);
        currentText = takeTrailingOverlap(currentText, overlapWords);
      }

      const sentences = splitIntoSentences(seg.text);
      let sentenceBuf = currentText;
      for (const sentence of sentences) {
        const candidate = sentenceBuf ? `${sentenceBuf} ${sentence}` : sentence;
        if (countWords(candidate) > maxWords && sentenceBuf.trim()) {
          pushChunk(sentenceBuf, currentSection, seg.pageNumber);
          const overlap = takeTrailingOverlap(sentenceBuf, overlapWords);
          sentenceBuf = overlap ? `${overlap} ${sentence}` : sentence;
        } else {
          sentenceBuf = candidate;
        }
      }
      currentText = sentenceBuf;
      currentPage = seg.pageNumber;
      continue;
    }

    const combined = currentText ? `${currentText}\n\n${seg.text}` : seg.text;
    if (countWords(combined) > targetWords && currentText.trim()) {
      pushChunk(currentText, currentSection, currentPage);
      const overlap = takeTrailingOverlap(currentText, overlapWords);
      currentText = overlap ? `${overlap}\n\n${seg.text}` : seg.text;
      currentPage = seg.pageNumber;
    } else {
      currentText = combined;
      if (currentPage === undefined) currentPage = seg.pageNumber;
    }
  }

  if (currentText.trim()) {
    pushChunk(currentText, currentSection, currentPage);
  }

  // Edge case: very short document (< 8 words in single chunk)
  if (chunks.length === 0 && segments.length > 0) {
    const joined = segments.map((s) => s.text).join('\n\n').trim();
    if (joined) {
      chunks.push({
        id: `${docId}#c0`,
        docId,
        docTitle,
        chunkIndex: 0,
        sectionPath: segments[0].sectionPath,
        pageNumber: segments[0].pageNumber,
        rawText: joined,
        contextualText: `[Document: ${docTitle} | Section: ${segments[0].sectionPath}]\n${joined}`,
        wordCount: countWords(joined),
        tokens: tokenizeForBm25(joined),
      });
    }
  }

  return chunks;
}
