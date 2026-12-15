import type { BookReadingState, DailyBookActivity } from './idb.ts';

export type ReadingStatsPeriod = 'day' | 'week' | 'month' | 'all';

export interface DailyStatsBucket {
  date: string;
  label: string;
  readingMs: number;
  pagesCount: number;
}

export interface BookStatsSummary {
  fileId: string;
  title: string;
  readingMs: number;
  pagesCount: number;
  lastReadAt: number;
}

export interface ReadingStatsSummary {
  period: ReadingStatsPeriod;
  totalReadingMs: number;
  pagesReadCount: number;
  booksOpenedCount: number;
  dailyBuckets: DailyStatsBucket[];
  bookBreakdown: BookStatsSummary[];
}

/**
 * Format a timestamp in milliseconds as local calendar date `YYYY-MM-DD`.
 */
export function toLocalDateKey(timestampMs: number): string {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function cloneDailyActivity(
  activity?: Record<string, DailyBookActivity>,
): Record<string, DailyBookActivity> | undefined {
  if (!activity) {
    return undefined;
  }
  const copy: Record<string, DailyBookActivity> = {};
  for (const key of Object.keys(activity)) {
    if (!Object.hasOwn(activity, key)) {
      continue;
    }
    const bucket = activity[key];
    if (!bucket) {
      continue;
    }
    copy[key] = {
      readingMs: Math.max(0, Number(bucket.readingMs) || 0),
      pages: Array.isArray(bucket.pages) ? [...bucket.pages] : [],
    };
  }
  return copy;
}

function getOrCreateDailyBucket(
  state: BookReadingState,
  dateKey: string,
): DailyBookActivity {
  if (!state.dailyActivity) {
    state.dailyActivity = {};
  }
  if (!Object.hasOwn(state.dailyActivity, dateKey) || !state.dailyActivity[dateKey]) {
    state.dailyActivity[dateKey] = { readingMs: 0, pages: [] };
  }
  return state.dailyActivity[dateKey];
}

function recordUniquePage(bucket: DailyBookActivity, page: number): void {
  const rounded = Math.round(page);
  if (!Number.isFinite(rounded) || rounded < 1) {
    return;
  }
  if (!bucket.pages.includes(rounded)) {
    bucket.pages.push(rounded);
    bucket.pages.sort((a, b) => a - b);
  }
}

/**
 * Credit active reading milliseconds and the active page to the local date bucket.
 */
export function applyReadingTick(
  state: BookReadingState,
  deltaMs: number,
  activePage: number,
  nowMs: number,
): void {
  const safeDelta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
  state.totalReadingMs += safeDelta;
  const bucket = getOrCreateDailyBucket(state, toLocalDateKey(nowMs));
  bucket.readingMs += safeDelta;
  recordUniquePage(bucket, activePage);
}

/**
 * Record a visited page number in today's reading activity bucket.
 */
export function applyPageVisit(
  state: BookReadingState,
  page: number,
  nowMs: number,
): void {
  const rounded = Math.round(page);
  if (!Number.isFinite(rounded) || rounded < 1) {
    return;
  }
  const bucket = getOrCreateDailyBucket(state, toLocalDateKey(nowMs));
  recordUniquePage(bucket, rounded);
}

function buildDateWindow(
  period: Exclude<ReadingStatsPeriod, 'all'>,
  nowMs: number,
): Array<{ date: string; label: string }> {
  const days = period === 'day' ? 1 : period === 'week' ? 7 : 30;
  const base = new Date(nowMs);
  base.setHours(12, 0, 0, 0);
  const out: Array<{ date: string; label: string }> = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset, 12);
    const key = toLocalDateKey(d.getTime());
    const label =
      period === 'week'
        ? d.toLocaleDateString(undefined, { weekday: 'short' })
        : period === 'month'
          ? String(d.getDate())
          : 'Today';
    out.push({ date: key, label });
  }
  return out;
}

function cleanBookName(name: string | undefined): string {
  if (!name) {
    return 'Untitled PDF';
  }
  return name.replace(/\.pdf$/i, '') || 'Untitled PDF';
}

/**
 * Aggregate Day, Week (7 days), Month (30 days), or All-time reading stats.
 */
