import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { LoadingScreen } from './components/LoadingScreen';
import { MobileFabMenu } from './components/MobileFabMenu';
import { NotepadLogo } from './components/NotepadLogo';
import { GOOGLE_CLIENT_ID } from './features/auth/AuthProvider';
import { LoginButton } from './features/auth/LoginButton';
import { useAuth } from './features/auth/useAuth';
import { AnnotationInspector } from './features/annotations/AnnotationInspector';
import {
  cacheLayerLocally,
  createDebouncedSidecarSaver,
  importSidecarFileById,
  loadAllSidecarsForPdf,
} from './features/annotations/sidecar';
import { useAnnotationsStore } from './features/annotations/store';
import { detectPdfAccessCapability } from './features/collaborators/permissions';
import {
  downloadFile,
  getFileMetadata,
  listFiles,
} from './features/drive/driveClient';
import {
  pullAndMergeReadingStatesFromDrive,
  resetReadingSyncSession,
  syncDirtyReadingStatesToDrive,
} from './features/drive/readingSync';
import { isPickerConfigured, pickDriveJson } from './features/drive/picker';
import type { DriveFile } from './features/drive/types';
import { flatten } from './features/export/flatten';
import { EditorialLibraryView } from './features/library/EditorialLibraryView';
import {
  EditorialNavbar,
  type LibraryTab,
} from './features/library/EditorialNavbar';
import { uploadPdfFiles } from './features/library/ownedLibrary/uploadPdf';
import { textAnchorToRects } from './features/pdf/anchors/textAnchorToRects';
import { buildDocumentModel } from './features/pdf/documentModel/buildDocumentModel';
import {
  buildPdfDocumentParams,
  ensurePdfWorkerConfigured,
} from './features/pdf/pdfWorker';
import { FocusReaderView } from './features/reader/FocusReaderView';
import { SettingsView } from './features/settings/SettingsView';
import { userHue } from './lib/hash';
import {
  addSharedLibraryFile,
  getCachedPdf,
  getReadingState,
  listReadingStates,
  listSharedLibraryFiles,
  putCachedPdf,
  putReadingState,
  removeSharedLibraryFile,
  setLayerVisibility,
  type BookReadingState,
} from './lib/idb';
import { debounce } from './lib/debounce';
import {
  applyPageVisit,
  applyReadingTick,
  cloneDailyActivity,
} from './lib/readingStats';
import { useAppRouter } from './lib/router';
import { useTheme } from './lib/theme';
import type { Annotation } from './types/annotation';
import type { AccessCapability } from './types/collaborator';
import type { DocumentModel } from './types/document';

