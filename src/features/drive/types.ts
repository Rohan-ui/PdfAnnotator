export interface DriveUser {
  displayName?: string;
  emailAddress?: string;
  permissionId?: string;
  photoLink?: string;
  me?: boolean;
}

export interface DrivePermission {
  id: string;
  type: 'user' | 'group' | 'domain' | 'anyone' | string;
  role: 'owner' | 'organizer' | 'fileOrganizer' | 'writer' | 'commenter' | 'reader' | string;
  emailAddress?: string;
  displayName?: string;
}

export interface DriveCapabilities {
  canEdit?: boolean;
  canComment?: boolean;
  canAddChildren?: boolean;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  modifiedTime?: string;
  size?: string;
  shared?: boolean;
  owners?: DriveUser[];
  capabilities?: DriveCapabilities;
}

export interface DriveFileListResponse {
  files: DriveFile[];
  nextPageToken?: string;
}

export interface ListFilesOptions {
  q?: string;
  pageSize?: number;
  pageToken?: string;
  fields?: string;
  orderBy?: string;
}

export interface CreateFileParams {
  name: string;
  mimeType: string;
  parents?: string[];
  content?: Blob | ArrayBuffer | string;
}

export interface UpdateFileParams {
  fileId: string;
  mimeType: string;
  content: Blob | ArrayBuffer | string;
}
