import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';
import clsx from 'clsx';
import type { Annotation, Rect } from '../../../types/annotation';
import type { CollaboratorLayer } from '../../../types/collaborator';
import type { DocumentModel, PageMetrics } from '../../../types/document';
import { HIGHLIGHT_PALETTE } from '../../../lib/hash';
import { computeProgressPct } from '../../../lib/readingStats';
import {
  SelectionActionBar,
  type PendingSelectionAnchor,
} from '../../annotations/SelectionActionBar';
import { useSelectionCapture } from '../../annotations/useSelectionCapture';
import { isSamePendingAnchor } from '../../annotations/selectionUtils';
import { resolvePageQuoteToAnchor } from '../anchors/textAnchorToRects';
import { AnnotationOverlay } from './AnnotationOverlay';
import { TextLayer } from './TextLayer';
import { usePinchAndWheelZoom } from './usePinchAndWheelZoom';
import {
  extractPageLinks,
  loadPdfOutline,
  resolveDestinationPage,
  type PdfLinkTarget,
  type PdfOutlineItem,
} from './pdfLinks';

export interface PageViewHandle {
  jumpToPage: (pageNumber: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoomPct: (pct: number) => void;
  fitToWidth: () => void;
  centerHorizontally: () => void;
  openNoteIfSelected: () => boolean;
}

interface PageViewProps {
  pdfDoc: PDFDocumentProxy | null;
  documentModel: DocumentModel | null;
  layers: CollaboratorLayer[];
  currentUserId: string | null;
  authorHue: number;
  canEdit: boolean;
  isFullscreen?: boolean;
  focusMode?: boolean;
  showToolbar?: boolean;
  openNoteNonce?: number;
  readerRef?: Ref<PageViewHandle>;
  selectedAnnotationId: string | null;
  scrollToPageRequest: { page: number; nonce: number } | null;
  searchHighlight?: { page: number; rects: Rect[]; nonce: number } | null;
  initialPage?: number;
  initialScale?: number;
  onReadingStateChange?: (state: {
    page: number;
    totalPages: number;
    scale: number;
  }) => void;
  onOutlineLoaded?: (items: PdfOutlineItem[]) => void;
  onCreateAnnotation: (annotation: Annotation) => void;
  onSelectAnnotation: (id: string | null) => void;
  onToggleBookmark: (page: number) => void;
}

export const PAGE_MIN_SCALE = 0.25;
export const PAGE_MAX_SCALE = 6.0;
const MIN_SCALE = PAGE_MIN_SCALE;
const MAX_SCALE = PAGE_MAX_SCALE;
const SCALE_STEP = 0.25;

function computeFitWidthScale(
  container: HTMLElement,
  pageWidth: number,
): number {
  const style = window.getComputedStyle(container);
  const padX =
    (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  // Subtract container padding + gutter and floor to 0.01 so fitted width never overflows sideways.
  const availableWidth = Math.max(120, container.clientWidth - padX - 8);
  const raw = availableWidth / Math.max(1, pageWidth);
  const floored = Math.floor(raw * 100) / 100;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, floored));
}

