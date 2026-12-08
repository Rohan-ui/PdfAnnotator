import { NotepadLogo } from './NotepadLogo';

interface LoadingScreenProps {
  message?: string;
  submessage?: string;
  overlay?: boolean;
}

export function LoadingScreen({
  message = 'Loading…',
  submessage,
  overlay = false,
}: LoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        overlay
          ? 'fixed inset-0 z-[70] flex flex-col items-center justify-center bg-slate-50/90 backdrop-blur-sm dark:bg-slate-950/90'
          : 'flex min-h-[55vh] flex-col items-center justify-center p-6'
      }
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <NotepadLogo className="h-9 w-9 animate-pulse" />
      </div>
      <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
        {message}
      </p>
      {submessage && (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {submessage}
        </p>
      )}
    </div>
  );
}

