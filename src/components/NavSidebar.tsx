import { useEffect, useMemo } from 'react';
import clsx from 'clsx';
import { ANNOTATIONS_SUBFOLDER } from '../features/annotations/sidecar';
import { FOLDER_MIME_TYPE } from '../features/drive/folders';
import type { DriveFile } from '../features/drive/types';
import { routeToUrl, type AppRoute } from '../lib/router';
import type { ResolvedTheme } from '../lib/theme';
import { NotepadLogo } from './NotepadLogo';

interface NavSidebarProps {
  isOpen: boolean;
  route: AppRoute;
  activeFile: DriveFile | null;
  ownedFiles: DriveFile[];
  sharedFilesCount: number;
  resolvedTheme: ResolvedTheme;
  onNavigate: (route: AppRoute) => void;
  onToggleTheme: () => void;
  onCloseMobile: () => void;
}

export function NavSidebar({
  isOpen,
  route,
  activeFile,
  ownedFiles,
  sharedFilesCount,
  resolvedTheme,
  onNavigate,
  onToggleTheme,
  onCloseMobile,
}: NavSidebarProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && window.innerWidth < 768) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCloseMobile]);

  const folders = useMemo(
    () =>
      ownedFiles.filter(
        (file) =>
          file.mimeType === FOLDER_MIME_TYPE &&
          !file.shared &&
          file.name !== ANNOTATIONS_SUBFOLDER &&
          !/^[a-zA-Z0-9_-]{20,}$/.test(file.name),
      ),
    [ownedFiles],
  );

  const go = (nextRoute: AppRoute) => {
    onNavigate(nextRoute);
    if (window.innerWidth < 768) {
      onCloseMobile();
    }
  };

  if (!isOpen) {
    return null;
  }

  const content = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div className="space-y-5 overflow-y-auto p-3">
        <div className="flex items-center justify-between md:hidden">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <NotepadLogo className="h-5 w-5" />
            <span className="text-sm font-semibold">Navigation</span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            Close
          </button>
        </div>

        <nav aria-label="Sidebar navigation" className="space-y-1 text-xs">
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Workspace
          </p>

          <a
            href={routeToUrl({ name: 'library', folderId: null })}
            onClick={(e) => {
              e.preventDefault();
              go({ name: 'library', folderId: null });
            }}
            className={clsx(
              'flex items-center justify-between rounded-md px-2.5 py-2 font-medium transition-colors',
              route.name === 'library' && !route.folderId
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
            )}
          >
            <span>📚 All Library</span>
            {sharedFilesCount > 0 && (
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                +{sharedFilesCount}
              </span>
            )}
          </a>

          {activeFile && (
            <a
              href={routeToUrl({
                name: 'reader',
                fileId: activeFile.id,
                view: route.name === 'reader' ? route.view : 'page',
              })}
              onClick={(e) => {
                e.preventDefault();
                go({
                  name: 'reader',
                  fileId: activeFile.id,
                  view: route.name === 'reader' ? route.view : 'page',
                });
              }}
              className={clsx(
                'flex items-center gap-2 rounded-md px-2.5 py-2 font-medium transition-colors',
                route.name === 'reader'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
              )}
            >
              <span aria-hidden="true">📄</span>
              <span className="truncate">{activeFile.name}</span>
            </a>
          )}

          <a
            href={routeToUrl({ name: 'settings' })}
            onClick={(e) => {
              e.preventDefault();
              go({ name: 'settings' });
            }}
            className={clsx(
              'flex items-center gap-2 rounded-md px-2.5 py-2 font-medium transition-colors',
              route.name === 'settings'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
            )}
          >
            <span aria-hidden="true">⚙️</span>
            <span>Settings</span>
          </a>
        </nav>

        <div>
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Folders ({folders.length})
          </p>
          {folders.length === 0 ? (
            <p className="px-2 text-[11px] text-slate-400 dark:text-slate-500">
              No folders yet
            </p>
          ) : (
            <ul className="space-y-1 text-xs">
              {folders.map((folder) => {
                const isActive =
                  route.name === 'library' && route.folderId === folder.id;
                const url = routeToUrl({ name: 'library', folderId: folder.id });
                return (
                  <li key={folder.id}>
                    <a
                      href={url}
                      onClick={(e) => {
                        e.preventDefault();
                        go({ name: 'library', folderId: folder.id });
                      }}
                      className={clsx(
                        'flex items-center gap-2 rounded-md px-2.5 py-1.5 font-medium transition-colors',
                        isActive
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      <span aria-hidden="true">📁</span>
                      <span className="truncate">{folder.name}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <span>{resolvedTheme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
          <span aria-hidden="true">{resolvedTheme === 'dark' ? '🌙' : '☀️'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile slide-over drawer */}
      <div className="fixed inset-0 z-40 flex md:hidden">
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
          onClick={onCloseMobile}
        />
        <aside
          aria-label="Navigation drawer"
          className="relative z-10 h-full w-64 border-r border-slate-200 shadow-2xl dark:border-slate-800"
        >
          {content}
        </aside>
      </div>

      {/* Desktop persistent collapsible drawer sidebar */}
      <aside
        aria-label="Navigation sidebar"
        className="hidden w-64 shrink-0 border-r border-slate-200 md:block dark:border-slate-800"
      >
        <div className="sticky top-[57px] h-[calc(100vh-57px)]">{content}</div>
      </aside>
    </>
  );
}