export function App() {
  const { accessToken, user, isRestoring, sessionExpired, authError } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { route, navigate } = useAppRouter();
  const {
    layers,
    selectedAnnotationId,
    syncStatus,
    syncError,
    openPdfLayers,
    addAnnotation,
    updateAnnotationComment,
    updateAnnotationColor,
    deleteAnnotation,
    toggleBookmark,
    updateBookmarkLabel,
    deleteBookmark,
    toggleLayerVisibility,
    setLayerSidecarFileId,
    selectAnnotation,
    setSyncStatus,
  } = useAnnotationsStore();

  const [ownedFiles, setOwnedFiles] = useState<DriveFile[]>([]);
  const [sharedFiles, setSharedFiles] = useState<DriveFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  const [activeFile, setActiveFile] = useState<DriveFile | null>(null);
  const [activePdfBytes, setActivePdfBytes] = useState<ArrayBuffer | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [documentModel, setDocumentModel] = useState<DocumentModel | null>(null);
  const [accessCapability, setAccessCapability] = useState<AccessCapability>('unknown');
  const [strandedAnnotationIds, setStrandedAnnotationIds] = useState<Set<string>>(
    new Set(),
  );
  const [isOpeningBook, setIsOpeningBook] = useState(false);
  const [isSyncingLayers, setIsSyncingLayers] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('library');
  const [librarySearchQuery, setLibrarySearchQuery] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);
  const [scrollToPageRequest, setScrollToPageRequest] = useState<{
    page: number;
    nonce: number;
  } | null>(null);
  const [readingStates, setReadingStates] = useState<Map<string, BookReadingState>>(
    () => new Map(),
  );
  const [restoredBookState, setRestoredBookState] = useState<{
    fileId: string;
    page: number;
    scale?: number;
  } | null>(null);
  const [activeReadingDisplay, setActiveReadingDisplay] = useState<{
    page: number;
    totalPages: number;
    totalReadingMs: number;
  } | null>(null);

  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const activeBookIdRef = useRef<string | null>(null);
  const activeReadingRef = useRef<BookReadingState | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());

  const readerMode: 'page' | 'reflow' =
    route.name === 'reader' ? route.view : 'page';

  const flushActiveReadingState = useCallback(async () => {
    const current = activeReadingRef.current;
    if (!current || !current.dirty) {
      return;
    }
    const snapshot: BookReadingState = {
      ...current,
      dailyActivity: cloneDailyActivity(current.dailyActivity),
      updatedAt: Date.now(),
    };
    activeReadingRef.current = {
      ...snapshot,
      dailyActivity: cloneDailyActivity(snapshot.dailyActivity),
    };
    setReadingStates((prev) => {
      const next = new Map(prev);
      next.set(snapshot.fileId, snapshot);
      return next;
    });
    try {
      await putReadingState(snapshot);
    } catch {
      // Ignore IndexedDB quota/private mode errors.
    }
  }, []);

  const syncReadingBatchToDrive = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    try {
      const updatedMap = await syncDirtyReadingStatesToDrive(accessToken);
      if (updatedMap) {
        setReadingStates(updatedMap);
        const active = activeReadingRef.current;
        if (active) {
          const synced = updatedMap.get(active.fileId);
          if (synced && !synced.dirty && active.updatedAt <= synced.updatedAt) {
            active.dirty = false;
          }
        }
      }
    } catch {
      // Keep dirty flag in IndexedDB so the next close/session retries automatically.
    }
  }, [accessToken]);

  const debouncedReadingSaver = useMemo(
    () =>
      debounce(() => {
        void flushActiveReadingState();
      }, 600),
    [flushActiveReadingState],
  );

  const setReaderMode = useCallback(
    (view: 'page' | 'reflow') => {
      if (activeReadingRef.current && activeReadingRef.current.lastView !== view) {
        activeReadingRef.current.lastView = view;
        activeReadingRef.current.dirty = true;
        debouncedReadingSaver();
      }
      if (route.name === 'reader') {
        navigate({ name: 'reader', fileId: route.fileId, view }, true);
      } else if (activeFile) {
        navigate({ name: 'reader', fileId: activeFile.id, view });
      }
    },
    [activeFile, debouncedReadingSaver, navigate, route],
  );

  useEffect(() => {
    return () => {
      void loadingTaskRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // Fallback fixed full-viewport overlay remains active where Fullscreen API is unavailable.
      }
      return;
    }

    setIsFullscreen(false);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore exit errors.
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    void listSharedLibraryFiles().then(setSharedFiles);
  }, [accessToken]);

  useEffect(() => {
    void listReadingStates().then(setReadingStates);
  }, []);

  useEffect(() => {
    if (!accessToken) {
      resetReadingSyncSession();
      return;
    }
    let cancelled = false;
    void pullAndMergeReadingStatesFromDrive(accessToken)
      .then((merged) => {
        if (!cancelled) {
          setReadingStates(merged);
        }
      })
      .catch(() => {
        // Offline / transient Drive error: keep local IndexedDB state intact.
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const debouncedSaver = useMemo(
    () =>
      createDebouncedSidecarSaver((result) => {
        if (result instanceof Error) {
          setSyncStatus('error', result.message);
          return;
        }
        setLayerSidecarFileId(result.authorId, result.sidecarFileId);
        setSyncStatus('saved', null);
      }, 700),
    [setLayerSidecarFileId, setSyncStatus],
  );

  useEffect(() => {
    const flushPending = () => {
      debouncedSaver.flush();
      debouncedReadingSaver.flush();
      void flushActiveReadingState().then(() => syncReadingBatchToDrive());
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPending();
      }
    };
    window.addEventListener('pagehide', flushPending);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      document.removeEventListener('visibilitychange', onVisChange);
      flushPending();
    };
  }, [
    debouncedReadingSaver,
    debouncedSaver,
    flushActiveReadingState,
    syncReadingBatchToDrive,
  ]);

  // Track active reading time only when reader is open, visible, and recently active.
  useEffect(() => {
    if (route.name !== 'reader' || !activeFile || !pdfDoc) {
      return;
    }

    lastActivityAtRef.current = Date.now();
    const markActive = () => {
      lastActivityAtRef.current = Date.now();
    };

    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('wheel', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    document.addEventListener('scroll', markActive, { capture: true, passive: true });

    let lastTickAt = Date.now();
    let lastPersistedAt = Date.now();

    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.min(2000, Math.max(0, now - lastTickAt));
      lastTickAt = now;

      const current = activeReadingRef.current;
      if (
        !current ||
        current.fileId !== activeFile.id ||
        document.visibilityState !== 'visible' ||
        now - lastActivityAtRef.current > 60_000
      ) {
        return;
      }

      applyReadingTick(current, delta, current.lastPage, now);
      current.dirty = true;
      setActiveReadingDisplay({
        page: current.lastPage,
        totalPages: current.totalPages,
        totalReadingMs: current.totalReadingMs,
      });

      if (now - lastPersistedAt >= 10_000) {
        lastPersistedAt = now;
        void flushActiveReadingState();
      }
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('wheel', markActive);
      window.removeEventListener('touchstart', markActive);
      document.removeEventListener('scroll', markActive, { capture: true });
      debouncedReadingSaver.flush();
      void flushActiveReadingState().then(() => syncReadingBatchToDrive());
    };
  }, [
    activeFile,
    debouncedReadingSaver,
    flushActiveReadingState,
    pdfDoc,
    route.name,
    syncReadingBatchToDrive,
  ]);

  const canEdit = accessCapability !== 'view' && Boolean(accessToken && user);
  const authorHue = useMemo(() => (user ? userHue(user.sub) : 45), [user]);

  const scheduleOwnLayerSave = useCallback(
    (immediate = false) => {
      if (!accessToken || !activeFile || !user || !canEdit) {
        return;
      }
      const ownLayer = useAnnotationsStore
        .getState()
        .layers.find((layer) => layer.authorId === user.sub);
      if (!ownLayer) {
        return;
      }
      void cacheLayerLocally(activeFile.id, ownLayer);
      setSyncStatus('saving', null);
      debouncedSaver({
        accessToken,
        pdfFile: activeFile,
        layer: ownLayer,
      });
      if (immediate) {
        debouncedSaver.flush();
      }
    },
    [accessToken, activeFile, canEdit, debouncedSaver, setSyncStatus, user],
  );

  const handleRefreshOwned = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setIsLoadingFiles(true);
    setLibraryError(null);
    try {
      const [response, mergedReading] = await Promise.all([
        listFiles(accessToken),
        pullAndMergeReadingStatesFromDrive(accessToken).catch(() => null),
      ]);
      setOwnedFiles(response.files);
      if (mergedReading) {
        setReadingStates(mergedReading);
      }
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : 'Failed to list Drive files',
      );
    } finally {
      setIsLoadingFiles(false);
    }
  }, [accessToken]);

  const bootFetchedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!accessToken) {
      bootFetchedTokenRef.current = null;
      return;
    }
    if (bootFetchedTokenRef.current === accessToken || ownedFiles.length > 0) {
      return;
    }
    bootFetchedTokenRef.current = accessToken;
    void handleRefreshOwned();
  }, [accessToken, handleRefreshOwned, ownedFiles.length]);

  const handleAddSharedFile = useCallback(async (file: DriveFile) => {
    await addSharedLibraryFile(file);
    setSharedFiles((prev) => [file, ...prev.filter((f) => f.id !== file.id)]);
  }, []);

  const handleRemoveSharedFile = useCallback(async (fileId: string) => {
    await removeSharedLibraryFile(fileId);
    setSharedFiles((prev) => prev.filter((f) => f.id !== fileId));
  }, []);

  const refreshActiveSidecars = useCallback(async () => {
    if (!accessToken || !activeFile) {
      return;
    }
    if (useAnnotationsStore.getState().syncStatus === 'saving') {
      return;
    }
    setIsSyncingLayers(true);
    try {
      const mergedLayers = await loadAllSidecarsForPdf({
        accessToken,
        pdfFile: activeFile,
        currentUser: user,
        documentModel,
      });
      openPdfLayers({
        pdfFileId: activeFile.id,
        pdfFileName: activeFile.name,
        currentUserId: user?.sub ?? null,
        layers: mergedLayers,
      });
    } catch (err) {
      setSyncStatus(
        'error',
        err instanceof Error ? err.message : 'Failed to refresh collaborator layers',
      );
    } finally {
      setIsSyncingLayers(false);
    }
  }, [accessToken, activeFile, documentModel, openPdfLayers, setSyncStatus, user]);

  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshActiveSidecars();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshActiveSidecars]);

  const openBookInternal = useCallback(
    async (file: DriveFile, updateUrl: boolean, overridePage?: number) => {
      if (!accessToken) {
        return;
      }
      debouncedSaver.flush();
      debouncedReadingSaver.flush();
      await flushActiveReadingState();
      void syncReadingBatchToDrive();

      const savedReading = await getReadingState(file.id).catch(() => undefined);
      const targetView = updateUrl ? (savedReading?.lastView ?? 'page') : readerMode;
      if (updateUrl) {
        navigate({ name: 'reader', fileId: file.id, view: targetView });
      }
      setIsOpeningBook(true);
      setOpenError(null);
      try {
        const [cached, capability] = await Promise.all([
          getCachedPdf(file.id),
          detectPdfAccessCapability(accessToken, file, user?.sub),
        ]);

        let pdfBytes: ArrayBuffer;
        if (cached && (!file.modifiedTime || cached.modifiedTime === file.modifiedTime)) {
          pdfBytes = cached.data;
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

        void loadingTaskRef.current?.destroy();
        activeBookIdRef.current = file.id;

        const pdfjsLib = ensurePdfWorkerConfigured();
        const loadingTask = pdfjsLib.getDocument(
          buildPdfDocumentParams(new Uint8Array(pdfBytes.slice(0))),
        );
        loadingTaskRef.current = loadingTask;
        const loadedPdf = await loadingTask.promise;

        const initialLayers = await loadAllSidecarsForPdf({
          accessToken,
          pdfFile: file,
          currentUser: user,
        });

        openPdfLayers({
          pdfFileId: file.id,
          pdfFileName: file.name,
          currentUserId: user?.sub ?? null,
          layers: initialLayers,
        });

        const clampedPage = Math.max(
          1,
          Math.min(
            loadedPdf.numPages,
            Math.round(overridePage ?? savedReading?.lastPage ?? 1),
          ),
        );
        const initialReading: BookReadingState = {
          fileId: file.id,
          lastPage: clampedPage,
          furthestPage: Math.max(
            clampedPage,
            savedReading?.furthestPage ?? clampedPage,
          ),
          totalPages: loadedPdf.numPages,
          lastScale: savedReading?.lastScale,
          lastView: targetView,
          totalReadingMs: savedReading?.totalReadingMs ?? 0,
          dailyActivity: cloneDailyActivity(savedReading?.dailyActivity),
          lastOpenedAt: Date.now(),
          updatedAt: Date.now(),
          dirty: savedReading ? Boolean(savedReading.dirty) : true,
        };
        activeReadingRef.current = initialReading;
        setRestoredBookState({
          fileId: file.id,
          page: clampedPage,
          scale: savedReading?.lastScale,
        });
        setActiveReadingDisplay({
          page: clampedPage,
          totalPages: loadedPdf.numPages,
          totalReadingMs: initialReading.totalReadingMs,
        });
        setReadingStates((prev) => {
          const next = new Map(prev);
          next.set(file.id, initialReading);
          return next;
        });
        void putReadingState(initialReading);

        setAccessCapability(capability);
        setActiveFile(file);
        setActivePdfBytes(pdfBytes);
        setDocumentModel(null);
        setPdfDoc(loadedPdf);
        setStrandedAnnotationIds(new Set());
        setIsOpeningBook(false);

        void buildDocumentModel(file.id, loadedPdf)
          .then((model) => {
            if (activeBookIdRef.current !== file.id) {
              return;
            }
            setDocumentModel(model);
            if (model.isScanned) {
              navigate({ name: 'reader', fileId: file.id, view: 'page' }, true);
            }
            const currentLayers = useAnnotationsStore.getState().layers;
            const withResolvedRects = currentLayers.map((layer) => ({
              ...layer,
              annotations: layer.annotations.map((ann) =>
                ann.rects.length > 0
                  ? ann
                  : { ...ann, rects: textAnchorToRects(model, ann.textAnchor) },
              ),
            }));
            openPdfLayers({
              pdfFileId: file.id,
              pdfFileName: file.name,
              currentUserId: user?.sub ?? null,
              layers: withResolvedRects,
            });
          })
          .catch((err) => {
            if (activeBookIdRef.current === file.id) {
              console.error('Failed building DocumentModel:', err);
            }
          });
      } catch (err) {
        setOpenError(
          err instanceof Error ? err.message : `Failed to open ${file.name}`,
        );
        setIsOpeningBook(false);
      }
    },
    [
      accessToken,
      debouncedReadingSaver,
      debouncedSaver,
      flushActiveReadingState,
      navigate,
      openPdfLayers,
      readerMode,
      syncReadingBatchToDrive,
      user,
    ],
  );

  // Deep-link / Back-Forward support for /reader/:fileId
  useEffect(() => {
    if (!accessToken || route.name !== 'reader') {
      return;
    }
    if (activeBookIdRef.current === route.fileId || isOpeningBook) {
      return;
    }
    const known =
      ownedFiles.find((f) => f.id === route.fileId) ??
      sharedFiles.find((f) => f.id === route.fileId);

    if (known) {
      void openBookInternal(known, false);
      return;
    }

    let cancelled = false;
    void getFileMetadata(accessToken, route.fileId)
      .then((file) => {
        if (!cancelled) {
          void openBookInternal(file, false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOpenError(
            err instanceof Error ? err.message : 'Unable to open PDF from URL',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, isOpeningBook, openBookInternal, ownedFiles, route, sharedFiles]);

  const handleReadingProgressUpdate = useCallback(
    (update: { page: number; totalPages: number; scale?: number }) => {
      const current = activeReadingRef.current;
      if (!current || !activeFile || current.fileId !== activeFile.id) {
        return;
      }
      const clampedPage = Math.max(
        1,
        Math.min(update.totalPages, Math.round(update.page)),
      );
      const nextScale =
        update.scale !== undefined ? update.scale : current.lastScale;
      const changed =
        current.lastPage !== clampedPage ||
        current.totalPages !== update.totalPages ||
        current.lastScale !== nextScale;
      if (!changed) {
        return;
      }
      current.lastPage = clampedPage;
      current.furthestPage = Math.max(current.furthestPage, clampedPage);
      current.totalPages = update.totalPages;
      current.lastScale = nextScale;
      applyPageVisit(current, clampedPage, Date.now());
      current.dirty = true;
      setRestoredBookState({
        fileId: current.fileId,
        page: clampedPage,
        scale: nextScale,
      });
      setActiveReadingDisplay({
        page: clampedPage,
        totalPages: update.totalPages,
        totalReadingMs: current.totalReadingMs,
      });
      debouncedReadingSaver();
    },
    [activeFile, debouncedReadingSaver],
  );

  const handleOpenBook = useCallback(
    (file: DriveFile, jumpPage?: number) => {
      if (activeBookIdRef.current === file.id && pdfDoc) {
        const targetView = activeReadingRef.current?.lastView ?? 'page';
        navigate({ name: 'reader', fileId: file.id, view: targetView });
        if (jumpPage && jumpPage > 0) {
          setScrollToPageRequest({ page: jumpPage, nonce: Date.now() });
        }
        return;
      }
      void openBookInternal(file, true, jumpPage);
    },
    [navigate, openBookInternal, pdfDoc],
  );

  const handleUploadPdfFiles = useCallback(
    async (files: File[]) => {
      if (!accessToken || files.length === 0 || isUploadingPdf) {
        return;
      }
      const targetFolderId =
        route.name === 'library' &&
        route.folderId &&
        route.folderId !== '__shared__'
          ? route.folderId
          : null;
      setIsUploadingPdf(true);
      setLibraryError(null);
      try {
        await uploadPdfFiles({
          accessToken,
          targetFolderId,
          files,
          onUploaded: (created) => {
            setOwnedFiles((prev) => [
              created,
              ...prev.filter((f) => f.id !== created.id),
            ]);
          },
        });
      } catch (err) {
        setLibraryError(
          err instanceof Error ? err.message : 'Failed to upload PDF',
        );
      } finally {
        setIsUploadingPdf(false);
      }
    },
    [accessToken, isUploadingPdf, route],
  );

  const handleCreateAnnotation = useCallback(
    (annotation: Annotation) => {
      if (!canEdit) {
        return;
      }
      addAnnotation(annotation);
      scheduleOwnLayerSave();
    },
    [addAnnotation, canEdit, scheduleOwnLayerSave],
  );

  const handleUpdateComment = useCallback(
    (id: string, comment: string) => {
      if (!canEdit) {
        return;
      }
      updateAnnotationComment(id, comment);
      scheduleOwnLayerSave();
    },
    [canEdit, scheduleOwnLayerSave, updateAnnotationComment],
  );

  const handleUpdateColor = useCallback(
    (id: string, color: string) => {
      if (!canEdit) {
        return;
      }
      updateAnnotationColor(id, color);
      scheduleOwnLayerSave();
    },
    [canEdit, scheduleOwnLayerSave, updateAnnotationColor],
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      if (!canEdit) {
        return;
      }
      deleteAnnotation(id);
      scheduleOwnLayerSave(true);
    },
    [canEdit, deleteAnnotation, scheduleOwnLayerSave],
  );

  const handleToggleBookmark = useCallback(
    (page: number) => {
      if (!canEdit) {
        return;
      }
      toggleBookmark(page);
      scheduleOwnLayerSave(true);
    },
    [canEdit, scheduleOwnLayerSave, toggleBookmark],
  );

  const handleUpdateBookmarkLabel = useCallback(
    (id: string, label: string) => {
      if (!canEdit) {
        return;
      }
      updateBookmarkLabel(id, label);
      scheduleOwnLayerSave();
    },
    [canEdit, scheduleOwnLayerSave, updateBookmarkLabel],
  );

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      if (!canEdit) {
        return;
      }
      deleteBookmark(id);
      scheduleOwnLayerSave(true);
    },
    [canEdit, deleteBookmark, scheduleOwnLayerSave],
  );

  const handleToggleLayerVisibility = useCallback(
    (authorId: string) => {
      toggleLayerVisibility(authorId);
      if (activeFile) {
        const nextMap: Record<string, boolean> = {};
        for (const layer of useAnnotationsStore.getState().layers) {
          nextMap[layer.authorId] = layer.visible;
        }
        void setLayerVisibility(activeFile.id, nextMap);
      }
    },
    [activeFile, toggleLayerVisibility],
  );

  const handleExport = useCallback(
    async (mode: 'all' | 'mine' | 'original') => {
      if (!activePdfBytes || !activeFile) {
        return;
      }
      setIsExporting(true);
      setOpenError(null);
      try {
        const base = activeFile.name.replace(/\.pdf$/i, '');
        let blob: Blob;
        let filename: string;

        if (mode === 'original') {
          blob = new Blob([activePdfBytes.slice(0)], { type: 'application/pdf' });
          filename = activeFile.name;
        } else if (mode === 'mine' && user) {
          blob = await flatten(activePdfBytes.slice(0), layers, {
            authors: [user.sub],
          });
          filename = `${base} (my annotations).pdf`;
        } else {
          blob = await flatten(activePdfBytes.slice(0), layers, {
            authors: 'all',
          });
          filename = `${base} (annotated).pdf`;
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        setOpenError(
          err instanceof Error ? err.message : 'Failed to export PDF',
        );
      } finally {
        setIsExporting(false);
      }
    },
    [activeFile, activePdfBytes, layers, user],
  );

  const handleFilesLoaded = useCallback(
    (loaded: DriveFile[]) => {
      setOwnedFiles(loaded);
      if (window.location.pathname === '/') {
        navigate({ name: 'library', folderId: null }, true);
      }
    },
    [navigate],
  );

  const handleImportSidecarJson = useCallback(async () => {
    if (!accessToken || !activeFile) {
      return;
    }
    try {
      const picked = await pickDriveJson(accessToken);
      if (!picked) {
        return;
      }
      const imported = await importSidecarFileById({
        accessToken,
        sidecarFile: picked,
        pdfFile: activeFile,
        currentUser: user,
      });
      if (!imported) {
        setOpenError(`Could not load annotations from ${picked.name}`);
        return;
      }
      await refreshActiveSidecars();
    } catch (err) {
      setOpenError(
        err instanceof Error ? err.message : 'Failed to import annotation JSON',
      );
    }
  }, [accessToken, activeFile, refreshActiveSidecars, user]);

  const selectedItem = useMemo(() => {
    if (!selectedAnnotationId) {
      return null;
    }
    for (const layer of layers) {
      if (!layer.visible) {
        continue;
      }
      const annotation = layer.annotations.find(
        (ann) => ann.id === selectedAnnotationId,
      );
      if (annotation) {
        return { layer, annotation };
      }
    }
    return null;
  }, [layers, selectedAnnotationId]);

  const exitReaderToLibrary = useCallback(() => {
    if (isFullscreen) {
      void toggleFullscreen();
    }
    navigate({ name: 'library', folderId: null });
  }, [isFullscreen, navigate, toggleFullscreen]);

  const exitReaderToSettings = useCallback(() => {
    if (isFullscreen) {
      void toggleFullscreen();
    }
    navigate({ name: 'settings' });
  }, [isFullscreen, navigate, toggleFullscreen]);

  if (accessToken && route.name === 'reader') {
    return (
      <>
        {isOpeningBook && (
          <LoadingScreen
            overlay
            message="Opening PDF…"
            submessage="Loading document pages and annotations"
          />
        )}
        <FocusReaderView
          activeFile={activeFile}
          pdfDoc={pdfDoc}
          documentModel={documentModel}
          layers={layers}
          currentUserId={user?.sub ?? null}
          authorHue={authorHue}
          canEdit={canEdit}
          accessCapability={accessCapability}
          readerMode={readerMode}
          isFullscreen={isFullscreen}
          isSyncingLayers={isSyncingLayers}
          isExporting={isExporting}
          hasPdfBytes={Boolean(activePdfBytes)}
          canImportJson={Boolean(activeFile && isPickerConfigured())}
          resolvedTheme={resolvedTheme}
          syncStatus={syncStatus}
          syncError={syncError}
          openError={openError}
          selectedAnnotationId={selectedAnnotationId}
          strandedAnnotationIds={strandedAnnotationIds}
          scrollToPageRequest={scrollToPageRequest}
          initialPage={
            restoredBookState?.fileId === activeFile?.id
              ? restoredBookState?.page
              : undefined
          }
          initialScale={
            restoredBookState?.fileId === activeFile?.id
              ? restoredBookState?.scale
              : undefined
          }
          readingStats={activeReadingDisplay}
          onExitToLibrary={exitReaderToLibrary}
          onOpenSettings={exitReaderToSettings}
          onToggleTheme={toggleTheme}
          onSetReaderMode={setReaderMode}
          onToggleFullscreen={() => void toggleFullscreen()}
          onReadingStateChange={handleReadingProgressUpdate}
          onCreateAnnotation={handleCreateAnnotation}
          onSelectAnnotation={selectAnnotation}
          onUpdateComment={handleUpdateComment}
          onUpdateColor={handleUpdateColor}
          onDeleteAnnotation={handleDeleteAnnotation}
          onToggleBookmark={handleToggleBookmark}
          onUpdateBookmarkLabel={handleUpdateBookmarkLabel}
          onDeleteBookmark={handleDeleteBookmark}
          onToggleLayerVisibility={handleToggleLayerVisibility}
          onSyncLayers={() => void refreshActiveSidecars()}
          onImportJson={() => void handleImportSidecarJson()}
          onExport={(mode) => void handleExport(mode)}
          onStrandedChange={setStrandedAnnotationIds}
        />
        {selectedItem && (
          <AnnotationInspector
            annotation={selectedItem.annotation}
            layer={selectedItem.layer}
            isOwn={selectedItem.layer.authorId === user?.sub}
            canEdit={canEdit}
            onUpdateColor={handleUpdateColor}
            onUpdateComment={handleUpdateComment}
            onDelete={handleDeleteAnnotation}
            onClose={() => selectAnnotation(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F1E8] text-[#2B2118] dark:bg-[#1A1612] dark:text-[#F3ECE2]">
      {isOpeningBook && (
        <LoadingScreen
          overlay
          message="Opening PDF…"
          submessage="Loading document pages and annotations"
        />
      )}

      <EditorialNavbar
        activeSection={route.name === 'settings' ? 'settings' : libraryTab}
        searchQuery={librarySearchQuery}
        isUploading={isUploadingPdf}
        isSignedIn={Boolean(accessToken)}
        resolvedTheme={resolvedTheme}
        onSelectTab={(tab) => {
          setLibraryTab(tab);
          if (route.name !== 'library') {
            navigate({ name: 'library', folderId: null });
          }
        }}
        onOpenSettings={() => navigate({ name: 'settings' })}
        onSearchChange={(q) => {
          setLibrarySearchQuery(q);
          if (route.name !== 'library') {
            navigate({ name: 'library', folderId: null });
          }
        }}
        onUploadFiles={(files) => void handleUploadPdfFiles(files)}
        onToggleTheme={toggleTheme}
        onFilesLoaded={handleFilesLoaded}
      />

      <main className="min-w-0 flex-1">
        {!GOOGLE_CLIENT_ID && (
          <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
            <div
              role="status"
              className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 text-sm text-[#2B2118] dark:border-[#362D24] dark:bg-[#241E18] dark:text-[#F3ECE2]"
            >
              <p className="font-serif font-semibold">
                Google OAuth Client ID not configured
              </p>
              <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
                Copy <code>.env.local.example</code> to <code>.env.local</code> and
                set <code>VITE_GOOGLE_CLIENT_ID</code>,{' '}
                <code>VITE_GOOGLE_API_KEY</code>, and{' '}
                <code>VITE_GOOGLE_APP_ID</code>. See <code>README.md</code>.
              </p>
            </div>
          </div>
        )}

        {sessionExpired && (
          <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#B4532A]/40 bg-[#FDF3EE] p-4 text-sm text-[#8D3917] dark:border-[#B4532A]/50 dark:bg-[#2F1E17] dark:text-[#F4B497]"
            >
              <span>Your Google Drive session expired. Click to continue.</span>
              <LoginButton onFilesLoaded={handleFilesLoaded} label="Continue session" />
            </div>
          </div>
        )}

        {authError && (
          <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
            <div
              role="alert"
              className="rounded-[14px] border border-[#B4532A]/40 bg-[#FDF3EE] p-4 text-sm text-[#8D3917] dark:border-[#B4532A]/50 dark:bg-[#2F1E17] dark:text-[#F4B497]"
            >
              {authError}
            </div>
          </div>
        )}

        {!accessToken ? (
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            {isRestoring ? (
              <LoadingScreen
                message="Restoring your session…"
                submessage="Reconnecting to Google Drive"
              />
            ) : (
              <section className="mx-auto max-w-md rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-7 text-center shadow-[0_14px_34px_-12px_rgba(43,33,24,0.18)] sm:p-9 dark:border-[#362D24] dark:bg-[#241E18] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.55)]">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-[14px] bg-[#EFE8DA] text-[#B4532A] dark:bg-[#312920]">
                  <NotepadLogo className="h-8 w-8" />
                </div>
                <h2 className="font-serif text-xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                  Your warm editorial bookshelf
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#736355] dark:text-[#B3A496]">
                  Connect with Google Drive (<code>drive.file</code> scope only) to read, highlight, and sync notes across devices.
                </p>
                <div className="mt-6 flex justify-center">
                  <LoginButton onFilesLoaded={handleFilesLoaded} />
                </div>
              </section>
            )}
          </div>
        ) : (
          <>
            {route.name === 'settings' && (
              <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
                <SettingsView
                  resolvedTheme={resolvedTheme}
                  onToggleTheme={toggleTheme}
                  onBackToLibrary={() =>
                    navigate({ name: 'library', folderId: null })
                  }
                />
              </div>
            )}

            {route.name === 'library' &&
              (isLoadingFiles && ownedFiles.length === 0 ? (
                <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
                  <LoadingScreen
                    message="Loading your Drive library…"
                    submessage="Fetching folders and PDFs"
                  />
                </div>
              ) : (
                <EditorialLibraryView
                  accessToken={accessToken}
                  activeTab={libraryTab}
                  ownedFiles={ownedFiles}
                  sharedFiles={sharedFiles}
                  readingStates={readingStates}
                  activeFolderId={route.folderId}
                  searchQuery={librarySearchQuery}
                  isLoading={isLoadingFiles}
                  isUploading={isUploadingPdf}
                  error={libraryError}
                  onSelectTab={setLibraryTab}
                  onSelectFolder={(folderId) =>
                    navigate({ name: 'library', folderId })
                  }
                  onRefresh={() => void handleRefreshOwned()}
                  onUploaded={(file) =>
                    setOwnedFiles((prev) => [
                      file,
                      ...prev.filter((f) => f.id !== file.id),
                    ])
                  }
                  onUploadFiles={(files) => void handleUploadPdfFiles(files)}
                  onAddedShared={(file) => void handleAddSharedFile(file)}
                  onRemoveShared={(fileId) => void handleRemoveSharedFile(fileId)}
                  onOpenBook={handleOpenBook}
                  onError={setLibraryError}
                />
              ))}
          </>
        )}
      </main>

      {accessToken && (
        <MobileFabMenu
          hasActiveBook={false}
          readerMode={readerMode}
          reflowDisabled={Boolean(documentModel?.isScanned)}
          isFullscreen={isFullscreen}
          isSyncingLayers={isSyncingLayers}
          isExporting={isExporting}
          notesCount={0}
          resolvedTheme={resolvedTheme}
          onOpenLibrary={() => navigate({ name: 'library', folderId: null })}
          onOpenSettings={() => navigate({ name: 'settings' })}
          onToggleReaderMode={setReaderMode}
          onToggleFullscreen={() => void toggleFullscreen()}
          onToggleNotes={() => undefined}
          onToggleTheme={toggleTheme}
          onSyncLayers={() => void refreshActiveSidecars()}
          onExport={(mode) => void handleExport(mode)}
        />
      )}
    </div>
  );
}
