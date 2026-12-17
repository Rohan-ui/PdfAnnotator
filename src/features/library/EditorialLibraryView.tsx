import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import clsx from 'clsx';
import {
  listAllCachedSidecars,
  type BookReadingState,
  type CachedSidecarRecord,
} from '../../lib/idb';
import {
  computeProgressPct,
  formatReadingDuration,
  formatRelativeTime,
} from '../../lib/readingStats';
import {
  ANNOTATIONS_SUBFOLDER,
  syncAllBookSidecarsFromDrive,
} from '../annotations/sidecar';
import { useAuthStore } from '../auth/useAuth';
import { createFile } from '../drive/driveClient';
import { FOLDER_MIME_TYPE } from '../drive/folders';
import { isPickerConfigured, pickDrivePdf } from '../drive/picker';
import type { DriveFile } from '../drive/types';
import { ReadingStatsView } from '../stats/ReadingStatsView';
import type { LibraryTab } from './EditorialNavbar';
import { groupHighlightsByBook } from './highlightsByBook';
import { PdfCoverThumbnail } from './PdfCoverThumbnail';
import { AddSharedButton } from './sharedLibrary/AddSharedButton';

interface EditorialLibraryViewProps {
  accessToken: string;
  activeTab: LibraryTab;
  ownedFiles: DriveFile[];
  sharedFiles: DriveFile[];
  readingStates: Map<string, BookReadingState>;
  activeFolderId: string | null;
  searchQuery: string;
  isLoading: boolean;
  isUploading: boolean;
  error: string | null;
  onSelectTab: (tab: LibraryTab) => void;
  onSelectFolder: (folderId: string | null) => void;
  onRefresh: () => void;
  onUploaded: (file: DriveFile) => void;
  onUploadFiles: (files: File[]) => void;
  onAddedShared: (file: DriveFile) => void;
  onRemoveShared: (fileId: string) => void;
  onOpenBook: (file: DriveFile, initialPage?: number) => void;
  onError: (message: string) => void;
}

const SHARED_FILTER_KEY = '__shared__';

function cleanBookTitle(name: string): string {
  return name.replace(/\.pdf$/i, '');
}

function authorLabelForFile(file: DriveFile): string {
  return (
    file.owners?.[0]?.displayName ||
    file.owners?.[0]?.emailAddress ||
    (file.shared ? 'Shared with me' : 'Personal Library')
  );
}

