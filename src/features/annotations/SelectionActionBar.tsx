import { useState } from 'react';
import clsx from 'clsx';
import { HIGHLIGHT_PALETTE, hueToSolidColor } from '../../lib/hash';
import type { Rect, TextAnchor } from '../../types/annotation';

export interface PendingSelectionAnchor {
  textAnchor: TextAnchor;
  rects: Rect[];
}

interface SelectionActionBarProps {
  pendingAnchor: PendingSelectionAnchor | null;
  authorHue: number;
  selectedColor: string;
  onColorChange: (colorHex: string) => void;
  onHighlight: (colorHex: string) => void;
  onCommentSubmit: (comment: string, colorHex: string) => void;
  onCancel: () => void;
}

export function SelectionActionBar({
  pendingAnchor,
  authorHue,
  selectedColor,
  onColorChange,
  onHighlight,
  onCommentSubmit,
  onCancel,
}: SelectionActionBarProps) {
  const [isCommenting, setIsCommenting] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [copied, setCopied] = useState(false);

  if (!pendingAnchor) {
    return null;
  }

  const quote = pendingAnchor.textAnchor.quote;
  const preview = quote.length > 110 ? `${quote.slice(0, 110)}…` : quote;
  const activeHex = selectedColor || hueToSolidColor(authorHue);

  const handleSaveComment = () => {
    const trimmed = commentDraft.trim();
    if (!trimmed) {
      return;
    }
    onCommentSubmit(trimmed, activeHex);
    setCommentDraft('');
    setIsCommenting(false);
  };

  const handleCopy = () => {
    if (!navigator.clipboard) {
      return;
    }
    void navigator.clipboard.writeText(quote).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  const handleClose = () => {
    setIsCommenting(false);
    setCommentDraft('');
    onCancel();
  };

  if (isCommenting) {
    return (
      <>
        <div
          className="fixed inset-0 z-[64] bg-slate-950/35 backdrop-blur-[1px]"
          onClick={() => setIsCommenting(false)}
          aria-hidden="true"
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add note to selection"
          className="fixed top-3 left-1/2 z-[65] w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl ring-1 ring-slate-900/10 sm:top-8 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Add note
            </span>
            <button
              type="button"
              onClick={() => setIsCommenting(false)}
              aria-label="Back to highlight bar"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="mb-3 flex items-stretch gap-2.5 rounded-xl bg-slate-50 px-2.5 py-2 dark:bg-slate-950/70">
            <span
              style={{ backgroundColor: activeHex }}
              className="w-1 shrink-0 rounded-full"
            />
            <p className="line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              “{preview}”
            </p>
          </div>

          <textarea
            rows={3}
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleSaveComment();
              } else if (e.key === 'Escape') {
                setIsCommenting(false);
              }
            }}
            placeholder="Write your note here…"
            autoFocus
            className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base leading-relaxed text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {HIGHLIGHT_PALETTE.map((swatch) => {
                const isActive =
                  activeHex.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Note color ${swatch.label}`}
                    title={swatch.label}
                    onClick={() => onColorChange(swatch.hex)}
                    style={{ backgroundColor: swatch.hex }}
                    className={clsx(
                      'h-5 w-5 rounded-full transition-transform',
                      isActive
                        ? 'scale-115 ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                        : 'opacity-80 hover:opacity-100',
                    )}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsCommenting(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveComment}
                disabled={!commentDraft.trim()}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Save note
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="sticky bottom-16 z-30 mx-auto mt-3 w-fit max-w-[calc(100%-1rem)] sm:bottom-4">
      <div className="overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/95 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md dark:border-slate-600/80 dark:bg-slate-800/95">
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2">
          <span
            title="Tap a color to highlight in 1 tap"
            className="flex items-center gap-1 pl-1 pr-0.5 text-[11px] font-medium text-slate-300"
          >
            <svg
              className="h-3.5 w-3.5 text-amber-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m9 11-6 6v3h9l3-3m-6-6 6-6a2.12 2.12 0 1 1 3 3l-6 6m-3-3 3 3"
              />
            </svg>
            <span className="hidden sm:inline">Highlight</span>
          </span>

          <div className="flex items-center gap-1.5 px-1">
            {HIGHLIGHT_PALETTE.map((swatch) => {
              const isActive =
                activeHex.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={`Highlight ${swatch.label}`}
                  title={`Highlight ${swatch.label}`}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onColorChange(swatch.hex);
                    onHighlight(swatch.hex);
                  }}
                  style={{ backgroundColor: swatch.hex }}
                  className={clsx(
                    'h-6 w-6 rounded-full transition-transform active:scale-95',
                    isActive
                      ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                      : 'opacity-90 hover:scale-110 hover:opacity-100',
                  )}
                />
              );
            })}
          </div>

          <span className="mx-0.5 h-5 w-px bg-white/15" aria-hidden="true" />

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setIsCommenting(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/12 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M7 8h10M7 12h6m-1 8-4-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3l-4 4Z"
              />
            </svg>
            <span>Note</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={handleCopy}
            aria-label="Copy selected text"
            title="Copy quote"
            className="inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
          >
            {copied ? (
              <span className="text-[11px] font-semibold text-emerald-300">
                Copied
              </span>
            ) : (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
          </button>

          <button
            type="button"
            aria-label="Cancel selection"
            title="Dismiss"
            onPointerDown={(e) => e.preventDefault()}
            onClick={handleClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
