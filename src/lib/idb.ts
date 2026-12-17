import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DriveFile } from '../features/drive/types';
import type { SidecarAnnotationFile } from '../types/annotation';
import type {
  DictionaryEntry,
  WordNetPack,
} from '../features/dictionary/types';

export interface CachedPdfRecord {
  fileId: string;
  name: string;
  modifiedTime?: string;
  data: ArrayBuffer;
  cachedAt: number;
}

export interface CachedSidecarRecord {
  /** Composite key `${pdfFileId}:${authorId}` */
  cacheKey: string;
  pdfFileId: string;
  authorId: string;
  sidecarFileId?: string;
  syncedDriveFileId?: string;
  modifiedTime?: string;
  payload: SidecarAnnotationFile;
  cachedAt: number;
}

export interface SharedLibraryRecord {
  fileId: string;
  file: DriveFile;
  addedAt: number;
}

export interface LayerVisibilityRecord {
  pdfFileId: string;
  visibility: Record<string, boolean>;
  updatedAt: number;
}

export interface CachedCoverRecord {
  fileId: string;
  modifiedTime?: string;
  dataUrl: string;
  cachedAt: number;
}

export interface DailyBookActivity {
  readingMs: number;
  pages: number[];
}

export interface BookReadingState {
  fileId: string;
  lastPage: number;
  furthestPage: number;
  totalPages: number;
  lastScale?: number;
  lastView?: 'page' | 'reflow';
  totalReadingMs: number;
  lastOpenedAt: number;
  updatedAt: number;
  dailyActivity?: Record<string, DailyBookActivity>;
  /** True when local edits have not yet been batch-synced to Drive. */
  dirty?: boolean;
}

interface PdfAnnotatorDB extends DBSchema {
  pdfs: {
    key: string;
    value: CachedPdfRecord;
  };
  sidecars: {
    key: string;
    value: CachedSidecarRecord;
    indexes: { 'by-pdf': string };
  };
  sharedLibrary: {
    key: string;
    value: SharedLibraryRecord;
  };
  layerVisibility: {
    key: string;
    value: LayerVisibilityRecord;
  };
  covers: {
    key: string;
    value: CachedCoverRecord;
  };
  readingState: {
    key: string;
    value: BookReadingState;
  };
  dictionaryPack: {
    key: string;
    value: WordNetPack;
  };
  dictionaryEntries: {
    key: string;
    value: DictionaryEntry;
  };
}

const DB_NAME = 'pdf-annotator-byoc';
const DB_VERSION = 5;

let dbPromise: Promise<IDBPDatabase<PdfAnnotatorDB>> | null = null;

function getDb(): Promise<IDBPDatabase<PdfAnnotatorDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PdfAnnotatorDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('pdfs')) {
          db.createObjectStore('pdfs', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('sidecars')) {
          const store = db.createObjectStore('sidecars', { keyPath: 'cacheKey' });
          store.createIndex('by-pdf', 'pdfFileId');
        }
        if (!db.objectStoreNames.contains('sharedLibrary')) {
          db.createObjectStore('sharedLibrary', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('layerVisibility')) {
          db.createObjectStore('layerVisibility', { keyPath: 'pdfFileId' });
        }
        if (!db.objectStoreNames.contains('covers')) {
          db.createObjectStore('covers', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('readingState')) {
          db.createObjectStore('readingState', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('dictionaryPack')) {
          db.createObjectStore('dictionaryPack', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('dictionaryEntries')) {
          db.createObjectStore('dictionaryEntries', { keyPath: 'word' });
        }
      },
    });
  }
  return dbPromise;
}

export async function getCachedPdf(fileId: string): Promise<CachedPdfRecord | undefined> {
  const db = await getDb();
  return db.get('pdfs', fileId);
}

export async function putCachedPdf(record: CachedPdfRecord): Promise<void> {
  const db = await getDb();
  await db.put('pdfs', record);
}

export async function getCachedCover(
  fileId: string,
): Promise<CachedCoverRecord | undefined> {
  const db = await getDb();
  return db.get('covers', fileId);
}

export async function putCachedCover(record: CachedCoverRecord): Promise<void> {
  const db = await getDb();
  await db.put('covers', record);
}

