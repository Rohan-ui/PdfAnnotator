import type { CachedSidecarRecord } from '../../lib/idb.ts';
import type { SidecarAnnotationFile } from '../../types/annotation.ts';
import type { DriveFile } from '../drive/types.ts';

export interface DownloadedSidecarCandidate {
  pdfFileId: string;
  authorId: string;
  sidecarFileId?: string;
  syncedDriveFileId: string;
  modifiedTime?: string;
  isLegacy: boolean;
  payload: SidecarAnnotationFile;
}

function parseTimestampMs(iso?: string): number {
  if (!iso) {
    return 0;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Return Drive JSON sidecar files that are missing locally or have a newer modifiedTime.
 */
export function selectSidecarsToDownload(
  jsonFiles: DriveFile[],
  cachedSidecars: CachedSidecarRecord[],
  readingStateFileName: string,
): DriveFile[] {
  const cachedByDriveId = new Map<string, CachedSidecarRecord>();
  for (const rec of cachedSidecars) {
    const driveId = rec.syncedDriveFileId ?? rec.sidecarFileId;
    if (driveId) {
      cachedByDriveId.set(driveId, rec);
    }
  }

  return jsonFiles.filter((file) => {
    if (!file.name.endsWith('.json') || file.name === readingStateFileName) {
      return false;
    }
    const cached = cachedByDriveId.get(file.id);
    if (!cached) {
      return true;
    }
    if (file.modifiedTime && cached.modifiedTime === file.modifiedTime) {
      return false;
    }
    return true;
  });
}

/**
 * Deterministically reconcile downloaded sidecar candidates per `(pdfFileId, authorId)`,
 * preferring newest `updatedAt` (tie-breaking toward non-legacy `<userId>.json`),
 * and never overwriting newer offline/unsynced local IndexedDB records.
 */
export function reconcileDownloadedSidecars(
  candidates: DownloadedSidecarCandidate[],
  existingCached: CachedSidecarRecord[],
): Array<Omit<CachedSidecarRecord, 'cacheKey'>> {
  const existingByKey = new Map<string, CachedSidecarRecord>();
  for (const rec of existingCached) {
    existingByKey.set(`${rec.pdfFileId}:${rec.authorId}`, rec);
  }

  const bestRemoteByKey = new Map<string, DownloadedSidecarCandidate>();
  for (const candidate of candidates) {
    const key = `${candidate.pdfFileId}:${candidate.authorId}`;
    const prev = bestRemoteByKey.get(key);
    if (!prev) {
      bestRemoteByKey.set(key, candidate);
      continue;
    }
    const prevTime = parseTimestampMs(prev.payload.updatedAt);
    const nextTime = parseTimestampMs(candidate.payload.updatedAt);
    if (
      nextTime > prevTime ||
      (nextTime === prevTime && prev.isLegacy && !candidate.isLegacy)
    ) {
      bestRemoteByKey.set(key, candidate);
    }
  }

  const winners: Array<Omit<CachedSidecarRecord, 'cacheKey'>> = [];
  const now = Date.now();
  for (const [key, winner] of bestRemoteByKey.entries()) {
    const existing = existingByKey.get(key);
    if (existing) {
      const localTime = parseTimestampMs(existing.payload.updatedAt);
      const remoteTime = parseTimestampMs(winner.payload.updatedAt);
      if (localTime > remoteTime) {
        continue;
      }
    }
    winners.push({
      pdfFileId: winner.pdfFileId,
      authorId: winner.authorId,
      sidecarFileId: winner.sidecarFileId,
      syncedDriveFileId: winner.syncedDriveFileId,
      modifiedTime: winner.modifiedTime,
      payload: winner.payload,
      cachedAt: now,
    });
  }

  return winners;
}

/**
 * Only ignore malformed JSON payloads when scanning Drive JSON files;
 * network and Drive API errors must surface to the caller.
 */
export function isIgnorableJsonError(err: unknown): boolean {
  return err instanceof SyntaxError;
}
