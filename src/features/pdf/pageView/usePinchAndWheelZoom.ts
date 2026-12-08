import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

interface ScrollFocalAnchor {
  pageNum: number;
  relX: number;
  relY: number;
  fx: number;
  fy: number;
}

interface UsePinchAndWheelZoomOptions {
  scrollRoot: HTMLDivElement | null;
  pagesWrapperRef: RefObject<HTMLDivElement | null>;
  pageRefs: RefObject<Map<number, HTMLDivElement>>;
  scale: number;
  minScale: number;
  maxScale: number;
  onCommitScale: (nextScale: number) => void;
  onBeforeZoom?: () => void;
  onAfterZoom?: () => void;
  zoomBadgeRef: RefObject<HTMLDivElement | null>;
}

/**
 * Enables two-finger touch pinch-to-zoom, Ctrl/Cmd+wheel trackpad zoom,
 * and focal-point scroll anchoring so zooming anywhere on the PDF keeps the
 * content under the fingers/cursor anchored in place.
 */
export function usePinchAndWheelZoom({
  scrollRoot,
  pagesWrapperRef,
  pageRefs,
  scale,
  minScale,
  maxScale,
  onCommitScale,
  onBeforeZoom,
  onAfterZoom,
  zoomBadgeRef,
}: UsePinchAndWheelZoomOptions) {
  const latestScaleRef = useRef(scale);
  latestScaleRef.current = scale;

  const queuedWheelScaleRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<ScrollFocalAnchor | null>(null);
  const badgeTimerRef = useRef<number | null>(null);

  const clampScale = useCallback(
    (value: number) =>
      Number(Math.min(maxScale, Math.max(minScale, value)).toFixed(2)),
    [maxScale, minScale],
  );

  const flashZoomBadge = useCallback(
    (targetScale: number, persistent = false) => {
      const badge = zoomBadgeRef.current;
      if (!badge) {
        return;
      }
      badge.textContent = `${Math.round(targetScale * 100)}%`;
      badge.style.opacity = '1';
      if (badgeTimerRef.current !== null) {
        window.clearTimeout(badgeTimerRef.current);
        badgeTimerRef.current = null;
      }
      if (!persistent) {
        badgeTimerRef.current = window.setTimeout(() => {
          if (zoomBadgeRef.current) {
            zoomBadgeRef.current.style.opacity = '0';
          }
          badgeTimerRef.current = null;
        }, 1100);
      }
    },
    [zoomBadgeRef],
  );

  const captureFocalAnchor = useCallback(
    (clientX: number, clientY: number): ScrollFocalAnchor | null => {
      const container = scrollRoot;
      if (!container) {
        return null;
      }
      const containerRect = container.getBoundingClientRect();
      const fx = clientX - containerRect.left;
      const fy = clientY - containerRect.top;

      let bestPage: { pageNum: number; rect: DOMRect; dist: number } | null =
        null;
      for (const [pageNum, el] of pageRefs.current.entries()) {
        const rect = el.getBoundingClientRect();
        const dist =
          clientY < rect.top
            ? rect.top - clientY
            : clientY > rect.bottom
              ? clientY - rect.bottom
              : 0;
        if (!bestPage || dist < bestPage.dist) {
          bestPage = { pageNum, rect, dist };
          if (dist === 0) {
            break;
          }
        }
      }
      if (!bestPage) {
        return null;
      }

      return {
        pageNum: bestPage.pageNum,
        relX: (clientX - bestPage.rect.left) / Math.max(1, bestPage.rect.width),
        relY: (clientY - bestPage.rect.top) / Math.max(1, bestPage.rect.height),
        fx,
        fy,
      };
    },
    [pageRefs, scrollRoot],
  );

  const applyScrollAnchor = useCallback(
    (anchor: ScrollFocalAnchor | null) => {
      const container = scrollRoot;
      if (!container || !anchor) {
        return;
      }
      const pageEl = pageRefs.current.get(anchor.pageNum);
      if (!pageEl) {
        return;
      }
      const pageRect = pageEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const targetX = pageRect.left + anchor.relX * pageRect.width;
      const targetY = pageRect.top + anchor.relY * pageRect.height;
      container.scrollLeft += targetX - (containerRect.left + anchor.fx);
      container.scrollTop += targetY - (containerRect.top + anchor.fy);
    },
    [pageRefs, scrollRoot],
  );

  const zoomToScale = useCallback(
    (nextScaleRaw: number, focalClientX?: number, focalClientY?: number) => {
      const nextScale = clampScale(nextScaleRaw);
      flashZoomBadge(nextScale);
      if (Math.abs(nextScale - latestScaleRef.current) < 0.001) {
        return;
      }
      onBeforeZoom?.();
      const container = scrollRoot;
      if (container) {
        const rect = container.getBoundingClientRect();
        const cx = focalClientX ?? rect.left + rect.width / 2;
        const cy = focalClientY ?? rect.top + rect.height / 2;
        pendingAnchorRef.current = captureFocalAnchor(cx, cy);
      }
      onCommitScale(nextScale);
    },
    [
      captureFocalAnchor,
      clampScale,
      flashZoomBadge,
      onBeforeZoom,
      onCommitScale,
      scrollRoot,
    ],
  );

  useLayoutEffect(() => {
    queuedWheelScaleRef.current = null;
    const anchor = pendingAnchorRef.current;
    if (anchor) {
      pendingAnchorRef.current = null;
      applyScrollAnchor(anchor);
      onAfterZoom?.();
    }
  }, [applyScrollAnchor, onAfterZoom, scale]);

  useEffect(() => {
    const container = scrollRoot;
    if (!container) {
      return;
    }

    let pinchState: {
      startDist: number;
      startScale: number;
      startMidX: number;
      startMidY: number;
      lastMidX: number;
      lastMidY: number;
      lastScale: number;
    } | null = null;

    const getTouchMetrics = (touches: TouchList) => {
      const t0 = touches[0];
      const t1 = touches[1];
      return {
        dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
      };
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        return;
      }
      event.preventDefault();
      const wrapper = pagesWrapperRef.current;
      const { dist, midX, midY } = getTouchMetrics(event.touches);
      const currentScale = latestScaleRef.current;

      pinchState = {
        startDist: dist,
        startScale: currentScale,
        startMidX: midX,
        startMidY: midY,
        lastMidX: midX,
        lastMidY: midY,
        lastScale: currentScale,
      };

      if (wrapper) {
        const wrapperRect = wrapper.getBoundingClientRect();
        wrapper.style.transformOrigin = `${midX - wrapperRect.left}px ${midY - wrapperRect.top}px`;
        wrapper.style.willChange = 'transform';
      }
      flashZoomBadge(currentScale, true);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!pinchState || event.touches.length !== 2) {
        return;
      }
      event.preventDefault();
      const { dist, midX, midY } = getTouchMetrics(event.touches);
      const nextScale = clampScale(
        pinchState.startScale * (dist / pinchState.startDist),
      );
      const previewRatio = nextScale / pinchState.startScale;
      const panX = midX - pinchState.startMidX;
      const panY = midY - pinchState.startMidY;

      pinchState.lastMidX = midX;
      pinchState.lastMidY = midY;
      pinchState.lastScale = nextScale;

      const wrapper = pagesWrapperRef.current;
      if (wrapper) {
        wrapper.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${previewRatio})`;
      }
      flashZoomBadge(nextScale, true);
    };

    const finishPinch = (event: TouchEvent) => {
      if (!pinchState || event.touches.length >= 2) {
        return;
      }
      const { lastMidX, lastMidY, lastScale } = pinchState;
      pinchState = null;

      // Capture normalized page point while transform is still active so post-commit
      // scroll lands on the exact same document point.
      const anchor = captureFocalAnchor(lastMidX, lastMidY);

      const wrapper = pagesWrapperRef.current;
      if (wrapper) {
        wrapper.style.transform = '';
        wrapper.style.transformOrigin = '';
        wrapper.style.willChange = '';
      }

      flashZoomBadge(lastScale, false);
      if (Math.abs(lastScale - latestScaleRef.current) >= 0.01) {
        onBeforeZoom?.();
        pendingAnchorRef.current = anchor;
        onCommitScale(lastScale);
      } else {
        onBeforeZoom?.();
        applyScrollAnchor(anchor);
        onAfterZoom?.();
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      const base = queuedWheelScaleRef.current ?? latestScaleRef.current;
      const factor = Math.exp(-event.deltaY * 0.004);
      const next = clampScale(base * factor);
      queuedWheelScaleRef.current = next;
      zoomToScale(next, event.clientX, event.clientY);
    };

    const preventSafariGesture = (event: Event) => {
      event.preventDefault();
    };

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', finishPinch);
    container.addEventListener('touchcancel', finishPinch);
    container.addEventListener('wheel', onWheel, { passive: false });
    container.addEventListener('gesturestart', preventSafariGesture);
    container.addEventListener('gesturechange', preventSafariGesture);

    return () => {
      if (badgeTimerRef.current !== null) {
        window.clearTimeout(badgeTimerRef.current);
      }
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', finishPinch);
      container.removeEventListener('touchcancel', finishPinch);
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('gesturestart', preventSafariGesture);
      container.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, [
    applyScrollAnchor,
    captureFocalAnchor,
    clampScale,
    flashZoomBadge,
    onAfterZoom,
    onBeforeZoom,
    onCommitScale,
    pagesWrapperRef,
    scrollRoot,
    zoomToScale,
  ]);

  return { zoomToScale };
}

