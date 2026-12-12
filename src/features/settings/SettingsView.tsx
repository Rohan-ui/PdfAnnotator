import { useEffect, useState } from 'react';
import { NotepadLogo } from '../../components/NotepadLogo';
import {
  clearOfflineDictionaryData,
  downloadOfflineDictionary,
  getOfflineDictionaryStatus,
} from '../dictionary/dictionaryService';
import type { DictionaryPackStatus } from '../dictionary/types';
import { useSettingsStore } from '../../lib/settingsStore';
import type { ResolvedTheme } from '../../lib/theme';

interface SettingsViewProps {
  resolvedTheme: ResolvedTheme;
  onToggleTheme: () => void;
  onBackToLibrary: () => void;
}

export function SettingsView({
  resolvedTheme,
  onToggleTheme,
  onBackToLibrary,
}: SettingsViewProps) {
  const { fabSizePx, fabOpacity, setFabSizePx, setFabOpacity, resetSettings } =
    useSettingsStore();
  const [dictStatus, setDictStatus] = useState<DictionaryPackStatus | null>(null);
  const [dictBusy, setDictBusy] = useState(false);
  const [dictError, setDictError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getOfflineDictionaryStatus()
      .then((status) => {
        if (active) {
          setDictStatus(status);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadDictionary = () => {
    setDictBusy(true);
    setDictError(null);
    void downloadOfflineDictionary()
      .then((status) => {
        setDictStatus(status);
      })
      .catch((err) => {
        setDictError(
          err instanceof Error
            ? err.message
            : 'Failed to download offline dictionary.',
        );
      })
      .finally(() => {
        setDictBusy(false);
      });
  };

  const handleClearDictionary = () => {
    setDictBusy(true);
    setDictError(null);
    void clearOfflineDictionaryData()
      .then(() => getOfflineDictionaryStatus())
      .then((status) => {
        setDictStatus(status);
      })
      .catch((err) => {
        setDictError(
          err instanceof Error
            ? err.message
            : 'Failed to clear dictionary cache.',
        );
      })
      .finally(() => {
        setDictBusy(false);
      });
  };

  const iconSizePx = Math.max(14, Math.round(fabSizePx * 0.56));

  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
            Settings
          </h2>
          <p className="text-xs text-[#736355] dark:text-[#B3A496]">
            Customize appearance and quick-menu preferences
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="rounded-full border border-[#D9CEBC] bg-[#FDFBF7] px-3.5 py-1.5 text-xs font-medium text-[#2B2118] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
        >
          Back to Library
        </button>
      </div>

      {/* Appearance */}
      <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 dark:border-[#362D24] dark:bg-[#241E18]">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
              Color Theme
            </h3>
            <p className="text-xs text-[#736355] dark:text-[#B3A496]">
              Currently using {resolvedTheme === 'dark' ? 'Dark' : 'Light'} mode
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-full bg-[#2B2118] px-4 py-1.5 text-xs font-medium text-[#F6F1E8] hover:bg-[#3F3124] dark:bg-[#F3ECE2] dark:text-[#1A1612] dark:hover:bg-[#E2D8C8]"
          >
            Switch to {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      {/* Floating Quick-Menu Button */}
      <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 dark:border-[#362D24] dark:bg-[#241E18]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E6DEC8] pb-3 dark:border-[#362D24]">
          <div>
            <h3 className="text-sm font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
              Floating Notepad Button
            </h3>
            <p className="text-xs text-[#736355] dark:text-[#B3A496]">
              Adjust size and opacity preferences
            </p>
          </div>
          <button
            type="button"
            onClick={resetSettings}
            className="rounded-full border border-[#D9CEBC] px-3 py-1 text-xs font-medium text-[#5C4D40] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#312920]"
          >
            Reset
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-[1fr_140px]">
          <div className="space-y-4">
            <label className="block space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Button size
                </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  {fabSizePx}px
                </span>
              </div>
              <input
                type="range"
                min={28}
                max={56}
                step={2}
                value={fabSizePx}
                onChange={(e) => setFabSizePx(Number(e.target.value))}
                className="w-full accent-[#B4532A]"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#2B2118] dark:text-[#F3ECE2]">
                  Button opacity
                </span>
                <span className="tabular-nums text-[#736355] dark:text-[#B3A496]">
                  {Math.round(fabOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.05}
                value={fabOpacity}
                onChange={(e) => setFabOpacity(Number(e.target.value))}
                className="w-full accent-[#B4532A]"
              />
            </label>
          </div>

          <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#D9CEBC] bg-[#F6F1E8] p-4 dark:border-[#362D24] dark:bg-[#1A1612]">
            <span className="mb-2 text-[10px] font-medium uppercase tracking-wide text-[#736355] dark:text-[#B3A496]">
              Preview
            </span>
            <div
              style={{
                width: `${fabSizePx}px`,
                height: `${fabSizePx}px`,
                opacity: fabOpacity,
              }}
              className="flex items-center justify-center rounded-full bg-[#B4532A] text-white shadow-lg ring-2 ring-white/80 dark:ring-[#1A1612]"
            >
              <div style={{ width: `${iconSizePx}px`, height: `${iconSizePx}px` }}>
                <NotepadLogo className="h-full w-full" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Offline Dictionary */}
      <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 dark:border-[#362D24] dark:bg-[#241E18]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
              Offline Dictionary
            </h3>
            <p className="text-xs text-[#736355] dark:text-[#B3A496]">
              {dictStatus === null
                ? 'Checking local dictionary cache…'
                : dictStatus.downloaded
                  ? `Ready · ${dictStatus.wordCount.toLocaleString()} words stored locally`
                  : 'Not downloaded yet · downloads ~3 MB once on first Define'}
            </p>
            {dictError && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {dictError}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {dictStatus?.downloaded && (
              <button
                type="button"
                disabled={dictBusy}
                onClick={handleClearDictionary}
                className="rounded-full border border-[#D9CEBC] px-3 py-1.5 text-xs font-medium text-[#5C4D40] hover:bg-[#EAE2D3] disabled:opacity-50 dark:border-[#3A3026] dark:text-[#C9BBAE] dark:hover:bg-[#312920]"
              >
                Clear Cache
              </button>
            )}
            <button
              type="button"
              disabled={dictBusy}
              onClick={handleDownloadDictionary}
              className="rounded-full bg-[#2B2118] px-4 py-1.5 text-xs font-medium text-[#F6F1E8] hover:bg-[#3F3124] disabled:opacity-50 dark:bg-[#F3ECE2] dark:text-[#1A1612] dark:hover:bg-[#E2D8C8]"
            >
              {dictBusy
                ? 'Working…'
                : dictStatus?.downloaded
                  ? 'Redownload'
                  : 'Download Offline Pack'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

