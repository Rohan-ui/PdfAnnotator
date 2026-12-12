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
import { OPS, type PDFDocumentProxy } from 'pdfjs-dist';
import clsx from 'clsx';
import { HIGHLIGHT_PALETTE, hexToRgba, hueToHsla } from '../../../lib/hash';
import type { Annotation } from '../../../types/annotation';
import type { CollaboratorLayer } from '../../../types/collaborator';
import type { DocumentModel } from '../../../types/document';
import {
  SelectionActionBar,
  type PendingSelectionAnchor,
} from '../../annotations/SelectionActionBar';
import { useSelectionCapture } from '../../annotations/useSelectionCapture';
import { isSamePendingAnchor } from '../../annotations/selectionUtils';
import { buildReflowDomMap, reflowRangeToDocOffsets, type ReflowDomMap } from '../anchors/reflowMap';
import {
  createAnchorFromOffsets,
  resolveAnchorOffsets,
} from '../anchors/textAnchorToRects';
import {
  applyReflowHighlights,
  clearReflowHighlights,
  supportsCssCustomHighlights,
} from './reflowHighlight';

export interface ReflowViewHandle {
  scrollToPage: (pageNumber: number) => void;
  openNoteIfSelected: () => boolean;
}

interface ReflowViewProps {
  pdfDoc: PDFDocumentProxy | null;
  documentModel: DocumentModel | null;
  layers: CollaboratorLayer[];
  authorHue: number;
  canEdit: boolean;
  isFullscreen?: boolean;
  focusMode?: boolean;
  showToolbar?: boolean;
  columnWidthPx?: number;
  showFigures?: boolean;
  readerRef?: Ref<ReflowViewHandle>;
  initialPage?: number;
  onPageChange?: (page: number, totalPages: number) => void;
  onCreateAnnotation: (annotation: Annotation) => void;
  onStrandedChange: (strandedIds: Set<string>) => void;
}

interface ReflowSegment {
  text: string;
  page: number;
  itemIndex: number;
  charStart: number;
  charEnd: number;
}

interface ReflowParagraph {
  id: string;
  page: number;
  segments: ReflowSegment[];
}

