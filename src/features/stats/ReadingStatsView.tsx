import { useMemo, useState } from 'react';
import clsx from 'clsx';
import type { BookReadingState } from '../../lib/idb';
import {
  computeReadingStats,
  formatReadingDuration,
  formatRelativeTime,
  type ReadingStatsPeriod,
} from '../../lib/readingStats';
import type { DriveFile } from '../drive/types';

interface ReadingStatsViewProps {
  readingStates: Map<string, BookReadingState>;
  allBooks: DriveFile[];
  onOpenBook: (file: DriveFile) => void;
}

const PERIOD_OPTIONS: Array<{ id: ReadingStatsPeriod; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'all', label: 'All time' },
];

export function ReadingStatsView({
  readingStates,
  allBooks,
  onOpenBook,
}: ReadingStatsViewProps) {
  const [period, setPeriod] = useState<ReadingStatsPeriod>('week');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const bookById = useMemo(
    () => new Map(allBooks.map((file) => [file.id, file])),
    [allBooks],
  );

  const summary = useMemo(
    () => computeReadingStats(readingStates, bookById, period),
    [bookById, period, readingStates],
  );

  const allTimeSummary = useMemo(
    () => computeReadingStats(readingStates, bookById, 'all'),
    [bookById, readingStates],
  );

  const maxBucketMs = useMemo(() => {
    let peak = 0;
    for (const bucket of summary.dailyBuckets) {
      if (bucket.readingMs > peak) {
        peak = bucket.readingMs;
      }
    }
    return peak;
  }, [summary.dailyBuckets]);

  const periodSubtitle =
    period === 'day'
      ? 'Today'
      : period === 'week'
        ? 'Last 7 days'
        : period === 'month'
          ? 'Last 30 days'
          : 'Lifetime across all recorded books';

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
            Reading Stats
          </h2>
          <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
            {periodSubtitle}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Reading stats timeframe"
          className="inline-flex flex-wrap rounded-full border border-[#DDD3C0] bg-[#FDFBF7] p-1 dark:border-[#3A3026] dark:bg-[#241E18]"
        >
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPeriod(opt.id);
                  setSelectedDate(null);
                }}
                className={clsx(
                  'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-[#2B2118] text-[#F6F1E8] dark:bg-[#F3ECE2] dark:text-[#1A1612]'
                    : 'text-[#6A5A4B] hover:text-[#2B2118] dark:text-[#B8AA9B] dark:hover:text-[#F3ECE2]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Summary metric cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 sm:p-5 dark:border-[#362D24] dark:bg-[#241E18]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#736355] dark:text-[#B3A496]">
            Time read
          </p>
          <p className="mt-2 font-serif text-2xl font-semibold text-[#2B2118] tabular-nums sm:text-3xl dark:text-[#F3ECE2]">
            {formatReadingDuration(summary.totalReadingMs)}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 sm:p-5 dark:border-[#362D24] dark:bg-[#241E18]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#736355] dark:text-[#B3A496]">
            Pages read
          </p>
          <p className="mt-2 font-serif text-2xl font-semibold text-[#2B2118] tabular-nums sm:text-3xl dark:text-[#F3ECE2]">
            {summary.pagesReadCount.toLocaleString()}
          </p>
        </div>

        <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 sm:p-5 dark:border-[#362D24] dark:bg-[#241E18]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#736355] dark:text-[#B3A496]">
            Books opened
          </p>
          <p className="mt-2 font-serif text-2xl font-semibold text-[#2B2118] tabular-nums sm:text-3xl dark:text-[#F3ECE2]">
            {summary.booksOpenedCount.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Daily breakdown bar chart for Week and Month */}
      {(period === 'week' || period === 'month') &&
        summary.dailyBuckets.length > 0 && (
          <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-4 sm:p-5 dark:border-[#362D24] dark:bg-[#241E18]">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="font-serif text-base font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                Daily activity
              </h3>
              <span className="text-[11px] text-[#736355] tabular-nums dark:text-[#B3A496]">
                {maxBucketMs > 0
                  ? `Peak ${formatReadingDuration(maxBucketMs)}`
                  : 'No activity yet'}
              </span>
            </div>

            <ul
              aria-label={`Daily reading bar chart for ${period === 'week' ? 'last 7 days' : 'last 30 days'}`}
              className={clsx(
                'flex h-36 items-end pt-2',
                period === 'week' ? 'gap-2 sm:gap-3' : 'gap-[2px] sm:gap-1',
              )}
            >
              {summary.dailyBuckets.map((bucket) => {
                const heightPct =
                  maxBucketMs > 0 && bucket.readingMs > 0
                    ? Math.max(8, Math.round((bucket.readingMs / maxBucketMs) * 100))
                    : 0;
                const tooltip = `${bucket.date}: ${formatReadingDuration(bucket.readingMs)}, ${bucket.pagesCount} ${bucket.pagesCount === 1 ? 'page' : 'pages'}`;
                const isSelected = selectedDate === bucket.date;

                return (
                  <li
                    key={bucket.date}
                    className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <button
                      type="button"
                      title={tooltip}
                      aria-label={tooltip}
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedDate((prev) =>
                          prev === bucket.date ? null : bucket.date,
                        )
                      }
                      onFocus={() => setSelectedDate(bucket.date)}
                      className="group flex min-h-0 w-full flex-1 items-end rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B4532A]"
                    >
                      <span
                        style={{
                          height: heightPct > 0 ? `${heightPct}%` : '4px',
                        }}
                        className={clsx(
                          'block w-full rounded-t transition-all',
                          heightPct > 0
                            ? isSelected
                              ? 'bg-[#8D3917] dark:bg-[#E07A4F]'
                              : 'bg-[#B4532A] group-hover:bg-[#994320]'
                            : isSelected
                              ? 'bg-[#CBBFA8] dark:bg-[#5A4C3E]'
                              : 'bg-[#E6DEC8] dark:bg-[#362D24]',
                        )}
                      />
                    </button>
                    {period === 'week' && (
                      <span className="truncate text-[10px] font-medium text-[#736355] dark:text-[#B3A496]">
                        {bucket.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>

            {period === 'month' && (
              <div className="mt-2 flex items-center justify-between text-[10px] font-medium text-[#736355] dark:text-[#B3A496]">
                <span>{summary.dailyBuckets[0]?.date}</span>
                <span>Today</span>
              </div>
            )}

            {(() => {
              const activeBucket = selectedDate
                ? summary.dailyBuckets.find((b) => b.date === selectedDate)
                : null;
              return (
                <p
                  aria-live="polite"
                  className="mt-2.5 text-[11px] text-[#736355] tabular-nums dark:text-[#B3A496]"
                >
                  {activeBucket
                    ? `${activeBucket.date}: ${formatReadingDuration(activeBucket.readingMs)} · ${activeBucket.pagesCount} ${activeBucket.pagesCount === 1 ? 'page' : 'pages'}`
                    : 'Tap or focus a bar to inspect that day'}
                </p>
              );
            })()}
          </div>
        )}

      {/* Legacy lifetime callout when period has no daily entries yet */}
      {period !== 'all' &&
        summary.totalReadingMs === 0 &&
        summary.pagesReadCount === 0 &&
        allTimeSummary.totalReadingMs > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] px-4 py-3 text-xs text-[#5C4D40] dark:border-[#362D24] dark:bg-[#241E18] dark:text-[#C9BBAE]">
            <span>
              You have{' '}
              <strong className="font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                {formatReadingDuration(allTimeSummary.totalReadingMs)}
              </strong>{' '}
              recorded prior to daily tracking. Daily logs start as you read today.
            </span>
            <button
              type="button"
              onClick={() => setPeriod('all')}
              className="rounded-full border border-[#D9CEBC] px-3 py-1 font-medium text-[#2B2118] hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
            >
              View All time
            </button>
          </div>
        )}

      {/* Per-book breakdown */}
      <div className="space-y-3">
        <h3 className="font-serif text-lg font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
          By book
        </h3>

        {summary.bookBreakdown.length === 0 ? (
          <div className="rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] p-8 text-center dark:border-[#362D24] dark:bg-[#241E18]">
            <p className="font-serif text-base font-medium text-[#2B2118] dark:text-[#F3ECE2]">
              No reading recorded for this period yet
            </p>
            <p className="mt-1 text-xs text-[#736355] dark:text-[#B3A496]">
              Open any PDF and read to track daily time and pages.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E6DEC8] overflow-hidden rounded-[14px] border border-[#E6DEC8] bg-[#FDFBF7] dark:divide-[#362D24] dark:border-[#362D24] dark:bg-[#241E18]">
            {summary.bookBreakdown.map((item) => {
              const file = bookById.get(item.fileId);
              return (
                <li
                  key={item.fileId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-serif text-sm font-semibold text-[#2B2118] dark:text-[#F3ECE2]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[#736355] tabular-nums dark:text-[#B3A496]">
                      {formatReadingDuration(item.readingMs)} · {item.pagesCount}{' '}
                      {item.pagesCount === 1 ? 'page' : 'pages'}
                      {item.lastReadAt > 0
                        ? ` · ${formatRelativeTime(item.lastReadAt)}`
                        : ''}
                    </p>
                  </div>

                  {file && (
                    <button
                      type="button"
                      onClick={() => onOpenBook(file)}
                      className="shrink-0 rounded-full border border-[#D9CEBC] px-3.5 py-1 text-xs font-medium text-[#2B2118] transition-colors hover:bg-[#EAE2D3] dark:border-[#3A3026] dark:text-[#F3ECE2] dark:hover:bg-[#312920]"
                    >
                      Open
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

