import type { UserProfile } from '../../types/collaborator';
import { useAuthStore } from '../auth/useAuth';
import type {
  CreateFileParams,
  DriveFile,
  DriveFileListResponse,
  DrivePermission,
  DriveUser,
  ListFilesOptions,
  UpdateFileParams,
} from './types';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API_BASE = 'https://www.googleapis.com/upload/drive/v3';

const DEFAULT_FILE_FIELDS =
  'id, name, mimeType, parents, modifiedTime, size, shared, owners(displayName, emailAddress, permissionId, photoLink, me), capabilities(canEdit, canComment, canAddChildren)';

export class DriveApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

function authHeaders(accessToken: string, extra?: HeadersInit): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

async function driveFetch(
  input: string,
  init: RequestInit,
  actionLabel: string,
): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status === 401) {
    useAuthStore.getState().markSessionExpired();
  }
  if (!response.ok) {
    const errorText = await response.text();
    throw new DriveApiError(
      response.status,
      `${actionLabel} (${response.status}): ${errorText}`,
    );
  }
  return response;
}

/**
 * Resolve current Google user's immutable permissionId, email, and displayName
 * using only the drive.file scope.
 */
export async function getAboutUser(accessToken: string): Promise<UserProfile> {
  const response = await driveFetch(
    `${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress,permissionId,photoLink)`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive about.get failed',
  );

  const data = (await response.json()) as { user?: DriveUser };
  const user = data.user;
  if (!user?.permissionId || !user.emailAddress) {
    throw new Error('Drive about.get did not return user identity');
  }

  return {
    sub: user.permissionId,
    email: user.emailAddress,
    name: user.displayName,
    picture: user.photoLink,
  };
}

/**
 * List files visible to this app under the drive.file scope.
 */
export async function listFiles(
  accessToken: string,
  options: ListFilesOptions = {},
): Promise<DriveFileListResponse> {
  const params = new URLSearchParams({
    q: options.q ?? 'trashed = false',
    pageSize: String(options.pageSize ?? 100),
    fields:
      options.fields ?? `nextPageToken, files(${DEFAULT_FILE_FIELDS})`,
    orderBy: options.orderBy ?? 'modifiedTime desc',
  });

  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const response = await driveFetch(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive files.list failed',
  );

  return (await response.json()) as DriveFileListResponse;
}

export async function getFileMetadata(
  accessToken: string,
  fileId: string,
): Promise<DriveFile> {
  const params = new URLSearchParams({ fields: DEFAULT_FILE_FIELDS });
  const response = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive files.get metadata failed',
  );

  return (await response.json()) as DriveFile;
}

export async function downloadFile(
  accessToken: string,
  fileId: string,
): Promise<ArrayBuffer> {
  const response = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive files.get media failed',
  );

  return response.arrayBuffer();
}

export async function createFile(
  accessToken: string,
  params: CreateFileParams,
): Promise<DriveFile> {
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: params.name,
    mimeType: params.mimeType,
  };
  if (params.parents?.length) {
    metadata.parents = params.parents;
  }

  // Metadata-only creation (used for folders).
  if (params.content === undefined) {
    const query = new URLSearchParams({ fields: DEFAULT_FILE_FIELDS });
    const response = await driveFetch(
      `${DRIVE_API_BASE}/files?${query.toString()}`,
      {
        method: 'POST',
        headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(metadata),
      },
      'Drive files.create metadata failed',
    );
    return (await response.json()) as DriveFile;
  }

  const boundary = `pdfannotator_${crypto.randomUUID()}`;
  const body = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      params.content,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` },
  );

  const query = new URLSearchParams({
    uploadType: 'multipart',
    fields: DEFAULT_FILE_FIELDS,
  });

  const response = await driveFetch(
    `${DRIVE_UPLOAD_API_BASE}/files?${query.toString()}`,
    {
      method: 'POST',
      headers: authHeaders(accessToken, {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      }),
      body,
    },
    'Drive files.create multipart failed',
  );

  return (await response.json()) as DriveFile;
}

export async function updateFile(
  accessToken: string,
  params: UpdateFileParams,
): Promise<DriveFile> {
  const query = new URLSearchParams({
    uploadType: 'media',
    fields: DEFAULT_FILE_FIELDS,
  });

  const response = await driveFetch(
    `${DRIVE_UPLOAD_API_BASE}/files/${encodeURIComponent(params.fileId)}?${query.toString()}`,
    {
      method: 'PATCH',
      headers: authHeaders(accessToken, {
        'Content-Type': params.mimeType,
      }),
      body: params.content,
    },
    'Drive files.update failed',
  );

  return (await response.json()) as DriveFile;
}

export async function deleteFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(accessToken),
    },
    'Drive files.delete failed',
  );
}

export async function listPermissions(
  accessToken: string,
  fileId: string,
): Promise<DrivePermission[]> {
  const params = new URLSearchParams({
    fields: 'permissions(id, type, role, emailAddress, displayName)',
  });
  const response = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions?${params.toString()}`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive permissions.list failed',
  );

  const data = (await response.json()) as { permissions?: DrivePermission[] };
  return data.permissions ?? [];
}

export async function getPermission(
  accessToken: string,
  fileId: string,
  permissionId: string,
): Promise<DrivePermission> {
  const params = new URLSearchParams({
    fields: 'id, type, role, emailAddress, displayName',
  });
  const response = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}?${params.toString()}`,
    {
      method: 'GET',
      headers: authHeaders(accessToken),
    },
    'Drive permissions.get failed',
  );

  return (await response.json()) as DrivePermission;
}