export function ReflowView({
  pdfDoc,
  documentModel,
  layers,
  authorHue,
  canEdit,
  isFullscreen = false,
  focusMode = false,
  showToolbar = true,
  columnWidthPx: controlledColumnWidthPx,
  showFigures: controlledShowFigures,
  readerRef,
  initialPage,
  onPageChange,
  onCreateAnnotation,
  onStrandedChange,
}: ReflowViewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const reflowMapRef = useRef<ReflowDomMap | null>(null);
  const lastSelectionRangeRef = useRef<Range | null>(null);
  const restoredModelRef = useRef<DocumentModel | null>(null);

  const [internalColumnWidthPx, setInternalColumnWidthPx] = useState(640);
  const [internalShowFigures, setInternalShowFigures] = useState(true);
  const columnWidthPx = controlledColumnWidthPx ?? internalColumnWidthPx;
  const showFigures = controlledShowFigures ?? internalShowFigures;
  const [figureImages, setFigureImages] = useState<Map<number, string>>(new Map());
  const [pendingAnchor, setPendingAnchor] = useState<PendingSelectionAnchor | null>(
    null,
  );
  const [openNoteNonce, setOpenNoteNonce] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string>(
    HIGHLIGHT_PALETTE[0].hex,
  );

  // Build paragraph structure directly from the single canonical DocumentModel.
  const paragraphs = useMemo<ReflowParagraph[]>(() => {
    if (!documentModel || documentModel.isScanned) {
      return [];
    }

    const result: ReflowParagraph[] = [];
    let currentPara: ReflowParagraph | null = null;
    let prevCharEnd = -1;

    for (const pageItems of documentModel.pages) {
      let prevItem = null as (typeof pageItems)[number] | null;

      for (const item of pageItems) {
        if (item.isHeaderFooter) {
          continue;
        }

        const isNewParagraph =
          !currentPara ||
          !prevItem ||
          item.page !== prevItem.page ||
          item.bbox.y - prevItem.bbox.y > Math.max(prevItem.bbox.h, 10) * 1.45;

        if (isNewParagraph) {
          currentPara = {
            id: `p-${item.page}-${item.itemIndex}`,
            page: item.page,
            segments: [],
          };
          result.push(currentPara);
        } else if (prevCharEnd >= 0 && item.charStart > prevCharEnd) {
          const gapText = documentModel.fullText.slice(prevCharEnd, item.charStart);
          if (gapText) {
            currentPara!.segments.push({
              text: gapText,
              page: item.page,
              itemIndex: item.itemIndex,
              charStart: prevCharEnd,
              charEnd: item.charStart,
            });
          }
        }

        currentPara!.segments.push({
          text: item.str,
          page: item.page,
          itemIndex: item.itemIndex,
          charStart: item.charStart,
          charEnd: item.charEnd,
        });

        prevItem = item;
        prevCharEnd = item.charEnd;
      }
    }

    return result;
  }, [documentModel]);

  // Render inline page figure snapshots onto an offscreen canvas for pages with embedded images/diagrams.
  useEffect(() => {
    if (!pdfDoc || !documentModel || documentModel.isScanned || !showFigures) {
      setFigureImages(new Map());
      return;
    }

    let cancelled = false;

    async function extractFigurePages() {
      if (!pdfDoc || !documentModel) {
        return;
      }
      const nextMap = new Map<number, string>();
      const maxPagesToScan = Math.min(documentModel.numPages, 25);

      for (let pageNum = 1; pageNum <= maxPagesToScan; pageNum += 1) {
        if (cancelled) {
          return;
        }
        const page = await pdfDoc.getPage(pageNum);
        const opList = await page.getOperatorList();
        const hasRasterImage = opList.fnArray.some(
          (fn) =>
            fn === OPS.paintImageXObject ||
            fn === OPS.paintInlineImageXObject ||
            fn === OPS.paintImageMaskXObject,
        );
        if (!hasRasterImage) {
          continue;
        }

        const viewport = page.getViewport({ scale: 0.9 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvas, viewport }).promise;
        if (!cancelled) {
          nextMap.set(pageNum, canvas.toDataURL('image/png'));
        }
      }

      if (!cancelled) {
        setFigureImages(nextMap);
      }
    }

    void extractFigurePages();

    return () => {
      cancelled = true;
    };
  }, [documentModel, pdfDoc, showFigures]);

  const supportsCustom = supportsCssCustomHighlights();

  // Build in-memory reflowMap and apply CSS Highlight API ranges on DOM or layer changes.
  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article || !documentModel || documentModel.isScanned) {
      reflowMapRef.current = null;
      clearReflowHighlights();
      onStrandedChange(new Set());
      return;
    }

    const reflowMap = buildReflowDomMap(article);
    reflowMapRef.current = reflowMap;

    const stranded = applyReflowHighlights({
      model: documentModel,
      reflowMap,
      layers,
    });
    onStrandedChange(stranded);

    return () => {
      clearReflowHighlights();
    };
  }, [documentModel, layers, onStrandedChange, paragraphs]);

  // Restore scroll to saved page once per documentModel in reflow view.
  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article || !documentModel || documentModel.isScanned || paragraphs.length === 0) {
      return;
    }
    if (restoredModelRef.current === documentModel) {
      return;
    }
    restoredModelRef.current = documentModel;
    if (initialPage && initialPage > 1) {
      const target = article.querySelector<HTMLElement>(
        `[data-reflow-page="${initialPage}"]`,
      ) ?? article.querySelector<HTMLElement>(`[data-para-page="${initialPage}"]`);
      target?.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }, [documentModel, initialPage, paragraphs.length]);

  // Track visible page while scrolling reflow content.
  useEffect(() => {
    const article = articleRef.current;
    if (!article || !documentModel || documentModel.isScanned || !onPageChange) {
      return;
    }
    const scrollTarget: HTMLElement | Window =
      (focusMode || isFullscreen) && sectionRef.current
        ? sectionRef.current
        : window;

    let rafId: number | null = null;
    const updateReflowPage = () => {
      rafId = null;
      const topThreshold =
        (focusMode || isFullscreen) && sectionRef.current
          ? sectionRef.current.getBoundingClientRect().top + 80
          : 120;
      const nodes = article.querySelectorAll<HTMLElement>('[data-para-page]');
      let activePage: number | null = null;
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        const pageNum = Number(node.dataset.paraPage);
        if (!Number.isFinite(pageNum)) {
          continue;
        }
        if (rect.top <= topThreshold) {
          activePage = pageNum;
        } else {
          if (activePage === null) {
            activePage = pageNum;
          }
          break;
        }
      }
      if (activePage !== null) {
        onPageChange(activePage, documentModel.numPages);
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateReflowPage);
      }
    };

    scrollTarget.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      scrollTarget.removeEventListener('scroll', onScroll);
    };
  }, [documentModel, focusMode, isFullscreen, onPageChange, paragraphs.length]);

  const resolveCurrentSelection = useCallback((): PendingSelectionAnchor | null => {
    if (!documentModel || !articleRef.current || !reflowMapRef.current) {
      return null;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0);
    if (!articleRef.current.contains(range.commonAncestorContainer)) {
      return null;
    }

    const offsets = reflowRangeToDocOffsets(reflowMapRef.current, range);
    if (!offsets) {
      return null;
    }

    return createAnchorFromOffsets(
      documentModel,
      offsets.charStart,
      offsets.charEnd,
    );
  }, [documentModel]);

  const captureReflowSelection = useCallback(() => {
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

  const clearPendingSelection = useCallback(() => {
    setPendingAnchor(null);
    lastSelectionRangeRef.current = null;
    window.getSelection()?.removeAllRanges();
  }, []);

  useImperativeHandle(
    readerRef,
    () => ({
      scrollToPage: (pageNumber: number) => {
        const article = articleRef.current;
        if (!article) return;
        const target =
          article.querySelector<HTMLElement>(
            `[data-reflow-page="${pageNumber}"]`,
          ) ??
          article.querySelector<HTMLElement>(
            `[data-para-page="${pageNumber}"]`,
          );
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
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
        setOpenNoteNonce((n) => n + 1);
        return true;
      },
    }),
    [canEdit, pendingAnchor, resolveCurrentSelection],
  );

  useSelectionCapture(captureReflowSelection);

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

  // Fallback <mark> ranges when browser lacks CSS.highlights.
  const fallbackRanges = useMemo(() => {
    if (supportsCustom || !documentModel) {
      return [];
    }
    const out: Array<{ bg: string; start: number; end: number }> = [];
    for (const layer of layers) {
      if (!layer.visible) {
        continue;
      }
      for (const ann of layer.annotations) {
        const resolved = resolveAnchorOffsets(documentModel, ann.textAnchor);
        if (resolved) {
          out.push({
            bg: ann.color ? hexToRgba(ann.color, 0.35) : hueToHsla(layer.hue, 0.35),
            ...resolved,
          });
        }
      }
    }
    return out;
  }, [documentModel, layers, supportsCustom]);

  if (!documentModel) {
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
          <h2 className="text-sm font-semibold text-[#E6E9EE]">Reflow View</h2>
          <p className="mt-1 text-xs text-[#A9B1BD]">
            Extracting document text for reflow reading…
          </p>
        </div>
      </section>
    );
  }

  if (documentModel.isScanned) {
    return (
      <section
        className={clsx(
          'p-6',
          focusMode
            ? 'flex h-full items-center justify-center bg-[#0F1216] text-center'
            : 'rounded-lg border border-amber-200 bg-amber-50 p-5',
        )}
      >
        <div className="max-w-sm rounded-xl border border-[#232831] bg-[#1C2129] p-5 text-[#E6E9EE]">
          <h2 className="text-sm font-semibold">Reflow disabled for scanned PDF</h2>
          <p className="mt-1 text-xs text-[#A9B1BD]">
            No extractable text layer was detected. Switch back to Page View to read and annotate.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      className={clsx(
        focusMode
          ? 'h-full overflow-auto bg-[#0F1216] px-4 py-6 text-[#E6E9EE] sm:px-8'
          : clsx(
              'bg-white p-3 sm:p-5 dark:bg-slate-900',
              isFullscreen
                ? 'h-full overflow-auto'
                : 'rounded-lg border border-slate-200 shadow-sm dark:border-slate-800',
            ),
      )}
    >
      {showToolbar && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Reflow View
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {canEdit
              ? 'Select text to highlight or comment — synced with Page View'
              : 'Read-only reflow mode'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={showFigures}
              onChange={(e) => setInternalShowFigures(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            <span>Figures</span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span>Column</span>
            <input
              type="range"
              min={320}
              max={860}
              step={20}
              value={columnWidthPx}
              onChange={(e) => setInternalColumnWidthPx(Number(e.target.value))}
              className="w-24 accent-slate-900 sm:w-32 dark:accent-blue-500"
            />
            <span className="w-11 text-right tabular-nums">{columnWidthPx}px</span>
          </label>
        </div>
        </div>
      )}

      <article
        ref={articleRef}
        onClick={(e) => {
          if (!pendingAnchor) {
            return;
          }
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed) {
            return;
          }
          const saved = lastSelectionRangeRef.current;
          if (saved && saved.startContainer.isConnected && e.detail < 2) {
            const box = saved.getBoundingClientRect();
            const dx =
              e.clientX < box.left
                ? box.left - e.clientX
                : e.clientX > box.right
                  ? e.clientX - box.right
                  : 0;
            const dy =
              e.clientY < box.top
                ? box.top - e.clientY
                : e.clientY > box.bottom
                  ? e.clientY - box.bottom
                  : 0;
            if (Math.hypot(dx, dy) <= 52) {
              try {
                sel?.removeAllRanges();
                sel?.addRange(saved.cloneRange());
                return;
              } catch {
                // Fallback to clearing below.
              }
            }
          }
          clearPendingSelection();
        }}
        style={{ maxWidth: `${columnWidthPx}px` }}
        className={clsx(
          'mx-auto space-y-4 text-[15px] leading-relaxed sm:text-base',
          focusMode
            ? 'text-[#E6E9EE]'
            : 'text-slate-800 dark:text-slate-200',
        )}
      >
        {paragraphs.map((para, idx) => {
          const isNewPage = idx === 0 || paragraphs[idx - 1].page !== para.page;
          const figureUrl = isNewPage ? figureImages.get(para.page) : undefined;

          return (
            <div
              key={para.id}
              data-para-page={para.page}
              data-reflow-page={isNewPage ? para.page : undefined}
              className="space-y-2"
            >
              {figureUrl && (
                <figure className="overflow-hidden rounded-md border border-slate-200 bg-slate-50 p-2">
                  <img
                    src={figureUrl}
                    alt={`Page ${para.page} figure snapshot`}
                    className="mx-auto max-h-64 w-auto object-contain"
                  />
                  <figcaption className="mt-1 text-center text-[10px] text-slate-400">
                    Page {para.page} visual snapshot (figures/diagrams)
                  </figcaption>
                </figure>
              )}

              <p className="break-words">
                {isNewPage && (
                  <span
                    className={clsx(
                      'mr-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold',
                      focusMode
                        ? 'bg-[#1C2129] text-[#A9B1BD]'
                        : 'bg-slate-100 text-slate-500',
                    )}
                  >
                    p.{para.page}
                  </span>
                )}
                {para.segments.map((seg) => {
                  const fallback =
                    !supportsCustom &&
                    fallbackRanges.find(
                      (r) => r.end > seg.charStart && r.start < seg.charEnd,
                    );

                  return fallback ? (
                    <mark
                      key={`${seg.page}-${seg.itemIndex}-${seg.charStart}`}
                      data-page={seg.page}
                      data-item-index={seg.itemIndex}
                      data-char-start={seg.charStart}
                      data-char-end={seg.charEnd}
                      style={{ backgroundColor: fallback.bg }}
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <span
                      key={`${seg.page}-${seg.itemIndex}-${seg.charStart}`}
                      data-page={seg.page}
                      data-item-index={seg.itemIndex}
                      data-char-start={seg.charStart}
                      data-char-end={seg.charEnd}
                    >
                      {seg.text}
                    </span>
                  );
                })}
              </p>
            </div>
          );
        })}
      </article>

      <SelectionActionBar
        pendingAnchor={pendingAnchor}
        authorHue={authorHue}
        selectedColor={selectedColor}
        canEdit={canEdit}
        openNoteNonce={openNoteNonce}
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
