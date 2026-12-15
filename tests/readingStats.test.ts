import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPageVisit,
  applyReadingTick,
  cloneDailyActivity,
  computeReadingStats,
  toLocalDateKey,
} from '../src/lib/readingStats.ts';
import type { BookReadingState } from '../src/lib/idb.ts';

function makeState(
  fileId: string,
  overrides: Partial<BookReadingState> = {},
): BookReadingState {
  return {
    fileId,
    lastPage: 1,
    furthestPage: 1,
    totalPages: 50,
    totalReadingMs: 0,
    lastOpenedAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

test('toLocalDateKey formats local calendar dates with zero padding', () => {
  const jan5 = new Date(2026, 0, 5, 23, 59, 0).getTime();
  const dec15 = new Date(2026, 11, 15, 0, 5, 0).getTime();
  assert.equal(toLocalDateKey(jan5), '2026-01-05');
  assert.equal(toLocalDateKey(dec15), '2026-12-15');
});

test('applyReadingTick and applyPageVisit split midnight rollover and deduplicate pages', () => {
  const state = makeState('book-1');
  const beforeMidnight = new Date(2026, 11, 14, 23, 59, 50).getTime();
  const afterMidnight = new Date(2026, 11, 15, 0, 0, 5).getTime();

  applyReadingTick(state, 1000, 3, beforeMidnight);
  applyPageVisit(state, 3, beforeMidnight);
  applyPageVisit(state, 0, beforeMidnight);
  applyPageVisit(state, -2, beforeMidnight);
  applyReadingTick(state, 2000, 4, afterMidnight);

  assert.equal(state.totalReadingMs, 3000);
  assert.deepEqual(state.dailyActivity?.['2026-12-14'], {
    readingMs: 1000,
    pages: [3],
  });
  assert.deepEqual(state.dailyActivity?.['2026-12-15'], {
    readingMs: 2000,
    pages: [4],
  });

  const cloned = cloneDailyActivity(state.dailyActivity);
  assert.deepEqual(cloned, state.dailyActivity);
  assert.notEqual(cloned, state.dailyActivity);
});

test('computeReadingStats aggregates day, week (7d), month (30d), and all-time totals', () => {
  const now = new Date(2026, 11, 15, 14, 0, 0).getTime();
  const day0 = toLocalDateKey(now); // 2026-12-15
  const day3 = toLocalDateKey(new Date(2026, 11, 12, 12, 0, 0).getTime()); // inside 7d
  const day8 = toLocalDateKey(new Date(2026, 11, 7, 12, 0, 0).getTime()); // outside 7d, inside 30d
  const day35 = toLocalDateKey(new Date(2026, 10, 10, 12, 0, 0).getTime()); // outside 30d

  const states = new Map<string, BookReadingState>([
    [
      'b1',
      makeState('b1', {
        totalReadingMs: 120_000,
        furthestPage: 20,
        lastOpenedAt: now,
        dailyActivity: {
          [day0]: { readingMs: 30_000, pages: [1, 2] },
          [day3]: { readingMs: 20_000, pages: [3, 4, 5] },
          [day8]: { readingMs: 40_000, pages: [6] },
          [day35]: { readingMs: 10_000, pages: [7] },
        },
      }),
    ],
    [
      'b2',
      makeState('b2', {
        totalReadingMs: 90_000,
        furthestPage: 12,
        lastOpenedAt: now - 86_400_000,
        // Legacy book with no dailyActivity
      }),
    ],
  ]);

  const booksById = new Map([
    ['b1', { id: 'b1', name: 'Deep Work.pdf' }],
    ['b2', { id: 'b2', name: 'Legacy Paper.pdf' }],
  ]);

  const dayStats = computeReadingStats(states, booksById, 'day', now);
  assert.equal(dayStats.totalReadingMs, 30_000);
  assert.equal(dayStats.pagesReadCount, 2);
  assert.equal(dayStats.booksOpenedCount, 1);
  assert.equal(dayStats.dailyBuckets.length, 1);
  assert.equal(dayStats.bookBreakdown[0].title, 'Deep Work');

  const weekStats = computeReadingStats(states, booksById, 'week', now);
  assert.equal(weekStats.dailyBuckets.length, 7);
  assert.equal(weekStats.dailyBuckets[6].date, day0);
  assert.equal(weekStats.totalReadingMs, 50_000);
  assert.equal(weekStats.pagesReadCount, 5);
  assert.equal(weekStats.booksOpenedCount, 1);

  const monthStats = computeReadingStats(states, booksById, 'month', now);
  assert.equal(monthStats.dailyBuckets.length, 30);
  assert.equal(monthStats.totalReadingMs, 90_000);
  assert.equal(monthStats.pagesReadCount, 6);
  assert.equal(monthStats.booksOpenedCount, 1);

  const allStats = computeReadingStats(states, new Map(), 'all', now);
  assert.equal(allStats.totalReadingMs, 210_000);
  assert.equal(allStats.pagesReadCount, 32);
  assert.equal(allStats.booksOpenedCount, 2);
  assert.equal(allStats.bookBreakdown[0].title, 'Untitled PDF');
});

test('computeReadingStats returns zeroed summary for empty readingStates', () => {
  const now = new Date(2026, 11, 15, 14, 0, 0).getTime();
  const empty = computeReadingStats(new Map(), new Map(), 'week', now);
  assert.equal(empty.totalReadingMs, 0);
  assert.equal(empty.pagesReadCount, 0);
  assert.equal(empty.booksOpenedCount, 0);
  assert.equal(empty.dailyBuckets.length, 7);
  assert.deepEqual(empty.bookBreakdown, []);
});

test('computeReadingStats guards non-finite furthestPage in all-time aggregation', () => {
  const states = new Map<string, BookReadingState>([
    [
      'b1',
      makeState('b1', {
        totalReadingMs: 15_000,
        furthestPage: Number.NaN,
      }),
    ],
  ]);
  const allStats = computeReadingStats(states, new Map(), 'all');
  assert.equal(Number.isFinite(allStats.pagesReadCount), true);
  assert.equal(allStats.pagesReadCount, 0);
  assert.equal(allStats.totalReadingMs, 15_000);
});

