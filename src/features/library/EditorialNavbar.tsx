import { useRef, useState, type ChangeEvent } from 'react';
import clsx from 'clsx';
import { NotepadLogo } from '../../components/NotepadLogo';
import type { ResolvedTheme } from '../../lib/theme';
import type { DriveFile } from '../drive/types';
import { LoginButton } from '../auth/LoginButton';

export type LibraryTab = 'library' | 'highlights' | 'collections' | 'stats';

interface EditorialNavbarProps {
  activeSection: LibraryTab | 'settings';
  searchQuery: string;
  isUploading: boolean;
  isSignedIn: boolean;
  resolvedTheme: ResolvedTheme;
  onSelectTab: (tab: LibraryTab) => void;
  onOpenSettings: () => void;
  onSearchChange: (value: string) => void;
  onUploadFiles: (files: File[]) => void;
  onToggleTheme: () => void;
  onFilesLoaded: (files: DriveFile[]) => void;
}

export function EditorialNavbar({
  activeSection,
  searchQuery,
  isUploading,
  isSignedIn,
  resolvedTheme,
  onSelectTab,
  onOpenSettings,
  onSearchChange,
  onUploadFiles,
  onToggleTheme,
  onFilesLoaded,
}: EditorialNavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (files.length > 0) {
      onUploadFiles(files);
    }
  };

  const navItems: Array<{ id: LibraryTab; label: string }> = [
    { id: 'library', label: 'Library' },
    { id: 'highlights', label: 'Highlights' },
    { id: 'collections', label: 'Collections' },
    { id: 'stats', label: 'Stats' },
  ];

  const handleTabClick = (tab: LibraryTab) => {
    setMobileOpen(false);
    onSelectTab(tab);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#E6DEC8] bg-[#F6F1E8]/95 backdrop-blur-sm dark:border-[#362D24] dark:bg-[#1A1612]/95">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => handleTabClick('library')}
            className="flex items-center gap-2.5 text-left text-[#2B2118] focus:outline-none dark:text-[#F3ECE2]"
          >
            <NotepadLogo className="h-6 w-6 shrink-0 text-[#B4532A]" />
            <span className="font-serif text-lg font-semibold tracking-tight">
              PdfAnnotator
            </span>
          </button>

          {isSignedIn && (
            <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
              {navItems.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleTabClick(item.id)}
                    className={clsx(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      isActive
                        ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                        : 'text-[#6A5A4B] hover:bg-[#EAE2D3] hover:text-[#2B2118] dark:text-[#B8AA9B] dark:hover:bg-[#2A221B] dark:hover:text-[#F3ECE2]',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {isSignedIn && (
            <div className="relative hidden sm:block">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#857566] dark:text-[#9E8F80]"
              >
                <circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" strokeWidth="1.6" />
                <path
                  d="m13 13 4 4"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search books & notes"
                aria-label="Search books and notes"
                className="w-48 rounded-full border border-[#DDD3C0] bg-[#FDFBF7] py-1.5 pr-3.5 pl-9 text-xs text-[#2B2118] placeholder-[#8C7C6D] focus:border-[#B4532A] focus:outline-none lg:w-64 dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:placeholder-[#8E7F70]"
              />
            </div>
          )}

          {isSignedIn && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className={clsx(
                'rounded-full bg-[#B4532A] px-4 py-1.5 text-xs font-semibold text-white transition-colors',
                isUploading
                  ? 'cursor-not-allowed opacity-60'
                  : 'hover:bg-[#994320]',
              )}
            >
              {isUploading ? 'Uploading…' : 'Upload PDF'}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
            title={resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
            className="hidden h-8 w-8 items-center justify-center rounded-full border border-[#D9CEBC] bg-[#FDFBF7] text-xs text-[#2B2118] transition-colors hover:bg-[#EAE2D3] md:inline-flex dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
          >
            {resolvedTheme === 'dark' ? '☀' : '☾'}
          </button>

          {isSignedIn && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenSettings();
              }}
              aria-label="Settings"
              title="Settings"
              className={clsx(
                'hidden h-8 w-8 items-center justify-center rounded-full border transition-colors md:inline-flex',
                activeSection === 'settings'
                  ? 'border-[#2B2118] bg-[#2B2118] text-[#F6F1E8] dark:border-[#F3ECE2] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                  : 'border-[#D9CEBC] bg-[#FDFBF7] text-[#2B2118] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]',
              )}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                className="h-4 w-4"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.2 12.2a1.3 1.3 0 0 0 .26 1.43l.05.05a1.58 1.58 0 1 1-2.23 2.23l-.05-.05a1.3 1.3 0 0 0-1.43-.26 1.3 1.3 0 0 0-.79 1.19v.14a1.58 1.58 0 1 1-3.16 0v-.07a1.3 1.3 0 0 0-.85-1.19 1.3 1.3 0 0 0-1.43.26l-.05.05a1.58 1.58 0 1 1-2.23-2.23l.05-.05a1.3 1.3 0 0 0 .26-1.43 1.3 1.3 0 0 0-1.19-.79h-.14a1.58 1.58 0 1 1 0-3.16h.07a1.3 1.3 0 0 0 1.19-.85 1.3 1.3 0 0 0-.26-1.43l-.05-.05a1.58 1.58 0 1 1 2.23-2.23l.05.05a1.3 1.3 0 0 0 1.43.26h.06a1.3 1.3 0 0 0 .79-1.19v-.14a1.58 1.58 0 1 1 3.16 0v.07a1.3 1.3 0 0 0 .79 1.19 1.3 1.3 0 0 0 1.43-.26l.05-.05a1.58 1.58 0 1 1 2.23 2.23l-.05.05a1.3 1.3 0 0 0-.26 1.43v.06a1.3 1.3 0 0 0 1.19.79h.14a1.58 1.58 0 1 1 0 3.16h-.07a1.3 1.3 0 0 0-1.19.79Z"
                />
              </svg>
            </button>
          )}

          <div className="hidden md:block">
            <LoginButton onFilesLoaded={onFilesLoaded} />
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#D9CEBC] bg-[#FDFBF7] text-[#2B2118] md:hidden dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="h-4 w-4"
            >
              {mobileOpen ? (
                <path strokeLinecap="round" d="M5 5l10 10M15 5 5 15" />
              ) : (
                <path strokeLinecap="round" d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#E6DEC8] bg-[#FDFBF7] px-4 py-3 md:hidden dark:border-[#362D24] dark:bg-[#211B16]">
          <div className="space-y-3">
            {isSignedIn && (
              <>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search books & notes"
                  aria-label="Search books and notes"
                  className="w-full rounded-full border border-[#DDD3C0] bg-[#F6F1E8] px-4 py-2 text-xs text-[#2B2118] placeholder-[#8C7C6D] focus:border-[#B4532A] focus:outline-none dark:border-[#3A3026] dark:bg-[#1A1612] dark:text-[#F3ECE2]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {navItems.map((item) => {
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTabClick(item.id)}
                        className={clsx(
                          'rounded-full px-3.5 py-1.5 text-xs font-medium',
                          isActive
                            ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                            : 'border border-[#D9CEBC] text-[#5C4D40] dark:border-[#3A3026] dark:text-[#C9BBAE]',
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onOpenSettings();
                    }}
                    className={clsx(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium',
                      activeSection === 'settings'
                        ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                        : 'border border-[#D9CEBC] text-[#5C4D40] dark:border-[#3A3026] dark:text-[#C9BBAE]',
                    )}
                  >
                    Settings
                  </button>
                </div>
              </>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-[#E6DEC8] pt-2.5 dark:border-[#362D24]">
              <button
                type="button"
                onClick={onToggleTheme}
                className="rounded-full border border-[#D9CEBC] px-3 py-1.5 text-xs font-medium text-[#2B2118] dark:border-[#3A3026] dark:text-[#F3ECE2]"
              >
                {resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
              </button>
              <LoginButton onFilesLoaded={onFilesLoaded} />
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

