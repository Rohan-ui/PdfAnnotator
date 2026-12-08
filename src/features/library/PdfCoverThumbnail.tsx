import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { getOrGeneratePdfCover } from '../../lib/pdfCover';
import type { DriveFile } from '../drive/types';

interface PdfCoverThumbnailProps {
  accessToken: string;
  file: DriveFile;
  className?: string;
  compact?: boolean;
}

export function PdfCoverThumbnail({
  accessToken,
  file,
  className,
  compact = false,
}: PdfCoverThumbnailProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) {
      return;
    }
    let cancelled = false;
    void getOrGeneratePdfCover({ accessToken, file }).then((url) => {
      if (!cancelled && url) {
        setCoverUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [accessToken, file, isVisible]);

  return (
    <div
      ref={hostRef}
      className={clsx(
        'relative overflow-hidden bg-black/[0.04] dark:bg-white/[0.06]',
        className,
      )}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={`${file.name} cover`}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center">
          <span
            className={clsx(
              'font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500',
              compact ? 'text-[9px]' : 'text-xs',
            )}
          >
            PDF
          </span>
          {!compact && (
            <span className="mt-1 line-clamp-2 text-[10px] text-slate-400 dark:text-slate-500">
              {file.name}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

