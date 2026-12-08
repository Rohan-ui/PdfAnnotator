import { useRef, useState, type ChangeEvent } from 'react';
import clsx from 'clsx';
import { putCachedPdf } from '../../../lib/idb';
import { cachePdfCoverFromBytes } from '../../../lib/pdfCover';
import { createFile } from '../../drive/driveClient';
import { ensureFolderPath } from '../../drive/folders';
import type { DriveFile } from '../../drive/types';

interface AddPdfButtonProps {
  accessToken: string;
  targetFolderId: string | null;
  onUploaded: (file: DriveFile) => void;
  onError: (message: string) => void;
}

export function AddPdfButton({
  accessToken,
  targetFolderId,
  onUploaded,
  onError,
}: AddPdfButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setIsUploading(true);
    try {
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
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to upload PDF');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => void handleFileChange(e)}
      />
      <button
        type="button"
        disabled={isUploading}
        onClick={() => inputRef.current?.click()}
        className={clsx(
          'rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors',
          isUploading ? 'cursor-not-allowed opacity-60' : 'hover:bg-blue-700',
        )}
      >
        {isUploading ? 'Uploading…' : 'Upload PDF'}
      </button>
    </>
  );
}
