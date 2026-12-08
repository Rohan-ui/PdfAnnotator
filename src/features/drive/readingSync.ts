import {
  listReadingStates,
  putReadingState,
  type BookReadingState,
} from '../../lib/idb';
import {
  createFile,
  downloadFile,
  DriveApiError,
  listFiles,
  updateFile,
} from './driveClient';

export const READING_STATE_FILE_NAME = 'pdf-annotator-reading-state.json';

interface RemoteReadingStatePayload {
  schemaVersion: number;
  updatedAt: string;
  books: Record<string, Omit<BookReadingState, 'dirty'>>;
}

let cachedDriveFileId: string | null = null;
let hasPulledRemoteThisSession = false;
let syncChain: Promise<void> = Promise.resolve();

function sanitizeRemoteBook(
  fileId: string,
  raw: unknown,
): Omit<BookReadingState, 'dirty'> | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const totalPages = Math.max(0, Math.round(Number(rec.totalPages ?? 0)));
  const lastPage = Math.max(1, Math.round(Number(rec.lastPage ?? 1)));
  const furthestPage = Math.max(
    lastPage,
    Math.round(Number(rec.furthestPage ?? lastPage)),
  );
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
  };
}

function mergeBookStates(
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
  const remoteNeedsPush =
    Boolean(local.dirty) ||
    local.updatedAt > remote.updatedAt ||
    local.totalReadingMs > remote.totalReadingMs ||
    local.furthestPage > remote.furthestPage;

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
    dirty: remoteNeedsPush,
  };
}

async function fetchRemoteReadingFile(accessToken: string): Promise<{
  fileId: string | null;
  books: Record<string, Omit<BookReadingState, 'dirty'>>;
}> {
  const escapedName = READING_STATE_FILE_NAME.replace(/'/g, "\\'");
  const result = await listFiles(accessToken, {
    q: `name = '${escapedName}' and mimeType = 'application/json' and trashed = false`,
    pageSize: 5,
  });

  const existing = result.files[0];
  if (!existing) {
    cachedDriveFileId = null;
    return { fileId: null, books: {} };
  }

  cachedDriveFileId = existing.id;
  try {
    const bytes = await downloadFile(accessToken, existing.id);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<
      RemoteReadingStatePayload
    >;
    const rawBooks =
      parsed.books && typeof parsed.books === 'object' ? parsed.books : {};
    const books: Record<string, Omit<BookReadingState, 'dirty'>> = {};
    for (const [fileId, entry] of Object.entries(rawBooks)) {
      const clean = sanitizeRemoteBook(fileId, entry);
      if (clean) {
        books[fileId] = clean;
      }
    }
    return { fileId: existing.id, books };
  } catch {
    return { fileId: existing.id, books: {} };
  }
}

async function uploadReadingSnapshot(
  accessToken: string,
  booksMap: Map<string, BookReadingState>,
): Promise<void> {
  const books: Record<string, Omit<BookReadingState, 'dirty'>> = {};
  for (const [fileId, state] of booksMap.entries()) {
    const { dirty: _dirty, ...clean } = state;
    books[fileId] = clean;
  }

  const content = JSON.stringify(
    {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      books,
    } satisfies RemoteReadingStatePayload,
    null,
    2,
  );

  if (cachedDriveFileId) {
    try {
      const updated = await updateFile(accessToken, {
        fileId: cachedDriveFileId,
        mimeType: 'application/json',
        content,
      });
      cachedDriveFileId = updated.id;
      return;
    } catch (err) {
      if (!(err instanceof DriveApiError) || err.status !== 404) {
        throw err;
      }
      cachedDriveFileId = null;
    }
  }

  const created = await createFile(accessToken, {
    name: READING_STATE_FILE_NAME,
    mimeType: 'application/json',
    content,
  });
  cachedDriveFileId = created.id;
}

async function clearDirtyFlagsIfUnchanged(
  pushedSnapshots: Map<string, BookReadingState>,
): Promise<void> {
  const latestLocal = await listReadingStates();
  for (const [fileId, pushed] of pushedSnapshots.entries()) {
    const current = latestLocal.get(fileId);
    if (
      current &&
      current.dirty &&
      current.updatedAt <= pushed.updatedAt &&
      current.totalReadingMs <= pushed.totalReadingMs
    ) {
      await putReadingState({ ...current, dirty: false });
    }
  }
}

function enqueueSync<T>(task: () => Promise<T>): Promise<T> {
  const next = syncChain.catch(() => undefined).then(task);
  syncChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/**
 * Pull remote reading progress from Drive, merge with IndexedDB, and push back
 * any locally dirty entries in a single batch.
 */
export function pullAndMergeReadingStatesFromDrive(
  accessToken: string,
): Promise<Map<string, BookReadingState>> {
  return enqueueSync(async () => {
    const [localMap, remote] = await Promise.all([
      listReadingStates(),
      fetchRemoteReadingFile(accessToken),
    ]);
    hasPulledRemoteThisSession = true;

    const allIds = new Set<string>([
      ...localMap.keys(),
      ...Object.keys(remote.books),
    ]);
    const mergedMap = new Map<string, BookReadingState>();
    let hasAnyDirty = false;

    for (const fileId of allIds) {
      const local = localMap.get(fileId);
      const remoteEntry = remote.books[fileId];
      const merged = mergeBookStates(local, remoteEntry);
      if (!merged) {
        continue;
      }
      mergedMap.set(fileId, merged);
      if (merged.dirty) {
        hasAnyDirty = true;
      }
      if (
        !local ||
        merged.updatedAt !== local.updatedAt ||
        merged.totalReadingMs !== local.totalReadingMs ||
        merged.furthestPage !== local.furthestPage ||
        Boolean(merged.dirty) !== Boolean(local.dirty)
      ) {
        await putReadingState(merged);
      }
    }

    if (hasAnyDirty && mergedMap.size > 0) {
      await uploadReadingSnapshot(accessToken, mergedMap);
      await clearDirtyFlagsIfUnchanged(mergedMap);
      for (const [fileId, state] of mergedMap.entries()) {
        if (state.dirty) {
          mergedMap.set(fileId, { ...state, dirty: false });
        }
      }
    }

    return mergedMap;
  });
}

/**
 * Batch-sync all dirty local reading states to Drive in one request.
 * No-ops when nothing changed locally since the last Drive sync.
 */
export function syncDirtyReadingStatesToDrive(
  accessToken: string,
): Promise<Map<string, BookReadingState> | null> {
  return enqueueSync(async () => {
    const localMap = await listReadingStates();
    const hasDirty = Array.from(localMap.values()).some((s) => s.dirty);
    if (!hasDirty) {
      return null;
    }

    let snapshotToUpload = localMap;
    if (!hasPulledRemoteThisSession || !cachedDriveFileId) {
      const remote = await fetchRemoteReadingFile(accessToken);
      hasPulledRemoteThisSession = true;
      const mergedMap = new Map<string, BookReadingState>();
      const allIds = new Set<string>([
        ...localMap.keys(),
        ...Object.keys(remote.books),
      ]);
      for (const fileId of allIds) {
        const merged = mergeBookStates(localMap.get(fileId), remote.books[fileId]);
        if (merged) {
          mergedMap.set(fileId, merged);
          await putReadingState(merged);
        }
      }
      snapshotToUpload = mergedMap;
    }

    await uploadReadingSnapshot(accessToken, snapshotToUpload);
    await clearDirtyFlagsIfUnchanged(snapshotToUpload);
    return listReadingStates();
  });
}

export function resetReadingSyncSession(): void {
  cachedDriveFileId = null;
  hasPulledRemoteThisSession = false;
}

