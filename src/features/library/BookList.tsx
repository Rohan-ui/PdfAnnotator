import type { BookReadingState } from '../../lib/idb';
import { computeProgressPct, formatReadingDuration } from '../../lib/readingStats';
import type { DriveFile } from '../drive/types';
import { PdfCoverThumbnail } from './PdfCoverThumbnail';

interface BookListProps {
  accessToken: string;
  files: DriveFile[];
  readingStates?: Map<string, BookReadingState>;
  emptyMessage: string;
  showOwnerEmail?: boolean;
  onOpenBook: (file: DriveFile) => void;
  onRemoveBook?: (fileId: string) => void;
}

export function BookList({
  accessToken,
  files,
  readingStates,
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
        const reading = readingStates?.get(file.id);
        const hasProgress = Boolean(reading && reading.totalPages > 0);
        const progressPct = hasProgress
          ? computeProgressPct(reading!.lastPage, reading!.totalPages)
          : 0;
        const hasResumableState = Boolean(
          reading && (reading.lastPage > 1 || reading.totalReadingMs >= 1000),
        );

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

                {hasProgress && reading && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all dark:bg-blue-500"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
                      <span>
                        p.{reading.lastPage}/{reading.totalPages} · {progressPct}%
                      </span>
                      {reading.totalReadingMs >= 1000 && (
                        <span>{formatReadingDuration(reading.totalReadingMs)}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </button>

            <div className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 py-2 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onOpenBook(file)}
                className="flex-1 rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-700 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                {hasResumableState ? 'Continue' : 'Open'}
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
