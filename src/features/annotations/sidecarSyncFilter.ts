import type { CachedSidecarRecord } from '../../lib/idb.ts';
import type { DriveFile } from '../drive/types.ts';

/**
 * Return Drive JSON sidecar files that are missing locally or have a newer modifiedTime.
 */
export function selectSidecarsToDownload(
  jsonFiles: DriveFile[],
  cachedSidecars: CachedSidecarRecord[],
  readingStateFileName: string,
): DriveFile[] {
  const cachedBySidecarId = new Map<string, CachedSidecarRecord>();
  for (const rec of cachedSidecars) {
    if (rec.sidecarFileId) {
      cachedBySidecarId.set(rec.sidecarFileId, rec);
    }
  }

  return jsonFiles.filter((file) => {
    if (!file.name.endsWith('.json') || file.name === readingStateFileName) {
      return false;
    }
    const cached = cachedBySidecarId.get(file.id);
    if (!cached) {
      return true;
    }
    if (file.modifiedTime && cached.modifiedTime === file.modifiedTime) {
      return false;
    }
    return true;
  });
}
