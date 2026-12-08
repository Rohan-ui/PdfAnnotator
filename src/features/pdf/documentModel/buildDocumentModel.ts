import { Util, type PDFDocumentProxy } from 'pdfjs-dist';
import type {
  DocumentModel,
  PageMetrics,
  TextDirection,
  TextItem,
} from '../../../types/document';
import {
  orderPageItemsIntoReadingOrder,
  type OrderedPageItem,
  type RawPositionedTextItem,
} from './readingOrder';

const LIGATURE_MAP: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
};

const LIGATURE_RE = /[\uFB00-\uFB06]/g;
const STRIP_CHARS_RE = /[\u00AD\u200B\uFEFF]/g;
const NO_SPACE_BEFORE_RE = /^[,.;:!?%)\]}]/;
const NO_SPACE_AFTER_RE = /[(\[{"'/-]$/;

/**
 * Build the single canonical DocumentModel once per PDF from pdfjs getTextContent().
 * Both PageView and ReflowView MUST derive from this single model.
 */
export async function buildDocumentModel(
  pdfId: string,
  pdf: PDFDocumentProxy,
): Promise<DocumentModel> {
  const pageMetrics: PageMetrics[] = [];
  const orderedByPage: Array<{
    page: number;
    pageHeight: number;
    items: OrderedPageItem[];
  }> = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    pageMetrics.push({
      page: pageNum,
      width: viewport.width,
      height: viewport.height,
    });

    const textContent = await page.getTextContent();
    const rawItems: RawPositionedTextItem[] = [];

    for (const item of textContent.items) {
      if (!('str' in item)) {
        continue;
      }
      const tx = Util.transform(viewport.transform, item.transform);
      const fontHeight =
        item.height > 0 ? item.height : Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || 10;
      const x = tx[4] ?? 0;
      const baselineY = tx[5] ?? 0;
      const y = Math.max(0, baselineY - fontHeight);

      rawItems.push({
        str: item.str,
        dir: item.dir,
        x,
        y,
        w: Math.max(0, item.width),
        h: fontHeight,
        fontName: item.fontName,
      });
    }

    orderedByPage.push({
      page: pageNum,
      pageHeight: viewport.height,
      items: orderPageItemsIntoReadingOrder(rawItems, viewport.width),
    });
  }

  // Detect repeated page headers/footers across pages (>50% of pages at same y band).
  const headerFooterKeys = detectRepeatedHeaderFooterKeys(orderedByPage, pdf.numPages);

  // Normalize ONCE across all pages and build stable character offsets.
  const pages: TextItem[][] = [];
  const pageOffsets: number[] = [];
  const parts: string[] = [];
  let cursor = 0;
  let nonWhitespaceChars = 0;

  for (const pageGroup of orderedByPage) {
    pageOffsets.push(cursor);
    const pageItems: TextItem[] = [];

    for (let i = 0; i < pageGroup.items.length; i += 1) {
      const entry = pageGroup.items[i];
      let str = normalizeSegment(entry.raw.str);
      if (!str) {
        continue;
      }

      const nextEntry = pageGroup.items[i + 1];
      const nextNorm = nextEntry ? normalizeSegment(nextEntry.raw.str) : '';
      const isLineBreak =
        nextEntry &&
        (nextEntry.column !== entry.column ||
          nextEntry.raw.y - entry.raw.y > entry.raw.h * 0.5);

      const isHyphenJoin =
        Boolean(isLineBreak) &&
        str.length > 1 &&
        str.endsWith('-') &&
        /^[a-z]/.test(nextNorm);

      if (isHyphenJoin) {
        str = str.slice(0, -1);
      }

      if (parts.length > 0) {
        const prevStr = parts[parts.length - 1];
        const prevWasHyphenJoined = didJoinWithPrev(pageGroup.items, i);
        const needsSpace =
          !prevWasHyphenJoined &&
          prevStr !== ' ' &&
          !NO_SPACE_AFTER_RE.test(prevStr) &&
          !NO_SPACE_BEFORE_RE.test(str);

        if (needsSpace) {
          parts.push(' ');
          cursor += 1;
        }
      }

      const charStart = cursor;
      const charEnd = charStart + str.length;
      parts.push(str);
      cursor = charEnd;
      nonWhitespaceChars += str.replace(/\s+/g, '').length;

      const key = makeHeaderFooterKey(str, entry.raw.y, pageGroup.pageHeight);
      const isHeaderFooter = key !== null && headerFooterKeys.has(key);

      pageItems.push({
        page: pageGroup.page,
        itemIndex: pageItems.length,
        str,
        bbox: {
          x: entry.raw.x,
          y: entry.raw.y,
          w: entry.raw.w,
          h: entry.raw.h,
        },
        font: entry.raw.fontName,
        dir: toTextDirection(entry.raw.dir),
        charStart,
        charEnd,
        isHeaderFooter,
      });
    }

    pages.push(pageItems);
  }

  const isScanned = pdf.numPages > 0 && nonWhitespaceChars < 20;

  return {
    pdfId,
    numPages: pdf.numPages,
    pages,
    fullText: parts.join(''),
    pageOffsets,
    pageMetrics,
    isScanned,
  };
}

function normalizeSegment(raw: string): string {
  return raw
    .replace(STRIP_CHARS_RE, '')
    .replace(LIGATURE_RE, (ch) => LIGATURE_MAP[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim();
}

function didJoinWithPrev(items: OrderedPageItem[], idx: number): boolean {
  if (idx <= 0) {
    return false;
  }
  const prev = items[idx - 1];
  const curr = items[idx];
  const prevNorm = normalizeSegment(prev.raw.str);
  const currNorm = normalizeSegment(curr.raw.str);
  const isLineBreak =
    curr.column !== prev.column ||
    curr.raw.y - prev.raw.y > prev.raw.h * 0.5;
  return (
    isLineBreak &&
    prevNorm.length > 1 &&
    prevNorm.endsWith('-') &&
    /^[a-z]/.test(currNorm)
  );
}

function makeHeaderFooterKey(
  normalizedStr: string,
  y: number,
  pageHeight: number,
): string | null {
  if (pageHeight <= 0) {
    return null;
  }
  const inHeaderBand = y <= pageHeight * 0.1;
  const inFooterBand = y >= pageHeight * 0.88;
  if (!inHeaderBand && !inFooterBand) {
    return null;
  }
  // Ignore pure page numbers when matching exact strings across pages,
  // or normalize digits to '#' so "Page 1" / "Page 2" also group together.
  const template = normalizedStr.replace(/\d+/g, '#');
  const yBucket = Math.round(y / 8);
  return `${inHeaderBand ? 'H' : 'F'}:${yBucket}:${template}`;
}

function detectRepeatedHeaderFooterKeys(
  orderedByPage: Array<{
    page: number;
    pageHeight: number;
    items: OrderedPageItem[];
  }>,
  numPages: number,
): Set<string> {
  const repeated = new Set<string>();
  if (numPages < 3) {
    return repeated;
  }

  const pageCounts = new Map<string, Set<number>>();
  for (const pageGroup of orderedByPage) {
    for (const entry of pageGroup.items) {
      const norm = normalizeSegment(entry.raw.str);
      if (!norm) {
        continue;
      }
      const key = makeHeaderFooterKey(norm, entry.raw.y, pageGroup.pageHeight);
      if (!key) {
        continue;
      }
      const set = pageCounts.get(key) ?? new Set<number>();
      set.add(pageGroup.page);
      pageCounts.set(key, set);
    }
  }

  for (const [key, pagesSet] of pageCounts.entries()) {
    if (pagesSet.size > numPages * 0.5) {
      repeated.add(key);
    }
  }
  return repeated;
}

function toTextDirection(dir: string): TextDirection {
  if (dir === 'rtl' || dir === 'ttb' || dir === 'btt') {
    return dir;
  }
  return 'ltr';
}
