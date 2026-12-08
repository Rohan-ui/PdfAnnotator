import clsx from 'clsx';
import { getInitials, hexToRgba, hueToHsla, hueToSolidColor } from '../../../lib/hash';
import type { Rect } from '../../../types/annotation';
import type { CollaboratorLayer } from '../../../types/collaborator';
import type { PendingSelectionAnchor } from '../../annotations/SelectionActionBar';

interface AnnotationOverlayProps {
  layers: CollaboratorLayer[];
  pageNumber: number;
  scale: number;
  selectedAnnotationId: string | null;
  pendingAnchor?: PendingSelectionAnchor | null;
  searchHighlightRects?: Rect[];
  onSelectAnnotation: (id: string | null) => void;
}

export function AnnotationOverlay({
  layers,
  pageNumber,
  scale,
  selectedAnnotationId,
  pendingAnchor = null,
  searchHighlightRects = [],
  onSelectAnnotation,
}: AnnotationOverlayProps) {
  const visiblePageAnnotations = layers
    .filter((layer) => layer.visible)
    .flatMap((layer) =>
      layer.annotations
        .filter((ann) => ann.textAnchor.page === pageNumber)
        .map((annotation) => ({ layer, annotation })),
    );

  const pendingOnPage =
    pendingAnchor && pendingAnchor.textAnchor.page === pageNumber
      ? pendingAnchor.rects
      : [];

  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-[1]">
        {visiblePageAnnotations.map(({ layer, annotation }) => {
          const bgColor = annotation.color
            ? hexToRgba(annotation.color, 0.4)
            : hueToHsla(layer.hue, 0.4);
          const solidColor = annotation.color || hueToSolidColor(layer.hue);
          const isSelected = selectedAnnotationId === annotation.id;

          return (
            <div key={annotation.id}>
              {annotation.rects.map((rect, idx) => (
                <div
                  key={`${annotation.id}-${idx}`}
                  style={{
                    left: `${rect.x * scale}px`,
                    top: `${rect.y * scale}px`,
                    width: `${rect.w * scale}px`,
                    height: `${rect.h * scale}px`,
                    backgroundColor: bgColor,
                    outline: isSelected ? `2px solid ${solidColor}` : undefined,
                  }}
                  className={clsx(
                    'absolute rounded-[3px] mix-blend-multiply transition-all',
                    isSelected && 'shadow-sm outline-offset-1',
                  )}
                />
              ))}
            </div>
          );
        })}

        {pendingOnPage.map((rect, idx) => (
          <div
            key={`pending-${idx}`}
            style={{
              left: `${rect.x * scale}px`,
              top: `${rect.y * scale}px`,
              width: `${rect.w * scale}px`,
              height: `${rect.h * scale}px`,
            }}
            className="absolute rounded-[3px] bg-blue-500/20 ring-1 ring-blue-500/75"
          />
        ))}

        {searchHighlightRects.map((rect, idx) => (
          <div
            key={`search-${idx}`}
            style={{
              left: `${rect.x * scale}px`,
              top: `${rect.y * scale}px`,
              width: `${rect.w * scale}px`,
              height: `${rect.h * scale}px`,
            }}
            className="absolute rounded-[3px] bg-amber-400/45 ring-2 ring-amber-500"
          />
        ))}
      </div>

      {/* Render comment pins above .textLayer (z-2) so they remain directly clickable/tappable */}
      <div className="pointer-events-none absolute inset-0 z-[3]">
        {visiblePageAnnotations.map(({ layer, annotation }) => {
          if (!annotation.comment) {
            return null;
          }
          const firstRect = annotation.rects[0];
          if (!firstRect) {
            return null;
          }
          const solidColor = annotation.color || hueToSolidColor(layer.hue);
          const isSelected = selectedAnnotationId === annotation.id;
          const initials = getInitials(layer.authorName || layer.authorEmail);

          return (
            <button
              key={`pin-${annotation.id}`}
              type="button"
              aria-label={`View note by ${layer.authorEmail}: ${annotation.comment}`}
              title={`${layer.authorEmail}: ${annotation.comment}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(annotation.id);
              }}
              style={{
                left: `${Math.max(4, firstRect.x * scale - 6)}px`,
                top: `${Math.max(4, firstRect.y * scale - 20)}px`,
                backgroundColor: solidColor,
              }}
              className={clsx(
                'pointer-events-auto absolute inline-flex h-5 items-center gap-1 rounded-full rounded-bl-sm px-1.5 text-[9px] font-bold text-slate-950 shadow-md ring-1 ring-white transition-transform hover:scale-110 active:scale-95',
                isSelected && 'scale-110 ring-2 ring-slate-900',
              )}
            >
              <svg
                className="h-2.5 w-2.5 shrink-0"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2Z" />
              </svg>
              <span>{initials}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