export async function getCachedSidecarsForPdf(
  pdfFileId: string,
): Promise<CachedSidecarRecord[]> {
  const db = await getDb();
  return db.getAllFromIndex('sidecars', 'by-pdf', pdfFileId);
}

export async function listAllCachedSidecars(): Promise<CachedSidecarRecord[]> {
  const db = await getDb();
  return db.getAll('sidecars');
}

export async function putCachedSidecar(
  record: Omit<CachedSidecarRecord, 'cacheKey'>,
): Promise<void> {
  const db = await getDb();
  await db.put('sidecars', {
    ...record,
    cacheKey: `${record.pdfFileId}:${record.authorId}`,
  });
}

export async function listSharedLibraryFiles(): Promise<DriveFile[]> {
  const db = await getDb();
  const records = await db.getAll('sharedLibrary');
  records.sort((a, b) => b.addedAt - a.addedAt);
  return records.map((r) => r.file);
}

export async function addSharedLibraryFile(file: DriveFile): Promise<void> {
  const db = await getDb();
  await db.put('sharedLibrary', {
    fileId: file.id,
    file,
    addedAt: Date.now(),
  });
}

export async function removeSharedLibraryFile(fileId: string): Promise<void> {
  const db = await getDb();
  await db.delete('sharedLibrary', fileId);
}

export async function getLayerVisibility(
  pdfFileId: string,
): Promise<Record<string, boolean>> {
  const db = await getDb();
  const rec = await db.get('layerVisibility', pdfFileId);
  return rec?.visibility ?? {};
}

export async function setLayerVisibility(
  pdfFileId: string,
  visibility: Record<string, boolean>,
): Promise<void> {
  const db = await getDb();
  await db.put('layerVisibility', {
    pdfFileId,
    visibility,
    updatedAt: Date.now(),
  });
}

export async function getReadingState(
  fileId: string,
): Promise<BookReadingState | undefined> {
  const db = await getDb();
  return db.get('readingState', fileId);
}

export async function putReadingState(record: BookReadingState): Promise<void> {
  const db = await getDb();
  await db.put('readingState', record);
}

export async function listReadingStates(): Promise<Map<string, BookReadingState>> {
  const db = await getDb();
  const all = await db.getAll('readingState');
  return new Map(all.map((rec) => [rec.fileId, rec]));
}

export async function getDictionaryPack(): Promise<WordNetPack | undefined> {
  const db = await getDb();
  return db.get('dictionaryPack', 'wordnet-en');
}

export async function putDictionaryPack(pack: WordNetPack): Promise<void> {
  const db = await getDb();
  await db.put('dictionaryPack', pack);
}

export async function clearDictionaryPack(): Promise<void> {
  const db = await getDb();
  await db.delete('dictionaryPack', 'wordnet-en');
}

export async function getCachedDictionaryEntry(
  word: string,
): Promise<DictionaryEntry | undefined> {
  const db = await getDb();
  return db.get('dictionaryEntries', word);
}

export async function putCachedDictionaryEntry(
  entry: DictionaryEntry,
): Promise<void> {
  const db = await getDb();
  await db.put('dictionaryEntries', entry);
}

export async function clearCachedDictionaryEntries(): Promise<void> {
  const db = await getDb();
  await db.clear('dictionaryEntries');
}

/**
 * Best-effort read from the earlier single-user DB ('pdf-annotator-cache')
 * so notes saved before the BYOC multi-user upgrade are automatically recovered.
 */
export async function getLegacyCachedAnnotations(
  pdfFileId: string,
): Promise<{ sidecarFileId?: string; payload: unknown } | undefined> {
  try {
    if (typeof indexedDB === 'undefined') {
      return undefined;
    }
    if (typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      if (!dbs.some((d) => d.name === 'pdf-annotator-cache')) {
        return undefined;
      }
    }
    const legacyDb = await openDB('pdf-annotator-cache', 1);
    if (!legacyDb.objectStoreNames.contains('annotations')) {
      legacyDb.close();
      return undefined;
    }
    const rec = (await legacyDb.get('annotations', pdfFileId)) as
      | { sidecarFileId?: string; payload: unknown }
      | undefined;
    legacyDb.close();
    return rec;
  } catch {
    return undefined;
  }
}
