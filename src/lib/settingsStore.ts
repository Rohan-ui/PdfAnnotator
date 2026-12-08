import { create } from 'zustand';

const SETTINGS_STORAGE_KEY = 'pdf-annotator-settings';

export const DEFAULT_FAB_SIZE_PX = 36;
export const DEFAULT_FAB_OPACITY = 0.8;

interface PersistedSettings {
  fabSizePx: number;
  fabOpacity: number;
}

function loadPersistedSettings(): PersistedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { fabSizePx: DEFAULT_FAB_SIZE_PX, fabOpacity: DEFAULT_FAB_OPACITY };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      fabSizePx: clamp(
        Number(parsed.fabSizePx ?? DEFAULT_FAB_SIZE_PX),
        28,
        56,
      ),
      fabOpacity: clamp(
        Number(parsed.fabOpacity ?? DEFAULT_FAB_OPACITY),
        0.25,
        1,
      ),
    };
  } catch {
    return { fabSizePx: DEFAULT_FAB_SIZE_PX, fabOpacity: DEFAULT_FAB_OPACITY };
  }
}

function savePersistedSettings(settings: PersistedSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

interface SettingsState extends PersistedSettings {
  setFabSizePx: (sizePx: number) => void;
  setFabOpacity: (opacity: number) => void;
  resetSettings: () => void;
}

const initial =
  typeof window !== 'undefined'
    ? loadPersistedSettings()
    : { fabSizePx: DEFAULT_FAB_SIZE_PX, fabOpacity: DEFAULT_FAB_OPACITY };

export const useSettingsStore = create<SettingsState>((set) => ({
  fabSizePx: initial.fabSizePx,
  fabOpacity: initial.fabOpacity,

  setFabSizePx: (sizePx) =>
    set((state) => {
      const fabSizePx = clamp(Math.round(sizePx), 28, 56);
      savePersistedSettings({ fabSizePx, fabOpacity: state.fabOpacity });
      return { fabSizePx };
    }),

  setFabOpacity: (opacity) =>
    set((state) => {
      const fabOpacity = Number(clamp(opacity, 0.25, 1).toFixed(2));
      savePersistedSettings({ fabSizePx: state.fabSizePx, fabOpacity });
      return { fabOpacity };
    }),

  resetSettings: () => {
    const defaults = {
      fabSizePx: DEFAULT_FAB_SIZE_PX,
      fabOpacity: DEFAULT_FAB_OPACITY,
    };
    savePersistedSettings(defaults);
    set(defaults);
  },
}));

