import { create } from 'zustand';
import type { Annotation, Bookmark } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';

export type SyncStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

interface AnnotationsState {
  pdfFileId: string | null;
  pdfFileName: string | null;
  currentUserId: string | null;
  layers: CollaboratorLayer[];
  selectedAnnotationId: string | null;
  syncStatus: SyncStatus;
  syncError: string | null;

  openPdfLayers: (params: {
    pdfFileId: string;
    pdfFileName: string;
    currentUserId: string | null;
    layers: CollaboratorLayer[];
  }) => void;
  addAnnotation: (annotation: Annotation) => void;
  updateAnnotationComment: (id: string, comment: string) => void;
  updateAnnotationColor: (id: string, color: string) => void;
  deleteAnnotation: (id: string) => void;
  toggleBookmark: (page: number, label?: string) => void;
  updateBookmarkLabel: (id: string, label: string) => void;
  deleteBookmark: (id: string) => void;
  toggleLayerVisibility: (authorId: string) => void;
  setLayerSidecarFileId: (authorId: string, sidecarFileId: string) => void;
  selectAnnotation: (id: string | null) => void;
  setSyncStatus: (status: SyncStatus, error?: string | null) => void;
  reset: () => void;
}

export const useAnnotationsStore = create<AnnotationsState>((set) => ({
  pdfFileId: null,
  pdfFileName: null,
  currentUserId: null,
  layers: [],
  selectedAnnotationId: null,
  syncStatus: 'idle',
  syncError: null,

  openPdfLayers: ({ pdfFileId, pdfFileName, currentUserId, layers }) =>
    set({
      pdfFileId,
      pdfFileName,
      currentUserId,
      layers,
      selectedAnnotationId: null,
      syncStatus: 'idle',
      syncError: null,
    }),

  addAnnotation: (annotation) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: annotation.createdAt,
              annotations: [...layer.annotations, annotation],
            }
          : layer,
      ),
      selectedAnnotationId: annotation.id,
    })),

  updateAnnotationComment: (id, comment) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: new Date().toISOString(),
              annotations: layer.annotations.map((ann) =>
                ann.id === id
                  ? { ...ann, comment, updatedAt: new Date().toISOString() }
                  : ann,
              ),
            }
          : layer,
      ),
    })),

  updateAnnotationColor: (id, color) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: new Date().toISOString(),
              annotations: layer.annotations.map((ann) =>
                ann.id === id
                  ? { ...ann, color, updatedAt: new Date().toISOString() }
                  : ann,
              ),
            }
          : layer,
      ),
    })),

  deleteAnnotation: (id) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: new Date().toISOString(),
              annotations: layer.annotations.filter((ann) => ann.id !== id),
            }
          : layer,
      ),
      selectedAnnotationId:
        state.selectedAnnotationId === id ? null : state.selectedAnnotationId,
    })),

  toggleBookmark: (page, label) =>
    set((state) => ({
      layers: state.layers.map((layer) => {
        if (layer.authorId !== state.currentUserId) {
          return layer;
        }
        const now = new Date().toISOString();
        const existing = layer.bookmarks.find((b) => b.page === page);
        if (existing) {
          return {
            ...layer,
            updatedAt: now,
            bookmarks: layer.bookmarks.filter((b) => b.id !== existing.id),
          };
        }
        const nextBookmark: Bookmark = {
          id: crypto.randomUUID(),
          page,
          label: label?.trim() || `Page ${page}`,
          createdAt: now,
          updatedAt: now,
        };
        return {
          ...layer,
          updatedAt: now,
          bookmarks: [...layer.bookmarks, nextBookmark].sort(
            (a, b) => a.page - b.page,
          ),
        };
      }),
    })),

  updateBookmarkLabel: (id, label) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: new Date().toISOString(),
              bookmarks: layer.bookmarks.map((b) =>
                b.id === id
                  ? { ...b, label, updatedAt: new Date().toISOString() }
                  : b,
              ),
            }
          : layer,
      ),
    })),

  deleteBookmark: (id) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === state.currentUserId
          ? {
              ...layer,
              updatedAt: new Date().toISOString(),
              bookmarks: layer.bookmarks.filter((b) => b.id !== id),
            }
          : layer,
      ),
    })),

  toggleLayerVisibility: (authorId) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === authorId
          ? { ...layer, visible: !layer.visible }
          : layer,
      ),
    })),

  setLayerSidecarFileId: (authorId, sidecarFileId) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.authorId === authorId ? { ...layer, sidecarFileId } : layer,
      ),
    })),

  selectAnnotation: (selectedAnnotationId) => set({ selectedAnnotationId }),

  setSyncStatus: (syncStatus, syncError = null) =>
    set({ syncStatus, syncError }),

  reset: () =>
    set({
      pdfFileId: null,
      pdfFileName: null,
      currentUserId: null,
      layers: [],
      selectedAnnotationId: null,
      syncStatus: 'idle',
      syncError: null,
    }),
}));
