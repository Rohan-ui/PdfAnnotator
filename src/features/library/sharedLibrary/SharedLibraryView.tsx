import type { BookReadingState } from '../../../lib/idb';
import { isPickerConfigured } from '../../drive/picker';
import type { DriveFile } from '../../drive/types';
import { BookList } from '../BookList';
import { AddSharedButton } from './AddSharedButton';

interface SharedLibraryViewProps {
  accessToken: string;
  sharedFiles: DriveFile[];
  readingStates?: Map<string, BookReadingState>;
  onAddedShared: (file: DriveFile) => void;
  onRemoveShared: (fileId: string) => void;
  onOpenBook: (file: DriveFile) => void;
  onError: (message: string) => void;
}

export function SharedLibraryView({
  accessToken,
  sharedFiles,
  readingStates,
  onAddedShared,
  onRemoveShared,
  onOpenBook,
  onError,
}: SharedLibraryViewProps) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Shared with Me (Google Picker)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Under <code>drive.file</code>, shared PDFs appear here after you
            pick them.
          </p>
        </div>
        <AddSharedButton
          accessToken={accessToken}
          onAdded={onAddedShared}
          onError={onError}
        />
      </div>

      {!isPickerConfigured() && (
        <p className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          Add <code>VITE_GOOGLE_API_KEY</code> and{' '}
          <code>VITE_GOOGLE_APP_ID</code> to <code>.env.local</code> to pick
          shared files from collaborators.
        </p>
      )}

      <BookList
        accessToken={accessToken}
        files={sharedFiles}
        readingStates={readingStates}
        showOwnerEmail
        emptyMessage="No shared PDFs added yet. Click Add shared file to select a PDF shared with your Google account."
        onOpenBook={onOpenBook}
        onRemoveBook={onRemoveShared}
      />
    </section>
  );
}
