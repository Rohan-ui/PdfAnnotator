import { Util, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import type { Rect } from '../../../types/annotation';
import { mergeLineRects, normalizeSelectionText } from '../anchors/textAnchorToRects';

interface SearchTextSpan {
  charStart: number;
  charEnd: number;
  str: string;
  bbox: Rect;
}

interface PageSearchIndex {
  page: number;
  text: string;
  lowerText: string;
  spans: SearchTextSpan[];
}

export interface PdfSearchHit {
  id: string;
  page: number;
  snippet: string;
  matchStartInSnippet: number;
  matchLength: number;
  rects: Rect[];
}

const LIGATURE_RE = /[\uFB00-\uFB06]/g;
const STRIP_INVISIBLE_RE = /[\u00AD\u200B\uFEFF]/g;
const LIGATURE_MAP: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
};

const pageCache = new WeakMap<PDFDocumentProxy, Map<number, PageSearchIndex>>();

function normalizeRawChunk(raw: string): string {
  return raw
    .replace(STRIP_INVISIBLE_RE, '')
    .replace(LIGATURE_RE, (ch) => LIGATURE_MAP[ch] ?? ch);
}

async function getPageSearchIndex(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
): Promise<PageSearchIndex> {
  let docMap = pageCache.get(pdfDoc);
  if (!docMap) {
    docMap = new Map();
    pageCache.set(pdfDoc, docMap);
  }
  const existing = docMap.get(pageNumber);
  if (existing) {
    return existing;
  }

  const page: PDFPageProxy = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const parts: string[] = [];
  const spans: SearchTextSpan[] = [];
  let cursor = 0;

  let prev: {
    x: number;
    y: number;
    w: number;
    h: number;
    hasEOL: boolean;
    endsWithSpace: boolean;
    rawStr: string;
  } | null = null;

  for (const item of textContent.items) {
    if (!('str' in item)) {
      continue;
    }
    const clean = normalizeRawChunk(item.str);
    const hadLeadingSpace = /^\s/.test(clean);
    const hadTrailingSpace = /\s$/.test(clean);
    const trimmed = clean.replace(/\s+/g, ' ').trim();

    if (!trimmed) {
      if (prev) {
        if (clean.length > 0) {
          prev.endsWithSpace = true;
        }
        if (item.hasEOL) {
          prev.hasEOL = true;
        }
      }
      continue;
    }

    const tx = Util.transform(viewport.transform, item.transform);
    const fontHeight =
      item.height > 0 ? item.height : Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || 10;
    const x = tx[4] ?? 0;
    const baselineY = tx[5] ?? 0;
    const y = Math.max(0, baselineY - fontHeight);
    const w = Math.max(0, item.width);

    const isHyphenWrap = Boolean(
      prev &&
        prev.hasEOL &&
        prev.rawStr.endsWith('-') &&
        prev.rawStr.length > 1 &&
        !/--$/.test(prev.rawStr) &&
        /^[a-z]/.test(trimmed),
    );

    if (isHyphenWrap && parts.length > 0 && spans.length > 0) {
      const lastPart = parts[parts.length - 1];
      if (lastPart.endsWith('-')) {
        parts[parts.length - 1] = lastPart.slice(0, -1);
        const lastSpan = spans[spans.length - 1];
        lastSpan.str = lastSpan.str.slice(0, -1);
        lastSpan.charEnd -= 1;
        cursor -= 1;
      }
    } else if (prev) {
      const lineBreak =
        prev.hasEOL ||
        Math.abs(y - prev.y) > Math.max(prev.h, fontHeight) * 0.55;
      const gap = x - (prev.x + prev.w);
      const needsSpace =
        lineBreak ||
        prev.endsWithSpace ||
        hadLeadingSpace ||
        gap > fontHeight * 0.22;

      if (needsSpace && parts[parts.length - 1] !== ' ') {
        parts.push(' ');
        cursor += 1;
      }
    }

    const charStart = cursor;
    const charEnd = charStart + trimmed.length;
    parts.push(trimmed);
    spans.push({
      charStart,
      charEnd,
      str: trimmed,
      bbox: { x, y, w, h: fontHeight },
    });
    cursor = charEnd;

    prev = {
      x,
      y,
      w,
      h: fontHeight,
      hasEOL: Boolean(item.hasEOL),
      endsWithSpace: hadTrailingSpace,
      rawStr: trimmed,
    };
  }

  const text = parts.join('');
  const index: PageSearchIndex = {
    page: pageNumber,
    text,
    lowerText: text.toLowerCase(),
    spans,
  };
  docMap.set(pageNumber, index);
  return index;
}

