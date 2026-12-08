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
          <span className="hidden max-w-[160px] truncate text-xs text-[#736355] xl:inline dark:text-[#B3A496]">
            {user.email}
          </span>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-full border border-[#D9CEBC] bg-white px-3.5 py-1.5 text-xs font-medium text-[#2B2118] transition-colors hover:bg-[#EFE8DA] dark:border-[#3A3026] dark:bg-[#241E18] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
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
      ? 'Continue session'
      : label ?? 'Sign in with Google Drive';

  return (
    <button
      type="button"
      disabled={isMissingClientId || isVerifying}
      onClick={() => login()}
      className={clsx(
        'rounded-full px-4 py-2 text-xs font-medium text-[#F6F1E8] transition-colors sm:text-sm',
        isMissingClientId || isVerifying
          ? 'cursor-not-allowed bg-[#A99D8E]'
          : sessionExpired
            ? 'bg-[#B4532A] hover:bg-[#994320]'
            : 'bg-[#2B2118] hover:bg-[#3F3124] dark:bg-[#F3ECE2] dark:text-[#1A1612] dark:hover:bg-[#E2D8C8]',
      )}
    >
      {buttonLabel}
    </button>
  );
}
