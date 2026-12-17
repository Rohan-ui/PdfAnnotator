import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIgnorableJsonError,
  reconcileDownloadedSidecars,
  selectSidecarsToDownload,
  type DownloadedSidecarCandidate,
} from '../src/features/annotations/sidecarSyncFilter.ts';
import type { DriveFile } from '../src/features/drive/types.ts';
import type { CachedSidecarRecord } from '../src/lib/idb.ts';

function makeJsonFile(
  id: string,
  name: string,
  modifiedTime?: string,
): DriveFile {
  return {
    id,
    name,
    mimeType: 'application/json',
    modifiedTime,
  };
}

function makeCached(
  pdfFileId: string,
  authorId: string,
  updatedAt: string,
  opts: { sidecarFileId?: string; syncedDriveFileId?: string; modifiedTime?: string } = {},
): CachedSidecarRecord {
  return {
    cacheKey: `${pdfFileId}:${authorId}`,
    pdfFileId,
    authorId,
    sidecarFileId: opts.sidecarFileId,
    syncedDriveFileId: opts.syncedDriveFileId,
    modifiedTime: opts.modifiedTime,
    cachedAt: 1000,
    payload: {
      schemaVersion: 2,
      pdfFileId,
      authorId,
      updatedAt,
      annotations: [],
      bookmarks: [],
    },
  };
}

test('selectSidecarsToDownload skips reading-state JSON and up-to-date v2/legacy cached sidecars', () => {
  const files: DriveFile[] = [
    makeJsonFile('rs-1', 'pdf-annotator-reading-state.json', '2026-12-17T01:00:00Z'),
    makeJsonFile('sc-same', 'u1.json', '2026-12-16T10:00:00Z'),
    makeJsonFile('legacy-same', 'Book.annotations.json', '2026-12-16T10:00:00Z'),
    makeJsonFile('sc-updated', 'u1.json', '2026-12-17T10:00:00Z'),
    makeJsonFile('sc-new', 'u2.json', '2026-12-17T11:00:00Z'),
    makeJsonFile('not-json', 'notes.txt', '2026-12-17T11:00:00Z'),
  ];

  const cached: CachedSidecarRecord[] = [
    makeCached('book-1', 'u1', '2026-12-16T10:00:00Z', {
      sidecarFileId: 'sc-same',
      modifiedTime: '2026-12-16T10:00:00Z',
    }),
    makeCached('book-3', 'u1', '2026-12-16T10:00:00Z', {
      syncedDriveFileId: 'legacy-same',
      modifiedTime: '2026-12-16T10:00:00Z',
    }),
    makeCached('book-2', 'u1', '2026-12-15T10:00:00Z', {
      sidecarFileId: 'sc-updated',
      modifiedTime: '2026-12-15T10:00:00Z',
    }),
  ];

  const selected = selectSidecarsToDownload(
    files,
    cached,
    'pdf-annotator-reading-state.json',
  );
  assert.deepEqual(
    selected.map((f) => f.id),
    ['sc-updated', 'sc-new'],
  );
});

test('reconcileDownloadedSidecars resolves legacy vs v2 collision and preserves newer local edits', () => {
  const existingCached: CachedSidecarRecord[] = [
    // book-local has newer unsynced local edit (Dec 17 12:00 > remote Dec 17 09:00)
    makeCached('book-local', 'u1', '2026-12-17T12:00:00Z', {
      sidecarFileId: 'v2-local',
    }),
  ];

  const candidates: DownloadedSidecarCandidate[] = [
    // Collision on book-collide: legacy finishes alongside v2 with same timestamp; v2 must win.
    {
      pdfFileId: 'book-collide',
      authorId: 'u1',
      sidecarFileId: undefined,
      syncedDriveFileId: 'legacy-file',
      modifiedTime: '2026-12-17T10:00:00Z',
      isLegacy: true,
      payload: makeCached('book-collide', 'u1', '2026-12-17T10:00:00Z').payload,
    },
    {
      pdfFileId: 'book-collide',
      authorId: 'u1',
      sidecarFileId: 'v2-file',
      syncedDriveFileId: 'v2-file',
      modifiedTime: '2026-12-17T10:00:00Z',
      isLegacy: false,
      payload: makeCached('book-collide', 'u1', '2026-12-17T10:00:00Z').payload,
    },
    // Older remote for book-local must NOT overwrite newer local cache.
    {
      pdfFileId: 'book-local',
      authorId: 'u1',
      sidecarFileId: 'v2-local',
      syncedDriveFileId: 'v2-local',
      modifiedTime: '2026-12-17T09:00:00Z',
      isLegacy: false,
      payload: makeCached('book-local', 'u1', '2026-12-17T09:00:00Z').payload,
    },
  ];

  const winners = reconcileDownloadedSidecars(candidates, existingCached);
  assert.equal(winners.length, 1);
  assert.equal(winners[0].pdfFileId, 'book-collide');
  assert.equal(winners[0].sidecarFileId, 'v2-file');
  assert.equal(winners[0].syncedDriveFileId, 'v2-file');
});

test('isIgnorableJsonError ignores SyntaxError only and propagates network/API errors', () => {
  assert.equal(isIgnorableJsonError(new SyntaxError('Unexpected token')), true);
  assert.equal(isIgnorableJsonError(new TypeError('Failed to fetch')), false);
  assert.equal(isIgnorableJsonError(new Error('Drive API 401')), false);
});
