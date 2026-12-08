import type { Rect, TextAnchor } from '../../../types/annotation';
import type { DocumentModel, TextItem } from '../../../types/document';

const CONTEXT_LENGTH = 32;

const LIGATURE_MAP: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
};

export function normalizeSelectionText(raw: string): string {
  return raw
    .replace(/[\u00AD\u200B\uFEFF]/g, '')
    .replace(/[\uFB00-\uFB06]/g, (ch) => LIGATURE_MAP[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim();
}

export function createAnchorFromOffsets(
  model: DocumentModel,
  charStart: number,
  charEnd: number,
): { textAnchor: TextAnchor; rects: Rect[] } | null {
  const clampedStart = Math.max(0, Math.min(charStart, model.fullText.length));
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(charEnd, model.fullText.length),
  );
  if (clampedEnd <= clampedStart) {
    return null;
  }

  const firstItem = findFirstOverlappingItem(model, clampedStart, clampedEnd);
  if (!firstItem) {
    return null;
  }

  const quote = model.fullText.slice(clampedStart, clampedEnd);
  const prefix = model.fullText.slice(
    Math.max(0, clampedStart - CONTEXT_LENGTH),
    clampedStart,
  );
  const suffix = model.fullText.slice(
    clampedEnd,
    Math.min(model.fullText.length, clampedEnd + CONTEXT_LENGTH),
  );

  const textAnchor: TextAnchor = {
    page: firstItem.page,
    itemIndex: firstItem.itemIndex,
    charStart: clampedStart,
    charEnd: clampedEnd,
    quote,
    prefix,
    suffix,
  };

  return {
    textAnchor,
    rects: textAnchorToRects(model, textAnchor),
  };
}

export function resolvePageQuoteToAnchor(
  model: DocumentModel,
  page: number,
  rawQuote: string,
  rawPrefix = '',
  rawSuffix = '',
): { textAnchor: TextAnchor; rects: Rect[] } | null {
  const quote = normalizeSelectionText(rawQuote);
  if (!quote) {
    return null;
  }

  const pageItems = model.pages[page - 1];
  if (!pageItems || pageItems.length === 0) {
    return null;
  }

  const pageStart = pageItems[0].charStart;
  const pageEnd = pageItems[pageItems.length - 1].charEnd;
  const pageText = model.fullText.slice(pageStart, pageEnd);

  const candidates: number[] = [];
  let searchFrom = 0;
  while (searchFrom <= pageText.length) {
    const found = pageText.indexOf(quote, searchFrom);
    if (found === -1) {
      break;
    }
    candidates.push(pageStart + found);
    searchFrom = found + 1;
  }

  if (candidates.length === 0) {
    const loose = findLooseMatchOffset(pageText, quote);
    if (!loose) {
      return null;
    }
    return createAnchorFromOffsets(
      model,
      pageStart + loose.start,
      pageStart + loose.end,
    );
  }

  let bestStart = candidates[0];
  if (candidates.length > 1) {
    const normPrefix = normalizeSelectionText(rawPrefix);
    const normSuffix = normalizeSelectionText(rawSuffix);
    let bestScore = -1;

    for (const candidateStart of candidates) {
      const candidateEnd = candidateStart + quote.length;
      const docPrefix = model.fullText.slice(
        Math.max(0, candidateStart - CONTEXT_LENGTH),
        candidateStart,
      );
      const docSuffix = model.fullText.slice(
        candidateEnd,
        Math.min(model.fullText.length, candidateEnd + CONTEXT_LENGTH),
      );
      const score =
        suffixOverlapScore(docPrefix, normPrefix) +
        prefixOverlapScore(docSuffix, normSuffix);
      if (score > bestScore) {
        bestScore = score;
        bestStart = candidateStart;
      }
    }
  }

  return createAnchorFromOffsets(model, bestStart, bestStart + quote.length);
}

export function resolveAnchorOffsets(
  model: DocumentModel,
  anchor: TextAnchor,
): { start: number; end: number } | null {
  if (
    anchor.charStart >= 0 &&
    anchor.charEnd <= model.fullText.length &&
    model.fullText.slice(anchor.charStart, anchor.charEnd) === anchor.quote
  ) {
    return { start: anchor.charStart, end: anchor.charEnd };
  }

  const fallback = resolvePageQuoteToAnchor(
    model,
    anchor.page,
    anchor.quote,
    anchor.prefix,
    anchor.suffix,
  );
  if (!fallback) {
    return null;
  }
  return {
    start: fallback.textAnchor.charStart,
    end: fallback.textAnchor.charEnd,
  };
}

/**
 * Recompute page-space Rects from a canonical TextAnchor using DocumentModel.
 */
export function textAnchorToRects(
  model: DocumentModel,
  anchor: TextAnchor,
): Rect[] {
  const range = resolveAnchorOffsets(model, anchor);
  if (!range) {
    return [];
  }

  const pageItems = model.pages[anchor.page - 1] ?? [];
  const rects: Rect[] = [];

  for (const item of pageItems) {
    if (item.charEnd <= range.start || item.charStart >= range.end) {
      continue;
    }
    if (item.str.length === 0) {
      continue;
    }

    const overlapStart = Math.max(range.start, item.charStart) - item.charStart;
    const overlapEnd = Math.min(range.end, item.charEnd) - item.charStart;
    const startRatio = overlapStart / item.str.length;
    const endRatio = overlapEnd / item.str.length;

    const x = item.bbox.x + item.bbox.w * startRatio;
    const w = Math.max(2, item.bbox.w * (endRatio - startRatio));

    rects.push({
      x,
      y: item.bbox.y,
      w,
      h: item.bbox.h,
    });
  }

  return mergeLineRects(rects);
}

function findFirstOverlappingItem(
  model: DocumentModel,
  charStart: number,
  charEnd: number,
): TextItem | null {
  for (const pageItems of model.pages) {
    for (const item of pageItems) {
      if (item.charEnd > charStart && item.charStart < charEnd) {
        return item;
      }
    }
  }
  return null;
}

export function mergeLineRects(rects: Rect[]): Rect[] {
  if (rects.length <= 1) {
    return rects;
  }
  const merged: Rect[] = [{ ...rects[0] }];
  for (let i = 1; i < rects.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = rects[i];
    const sameLine = Math.abs(prev.y - curr.y) <= Math.max(prev.h, curr.h) * 0.45;
    const closeHorizontally = curr.x <= prev.x + prev.w + 6;
    if (sameLine && closeHorizontally) {
      const right = Math.max(prev.x + prev.w, curr.x + curr.w);
      const top = Math.min(prev.y, curr.y);
      const bottom = Math.max(prev.y + prev.h, curr.y + curr.h);
      prev.x = Math.min(prev.x, curr.x);
      prev.y = top;
      prev.w = right - prev.x;
      prev.h = bottom - top;
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function suffixOverlapScore(a: string, b: string): number {
  let score = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 1; i <= len; i += 1) {
    if (a[a.length - i] === b[b.length - i]) {
      score += 1;
    } else {
      break;
    }
  }
  return score;
}

function prefixOverlapScore(a: string, b: string): number {
  let score = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] === b[i]) {
      score += 1;
    } else {
      break;
    }
  }
  return score;
}

function findCompactMatch(
  haystack: string,
  needle: string,
  stripCharRe: RegExp,
): { start: number; end: number } | null {
  let compactNeedle = '';
  for (let i = 0; i < needle.length; i += 1) {
    if (!stripCharRe.test(needle[i])) {
      compactNeedle += needle[i];
    }
  }
  if (!compactNeedle) {
    return null;
  }

  const map: number[] = [];
  let compactHaystack = '';
  for (let i = 0; i < haystack.length; i += 1) {
    if (!stripCharRe.test(haystack[i])) {
      compactHaystack += haystack[i];
      map.push(i);
    }
  }

  const idx = compactHaystack.indexOf(compactNeedle);
  if (idx === -1) {
    return null;
  }
  return {
    start: map[idx],
    end: map[idx + compactNeedle.length - 1] + 1,
  };
}

function findLooseMatchOffset(
  haystack: string,
  needle: string,
): { start: number; end: number } | null {
  return (
    findCompactMatch(haystack, needle, /\s/) ??
    findCompactMatch(haystack, needle, /[\s\-\u2010]/)
  );
}