export function computeReadingStats(
  readingStates: Map<string, BookReadingState>,
  booksById: Map<string, { id: string; name: string }>,
  period: ReadingStatsPeriod,
  nowMs = Date.now(),
): ReadingStatsSummary {
  if (period === 'all') {
    let totalReadingMs = 0;
    let pagesReadCount = 0;
    const bookBreakdown: BookStatsSummary[] = [];

    for (const state of readingStates.values()) {
      let dailyMsSum = 0;
      let dailyPagesSum = 0;
      if (state.dailyActivity) {
        for (const key of Object.keys(state.dailyActivity)) {
          if (!Object.hasOwn(state.dailyActivity, key)) {
            continue;
          }
          const bucket = state.dailyActivity[key];
          if (!bucket) {
            continue;
          }
          dailyMsSum += Math.max(0, Number(bucket.readingMs) || 0);
          dailyPagesSum += Array.isArray(bucket.pages) ? bucket.pages.length : 0;
        }
      }

      const baseMs = Number.isFinite(state.totalReadingMs) ? state.totalReadingMs : 0;
      const safeFurthest = Number.isFinite(state.furthestPage)
        ? Math.max(0, state.furthestPage)
        : 0;
      const bookMs = Math.max(baseMs, dailyMsSum);
      const legacyPages =
        bookMs >= 1000 || safeFurthest > 1 ? safeFurthest : 0;
      const bookPages = Math.max(dailyPagesSum, legacyPages);

      if (bookMs === 0 && bookPages === 0) {
        continue;
      }

      totalReadingMs += bookMs;
      pagesReadCount += bookPages;
      bookBreakdown.push({
        fileId: state.fileId,
        title: cleanBookName(booksById.get(state.fileId)?.name),
        readingMs: bookMs,
        pagesCount: bookPages,
        lastReadAt: Math.max(state.lastOpenedAt || 0, state.updatedAt || 0),
      });
    }

    bookBreakdown.sort((a, b) => b.readingMs - a.readingMs || b.pagesCount - a.pagesCount);

    return {
      period,
      totalReadingMs,
      pagesReadCount,
      booksOpenedCount: bookBreakdown.length,
      dailyBuckets: [],
      bookBreakdown,
    };
  }

  const windowDays = buildDateWindow(period, nowMs);
  const bucketByDate = new Map<string, DailyStatsBucket>();
  const dailyBuckets: DailyStatsBucket[] = windowDays.map(({ date, label }) => {
    const bucket: DailyStatsBucket = { date, label, readingMs: 0, pagesCount: 0 };
    bucketByDate.set(date, bucket);
    return bucket;
  });

  let totalReadingMs = 0;
  let pagesReadCount = 0;
  const bookBreakdown: BookStatsSummary[] = [];

  for (const state of readingStates.values()) {
    if (!state.dailyActivity) {
      continue;
    }

    let bookMs = 0;
    let bookPages = 0;
    for (const { date } of windowDays) {
      if (!Object.hasOwn(state.dailyActivity, date)) {
        continue;
      }
      const entry = state.dailyActivity[date];
      if (!entry) {
        continue;
      }
      const ms = Math.max(0, Number(entry.readingMs) || 0);
      const pages = Array.isArray(entry.pages) ? entry.pages.length : 0;
      if (ms === 0 && pages === 0) {
        continue;
      }

      bookMs += ms;
      bookPages += pages;
      const dayBucket = bucketByDate.get(date);
      if (dayBucket) {
        dayBucket.readingMs += ms;
        dayBucket.pagesCount += pages;
      }
    }

    if (bookMs > 0 || bookPages > 0) {
      totalReadingMs += bookMs;
      pagesReadCount += bookPages;
      bookBreakdown.push({
        fileId: state.fileId,
        title: cleanBookName(booksById.get(state.fileId)?.name),
        readingMs: bookMs,
        pagesCount: bookPages,
        lastReadAt: Math.max(state.lastOpenedAt || 0, state.updatedAt || 0),
      });
    }
  }

  bookBreakdown.sort((a, b) => b.readingMs - a.readingMs || b.pagesCount - a.pagesCount);

  return {
    period,
    totalReadingMs,
    pagesReadCount,
    booksOpenedCount: bookBreakdown.length,
    dailyBuckets,
    bookBreakdown,
  };
}

/**
 * Compute clamped 0-100 reading progress percentage from current and total pages.
 */
export function computeProgressPct(currentPage: number, totalPages: number): number {
  if (!Number.isFinite(totalPages) || totalPages <= 0) {
    return 0;
  }
  const clamped = Math.max(1, Math.min(totalPages, Math.round(currentPage)));
  return Math.min(100, Math.max(0, Math.round((clamped / totalPages) * 100)));
}

/**
 * Format accumulated reading duration in milliseconds for compact UI display.
 */
export function formatReadingDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0m';
  }
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

/**
 * Format a past timestamp in milliseconds into a compact relative label.
 */
export function formatRelativeTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Recently';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) {
    return 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }
  return new Date(timestampMs).toLocaleDateString();
}

