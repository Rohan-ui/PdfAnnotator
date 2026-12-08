import { NotepadLogo } from '../../components/NotepadLogo';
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

  const iconSizePx = Math.max(14, Math.round(fabSizePx * 0.56));

  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize appearance and floating quick-menu button
            </p>
          </div>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          Back to Library
        </button>
      </div>

      {/* Appearance */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Color Theme
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Currently using {resolvedTheme === 'dark' ? 'Dark' : 'Light'} mode
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Switch to {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      {/* Floating Quick-Menu Button */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Floating Notepad Button
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adjust size and opacity of the bottom-right Notepad button (mobile & desktop)
            </p>
          </div>
          <button
            type="button"
            onClick={resetSettings}
            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
                className="w-full accent-slate-900 dark:accent-blue-500"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Button opacity
                </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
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
                className="w-full accent-slate-900 dark:accent-blue-500"
              />
            </label>
          </div>

          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <span className="mb-2 text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Preview
            </span>
            <div
              style={{
                width: `${fabSizePx}px`,
                height: `${fabSizePx}px`,
                opacity: fabOpacity,
              }}
              className="flex items-center justify-center rounded-full bg-slate-900 text-white shadow-lg ring-2 ring-white/80 dark:bg-blue-600 dark:ring-slate-900"
            >
              <div style={{ width: `${iconSizePx}px`, height: `${iconSizePx}px` }}>
                <NotepadLogo className="h-full w-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

