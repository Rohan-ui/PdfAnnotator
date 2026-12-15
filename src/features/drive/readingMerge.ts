import type { BookReadingState, DailyBookActivity } from '../../lib/idb.ts';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizePages(rawPages: unknown): number[] {
  if (!Array.isArray(rawPages)) {
    return [];
  }
  const unique = new Set<number>();
  for (const raw of rawPages) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      continue;
    }
    const rounded = Math.round(raw);
    if (rounded >= 1) {
      unique.add(rounded);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function sanitizeDailyActivity(
  raw: unknown,
): Record<string, DailyBookActivity> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const src = raw as Record<string, unknown>;
  const clean: Record<string, DailyBookActivity> = {};
  let hasAny = false;

  for (const dateKey of Object.keys(src)) {
    if (!Object.hasOwn(src, dateKey) || !DATE_KEY_RE.test(dateKey)) {
      continue;
    }
    const rawBucket = src[dateKey];
    if (!rawBucket || typeof rawBucket !== 'object') {
      continue;
    }
    const bucket = rawBucket as Record<string, unknown>;
    const readingMs = Number(bucket.readingMs ?? 0);
    if (!Number.isFinite(readingMs) || readingMs < 0) {
      continue;
    }
    const pages = sanitizePages(bucket.pages);
    if (readingMs === 0 && pages.length === 0) {
      continue;
    }
    clean[dateKey] = { readingMs, pages };
    hasAny = true;
  }

  return hasAny ? clean : undefined;
}

export function areDailyActivitiesEqual(
  a?: Record<string, DailyBookActivity>,
  b?: Record<string, DailyBookActivity>,
): boolean {
  if (a === b) {
    return true;
  }
  const keysA = a ? Object.keys(a).filter((k) => Object.hasOwn(a, k)) : [];
  const keysB = b ? Object.keys(b).filter((k) => Object.hasOwn(b, k)) : [];
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (!b || !Object.hasOwn(b, key)) {
      return false;
    }
    const bucketA = a![key];
    const bucketB = b[key];
    if (bucketA.readingMs !== bucketB.readingMs) {
      return false;
    }
    if (bucketA.pages.length !== bucketB.pages.length) {
      return false;
    }
    for (let i = 0; i < bucketA.pages.length; i++) {
      if (bucketA.pages[i] !== bucketB.pages[i]) {
        return false;
      }
    }
  }
  return true;
}

function mergeDailyActivity(
  local?: Record<string, DailyBookActivity>,
  remote?: Record<string, DailyBookActivity>,
): {
  merged: Record<string, DailyBookActivity> | undefined;
  localHasMore: boolean;
} {
  if (!local && !remote) {
    return { merged: undefined, localHasMore: false };
  }
  const keys = new Set<string>([
    ...(local ? Object.keys(local).filter((k) => Object.hasOwn(local, k)) : []),
    ...(remote ? Object.keys(remote).filter((k) => Object.hasOwn(remote, k)) : []),
  ]);
  const merged: Record<string, DailyBookActivity> = {};
  let localHasMore = false;
  let hasAny = false;

  for (const dateKey of keys) {
    const l = local && Object.hasOwn(local, dateKey) ? local[dateKey] : undefined;
    const r = remote && Object.hasOwn(remote, dateKey) ? remote[dateKey] : undefined;
    const lMs = l ? Math.max(0, Number(l.readingMs) || 0) : 0;
    const rMs = r ? Math.max(0, Number(r.readingMs) || 0) : 0;
    const lPages = l?.pages ?? [];
    const rPages = r?.pages ?? [];

    if (lMs > rMs) {
      localHasMore = true;
    }
    const rPageSet = new Set(rPages);
    for (const p of lPages) {
      if (!rPageSet.has(p)) {
        localHasMore = true;
        break;
      }
    }

    const combinedPages = Array.from(new Set([...lPages, ...rPages])).sort(
      (a, b) => a - b,
    );
    const maxMs = Math.max(lMs, rMs);
    if (maxMs > 0 || combinedPages.length > 0) {
      merged[dateKey] = { readingMs: maxMs, pages: combinedPages };
      hasAny = true;
    }
  }

  return {
    merged: hasAny ? merged : undefined,
    localHasMore,
  };
}

export function sanitizeRemoteBook(
  fileId: string,
  raw: unknown,
): Omit<BookReadingState, 'dirty'> | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const rawTotalPages = Number(rec.totalPages ?? 0);
  const rawLastPage = Number(rec.lastPage ?? 1);
  const rawFurthestPage = Number(rec.furthestPage ?? rawLastPage);
  const totalPages = Number.isFinite(rawTotalPages)
    ? Math.max(0, Math.round(rawTotalPages))
    : 0;
  const lastPage = Number.isFinite(rawLastPage)
    ? Math.max(1, Math.round(rawLastPage))
    : 1;
  const furthestPage = Number.isFinite(rawFurthestPage)
    ? Math.max(lastPage, Math.round(rawFurthestPage))
    : lastPage;
  const totalReadingMs = Math.max(0, Number(rec.totalReadingMs ?? 0));
  const lastOpenedAt = Number(rec.lastOpenedAt ?? 0);
  const updatedAt = Number(rec.updatedAt ?? 0);
  const lastScale =
    typeof rec.lastScale === 'number' && Number.isFinite(rec.lastScale)
      ? rec.lastScale
      : undefined;
  const lastView =
    rec.lastView === 'reflow' || rec.lastView === 'page'
      ? rec.lastView
      : undefined;

  if (!Number.isFinite(totalReadingMs) || !Number.isFinite(updatedAt)) {
    return null;
  }

  const dailyActivity = sanitizeDailyActivity(rec.dailyActivity);

  return {
    fileId,
    lastPage,
    furthestPage,
    totalPages,
    lastScale,
    lastView,
    totalReadingMs,
    lastOpenedAt: Number.isFinite(lastOpenedAt) ? lastOpenedAt : 0,
    updatedAt,
    ...(dailyActivity ? { dailyActivity } : {}),
  };
}

export function mergeBookStates(
  local: BookReadingState | undefined,
  remote: Omit<BookReadingState, 'dirty'> | undefined,
): BookReadingState | null {
  if (!local && !remote) {
    return null;
  }
  if (!remote) {
    return local!;
  }
  if (!local) {
    return { ...remote, dirty: false };
  }

  const primary = local.updatedAt >= remote.updatedAt ? local : remote;
  const { merged: dailyActivity, localHasMore } = mergeDailyActivity(
    local.dailyActivity,
    remote.dailyActivity,
  );

  const remoteNeedsPush =
    Boolean(local.dirty) ||
    local.updatedAt > remote.updatedAt ||
    local.totalReadingMs > remote.totalReadingMs ||
    local.furthestPage > remote.furthestPage ||
    localHasMore;

  return {
    fileId: local.fileId,
    lastPage: primary.lastPage,
    lastScale: primary.lastScale,
    lastView: primary.lastView,
    totalPages: Math.max(local.totalPages, remote.totalPages),
    furthestPage: Math.max(local.furthestPage, remote.furthestPage),
    totalReadingMs: Math.max(local.totalReadingMs, remote.totalReadingMs),
    lastOpenedAt: Math.max(local.lastOpenedAt, remote.lastOpenedAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    ...(dailyActivity ? { dailyActivity } : {}),
    dirty: remoteNeedsPush,
  };
}

