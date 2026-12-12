import { useEffect, useRef, useState, type CSSProperties } from 'react';
import clsx from 'clsx';
import { PRIMARY_HIGHLIGHT_PALETTE, hueToSolidColor } from '../../lib/hash';
import { useSettingsStore } from '../../lib/settingsStore';
import type { Rect, TextAnchor } from '../../types/annotation';
import { DictionaryCard } from '../dictionary/DictionaryCard';
import { lookupWord } from '../dictionary/dictionaryService';
import { getSelectionBarPermissions } from '../dictionary/lemmatizer';
import type { DictionaryLookupResult } from '../dictionary/types';
import { getPendingAnchorKey } from './selectionUtils';

export interface PendingSelectionAnchor {
  textAnchor: TextAnchor;
  rects: Rect[];
}

interface SelectionActionBarProps {
  pendingAnchor: PendingSelectionAnchor | null;
  authorHue: number;
  selectedColor: string;
  canEdit?: boolean;
  openNoteNonce?: number;
  onColorChange: (colorHex: string) => void;
  onHighlight: (colorHex: string) => void;
  onCommentSubmit: (comment: string, colorHex: string) => void;
  onCancel: () => void;
}

export function SelectionActionBar({
  pendingAnchor,
  authorHue,
  selectedColor,
  canEdit = true,
  openNoteNonce = 0,
  onColorChange,
  onHighlight,
  onCommentSubmit,
  onCancel,
}: SelectionActionBarProps) {
  const [isCommenting, setIsCommenting] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [dictionaryLoading, setDictionaryLoading] = useState(false);
  const [dictionaryResult, setDictionaryResult] =
    useState<DictionaryLookupResult | null>(null);
  const [dictionaryError, setDictionaryError] = useState<string | null>(null);
  const lookupNonceRef = useRef(0);
  const fabSizePx = useSettingsStore((s) => s.fabSizePx);

  const anchorKey = getPendingAnchorKey(pendingAnchor);

  useEffect(() => {
    if (openNoteNonce > 0 && pendingAnchor && canEdit) {
      setIsCommenting(true);
    }
  }, [canEdit, openNoteNonce, pendingAnchor]);

  useEffect(() => {
    lookupNonceRef.current += 1;
    setDictionaryOpen(false);
    setDictionaryLoading(false);
    setDictionaryResult(null);
    setDictionaryError(null);
  }, [anchorKey]);

  if (!pendingAnchor) {
    return null;
  }

  const quote = pendingAnchor.textAnchor.quote;
  const { showEditActions, lookupWord: lookupTarget } =
    getSelectionBarPermissions(canEdit, quote);
  const preview = quote.length > 110 ? `${quote.slice(0, 110)}…` : quote;
  const activeHex = selectedColor || hueToSolidColor(authorHue);

  const handleSaveComment = () => {
    if (!canEdit) {
      return;
    }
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

  const handleDefine = () => {
    if (!lookupTarget) {
      return;
    }
    if (dictionaryOpen) {
      setDictionaryOpen(false);
      return;
    }
    setDictionaryOpen(true);
    if (dictionaryResult || dictionaryLoading) {
      return;
    }

    const requestId = ++lookupNonceRef.current;
    setDictionaryLoading(true);
    setDictionaryError(null);

    void lookupWord(lookupTarget)
      .then((res) => {
        if (lookupNonceRef.current !== requestId) {
          return;
        }
        setDictionaryResult(res);
      })
      .catch((err) => {
        if (lookupNonceRef.current !== requestId) {
          return;
        }
        setDictionaryError(
          err instanceof Error ? err.message : 'Dictionary lookup failed.',
        );
      })
      .finally(() => {
        if (lookupNonceRef.current === requestId) {
          setDictionaryLoading(false);
        }
      });
  };

  const handleClose = () => {
    lookupNonceRef.current += 1;
    setIsCommenting(false);
    setCommentDraft('');
    setDictionaryOpen(false);
    setDictionaryLoading(false);
    setDictionaryResult(null);
    setDictionaryError(null);
    onCancel();
  };

  if (isCommenting && showEditActions) {
    return (
      <>
        <div
          data-selection-ui="true"
          className="fixed inset-0 z-[64] bg-slate-950/35 backdrop-blur-[1px]"
          onClick={() => setIsCommenting(false)}
          aria-hidden="true"
        />
        <div
          data-selection-ui="true"
          role="dialog"
          aria-modal="true"
          aria-label="Add note to selection"
          className="fixed top-4 left-1/2 z-[65] w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-[#232831] bg-[#1C2129] p-4 text-[#E6E9EE] shadow-2xl sm:top-8"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#A9B1BD]">
              Add note
            </span>
            <button
              type="button"
              onClick={() => setIsCommenting(false)}
              aria-label="Back to highlight bar"
              className="rounded-lg p-1 text-[#A9B1BD] hover:bg-white/10 hover:text-[#E6E9EE]"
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

          <div className="mb-3 flex items-stretch gap-2.5 rounded-xl bg-[#0F1216] px-2.5 py-2">
            <span
              style={{ backgroundColor: activeHex }}
              className="w-1 shrink-0 rounded-full"
            />
            <p className="line-clamp-2 text-xs leading-relaxed text-[#A9B1BD]">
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
            className="w-full resize-none rounded-xl border border-[#232831] bg-[#0F1216] px-3 py-2 text-base leading-relaxed text-[#E6E9EE] placeholder-[#A9B1BD]/60 focus:border-[#3B82F6] focus:outline-none sm:text-sm"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {PRIMARY_HIGHLIGHT_PALETTE.map((swatch) => {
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
                        ? 'scale-115 ring-2 ring-[#E6E9EE] ring-offset-2 ring-offset-[#1C2129]'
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
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#A9B1BD] hover:bg-white/10 hover:text-[#E6E9EE]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveComment}
                disabled={!commentDraft.trim()}
                className="rounded-lg bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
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
    <div
      data-selection-ui="true"
      style={
        {
          '--fab-clearance': `${fabSizePx + 16}px`,
        } as CSSProperties
      }
      className="pointer-events-none fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom,0px))] z-40 flex flex-col items-center sm:inset-x-auto sm:bottom-5 sm:left-1/2 sm:max-w-[calc(100vw-10rem)] sm:-translate-x-1/2"
    >
      {dictionaryOpen && lookupTarget && (
        <DictionaryCard
          word={lookupTarget}
          result={dictionaryResult}
          isLoading={dictionaryLoading}
          error={dictionaryError}
          onClose={() => setDictionaryOpen(false)}
        />
      )}

      <div
        role="toolbar"
        aria-label="Selection actions"
        className="pointer-events-auto mr-[var(--fab-clearance)] w-fit max-w-[calc(100%-var(--fab-clearance))] rounded-2xl border border-[#232831] bg-[#1C2129]/95 text-[#E6E9EE] shadow-2xl backdrop-blur-md sm:mr-0 sm:max-w-full sm:rounded-full"
      >
        <div className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-2 sm:flex-nowrap sm:px-3">
          {showEditActions && (
            <>
              <div
                role="group"
                aria-label="Highlight colors"
                className="flex shrink-0 items-center gap-2 px-1"
              >
                {PRIMARY_HIGHLIGHT_PALETTE.map((swatch) => {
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
                        'h-6 w-6 rounded-full transition-transform active:scale-95 sm:h-5 sm:w-5',
                        isActive
                          ? 'scale-110 ring-2 ring-[#E6E9EE] ring-offset-2 ring-offset-[#1C2129]'
                          : 'opacity-90 hover:scale-110 hover:opacity-100',
                      )}
                    />
                  );
                })}
              </div>

              <span
                role="separator"
                aria-orientation="vertical"
                className="mx-0.5 hidden h-5 w-px bg-[#232831] sm:inline-block"
              />

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setIsCommenting(true)}
                className="inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#3B82F6]/20 px-3 py-1 text-xs font-medium text-[#E6E9EE] hover:bg-[#3B82F6]/35 sm:min-h-7"
              >
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[#3B82F6]"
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
                <span>Add note</span>
              </button>
            </>
          )}

          {lookupTarget && (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={handleDefine}
              aria-pressed={dictionaryOpen}
              className={clsx(
                'inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors sm:min-h-7',
                dictionaryOpen
                  ? 'bg-[#3B82F6] text-white'
                  : 'bg-white/10 text-[#E6E9EE] hover:bg-white/20',
              )}
            >
              <svg
                aria-hidden="true"
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5V5a2 2 0 0 1 2-2h14v18H6.5A2.5 2.5 0 0 1 4 19.5Z"
                />
              </svg>
              <span>Define</span>
            </button>
          )}

          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={handleCopy}
            aria-label="Copy selected text"
            title="Copy quote"
            className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white sm:min-h-7 sm:min-w-7"
          >
            {copied ? (
              <span className="text-[11px] font-semibold text-emerald-300">
                Copied
              </span>
            ) : (
              <svg
                aria-hidden="true"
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
            className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white sm:min-h-7 sm:min-w-7"
          >
            <svg
              aria-hidden="true"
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
