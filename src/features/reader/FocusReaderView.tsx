import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import clsx from 'clsx';
import { MobileFabMenu } from '../../components/MobileFabMenu';
import { computeProgressPct, formatReadingDuration } from '../../lib/readingStats';
import type { ResolvedTheme } from '../../lib/theme';
import type { Annotation, Bookmark, Rect } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';
import type { DocumentModel } from '../../types/document';
import type { SyncStatus } from '../annotations/store';
import type { DriveFile } from '../drive/types';
import { resolveDestinationPage, type PdfOutlineItem } from '../pdf/pageView/pdfLinks';
import { searchPdfDocument, type PdfSearchHit } from '../pdf/pageView/pdfSearch';
import {
  OutlineTree,
  PAGE_MAX_SCALE,
  PAGE_MIN_SCALE,
  PageView,
  type PageViewHandle,
} from '../pdf/pageView/PageView';
import { ReflowView, type ReflowViewHandle } from '../pdf/reflowView/ReflowView';
import { FocusRightPanel, type RightPanelTab } from './FocusRightPanel';

type LeftDrawer = 'toc' | 'bookmarks' | 'search' | 'tools' | null;

interface FocusReaderViewProps {
  activeFile: DriveFile | null;
  pdfDoc: PDFDocumentProxy | null;
  documentModel: DocumentModel | null;
  layers: CollaboratorLayer[];
  currentUserId: string | null;
  authorHue: number;
  canEdit: boolean;
  accessCapability: string;
  readerMode: 'page' | 'reflow';
  isFullscreen: boolean;
  isSyncingLayers: boolean;
  isExporting: boolean;
  hasPdfBytes: boolean;
  canImportJson: boolean;
  resolvedTheme: ResolvedTheme;
  syncStatus: SyncStatus;
  syncError: string | null;
  openError: string | null;
  selectedAnnotationId: string | null;
  strandedAnnotationIds: Set<string>;
  scrollToPageRequest: { page: number; nonce: number } | null;
  initialPage?: number;
  initialScale?: number;
  readingStats: { page: number; totalPages: number; totalReadingMs: number } | null;
  onExitToLibrary: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onSetReaderMode: (view: 'page' | 'reflow') => void;
  onToggleFullscreen: () => void;
  onReadingStateChange: (update: {
    page: number;
    totalPages: number;
    scale?: number;
  }) => void;
  onCreateAnnotation: (annotation: Annotation) => void;
  onSelectAnnotation: (id: string | null) => void;
  onUpdateComment: (id: string, comment: string) => void;
  onUpdateColor: (id: string, color: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onToggleBookmark: (page: number) => void;
  onUpdateBookmarkLabel: (id: string, label: string) => void;
  onDeleteBookmark: (id: string) => void;
  onToggleLayerVisibility: (authorId: string) => void;
  onSyncLayers: () => void;
  onImportJson: () => void;
  onExport: (mode: 'all' | 'mine' | 'original') => void;
  onStrandedChange: (ids: Set<string>) => void;
}

interface RailIconButtonProps {
  label: string;
  tooltip: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function RailIconButton({
  label,
  tooltip,
  active = false,
  onClick,
  children,
}: RailIconButtonProps) {
  return (
    <div className="group relative flex justify-center">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active || undefined}
        title={tooltip}
        onClick={onClick}
        className={clsx(
          'flex h-10 w-10 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-[#3B82F6]',
          active
            ? 'bg-[#3B82F6]/20 text-[#3B82F6]'
            : 'text-[#A9B1BD] hover:bg-white/5 hover:text-[#E6E9EE]',
        )}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-1/2 left-full z-50 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#232831] bg-[#1C2129] px-2.5 py-1 text-[11px] font-medium text-[#E6E9EE] opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {tooltip}
      </span>
    </div>
  );
}

export function FocusReaderView({
  activeFile,
  pdfDoc,
  documentModel,
  layers,
  currentUserId,
  authorHue,
  canEdit,
  accessCapability,
  readerMode,
  isFullscreen,
  isSyncingLayers,
  isExporting,
  hasPdfBytes,
  canImportJson,
  resolvedTheme,
  syncStatus,
  syncError,
  openError,
  selectedAnnotationId,
  strandedAnnotationIds,
  scrollToPageRequest,
  initialPage,
  initialScale,
  readingStats,
  onExitToLibrary,
  onOpenSettings,
  onToggleTheme,
  onSetReaderMode,
  onToggleFullscreen,
  onReadingStateChange,
  onCreateAnnotation,
  onSelectAnnotation,
  onUpdateComment,
  onUpdateColor,
  onDeleteAnnotation,
  onToggleBookmark,
  onUpdateBookmarkLabel,
  onDeleteBookmark,
  onToggleLayerVisibility,
  onSyncLayers,
  onImportJson,
  onExport,
  onStrandedChange,
}: FocusReaderViewProps) {
  const pageViewRef = useRef<PageViewHandle | null>(null);
  const reflowViewRef = useRef<ReflowViewHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastLeftDrawerRef = useRef<Exclude<LeftDrawer, null>>('toc');

  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [leftDrawer, setLeftDrawer] = useState<LeftDrawer>(null);
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [rightTab, setRightTab] = useState<RightPanelTab>('notes');
  const [quickNoteNonce, setQuickNoteNonce] = useState(0);
  const [showFullscreenControls, setShowFullscreenControls] = useState(false);

  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchHits, setSearchHits] = useState<PdfSearchHit[]>([]);
  const [searchStatus, setSearchStatus] = useState<{
    isSearching: boolean;
    scannedPages: number;
    totalPages: number;
    totalChars: number;
  }>({ isSearching: false, scannedPages: 0, totalPages: 0, totalChars: 0 });
  const [activeHitIndex, setActiveHitIndex] = useState<number>(-1);
  const [searchHighlight, setSearchHighlight] = useState<{
    page: number;
    rects: Rect[];
    nonce: number;
  } | null>(null);
  const [columnWidthPx, setColumnWidthPx] = useState(640);
  const [showFigures, setShowFigures] = useState(true);

