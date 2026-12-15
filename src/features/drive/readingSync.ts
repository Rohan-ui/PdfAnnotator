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
import {
  areDailyActivitiesEqual,
  mergeBookStates,
  sanitizeRemoteBook,
} from './readingMerge';

export const READING_STATE_FILE_NAME = 'pdf-annotator-reading-state.json';

interface RemoteReadingStatePayload {
  schemaVersion: number;
  updatedAt: string;
  books: Record<string, Omit<BookReadingState, 'dirty'>>;
}

let cachedDriveFileId: string | null = null;
let hasPulledRemoteThisSession = false;
let syncChain: Promise<void> = Promise.resolve();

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
      current.totalReadingMs <= pushed.totalReadingMs &&
      areDailyActivitiesEqual(current.dailyActivity, pushed.dailyActivity)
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
        !areDailyActivitiesEqual(merged.dailyActivity, local.dailyActivity) ||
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

