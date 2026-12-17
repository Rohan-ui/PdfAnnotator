import test from 'node:test';
import assert from 'node:assert/strict';
import { groupHighlightsByBook } from '../src/features/library/highlightsByBook.ts';
import type { DriveFile } from '../src/features/drive/types.ts';
import type { CachedSidecarRecord } from '../src/lib/idb.ts';
import type { Annotation } from '../src/types/annotation.ts';

function makeAnn(
  id: string,
  page: number,
  quote: string,
  updatedAt: string,
  comment?: string,
): Annotation {
  return {
    id,
    type: comment ? 'comment' : 'highlight',
    color: '#FACC15',
    comment,
    textAnchor: {
      page,
      itemIndex: 0,
      charStart: 0,
      charEnd: quote.length,
      quote,
      prefix: '',
      suffix: '',
    },
    rects: [],
    createdAt: updatedAt,
    updatedAt,
  };
}

function makeSidecar(
  pdfFileId: string,
  authorId: string,
  authorName: string,
  annotations: Annotation[],
): CachedSidecarRecord {
  return {
    cacheKey: `${pdfFileId}:${authorId}`,
    pdfFileId,
    authorId,
    cachedAt: 1000,
    payload: {
      schemaVersion: 2,
      pdfFileId,
      authorId,
      authorName,
      updatedAt: '2026-12-17T10:00:00Z',
      annotations,
      bookmarks: [],
    },
  };
}

function makeFile(id: string, name: string): DriveFile {
  return { id, name, mimeType: 'application/pdf' };
}

test('groupHighlightsByBook groups by book, strips .pdf, deduplicates, and sorts by page', () => {
  const sidecars: CachedSidecarRecord[] = [
    makeSidecar('book-a', 'u1', 'Alice', [
      makeAnn('a10', 10, 'tenth page quote', '2026-12-16T10:00:00Z'),
      makeAnn('a2', 2, 'second page quote', '2026-12-16T09:00:00Z', 'Note on p2'),
    ]),
    // Duplicate a2 across another cached record for same PDF
    makeSidecar('book-a', 'u1-dup', 'Alice', [
      makeAnn('a2', 2, 'second page quote', '2026-12-16T09:00:00Z', 'Note on p2'),
    ]),
    makeSidecar('book-b', 'u1', 'Alice', [
      makeAnn('b5', 5, 'newer book note', '2026-12-17T08:00:00Z'),
    ]),
    // Empty sidecar should be ignored
    makeSidecar('book-empty', 'u1', 'Alice', []),
    // Book missing from bookById
    makeSidecar('orphan-id', 'u2', 'Bob', [
      makeAnn('o1', 1, 'orphan quote', '2026-12-15T08:00:00Z'),
    ]),
  ];

  const bookById = new Map<string, DriveFile>([
    ['book-a', makeFile('book-a', 'Clean Code.pdf')],
    ['book-b', makeFile('book-b', 'Design Patterns.pdf')],
  ]);

  const res = groupHighlightsByBook(sidecars, bookById, '', null);
  assert.equal(res.totalCount, 4);
  assert.equal(res.activeBookId, null);
  assert.equal(res.groups.length, 3);
  // Ordered by latestUpdatedAt desc: book-b (Dec 17) -> book-a (Dec 16) -> orphan-id (Dec 15)
  assert.deepEqual(
    res.groups.map((g) => g.bookName),
    ['Design Patterns', 'Clean Code', 'orphan-id'],
  );
  // Sorted inside book-a by page ascending (2 then 10)
  assert.deepEqual(
    res.groups[1].items.map((i) => i.annotation.textAnchor.page),
    [2, 10],
  );
  assert.equal(res.groups[2].file, undefined);
});

test('groupHighlightsByBook handles search query, book chip filter, and stale selectedBookId fallback', () => {
  const sidecars: CachedSidecarRecord[] = [
    makeSidecar('book-a', 'u1', 'Alice', [
      makeAnn('a1', 1, 'alpha concept', '2026-12-16T10:00:00Z'),
    ]),
    makeSidecar('book-b', 'u2', 'Bob', [
      makeAnn('b1', 1, 'beta concept', '2026-12-17T10:00:00Z', 'important idea'),
    ]),
  ];
  const bookById = new Map<string, DriveFile>([
    ['book-a', makeFile('book-a', 'Book Alpha.pdf')],
    ['book-b', makeFile('book-b', 'Book Beta.pdf')],
  ]);

  // Filtering to book-a keeps bookFilters showing all matching books
  const filtered = groupHighlightsByBook(sidecars, bookById, 'concept', 'book-a');
  assert.equal(filtered.activeBookId, 'book-a');
  assert.equal(filtered.totalCount, 2);
  assert.equal(filtered.bookFilters.length, 2);
  assert.equal(filtered.groups.length, 1);
  assert.equal(filtered.groups[0].pdfFileId, 'book-a');

  // Search matching only book-b resets stale selectedBookId ('book-a') to null
  const staleFallback = groupHighlightsByBook(
    sidecars,
    bookById,
    'important idea',
    'book-a',
  );
  assert.equal(staleFallback.activeBookId, null);
  assert.equal(staleFallback.totalCount, 1);
  assert.equal(staleFallback.groups.length, 1);
  assert.equal(staleFallback.groups[0].pdfFileId, 'book-b');

  // Empty sidecars
  const empty = groupHighlightsByBook([], bookById, '', null);
  assert.deepEqual(empty, {
    totalCount: 0,
    bookFilters: [],
    groups: [],
    activeBookId: null,
  });
});

