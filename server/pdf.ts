import crypto from 'crypto';
import type { CitationItem, DocumentChunkRecord, DocumentRecord } from './types';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface TextExtractionResult {
  pages: ExtractedPage[];
  totalPages: number;
  wordCount: number;
  needsOcr: boolean;
}

export async function extractPdfPages(buffer: Buffer): Promise<TextExtractionResult> {
  // Use pdfjs-dist legacy ESM build which runs cleanly in Node.js without native binaries.
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pages: ExtractedPage[] = [];
    let totalChars = 0;
    let totalWords = 0;

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const items = textContent.items as Array<{
        str?: string;
        hasEOL?: boolean;
        transform?: number[];
      }>;

      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of items) {
        const str = item.str ?? '';
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine = currentLine && str ? `${currentLine} ${str}` : currentLine + str;
        }
        if (item.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = '';
          lastY = null;
        } else if (y !== null) {
          lastY = y;
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());

      const cleaned = lines
        .join('\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();

      totalChars += cleaned.length;
      if (cleaned) {
        totalWords += cleaned.split(/\s+/).filter(Boolean).length;
        pages.push({ pageNumber: pageNum, text: cleaned });
      }
    }

    const avgCharsPerPage = pdfDoc.numPages > 0 ? totalChars / pdfDoc.numPages : 0;
    const needsOcr = totalChars < 80 || avgCharsPerPage < 30;

    return {
      pages,
      totalPages: pdfDoc.numPages,
      wordCount: totalWords,
      needsOcr,
    };
  } finally {
    await loadingTask.destroy();
  }
}

export function extractPlainTextPages(buffer: Buffer): TextExtractionResult {
  const text = buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { pages: [], totalPages: 1, wordCount: 0, needsOcr: false };
  }
  // Paginate plain text / markdown roughly every ~2,200 chars on paragraph boundaries
  const paragraphs = text.split(/\n{2,}/);
  const pages: ExtractedPage[] = [];
  let bucket = '';
  let pageNum = 1;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (bucket.length + trimmed.length > 2200 && bucket.length > 300) {
      pages.push({ pageNumber: pageNum++, text: bucket.trim() });
      bucket = trimmed;
    } else {
      bucket = bucket ? `${bucket}\n\n${trimmed}` : trimmed;
    }
  }
  if (bucket.trim()) {
    pages.push({ pageNumber: pageNum, text: bucket.trim() });
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return {
    pages,
    totalPages: Math.max(1, pages.length),
    wordCount,
    needsOcr: false,
  };
}

export function chunkPages(
  pages: ExtractedPage[],
  documentId: string,
  userId: string,
  maxChars = 1100,
  overlapChars = 180
): Omit<DocumentChunkRecord, 'embedding'>[] {
  const chunks: Omit<DocumentChunkRecord, 'embedding'>[] = [];
  let globalIndex = 0;

  for (const page of pages) {
    const normalized = page.text.replace(/\n{3,}/g, '\n\n').trim();
    if (!normalized) continue;

    if (normalized.length <= maxChars) {
      chunks.push({
        id: crypto.randomUUID(),
        documentId,
        userId,
        pageNumber: page.pageNumber,
        chunkIndex: globalIndex++,
        content: normalized,
        wordCount: normalized.split(/\s+/).filter(Boolean).length,
      });
      continue;
    }

    let cursor = 0;
    while (cursor < normalized.length) {
      let end = Math.min(cursor + maxChars, normalized.length);
      if (end < normalized.length) {
        // Prefer breaking at paragraph, sentence, or whitespace boundary
        const paraBreak = normalized.lastIndexOf('\n\n', end);
        const sentenceBreak = normalized.lastIndexOf('. ', end);
        const lineBreak = normalized.lastIndexOf('\n', end);
        const spaceBreak = normalized.lastIndexOf(' ', end);
        const minAcceptable = cursor + Math.floor(maxChars * 0.45);
        if (paraBreak > minAcceptable) end = paraBreak + 2;
        else if (sentenceBreak > minAcceptable) end = sentenceBreak + 2;
        else if (lineBreak > minAcceptable) end = lineBreak + 1;
        else if (spaceBreak > minAcceptable) end = spaceBreak + 1;
      }

      const slice = normalized.slice(cursor, end).trim();
      if (slice.length > 20) {
        chunks.push({
          id: crypto.randomUUID(),
          documentId,
          userId,
          pageNumber: page.pageNumber,
          chunkIndex: globalIndex++,
          content: slice,
          wordCount: slice.split(/\s+/).filter(Boolean).length,
        });
      }

      if (end >= normalized.length) break;
      cursor = Math.max(end - overlapChars, cursor + 1);
    }
  }

  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new',
  'now', 'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say',
  'she', 'too', 'use', 'what', 'when', 'where', 'which', 'while', 'with', 'this',
  'that', 'from', 'have', 'been', 'will', 'would', 'could', 'should', 'about',
  'into', 'over', 'after', 'before', 'does', 'more', 'some', 'such', 'than',
  'then', 'them', 'they', 'their', 'there', 'these', 'those', 'very', 'tell',
  'explain', 'describe', 'give', 'list', 'document', 'documents', 'file', 'pdf',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%$€£.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function retrieveHybridCitations(params: {
  query: string;
  queryEmbedding: number[];
  chunks: DocumentChunkRecord[];
  documentsById: Map<string, DocumentRecord>;
  topK?: number;
}): CitationItem[] {
  const topK = params.topK ?? 7;
  const queryTerms = Array.from(new Set(tokenize(params.query)));

  const scored = params.chunks
    .map((chunk) => {
      const doc = params.documentsById.get(chunk.documentId);
      if (!doc) return null;

      const vectorScore = Math.max(0, cosineSimilarity(params.queryEmbedding, chunk.embedding));

      let lexicalScore = 0;
      if (queryTerms.length > 0) {
        const lower = chunk.content.toLowerCase();
        let hits = 0;
        let bonus = 0;
        for (const term of queryTerms) {
          if (lower.includes(term)) {
            hits += 1;
            const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');
            const matches = lower.match(regex)?.length || 1;
            bonus += Math.min(matches - 1, 3) * 0.08;
          }
        }
        lexicalScore = Math.min(1, hits / queryTerms.length + bonus * 0.25);
      }

      const combinedScore = vectorScore * 0.72 + lexicalScore * 0.28;
      return {
        chunk,
        doc,
        vectorScore,
        lexicalScore,
        combinedScore,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.combinedScore - a.combinedScore);

  // Diversify slightly so a single document doesn't completely crowd out others when multi-doc querying
  const selected = scored.slice(0, topK);

  return selected.map((item, idx) => ({
    sourceId: `S${idx + 1}`,
    documentId: item.doc.id,
    documentName: item.doc.originalName,
    pageNumber: item.chunk.pageNumber,
    chunkId: item.chunk.id,
    excerpt: item.chunk.content,
    vectorScore: Number(item.vectorScore.toFixed(4)),
    lexicalScore: Number(item.lexicalScore.toFixed(4)),
    combinedScore: Number(item.combinedScore.toFixed(4)),
  }));
}

export function isValidPdfBuffer(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}
