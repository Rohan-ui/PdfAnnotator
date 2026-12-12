import { useMemo } from 'react';
import type {
  DictionaryLookupResult,
  DictionarySense,
  DictionarySource,
} from './types';

interface DictionaryCardProps {
  word: string;
  result: DictionaryLookupResult | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}

const SOURCE_LABELS: Record<DictionarySource, string> = {
  offline: 'Offline',
  cached: 'Cached',
  online: 'Online',
};

export function DictionaryCard({
  word,
  result,
  isLoading,
  error,
  onClose,
}: DictionaryCardProps) {
  const groupedMeanings = useMemo(() => {
    if (!result || result.status !== 'found') {
      return [];
    }
    const groups = new Map<string, DictionarySense[]>();
    for (const sense of result.entry.meanings) {
      const list = groups.get(sense.pos);
      if (list) {
        list.push(sense);
      } else {
        groups.set(sense.pos, [sense]);
      }
    }
    return Array.from(groups.entries());
  }, [result]);

  const entry = result?.status === 'found' ? result.entry : null;

  const handlePlayAudio = () => {
    if (!entry?.audioUrl) {
      return;
    }
    const audio = new Audio(entry.audioUrl);
    void audio.play().catch(() => {});
  };

  return (
    <div
      role="region"
      aria-label={`Definition of ${word}`}
      className="pointer-events-auto mb-2 w-full max-w-[25rem] rounded-2xl border border-[#232831] bg-[#1C2129]/95 p-3.5 text-[#E6E9EE] shadow-2xl backdrop-blur-md sm:w-[min(25rem,calc(100vw-2rem))]"
    >
      <div className="flex items-start justify-between gap-2 border-b border-[#232831] pb-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-sm font-semibold tracking-tight text-[#E6E9EE]">
              {entry?.word ?? word}
            </h3>
            {entry?.phonetic && (
              <span className="text-xs text-[#A9B1BD]">{entry.phonetic}</span>
            )}
            {entry?.audioUrl && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={handlePlayAudio}
                aria-label="Play pronunciation"
                title="Play pronunciation"
                className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-full text-[#A9B1BD] hover:bg-white/10 hover:text-white"
              >
                <svg
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M11 5 6 9H2v6h4l5 4V5Zm4.54 3.46a5 5 0 0 1 0 7.07m2.83-9.9a9 9 0 0 1 0 12.73"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#A9B1BD]">
            {entry?.matchedLemma && (
              <span>base: {entry.matchedLemma}</span>
            )}
            {entry && (
              <span className="rounded-full border border-[#2D3542] bg-[#12161C] px-1.5 py-0.5 text-[10px] font-medium text-[#A9B1BD]">
                {SOURCE_LABELS[entry.source]}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label="Close definition"
          className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-lg p-1 text-[#A9B1BD] hover:bg-white/10 hover:text-[#E6E9EE]"
        >
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="mt-2.5 max-h-[42dvh] space-y-2.5 overflow-y-auto pr-1 text-xs leading-relaxed sm:max-h-56">
        {isLoading && (
          <p className="py-2 text-[#A9B1BD]">Looking up “{word}”…</p>
        )}

        {!isLoading && error && (
          <p className="py-2 text-rose-300">{error}</p>
        )}

        {!isLoading && !error && result?.status === 'not_found' && (
          <p className="py-2 text-[#A9B1BD]">
            No definition found for “{result.word}”.
          </p>
        )}

        {!isLoading && !error && result?.status === 'offline_unavailable' && (
          <p className="py-2 text-[#A9B1BD]">
            “{result.word}” is not in the offline dictionary yet. Connect to the internet or download the offline pack in Settings.
          </p>
        )}

        {!isLoading && !error && groupedMeanings.length > 0 && (
          <div className="space-y-2.5">
            {groupedMeanings.map(([pos, senses]) => (
              <div key={pos} className="space-y-1">
                <p className="text-[11px] font-semibold italic text-[#60A5FA]">
                  {pos}
                </p>
                <ol className="list-decimal space-y-1.5 pl-4 text-[#E6E9EE]">
                  {senses.slice(0, 4).map((sense, index) => (
                    <li key={`${pos}-${index}`} className="space-y-0.5">
                      <p>{sense.def}</p>
                      {sense.ex && (
                        <p className="italic text-[#A9B1BD]">“{sense.ex}”</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

