import { putCachedPdf } from '../../../lib/idb';
import { cachePdfCoverFromBytes } from '../../../lib/pdfCover';
import { createFile } from '../../drive/driveClient';
import { ensureFolderPath } from '../../drive/folders';
import type { DriveFile } from '../../drive/types';

export function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

/**
 * Upload one or more local PDF files into the active Drive folder (or a per-book
 * folder under PdfAnnotator when uploading at root) and warm local caches.
 */
export async function uploadPdfFiles(params: {
  accessToken: string;
  targetFolderId: string | null;
  files: File[];
  onUploaded: (file: DriveFile) => void;
}): Promise<void> {
  const { accessToken, targetFolderId, files, onUploaded } = params;
  const pdfs = files.filter(isPdfFile);
  if (pdfs.length === 0) {
    throw new Error('Please choose a PDF file (.pdf).');
  }

  for (const file of pdfs) {
    const pdfBytes = await file.arrayBuffer();
    let parentId = targetFolderId;
    if (!parentId) {
      const folderName = file.name.replace(/\.pdf$/i, '') || 'Untitled';
      const bookFolder = await ensureFolderPath(accessToken, [
        'PdfAnnotator',
        folderName,
      ]);
      parentId = bookFolder.id;
    }

    const created = await createFile(accessToken, {
      name: file.name,
      mimeType: file.type || 'application/pdf',
      parents: [parentId],
      content: file,
    });

    await putCachedPdf({
      fileId: created.id,
      name: created.name,
      modifiedTime: created.modifiedTime,
      data: pdfBytes,
      cachedAt: Date.now(),
    });
    await cachePdfCoverFromBytes(created.id, created.modifiedTime, pdfBytes);

    onUploaded(created);
  }
}

