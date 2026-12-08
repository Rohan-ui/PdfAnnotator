import { useEffect, useRef } from 'react';
import {
  TextLayer as PdfJsTextLayer,
  setLayerDimensions,
  type PDFPageProxy,
  type PageViewport,
} from 'pdfjs-dist';

interface TextLayerProps {
  page: PDFPageProxy | null;
  viewport: PageViewport | null;
  pageNumber: number;
}

export function TextLayer({ page, viewport, pageNumber }: TextLayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !page || !viewport) {
      return;
    }

    let cancelled = false;
    container.replaceChildren();
    container.classList.remove('selecting');
    setLayerDimensions(container, viewport);

    const textLayer = new PdfJsTextLayer({
      textContentSource: page.streamTextContent(),
      container,
      viewport,
    });

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        return;
      }
      container.classList.add('selecting');
    };
    const onPointerUp = () => {
      container.classList.remove('selecting');
    };

    container.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onPointerUp);

    void textLayer
      .render()
      .then(() => {
        if (cancelled) {
          return;
        }
        const endOfContent = document.createElement('div');
        endOfContent.className = 'endOfContent';
        container.append(endOfContent);
      })
      .catch(() => {
        // Ignore cancellation errors on rapid zoom/scroll.
      });

    return () => {
      cancelled = true;
      container.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onPointerUp);
      textLayer.cancel();
    };
  }, [page, viewport]);

  return (
    <div ref={containerRef} data-page={pageNumber} className="textLayer" />
  );
}
