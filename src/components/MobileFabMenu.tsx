import { useState } from 'react';
import clsx from 'clsx';
import { useSettingsStore } from '../lib/settingsStore';
import type { ResolvedTheme } from '../lib/theme';
import { NotepadLogo } from './NotepadLogo';

interface MobileFabMenuProps {
  hasActiveBook: boolean;
  readerMode: 'page' | 'reflow';
  reflowDisabled: boolean;
  isFullscreen: boolean;
  showFullscreenControls?: boolean;
  leftSidebarOpen?: boolean;
  isSyncingLayers: boolean;
  isExporting: boolean;
  notesCount: number;
  resolvedTheme: ResolvedTheme;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onToggleReaderMode: (mode: 'page' | 'reflow') => void;
  onToggleFullscreen: () => void;
  onToggleFullscreenControls?: () => void;
  onToggleLeftSidebar?: () => void;
  onOpenLeftDrawer?: (drawer: 'toc' | 'bookmarks' | 'search') => void;
  onToggleNotes: () => void;
  onToggleTheme: () => void;
  onSyncLayers: () => void;
  onExport: (mode: 'all' | 'mine' | 'original') => void;
}

export function MobileFabMenu({
  hasActiveBook,
  readerMode,
  reflowDisabled,
  isFullscreen,
  showFullscreenControls = false,
  leftSidebarOpen = true,
  isSyncingLayers,
  isExporting,
  notesCount,
  resolvedTheme,
  onOpenLibrary,
  onOpenSettings,
  onToggleReaderMode,
  onToggleFullscreen,
  onToggleFullscreenControls,
  onToggleLeftSidebar,
  onOpenLeftDrawer,
  onToggleNotes,
  onToggleTheme,
  onSyncLayers,
  onExport,
}: MobileFabMenuProps) {
  const [open, setOpen] = useState(false);
  const { fabSizePx, fabOpacity } = useSettingsStore();

  const iconSizePx = Math.max(14, Math.round(fabSizePx * 0.56));

  const runAction = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {open && (
        <>
          <div
            className="fixed inset-0 z-0 bg-slate-950/30"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            aria-label="Reader actions"
            className="relative z-10 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="space-y-1 text-xs">
              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onOpenLibrary)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span>Library & Upload</span>
                <span aria-hidden="true">📁</span>
              </button>

              {hasActiveBook && (
                <>
                  <div className="grid grid-cols-2 gap-1 px-1 py-1">
                    <button
                      type="button"
                      onClick={() => runAction(() => onToggleReaderMode('page'))}
                      className={clsx(
                        'rounded-md px-2 py-1.5 text-center font-medium',
                        readerMode === 'page'
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                      )}
                    >
                      Page view
                    </button>
                    <button
                      type="button"
                      disabled={reflowDisabled}
                      onClick={() => runAction(() => onToggleReaderMode('reflow'))}
                      className={clsx(
                        'rounded-md px-2 py-1.5 text-center font-medium disabled:opacity-40',
                        readerMode === 'reflow'
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                      )}
                    >
                      Reflow
                    </button>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => runAction(onToggleFullscreen)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
                    <span aria-hidden="true">⛶</span>
                  </button>

                  {isFullscreen && onToggleFullscreenControls && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => runAction(onToggleFullscreenControls)}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <span>
                        {showFullscreenControls
                          ? 'Hide page controls'
                          : 'Page, Fit width & Zoom'}
                      </span>
                      <span aria-hidden="true">🎛️</span>
                    </button>
                  )}

                  {onToggleLeftSidebar && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => runAction(onToggleLeftSidebar)}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <span>
                        {leftSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
                      </span>
                      <span aria-hidden="true">◧</span>
                    </button>
                  )}

                  {onOpenLeftDrawer && (
                    <div className="grid grid-cols-3 gap-1 px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => runAction(() => onOpenLeftDrawer('toc'))}
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Contents
                      </button>
                      <button
                        type="button"
                        onClick={() => runAction(() => onOpenLeftDrawer('search'))}
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Search
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() => onOpenLeftDrawer('bookmarks'))
                        }
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Marks
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => runAction(onToggleNotes)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>Layers & Notes</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {notesCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSyncingLayers}
                    onClick={() => runAction(onSyncLayers)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>{isSyncingLayers ? 'Syncing…' : 'Sync layers'}</span>
                    <span aria-hidden="true">↻</span>
                  </button>

                  <div className="border-t border-slate-100 pt-1 dark:border-slate-800">
                    <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Export PDF
                    </p>
                    <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => runAction(() => onExport('all'))}
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => runAction(() => onExport('mine'))}
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Mine
                      </button>
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => runAction(() => onExport('original'))}
                        className="rounded bg-slate-100 px-1.5 py-1.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Orig
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="border-t border-slate-100 pt-1 dark:border-slate-800">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAction(onOpenSettings)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <span>Settings</span>
                  <span aria-hidden="true">⚙️</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAction(onToggleTheme)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <span>
                    {resolvedTheme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
                  </span>
                  <span aria-hidden="true">
                    {resolvedTheme === 'dark' ? '☀️' : '🌙'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <button
        type="button"
        aria-label={open ? 'Close quick menu' : 'Open quick menu'}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          width: `${fabSizePx}px`,
          height: `${fabSizePx}px`,
          opacity: open ? 1 : fabOpacity,
        }}
        className="relative z-10 flex items-center justify-center rounded-full bg-slate-900 text-white shadow-lg ring-2 ring-white/80 transition-all active:scale-95 dark:bg-blue-600 dark:ring-slate-900"
      >
        {open ? (
          <span className="text-base font-semibold leading-none">×</span>
        ) : (
          <div style={{ width: `${iconSizePx}px`, height: `${iconSizePx}px` }}>
            <NotepadLogo className="h-full w-full" />
          </div>
        )}
      </button>
    </div>
  );
}
