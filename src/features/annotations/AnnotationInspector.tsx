import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { HIGHLIGHT_PALETTE, getInitials } from '../../lib/hash';
import type { Annotation } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';
import { getLayerAccentColor } from './layers';

interface AnnotationInspectorProps {
  annotation: Annotation;
  layer: CollaboratorLayer;
  isOwn: boolean;
  canEdit: boolean;
  onUpdateColor: (id: string, color: string) => void;
  onUpdateComment: (id: string, comment: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function AnnotationInspector({
  annotation,
  layer,
  isOwn,
  canEdit,
  onUpdateColor,
  onUpdateComment,
  onDelete,
  onClose,
}: AnnotationInspectorProps) {
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(annotation.comment ?? '');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setIsEditingNote(false);
    setNoteDraft(annotation.comment ?? '');
  }, [annotation.comment, annotation.id]);

  const accent = annotation.color || getLayerAccentColor(layer);
  const authorLabel = layer.authorName || layer.authorEmail;

  const saveNote = () => {
    onUpdateComment(annotation.id, noteDraft.trim());
    setIsEditingNote(false);
  };

  const copyQuote = () => {
    if (!navigator.clipboard) {
      return;
    }
    void navigator.clipboard.writeText(annotation.textAnchor.quote).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <>
      {isEditingNote && (
        <div
          className="fixed inset-0 z-[64] bg-slate-950/35 backdrop-blur-[1px]"
          onClick={() => setIsEditingNote(false)}
          aria-hidden="true"
        />
      )}
      <div
        role="dialog"
        aria-label="Annotation details"
        className={clsx(
          'fixed left-1/2 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-2xl ring-1 ring-slate-900/10 backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95 dark:ring-white/10',
          isEditingNote
            ? 'top-3 z-[65] w-[min(26rem,calc(100vw-1.5rem))] sm:top-8'
            : 'bottom-20 z-[52] w-[min(24rem,calc(100vw-1.5rem))] sm:bottom-5 sm:left-auto sm:right-20 sm:translate-x-0',
        )}
      >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            style={{ backgroundColor: accent }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white shadow-sm"
          >
            {getInitials(authorLabel)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {authorLabel}
              {isOwn && (
                <span className="ml-1 text-[10px] font-normal text-slate-400">
                  (you)
                </span>
              )}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            p.{annotation.textAnchor.page}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close annotation popup"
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

      <div className="mt-2.5 flex items-stretch gap-2.5 rounded-xl bg-slate-50 px-2.5 py-2 dark:bg-slate-950/70">
        <span
          style={{ backgroundColor: accent }}
          className="w-1 shrink-0 rounded-full"
        />
        <p className="line-clamp-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          “{annotation.textAnchor.quote}”
        </p>
      </div>

      {isEditingNote ? (
        <div className="mt-2.5 space-y-2">
          <textarea
            rows={3}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                saveNote();
              } else if (e.key === 'Escape') {
                setIsEditingNote(false);
              }
            }}
            placeholder="Write a note…"
            autoFocus
            className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base leading-relaxed text-slate-900 focus:border-blue-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setIsEditingNote(false)}
              className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveNote}
              className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Save note
            </button>
          </div>
        </div>
      ) : (
        annotation.comment && (
          <div className="mt-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-xs text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-slate-200">
            {annotation.comment}
          </div>
        )
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        {isOwn && canEdit ? (
          <div className="flex items-center gap-1.5">
            {HIGHLIGHT_PALETTE.map((swatch) => {
              const isActive =
                accent.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={`Change color to ${swatch.label}`}
                  title={swatch.label}
                  onClick={() => onUpdateColor(annotation.id, swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={clsx(
                    'h-5 w-5 rounded-full transition-transform',
                    isActive
                      ? 'scale-110 ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                      : 'opacity-80 hover:scale-105 hover:opacity-100',
                  )}
                />
              );
            })}
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Read-only</span>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyQuote}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          {isOwn && canEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  setNoteDraft(annotation.comment ?? '');
                  setIsEditingNote(true);
                }}
                className="rounded-lg px-2 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
              >
                {annotation.comment ? 'Edit note' : '+ Note'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(annotation.id);
                  onClose();
                }}
                className="rounded-lg px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </div>
    </>
  );
}

