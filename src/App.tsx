import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import clsx from 'clsx';
import { LoadingScreen } from './components/LoadingScreen';
import { MobileFabMenu } from './components/MobileFabMenu';
import { NavSidebar } from './components/NavSidebar';
import { NotepadLogo } from './components/NotepadLogo';
import { GOOGLE_CLIENT_ID } from './features/auth/AuthProvider';
import { LoginButton } from './features/auth/LoginButton';
import { useAuth } from './features/auth/useAuth';
import { AnnotationInspector } from './features/annotations/AnnotationInspector';
import { LayerPanel } from './features/annotations/LayerPanel';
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
import { OwnedLibraryView } from './features/library/ownedLibrary/OwnedLibraryView';
import { SharedLibraryView } from './features/library/sharedLibrary/SharedLibraryView';
import { textAnchorToRects } from './features/pdf/anchors/textAnchorToRects';
import { buildDocumentModel } from './features/pdf/documentModel/buildDocumentModel';
import { PageView } from './features/pdf/pageView/PageView';
import {
  buildPdfDocumentParams,
  ensurePdfWorkerConfigured,
} from './features/pdf/pdfWorker';
import { ReflowView } from './features/pdf/reflowView/ReflowView';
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
import { computeProgressPct, formatReadingDuration } from './lib/readingStats';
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFullscreenPanel, setShowFullscreenPanel] = useState(false);
  const [showFullscreenControls, setShowFullscreenControls] = useState(false);
  const [showMobileNotesDrawer, setShowMobileNotesDrawer] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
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
      updatedAt: Date.now(),
    };
    activeReadingRef.current = snapshot;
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
        setShowFullscreenControls(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
        setShowFullscreenControls(false);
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
      setShowFullscreenControls(false);
      setIsFullscreen(true);
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // Fallback fixed full-viewport overlay remains active where Fullscreen API is unavailable.
      }
      return;
    }

    setShowFullscreenControls(false);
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

      current.totalReadingMs += delta;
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
  const totalNotesCount = useMemo(
    () =>
      layers
        .filter((l) => l.visible)
        .reduce(
          (sum, l) => sum + l.annotations.length + (l.bookmarks?.length ?? 0),
          0,
        ),
    [layers],
  );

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
    async (file: DriveFile, updateUrl: boolean) => {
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
          Math.min(loadedPdf.numPages, Math.round(savedReading?.lastPage ?? 1)),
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
    (file: DriveFile) => {
      void openBookInternal(file, true);
    },
    [openBookInternal],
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

  const layerPanelNode = (
    <LayerPanel
      layers={layers}
      currentUserId={user?.sub ?? null}
      canEdit={canEdit}
      selectedAnnotationId={selectedAnnotationId}
      strandedAnnotationIds={strandedAnnotationIds}
      isReflowMode={readerMode === 'reflow'}
      syncStatus={syncStatus}
      syncError={syncError}
      canImportJson={Boolean(activeFile && isPickerConfigured())}
      onImportJson={() => void handleImportSidecarJson()}
      onToggleVisibility={handleToggleLayerVisibility}
      onSelectAnnotation={(ann, jumpToPageView) => {
        selectAnnotation(ann.id);
        setShowMobileNotesDrawer(false);
        if (jumpToPageView || readerMode === 'page') {
          setReaderMode('page');
          setScrollToPageRequest({
            page: ann.textAnchor.page,
            nonce: Date.now(),
          });
        }
      }}
      onUpdateComment={handleUpdateComment}
      onUpdateColor={handleUpdateColor}
      onDeleteAnnotation={handleDeleteAnnotation}
      onSelectBookmark={(bm) => {
        setShowMobileNotesDrawer(false);
        setReaderMode('page');
        setScrollToPageRequest({
          page: bm.page,
          nonce: Date.now(),
        });
      }}
      onUpdateBookmarkLabel={handleUpdateBookmarkLabel}
      onDeleteBookmark={handleDeleteBookmark}
    />
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {isOpeningBook && (
        <LoadingScreen
          overlay
          message="Opening PDF…"
          submessage="Loading document pages and annotations"
        />
      )}

      <header className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex w-full items-center justify-between gap-4 px-3 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {accessToken && (
              <button
                type="button"
                aria-label={isSidebarOpen ? 'Close navigation drawer' : 'Open navigation drawer'}
                aria-expanded={isSidebarOpen}
                onClick={() => setIsSidebarOpen((prev) => !prev)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    d="M3 5h14M3 10h14M3 15h14"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}

            <a
              href="/library"
              onClick={(e) => {
                e.preventDefault();
                navigate({ name: 'library', folderId: null });
              }}
              className="flex min-w-0 items-center gap-2 text-slate-900 dark:text-slate-100"
            >
              <NotepadLogo className="h-6 w-6 shrink-0" />
              <div className="min-w-0">
                <h1 className="text-base font-semibold tracking-tight sm:text-lg">
                  PdfAnnotator
                </h1>
              </div>
            </a>

            {accessToken && (
              <nav
                aria-label="Primary"
                className="hidden items-center gap-1 pl-2 text-xs md:flex"
              >
                <a
                  href="/library"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'library', folderId: null });
                  }}
                  className={clsx(
                    'rounded-md px-2.5 py-1.5 font-medium transition-colors',
                    route.name === 'library'
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                >
                  Library
                </a>
                {activeFile && (
                  <a
                    href={`/reader/${encodeURIComponent(activeFile.id)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate({
                        name: 'reader',
                        fileId: activeFile.id,
                        view: readerMode,
                      });
                    }}
                    className={clsx(
                      'max-w-[200px] truncate rounded-md px-2.5 py-1.5 font-medium transition-colors',
                      route.name === 'reader'
                        ? 'bg-slate-900 text-white dark:bg-blue-600'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                    )}
                  >
                    {activeFile.name}
                  </a>
                )}
                <a
                  href="/settings"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate({ name: 'settings' });
                  }}
                  className={clsx(
                    'rounded-md px-2.5 py-1.5 font-medium transition-colors',
                    route.name === 'settings'
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                >
                  Settings
                </a>
              </nav>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
              className="hidden rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
            </button>
            <LoginButton onFilesLoaded={handleFilesLoaded} />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {accessToken && (
          <NavSidebar
            isOpen={isSidebarOpen}
            route={route}
            activeFile={activeFile}
            ownedFiles={ownedFiles}
            sharedFilesCount={sharedFiles.length}
            resolvedTheme={resolvedTheme}
            onNavigate={(nextRoute) => navigate(nextRoute)}
            onToggleTheme={toggleTheme}
            onCloseMobile={() => setIsSidebarOpen(false)}
          />
        )}

        <main className="min-w-0 flex-1 space-y-4 px-3 py-4 pb-20 sm:space-y-6 sm:px-6 sm:py-6 sm:pb-6">
        {!GOOGLE_CLIENT_ID && (
          <div
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <p className="font-medium">Google OAuth Client ID not configured</p>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
              Copy <code>.env.local.example</code> to <code>.env.local</code> and
              set <code>VITE_GOOGLE_CLIENT_ID</code>,{' '}
              <code>VITE_GOOGLE_API_KEY</code>, and{' '}
              <code>VITE_GOOGLE_APP_ID</code>. See <code>README.md</code>.
            </p>
          </div>
        )}

        {sessionExpired && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <span>Your Google Drive session expired. Click to continue.</span>
            <LoginButton onFilesLoaded={handleFilesLoaded} label="Continue session" />
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
          >
            {authError}
          </div>
        )}

        {!accessToken ? (
          isRestoring ? (
            <LoadingScreen
              message="Restoring your session…"
              submessage="Reconnecting to Google Drive"
            />
          ) : (
            <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                <NotepadLogo className="h-8 w-8" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Sign in to access your Drive library
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Uses only the restricted <code>drive.file</code> scope — no server,
                no database, and only files you create or open via Google Picker.
              </p>
              <div className="mt-5 flex justify-center">
                <LoginButton onFilesLoaded={handleFilesLoaded} />
              </div>
            </section>
          )
        ) : (
          <>
            {route.name === 'settings' && (
              <SettingsView
                resolvedTheme={resolvedTheme}
                onToggleTheme={toggleTheme}
                onBackToLibrary={() =>
                  navigate({ name: 'library', folderId: null })
                }
              />
            )}

            {route.name === 'library' && (
              isLoadingFiles && ownedFiles.length === 0 ? (
                <LoadingScreen
                  message="Loading your Drive library…"
                  submessage="Fetching folders and PDFs"
                />
              ) : (
                <div className="space-y-6">
                  <OwnedLibraryView
                    accessToken={accessToken}
                    files={ownedFiles}
                    readingStates={readingStates}
                    activeFolderId={route.folderId}
                    isLoading={isLoadingFiles}
                    error={libraryError}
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
                    onOpenBook={handleOpenBook}
                    onError={setLibraryError}
                  />

                  <SharedLibraryView
                    accessToken={accessToken}
                    sharedFiles={sharedFiles}
                    readingStates={readingStates}
                    onAddedShared={(file) => void handleAddSharedFile(file)}
                    onRemoveShared={(fileId) => void handleRemoveSharedFile(fileId)}
                    onOpenBook={handleOpenBook}
                    onError={setLibraryError}
                  />
                </div>
              )
            )}

            {route.name === 'reader' && (
              <section
                className={clsx(
                  isFullscreen
                    ? clsx(
                        'fixed inset-0 z-50 flex flex-col bg-slate-100 dark:bg-slate-950',
                        showFullscreenControls && 'gap-2 p-2 sm:p-3',
                      )
                    : 'space-y-3',
                )}
              >
                {(!isFullscreen || showFullscreenControls) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isFullscreen) {
                          void toggleFullscreen();
                        }
                        navigate({ name: 'library', folderId: null });
                      }}
                      className="hidden rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      ← Library
                    </button>
                    <h2 className="min-w-0 truncate text-sm font-semibold text-slate-700 dark:text-slate-200">
                      {activeFile ? activeFile.name : 'Loading PDF…'}
                    </h2>
                    {activeFile && activeReadingDisplay && (
                      <span
                        title="Reading progress and time spent on this PDF"
                        className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {computeProgressPct(
                          activeReadingDisplay.page,
                          activeReadingDisplay.totalPages,
                        )}
                        % • {formatReadingDuration(activeReadingDisplay.totalReadingMs)}
                      </span>
                    )}
                  </div>

                  {/* Desktop toolbar controls (mobile uses bottom-right Notepad FAB) */}
                  <div className="hidden flex-wrap items-center gap-2 sm:flex">
                    {activeFile && (
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className={clsx(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                          isFullscreen
                            ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-700 dark:border-blue-500 dark:bg-blue-600'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
                        )}
                      >
                        {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                      </button>
                    )}

                    {activeFile && isFullscreen && (
                      <button
                        type="button"
                        onClick={() => setShowFullscreenPanel((prev) => !prev)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {showFullscreenPanel
                          ? 'Hide notes'
                          : `Layers & Notes (${totalNotesCount})`}
                      </button>
                    )}

                    {activeFile && (
                      <button
                        type="button"
                        disabled={isSyncingLayers}
                        onClick={() => void refreshActiveSidecars()}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {isSyncingLayers ? 'Syncing…' : 'Sync layers'}
                      </button>
                    )}

                    {activePdfBytes && (
                      <div className="inline-flex rounded-md border border-slate-300 bg-white text-xs dark:border-slate-700 dark:bg-slate-800">
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExport('all')}
                          className="border-r border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Export all
                        </button>
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExport('mine')}
                          className="border-r border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          My layer
                        </button>
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExport('original')}
                          className="px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          Original
                        </button>
                      </div>
                    )}

                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setReaderMode('page')}
                        className={clsx(
                          'rounded px-2.5 py-1 font-medium',
                          readerMode === 'page'
                            ? 'bg-slate-900 text-white dark:bg-blue-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                        )}
                      >
                        Page view
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(documentModel?.isScanned)}
                        onClick={() => setReaderMode('reflow')}
                        className={clsx(
                          'rounded px-2.5 py-1 font-medium',
                          readerMode === 'reflow'
                            ? 'bg-slate-900 text-white dark:bg-blue-600'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                          documentModel?.isScanned && 'cursor-not-allowed opacity-40',
                        )}
                      >
                        Reflow view
                      </button>
                    </div>
                  </div>
                </div>
                )}

                {activeFile && accessCapability === 'view' && (
                  <div
                    role="status"
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    Read-only — ask the owner for edit access to annotate.
                  </div>
                )}

                {openError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
                  >
                    {openError}
                  </div>
                )}

                <div
                  className={clsx(
                    'grid grid-cols-1 gap-4',
                    isFullscreen ? 'min-h-0 flex-1' : '',
                    (!isFullscreen || showFullscreenPanel) &&
                      'lg:grid-cols-[minmax(0,1fr)_320px]',
                  )}
                >
                  <div className={clsx('min-w-0', isFullscreen && 'min-h-0 h-full')}>
                    {readerMode === 'page' ? (
                      <PageView
                        pdfDoc={pdfDoc}
                        documentModel={documentModel}
                        layers={layers}
                        currentUserId={user?.sub ?? null}
                        authorHue={authorHue}
                        canEdit={canEdit}
                        isFullscreen={isFullscreen}
                        showToolbar={!isFullscreen || showFullscreenControls}
                        selectedAnnotationId={selectedAnnotationId}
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
                        onReadingStateChange={handleReadingProgressUpdate}
                        onCreateAnnotation={handleCreateAnnotation}
                        onSelectAnnotation={selectAnnotation}
                        onToggleBookmark={handleToggleBookmark}
                      />
                    ) : (
                      <ReflowView
                        pdfDoc={pdfDoc}
                        documentModel={documentModel}
                        layers={layers}
                        authorHue={authorHue}
                        canEdit={canEdit}
                        isFullscreen={isFullscreen}
                        showToolbar={!isFullscreen || showFullscreenControls}
                        initialPage={
                          restoredBookState?.fileId === activeFile?.id
                            ? restoredBookState?.page
                            : undefined
                        }
                        onPageChange={(page, totalPages) =>
                          handleReadingProgressUpdate({ page, totalPages })
                        }
                        onCreateAnnotation={handleCreateAnnotation}
                        onStrandedChange={setStrandedAnnotationIds}
                      />
                    )}
                  </div>

                  {(!isFullscreen || showFullscreenPanel) && (
                    <div
                      className={clsx(
                        isFullscreen
                          ? 'hidden max-h-[38vh] overflow-y-auto sm:block lg:max-h-full'
                          : 'hidden sm:block',
                      )}
                    >
                      {layerPanelNode}
                    </div>
                  )}
                </div>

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

                {showMobileNotesDrawer && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Layers and Notes"
                    className="fixed inset-0 z-[55] flex flex-col justify-end sm:hidden"
                  >
                    <div
                      className="fixed inset-0 bg-slate-950/50"
                      onClick={() => setShowMobileNotesDrawer(false)}
                    />
                    <div className="relative z-10 max-h-[80vh] overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-slate-50 p-3 shadow-2xl dark:border-slate-800 dark:bg-slate-950">
                      <div className="mb-2 flex items-center justify-between px-1">
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Layers & Notes
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowMobileNotesDrawer(false)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                        >
                          Close
                        </button>
                      </div>
                      {layerPanelNode}
                    </div>
                  </div>
                )}
              </section>
            )}

            <MobileFabMenu
              hasActiveBook={route.name === 'reader' && Boolean(activeFile)}
              readerMode={readerMode}
              reflowDisabled={Boolean(documentModel?.isScanned)}
              isFullscreen={isFullscreen}
              showFullscreenControls={showFullscreenControls}
              isSyncingLayers={isSyncingLayers}
              isExporting={isExporting}
              notesCount={totalNotesCount}
              resolvedTheme={resolvedTheme}
              onOpenLibrary={() => {
                if (isFullscreen) {
                  void toggleFullscreen();
                }
                navigate({ name: 'library', folderId: null });
              }}
              onOpenSettings={() => {
                if (isFullscreen) {
                  void toggleFullscreen();
                }
                navigate({ name: 'settings' });
              }}
              onToggleReaderMode={setReaderMode}
              onToggleFullscreen={() => void toggleFullscreen()}
              onToggleFullscreenControls={() => setShowFullscreenControls((prev) => !prev)}
              onToggleNotes={() => {
                if (isFullscreen && window.innerWidth >= 640) {
                  setShowFullscreenPanel((prev) => !prev);
                  return;
                }
                setShowMobileNotesDrawer((prev) => !prev);
              }}
              onToggleTheme={toggleTheme}
              onSyncLayers={() => void refreshActiveSidecars()}
              onExport={(mode) => void handleExport(mode)}
            />
          </>
        )}
        </main>
      </div>
    </div>
  );
}
