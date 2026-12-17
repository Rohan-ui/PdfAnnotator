import { debounce } from '../../lib/debounce';
import {
  getCachedSidecarsForPdf,
  getLayerVisibility,
  getLegacyCachedAnnotations,
  listAllCachedSidecars,
  putCachedSidecar,
} from '../../lib/idb';
import type { CollaboratorLayer, UserProfile } from '../../types/collaborator';
import type { DocumentModel } from '../../types/document';
import {
  createFile,
  downloadFile,
  listFiles,
  updateFile,
} from '../drive/driveClient';
import { READING_STATE_FILE_NAME } from '../drive/readingSync';
import {
  FOLDER_MIME_TYPE,
  ensureFolderPath,
  findFolderByName,
} from '../drive/folders';
import type { DriveFile } from '../drive/types';
import { mergeSidecarsIntoLayers, type LoadedSidecarEntry } from './merge';
import { migrateSidecarFile, serializeSidecarFile } from './migrations';
import {
  isIgnorableJsonError,
  reconcileDownloadedSidecars,
  selectSidecarsToDownload,
  type DownloadedSidecarCandidate,
} from './sidecarSyncFilter';

export const ANNOTATIONS_SUBFOLDER = 'annotations';

export function getSidecarFileName(userId: string): string {
  return `${userId}.json`;
}

export function getLegacySidecarFileName(pdfFileName: string): string {
  const base = pdfFileName.replace(/\.pdf$/i, '');
  return `${base}.annotations.json`;
}

/**
 * Persist a layer immediately to IndexedDB so edits survive reloads even before Drive sync finishes.
 */
export async function cacheLayerLocally(
  pdfFileId: string,
  layer: CollaboratorLayer,
): Promise<void> {
  const payload = serializeSidecarFile({
    pdfFileId,
    authorId: layer.authorId,
    authorEmail: layer.authorEmail,
    authorName: layer.authorName,
    annotations: layer.annotations,
    bookmarks: layer.bookmarks,
    unknownFields: layer.unknownFields,
  });

  await putCachedSidecar({
    pdfFileId,
    authorId: layer.authorId,
    sidecarFileId: layer.sidecarFileId,
    payload,
    cachedAt: Date.now(),
  });
}

async function downloadJsonEntries(
  accessToken: string,
  pdfFile: DriveFile,
  jsonFiles: DriveFile[],
  currentUser: UserProfile | null,
  isLegacySidecarNameMatch = false,
): Promise<LoadedSidecarEntry[]> {
  const downloaded = await Promise.all<LoadedSidecarEntry | null>(
    jsonFiles.map(async (sidecarFile) => {
      try {
        const bytes = await downloadFile(accessToken, sidecarFile.id);
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as Record<
          string,
          unknown
        >;
        const looksLikeUserIdFile = !sidecarFile.name.endsWith('.annotations.json');
        const fallbackAuthor: Partial<UserProfile> | undefined = looksLikeUserIdFile
          ? { sub: sidecarFile.name.replace(/\.json$/i, '') }
          : currentUser ?? undefined;

        const migrated = migrateSidecarFile(raw, fallbackAuthor);

        if (
          migrated.payload.pdfFileId &&
          migrated.payload.pdfFileId !== pdfFile.id &&
          !isLegacySidecarNameMatch
        ) {
          return null;
        }

        // Legacy `<paper>.annotations.json` without pdfFileId matches by filename.
        if (
          !migrated.payload.pdfFileId &&
          !isLegacySidecarNameMatch &&
          typeof raw.pdfFileName === 'string' &&
          raw.pdfFileName !== pdfFile.name
        ) {
          return null;
        }

        await putCachedSidecar({
          pdfFileId: pdfFile.id,
          authorId: migrated.payload.authorId,
          sidecarFileId: looksLikeUserIdFile ? sidecarFile.id : undefined,
          syncedDriveFileId: sidecarFile.id,
          modifiedTime: sidecarFile.modifiedTime,
          payload: migrated.payload,
          cachedAt: Date.now(),
        });

        return {
          sidecarFileId: looksLikeUserIdFile ? sidecarFile.id : undefined,
          payload: migrated.payload,
          unknownFields: migrated.unknownFields,
        } satisfies LoadedSidecarEntry;
      } catch {
        return null;
      }
    }),
  );

  return downloaded.filter((item): item is LoadedSidecarEntry => item !== null);
}

