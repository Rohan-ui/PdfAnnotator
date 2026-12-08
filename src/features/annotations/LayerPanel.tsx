import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { HIGHLIGHT_PALETTE, getInitials, hexToRgba, hueToHsla } from '../../lib/hash';
import type { Annotation, Bookmark } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';
import { getLayerAccentColor } from './layers';
import type { SyncStatus } from './store';

interface LayerPanelProps {
  layers: CollaboratorLayer[];
  currentUserId: string | null;
  canEdit: boolean;
  selectedAnnotationId: string | null;
  strandedAnnotationIds: Set<string>;
  isReflowMode: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  canImportJson?: boolean;
  onImportJson?: () => void;
  onToggleVisibility: (authorId: string) => void;
  onSelectAnnotation: (annotation: Annotation, jumpToPageView: boolean) => void;
  onUpdateComment: (id: string, comment: string) => void;
  onUpdateColor: (id: string, color: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onSelectBookmark: (bookmark: Bookmark) => void;
  onUpdateBookmarkLabel: (id: string, label: string) => void;
  onDeleteBookmark: (id: string) => void;
}

type AnnotationFilter = 'all' | 'notes' | 'highlights';

export function LayerPanel({
  layers,
  currentUserId,
  canEdit,
  selectedAnnotationId,
  strandedAnnotationIds,
  isReflowMode,
  syncStatus,
  syncError,
  canImportJson = false,
  onImportJson,
  onToggleVisibility,
  onSelectAnnotation,
  onUpdateComment,
  onUpdateColor,
  onDeleteAnnotation,
  onSelectBookmark,
  onUpdateBookmarkLabel,
  onDeleteBookmark,
}: LayerPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const [filter, setFilter] = useState<AnnotationFilter>('all');

  const visibleItems = useMemo(
    () =>
      layers
        .filter((layer) => layer.visible)
        .flatMap((layer) =>
          layer.annotations.map((annotation) => ({
            layer,
            annotation,
          })),
        ),
    [layers],
  );

  const notesCount = useMemo(
    () => visibleItems.filter((item) => Boolean(item.annotation.comment?.trim())).length,
    [visibleItems],
  );

  const highlightsOnlyCount = visibleItems.length - notesCount;

  const filteredItems = useMemo(() => {
    if (filter === 'notes') {
      return visibleItems.filter((item) => Boolean(item.annotation.comment?.trim()));
    }
    if (filter === 'highlights') {
      return visibleItems.filter((item) => !item.annotation.comment?.trim());
    }
    return visibleItems;
  }, [filter, visibleItems]);

  const visibleBookmarks = useMemo(
    () =>
      layers
        .filter((layer) => layer.visible)
        .flatMap((layer) =>
          (layer.bookmarks ?? []).map((bookmark) => ({
            layer,
            bookmark,
          })),
        )
        .sort((a, b) => a.bookmark.page - b.bookmark.page),
    [layers],
  );

  const startEdit = (ann: Annotation) => {
    setEditingId(ann.id);
    setDraft(ann.comment ?? '');
  };

  const saveEdit = (id: string) => {
    onUpdateComment(id, draft.trim());
    setEditingId(null);
    setDraft('');
  };

  const startBookmarkEdit = (bm: Bookmark) => {
    setEditingBookmarkId(bm.id);
    setBookmarkDraft(bm.label ?? `Page ${bm.page}`);
  };

  const saveBookmarkEdit = (id: string, fallbackPage: number) => {
    onUpdateBookmarkLabel(id, bookmarkDraft.trim() || `Page ${fallbackPage}`);
    setEditingBookmarkId(null);
    setBookmarkDraft('');
  };

  return (
    <aside className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Collaborator Layers ({layers.length})
          </h3>
          <div className="flex items-center gap-2">
            {canImportJson && onImportJson && (
              <button
                type="button"
                onClick={onImportJson}
                className="rounded-lg border border-slate-300 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Import .json
              </button>
            )}
            <span
              className={clsx(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                syncStatus === 'error'
                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : syncStatus === 'saving'
                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : syncStatus === 'saved'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
              )}
            >
              {syncStatus === 'saving'
                ? 'Saving…'
                : syncStatus === 'saved'
                  ? 'Synced'
                  : syncStatus === 'error'
                    ? 'Sync error'
                    : 'Ready'}
            </span>
          </div>
        </div>

        {syncError && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {syncError}
          </p>
        )}

        {layers.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Open a PDF to view collaborator layers.
          </p>
        ) : (
          <ul className="mt-2.5 space-y-1.5">
            {layers.map((layer) => {
              const isSelf = layer.authorId === currentUserId;
              const label = layer.authorName || layer.authorEmail;
              const accent = getLayerAccentColor(layer);

              return (
                <li
                  key={layer.authorId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-2.5 py-2 text-xs dark:border-slate-800"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      style={{ backgroundColor: accent }}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      title={layer.authorEmail}
                    >
                      {getInitials(label)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                        {label}
                        {isSelf && (
                          <span className="ml-1 text-[10px] font-normal text-slate-400">
                            (you)
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        {layer.annotations.length}{' '}
                        {layer.annotations.length === 1 ? 'annotation' : 'annotations'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleVisibility(layer.authorId)}
                    aria-pressed={layer.visible}
                    aria-label={
                      layer.visible
                        ? `Hide ${label} layer`
                        : `Show ${label} layer`
                    }
                    className={clsx(
                      'shrink-0 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors',
                      layer.visible
                        ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        : 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-500',
                    )}
                  >
                    {layer.visible ? 'Visible' : 'Hidden'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Bookmarks ({visibleBookmarks.length})
        </h3>

        {visibleBookmarks.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            No bookmarks yet. Click <strong>☆ Bookmark</strong> in Page view to
            save a page.
          </p>
        ) : (
          <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1">
            {visibleBookmarks.map(({ layer, bookmark }) => {
              const isOwn = layer.authorId === currentUserId;
              const isEditingBm = editingBookmarkId === bookmark.id;
              const accent = getLayerAccentColor(layer);
              const authorLabel = layer.authorName || layer.authorEmail;

              return (
                <li
                  key={bookmark.id}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectBookmark(bookmark)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        style={{ backgroundColor: accent }}
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white"
                        title={authorLabel}
                      >
                        {getInitials(authorLabel)}
                      </span>
                      <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                        ★ p.{bookmark.page}
                      </span>
                      <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                        {bookmark.label || `Page ${bookmark.page}`}
                      </span>
                    </button>

                    {isOwn && canEdit && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startBookmarkEdit(bookmark)}
                          className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBookmark(bookmark.id)}
                          className="text-[11px] text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditingBm && (
                    <div className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={bookmarkDraft}
                        onChange={(e) => setBookmarkDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            saveBookmarkEdit(bookmark.id, bookmark.page);
                          }
                        }}
                        placeholder="Bookmark label…"
                        autoFocus
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          saveBookmarkEdit(bookmark.id, bookmark.page)
                        }
                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Highlights & Notes ({visibleItems.length})
          </h3>
        </div>

        {visibleItems.length > 0 && (
          <div
            role="tablist"
            aria-label="Filter annotations"
            className="mt-2 inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800"
          >
            {(
              [
                { id: 'all', label: `All (${visibleItems.length})` },
                { id: 'notes', label: `Notes (${notesCount})` },
                { id: 'highlights', label: `Highlights (${highlightsOnlyCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={clsx(
                  'rounded-lg px-2.5 py-1 font-medium transition-colors',
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {visibleItems.length === 0 ? (
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            Select any text in Page view or Reflow view to create a highlight or note.
          </p>
        ) : filteredItems.length === 0 ? (
          <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
            No matching items in this filter.
          </p>
        ) : (
          <ul className="mt-2.5 max-h-[50vh] space-y-2.5 overflow-y-auto pr-1">
            {filteredItems.map(({ layer, annotation }) => {
              const isOwn = layer.authorId === currentUserId;
              const isSelected = selectedAnnotationId === annotation.id;
              const isEditing = editingId === annotation.id;
              const isStranded =
                isReflowMode && strandedAnnotationIds.has(annotation.id);
              const accent = getLayerAccentColor(layer);
              const highlightHex = annotation.color || accent;
              const quoteTint = annotation.color
                ? hexToRgba(annotation.color, 0.14)
                : hueToHsla(layer.hue, 0.14);
              const authorLabel = layer.authorName || layer.authorEmail;

              return (
                <li
                  key={annotation.id}
                  style={{ borderLeftColor: highlightHex }}
                  className={clsx(
                    'rounded-xl border border-l-4 p-2.5 text-xs transition-all',
                    isSelected
                      ? 'border-slate-900 bg-slate-50 shadow-sm dark:border-slate-400 dark:bg-slate-800/80'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/80',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectAnnotation(annotation, isStranded)}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                    >
                      <span
                        style={{ backgroundColor: highlightHex }}
                        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-slate-950 shadow-sm ring-1 ring-black/10"
                        title={authorLabel}
                      >
                        {getInitials(authorLabel)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                            {authorLabel}
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            p.{annotation.textAnchor.page}
                          </span>
                          {isStranded && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                              jump to page
                            </span>
                          )}
                        </div>
                        <p
                          style={{ backgroundColor: quoteTint }}
                          className="line-clamp-3 rounded-lg px-2 py-1 leading-relaxed text-slate-800 dark:text-slate-200"
                        >
                          “{annotation.textAnchor.quote}”
                        </p>
                      </div>
                    </button>

                    {isOwn && canEdit && (
                      <button
                        type="button"
                        aria-label="Delete annotation"
                        title="Delete"
                        onClick={() => onDeleteAnnotation(annotation.id)}
                        className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400"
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
                            d="M19 7l-.867 12.142A2 2 0 0 1 16.138 21H7.862a2 2 0 0 1-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v3M4 7h16"
                          />
                        </svg>
                      </button>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="mt-2 space-y-1.5">
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            e.preventDefault();
                            saveEdit(annotation.id);
                          } else if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        placeholder="Write a note…"
                        autoFocus
                        onFocus={(e) =>
                          e.currentTarget.scrollIntoView({
                            block: 'center',
                            behavior: 'smooth',
                          })
                        }
                        className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-900 focus:border-blue-500 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEdit(annotation.id)}
                          className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    annotation.comment && (
                      <div className="mt-2 rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-slate-200">
                        {annotation.comment}
                      </div>
                    )
                  )}

                  {isOwn && canEdit && !isEditing && (
                    <div className="mt-2 flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1">
                        {HIGHLIGHT_PALETTE.map((swatch) => {
                          const isActive =
                            (annotation.color ?? '').toLowerCase() ===
                            swatch.hex.toLowerCase();
                          return (
                            <button
                              key={swatch.id}
                              type="button"
                              aria-label={`Change highlight color to ${swatch.label}`}
                              title={swatch.label}
                              onClick={() =>
                                onUpdateColor(annotation.id, swatch.hex)
                              }
                              style={{ backgroundColor: swatch.hex }}
                              className={clsx(
                                'h-4 w-4 rounded-full transition-transform',
                                isActive
                                  ? 'scale-115 ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                                  : 'opacity-75 hover:scale-110 hover:opacity-100',
                              )}
                            />
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => startEdit(annotation)}
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                      >
                        {annotation.comment ? 'Edit note' : '+ Note'}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
