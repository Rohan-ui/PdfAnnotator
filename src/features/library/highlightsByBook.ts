import type { CachedSidecarRecord } from '../../lib/idb.ts';
import type { Annotation } from '../../types/annotation.ts';
import type { DriveFile } from '../drive/types.ts';

export interface CachedHighlightItem {
  pdfFileId: string;
  bookName: string;
  file?: DriveFile;
  authorLabel: string;
  annotation: Annotation;
}

export interface BookHighlightFilter {
  pdfFileId: string;
  bookName: string;
  count: number;
}

export interface BookHighlightGroup {
  pdfFileId: string;
  bookName: string;
  file?: DriveFile;
  latestUpdatedAt: string;
  items: CachedHighlightItem[];
}

export interface GroupedHighlightsResult {
  totalCount: number;
  bookFilters: BookHighlightFilter[];
  groups: BookHighlightGroup[];
  activeBookId: string | null;
}

function cleanBookTitle(name: string): string {
  return name.replace(/\.pdf$/i, '') || name;
}

function annotationTimestamp(ann: Annotation): string {
  return ann.updatedAt || ann.createdAt || '';
}

/**
 * Group cached annotations by book, filter by search query and optional book ID,
 * and sort items within each book by page number ascending.
 */
export function groupHighlightsByBook(
  cachedSidecars: CachedSidecarRecord[],
  bookById: Map<string, DriveFile>,
  query: string,
  selectedBookId: string | null,
): GroupedHighlightsResult {
  const normalizedQuery = query.trim().toLowerCase();
  const seenKeys = new Set<string>();
  const groupMap = new Map<string, BookHighlightGroup>();
  let totalCount = 0;

  for (const rec of cachedSidecars) {
    if (!rec.payload || !Array.isArray(rec.payload.annotations)) {
      continue;
    }
    const file = bookById.get(rec.pdfFileId);
    const bookName = file ? cleanBookTitle(file.name) : rec.pdfFileId;
    const authorLabel =
      rec.payload.authorName || rec.payload.authorEmail || 'Reader';

    for (const ann of rec.payload.annotations) {
      const dedupeKey = `${rec.pdfFileId}:${ann.id}`;
      if (seenKeys.has(dedupeKey)) {
        continue;
      }
      seenKeys.add(dedupeKey);

      if (normalizedQuery) {
        const matches =
          bookName.toLowerCase().includes(normalizedQuery) ||
          ann.textAnchor.quote.toLowerCase().includes(normalizedQuery) ||
          (ann.comment ?? '').toLowerCase().includes(normalizedQuery) ||
          authorLabel.toLowerCase().includes(normalizedQuery);
        if (!matches) {
          continue;
        }
      }

      totalCount += 1;
      const item: CachedHighlightItem = {
        pdfFileId: rec.pdfFileId,
        bookName,
        file,
        authorLabel,
        annotation: ann,
      };
      const ts = annotationTimestamp(ann);
      const existing = groupMap.get(rec.pdfFileId);
      if (existing) {
        existing.items.push(item);
        if (ts > existing.latestUpdatedAt) {
          existing.latestUpdatedAt = ts;
        }
      } else {
        groupMap.set(rec.pdfFileId, {
          pdfFileId: rec.pdfFileId,
          bookName,
          file,
          latestUpdatedAt: ts,
          items: [item],
        });
      }
    }
  }

  const allGroups = Array.from(groupMap.values());
  for (const group of allGroups) {
    group.items.sort(
      (a, b) =>
        a.annotation.textAnchor.page - b.annotation.textAnchor.page ||
        (a.annotation.createdAt || '').localeCompare(
          b.annotation.createdAt || '',
        ),
    );
  }

  allGroups.sort(
    (a, b) =>
      b.latestUpdatedAt.localeCompare(a.latestUpdatedAt) ||
      a.bookName.localeCompare(b.bookName),
  );

  const bookFilters: BookHighlightFilter[] = allGroups.map((g) => ({
    pdfFileId: g.pdfFileId,
    bookName: g.bookName,
    count: g.items.length,
  }));

  const activeBookId =
    selectedBookId && groupMap.has(selectedBookId) ? selectedBookId : null;

  const groups = activeBookId
    ? allGroups.filter((g) => g.pdfFileId === activeBookId)
    : allGroups;

  return {
    totalCount,
    bookFilters,
    groups,
    activeBookId,
  };
}