/**
 * Import a specific sidecar JSON file (e.g., chosen via Google Picker).
 */
export async function importSidecarFileById(params: {
  accessToken: string;
  sidecarFile: DriveFile;
  pdfFile: DriveFile;
  currentUser: UserProfile | null;
}): Promise<LoadedSidecarEntry | null> {
  const entries = await downloadJsonEntries(
    params.accessToken,
    params.pdfFile,
    [params.sidecarFile],
    params.currentUser,
    true,
  );
  return entries[0] ?? null;
}

/**
 * Load all collaborators' sidecar JSON files for a PDF, checking:
 * 1) <PdfFolder>/annotations/<pdfFile.id>/<userId>.json (multi-PDF folders)
 * 2) <PdfFolder>/annotations/<userId>.json (single-PDF shared folder layout)
 * 3) <PdfFolder>/<name>.annotations.json (or matching name visible under drive.file)
 * 4) IndexedDB cache (current + legacy DB)
 */
export async function loadAllSidecarsForPdf(params: {
  accessToken: string;
  pdfFile: DriveFile;
  currentUser: UserProfile | null;
  documentModel?: DocumentModel | null;
}): Promise<CollaboratorLayer[]> {
  const { accessToken, pdfFile, currentUser, documentModel } = params;
  const parentFolderId = pdfFile.parents?.[0];
  const savedVisibility = await getLayerVisibility(pdfFile.id);

  const cachedBefore = await getCachedSidecarsForPdf(pdfFile.id);
  const legacyCached = await getLegacyCachedAnnotations(pdfFile.id);
  const byAuthor = new Map<string, LoadedSidecarEntry>();

  try {
    const legacySidecarName = getLegacySidecarFileName(pdfFile.name);
    const escapedLegacyName = legacySidecarName.replace(/'/g, "\\'");

    const [annotationsFolder, legacyMatches] = await Promise.all([
      findFolderByName(accessToken, ANNOTATIONS_SUBFOLDER, parentFolderId),
      listFiles(accessToken, {
        q: `name = '${escapedLegacyName}' and trashed = false`,
        pageSize: 10,
      }),
    ]);

    const directJsons: DriveFile[] = [];
    const scopedJsons: DriveFile[] = [];

    if (annotationsFolder) {
      const list = await listFiles(accessToken, {
        q: `'${annotationsFolder.id}' in parents and trashed = false`,
        pageSize: 100,
      });

      directJsons.push(...list.files.filter((f) => f.name.endsWith('.json')));
      const perPdfFolder = list.files.find(
        (f) => f.mimeType === FOLDER_MIME_TYPE && f.name === pdfFile.id,
      );

      if (perPdfFolder) {
        const scopedList = await listFiles(accessToken, {
          q: `'${perPdfFolder.id}' in parents and trashed = false`,
          pageSize: 100,
        });
        scopedJsons.push(
          ...scopedList.files.filter((f) => f.name.endsWith('.json')),
        );
      }
    }

    // Also inspect any .json files directly inside parentFolderId if present (e.g., <userId>.json placed next to PDF).
    if (parentFolderId) {
      const siblingJsons = await listFiles(accessToken, {
        q: `'${parentFolderId}' in parents and mimeType = 'application/json' and trashed = false`,
        pageSize: 50,
      });
      for (const f of siblingJsons.files) {
        if (
          f.name !== legacySidecarName &&
          f.name !== READING_STATE_FILE_NAME &&
          f.name.endsWith('.json') &&
          !directJsons.some((existing) => existing.id === f.id)
        ) {
          directJsons.push(f);
        }
      }
    }

    const [directEntries, scopedEntries, legacyEntries] = await Promise.all([
      downloadJsonEntries(accessToken, pdfFile, directJsons, currentUser),
      downloadJsonEntries(accessToken, pdfFile, scopedJsons, currentUser),
      downloadJsonEntries(
        accessToken,
        pdfFile,
        legacyMatches.files,
        currentUser,
        true,
      ),
    ]);

    for (const entry of [...legacyEntries, ...directEntries, ...scopedEntries]) {
      const existing = byAuthor.get(entry.payload.authorId);
      if (!existing) {
        byAuthor.set(entry.payload.authorId, entry);
        continue;
      }
      const nextTime = Date.parse(entry.payload.updatedAt || '');
      const prevTime = Date.parse(existing.payload.updatedAt || '');
      // Prefer the newest timestamp (even when annotations is empty after deletion);
      // tie-break toward scoped/direct files over legacy files.
      if (
        (Number.isFinite(nextTime) && (!Number.isFinite(prevTime) || nextTime >= prevTime)) ||
        (!Number.isFinite(nextTime) && !Number.isFinite(prevTime))
      ) {
        byAuthor.set(entry.payload.authorId, {
          ...entry,
          sidecarFileId: entry.sidecarFileId ?? existing.sidecarFileId,
        });
      }
    }
  } catch {
    // Fall back to IndexedDB cache when Drive lookup fails.
  }

  // Recover any notes saved in the legacy v1 IndexedDB store if present.
  if (legacyCached?.payload) {
    try {
      const migrated = migrateSidecarFile(
        legacyCached.payload,
        currentUser ?? undefined,
      );
      if (
        migrated.payload.annotations.length > 0 &&
        !byAuthor.has(migrated.payload.authorId)
      ) {
        byAuthor.set(migrated.payload.authorId, {
          payload: migrated.payload,
          unknownFields: migrated.unknownFields,
        });
      }
    } catch {
      // Ignore malformed legacy cache.
    }
  }

  // Merge any cached local edits that are newer than what Drive returned.
  for (const rec of cachedBefore) {
    const migrated = migrateSidecarFile(rec.payload);
    const existing = byAuthor.get(migrated.payload.authorId);
    const localTime = Date.parse(migrated.payload.updatedAt || '');
    const remoteTime = existing ? Date.parse(existing.payload.updatedAt || '') : 0;
    if (!existing || (Number.isFinite(localTime) && localTime > remoteTime)) {
      byAuthor.set(migrated.payload.authorId, {
        sidecarFileId: rec.sidecarFileId ?? existing?.sidecarFileId,
        payload: migrated.payload,
        unknownFields: migrated.unknownFields,
      });
    }
  }

  return mergeSidecarsIntoLayers({
    entries: Array.from(byAuthor.values()),
    currentUser,
    savedVisibility,
    documentModel,
  });
}

const resolvedSidecarIds = new Map<string, string>();
const writeChains = new Map<string, Promise<unknown>>();

/**
 * Save ONLY the current user's own sidecar file in Google Drive.
 * Uses <PdfFolder>/annotations/<userId>.json when safe, or
 * <PdfFolder>/annotations/<pdfFile.id>/<userId>.json when another PDF shares the folder.
 */
export function saveUserSidecar(params: {
  accessToken: string;
  pdfFile: DriveFile;
  layer: CollaboratorLayer;
}): Promise<{ sidecarFileId: string }> {
  const key = `${params.pdfFile.id}:${params.layer.authorId}`;
  const prev = writeChains.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => saveUserSidecarSerialized(params, key));
  writeChains.set(key, next);
  return next;
}

