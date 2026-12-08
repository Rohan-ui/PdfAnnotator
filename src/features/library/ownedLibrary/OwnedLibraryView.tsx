import { useMemo, useState } from 'react';
import clsx from 'clsx';
import type { BookReadingState } from '../../../lib/idb';
import { createFile } from '../../drive/driveClient';
import { FOLDER_MIME_TYPE } from '../../drive/folders';
import { isPickerConfigured, pickDrivePdf } from '../../drive/picker';
import type { DriveFile } from '../../drive/types';
import { ANNOTATIONS_SUBFOLDER } from '../../annotations/sidecar';
import { BookList } from '../BookList';
import { PdfCoverThumbnail } from '../PdfCoverThumbnail';
import { AddPdfButton } from './AddPdfButton';

interface OwnedLibraryViewProps {
  accessToken: string;
  files: DriveFile[];
  readingStates?: Map<string, BookReadingState>;
  activeFolderId: string | null;
  isLoading: boolean;
  error: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onRefresh: () => void;
  onUploaded: (file: DriveFile) => void;
  onOpenBook: (file: DriveFile) => void;
  onError: (message: string) => void;
}

export function OwnedLibraryView({
  accessToken,
  files,
  readingStates,
  activeFolderId,
  isLoading,
  error,
  onSelectFolder,
  onRefresh,
  onUploaded,
  onOpenBook,
  onError,
}: OwnedLibraryViewProps) {
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [isPicking, setIsPicking] = useState(false);

  const allFolders = useMemo(
    () =>
      files.filter(
        (file) =>
          file.mimeType === FOLDER_MIME_TYPE &&
          !file.shared &&
          file.name !== ANNOTATIONS_SUBFOLDER &&
          !/^[a-zA-Z0-9_-]{20,}$/.test(file.name),
      ),
    [files],
  );

  const folderById = useMemo(
    () => new Map(allFolders.map((folder) => [folder.id, folder])),
    [allFolders],
  );

  const ownedPdfs = useMemo(
    () => files.filter((file) => file.mimeType === 'application/pdf' && !file.shared),
    [files],
  );

  // Derive breadcrumb trail from activeFolderId through parent IDs.
  const breadcrumbs = useMemo(() => {
    const chain: DriveFile[] = [];
    const seen = new Set<string>();
    let cursor = activeFolderId ? folderById.get(activeFolderId) : undefined;
    while (cursor && !seen.has(cursor.id)) {
      chain.unshift(cursor);
      seen.add(cursor.id);
      const parentId = cursor.parents?.find((pid) => folderById.has(pid));
      cursor = parentId ? folderById.get(parentId) : undefined;
    }
    return chain;
  }, [activeFolderId, folderById]);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? null;

  const visibleFolders = useMemo(() => {
    if (currentFolder) {
      return allFolders.filter((f) => f.parents?.includes(currentFolder.id));
    }
    return allFolders.filter(
      (f) => !f.parents?.some((pid) => folderById.has(pid)),
    );
  }, [allFolders, currentFolder, folderById]);

  const visiblePdfs = useMemo(() => {
    if (currentFolder) {
      return ownedPdfs.filter((f) => f.parents?.includes(currentFolder.id));
    }
    return ownedPdfs.filter(
      (f) => !f.parents?.some((pid) => folderById.has(pid)),
    );
  }, [currentFolder, folderById, ownedPdfs]);

  // Collect PDFs nested inside a folder (direct + child folders) for folder cover previews.
  const collectPdfsInFolder = useMemo(() => {
    const cache = new Map<string, DriveFile[]>();
    const gather = (folderId: string, visited = new Set<string>()): DriveFile[] => {
      if (cache.has(folderId)) {
        return cache.get(folderId)!;
      }
      if (visited.has(folderId)) {
        return [];
      }
      visited.add(folderId);
      const direct = ownedPdfs.filter((p) => p.parents?.includes(folderId));
      const subFolders = allFolders.filter((f) => f.parents?.includes(folderId));
      const nested = subFolders.flatMap((sf) => gather(sf.id, visited));
      const combined = [...direct, ...nested];
      cache.set(folderId, combined);
      return combined;
    };
    return (folderId: string) => gather(folderId);
  }, [allFolders, ownedPdfs]);

  const handleCreateFolder = async () => {
    const clean = newFolderName.trim();
    if (!clean) {
      return;
    }
    setIsSavingFolder(true);
    try {
      const created = await createFile(accessToken, {
        name: clean,
        mimeType: FOLDER_MIME_TYPE,
        parents: currentFolder ? [currentFolder.id] : undefined,
      });
      onUploaded(created);
      setNewFolderName('');
      setIsCreatingFolder(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create folder');
    } finally {
      setIsSavingFolder(false);
    }
  };

  const handleOpenPicker = async () => {
    setIsPicking(true);
    try {
      const picked = await pickDrivePdf(accessToken);
      if (picked) {
        onUploaded(picked);
        onOpenBook(picked);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to open Drive Picker');
    } finally {
      setIsPicking(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            My Drive Library
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Folders and PDFs with cover previews
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <AddPdfButton
            accessToken={accessToken}
            targetFolderId={currentFolder?.id ?? null}
            onUploaded={onUploaded}
            onError={onError}
          />
          <button
            type="button"
            onClick={() => setIsCreatingFolder((prev) => !prev)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            New folder
          </button>
          {isPickerConfigured() && (
            <button
              type="button"
              disabled={isPicking}
              onClick={() => void handleOpenPicker()}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isPicking ? 'Opening…' : 'Open file'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className={clsx(
              'rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800',
              isLoading ? 'cursor-not-allowed opacity-60' : 'hover:bg-slate-50',
            )}
          >
            {isLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Folder breadcrumbs (backed by URL route) */}
      <nav
        aria-label="Folder breadcrumbs"
        className="mt-2.5 flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
      >
        <button
          type="button"
          onClick={() => onSelectFolder(null)}
          className={clsx(
            'rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800',
            !currentFolder && 'font-semibold text-slate-900 dark:text-slate-100',
          )}
        >
          All Folders
        </button>
        {breadcrumbs.map((folder, idx) => (
          <span key={folder.id} className="flex items-center gap-1">
            <span>/</span>
            <button
              type="button"
              onClick={() => onSelectFolder(folder.id)}
              className={clsx(
                'rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800',
                idx === breadcrumbs.length - 1 &&
                  'font-semibold text-slate-900 dark:text-slate-100',
              )}
            >
              {folder.name}
            </button>
          </span>
        ))}
      </nav>

      {isCreatingFolder && (
        <div className="mt-3 flex gap-2">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void handleCreateFolder();
              }
            }}
            placeholder="Folder name…"
            autoFocus
            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={isSavingFolder || !newFolderName.trim()}
            onClick={() => void handleCreateFolder()}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isSavingFolder ? 'Creating…' : 'Create'}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {visibleFolders.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visibleFolders.map((folder) => {
            const folderPdfs = collectPdfsInFolder(folder.id);
            const previewPdfs = folderPdfs.slice(0, 4);

            return (
              <li key={folder.id}>
                <button
                  type="button"
                  onClick={() => onSelectFolder(folder.id)}
                  className="group flex w-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="grid aspect-[4/3] w-full grid-cols-2 gap-1 border-b border-slate-200 bg-slate-100 p-1.5 dark:border-slate-800 dark:bg-slate-900">
                    {previewPdfs.length > 0 ? (
                      previewPdfs.map((pdf) => (
                        <PdfCoverThumbnail
                          key={pdf.id}
                          accessToken={accessToken}
                          file={pdf}
                          compact
                          className="h-full w-full rounded-sm border border-slate-200 dark:border-slate-700"
                        />
                      ))
                    ) : (
                      <div className="col-span-2 flex h-full items-center justify-center text-2xl">
                        📁
                      </div>
                    )}
                  </div>
                  <div className="p-2.5">
                    <p className="truncate text-xs font-semibold text-slate-800 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                      📁 {folder.name}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                      {folderPdfs.length} {folderPdfs.length === 1 ? 'PDF' : 'PDFs'}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <BookList
        accessToken={accessToken}
        files={visiblePdfs}
        readingStates={readingStates}
        emptyMessage={
          currentFolder
            ? `No PDFs inside "${currentFolder.name}" yet. Click Upload PDF to store one here.`
            : 'No PDFs at root yet. Click Upload PDF or create a folder.'
        }
        onOpenBook={onOpenBook}
      />
    </section>
  );
}