function resolveSpanRects(
  spans: SearchTextSpan[],
  matchStart: number,
  matchEnd: number,
): Rect[] {
  const rects: Rect[] = [];
  for (const span of spans) {
    if (span.charEnd <= matchStart) {
      continue;
    }
    if (span.charStart >= matchEnd) {
      break;
    }
    if (span.str.length === 0 || span.bbox.w <= 0) {
      continue;
    }
    const overlapStart = Math.max(matchStart, span.charStart) - span.charStart;
    const overlapEnd = Math.min(matchEnd, span.charEnd) - span.charStart;
    const startRatio = overlapStart / span.str.length;
    const endRatio = overlapEnd / span.str.length;
    rects.push({
      x: span.bbox.x + span.bbox.w * startRatio,
      y: span.bbox.y,
      w: Math.max(2, span.bbox.w * (endRatio - startRatio)),
      h: span.bbox.h,
    });
  }
  return mergeLineRects(rects);
}

/**
 * Search directly across pdfDoc pages in PDF content order (independent of Reflow),
 * streaming progressive matches page-by-page without blocking the UI.
 */
export async function searchPdfDocument(params: {
  pdfDoc: PDFDocumentProxy;
  query: string;
  signal: AbortSignal;
  maxHits?: number;
  onProgress: (state: {
    hits: PdfSearchHit[];
    scannedPages: number;
    totalPages: number;
    totalChars: number;
  }) => void;
}): Promise<void> {
  const { pdfDoc, query, signal, maxHits = 200, onProgress } = params;
  const normalized = normalizeSelectionText(query).toLowerCase();
  if (!normalized) {
    onProgress({
      hits: [],
      scannedPages: 0,
      totalPages: pdfDoc.numPages,
      totalChars: 0,
    });
    return;
  }

  const hits: PdfSearchHit[] = [];
  let totalChars = 0;
  const batchSize = 10;

  for (let start = 1; start <= pdfDoc.numPages; start += batchSize) {
    if (signal.aborted) {
      return;
    }
    const end = Math.min(pdfDoc.numPages, start + batchSize - 1);
    const pageNums = Array.from(
      { length: end - start + 1 },
      (_, idx) => start + idx,
    );
    const indices = await Promise.all(
      pageNums.map((pageNum) => getPageSearchIndex(pdfDoc, pageNum)),
    );
    if (signal.aborted) {
      return;
    }

    for (const pageIndex of indices) {
      totalChars += pageIndex.text.length;
      if (hits.length >= maxHits) {
        continue;
      }

      let pos = pageIndex.lowerText.indexOf(normalized);
      let matchIdx = 0;
      while (pos !== -1 && hits.length < maxHits) {
        const matchEnd = pos + normalized.length;
        const snippetStart = Math.max(0, pos - 32);
        const snippetEnd = Math.min(pageIndex.text.length, matchEnd + 52);
        const prefixEllipsis = snippetStart > 0 ? '…' : '';
        const suffixEllipsis = snippetEnd < pageIndex.text.length ? '…' : '';
        const rawSlice = pageIndex.text.slice(snippetStart, snippetEnd);
        const snippet = `${prefixEllipsis}${rawSlice}${suffixEllipsis}`;

        hits.push({
          id: `${pageIndex.page}-${pos}-${matchIdx}`,
          page: pageIndex.page,
          snippet,
          matchStartInSnippet: prefixEllipsis.length + (pos - snippetStart),
          matchLength: normalized.length,
          rects: resolveSpanRects(pageIndex.spans, pos, matchEnd),
        });
        matchIdx += 1;
        pos = pageIndex.lowerText.indexOf(normalized, matchEnd);
      }
    }

    onProgress({
      hits: [...hits],
      scannedPages: end,
      totalPages: pdfDoc.numPages,
      totalChars,
    });

    if (hits.length >= maxHits) {
      return;
    }
  }
}

