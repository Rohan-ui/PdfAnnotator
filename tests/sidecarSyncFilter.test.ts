import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSidecarsToDownload } from '../src/features/annotations/sidecarSyncFilter.ts';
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
  sidecarFileId: string,
  modifiedTime?: string,
): CachedSidecarRecord {
  return {
    cacheKey: `${pdfFileId}:u1`,
    pdfFileId,
    authorId: 'u1',
    sidecarFileId,
    modifiedTime,
    cachedAt: 1000,
    payload: {
      schemaVersion: 2,
      pdfFileId,
      authorId: 'u1',
      updatedAt: '2026-12-17T00:00:00Z',
      annotations: [],
      bookmarks: [],
    },
  };
}

test('selectSidecarsToDownload skips reading-state JSON and up-to-date cached sidecars', () => {
  const files: DriveFile[] = [
    makeJsonFile('rs-1', 'pdf-annotator-reading-state.json', '2026-12-17T01:00:00Z'),
    makeJsonFile('sc-same', 'u1.json', '2026-12-16T10:00:00Z'),
    makeJsonFile('sc-updated', 'u1.json', '2026-12-17T10:00:00Z'),
    makeJsonFile('sc-new', 'u2.json', '2026-12-17T11:00:00Z'),
    makeJsonFile('not-json', 'notes.txt', '2026-12-17T11:00:00Z'),
  ];

  const cached: CachedSidecarRecord[] = [
    makeCached('book-1', 'sc-same', '2026-12-16T10:00:00Z'),
    makeCached('book-2', 'sc-updated', '2026-12-15T10:00:00Z'),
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
