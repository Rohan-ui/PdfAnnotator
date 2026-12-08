import type { DriveFile } from '../drive/types';
import { PdfCoverThumbnail } from './PdfCoverThumbnail';

interface BookListProps {
  accessToken: string;
  files: DriveFile[];
  emptyMessage: string;
  showOwnerEmail?: boolean;
  onOpenBook: (file: DriveFile) => void;
  onRemoveBook?: (fileId: string) => void;
}

export function BookList({
  accessToken,
  files,
  emptyMessage,
  showOwnerEmail = false,
  onOpenBook,
  onRemoveBook,
}: BookListProps) {
  if (files.length === 0) {
    return (
      <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {files.map((file) => {
        const ownerEmail =
          file.owners?.[0]?.emailAddress ?? file.owners?.[0]?.displayName;
        return (
          <li
            key={file.id}
            className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => onOpenBook(file)}
              className="flex flex-1 flex-col text-left focus:outline-none"
            >
              <PdfCoverThumbnail
                accessToken={accessToken}
                file={file}
                className="aspect-[3/4] w-full border-b border-slate-100 dark:border-slate-800"
              />
              <div className="w-full p-2.5">
                <p className="line-clamp-2 text-xs font-semibold text-slate-800 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                  {file.name}
                </p>
                <p className="mt-1 truncate text-[10px] text-slate-400 dark:text-slate-500">
                  {showOwnerEmail && ownerEmail
                    ? `Owner: ${ownerEmail}`
                    : file.modifiedTime
                      ? new Date(file.modifiedTime).toLocaleDateString()
                      : 'Google Drive PDF'}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 py-2 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onOpenBook(file)}
                className="flex-1 rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                Open
              </button>
              {onRemoveBook && (
                <button
                  type="button"
                  onClick={() => onRemoveBook(file.id)}
                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Remove
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
