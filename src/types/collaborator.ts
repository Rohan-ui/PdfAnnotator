import type { Annotation, Bookmark } from './annotation';

export interface UserProfile {
  /** Immutable Google account identifier ("sub" or Drive permissionId). */
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

export type AccessCapability = 'edit' | 'view' | 'unknown';

export interface CollaboratorLayer {
  authorId: string;
  authorEmail: string;
  authorName?: string;
  hue: number;
  visible: boolean;
  updatedAt: string;
  sidecarFileId?: string;
  /** Preserved unknown top-level fields from this author's sidecar JSON. */
  unknownFields?: Record<string, unknown>;
  annotations: Annotation[];
  bookmarks: Bookmark[];
}

