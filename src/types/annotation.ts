/**
 * Axis-aligned bounding box in top-left PDF page user-space coordinates (scale 1).
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Canonical text-anchored location within DocumentModel.
 * This is the source of truth; rects are a recomputable cache.
 */
export interface TextAnchor {
  /** 1-based PDF page number. */
  page: number;
  /** Index within that page's TextItem[] in reading order. */
  itemIndex: number;
  /** Inclusive start character offset within DocumentModel.fullText. */
  charStart: number;
  /** Exclusive end character offset within DocumentModel.fullText. */
  charEnd: number;
  /** Exact normalized text covered by this anchor. */
  quote: string;
  /** Preceding context for disambiguation / fuzzy re-anchoring. */
  prefix: string;
  /** Following context for disambiguation / fuzzy re-anchoring. */
  suffix: string;
}

export type AnnotationType = 'highlight' | 'comment';

export interface Annotation {
  id: string;
  type: AnnotationType;
  /** Optional custom highlight hex color; falls back to author hue when omitted. */
  color?: string;
  comment?: string;
  /** Canonical text anchor — never replaced by screen pixels. */
  textAnchor: TextAnchor;
  /** Cached bounding boxes for fast PageView rendering; recomputable from textAnchor. */
  rects: Rect[];
  createdAt: string;
  updatedAt?: string;
  /** Preserve unknown fields from newer clients. */
  [extra: string]: unknown;
}

export interface Bookmark {
  id: string;
  /** 1-based PDF page number. */
  page: number;
  label?: string;
  createdAt: string;
  updatedAt?: string;
  [extra: string]: unknown;
}

export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Per-user sidecar JSON file stored under annotations/<userId>.json next to the PDF.
 * Last-write-wins within a single user's file; unknown fields are preserved on write.
 */
export interface SidecarAnnotationFile {
  schemaVersion: number;
  pdfFileId?: string;
  authorId: string;
  authorEmail: string;
  authorName?: string;
  updatedAt: string;
  annotations: Annotation[];
  bookmarks?: Bookmark[];
  [extra: string]: unknown;
}
