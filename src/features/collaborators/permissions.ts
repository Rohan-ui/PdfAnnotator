import type { AccessCapability } from '../../types/collaborator';
import { getPermission } from '../drive/driveClient';
import type { DriveFile } from '../drive/types';

const EDIT_ROLES = new Set(['owner', 'organizer', 'fileOrganizer', 'writer']);
const VIEW_ROLES = new Set(['reader', 'commenter']);

/**
 * Determine whether the current user has edit or view-only access to a PDF
 * (and its parent folder, where sidecars live).
 */
export async function detectPdfAccessCapability(
  accessToken: string,
  file: DriveFile,
  userPermissionId?: string,
): Promise<AccessCapability> {
  const folderId = file.parents?.[0];

  if (userPermissionId) {
    // Check folder permission first because writing sidecars into annotations/ requires folder edit access.
    if (folderId) {
      try {
        const folderPerm = await getPermission(
          accessToken,
          folderId,
          userPermissionId,
        );
        if (EDIT_ROLES.has(folderPerm.role)) {
          return 'edit';
        }
        if (VIEW_ROLES.has(folderPerm.role)) {
          return 'view';
        }
      } catch {
        // Fall through to file permission / capabilities check.
      }
    }

    try {
      const filePerm = await getPermission(
        accessToken,
        file.id,
        userPermissionId,
      );
      if (EDIT_ROLES.has(filePerm.role)) {
        return 'edit';
      }
      if (VIEW_ROLES.has(filePerm.role)) {
        return 'view';
      }
    } catch {
      // Some read-only shares restrict permissions.get; fall back to capabilities.
    }
  }

  if (file.capabilities?.canEdit === true) {
    return 'edit';
  }
  if (file.capabilities?.canEdit === false) {
    return 'view';
  }
  return 'unknown';
}

