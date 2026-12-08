import { create } from 'zustand';
import type { UserProfile } from '../../types/collaborator';

/**
 * Restricted Google Drive scope ONLY.
 * Never request drive, drive.readonly, or drive.appdata.
 */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const AUTH_STORAGE_KEY = 'pdf-annotator-auth';

interface PersistedAuth {
  accessToken: string | null;
  expiresAt: number | null;
  user: UserProfile | null;
  wasSignedIn: boolean;
}

function readPersistedAuth(): PersistedAuth {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return { accessToken: null, expiresAt: null, user: null, wasSignedIn: false };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedAuth>;
    const isFresh =
      typeof parsed.accessToken === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now() + 60_000;

    return {
      accessToken: isFresh ? parsed.accessToken! : null,
      expiresAt: isFresh ? parsed.expiresAt! : null,
      user: parsed.user ?? null,
      wasSignedIn: Boolean(parsed.wasSignedIn),
    };
  } catch {
    return { accessToken: null, expiresAt: null, user: null, wasSignedIn: false };
  }
}

function writePersistedAuth(data: PersistedAuth): void {
  try {
    if (!data.wasSignedIn) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage failures in restricted modes.
  }
}

interface AuthState {
  accessToken: string | null;
  expiresAt: number | null;
  user: UserProfile | null;
  wasSignedIn: boolean;
  isRestoring: boolean;
  sessionExpired: boolean;
  authError: string | null;
  setToken: (accessToken: string, expiresInSeconds?: number) => void;
  setUser: (user: UserProfile | null) => void;
  setRestoring: (isRestoring: boolean) => void;
  setAuthError: (message: string | null) => void;
  markSessionExpired: () => void;
  clearAuth: () => void;
}

const initial =
  typeof window !== 'undefined'
    ? readPersistedAuth()
    : { accessToken: null, expiresAt: null, user: null, wasSignedIn: false };

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial.accessToken,
  expiresAt: initial.expiresAt,
  user: initial.user,
  wasSignedIn: initial.wasSignedIn,
  isRestoring: Boolean(initial.wasSignedIn && !initial.accessToken),
  sessionExpired: false,
  authError: null,

  setToken: (accessToken, expiresInSeconds) => {
    const expiresAt = expiresInSeconds
      ? Date.now() + expiresInSeconds * 1000
      : null;
    const next: PersistedAuth = {
      accessToken,
      expiresAt,
      user: get().user,
      wasSignedIn: true,
    };
    writePersistedAuth(next);
    set({
      accessToken,
      expiresAt,
      wasSignedIn: true,
      isRestoring: false,
      sessionExpired: false,
      authError: null,
    });
  },

  setUser: (user) => {
    const state = get();
    writePersistedAuth({
      accessToken: state.accessToken,
      expiresAt: state.expiresAt,
      user,
      wasSignedIn: state.wasSignedIn || Boolean(user),
    });
    set({ user });
  },

  setRestoring: (isRestoring) => set({ isRestoring }),

  setAuthError: (authError) => set({ authError }),

  markSessionExpired: () => {
    const state = get();
    writePersistedAuth({
      accessToken: null,
      expiresAt: null,
      user: state.user,
      wasSignedIn: state.wasSignedIn,
    });
    set({
      accessToken: null,
      expiresAt: null,
      isRestoring: false,
      sessionExpired: true,
    });
  },

  clearAuth: () => {
    writePersistedAuth({
      accessToken: null,
      expiresAt: null,
      user: null,
      wasSignedIn: false,
    });
    set({
      accessToken: null,
      expiresAt: null,
      user: null,
      wasSignedIn: false,
      isRestoring: false,
      sessionExpired: false,
      authError: null,
    });
  },
}));

export function useAuth() {
  return useAuthStore();
}
