import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import clsx from 'clsx';
import {
  HIGHLIGHT_PALETTE,
  getInitials,
  hexToRgba,
  hueToHsla,
} from '../../lib/hash';
import type { Annotation, Bookmark } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';
import { getLayerAccentColor } from '../annotations/layers';
import type { SyncStatus } from '../annotations/store';

export type RightPanelTab = 'notes' | 'layers' | 'bookmarks';

interface FocusRightPanelProps {
  isOpen: boolean;
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  onClose: () => void;
  layers: CollaboratorLayer[];
  currentUserId: string | null;
  currentPage: number;
  canEdit: boolean;
  selectedAnnotationId: string | null;
  strandedAnnotationIds: Set<string>;
  isReflowMode: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  isSyncingLayers: boolean;
  isExporting: boolean;
  hasPdfBytes: boolean;
  canImportJson: boolean;
  quickNoteNonce: number;
  onCreatePageNote: (text: string) => void;
  onSyncLayers: () => void;
  onImportJson: () => void;
  onExport: (mode: 'all' | 'mine' | 'original') => void;
  onToggleVisibility: (authorId: string) => void;
  onSelectAnnotation: (annotation: Annotation, jumpToPageView: boolean) => void;
  onUpdateComment: (id: string, comment: string) => void;
  onUpdateColor: (id: string, color: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onToggleCurrentBookmark: () => void;
  onSelectBookmark: (bookmark: Bookmark) => void;
  onUpdateBookmarkLabel: (id: string, label: string) => void;
  onDeleteBookmark: (id: string) => void;
}

type AnnotationFilter = 'all' | 'notes' | 'highlights';

export function FocusRightPanel({
  isOpen,
  activeTab,
  onChangeTab,
  onClose,
  layers,
  currentUserId,
  currentPage,
  canEdit,
  selectedAnnotationId,
  strandedAnnotationIds,
  isReflowMode,
  syncStatus,
  syncError,
  isSyncingLayers,
  isExporting,
  hasPdfBytes,
  canImportJson,
  quickNoteNonce,
  onCreatePageNote,
  onSyncLayers,
  onImportJson,
  onExport,
  onToggleVisibility,
  onSelectAnnotation,
  onUpdateComment,
  onUpdateColor,
  onDeleteAnnotation,
  onToggleCurrentBookmark,
  onSelectBookmark,
  onUpdateBookmarkLabel,
  onDeleteBookmark,
}: FocusRightPanelProps) {
  const [filter, setFilter] = useState<AnnotationFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const [isComposingQuickNote, setIsComposingQuickNote] = useState(false);
  const [quickNoteDraft, setQuickNoteDraft] = useState('');
  const quickNoteInputRef = useRef<HTMLTextAreaElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (quickNoteNonce > 0 && canEdit) {
      setIsComposingQuickNote(true);
      window.setTimeout(() => quickNoteInputRef.current?.focus(), 0);
    }
  }, [canEdit, quickNoteNonce]);

  const visibleItems = useMemo(
    () =>
      layers
        .filter((layer) => layer.visible)
        .flatMap((layer) =>
          layer.annotations.map((annotation) => ({ layer, annotation })),
        ),
    [layers],
  );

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
          (layer.bookmarks ?? []).map((bookmark) => ({ layer, bookmark })),
        )
        .sort((a, b) => a.bookmark.page - b.bookmark.page),
    [layers],
  );

  const isCurrentBookmarked = useMemo(() => {
    const own = layers.find((l) => l.authorId === currentUserId);
    return Boolean(own?.bookmarks.some((b) => b.page === currentPage));
  }, [currentPage, currentUserId, layers]);

  if (!isOpen) {
    return null;
  }

  const tabs: Array<{ id: RightPanelTab; label: string }> = [
    { id: 'notes', label: 'Notes' },
    { id: 'layers', label: 'Layers' },
    { id: 'bookmarks', label: 'Bookmarks' },
  ];

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      event.preventDefault();
      onChangeTab(tabs[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const submitQuickNote = () => {
    const clean = quickNoteDraft.trim();
    if (!clean) {
      return;
    }
    onCreatePageNote(clean);
    setQuickNoteDraft('');
    setIsComposingQuickNote(false);
  };

  return (
    <aside
      aria-label="Reader inspector"
      className="fixed inset-y-0 right-0 z-40 flex w-[300px] shrink-0 flex-col border-l border-[#232831] bg-[#1C2129] text-[#E6E9EE] shadow-2xl lg:static lg:z-auto lg:shadow-none"
    >
      {/* Tabs Header */}
      <div className="flex items-center justify-between border-b border-[#232831] px-2 pt-2">
        <div role="tablist" aria-label="Inspector sections" className="flex flex-1">
          {tabs.map((tab, idx) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`focus-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                onClick={() => onChangeTab(tab.id)}
                className={clsx(
                  'relative flex-1 px-2 py-2.5 text-center text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3B82F6]',
                  isSelected
                    ? 'text-[#E6E9EE]'
                    : 'text-[#A9B1BD] hover:text-[#E6E9EE]',
                )}
              >
                {tab.label}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 border-b-2 border-[#3B82F6]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse side panel (])"
          title="Collapse panel (])"
          className="ml-1 rounded-lg p-1.5 text-[#A9B1BD] hover:bg-white/5 hover:text-[#E6E9EE]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            className="h-4 w-4"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m8 5 5 5-5 5" />
          </svg>
        </button>
      </div>

      {/* Tab Panels */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeTab === 'notes' && (
          <div
            role="tabpanel"
            aria-labelledby="focus-tab-notes"
            className="space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#232831] bg-[#0F1216] p-0.5 text-[11px]">
                {(
                  [
                    { id: 'all', label: `All (${visibleItems.length})` },
                    {
                      id: 'notes',
                      label: `Notes (${visibleItems.filter((i) => Boolean(i.annotation.comment?.trim())).length})`,
                    },
                    { id: 'highlights', label: 'HL' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
                    className={clsx(
                      'rounded-md px-2 py-1 font-medium transition-colors',
                      filter === item.id
                        ? 'bg-[#1C2129] text-[#E6E9EE]'
                        : 'text-[#A9B1BD] hover:text-[#E6E9EE]',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setIsComposingQuickNote((prev) => !prev);
                    window.setTimeout(() => quickNoteInputRef.current?.focus(), 0);
                  }}
                  title="Add page note (N)"
                  className="rounded-lg bg-[#3B82F6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500"
                >
                  + Note
                </button>
              )}
            </div>

            {isComposingQuickNote && canEdit && (
              <div className="space-y-2 rounded-xl border border-[#232831] bg-[#0F1216] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#A9B1BD]">
                  <span>Note on page {currentPage}</span>
                  <button
                    type="button"
                    onClick={() => setIsComposingQuickNote(false)}
                    className="hover:text-[#E6E9EE]"
                  >
                    Cancel
                  </button>
                </div>
                <textarea
                  ref={quickNoteInputRef}
                  rows={3}
                  value={quickNoteDraft}
                  onChange={(e) => setQuickNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      submitQuickNote();
                    } else if (e.key === 'Escape') {
                      setIsComposingQuickNote(false);
                    }
                  }}
                  placeholder="Write a margin note for this page…"
                  className="w-full resize-none rounded-lg border border-[#232831] bg-[#1C2129] px-2.5 py-1.5 text-xs text-[#E6E9EE] placeholder-[#A9B1BD]/60 focus:border-[#3B82F6] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!quickNoteDraft.trim()}
                    onClick={submitQuickNote}
                    className="rounded-lg bg-[#3B82F6] px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-45"
                  >
                    Save note
                  </button>
                </div>
              </div>
            )}

            {visibleItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#232831] bg-[#0F1216]/60 p-5 text-center">
                <p className="text-xs leading-relaxed text-[#A9B1BD]">
                  Select text to highlight, or press <kbd className="rounded border border-[#232831] bg-[#1C2129] px-1.5 py-0.5 text-[10px] font-semibold text-[#E6E9EE]">N</kbd> to add a note.
                </p>
              </div>
            ) : filteredItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#A9B1BD]">
                No items match this filter.
              </p>
            ) : (
              <ul className="space-y-2.5">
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
                      className={clsx(
                        'rounded-xl border p-2.5 text-xs transition-colors',
                        isSelected
                          ? 'border-[#3B82F6] bg-[#0F1216]'
                          : 'border-[#232831] bg-[#0F1216]/85 hover:border-[#343C4A]',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectAnnotation(annotation, isStranded)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                style={{ backgroundColor: highlightHex }}
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                              />
                              <span className="truncate text-[11px] font-medium text-[#A9B1BD]">
                                {authorLabel}
                              </span>
                            </div>
                            <span className="shrink-0 rounded bg-[#1C2129] px-1.5 py-0.5 text-[10px] font-semibold text-[#A9B1BD] tabular-nums">
                              p.{annotation.textAnchor.page}
                            </span>
                          </div>

                          <p
                            style={{ backgroundColor: quoteTint }}
                            className="line-clamp-3 rounded-lg px-2 py-1.5 leading-relaxed text-[#E6E9EE]"
                          >
                            “{annotation.textAnchor.quote}”
                          </p>
                        </button>

                        {isOwn && canEdit && (
                          <button
                            type="button"
                            aria-label="Delete note"
                            title="Delete"
                            onClick={() => onDeleteAnnotation(annotation.id)}
                            className="shrink-0 rounded p-1 text-[#A9B1BD] hover:bg-red-500/15 hover:text-red-400"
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
                                onUpdateComment(annotation.id, draft.trim());
                                setEditingId(null);
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            autoFocus
                            className="w-full resize-none rounded-lg border border-[#232831] bg-[#1C2129] px-2.5 py-1.5 text-xs text-[#E6E9EE] focus:border-[#3B82F6] focus:outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded px-2 py-1 text-[11px] text-[#A9B1BD] hover:bg-white/5"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateComment(annotation.id, draft.trim());
                                setEditingId(null);
                              }}
                              className="rounded bg-[#3B82F6] px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        annotation.comment && (
                          <p className="mt-2 rounded-lg border border-[#232831] bg-[#1C2129] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#E6E9EE]">
                            {annotation.comment}
                          </p>
                        )
                      )}

                      {isOwn && canEdit && !isEditing && (
                        <div className="mt-2 flex items-center justify-between pt-0.5">
                          <div className="flex items-center gap-1">
                            {HIGHLIGHT_PALETTE.slice(0, 4).map((swatch) => (
                              <button
                                key={swatch.id}
                                type="button"
                                aria-label={`Color ${swatch.label}`}
                                onClick={() => onUpdateColor(annotation.id, swatch.hex)}
                                style={{ backgroundColor: swatch.hex }}
                                className={clsx(
                                  'h-3.5 w-3.5 rounded-full transition-transform',
                                  (annotation.color ?? '').toLowerCase() ===
                                    swatch.hex.toLowerCase()
                                    ? 'scale-115 ring-1 ring-[#E6E9EE] ring-offset-1 ring-offset-[#0F1216]'
                                    : 'opacity-75 hover:opacity-100',
                                )}
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(annotation.id);
                              setDraft(annotation.comment ?? '');
                            }}
                            className="text-[11px] font-medium text-[#3B82F6] hover:underline"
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
        )}

        {activeTab === 'layers' && (
          <div
            role="tabpanel"
            aria-labelledby="focus-tab-layers"
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#A9B1BD]">
                Collaborators ({layers.length})
              </span>
              <span
                className={clsx(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                  syncStatus === 'error'
                    ? 'bg-red-500/15 text-red-400'
                    : syncStatus === 'saving'
                      ? 'bg-amber-500/15 text-amber-300'
                      : syncStatus === 'saved'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-[#0F1216] text-[#A9B1BD]',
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

            {syncError && (
              <p role="alert" className="text-xs text-red-400">
                {syncError}
              </p>
            )}

            <ul className="space-y-2">
              {layers.map((layer) => {
                const isSelf = layer.authorId === currentUserId;
                const label = layer.authorName || layer.authorEmail;
                const accent = getLayerAccentColor(layer);

                return (
                  <li
                    key={layer.authorId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#232831] bg-[#0F1216] px-2.5 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        style={{ backgroundColor: accent }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      >
                        {getInitials(label)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#E6E9EE]">
                          {label}
                          {isSelf && (
                            <span className="ml-1 text-[10px] text-[#A9B1BD]">
                              (you)
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-[#A9B1BD]">
                          {layer.annotations.length}{' '}
                          {layer.annotations.length === 1 ? 'note' : 'notes'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-pressed={layer.visible}
                      onClick={() => onToggleVisibility(layer.authorId)}
                      className={clsx(
                        'shrink-0 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors',
                        layer.visible
                          ? 'border-[#3B82F6]/50 bg-[#3B82F6]/15 text-[#E6E9EE]'
                          : 'border-[#232831] bg-[#1C2129] text-[#A9B1BD]',
                      )}
                    >
                      {layer.visible ? 'Visible' : 'Hidden'}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="space-y-2 border-t border-[#232831] pt-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isSyncingLayers}
                  onClick={onSyncLayers}
                  className="flex-1 rounded-lg border border-[#232831] bg-[#0F1216] px-2.5 py-1.5 text-xs font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                >
                  {isSyncingLayers ? 'Syncing…' : 'Sync layers'}
                </button>
                {canImportJson && (
                  <button
                    type="button"
                    onClick={onImportJson}
                    className="rounded-lg border border-[#232831] bg-[#0F1216] px-2.5 py-1.5 text-xs font-medium text-[#A9B1BD] hover:text-[#E6E9EE]"
                  >
                    Import .json
                  </button>
                )}
              </div>

              {hasPdfBytes && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A9B1BD]">
                    Export PDF
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('all')}
                      className="rounded-lg border border-[#232831] bg-[#0F1216] px-2 py-1.5 text-[11px] font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('mine')}
                      className="rounded-lg border border-[#232831] bg-[#0F1216] px-2 py-1.5 text-[11px] font-medium text-[#E6E9EE] hover:border-[#3B82F6] disabled:opacity-50"
                    >
                      My layer
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onExport('original')}
                      className="rounded-lg border border-[#232831] bg-[#0F1216] px-2 py-1.5 text-[11px] font-medium text-[#A9B1BD] hover:text-[#E6E9EE] disabled:opacity-50"
                    >
                      Original
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'bookmarks' && (
          <div
            role="tabpanel"
            aria-labelledby="focus-tab-bookmarks"
            className="space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#A9B1BD]">
                Bookmarks ({visibleBookmarks.length})
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={onToggleCurrentBookmark}
                  className={clsx(
                    'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                    isCurrentBookmarked
                      ? 'bg-[#3B82F6]/20 text-[#3B82F6]'
                      : 'bg-[#0F1216] text-[#E6E9EE] hover:bg-[#3B82F6] hover:text-white',
                  )}
                >
                  {isCurrentBookmarked ? `★ p.${currentPage}` : `+ Bookmark p.${currentPage}`}
                </button>
              )}
            </div>

            {visibleBookmarks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#232831] bg-[#0F1216]/60 p-5 text-center">
                <p className="text-xs leading-relaxed text-[#A9B1BD]">
                  No bookmarks yet. Press{' '}
                  <kbd className="rounded border border-[#232831] bg-[#1C2129] px-1.5 py-0.5 text-[10px] font-semibold text-[#E6E9EE]">
                    B
                  </kbd>{' '}
                  to bookmark this page.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {visibleBookmarks.map(({ layer, bookmark }) => {
                  const isOwn = layer.authorId === currentUserId;
                  const isEditingBm = editingBookmarkId === bookmark.id;

                  return (
                    <li
                      key={bookmark.id}
                      className="rounded-xl border border-[#232831] bg-[#0F1216] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectBookmark(bookmark)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="shrink-0 rounded bg-[#1C2129] px-1.5 py-0.5 text-[10px] font-semibold text-[#3B82F6] tabular-nums">
                            p.{bookmark.page}
                          </span>
                          <span className="truncate font-medium text-[#E6E9EE]">
                            {bookmark.label || `Page ${bookmark.page}`}
                          </span>
                        </button>
                        {isOwn && canEdit && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBookmarkId(bookmark.id);
                                setBookmarkDraft(
                                  bookmark.label ?? `Page ${bookmark.page}`,
                                );
                              }}
                              className="text-[11px] text-[#3B82F6] hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(bookmark.id)}
                              className="text-[11px] text-[#A9B1BD] hover:text-red-400"
                            >
                              ×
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
                                onUpdateBookmarkLabel(
                                  bookmark.id,
                                  bookmarkDraft.trim() || `Page ${bookmark.page}`,
                                );
                                setEditingBookmarkId(null);
                              }
                            }}
                            autoFocus
                            className="min-w-0 flex-1 rounded-lg border border-[#232831] bg-[#1C2129] px-2 py-1 text-xs text-[#E6E9EE] focus:border-[#3B82F6] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateBookmarkLabel(
                                bookmark.id,
                                bookmarkDraft.trim() || `Page ${bookmark.page}`,
                              );
                              setEditingBookmarkId(null);
                            }}
                            className="rounded-lg bg-[#3B82F6] px-2.5 py-1 text-[11px] font-semibold text-white"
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
        )}
      </div>
    </aside>
  );
}

