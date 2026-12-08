import { useEffect, useRef, type ReactNode } from 'react';
import {
  GoogleOAuthProvider,
  useGoogleLogin,
  useGoogleOAuth,
} from '@react-oauth/google';
import { getAboutUser } from '../drive/driveClient';
import { DRIVE_FILE_SCOPE, useAuthStore } from './useAuth';

export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';

interface AuthProviderProps {
  children: ReactNode;
}

function SilentRefreshManager() {
  const { scriptLoadedSuccessfully } = useGoogleOAuth();
  const {
    accessToken,
    expiresAt,
    user,
    wasSignedIn,
    sessionExpired,
    setToken,
    setUser,
    setRestoring,
    markSessionExpired,
  } = useAuthStore();
  const attemptedBootRefreshRef = useRef(false);

  const silentLogin = useGoogleLogin({
    flow: 'implicit',
    scope: DRIVE_FILE_SCOPE,
    prompt: 'none',
    hint: user?.email,
    onSuccess: async (tokenResponse) => {
      setToken(tokenResponse.access_token, tokenResponse.expires_in);
      if (!useAuthStore.getState().user) {
        try {
          const aboutUser = await getAboutUser(tokenResponse.access_token);
          setUser(aboutUser);
        } catch {
          // Ignore user fetch failure if token already works.
        }
      }
    },
    onError: () => {
      markSessionExpired();
    },
    onNonOAuthError: () => {
      markSessionExpired();
    },
  });

  // Automatically restore expired session silently on reload if user previously signed in.
  useEffect(() => {
    if (
      !scriptLoadedSuccessfully ||
      !GOOGLE_CLIENT_ID ||
      !wasSignedIn ||
      accessToken ||
      sessionExpired ||
      attemptedBootRefreshRef.current
    ) {
      return;
    }
    attemptedBootRefreshRef.current = true;
    setRestoring(true);
    silentLogin();
  }, [
    accessToken,
    scriptLoadedSuccessfully,
    sessionExpired,
    setRestoring,
    silentLogin,
    wasSignedIn,
  ]);

  // Proactive silent refresh 3 minutes before the ~1h access token expires.
  useEffect(() => {
    if (!scriptLoadedSuccessfully || !accessToken || !expiresAt || !GOOGLE_CLIENT_ID) {
      return;
    }
    const refreshInMs = Math.max(5_000, expiresAt - Date.now() - 3 * 60 * 1000);
    const timer = setTimeout(() => {
      silentLogin();
    }, refreshInMs);

    return () => clearTimeout(timer);
  }, [accessToken, expiresAt, scriptLoadedSuccessfully, silentLogin]);

  return null;
}

export function AuthProvider({ children }: AuthProviderProps) {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID || 'unconfigured-client-id'}>
      <SilentRefreshManager />
      {children}
    </GoogleOAuthProvider>
  );
}