export function PageView({
  pdfDoc,
  documentModel,
  layers,
  currentUserId,
  authorHue,
  canEdit,
  isFullscreen = false,
  focusMode = false,
  showToolbar = true,
  openNoteNonce = 0,
  readerRef,
  selectedAnnotationId,
  scrollToPageRequest,
  searchHighlight = null,
  initialPage,
  initialScale,
  onReadingStateChange,
  onOutlineLoaded,
  onCreateAnnotation,
  onSelectAnnotation,
  onToggleBookmark,
}: PageViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pagesWrapperRef = useRef<HTMLDivElement | null>(null);
  const zoomBadgeRef = useRef<HTMLDivElement | null>(null);
  const lastSelectionRangeRef = useRef<Range | null>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const initializedPdfRef = useRef<PDFDocumentProxy | null>(null);
  const isZoomingRef = useRef(false);
  const zoomUnlockRafRef = useRef<number | null>(null);
  const pendingInitialScrollPageRef = useRef<number | null>(null);
  const userScrolledRef = useRef(false);
  const visiblePageRef = useRef(1);
  const scaleRef = useRef(1.1);

  const setScrollContainerRef = useCallback((el: HTMLDivElement | null) => {
    scrollContainerRef.current = el;
    setScrollRoot(el);
  }, []);

  const [scale, setScale] = useState(1.1);
  const [zoomInput, setZoomInput] = useState('110');
  const [isEditingZoom, setIsEditingZoom] = useState(false);
  const [visiblePage, setVisiblePage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [isOutlineOpen, setIsOutlineOpen] = useState(false);
  const [fallbackPageSize, setFallbackPageSize] = useState<{
    width: number;
    height: number;
  }>({ width: 612, height: 792 });
  const [pendingAnchor, setPendingAnchor] = useState<PendingSelectionAnchor | null>(
    null,
  );
  const [internalOpenNoteNonce, setInternalOpenNoteNonce] = useState(0);
  const effectiveOpenNoteNonce = openNoteNonce + internalOpenNoteNonce;

  const [selectedColor, setSelectedColor] = useState<string>(
    HIGHLIGHT_PALETTE[0].hex,
  );

  useEffect(() => {
    visiblePageRef.current = visiblePage;
    setPageInput(String(visiblePage));
  }, [visiblePage]);

  useEffect(() => {
    scaleRef.current = scale;
    if (!isEditingZoom) {
      setZoomInput(String(Math.round(scale * 100)));
    }
  }, [isEditingZoom, scale]);

  useEffect(() => {
    return () => {
      if (zoomUnlockRafRef.current !== null) {
        cancelAnimationFrame(zoomUnlockRafRef.current);
      }
    };
  }, []);

  const handleBeforeZoom = useCallback(() => {
    isZoomingRef.current = true;
    if (zoomUnlockRafRef.current !== null) {
      cancelAnimationFrame(zoomUnlockRafRef.current);
      zoomUnlockRafRef.current = null;
    }
  }, []);

  const handleAfterZoom = useCallback(() => {
    if (zoomUnlockRafRef.current !== null) {
      cancelAnimationFrame(zoomUnlockRafRef.current);
    }
    zoomUnlockRafRef.current = requestAnimationFrame(() => {
      zoomUnlockRafRef.current = requestAnimationFrame(() => {
        isZoomingRef.current = false;
        zoomUnlockRafRef.current = null;
      });
    });
  }, []);

  const handleUserZoomStart = useCallback(() => {
    userScrolledRef.current = true;
    handleBeforeZoom();
  }, [handleBeforeZoom]);

  const { zoomToScale } = usePinchAndWheelZoom({
    scrollRoot,
    pagesWrapperRef,
    pageRefs,
    scale,
    minScale: MIN_SCALE,
    maxScale: MAX_SCALE,
    onCommitScale: setScale,
    onBeforeZoom: handleUserZoomStart,
    onAfterZoom: handleAfterZoom,
    zoomBadgeRef,
  });

  const commitZoomInput = useCallback(() => {
    setIsEditingZoom(false);
    const parsed = Number(zoomInput.replace('%', '').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      zoomToScale(parsed / 100);
    } else {
      setZoomInput(String(Math.round(scale * 100)));
    }
  }, [scale, zoomInput, zoomToScale]);

  const jumpToPage = useCallback(
    (pageNumber: number) => {
      if (!pdfDoc) {
        return;
      }
      userScrolledRef.current = true;
      const clamped = Math.max(1, Math.min(pdfDoc.numPages, Math.round(pageNumber)));
      const target = pageRefs.current.get(clamped);
      target?.scrollIntoView({
        behavior: Math.abs(clamped - visiblePage) > 3 ? 'auto' : 'smooth',
        block: 'start',
      });
      setVisiblePage(clamped);
    },
    [pdfDoc, visiblePage],
  );

  useEffect(() => {
    if (!pdfDoc) {
      setOutline([]);
      onOutlineLoaded?.([]);
      setIsOutlineOpen(false);
      return;
    }
    let cancelled = false;
    void pdfDoc.getPage(1).then((p) => {
      if (cancelled) return;
      const vp = p.getViewport({ scale: 1 });
      setFallbackPageSize({ width: vp.width, height: vp.height });
    });
    void loadPdfOutline(pdfDoc).then((items) => {
      if (!cancelled) {
        setOutline(items);
        onOutlineLoaded?.(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [onOutlineLoaded, pdfDoc]);

  const effectivePageMetrics = useMemo<PageMetrics[]>(() => {
    if (documentModel?.pageMetrics.length) {
      return documentModel.pageMetrics;
    }
    if (!pdfDoc) {
      return [];
    }
    return Array.from({ length: pdfDoc.numPages }, (_, idx) => ({
      page: idx + 1,
      width: fallbackPageSize.width,
      height: fallbackPageSize.height,
    }));
  }, [documentModel, fallbackPageSize.height, fallbackPageSize.width, pdfDoc]);

  const fitToWidth = useCallback(() => {
    const container = scrollContainerRef.current;
    const activeMetrics =
      effectivePageMetrics[visiblePageRef.current - 1] ?? effectivePageMetrics[0];
    if (!container || !activeMetrics) {
      return;
    }
    const nextScale = computeFitWidthScale(container, activeMetrics.width);
    zoomToScale(nextScale);
    requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollLeft = 0;
      }
    });
  }, [effectivePageMetrics, zoomToScale]);

  const centerPdfHorizontally = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const activeEl = pageRefs.current.get(visiblePageRef.current);
    let targetLeft = maxLeft / 2;
    if (activeEl) {
      const containerRect = container.getBoundingClientRect();
      const pageRect = activeEl.getBoundingClientRect();
      const pageCenterInScroll =
        container.scrollLeft + (pageRect.left - containerRect.left) + pageRect.width / 2;
      targetLeft = pageCenterInScroll - container.clientWidth / 2;
    }
    const clamped = Math.max(0, Math.min(maxLeft, targetLeft));
    container.scrollTo({ left: clamped, behavior: 'smooth' });
  }, []);

  // Initialize scale and starting page once per newly opened pdfDoc.
  useLayoutEffect(() => {
    if (!pdfDoc) {
      initializedPdfRef.current = null;
      return;
    }
    if (initializedPdfRef.current === pdfDoc) {
      return;
    }
    initializedPdfRef.current = pdfDoc;
    userScrolledRef.current = false;

    const container = scrollContainerRef.current;
    const firstPage = effectivePageMetrics[0];
    const hasSavedScale =
      typeof initialScale === 'number' &&
      Number.isFinite(initialScale) &&
      initialScale >= MIN_SCALE &&
      initialScale <= MAX_SCALE;

    let targetScale = 1.1;
    if (hasSavedScale) {
      targetScale = Number(initialScale.toFixed(2));
    } else if (container && firstPage) {
      const fitScale = computeFitWidthScale(container, firstPage.width);
      if (fitScale < 1.1) {
        targetScale = fitScale;
      }
    }
    setScale(targetScale);

    const targetPage = Math.max(
      1,
      Math.min(pdfDoc.numPages, Math.round(initialPage ?? 1)),
    );
    visiblePageRef.current = targetPage;
    setVisiblePage(targetPage);
    setPendingAnchor(null);

    if (targetPage > 1) {
      handleBeforeZoom();
      pendingInitialScrollPageRef.current = targetPage;
      if (Math.abs(targetScale - scale) < 0.001) {
        const el = pageRefs.current.get(targetPage);
        if (el) {
          el.scrollIntoView({ behavior: 'auto', block: 'start' });
          pendingInitialScrollPageRef.current = null;
          handleAfterZoom();
        }
      }
    } else if (container) {
      container.scrollTop = 0;
    }
  }, [
    effectivePageMetrics,
    handleAfterZoom,
    handleBeforeZoom,
    initialPage,
    initialScale,
    pdfDoc,
    scale,
  ]);

  useLayoutEffect(() => {
    const targetPage = pendingInitialScrollPageRef.current;
    if (!targetPage || !pdfDoc) {
      return;
    }
    const el = pageRefs.current.get(targetPage);
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
      pendingInitialScrollPageRef.current = null;
      handleAfterZoom();
    }
  }, [effectivePageMetrics, handleAfterZoom, pdfDoc, scale]);

  // Keep restored page aligned if page metrics arrive before the user scrolls.
  useLayoutEffect(() => {
    if (
      !pdfDoc ||
      userScrolledRef.current ||
      pendingInitialScrollPageRef.current !== null ||
      visiblePageRef.current <= 1
    ) {
      return;
    }
    handleBeforeZoom();
    pageRefs.current
      .get(visiblePageRef.current)
      ?.scrollIntoView({ behavior: 'auto', block: 'start' });
    handleAfterZoom();
  }, [effectivePageMetrics, fallbackPageSize, handleAfterZoom, handleBeforeZoom, pdfDoc]);

  useEffect(() => {
    if (!scrollRoot || !pdfDoc) {
      return;
    }

    let rafId: number | null = null;
    const computeVisiblePage = () => {
      rafId = null;
      if (isZoomingRef.current || pendingInitialScrollPageRef.current !== null) {
        return;
      }
      const containerRect = scrollRoot.getBoundingClientRect();
      if (containerRect.height <= 0) {
        return;
      }
      const viewTop = containerRect.top;
      const viewBottom = containerRect.bottom;
      const viewCenter = (viewTop + viewBottom) / 2;

      let bestPage: number | null = null;
      let bestScore = -1;
      let bestCenterDist = Infinity;

      for (const [pageNum, el] of pageRefs.current.entries()) {
        const rect = el.getBoundingClientRect();
        const overlap = Math.max(
          0,
          Math.min(rect.bottom, viewBottom) - Math.max(rect.top, viewTop),
        );
        if (overlap <= 0) {
          continue;
        }
        const coversCenter = rect.top <= viewCenter && rect.bottom >= viewCenter;
        const score = overlap + (coversCenter ? 1 : 0);
        const centerDist = Math.abs((rect.top + rect.bottom) / 2 - viewCenter);
        if (
          score > bestScore ||
          (score === bestScore && centerDist < bestCenterDist)
        ) {
          bestScore = score;
          bestCenterDist = centerDist;
          bestPage = pageNum;
        }
      }

      if (bestPage !== null) {
        setVisiblePage((prev) => (prev === bestPage ? prev : bestPage));
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(computeVisiblePage);
      }
    };
    const markUserScrolled = () => {
      userScrolledRef.current = true;
    };

    scrollRoot.addEventListener('scroll', onScroll, { passive: true });
    scrollRoot.addEventListener('wheel', markUserScrolled, { passive: true });
    scrollRoot.addEventListener('touchstart', markUserScrolled, { passive: true });
    scrollRoot.addEventListener('pointerdown', markUserScrolled, { passive: true });

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      scrollRoot.removeEventListener('scroll', onScroll);
      scrollRoot.removeEventListener('wheel', markUserScrolled);
      scrollRoot.removeEventListener('touchstart', markUserScrolled);
      scrollRoot.removeEventListener('pointerdown', markUserScrolled);
    };
  }, [pdfDoc, scrollRoot]);

  useEffect(() => {
    if (!pdfDoc || initializedPdfRef.current !== pdfDoc) {
      return;
    }
    onReadingStateChange?.({
      page: visiblePage,
      totalPages: pdfDoc.numPages,
      scale,
    });
  }, [onReadingStateChange, pdfDoc, scale, visiblePage]);

  useEffect(() => {
    if (!scrollToPageRequest) {
      return;
    }
    userScrolledRef.current = true;
    const target = pageRefs.current.get(scrollToPageRequest.page);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setVisiblePage(scrollToPageRequest.page);
  }, [scrollToPageRequest]);

  useEffect(() => {
    if (!searchHighlight) {
      return;
    }
    userScrolledRef.current = true;
    const container = scrollContainerRef.current;
    const pageEl = pageRefs.current.get(searchHighlight.page);
    if (!container || !pageEl) {
      return;
    }
    const firstRect = searchHighlight.rects[0];
    if (firstRect) {
      const containerRect = container.getBoundingClientRect();
      const pageRect = pageEl.getBoundingClientRect();
      const matchTopInScroll =
        container.scrollTop +
        (pageRect.top - containerRect.top) +
        firstRect.y * scaleRef.current;
      container.scrollTo({
        top: Math.max(0, matchTopInScroll - container.clientHeight * 0.35),
        behavior:
          Math.abs(searchHighlight.page - visiblePageRef.current) > 3
            ? 'auto'
            : 'smooth',
      });
    } else {
      pageEl.scrollIntoView({
        behavior:
          Math.abs(searchHighlight.page - visiblePageRef.current) > 3
            ? 'auto'
            : 'smooth',
        block: 'start',
      });
    }
    setVisiblePage(searchHighlight.page);
  }, [searchHighlight]);

  const resolveCurrentSelection = useCallback((): PendingSelectionAnchor | null => {
    if (!documentModel) {
      return null;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0);
    if (!selection.toString().trim()) {
      return null;
    }

    const startEl =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const endEl =
      range.endContainer instanceof Element
        ? range.endContainer
        : range.endContainer.parentElement;

    const startTextLayerEl = startEl?.closest<HTMLElement>('.textLayer[data-page]') ?? null;
    const endTextLayerEl = endEl?.closest<HTMLElement>('.textLayer[data-page]') ?? null;

    const resolveForTextLayer = (
      textLayerEl: HTMLElement,
    ): PendingSelectionAnchor | null => {
      const pageNum = Number(textLayerEl.dataset.page);
      if (!Number.isFinite(pageNum)) {
        return null;
      }

      try {
        // Clamp range to this page's textLayer so handle drags near margins or adjacent
        // pages don't include foreign text and silently fail lookup.
        const clampedRange = document.createRange();
        clampedRange.selectNodeContents(textLayerEl);
        if (textLayerEl.contains(range.startContainer)) {
          clampedRange.setStart(range.startContainer, range.startOffset);
        }
        if (textLayerEl.contains(range.endContainer)) {
          clampedRange.setEnd(range.endContainer, range.endOffset);
        }
        if (clampedRange.collapsed) {
          return null;
        }

        const rawQuote = clampedRange.toString();
        if (!rawQuote.trim()) {
          return null;
        }

        const beforeRange = document.createRange();
        beforeRange.selectNodeContents(textLayerEl);
        beforeRange.setEnd(clampedRange.startContainer, clampedRange.startOffset);
        const prefix = beforeRange.toString().slice(-40);

        const afterRange = document.createRange();
        afterRange.selectNodeContents(textLayerEl);
        afterRange.setStart(clampedRange.endContainer, clampedRange.endOffset);
        const suffix = afterRange.toString().slice(0, 40);

        return resolvePageQuoteToAnchor(
          documentModel,
          pageNum,
          rawQuote,
          prefix,
          suffix,
        );
      } catch {
        return null;
      }
    };

    if (startTextLayerEl) {
      const resolved = resolveForTextLayer(startTextLayerEl);
      if (resolved) {
        return resolved;
      }
    }
    if (endTextLayerEl && endTextLayerEl !== startTextLayerEl) {
      return resolveForTextLayer(endTextLayerEl);
    }
    return null;
  }, [documentModel]);

  const captureSelection = useCallback(() => {
    const resolved = resolveCurrentSelection();
    if (resolved) {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        lastSelectionRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
      setPendingAnchor((prev) =>
        isSamePendingAnchor(prev, resolved) ? prev : resolved,
      );
    }
  }, [resolveCurrentSelection]);

  const restoreLastSelection = useCallback(() => {
    const saved = lastSelectionRangeRef.current;
    if (!saved || !saved.startContainer.isConnected || !saved.endContainer.isConnected) {
      return;
    }
    const sel = window.getSelection();
    if (!sel) {
      return;
    }
    try {
      sel.removeAllRanges();
      sel.addRange(saved.cloneRange());
    } catch {
      // Ignore range restoration errors if text layer re-rendered.
    }
  }, []);

  const clearPendingSelection = useCallback(() => {
    setPendingAnchor(null);
    lastSelectionRangeRef.current = null;
    window.getSelection()?.removeAllRanges();
  }, []);

  useSelectionCapture(captureSelection);

  const commitAnnotation = useCallback(
    (type: 'highlight' | 'comment', colorHex: string, comment?: string) => {
      const targetAnchor = resolveCurrentSelection() ?? pendingAnchor;
      if (!targetAnchor || !canEdit) {
        return;
      }
      const now = new Date().toISOString();
      onCreateAnnotation({
        id: crypto.randomUUID(),
        type,
        color: colorHex,
        comment,
        textAnchor: targetAnchor.textAnchor,
        rects: targetAnchor.rects,
        createdAt: now,
        updatedAt: now,
      });
      clearPendingSelection();
    },
    [canEdit, clearPendingSelection, onCreateAnnotation, pendingAnchor, resolveCurrentSelection],
  );

  useImperativeHandle(
    readerRef,
    () => ({
      jumpToPage,
      zoomIn: () => zoomToScale(scale + SCALE_STEP),
      zoomOut: () => zoomToScale(scale - SCALE_STEP),
      setZoomPct: (pct: number) => {
        if (Number.isFinite(pct) && pct > 0) {
          zoomToScale(pct / 100);
        }
      },
      fitToWidth,
      centerHorizontally: centerPdfHorizontally,
      openNoteIfSelected: () => {
        if (!canEdit) {
          return false;
        }
        const resolved = resolveCurrentSelection() ?? pendingAnchor;
        if (!resolved) {
          return false;
        }
        setPendingAnchor((prev) =>
        isSamePendingAnchor(prev, resolved) ? prev : resolved,
      );
        setInternalOpenNoteNonce((n) => n + 1);
        return true;
      },
    }),
    [
      canEdit,
      centerPdfHorizontally,
      fitToWidth,
      jumpToPage,
      pendingAnchor,
      resolveCurrentSelection,
      scale,
      zoomToScale,
    ],
  );

  const isCurrentPageBookmarked = useMemo(() => {
    const ownLayer = layers.find((layer) => layer.authorId === currentUserId);
    return Boolean(ownLayer?.bookmarks.some((b) => b.page === visiblePage));
  }, [currentUserId, layers, visiblePage]);

  if (!pdfDoc) {
    return (
      <section
        className={clsx(
          'p-6 text-center',
          focusMode
            ? 'flex h-full items-center justify-center bg-[#0F1216] text-[#A9B1BD]'
            : 'rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
        )}
      >
        <div>
          <h2 className="text-sm font-semibold text-[#E6E9EE]">Page View</h2>
          <p className="mt-1 text-xs text-[#A9B1BD]">
            Open a PDF from Library to read and annotate.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      className={clsx(
        'relative',
        focusMode
          ? 'flex h-full min-h-0 flex-col bg-[#0F1216]'
          : isFullscreen
            ? 'flex h-full min-h-0 flex-col bg-white dark:bg-slate-900'
            : 'rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900',
      )}
    >
      <div
        ref={zoomBadgeRef}
        aria-live="polite"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute top-3 right-3 z-30 rounded-full bg-slate-900/80 px-2.5 py-1 text-xs font-semibold text-white tabular-nums shadow transition-opacity duration-200 dark:bg-slate-800/90"
      >
        {Math.round(scale * 100)}%
      </div>

      {showToolbar && (
        <div
          className={clsx(
            'sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95',
            !isFullscreen && 'rounded-t-lg',
          )}
        >
        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (Number.isFinite(parsed)) {
                jumpToPage(parsed);
              }
            }}
            className="flex items-center gap-1"
          >
            <span className="font-semibold">Page</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Go to page number"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed !== visiblePage) {
                  jumpToPage(parsed);
                } else {
                  setPageInput(String(visiblePage));
                }
              }}
              className="w-11 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <span className="font-semibold">/ {pdfDoc.numPages}</span>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
              ({computeProgressPct(visiblePage, pdfDoc.numPages)}%)
            </span>
          </form>

          {outline.length > 0 && (
            <button
              type="button"
              onClick={() => setIsOutlineOpen((prev) => !prev)}
              className={clsx(
                'rounded border px-2 py-1 text-xs font-medium transition-colors',
                isOutlineOpen
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-blue-500 dark:bg-blue-600'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
              )}
            >
              Contents
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => onToggleBookmark(visiblePage)}
              aria-pressed={isCurrentPageBookmarked}
              title={
                isCurrentPageBookmarked
                  ? `Remove bookmark on page ${visiblePage}`
                  : `Bookmark page ${visiblePage}`
              }
              className={clsx(
                'rounded border px-2 py-1 text-xs font-medium transition-colors',
                isCurrentPageBookmarked
                  ? 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
              )}
            >
              {isCurrentPageBookmarked ? '★ Bookmarked' : '☆ Bookmark'}
            </button>
          )}

          <span className="hidden text-slate-400 md:inline">
            {!documentModel
              ? '• Indexing text for annotations…'
              : canEdit
                ? '• Select text to highlight or click TOC links'
                : '• Read-only mode'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={centerPdfHorizontally}
            title="Center PDF horizontally at current zoom"
            className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Center
          </button>
          <button
            type="button"
            onClick={fitToWidth}
            className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Fit width
          </button>
          <button
            type="button"
            disabled={scale <= MIN_SCALE}
            onClick={() => zoomToScale(scale - SCALE_STEP)}
            aria-label="Zoom out"
            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            -
          </button>
          {isEditingZoom ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitZoomInput();
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                aria-label="Custom zoom percentage"
                autoFocus
                value={zoomInput}
                onChange={(e) => setZoomInput(e.target.value)}
                onBlur={commitZoomInput}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsEditingZoom(false);
                    setZoomInput(String(Math.round(scale * 100)));
                  }
                }}
                className="w-12 rounded border border-blue-500 bg-white px-1 py-0.5 text-center text-xs font-semibold text-slate-800 focus:outline-none dark:bg-slate-800 dark:text-slate-100"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setZoomInput(String(Math.round(scale * 100)));
                setIsEditingZoom(true);
              }}
              title="Click to enter custom zoom percentage (25%–600%)"
              className="w-12 rounded py-0.5 text-center text-xs font-medium text-slate-600 tabular-nums hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {Math.round(scale * 100)}%
            </button>
          )}
          <button
            type="button"
            disabled={scale >= MAX_SCALE}
            onClick={() => zoomToScale(scale + SCALE_STEP)}
            aria-label="Zoom in"
            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            +
          </button>
        </div>
        </div>
      )}

      {showToolbar && isOutlineOpen && outline.length > 0 && (
        <div className="max-h-64 overflow-y-auto border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Table of Contents
            </span>
            <button
              type="button"
              onClick={() => setIsOutlineOpen(false)}
              className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400"
            >
              Close
            </button>
          </div>
          <OutlineTree
            items={outline}
            onSelect={async (item) => {
              if (item.url) {
                window.open(item.url, '_blank', 'noopener,noreferrer');
                return;
              }
              const page = await resolveDestinationPage(pdfDoc, item.dest);
              if (page !== null) {
                jumpToPage(page);
                setIsOutlineOpen(false);
              }
            }}
          />
        </div>
      )}

      <div
        ref={setScrollContainerRef}
        className={clsx(
          'overflow-auto',
          focusMode
            ? 'min-h-0 flex-1 bg-[#0F1216] px-2 py-5 sm:px-4 sm:py-6'
            : clsx(
                'bg-slate-100 p-2 sm:p-4 dark:bg-slate-950',
                isFullscreen ? 'min-h-0 flex-1' : 'max-h-[75vh]',
              ),
        )}
      >
        <div
          ref={pagesWrapperRef}
          className="flex w-max min-w-full flex-col items-center gap-6"
        >
          {effectivePageMetrics.map((metrics) => (
            <ScrollablePdfPage
              key={metrics.page}
              pdfDoc={pdfDoc}
              metrics={metrics}
              scale={scale}
              scrollRoot={scrollRoot}
              layers={layers}
              selectedAnnotationId={selectedAnnotationId}
              pendingAnchor={pendingAnchor}
              searchHighlightRects={
                searchHighlight && searchHighlight.page === metrics.page
                  ? searchHighlight.rects
                  : undefined
              }
              onSelectAnnotation={onSelectAnnotation}
              onRestoreSelection={restoreLastSelection}
              onClearPendingSelection={clearPendingSelection}
              onJumpToPage={jumpToPage}
              registerRef={(el) => {
                if (el) {
                  pageRefs.current.set(metrics.page, el);
                } else {
                  pageRefs.current.delete(metrics.page);
                }
              }}
            />
          ))}
        </div>
      </div>

      <SelectionActionBar
        pendingAnchor={pendingAnchor}
        authorHue={authorHue}
        selectedColor={selectedColor}
        canEdit={canEdit}
        openNoteNonce={effectiveOpenNoteNonce}
        onColorChange={setSelectedColor}
        onHighlight={(colorHex) => commitAnnotation('highlight', colorHex)}
        onCommentSubmit={(comment, colorHex) =>
          commitAnnotation('comment', colorHex, comment)
        }
        onCancel={clearPendingSelection}
      />
    </section>
  );
}