async function saveUserSidecarSerialized(
  params: {
    accessToken: string;
    pdfFile: DriveFile;
    layer: CollaboratorLayer;
  },
  cacheKey: string,
): Promise<{ sidecarFileId: string }> {
  const { accessToken, pdfFile, layer } = params;
  const parentFolderId = pdfFile.parents?.[0];
  const fileName = getSidecarFileName(layer.authorId);

  const payload = serializeSidecarFile({
    pdfFileId: pdfFile.id,
    authorId: layer.authorId,
    authorEmail: layer.authorEmail,
    authorName: layer.authorName,
    annotations: layer.annotations,
    bookmarks: layer.bookmarks,
    unknownFields: layer.unknownFields,
  });

  let savedId = layer.sidecarFileId ?? resolvedSidecarIds.get(cacheKey);
  let savedModifiedTime: string | undefined;

  await putCachedSidecar({
    pdfFileId: pdfFile.id,
    authorId: layer.authorId,
    sidecarFileId: savedId,
    payload,
    cachedAt: Date.now(),
  });

  const body = JSON.stringify(payload, null, 2);

  if (savedId) {
    const updated = await updateFile(accessToken, {
      fileId: savedId,
      mimeType: 'application/json',
      content: body,
    });
    savedId = updated.id;
    savedModifiedTime = updated.modifiedTime;
  } else {
    const annotationsFolder = await ensureFolderPath(
      accessToken,
      [ANNOTATIONS_SUBFOLDER],
      parentFolderId,
    );

    const existingDirect = await listFiles(accessToken, {
      q: `name = '${fileName.replace(/'/g, "\\'")}' and '${annotationsFolder.id}' in parents and trashed = false`,
      pageSize: 5,
    });

    let usePerPdfSubfolder = false;
    if (existingDirect.files[0]) {
      try {
        const bytes = await downloadFile(accessToken, existingDirect.files[0].id);
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
          pdfFileId?: string;
        };
        if (parsed.pdfFileId && parsed.pdfFileId !== pdfFile.id) {
          usePerPdfSubfolder = true;
        } else {
          const updated = await updateFile(accessToken, {
            fileId: existingDirect.files[0].id,
            mimeType: 'application/json',
            content: body,
          });
          savedId = updated.id;
          savedModifiedTime = updated.modifiedTime;
        }
      } catch {
        usePerPdfSubfolder = true;
      }
    }

    if (!savedId) {
      let targetFolderId = annotationsFolder.id;
      if (usePerPdfSubfolder) {
        const scopedFolder = await ensureFolderPath(
          accessToken,
          [pdfFile.id],
          annotationsFolder.id,
        );
        targetFolderId = scopedFolder.id;
      } else {
        const siblingPdfs = parentFolderId
          ? await listFiles(accessToken, {
              q: `'${parentFolderId}' in parents and mimeType = 'application/pdf' and trashed = false`,
              pageSize: 5,
            })
          : null;
        if (siblingPdfs && siblingPdfs.files.length > 1) {
          const scopedFolder = await ensureFolderPath(
            accessToken,
            [pdfFile.id],
            annotationsFolder.id,
          );
          targetFolderId = scopedFolder.id;
        }
      }

      const existingInTarget = await listFiles(accessToken, {
        q: `name = '${fileName.replace(/'/g, "\\'")}' and '${targetFolderId}' in parents and trashed = false`,
        pageSize: 5,
      });

      if (existingInTarget.files[0]) {
        const updated = await updateFile(accessToken, {
          fileId: existingInTarget.files[0].id,
          mimeType: 'application/json',
          content: body,
        });
        savedId = updated.id;
        savedModifiedTime = updated.modifiedTime;
      } else {
        const created = await createFile(accessToken, {
          name: fileName,
          mimeType: 'application/json',
          parents: [targetFolderId],
          content: body,
        });
        savedId = created.id;
        savedModifiedTime = created.modifiedTime;
      }
    }
  }

  resolvedSidecarIds.set(cacheKey, savedId);

  await putCachedSidecar({
    pdfFileId: pdfFile.id,
    authorId: layer.authorId,
    sidecarFileId: savedId,
    syncedDriveFileId: savedId,
    modifiedTime: savedModifiedTime,
    payload,
    cachedAt: Date.now(),
  });

  return { sidecarFileId: savedId };
}