  const [currentPage, setCurrentPage] = useState(initialPage ?? 1);
  const [totalPages, setTotalPages] = useState(pdfDoc?.numPages ?? 1);
  const [currentScale, setCurrentScale] = useState(initialScale ?? 1.1);

  const [isEditingPage, setIsEditingPage] = useState(false);
  const [pageDraft, setPageDraft] = useState(String(initialPage ?? 1));
  const [isEditingZoom, setIsEditingZoom] = useState(false);
  const [zoomDraft, setZoomDraft] = useState(
    String(Math.round((initialScale ?? 1.1) * 100)),
  );

  useEffect(() => {
    setShowFullscreenControls(false);
    if (isFullscreen) {
      setLeftRailOpen(false);
      setLeftDrawer(null);
      setRightOpen(false);
    } else {
      setLeftRailOpen(true);
    }
  }, [isFullscreen]);

  useEffect(() => {
    if (pdfDoc) {
      setTotalPages(pdfDoc.numPages);
    }
  }, [pdfDoc]);

  useEffect(() => {
    if (leftDrawer === 'search') {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }, [leftDrawer]);

  const toggleLeftDrawer = useCallback((target: Exclude<LeftDrawer, null>) => {
    lastLeftDrawerRef.current = target;
    setLeftDrawer((prev) => (prev === target ? null : target));
  }, []);

  const jumpToPage = useCallback(
    (page: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.round(page)));
      if (readerMode === 'page') {
        pageViewRef.current?.jumpToPage(clamped);
      } else {
        reflowViewRef.current?.scrollToPage(clamped);
      }
      setCurrentPage(clamped);
      setPageDraft(String(clamped));
    },
    [readerMode, totalPages],
  );

  const handleViewportReadingState = useCallback(
    (update: { page: number; totalPages: number; scale?: number }) => {
      setCurrentPage(update.page);
      setTotalPages(update.totalPages);
      if (!isEditingPage) {
        setPageDraft(String(update.page));
      }
      if (update.scale !== undefined) {
        setCurrentScale(update.scale);
        if (!isEditingZoom) {
          setZoomDraft(String(Math.round(update.scale * 100)));
        }
      }
      onReadingStateChange(update);
    },
    [isEditingPage, isEditingZoom, onReadingStateChange],
  );

  const handleCreatePageNote = useCallback(
    (comment: string) => {
      if (!canEdit) {
        return;
      }
      const firstItem = documentModel?.pages[currentPage - 1]?.[0];
      const now = new Date().toISOString();
      onCreateAnnotation({
        id: crypto.randomUUID(),
        type: 'comment',
        color: '#facc15',
        comment,
        textAnchor: {
          page: currentPage,
          itemIndex: firstItem?.itemIndex ?? 0,
          charStart: firstItem?.charStart ?? 0,
          charEnd: firstItem?.charEnd ?? 0,
          quote: `Page ${currentPage} note`,
          prefix: '',
          suffix: '',
        },
        rects: [],
        createdAt: now,
        updatedAt: now,
      });
    },
    [canEdit, currentPage, documentModel, onCreateAnnotation],
  );

  // Focus reader keyboard shortcuts: <- / ->, +/-, N, B, F, [, ]
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToPage(currentPage - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToPage(currentPage + 1);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        if (readerMode === 'page') {
          pageViewRef.current?.zoomIn();
        }
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        if (readerMode === 'page') {
          pageViewRef.current?.zoomOut();
        }
      } else if (event.key.toLowerCase() === 'n') {
        if (!canEdit) return;
        event.preventDefault();
        const handledBySelection =
          readerMode === 'page'
            ? pageViewRef.current?.openNoteIfSelected()
            : reflowViewRef.current?.openNoteIfSelected();
        if (!handledBySelection) {
          setRightOpen(true);
          setRightTab('notes');
          setQuickNoteNonce((n) => n + 1);
        }
      } else if (event.key.toLowerCase() === 'b') {
        if (!canEdit) return;
        event.preventDefault();
        onToggleBookmark(currentPage);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        onToggleFullscreen();
      } else if (event.key === '[') {
        event.preventDefault();
        setLeftDrawer((prev) => (prev ? null : lastLeftDrawerRef.current));
      } else if (event.key === ']') {
        event.preventDefault();
        setRightOpen((prev) => !prev);
      } else if (event.key === 'Escape' && leftDrawer) {
        setLeftDrawer(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canEdit,
    currentPage,
    jumpToPage,
    leftDrawer,
    onToggleBookmark,
    onToggleFullscreen,
    readerMode,
  ]);

  const visibleBookmarks = useMemo(
    () =>
      layers
        .filter((layer) => layer.visible)
        .flatMap((layer) =>
          (layer.bookmarks ?? []).map((bookmark) => ({ layer, bookmark })),
        )
        .sort((a, b) => a.bookmark.page - b.bookmark.page),
    [layers],
  );

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!pdfDoc || !trimmed) {
      setSearchHits([]);
      setActiveHitIndex(-1);
      setSearchHighlight(null);
      setSearchStatus({
        isSearching: false,
        scannedPages: 0,
        totalPages: pdfDoc?.numPages ?? 0,
        totalChars: 0,
      });
      return;
    }

    const controller = new AbortController();
    setActiveHitIndex(-1);
    setSearchHighlight(null);
    setSearchStatus({
      isSearching: true,
      scannedPages: 0,
      totalPages: pdfDoc.numPages,
      totalChars: 0,
    });

    const timer = window.setTimeout(() => {
      void searchPdfDocument({
        pdfDoc,
        query: trimmed,
        maxHits: 500,
        signal: controller.signal,
        onProgress: ({ hits, scannedPages, totalPages: tp, totalChars }) => {
          if (controller.signal.aborted) {
            return;
          }
          setSearchHits(hits);
          setSearchStatus({
            isSearching: scannedPages < tp && hits.length < 500,
            scannedPages,
            totalPages: tp,
            totalChars,
          });
        },
      }).catch(() => {
        if (!controller.signal.aborted) {
          setSearchStatus((prev) => ({ ...prev, isSearching: false }));
        }
      });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pdfDoc, searchTerm]);

  const jumpToSearchHit = useCallback(
    (index: number, hitsList: PdfSearchHit[] = searchHits) => {
      const hit = hitsList[index];
      if (!hit) {
        return;
      }
      setActiveHitIndex(index);
      if (readerMode !== 'page') {
        onSetReaderMode('page');
      }
      setSearchHighlight({
        page: hit.page,
        rects: hit.rects,
        nonce: Date.now(),
      });
      setCurrentPage(hit.page);
      setPageDraft(String(hit.page));
    },
    [onSetReaderMode, readerMode, searchHits],
  );

  const notesCount = useMemo(
    () =>
      layers
        .filter((l) => l.visible)
        .reduce(
          (sum, l) => sum + l.annotations.length + (l.bookmarks?.length ?? 0),
          0,
        ),
    [layers],
  );

  const isCurrentBookmarked = useMemo(() => {
    const own = layers.find((l) => l.authorId === currentUserId);
    return Boolean(own?.bookmarks.some((b) => b.page === currentPage));
  }, [currentPage, currentUserId, layers]);

  const commitPageDraft = () => {
    setIsEditingPage(false);
    const parsed = Number(pageDraft);
    if (Number.isFinite(parsed)) {
      jumpToPage(parsed);
    } else {
      setPageDraft(String(currentPage));
    }
  };

  const commitZoomDraft = () => {
    setIsEditingZoom(false);
    const parsed = Number(zoomDraft.replace('%', '').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      pageViewRef.current?.setZoomPct(parsed);
    } else {
      setZoomDraft(String(Math.round(currentScale * 100)));
    }
  };

  return (
    <div className="focus-reader relative flex h-dvh w-full overflow-hidden bg-[#0F1216] font-sans text-[#E6E9EE]">
      {/* Left 64px Icon Rail (collapsible) */}
      {leftRailOpen && (
        <nav
          aria-label="Reader tools"
          className="z-30 flex w-14 shrink-0 flex-col items-center justify-between border-r border-[#232831] bg-[#1C2129] py-3 sm:w-16"
        >
          <div className="flex flex-col items-center gap-2">
            <RailIconButton
              label="Back to Library"
              tooltip="Library"
              onClick={onExitToLibrary}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12.5 5 7.5 10l5 5"
                />
              </svg>
            </RailIconButton>

            <span className="my-0.5 h-px w-7 bg-[#232831]" aria-hidden="true" />

            <RailIconButton
              label="Table of Contents"
              tooltip="Contents ([)"
              active={leftDrawer === 'toc'}
              onClick={() => toggleLeftDrawer('toc')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  d="M4 5.5h12M4 10h9M4 14.5h11"
                />
              </svg>
            </RailIconButton>

            <RailIconButton
              label="Bookmarks"
              tooltip="Bookmarks (B)"
              active={leftDrawer === 'bookmarks'}
              onClick={() => toggleLeftDrawer('bookmarks')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5.5 3.5h9a1 1 0 0 1 1 1v12l-5.5-3.3-5.5 3.3v-12a1 1 0 0 1 1-1Z"
                />
              </svg>
            </RailIconButton>

            <RailIconButton
              label="Search document"
              tooltip="Search text"
              active={leftDrawer === 'search'}
              onClick={() => toggleLeftDrawer('search')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <circle cx="8.5" cy="8.5" r="5" />
                <path strokeLinecap="round" d="m12.5 12.5 4 4" />
              </svg>
            </RailIconButton>
          </div>

          <div className="flex flex-col items-center gap-2">
            <RailIconButton
              label="Sync and export"
              tooltip="Sync & Export"
              active={leftDrawer === 'tools'}
              onClick={() => toggleLeftDrawer('tools')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10 3.5v8.5m0 0-3-3m3 3 3-3M4.5 14.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5"
                />
              </svg>
            </RailIconButton>

            <RailIconButton
              label={rightOpen ? 'Hide notes panel' : 'Show notes panel'}
              tooltip="Notes & Layers (])"
              active={rightOpen}
              onClick={() => setRightOpen((prev) => !prev)}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <rect x="3" y="3.5" width="14" height="13" rx="2" />
                <path d="M12.5 3.5v13" />
              </svg>
            </RailIconButton>

            <RailIconButton
              label="Hide left sidebar"
              tooltip="Hide sidebar"
              onClick={() => {
                setLeftRailOpen(false);
                setLeftDrawer(null);
              }}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13 5 8 10l5 5M4.5 4.5v11"
                />
              </svg>
            </RailIconButton>
          </div>
        </nav>
      )}

      {/* Slide-over panel from left icon rail */}
      {leftDrawer && (
        <aside
          aria-label="Reader drawer"
          className={clsx(
            'fixed inset-y-0 z-30 flex w-72 flex-col border-r border-[#232831] bg-[#1C2129] text-[#E6E9EE] shadow-2xl',
            leftRailOpen ? 'left-14 sm:left-16' : 'left-0',
          )}
        >
          <div className="flex items-center justify-between border-b border-[#232831] px-4 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A9B1BD]">
              {leftDrawer === 'toc'
                ? 'Table of Contents'
                : leftDrawer === 'bookmarks'
                  ? 'Bookmarks'
                  : leftDrawer === 'search'
                    ? 'Search PDF'
                    : 'Sync & Export'}
            </h2>
            <button
              type="button"
              onClick={() => setLeftDrawer(null)}
              aria-label="Close slide-over panel"
              className="rounded-lg p-1 text-[#A9B1BD] hover:bg-white/5 hover:text-[#E6E9EE]"
            >
              ×
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {leftDrawer === 'toc' &&
              (outline.length === 0 ? (
                <p className="p-2 text-xs text-[#A9B1BD]">
                  No embedded table of contents in this PDF.
                </p>
              ) : (
                <OutlineTree
                  items={outline}
                  onSelect={async (item) => {
                    if (item.url) {
                      window.open(item.url, '_blank', 'noopener,noreferrer');
                      return;
                    }
                    if (!pdfDoc) return;
                    const page = await resolveDestinationPage(pdfDoc, item.dest);
                    if (page !== null) {
                      jumpToPage(page);
                    }
                  }}
                />
              ))}

            {leftDrawer === 'bookmarks' && (
              <div className="space-y-3">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(currentPage)}
                    className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 text-xs font-medium text-[#E6E9EE] hover:border-[#3B82F6]"
                  >
                    Toggle bookmark on page {currentPage}
                  </button>
                )}
                {visibleBookmarks.length === 0 ? (
                  <p className="p-2 text-xs text-[#A9B1BD]">
                    No bookmarks yet. Press B to bookmark the current page.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {visibleBookmarks.map(({ bookmark }) => (
                      <li key={bookmark.id}>
                        <button
                          type="button"
                          onClick={() => jumpToPage(bookmark.page)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-white/5"
                        >
                          <span className="truncate text-[#E6E9EE]">
                            {bookmark.label || `Page ${bookmark.page}`}
                          </span>
                          <span className="shrink-0 text-[11px] font-semibold text-[#3B82F6] tabular-nums">
                            p.{bookmark.page}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {leftDrawer === 'search' && (
              <div className="space-y-3">
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchHits.length > 0) {
                      e.preventDefault();
                      const nextIdx =
                        activeHitIndex >= 0
                          ? (activeHitIndex + (e.shiftKey ? -1 : 1) + searchHits.length) %
                            searchHits.length
                          : 0;
                      jumpToSearchHit(nextIdx);
                    }
                  }}
                  placeholder="Search exact text in PDF…"
                  aria-label="Search inside PDF"
                  className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 text-xs text-[#E6E9EE] placeholder-[#A9B1BD]/60 focus:border-[#3B82F6] focus:outline-none"
                />

                {searchTerm.trim() && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#A9B1BD]">
                    <span className="tabular-nums">
                      {searchStatus.isSearching
                        ? `Scanning ${searchStatus.scannedPages}/${searchStatus.totalPages} (${searchHits.length} found)`
                        : `${searchHits.length}${searchHits.length >= 500 ? '+' : ''} ${
                            searchHits.length === 1 ? 'match' : 'matches'
                          }`}
                    </span>
                    {searchHits.length > 0 && (
                      <div className="flex items-center gap-1">
                        <span className="tabular-nums text-[#E6E9EE]">
                          {activeHitIndex >= 0 ? activeHitIndex + 1 : 0}/{searchHits.length}
                        </span>
                        <button
                          type="button"
                          aria-label="Previous match"
                          onClick={() => {
                            const prevIdx =
                              activeHitIndex > 0
                                ? activeHitIndex - 1
                                : searchHits.length - 1;
                            jumpToSearchHit(prevIdx);
                          }}
                          className="rounded border border-[#232831] bg-[#0F1216] px-1.5 py-0.5 text-[#E6E9EE] hover:border-[#3B82F6]"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label="Next match"
                          onClick={() => {
                            const nextIdx =
                              activeHitIndex >= 0
                                ? (activeHitIndex + 1) % searchHits.length
                                : 0;
                            jumpToSearchHit(nextIdx);
                          }}
                          className="rounded border border-[#232831] bg-[#0F1216] px-1.5 py-0.5 text-[#E6E9EE] hover:border-[#3B82F6]"
                        >
                          ↓
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!searchTerm.trim() ? (
                  <p className="text-xs text-[#A9B1BD]">
                    Type any word or phrase to search directly across all PDF pages.
                  </p>
                ) : searchHits.length === 0 ? (
                  <p className="text-xs text-[#A9B1BD]">
                    {searchStatus.isSearching
                      ? 'Searching pages…'
                      : searchStatus.totalChars < 20
                        ? 'No extractable text found (this looks like a scanned PDF).'
                        : 'No matches found.'}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {searchHits.map((hit, idx) => {
                      const before = hit.snippet.slice(0, hit.matchStartInSnippet);
                      const match = hit.snippet.slice(
                        hit.matchStartInSnippet,
                        hit.matchStartInSnippet + hit.matchLength,
                      );
                      const after = hit.snippet.slice(
                        hit.matchStartInSnippet + hit.matchLength,
                      );
                      const isActive = idx === activeHitIndex;

                      return (
                        <li key={hit.id}>
                          <button
                            type="button"
                            onClick={() => jumpToSearchHit(idx)}
                            className={clsx(
                              'w-full rounded-lg border p-2.5 text-left text-xs transition-colors',
                              isActive
                                ? 'border-[#3B82F6] bg-[#3B82F6]/10'
                                : 'border-[#232831] bg-[#0F1216] hover:border-[#3B82F6]',
                            )}
                          >
                            <span className="text-[10px] font-semibold text-[#3B82F6] tabular-nums">
                              Page {hit.page}
                            </span>
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#E6E9EE]">
                              {before}
                              <mark className="rounded bg-amber-400/35 px-0.5 text-amber-200">
                                {match}
                              </mark>
                              {after}
                            </p>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {leftDrawer === 'tools' && (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-[#232831] bg-[#0F1216] p-3">
                  <p className="truncate font-semibold text-[#E6E9EE]">
                    {activeFile?.name ?? 'PDF Document'}
                  </p>
                  {readingStats && (
                    <p className="mt-1 text-[11px] text-[#A9B1BD] tabular-nums">
                      {computeProgressPct(
                        readingStats.page,
                        readingStats.totalPages,
                      )}
                      % read · {formatReadingDuration(readingStats.totalReadingMs)}{' '}
                      spent
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isSyncingLayers}
                    onClick={onSyncLayers}
                    className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                  >
                    {isSyncingLayers ? 'Syncing layers…' : 'Sync collaborator layers'}
                  </button>
                  {canImportJson && (
                    <button
                      type="button"
                      onClick={onImportJson}
                      className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 font-medium text-[#A9B1BD] hover:text-[#E6E9EE]"
                    >
                      Import sidecar .json
                    </button>
                  )}
                </div>

                {hasPdfBytes && (
                  <div className="space-y-2 border-t border-[#232831] pt-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A9B1BD]">
                      Export PDF
                    </p>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('all')}
                      className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 text-left font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                    >
                      Export all layers
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('mine')}
                      className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 text-left font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                    >
                      Export my annotations
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('original')}
                      className="w-full rounded-lg border border-[#232831] bg-[#0F1216] px-3 py-2 text-left font-medium text-[#A9B1BD] hover:text-[#E6E9EE] disabled:opacity-50"
                    >
                      Download original PDF
                    </button>
                  </div>
                )}

                <div className="space-y-1 border-t border-[#232831] pt-3 text-[11px] text-[#A9B1BD]">
                  <p className="font-semibold text-[#E6E9EE]">Shortcuts</p>
                  <p>← / → : Previous / Next page</p>
                  <p>+ / − : Zoom in / out</p>
                  <p>N : Add note · B : Bookmark</p>
                  <p>F : Fullscreen · [ / ] : Side panels</p>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Center PDF Canvas */}
      <main className="relative flex min-w-0 flex-1 flex-col bg-[#0F1216]">
        {(!isFullscreen || showFullscreenControls) && (
          <div
            role="toolbar"
            aria-label="Reader controls"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232831] bg-[#1C2129] px-3 py-2 text-xs text-[#E6E9EE]"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="max-w-[180px] truncate font-medium text-[#E6E9EE] sm:max-w-[260px]">
                {activeFile ? activeFile.name : 'Loading PDF…'}
              </span>

              {activeFile && readingStats && (
                <span
                  title="Reading progress and time spent"
                  className="rounded-full border border-[#232831] bg-[#0F1216] px-2 py-0.5 text-[11px] text-[#A9B1BD] tabular-nums"
                >
                  {computeProgressPct(
                    readingStats.page,
                    readingStats.totalPages,
                  )}
                  % · {formatReadingDuration(readingStats.totalReadingMs)}
                </span>
              )}

              {/* Clickable Page Indicator */}
              {isEditingPage ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitPageDraft();
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="Jump to page"
                    autoFocus
                    value={pageDraft}
                    onChange={(e) => setPageDraft(e.target.value)}
                    onBlur={commitPageDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setIsEditingPage(false);
                        setPageDraft(String(currentPage));
                      }
                    }}
                    className="w-11 rounded bg-[#0F1216] px-1.5 py-0.5 text-center text-xs font-semibold text-[#E6E9EE] ring-1 ring-[#3B82F6] focus:outline-none"
                  />
                  <span className="text-[11px] text-[#A9B1BD] tabular-nums">
                    / {totalPages}
                  </span>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPageDraft(String(currentPage));
                    setIsEditingPage(true);
                  }}
                  title="Click to jump to page"
                  className="rounded-lg border border-[#232831] bg-[#0F1216] px-2.5 py-1 text-xs font-medium text-[#E6E9EE] tabular-nums hover:border-[#3B82F6]"
                >
                  {currentPage}{' '}
                  <span className="text-[#A9B1BD]">/ {totalPages}</span>
                </button>
              )}

              {canEdit && (
                <button
                  type="button"
                  aria-pressed={isCurrentBookmarked}
                  onClick={() => onToggleBookmark(currentPage)}
                  title="Toggle bookmark (B)"
                  className={clsx(
                    'rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors',
                    isCurrentBookmarked
                      ? 'border-[#3B82F6]/60 bg-[#3B82F6]/20 text-[#3B82F6]'
                      : 'border-[#232831] bg-[#0F1216] text-[#A9B1BD] hover:text-[#E6E9EE]',
                  )}
                >
                  {isCurrentBookmarked ? '★ Bookmarked' : '☆ Bookmark'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {readerMode === 'page' ? (
                <>
                  <button
                    type="button"
                    onClick={() => pageViewRef.current?.centerHorizontally()}
                    title="Center PDF horizontally at current zoom"
                    className="rounded-lg border border-[#232831] bg-[#0F1216] px-2.5 py-1 text-[11px] font-medium text-[#E6E9EE] hover:border-[#3B82F6]"
                  >
                    Center
                  </button>
                  <button
                    type="button"
                    onClick={() => pageViewRef.current?.fitToWidth()}
                    className="rounded-lg border border-[#232831] bg-[#0F1216] px-2.5 py-1 text-[11px] font-medium text-[#E6E9EE] hover:border-[#3B82F6]"
                  >
                    Fit width
                  </button>

                  <div
                    role="group"
                    aria-label="Zoom controls"
                    className="flex items-center rounded-lg border border-[#232831] bg-[#0F1216]"
                  >
                    <button
                      type="button"
                      disabled={currentScale <= PAGE_MIN_SCALE}
                      onClick={() => pageViewRef.current?.zoomOut()}
                      aria-label="Zoom out"
                      title="Zoom out (-)"
                      className="px-2 py-1 text-xs font-medium text-[#E6E9EE] hover:bg-white/10 disabled:opacity-40"
                    >
                      −
                    </button>

                    {isEditingZoom ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitZoomDraft();
                        }}
                      >
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label="Zoom percentage"
                          autoFocus
                          value={zoomDraft}
                          onChange={(e) => setZoomDraft(e.target.value)}
                          onBlur={commitZoomDraft}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setIsEditingZoom(false);
                              setZoomDraft(String(Math.round(currentScale * 100)));
                            }
                          }}
                          className="w-12 bg-[#1C2129] px-1 py-0.5 text-center text-xs font-semibold text-[#E6E9EE] ring-1 ring-[#3B82F6] focus:outline-none"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setZoomDraft(String(Math.round(currentScale * 100)));
                          setIsEditingZoom(true);
                        }}
                        title="Click to enter custom zoom %"
                        className="w-12 py-1 text-center text-xs font-medium text-[#E6E9EE] tabular-nums hover:bg-white/10"
                      >
                        {Math.round(currentScale * 100)}%
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={currentScale >= PAGE_MAX_SCALE}
                      onClick={() => pageViewRef.current?.zoomIn()}
                      aria-label="Zoom in"
                      title="Zoom in (+)"
                      className="px-2 py-1 text-xs font-medium text-[#E6E9EE] hover:bg-white/10 disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setColumnWidthPx((w) => Math.max(360, w - 60))
                    }
                    className="rounded-lg border border-[#232831] bg-[#0F1216] px-2 py-1 text-[11px] text-[#E6E9EE]"
                  >
                    −W
                  </button>
                  <span className="text-[11px] text-[#A9B1BD] tabular-nums">
                    {columnWidthPx}px
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setColumnWidthPx((w) => Math.min(880, w + 60))
                    }
                    className="rounded-lg border border-[#232831] bg-[#0F1216] px-2 py-1 text-[11px] text-[#E6E9EE]"
                  >
                    +W
                  </button>
                  <button
                    type="button"
                    aria-pressed={showFigures}
                    onClick={() => setShowFigures((prev) => !prev)}
                    className={clsx(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium',
                      showFigures
                        ? 'border-[#3B82F6]/60 bg-[#3B82F6]/20 text-[#3B82F6]'
                        : 'border-[#232831] bg-[#0F1216] text-[#A9B1BD]',
                    )}
                  >
                    Figures
                  </button>
                </div>
              )}

              <div
                role="group"
                aria-label="Reader mode"
                className="inline-flex rounded-lg border border-[#232831] bg-[#0F1216] p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={readerMode === 'page'}
                  onClick={() => onSetReaderMode('page')}
                  className={clsx(
                    'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                    readerMode === 'page'
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-[#A9B1BD] hover:text-[#E6E9EE]',
                  )}
                >
                  Page
                </button>
                <button
                  type="button"
                  aria-pressed={readerMode === 'reflow'}
                  disabled={Boolean(documentModel?.isScanned)}
                  onClick={() => onSetReaderMode('reflow')}
                  className={clsx(
                    'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    readerMode === 'reflow'
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-[#A9B1BD] hover:text-[#E6E9EE]',
                  )}
                >
                  Reflow
                </button>
              </div>

              <button
                type="button"
                aria-pressed={isFullscreen}
                onClick={onToggleFullscreen}
                title="Fullscreen (F)"
                className={clsx(
                  'hidden rounded-lg border px-2.5 py-1 text-[11px] font-medium sm:inline-flex',
                  isFullscreen
                    ? 'border-[#3B82F6] bg-[#3B82F6] text-white'
                    : 'border-[#232831] bg-[#0F1216] text-[#A9B1BD] hover:text-[#E6E9EE]',
                )}
              >
                {isFullscreen ? 'Exit' : 'Fullscreen'}
              </button>
            </div>
          </div>
        )}

        {accessCapability === 'view' && (
          <div className="pointer-events-none absolute top-14 left-1/2 z-20 -translate-x-1/2 rounded-full border border-[#232831] bg-[#1C2129]/90 px-3 py-1 text-[11px] font-medium text-[#A9B1BD]">
            Read-only document
          </div>
        )}

        {openError && (
          <div
            role="alert"
            className="mx-4 mt-3 rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200"
          >
            {openError}
          </div>
        )}

        <div className="min-h-0 flex-1">
          {readerMode === 'page' ? (
            <PageView
              readerRef={pageViewRef}
              pdfDoc={pdfDoc}
              documentModel={documentModel}
              layers={layers}
              currentUserId={currentUserId}
              authorHue={authorHue}
              canEdit={canEdit}
              isFullscreen={isFullscreen}
              focusMode
              showToolbar={false}
              selectedAnnotationId={selectedAnnotationId}
              scrollToPageRequest={scrollToPageRequest}
              searchHighlight={searchHighlight}
              initialPage={initialPage}
              initialScale={initialScale}
              onOutlineLoaded={setOutline}
              onReadingStateChange={handleViewportReadingState}
              onCreateAnnotation={onCreateAnnotation}
              onSelectAnnotation={onSelectAnnotation}
              onToggleBookmark={onToggleBookmark}
            />
          ) : (
            <ReflowView
              readerRef={reflowViewRef}
              pdfDoc={pdfDoc}
              documentModel={documentModel}
              layers={layers}
              authorHue={authorHue}
              canEdit={canEdit}
              isFullscreen={isFullscreen}
              focusMode
              showToolbar={false}
              columnWidthPx={columnWidthPx}
              showFigures={showFigures}
              initialPage={initialPage}
              onPageChange={(page, total) =>
                handleViewportReadingState({ page, totalPages: total })
              }
              onCreateAnnotation={onCreateAnnotation}
              onStrandedChange={onStrandedChange}
            />
          )}
        </div>
      </main>

      {/* Restored Tiny Notepad Button (FAB) */}
      <MobileFabMenu
        hasActiveBook={Boolean(activeFile)}
        readerMode={readerMode}
        reflowDisabled={Boolean(documentModel?.isScanned)}
        isFullscreen={isFullscreen}
        showFullscreenControls={showFullscreenControls}
        leftSidebarOpen={leftRailOpen}
        isSyncingLayers={isSyncingLayers}
        isExporting={isExporting}
        notesCount={notesCount}
        resolvedTheme={resolvedTheme}
        onOpenLibrary={onExitToLibrary}
        onOpenSettings={onOpenSettings}
        onToggleReaderMode={onSetReaderMode}
        onToggleFullscreen={onToggleFullscreen}
        onToggleFullscreenControls={() =>
          setShowFullscreenControls((prev) => !prev)
        }
        onToggleLeftSidebar={() => {
          setLeftRailOpen((prev) => {
            if (prev) {
              setLeftDrawer(null);
            }
            return !prev;
          });
        }}
        onOpenLeftDrawer={(drawer) => toggleLeftDrawer(drawer)}
        onToggleNotes={() => {
          setRightTab('notes');
          setRightOpen((prev) => !prev);
        }}
        onToggleTheme={onToggleTheme}
        onSyncLayers={onSyncLayers}
        onExport={onExport}
      />

      {/* Right 300px Collapsible Panel (Notes | Layers | Bookmarks) */}
      <FocusRightPanel
        isOpen={rightOpen}
        activeTab={rightTab}
        onChangeTab={setRightTab}
        onClose={() => setRightOpen(false)}
        layers={layers}
        currentUserId={currentUserId}
        currentPage={currentPage}
        canEdit={canEdit}
        selectedAnnotationId={selectedAnnotationId}
        strandedAnnotationIds={strandedAnnotationIds}
        isReflowMode={readerMode === 'reflow'}
        syncStatus={syncStatus}
        syncError={syncError}
        isSyncingLayers={isSyncingLayers}
        isExporting={isExporting}
        hasPdfBytes={hasPdfBytes}
        canImportJson={canImportJson}
        quickNoteNonce={quickNoteNonce}
        onCreatePageNote={handleCreatePageNote}
        onSyncLayers={onSyncLayers}
        onImportJson={onImportJson}
        onExport={onExport}
        onToggleVisibility={onToggleLayerVisibility}
        onSelectAnnotation={(ann, jumpToPageView) => {
          onSelectAnnotation(ann.id);
          if (jumpToPageView || readerMode === 'page') {
            onSetReaderMode('page');
            jumpToPage(ann.textAnchor.page);
          } else {
            jumpToPage(ann.textAnchor.page);
          }
        }}
        onUpdateComment={onUpdateComment}
        onUpdateColor={onUpdateColor}
        onDeleteAnnotation={onDeleteAnnotation}
        onToggleCurrentBookmark={() => onToggleBookmark(currentPage)}
        onSelectBookmark={(bm: Bookmark) => {
          onSetReaderMode('page');
          jumpToPage(bm.page);
        }}
        onUpdateBookmarkLabel={onUpdateBookmarkLabel}
        onDeleteBookmark={onDeleteBookmark}
      />
    </div>
  );
}

