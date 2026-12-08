import { useCallback, useEffect, useState } from 'react';

export type AppRoute =
  | { name: 'library'; folderId: string | null }
  | { name: 'reader'; fileId: string; view: 'page' | 'reflow' }
  | { name: 'settings' };

export function parseLocationToRoute(
  pathname = window.location.pathname,
  search = window.location.search,
): AppRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const view = params.get('view') === 'reflow' ? 'reflow' : 'page';

  if (cleanPath === '/settings') {
    return { name: 'settings' };
  }

  if (cleanPath.startsWith('/reader/')) {
    const fileId = decodeURIComponent(cleanPath.slice('/reader/'.length));
    if (fileId) {
      return { name: 'reader', fileId, view };
    }
  }

  if (cleanPath.startsWith('/library/folder/')) {
    const folderId = decodeURIComponent(
      cleanPath.slice('/library/folder/'.length),
    );
    return { name: 'library', folderId: folderId || null };
  }

  return { name: 'library', folderId: null };
}

export function routeToUrl(route: AppRoute): string {
  switch (route.name) {
    case 'library':
      return route.folderId
        ? `/library/folder/${encodeURIComponent(route.folderId)}`
        : '/library';
    case 'reader': {
      const qs = route.view === 'reflow' ? '?view=reflow' : '';
      return `/reader/${encodeURIComponent(route.fileId)}${qs}`;
    }
    case 'settings':
      return '/settings';
  }
}

export function useAppRouter() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined'
      ? parseLocationToRoute()
      : { name: 'library', folderId: null },
  );

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseLocationToRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute, replace = false) => {
    const targetUrl = routeToUrl(nextRoute);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== targetUrl) {
      if (replace) {
        window.history.replaceState(null, '', targetUrl);
      } else {
        window.history.pushState(null, '', targetUrl);
      }
    }
    setRoute(nextRoute);
  }, []);

  return { route, navigate };
}

