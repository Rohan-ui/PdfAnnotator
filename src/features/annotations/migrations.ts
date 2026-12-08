import {
  CURRENT_SCHEMA_VERSION,
  type Annotation,
  type Bookmark,
  type Rect,
  type SidecarAnnotationFile,
} from '../../types/annotation';
import type { UserProfile } from '../../types/collaborator';

const KNOWN_TOP_LEVEL_KEYS = new Set([
  'schemaVersion',
  'pdfFileId',
  'authorId',
  'authorEmail',
  'authorName',
  'updatedAt',
  'annotations',
  'bookmarks',
]);

export interface MigratedSidecar {
  payload: SidecarAnnotationFile;
  unknownFields: Record<string, unknown>;
}

/**
 * Migrate any incoming sidecar JSON to CURRENT_SCHEMA_VERSION while
 * preserving unknown top-level and per-annotation fields from newer clients.
 */
export function migrateSidecarFile(
  raw: unknown,
  fallbackAuthor?: Partial<UserProfile>,
): MigratedSidecar {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid sidecar JSON format');
  }

  const record = raw as Record<string, unknown>;
  const unknownFields: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    if (!KNOWN_TOP_LEVEL_KEYS.has(key)) {
      unknownFields[key] = value;
    }
  }

  const rawVersion =
    typeof record.schemaVersion === 'number' ? record.schemaVersion : 0;

  const rawAnnotations = Array.isArray(record.annotations)
    ? record.annotations
    : [];

  const annotations: Annotation[] = rawAnnotations
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => migrateAnnotation(item, rawVersion));

  const rawBookmarks = Array.isArray(record.bookmarks) ? record.bookmarks : [];
  const bookmarks: Bookmark[] = rawBookmarks
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      ...item,
      id: typeof item.id === 'string' ? item.id : crypto.randomUUID(),
      page: Math.max(1, Number(item.page ?? 1)),
      label: typeof item.label === 'string' ? item.label : undefined,
      createdAt:
        typeof item.createdAt === 'string'
          ? item.createdAt
          : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
    }));

  const payload: SidecarAnnotationFile = {
    ...unknownFields,
    schemaVersion: Math.max(CURRENT_SCHEMA_VERSION, rawVersion),
    pdfFileId:
      typeof record.pdfFileId === 'string' && record.pdfFileId
        ? record.pdfFileId
        : undefined,
    authorId:
      typeof record.authorId === 'string' && record.authorId
        ? record.authorId
        : fallbackAuthor?.sub ?? 'unknown',
    authorEmail:
      typeof record.authorEmail === 'string' && record.authorEmail
        ? record.authorEmail
        : fallbackAuthor?.email ?? 'Unknown user',
    authorName:
      typeof record.authorName === 'string'
        ? record.authorName
        : fallbackAuthor?.name,
    updatedAt:
      typeof record.updatedAt === 'string'
        ? record.updatedAt
        : new Date().toISOString(),
    annotations,
    bookmarks,
  };

  return { payload, unknownFields };
}

function migrateAnnotation(
  raw: Record<string, unknown>,
  _schemaVersion: number,
): Annotation {
  const rawRects = Array.isArray(raw.rects) ? raw.rects : [];
  const rects: Rect[] = rawRects
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r) => ({
      x: Number(r.x ?? 0),
      y: Number(r.y ?? 0),
      // Upgrade v0 { width, height } rects if encountered.
      w: Number(r.w ?? r.width ?? 0),
      h: Number(r.h ?? r.height ?? 0),
    }));

  const anchorRaw =
    raw.textAnchor && typeof raw.textAnchor === 'object'
      ? (raw.textAnchor as Record<string, unknown>)
      : {};

  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id : crypto.randomUUID(),
    type: raw.type === 'comment' ? 'comment' : 'highlight',
    color: typeof raw.color === 'string' ? raw.color : undefined,
    comment: typeof raw.comment === 'string' ? raw.comment : undefined,
    textAnchor: {
      page: Number(anchorRaw.page ?? 1),
      itemIndex: Number(anchorRaw.itemIndex ?? 0),
      charStart: Number(anchorRaw.charStart ?? 0),
      charEnd: Number(anchorRaw.charEnd ?? 0),
      quote: typeof anchorRaw.quote === 'string' ? anchorRaw.quote : '',
      prefix: typeof anchorRaw.prefix === 'string' ? anchorRaw.prefix : '',
      suffix: typeof anchorRaw.suffix === 'string' ? anchorRaw.suffix : '',
    },
    rects,
    createdAt:
      typeof raw.createdAt === 'string'
        ? raw.createdAt
        : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

/**
 * Serialize a CollaboratorLayer back to JSON, preserving any unknown fields.
 */
export function serializeSidecarFile(params: {
  pdfFileId?: string;
  authorId: string;
  authorEmail: string;
  authorName?: string;
  annotations: Annotation[];
  bookmarks?: Bookmark[];
  unknownFields?: Record<string, unknown>;
  previousSchemaVersion?: number;
}): SidecarAnnotationFile {
  const {
    pdfFileId,
    authorId,
    authorEmail,
    authorName,
    annotations,
    bookmarks = [],
    unknownFields,
    previousSchemaVersion = CURRENT_SCHEMA_VERSION,
  } = params;

  return {
    ...(unknownFields ?? {}),
    schemaVersion: Math.max(CURRENT_SCHEMA_VERSION, previousSchemaVersion),
    ...(pdfFileId ? { pdfFileId } : {}),
    authorId,
    authorEmail,
    authorName,
    updatedAt: new Date().toISOString(),
    annotations,
    bookmarks,
  };
}

