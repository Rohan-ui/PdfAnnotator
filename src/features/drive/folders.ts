import { createFile, listFiles } from './driveClient';
import type { DriveFile } from './types';

export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Find a child folder by exact name under an optional parent folder,
 * or create it if missing.
 */
export async function findFolderByName(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<DriveFile | null> {
  const parentClause = parentId
    ? ` and '${escapeQueryValue(parentId)}' in parents`
    : '';
  const q = `name = '${escapeQueryValue(name)}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false${parentClause}`;
  const res = await listFiles(accessToken, { q, pageSize: 5 });
  return res.files[0] ?? null;
}

export async function ensureFolderPath(
  accessToken: string,
  segments: string[],
  rootParentId?: string,
): Promise<DriveFile> {
  let currentParentId = rootParentId;
  let currentFolder: DriveFile | null = null;

  for (const segment of segments) {
    const clean = segment.trim();
    if (!clean) {
      continue;
    }

    const existing = await findFolderByName(accessToken, clean, currentParentId);
    if (existing) {
      currentFolder = existing;
    } else {
      currentFolder = await createFile(accessToken, {
        name: clean,
        mimeType: FOLDER_MIME_TYPE,
        parents: currentParentId ? [currentParentId] : undefined,
      });
    }
    currentParentId = currentFolder.id;
  }

  if (!currentFolder) {
    throw new Error('ensureFolderPath requires at least one non-empty folder name');
  }

  return currentFolder;
}

