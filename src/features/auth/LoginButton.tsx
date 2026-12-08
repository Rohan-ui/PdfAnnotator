import { useState } from 'react';
import { googleLogout, useGoogleLogin } from '@react-oauth/google';
import clsx from 'clsx';
import { getAboutUser, listFiles } from '../drive/driveClient';
import type { DriveFile } from '../drive/types';
import { GOOGLE_CLIENT_ID } from './AuthProvider';
import { DRIVE_FILE_SCOPE, useAuth } from './useAuth';

interface LoginButtonProps {
  onFilesLoaded?: (files: DriveFile[]) => void;
  label?: string;
}

export function LoginButton({ onFilesLoaded, label }: LoginButtonProps) {
  const {
    accessToken,
    user,
    sessionExpired,
    setToken,
    setUser,
    setAuthError,
    clearAuth,
  } = useAuth();
  const [isVerifying, setIsVerifying] = useState(false);

  const login = useGoogleLogin({
    flow: 'implicit',
    scope: DRIVE_FILE_SCOPE,
    onSuccess: async (tokenResponse) => {
      setIsVerifying(true);
      setAuthError(null);
      try {
        // Immediately verify token works with Drive files.list + resolve user identity.
        const [aboutUser, list] = await Promise.all([
          getAboutUser(tokenResponse.access_token),
          listFiles(tokenResponse.access_token),
        ]);
        setToken(tokenResponse.access_token, tokenResponse.expires_in);
        setUser(aboutUser);
        onFilesLoaded?.(list.files);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to verify Google Drive access';
        clearAuth();
        setAuthError(message);
      } finally {
        setIsVerifying(false);
      }
    },
    onError: (errorResponse) => {
      setAuthError(
        errorResponse.error_description ??
          errorResponse.error ??
          'Google sign-in failed',
      );
    },
  });

  const handleLogout = () => {
    googleLogout();
    clearAuth();
    onFilesLoaded?.([]);
  };

  if (accessToken && !sessionExpired) {
    return (
      <div className="flex items-center gap-2">
        {user && (
          <span className="hidden max-w-[180px] truncate text-xs text-slate-600 sm:inline dark:text-slate-300">
            {user.email}
          </span>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          Sign out
        </button>
      </div>
    );
  }

  const isMissingClientId = !GOOGLE_CLIENT_ID;
  const buttonLabel = isVerifying
    ? 'Connecting to Drive…'
    : sessionExpired
      ? 'Session expired — click to continue'
      : label ?? 'Sign in with Google Drive';

  return (
    <button
      type="button"
      disabled={isMissingClientId || isVerifying}
      onClick={() => login()}
      className={clsx(
        'rounded-md px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors sm:text-sm',
        isMissingClientId || isVerifying
          ? 'cursor-not-allowed bg-slate-400'
          : sessionExpired
            ? 'bg-amber-600 hover:bg-amber-700'
            : 'bg-blue-600 hover:bg-blue-700',
      )}
    >
      {buttonLabel}
    </button>
  );
}