interface ScrollablePdfPageProps {
  pdfDoc: PDFDocumentProxy;
  metrics: PageMetrics;
  scale: number;
  scrollRoot: HTMLDivElement | null;
  layers: CollaboratorLayer[];
  selectedAnnotationId: string | null;
  pendingAnchor: PendingSelectionAnchor | null;
  searchHighlightRects?: Rect[];
  onSelectAnnotation: (id: string | null) => void;
  onRestoreSelection: () => void;
  onClearPendingSelection: () => void;
  onJumpToPage: (page: number) => void;
  registerRef: (el: HTMLDivElement | null) => void;
}

function distancePointToRects(x: number, y: number, rects: Rect[]): number {
  let minDist = Infinity;
  for (const r of rects) {
    const dx = x < r.x ? r.x - x : x > r.x + r.w ? x - (r.x + r.w) : 0;
    const dy = y < r.y ? r.y - y : y > r.y + r.h ? y - (r.y + r.h) : 0;
    const dist = Math.hypot(dx, dy);
    if (dist < minDist) {
      minDist = dist;
    }
  }
  return minDist;
}

function ScrollablePdfPage({
  pdfDoc,
  metrics,
  scale,
  scrollRoot,
  layers,
  selectedAnnotationId,
  pendingAnchor,
  searchHighlightRects,
  onSelectAnnotation,
  onRestoreSelection,
  onClearPendingSelection,
  onJumpToPage,
  registerRef,
}: ScrollablePdfPageProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const [shouldRender, setShouldRender] = useState(metrics.page <= 2);
  const [pageProxy, setPageProxy] = useState<PDFPageProxy | null>(null);
  const [viewport, setViewport] = useState<PageViewport | null>(null);
  const [pageLinks, setPageLinks] = useState<PdfLinkTarget[]>([]);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [baseSize, setBaseSize] = useState<{
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    registerRef(wrapperRef.current);
    return () => registerRef(null);
  }, [registerRef]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) {
      return;
    }

    const renderObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
          }
        }
      },
      { root: scrollRoot, rootMargin: '500px 0px' },
    );

    renderObserver.observe(el);

    return () => {
      renderObserver.disconnect();
    };
  }, [scrollRoot]);

  useEffect(() => {
    if (!shouldRender) {
      return;
    }

    let cancelled = false;
    let activeRenderTask: { cancel: () => void; promise: Promise<void> } | null =
      null;

    async function draw() {
      const page = await pdfDoc.getPage(metrics.page);
      if (cancelled) {
        return;
      }

      const nextViewport = page.getViewport({ scale });
      const unitViewport = page.getViewport({ scale: 1 });
      const rawDpr = window.devicePixelRatio || 1;
      const outputScale =
        scale > 4 ? 1 : scale > 2.5 ? Math.min(rawDpr, 1.25) : rawDpr;
      const wrapper = wrapperRef.current;
      const canvas = canvasRef.current;
      if (!wrapper || !canvas) {
        return;
      }

      wrapper.style.setProperty('--total-scale-factor', String(scale));
      wrapper.style.setProperty('--scale-round-x', '1px');
      wrapper.style.setProperty('--scale-round-y', '1px');

      canvas.width = Math.floor(nextViewport.width * outputScale);
      canvas.height = Math.floor(nextViewport.height * outputScale);
      canvas.style.width = `${nextViewport.width}px`;
      canvas.style.height = `${nextViewport.height}px`;

      const transform =
        outputScale !== 1
          ? [outputScale, 0, 0, outputScale, 0, 0]
          : undefined;

      setPageProxy(page);
      setViewport(nextViewport);
      setBaseSize({
        width: unitViewport.width,
        height: unitViewport.height,
      });

      const renderTask = page.render({
        canvas,
        viewport: nextViewport,
        transform,
      });
      activeRenderTask = renderTask;
      const [, links] = await Promise.all([
        renderTask.promise,
        extractPageLinks(page, nextViewport).catch(() => []),
      ]);
      if (!cancelled) {
        setPageLinks(links);
      }
    }

    void draw().catch((err: unknown) => {
      if (cancelled) {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('cancel')) {
        console.error(`Failed rendering page ${metrics.page}:`, err);
      }
    });

    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
    };
  }, [metrics.page, pdfDoc, scale, shouldRender]);

  const findLinkAtClientPoint = (
    clientX: number,
    clientY: number,
  ): PdfLinkTarget | null => {
    const el = wrapperRef.current;
    if (!el || pageLinks.length === 0) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return (
      pageLinks.find(
        (link) =>
          x >= link.left &&
          x <= link.left + link.width &&
          y >= link.top &&
          y <= link.top + link.height,
      ) ?? null
    );
  };

  const findAnnotationAtClientPoint = (
    clientX: number,
    clientY: number,
  ): string | null => {
    const el = wrapperRef.current;
    if (!el || scale <= 0) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const x = (clientX - rect.left) / scale;
    const y = (clientY - rect.top) / scale;
    for (let li = layers.length - 1; li >= 0; li -= 1) {
      const layer = layers[li];
      if (!layer.visible) {
        continue;
      }
      for (let ai = layer.annotations.length - 1; ai >= 0; ai -= 1) {
        const ann = layer.annotations[ai];
        if (ann.textAnchor.page !== metrics.page) {
          continue;
        }
        const hit = ann.rects.some(
          (r) =>
            x >= r.x - 3 &&
            x <= r.x + r.w + 3 &&
            y >= r.y - 3 &&
            y <= r.y + r.h + 3,
        );
        if (hit) {
          return ann.id;
        }
      }
    }
    return null;
  };

  const width = Math.round((baseSize?.width ?? metrics.width) * scale);
  const height = Math.round((baseSize?.height ?? metrics.height) * scale);

  return (
    <div
      ref={wrapperRef}
      data-page={metrics.page}
      style={{ width: `${width}px`, height: `${height}px` }}
      onPointerDown={(e) => {
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const hit = findLinkAtClientPoint(e.clientX, e.clientY);
        const nextId = hit?.id ?? null;
        if (nextId !== hoveredLinkId) {
          setHoveredLinkId(nextId);
        }
      }}
      onPointerLeave={() => {
        if (hoveredLinkId !== null) {
          setHoveredLinkId(null);
        }
      }}
      onClick={(e) => {
        const start = pointerStartRef.current;
        pointerStartRef.current = null;
        if (start) {
          const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
          if (moved > 5) {
            return;
          }
        }
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed) {
          return;
        }
        const hit = findLinkAtClientPoint(e.clientX, e.clientY);
        if (!hit) {
          if (pendingAnchor) {
            const pageRect = wrapperRef.current?.getBoundingClientRect();
            const isSamePage = pendingAnchor.textAnchor.page === metrics.page;
            const clickDistPx =
              pageRect && scale > 0
                ? distancePointToRects(
                    (e.clientX - pageRect.left) / scale,
                    (e.clientY - pageRect.top) / scale,
                    pendingAnchor.rects,
                  ) * scale
                : Infinity;
            if (isSamePage && e.detail < 2 && clickDistPx <= 52) {
              onRestoreSelection();
            } else {
              onClearPendingSelection();
            }
            return;
          }
          const hitAnnotationId = findAnnotationAtClientPoint(e.clientX, e.clientY);
          if (hitAnnotationId) {
            onSelectAnnotation(hitAnnotationId);
          } else if (selectedAnnotationId !== null) {
            onSelectAnnotation(null);
          }
          return;
        }
        if (hit.url) {
          window.open(hit.url, '_blank', 'noopener,noreferrer');
          return;
        }
        if (hit.dest) {
          void resolveDestinationPage(pdfDoc, hit.dest).then((targetPage) => {
            if (targetPage !== null) {
              onJumpToPage(targetPage);
            }
          });
        }
      }}
      className={clsx(
        'relative shrink-0 bg-white shadow-[0_20px_56px_rgba(0,0,0,0.55)]',
        hoveredLinkId &&
          'cursor-pointer [&_.textLayer]:!cursor-pointer [&_.textLayer_:is(span,br)]:!cursor-pointer',
      )}
    >
      <canvas ref={canvasRef} className="block" />
      <AnnotationOverlay
        layers={layers}
        pageNumber={metrics.page}
        scale={scale}
        selectedAnnotationId={selectedAnnotationId}
        pendingAnchor={pendingAnchor}
        searchHighlightRects={searchHighlightRects}
        onSelectAnnotation={onSelectAnnotation}
      />
      <TextLayer page={pageProxy} viewport={viewport} pageNumber={metrics.page} />
    </div>
  );
}

export function OutlineTree({
  items,
  depth = 0,
  onSelect,
}: {
  items: PdfOutlineItem[];
  depth?: number;
  onSelect: (item: PdfOutlineItem) => Promise<void> | void;
}) {
  return (
    <ul className={clsx('space-y-0.5', depth > 0 && 'ml-3 border-l border-[#232831] pl-2')}>
      {items.map((item, idx) => (
        <li key={`${item.title}-${idx}`}>
          <button
            type="button"
            onClick={() => void onSelect(item)}
            className="w-full truncate rounded-lg px-2 py-1.5 text-left text-xs text-[#E6E9EE] transition-colors hover:bg-white/5 hover:text-[#3B82F6]"
          >
            {item.title}
          </button>
          {item.items.length > 0 && (
            <OutlineTree items={item.items} depth={depth + 1} onSelect={onSelect} />
          )}
        </li>
      ))}
    </ul>
  );
}
