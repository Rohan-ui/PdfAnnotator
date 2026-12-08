import { downloadFile } from '../features/drive/driveClient';
import type { DriveFile } from '../features/drive/types';
import {
  buildPdfDocumentParams,
  ensurePdfWorkerConfigured,
} from '../features/pdf/pdfWorker';
import {
  getCachedCover,
  getCachedPdf,
  putCachedCover,
  putCachedPdf,
} from './idb';

const inFlightCovers = new Map<string, Promise<string | null>>();
const MAX_CONCURRENT = 2;
let activeCount = 0;
const queue: Array<() => void> = [];

function runLimited<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeCount += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount -= 1;
          const next = queue.shift();
          next?.();
        });
    };
    if (activeCount < MAX_CONCURRENT) {
      start();
    } else {
      queue.push(start);
    }
  });
}

export async function renderCoverDataUrlFromBytes(
  pdfBytes: ArrayBuffer,
  targetWidth = 220,
): Promise<string> {
  const pdfjsLib = ensurePdfWorkerConfigured();
  const loadingTask = pdfjsLib.getDocument(
    buildPdfDocumentParams(new Uint8Array(pdfBytes.slice(0))),
  );

  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.max(0.2, targetWidth / Math.max(1, baseViewport.width));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    void loadingTask.destroy();
  }
}

export async function cachePdfCoverFromBytes(
  fileId: string,
  modifiedTime: string | undefined,
  pdfBytes: ArrayBuffer,
): Promise<string | null> {
  try {
    const dataUrl = await renderCoverDataUrlFromBytes(pdfBytes);
    await putCachedCover({
      fileId,
      modifiedTime,
      dataUrl,
      cachedAt: Date.now(),
    });
    return dataUrl;
  } catch {
    return null;
  }
}

export function getOrGeneratePdfCover(params: {
  accessToken: string;
  file: DriveFile;
}): Promise<string | null> {
  const { accessToken, file } = params;
  const cacheKey = `${file.id}:${file.modifiedTime ?? ''}`;
  const existing = inFlightCovers.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = runLimited(async () => {
    const cachedCover = await getCachedCover(file.id);
    if (
      cachedCover &&
      (!file.modifiedTime || cachedCover.modifiedTime === file.modifiedTime)
    ) {
      return cachedCover.dataUrl;
    }

    const cachedPdf = await getCachedPdf(file.id);
    let pdfBytes: ArrayBuffer;
    if (
      cachedPdf &&
      (!file.modifiedTime || cachedPdf.modifiedTime === file.modifiedTime)
    ) {
      pdfBytes = cachedPdf.data;
    } else {
      pdfBytes = await downloadFile(accessToken, file.id);
      await putCachedPdf({
        fileId: file.id,
        name: file.name,
        modifiedTime: file.modifiedTime,
        data: pdfBytes,
        cachedAt: Date.now(),
      });
    }

    return cachePdfCoverFromBytes(file.id, file.modifiedTime, pdfBytes);
  })
    .catch(() => null)
    .finally(() => {
      inFlightCovers.delete(cacheKey);
    });

  inFlightCovers.set(cacheKey, promise);
  return promise;
}

