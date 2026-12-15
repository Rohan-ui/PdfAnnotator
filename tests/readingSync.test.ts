import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areDailyActivitiesEqual,
  mergeBookStates,
  sanitizeRemoteBook,
} from '../src/features/drive/readingMerge.ts';
import type { BookReadingState } from '../src/lib/idb.ts';

test('sanitizeRemoteBook preserves legacy snapshots without dailyActivity', () => {
  const clean = sanitizeRemoteBook('file-1', {
    lastPage: 5,
    furthestPage: 8,
    totalPages: 40,
    totalReadingMs: 60_000,
    lastOpenedAt: 1000,
    updatedAt: 2000,
  });

  assert.ok(clean);
  assert.equal(clean.dailyActivity, undefined);
  assert.equal(clean.totalReadingMs, 60_000);
});

test('sanitizeRemoteBook validates dailyActivity keys, durations, and page lists', () => {
  const clean = sanitizeRemoteBook('file-1', {
    lastPage: 4,
    furthestPage: 4,
    totalPages: 20,
    totalReadingMs: 30_000,
    lastOpenedAt: 1000,
    updatedAt: 2000,
    dailyActivity: {
      '2026-12-15': { readingMs: 12_000, pages: [4, 2, 4, 0, -1, 2.7, 'bad'] },
      'not-a-date': { readingMs: 5000, pages: [1] },
      '2026-12-14': { readingMs: -500, pages: [] },
    },
  });

  assert.ok(clean);
  assert.deepEqual(clean.dailyActivity, {
    '2026-12-15': { readingMs: 12_000, pages: [2, 3, 4] },
  });
});

test('mergeBookStates merges dailyActivity across devices and detects dirty state', () => {
  const local: BookReadingState = {
    fileId: 'file-1',
    lastPage: 5,
    furthestPage: 10,
    totalPages: 50,
    totalReadingMs: 50_000,
    lastOpenedAt: 2000,
    updatedAt: 1000,
    dailyActivity: {
      '2026-12-14': { readingMs: 20_000, pages: [1, 3] },
      '2026-12-15': { readingMs: 30_000, pages: [4] },
    },
    dirty: false,
  };

  const remote = {
    fileId: 'file-1',
    lastPage: 8,
    furthestPage: 10,
    totalPages: 50,
    totalReadingMs: 50_000,
    lastOpenedAt: 2000,
    updatedAt: 3000,
    dailyActivity: {
      '2026-12-13': { readingMs: 10_000, pages: [1] },
      '2026-12-14': { readingMs: 25_000, pages: [2, 3] },
      '2026-12-15': { readingMs: 15_000, pages: [5] },
    },
  };

  const merged = mergeBookStates(local, remote);
  assert.ok(merged);
  assert.equal(merged.dirty, true);
  assert.deepEqual(merged.dailyActivity, {
    '2026-12-13': { readingMs: 10_000, pages: [1] },
    '2026-12-14': { readingMs: 25_000, pages: [1, 2, 3] },
    '2026-12-15': { readingMs: 30_000, pages: [4, 5] },
  });

  assert.equal(areDailyActivitiesEqual(merged.dailyActivity, merged.dailyActivity), true);
  assert.equal(areDailyActivitiesEqual(local.dailyActivity, remote.dailyActivity), false);
});

test('sanitizeRemoteBook guards non-finite page counts and array dailyActivity', () => {
  const clean = sanitizeRemoteBook('file-2', {
    lastPage: 'bad',
    furthestPage: Number.NaN,
    totalPages: 'bad',
    totalReadingMs: 10_000,
    lastOpenedAt: 1000,
    updatedAt: 2000,
    dailyActivity: [],
  });

  assert.ok(clean);
  assert.equal(clean.lastPage, 1);
  assert.equal(clean.furthestPage, 1);
  assert.equal(clean.totalPages, 0);
  assert.equal(clean.dailyActivity, undefined);
});

