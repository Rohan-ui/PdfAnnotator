import { useEffect, useRef } from 'react';
import { isSelectionUiEventTarget } from './selectionUtils';

/**
 * Syncs active DOM text selection across desktop mouse drags and mobile
 * long-press + native teardrop handle drags (where pointercancel often fires
 * instead of pointerup and handle drags emit selectionchange directly).
 */
export function useSelectionCapture(captureSelection: () => void): void {
  const isMouseDownRef = useRef(false);

  useEffect(() => {
    let settleTimer: number | null = null;

    const scheduleCapture = (delayMs: number) => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        captureSelection();
      }, delayMs);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (isSelectionUiEventTarget(event.target)) {
        return;
      }
      if (event.pointerType === 'mouse') {
        isMouseDownRef.current = true;
      }
    };

    const onPointerEnd = (event?: Event) => {
      if (event && isSelectionUiEventTarget(event.target)) {
        return;
      }
      isMouseDownRef.current = false;
      scheduleCapture(40);
    };

    const onWindowBlur = () => {
      onPointerEnd();
    };

    const onSelectionChange = () => {
      if (!isMouseDownRef.current) {
        scheduleCapture(80);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerEnd);
    document.addEventListener('pointercancel', onPointerEnd);
    document.addEventListener('touchend', onPointerEnd, { passive: true });
    document.addEventListener('touchcancel', onPointerEnd, { passive: true });
    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerEnd);
      document.removeEventListener('pointercancel', onPointerEnd);
      document.removeEventListener('touchend', onPointerEnd);
      document.removeEventListener('touchcancel', onPointerEnd);
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [captureSelection]);
}