export function EditorialLibraryView({
  accessToken,
  activeTab,
  ownedFiles,
  sharedFiles,
  readingStates,
  activeFolderId,
  searchQuery,
  isLoading,
  isUploading,
  error,
  onSelectTab,
  onSelectFolder,
  onRefresh,
  onUploaded,
  onUploadFiles,
  onAddedShared,
  onRemoveShared,
  onOpenBook,
  onError,
}: EditorialLibraryViewProps) {
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [cachedSidecars, setCachedSidecars] = useState<CachedSidecarRecord[]>([]);
  const [selectedHighlightBookId, setSelectedHighlightBookId] = useState<
    string | null
  >(null);
  const [collapsedBookIds, setCollapsedBookIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [isSyncingHighlights, setIsSyncingHighlights] = useState(false);
  const [highlightSyncMessage, setHighlightSyncMessage] = useState<string | null>(
    null,
  );
  const dragDepthRef = useRef(0);
  const currentUser = useAuthStore((s) => s.user);

  useEffect(() => {
    void listAllCachedSidecars()
      .then(setCachedSidecars)
      .catch(() => undefined);
  }, [activeTab, ownedFiles.length, sharedFiles.length]);

  const allFolders = useMemo(
    () =>
      ownedFiles.filter(
        (file) =>
          file.mimeType === FOLDER_MIME_TYPE &&
          !file.shared &&
          file.name !== ANNOTATIONS_SUBFOLDER &&
          !/^[a-zA-Z0-9_-]{20,}$/.test(file.name),
      ),
    [ownedFiles],
  );

  const folderById = useMemo(
    () => new Map(allFolders.map((folder) => [folder.id, folder])),
    [allFolders],
  );

  const ownedPdfs = useMemo(
    () =>
      ownedFiles.filter(
        (file) => file.mimeType === 'application/pdf' && !file.shared,
      ),
    [ownedFiles],
  );

  const allBooks = useMemo(() => {
    const byId = new Map<string, DriveFile>();
    for (const f of ownedPdfs) {
      byId.set(f.id, f);
    }
    for (const f of sharedFiles) {
      if (!byId.has(f.id)) {
        byId.set(f.id, f);
      }
    }
    return Array.from(byId.values());
  }, [ownedPdfs, sharedFiles]);

  const bookById = useMemo(
    () => new Map(allBooks.map((book) => [book.id, book])),
    [allBooks],
  );

  const sharedIdSet = useMemo(
    () => new Set(sharedFiles.map((f) => f.id)),
    [sharedFiles],
  );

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

  const heroEntry = useMemo(() => {
    let bestBook: DriveFile | null = null;
    let bestState: BookReadingState | undefined;
    let bestOpenedAt = -1;

    for (const book of allBooks) {
      const state = readingStates.get(book.id);
      if (state && state.lastOpenedAt > bestOpenedAt) {
        bestOpenedAt = state.lastOpenedAt;
        bestBook = book;
        bestState = state;
      }
    }

    if (!bestBook && allBooks.length > 0) {
      bestBook = allBooks[0];
      bestState = readingStates.get(bestBook.id);
    }

    return bestBook ? { file: bestBook, state: bestState } : null;
  }, [allBooks, readingStates]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleBooks = useMemo(() => {
    let base: DriveFile[];
    if (activeFolderId === SHARED_FILTER_KEY) {
      base = sharedFiles;
    } else if (activeFolderId && folderById.has(activeFolderId)) {
      base = collectPdfsInFolder(activeFolderId);
    } else {
      base = allBooks;
    }

    if (!normalizedQuery) {
      return base;
    }
    return base.filter((file) =>
      file.name.toLowerCase().includes(normalizedQuery),
    );
  }, [
    activeFolderId,
    allBooks,
    collectPdfsInFolder,
    folderById,
    normalizedQuery,
    sharedFiles,
  ]);

  const groupedHighlights = useMemo(
    () =>
      groupHighlightsByBook(
        cachedSidecars,
        bookById,
        normalizedQuery,
        activeTab === 'highlights' ? selectedHighlightBookId : null,
      ),
    [activeTab, bookById, cachedSidecars, normalizedQuery, selectedHighlightBookId],
  );

  const matchingNotesForLibrarySearch = useMemo(
    () => groupedHighlights.groups.flatMap((g) => g.items),
    [groupedHighlights],
  );

  const handleSyncHighlights = async () => {
    if (!accessToken || isSyncingHighlights) {
      return;
    }
    setIsSyncingHighlights(true);
    setHighlightSyncMessage(null);
    try {
      const updated = await syncAllBookSidecarsFromDrive({
        accessToken,
        allBooks,
        sharedFiles,
        currentUser,
      });
      const fresh = await listAllCachedSidecars();
      setCachedSidecars(fresh);
      setHighlightSyncMessage(
        updated > 0
          ? `Synced ${updated} ${updated === 1 ? 'file' : 'files'} from Drive`
          : 'All notes up to date',
      );
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to sync notes from Drive',
      );
    } finally {
      setIsSyncingHighlights(false);
    }
  };

  const toggleBookCollapsed = (pdfFileId: string) => {
    setCollapsedBookIds((prev) => {
      const next = new Set(prev);
      if (next.has(pdfFileId)) {
        next.delete(pdfFileId);
      } else {
        next.add(pdfFileId);
      }
      return next;
    });
  };

  const handleCreateFolder = async () => {
    const clean = newFolderName.trim();
    if (!clean) {
      return;
    }
    setIsSavingFolder(true);
    try {
      const parentId =
        activeFolderId && activeFolderId !== SHARED_FILTER_KEY
          ? activeFolderId
          : undefined;
      const created = await createFile(accessToken, {
        name: clean,
        mimeType: FOLDER_MIME_TYPE,
        parents: parentId ? [parentId] : undefined,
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

  const hasDraggedFiles = (event: DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragActive(false);
    const dropped = Array.from(event.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      onUploadFiles(dropped);
    }
  };

  const activeFolderLabel =
    activeFolderId && activeFolderId !== SHARED_FILTER_KEY
      ? folderById.get(activeFolderId)?.name
      : undefined;

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative min-h-[calc(100vh-57px)]"
    >
      {isDragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#F6F1E8]/90 p-6 backdrop-blur-[2px] dark:bg-[#1A1612]/90">
          <div className="w-full max-w-md rounded-[14px] border-2 border-dashed border-[#B4532A] bg-[#FDFBF7] px-8 py-10 text-center shadow-lg dark:bg-[#241E18]">
            <p className="font-serif text-xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
              Drop PDF to add to bookshelf
            </p>
            <p className="mt-1.5 text-xs text-[#736355] dark:text-[#B3A496]">
              {activeFolderLabel
                ? `Uploading into “${activeFolderLabel}”`
                : 'Uploading into your PdfAnnotator Drive library'}
            </p>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
        {error && (
          <div
            role="alert"
            className="rounded-[14px] border border-[#B4532A]/40 bg-[#FDF3EE] px-4 py-3 text-xs text-[#8D3917] dark:border-[#B4532A]/50 dark:bg-[#2F1E17] dark:text-[#F4B497]"
          >
            {error}
          </div>
        )}

        {isUploading && (
          <div
            role="status"
            className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] px-4 py-2.5 text-xs font-medium text-[#2B2118] dark:border-[#362D24] dark:bg-[#241E18] dark:text-[#F3ECE2]"
          >
            Uploading PDF to Google Drive…
          </div>
        )}

        {activeTab === 'stats' && (
          <ReadingStatsView
            readingStates={readingStates}
            allBooks={allBooks}
            onOpenBook={(file) => onOpenBook(file)}
          />
        )}

        {activeTab === 'highlights' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                  Highlights & Margin Notes
                </h2>
                <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                  {groupedHighlights.totalCount}{' '}
                  {groupedHighlights.totalCount === 1 ? 'note' : 'notes'} across{' '}
                  {groupedHighlights.bookFilters.length}{' '}
                  {groupedHighlights.bookFilters.length === 1 ? 'book' : 'books'}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                {highlightSyncMessage && (
                  <span
                    role="status"
                    className="text-[11px] text-[#736355] dark:text-[#B3A496]"
                  >
                    {highlightSyncMessage}
                  </span>
                )}
                <button
                  type="button"
                  disabled={isSyncingHighlights}
                  onClick={() => void handleSyncHighlights()}
                  className="rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-3.5 py-1.5 text-xs font-medium text-[#2B2118] transition-colors hover:bg-[#EAE2D3] disabled:opacity-50 dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
                >
                  {isSyncingHighlights ? 'Syncing…' : 'Sync from Drive'}
                </button>
              </div>
            </div>

            {groupedHighlights.bookFilters.length > 0 && (
              <div
                role="group"
                aria-label="Filter notes by book"
                className="flex flex-wrap items-center gap-2"
              >
                <button
                  type="button"
                  aria-pressed={groupedHighlights.activeBookId === null}
                  onClick={() => setSelectedHighlightBookId(null)}
                  className={clsx(
                    'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                    groupedHighlights.activeBookId === null
                      ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                      : 'border border-[#D9CEBC] bg-[#FDFBF7] text-[#5C4D40] hover:bg-[#EFE8DA] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#C9BBAE] dark:hover:bg-[#312920]',
                  )}
                >
                  All books ({groupedHighlights.totalCount})
                </button>
                {groupedHighlights.bookFilters.map((filter) => {
                  const isActive =
                    groupedHighlights.activeBookId === filter.pdfFileId;
                  return (
                    <button
                      key={filter.pdfFileId}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setSelectedHighlightBookId(
                          isActive ? null : filter.pdfFileId,
                        )
                      }
                      className={clsx(
                        'max-w-full truncate rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                        isActive
                          ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                          : 'border border-[#D9CEBC] bg-[#FDFBF7] text-[#5C4D40] hover:bg-[#EFE8DA] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#C9BBAE] dark:hover:bg-[#312920]',
                      )}
                    >
                      {filter.bookName} ({filter.count})
                    </button>
                  );
                })}
              </div>
            )}

            {groupedHighlights.groups.length === 0 ? (
              <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-8 text-center dark:border-[#362D24] dark:bg-[#241E18]">
                <p className="font-serif text-base font-medium text-[#2B2118] dark:text-[#F3ECE2]">
                  {normalizedQuery
                    ? 'No matching highlights found'
                    : 'No highlights cached yet'}
                </p>
                <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                  Open a PDF to highlight and add notes, or click Sync from Drive to pull notes from other devices.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {groupedHighlights.groups.map((group) => {
                  const isCollapsed = collapsedBookIds.has(group.pdfFileId);
                  return (
                    <div
                      key={group.pdfFileId}
                      className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7]/75 p-4 sm:p-5 dark:border-[#362D24] dark:bg-[#241E18]/65"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleBookCollapsed(group.pdfFileId)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left focus:outline-none"
                        >
                          <span
                            aria-hidden="true"
                            className="text-xs text-[#736355] dark:text-[#B3A496]"
                          >
                            {isCollapsed ? '▸' : '▾'}
                          </span>
                          <h3 className="truncate font-serif text-base font-semibold text-[#2B2118] sm:text-lg dark:text-[#F3ECE2]">
                            {group.bookName}
                          </h3>
                          <span className="shrink-0 rounded-full bg-[#EFE8DA] px-2.5 py-0.5 text-[11px] font-medium text-[#5C4D40] tabular-nums dark:bg-[#312920] dark:text-[#C9BBAE]">
                            {group.items.length}{' '}
                            {group.items.length === 1 ? 'note' : 'notes'}
                          </span>
                        </button>

                        {group.file && (
                          <button
                            type="button"
                            onClick={() => onOpenBook(group.file!)}
                            className="shrink-0 text-xs font-semibold text-[#B4532A] hover:underline"
                          >
                            Open book →
                          </button>
                        )}
                      </div>

                      {!isCollapsed && (
                        <ul className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
                          {group.items.map((item) => (
                            <li
                              key={`${item.pdfFileId}-${item.annotation.id}`}
                              className="rounded-[12px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 transition-colors hover:border-[#CBBFA8] dark:border-[#362D24] dark:bg-[#1E1914] dark:hover:border-[#4D4135]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[11px] font-medium text-[#736355] dark:text-[#B3A496]">
                                  {item.authorLabel}
                                </span>
                                <span className="shrink-0 rounded-full bg-[#EFE8DA] px-2.5 py-0.5 text-[11px] font-medium text-[#5C4D40] tabular-nums dark:bg-[#312920] dark:text-[#C9BBAE]">
                                  p.{item.annotation.textAnchor.page}
                                </span>
                              </div>

                              <div className="mt-2.5 flex items-stretch gap-2.5">
                                <span
                                  style={{
                                    backgroundColor:
                                      item.annotation.color || '#B4532A',
                                  }}
                                  className="w-1 shrink-0 rounded-full"
                                />
                                <p className="line-clamp-3 text-xs leading-relaxed text-[#423428] dark:text-[#DDD3C6]">
                                  “{item.annotation.textAnchor.quote}”
                                </p>
                              </div>

                              {item.annotation.comment && (
                                <p className="mt-2.5 rounded-[10px] bg-[#F6F1E8] px-3 py-2 text-xs text-[#2B2118] dark:bg-[#14110E] dark:text-[#EAE0D3]">
                                  {item.annotation.comment}
                                </p>
                              )}

                              {item.file && (
                                <div className="mt-3 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenBook(
                                        item.file!,
                                        item.annotation.textAnchor.page,
                                      )
                                    }
                                    className="text-[11px] font-semibold text-[#B4532A] hover:underline"
                                  >
                                    Open p.{item.annotation.textAnchor.page} →
                                  </button>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === 'collections' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                  Collections & Drive Folders
                </h2>
                <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                  Organize your Google Drive PDFs or add shared volumes
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingFolder((prev) => !prev)}
                  className="rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-3.5 py-1.5 text-xs font-medium text-[#2B2118] hover:bg-[#EFE8DA] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
                >
                  + New folder
                </button>
                <AddSharedButton
                  accessToken={accessToken}
                  onAdded={onAddedShared}
                  onError={onError}
                />
              </div>
            </div>

            {isCreatingFolder && (
              <div className="flex max-w-md gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void handleCreateFolder();
                    }
                  }}
                  placeholder="Collection folder name…"
                  autoFocus
                  className="min-w-0 flex-1 rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-4 py-1.5 text-xs text-[#2B2118] focus:border-[#B4532A] focus:outline-none dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2]"
                />
                <button
                  type="button"
                  disabled={isSavingFolder || !newFolderName.trim()}
                  onClick={() => void handleCreateFolder()}
                  className="rounded-full bg-[#2B2118] px-4 py-1.5 text-xs font-medium text-[#F6F1E8] disabled:opacity-50 dark:bg-[#F3ECE2] dark:text-[#1A1612]"
                >
                  {isSavingFolder ? 'Creating…' : 'Create'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {allFolders.map((folder) => {
                const folderPdfs = collectPdfsInFolder(folder.id);
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      onSelectFolder(folder.id);
                      onSelectTab('library');
                    }}
                    className="flex items-center gap-4 rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 text-left transition-colors hover:border-[#B4532A] dark:border-[#362D24] dark:bg-[#241E18] dark:hover:border-[#B4532A]"
                  >
                    <div className="grid h-16 w-14 shrink-0 grid-cols-2 gap-1 overflow-hidden rounded-[8px] border border-[#E6DEC8] bg-[#EFE8DA] p-1 dark:border-[#362D24] dark:bg-[#1A1612]">
                      {folderPdfs.slice(0, 4).map((pdf) => (
                        <PdfCoverThumbnail
                          key={pdf.id}
                          accessToken={accessToken}
                          file={pdf}
                          compact
                          className="h-full w-full rounded-[3px]"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-serif text-base font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                        {folder.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#736355] dark:text-[#B3A496]">
                        {folderPdfs.length}{' '}
                        {folderPdfs.length === 1 ? 'volume' : 'volumes'}
                      </p>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  onSelectFolder(SHARED_FILTER_KEY);
                  onSelectTab('library');
                }}
                className="flex items-center gap-4 rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 text-left transition-colors hover:border-[#B4532A] dark:border-[#362D24] dark:bg-[#241E18] dark:hover:border-[#B4532A]"
              >
                <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[#E6DEC8] bg-[#EFE8DA] font-serif text-lg font-semibold text-[#B4532A] dark:border-[#362D24] dark:bg-[#1A1612]">
                  ⇄
                </div>
                <div className="min-w-0">
                  <p className="truncate font-serif text-base font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                    Shared with me
                  </p>
                  <p className="mt-0.5 text-xs text-[#736355] dark:text-[#B3A496]">
                    {sharedFiles.length}{' '}
                    {sharedFiles.length === 1 ? 'volume' : 'volumes'}
                  </p>
                </div>
              </button>
            </div>
          </section>
        )}

        {activeTab === 'library' && (
          <>
            {heroEntry && !normalizedQuery && (
              <section
                aria-label="Continue reading"
                className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-5 sm:p-6 dark:border-[#362D24] dark:bg-[#241E18]"
              >
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenBook(heroEntry.file, heroEntry.state?.lastPage)
                    }
                    className="w-28 shrink-0 self-start overflow-hidden rounded-[10px] shadow-[0_12px_28px_-8px_rgba(43,33,24,0.28)] transition-transform hover:-translate-y-0.5 focus:outline-none sm:w-32 dark:shadow-[0_12px_28px_-8px_rgba(0,0,0,0.65)]"
                  >
                    <PdfCoverThumbnail
                      accessToken={accessToken}
                      file={heroEntry.file}
                      className="aspect-[2/3] w-full"
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#B4532A]">
                      Continue reading
                    </p>
                    <h2 className="mt-1 truncate font-serif text-2xl font-semibold text-[#2B2118] sm:text-[26px] dark:text-[#F3ECE2]">
                      {cleanBookTitle(heroEntry.file.name)}
                    </h2>
                    <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                      {authorLabelForFile(heroEntry.file)}
                    </p>

                    {(() => {
                      const st = heroEntry.state;
                      const pct =
                        st && st.totalPages > 0
                          ? computeProgressPct(st.lastPage, st.totalPages)
                          : 0;
                      const openedLabel =
                        st && st.lastOpenedAt > 0
                          ? formatRelativeTime(st.lastOpenedAt)
                          : heroEntry.file.modifiedTime
                            ? new Date(
                                heroEntry.file.modifiedTime,
                              ).toLocaleDateString()
                            : 'Ready to read';
                      const durationLabel =
                        st && st.totalReadingMs >= 1000
                          ? ` · ${formatReadingDuration(st.totalReadingMs)} read`
                          : '';

                      return (
                        <div className="mt-4 max-w-md space-y-2.5">
                          <p className="text-xs font-medium text-[#5C4D40] tabular-nums dark:text-[#C9BBAE]">
                            {st && st.totalPages > 0
                              ? `Page ${st.lastPage} of ${st.totalPages} · ${openedLabel}${durationLabel}`
                              : `Not started · ${openedLabel}`}
                          </p>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E6DEC8] dark:bg-[#362D24]">
                            <div
                              className="h-full rounded-full bg-[#B4532A] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })()}

                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenBook(heroEntry.file, heroEntry.state?.lastPage)
                        }
                        className="rounded-full bg-[#2B2118] px-5 py-2 text-xs font-semibold text-[#F6F1E8] transition-colors hover:bg-[#3F3124] dark:bg-[#F3ECE2] dark:text-[#1A1612] dark:hover:bg-[#E2D8C8]"
                      >
                        {heroEntry.state && heroEntry.state.lastPage > 1
                          ? 'Resume'
                          : 'Start reading'}
                      </button>
                      <span className="text-[11px] text-[#857566] dark:text-[#9E8F80]">
                        Drop a PDF anywhere on this page to upload
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Folder Filter Chips Row */}
            <section aria-label="Shelf filters" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectFolder(null)}
                    className={clsx(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      !activeFolderId
                        ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                        : 'border border-[#D9CEBC] text-[#5C4D40] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]',
                    )}
                  >
                    All · {allBooks.length}
                  </button>

                  {allFolders.map((folder) => {
                    const count = collectPdfsInFolder(folder.id).length;
                    const isActive = activeFolderId === folder.id;
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => onSelectFolder(folder.id)}
                        className={clsx(
                          'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                          isActive
                            ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                            : 'border border-[#D9CEBC] text-[#5C4D40] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]',
                        )}
                      >
                        {folder.name} · {count}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => onSelectFolder(SHARED_FILTER_KEY)}
                    className={clsx(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      activeFolderId === SHARED_FILTER_KEY
                        ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                        : 'border border-[#D9CEBC] text-[#5C4D40] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]',
                    )}
                  >
                    Shared · {sharedFiles.length}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsCreatingFolder((prev) => !prev)}
                    className="rounded-full border border-[#D9CEBC] px-3 py-1 text-[11px] font-medium text-[#5C4D40] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]"
                  >
                    + Folder
                  </button>
                  {isPickerConfigured() && (
                    <button
                      type="button"
                      disabled={isPicking}
                      onClick={() => void handleOpenPicker()}
                      className="rounded-full border border-[#D9CEBC] px-3 py-1 text-[11px] font-medium text-[#5C4D40] hover:bg-[#EAE2D3] disabled:opacity-50 dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]"
                    >
                      {isPicking ? 'Opening…' : 'Drive Picker'}
                    </button>
                  )}
                  <AddSharedButton
                    accessToken={accessToken}
                    onAdded={onAddedShared}
                    onError={onError}
                  />
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={isLoading}
                    className="rounded-full border border-[#D9CEBC] px-3 py-1 text-[11px] font-medium text-[#5C4D40] hover:bg-[#EAE2D3] disabled:opacity-50 dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#241E18]"
                  >
                    {isLoading ? 'Syncing…' : 'Refresh'}
                  </button>
                </div>
              </div>

              {isCreatingFolder && (
                <div className="flex max-w-sm gap-2 pt-1">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void handleCreateFolder();
                      }
                    }}
                    placeholder="New folder name…"
                    autoFocus
                    className="min-w-0 flex-1 rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-3.5 py-1.5 text-xs text-[#2B2118] focus:border-[#B4532A] focus:outline-none dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2]"
                  />
                  <button
                    type="button"
                    disabled={isSavingFolder || !newFolderName.trim()}
                    onClick={() => void handleCreateFolder()}
                    className="rounded-full bg-[#2B2118] px-4 py-1.5 text-xs font-medium text-[#F6F1E8] disabled:opacity-50 dark:bg-[#F3ECE2] dark:text-[#1A1612]"
                  >
                    {isSavingFolder ? 'Saving…' : 'Create'}
                  </button>
                </div>
              )}
            </section>

            {/* Book Covers Grid (160px covers, 2:3 ratio) */}
            <section aria-label="Bookshelf">
              {visibleBooks.length === 0 ? (
                <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-8 text-center dark:border-[#362D24] dark:bg-[#241E18]">
                  <p className="font-serif text-base font-medium text-[#2B2118] dark:text-[#F3ECE2]">
                    {normalizedQuery
                      ? `No books matching “${searchQuery.trim()}”`
                      : 'No PDFs on this shelf yet'}
                  </p>
                  <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                    Drag and drop a PDF anywhere here, or click Upload PDF above.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-wrap gap-x-6 gap-y-7">
                  {visibleBooks.map((file) => {
                    const st = readingStates.get(file.id);
                    const hasStarted = Boolean(
                      st &&
                        st.totalPages > 0 &&
                        (st.lastPage > 1 || st.totalReadingMs >= 1000),
                    );
                    const pct =
                      st && st.totalPages > 0
                        ? computeProgressPct(st.lastPage, st.totalPages)
                        : 0;
                    const statusText = hasStarted && st
                      ? `${pct}% · p.${st.lastPage}${
                          st.totalReadingMs >= 60_000
                            ? ` · ${formatReadingDuration(st.totalReadingMs)}`
                            : ''
                        }`
                      : 'Not started';
                    const isShared = sharedIdSet.has(file.id);

                    return (
                      <li
                        key={file.id}
                        className="group relative w-[144px] sm:w-[160px]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenBook(file, st?.lastPage)}
                          title={file.name}
                          className="block w-full text-left focus:outline-none"
                        >
                          <div className="overflow-hidden rounded-[12px] border border-[#E6DEC8] bg-[#FDFBF7] shadow-[0_12px_26px_-10px_rgba(43,33,24,0.28)] transition-transform duration-150 group-hover:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-[#B4532A] dark:border-[#362D24] dark:bg-[#241E18] dark:shadow-[0_12px_26px_-10px_rgba(0,0,0,0.7)]">
                            <PdfCoverThumbnail
                              accessToken={accessToken}
                              file={file}
                              className="aspect-[2/3] w-full"
                            />
                          </div>

                          <p className="mt-2.5 truncate text-xs font-semibold text-[#2B2118] group-hover:text-[#B4532A] dark:text-[#F3ECE2] dark:group-hover:text-[#E27A4E]">
                            {cleanBookTitle(file.name)}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-[#736355] tabular-nums dark:text-[#B3A496]">
                            {statusText}
                          </p>
                        </button>

                        {isShared && (
                          <button
                            type="button"
                            onClick={() => onRemoveShared(file.id)}
                            aria-label={`Remove ${file.name} from shared library`}
                            title="Remove from Shared"
                            className="absolute top-2 right-2 hidden h-6 w-6 items-center justify-center rounded-full bg-[#2B2118]/85 text-xs text-[#F6F1E8] group-hover:flex focus:flex"
                          >
                            ×
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Matching notes when searching */}
            {normalizedQuery && matchingNotesForLibrarySearch.length > 0 && (
              <section className="space-y-3 border-t border-[#E6DEC8] pt-6 dark:border-[#362D24]">
                <h3 className="font-serif text-lg font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                  Matching Notes ({matchingNotesForLibrarySearch.length})
                </h3>
                <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {matchingNotesForLibrarySearch.slice(0, 6).map((item) => (
                    <li
                      key={`${item.pdfFileId}-${item.annotation.id}`}
                      className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-3.5 dark:border-[#362D24] dark:bg-[#241E18]"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                          {item.bookName}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#736355] dark:text-[#B3A496]">
                          p.{item.annotation.textAnchor.page}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs text-[#423428] dark:text-[#DDD3C6]">
                        “{item.annotation.textAnchor.quote}”
                      </p>
                      {item.annotation.comment && (
                        <p className="mt-1 text-xs font-medium text-[#B4532A]">
                          {item.annotation.comment}
                        </p>
                      )}
                      {item.file && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenBook(item.file!, item.annotation.textAnchor.page)
                          }
                          className="mt-2 text-[11px] font-semibold text-[#B4532A] hover:underline"
                        >
                          Open page {item.annotation.textAnchor.page} →
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

