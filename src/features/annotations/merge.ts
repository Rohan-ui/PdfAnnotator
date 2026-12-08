import { userHue } from '../../lib/hash';
import type { SidecarAnnotationFile } from '../../types/annotation';
import type { CollaboratorLayer, UserProfile } from '../../types/collaborator';
import type { DocumentModel } from '../../types/document';
import { textAnchorToRects } from '../pdf/anchors/textAnchorToRects';
import { createEmptyUserLayer } from './layers';

export interface LoadedSidecarEntry {
  sidecarFileId?: string;
  payload: SidecarAnnotationFile;
  unknownFields: Record<string, unknown>;
}

/**
 * Merge N collaborators' sidecar files into color-coded CollaboratorLayers,
 * ensuring the current user always has an editable layer and missing rects are recomputed.
 */
export function mergeSidecarsIntoLayers(params: {
  entries: LoadedSidecarEntry[];
  currentUser: UserProfile | null;
  savedVisibility: Record<string, boolean>;
  documentModel?: DocumentModel | null;
}): CollaboratorLayer[] {
  const { entries, currentUser, savedVisibility, documentModel } = params;
  const byAuthor = new Map<string, CollaboratorLayer>();

  for (const entry of entries) {
    const { payload, sidecarFileId, unknownFields } = entry;
    const authorId = payload.authorId;
    const normalizedAnnotations = payload.annotations.map((ann) => ({
      ...ann,
      rects:
        ann.rects.length > 0
          ? ann.rects
          : documentModel
            ? textAnchorToRects(documentModel, ann.textAnchor)
            : [],
    }));

    const incomingBookmarks = payload.bookmarks ?? [];

    const existing = byAuthor.get(authorId);
    if (existing) {
      const seen = new Set(existing.annotations.map((a) => a.id));
      for (const ann of normalizedAnnotations) {
        if (!seen.has(ann.id)) {
          existing.annotations.push(ann);
        }
      }
      const seenBookmarks = new Set(existing.bookmarks.map((b) => b.id));
      for (const bm of incomingBookmarks) {
        if (!seenBookmarks.has(bm.id)) {
          existing.bookmarks.push(bm);
        }
      }
      if (!existing.sidecarFileId && sidecarFileId) {
        existing.sidecarFileId = sidecarFileId;
      }
      continue;
    }

    byAuthor.set(authorId, {
      authorId,
      authorEmail: payload.authorEmail,
      authorName: payload.authorName,
      hue: userHue(authorId),
      visible: savedVisibility[authorId] ?? true,
      updatedAt: payload.updatedAt,
      sidecarFileId,
      unknownFields,
      annotations: normalizedAnnotations,
      bookmarks: [...incomingBookmarks].sort((a, b) => a.page - b.page),
    });
  }

  if (currentUser && !byAuthor.has(currentUser.sub)) {
    byAuthor.set(
      currentUser.sub,
      createEmptyUserLayer({
        authorId: currentUser.sub,
        authorEmail: currentUser.email,
        authorName: currentUser.name,
        visible: savedVisibility[currentUser.sub] ?? true,
      }),
    );
  }

  return Array.from(byAuthor.values()).sort((a, b) => {
    if (currentUser) {
      if (a.authorId === currentUser.sub) return -1;
      if (b.authorId === currentUser.sub) return 1;
    }
    return a.authorEmail.localeCompare(b.authorEmail);
  });
}