/**
 * Per-user debounced writer (700ms) with flush() for tab close/hide.
 */
export function createDebouncedSidecarSaver(
  onResult: (result: { authorId: string; sidecarFileId: string } | Error) => void,
  delayMs = 700,
) {
  return debounce((params: Parameters<typeof saveUserSidecar>[0]) => {
    void saveUserSidecar(params)
      .then((res) =>
        onResult({
          authorId: params.layer.authorId,
          sidecarFileId: res.sidecarFileId,
        }),
      )
      .catch((err: unknown) =>
        onResult(err instanceof Error ? err : new Error('Failed to sync annotations')),
      );
  }, delayMs);
}

/**
 * Pull missing or updated annotation sidecar JSONs from Google Drive into IndexedDB
 * so the Library Highlights tab shows notes across all books, even before opening them.
 */
export async function syncAllBookSidecarsFromDrive(params: {
  accessToken: string;
  allBooks: DriveFile[];
  sharedFiles: DriveFile[];
  currentUser: UserProfile | null;
}): Promise<number> {
  const { accessToken, allBooks, sharedFiles, currentUser } = params;
  const cached = await listAllCachedSidecars();

  const jsonFiles: DriveFile[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 3; page++) {
    const res = await listFiles(accessToken, {
      q: "mimeType = 'application/json' and trashed = false",
      pageSize: 100,
      pageToken,
    });
    jsonFiles.push(...res.files);
    if (!res.nextPageToken) {
      break;
    }
    pageToken = res.nextPageToken;
  }

  const toDownload = selectSidecarsToDownload(
    jsonFiles,
    cached,
    READING_STATE_FILE_NAME,
  );
  const legacyBookBySidecarName = new Map<string, DriveFile>();
  for (const book of allBooks) {
    legacyBookBySidecarName.set(getLegacySidecarFileName(book.name), book);
  }

  const candidates: DownloadedSidecarCandidate[] = [];
  await Promise.all(
    toDownload.map(async (sidecarFile) => {
      const bytes = await downloadFile(accessToken, sidecarFile.id);
      let raw: Record<string, unknown>;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return;
        }
        raw = parsed as Record<string, unknown>;
      } catch (err) {
        if (isIgnorableJsonError(err)) {
          return;
        }
        throw err;
      }

      const looksLikeUserIdFile = !sidecarFile.name.endsWith('.annotations.json');
      const fallbackAuthor: Partial<UserProfile> | undefined = looksLikeUserIdFile
        ? { sub: sidecarFile.name.replace(/\.json$/i, '') }
        : currentUser ?? undefined;
      const migrated = migrateSidecarFile(raw, fallbackAuthor);

      const pdfFileId =
        migrated.payload.pdfFileId ||
        legacyBookBySidecarName.get(sidecarFile.name)?.id ||
        (typeof raw.pdfFileName === 'string'
          ? allBooks.find((b) => b.name === raw.pdfFileName)?.id
          : undefined);

      if (!pdfFileId) {
        return;
      }

      candidates.push({
        pdfFileId,
        authorId: migrated.payload.authorId,
        sidecarFileId: looksLikeUserIdFile ? sidecarFile.id : undefined,
        syncedDriveFileId: sidecarFile.id,
        modifiedTime: sidecarFile.modifiedTime,
        isLegacy: !looksLikeUserIdFile,
        payload: { ...migrated.payload, pdfFileId },
      });
    }),
  );

  const winners = reconcileDownloadedSidecars(candidates, cached);
  let updatedCount = 0;
  for (const record of winners) {
    await putCachedSidecar(record);
    updatedCount += 1;
  }

  // Also check shared PDFs that still have no cached sidecars locally.
  const afterCached = await listAllCachedSidecars();
  const cachedPdfIds = new Set(afterCached.map((rec) => rec.pdfFileId));
  const uncachedShared = sharedFiles.filter((f) => !cachedPdfIds.has(f.id));
  for (const pdfFile of uncachedShared) {
    try {
      const layers = await loadAllSidecarsForPdf({
        accessToken,
        pdfFile,
        currentUser,
      });
      if (layers.some((l) => l.annotations.length > 0)) {
        updatedCount += 1;
      }
    } catch {
      // Ignore individual shared PDF sync failures.
    }
  }

  return updatedCount;
}
