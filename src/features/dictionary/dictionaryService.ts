import {
  clearCachedDictionaryEntries,
  clearDictionaryPack,
  getCachedDictionaryEntry,
  getDictionaryPack,
  putCachedDictionaryEntry,
  putDictionaryPack,
} from '../../lib/idb.ts';
import {
  generateLemmaCandidates,
  normalizeLookupWord,
} from './lemmatizer.ts';
import type {
  DictionaryEntry,
  DictionaryLookupResult,
  DictionaryPackStatus,
  DictionarySense,
  WordNetPack,
} from './types.ts';

export interface DictionaryServiceDeps {
  getCachedEntry: (word: string) => Promise<DictionaryEntry | undefined>;
  putCachedEntry: (entry: DictionaryEntry) => Promise<void>;
  getOfflinePack: () => Promise<WordNetPack | undefined>;
  fetchOnline: (word: string) => Promise<DictionaryEntry | null>;
  isOnline: () => boolean;
}

interface RawPackPayload {
  version?: number;
  entries: WordNetPack['entries'];
  exceptions: WordNetPack['exceptions'];
}

let inMemoryPack: WordNetPack | null = null;
let packLoadPromise: Promise<WordNetPack | undefined> | null = null;

function getBaseUrl(): string {
  const raw = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function normalizeAudioUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') {
    return undefined;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  return trimmed;
}

/**
 * Parse a Free Dictionary API (`dictionaryapi.dev`) JSON payload into a normalized entry.
 */
export function parseFreeDictionaryResponse(
  json: unknown,
  requestedWord: string,
): DictionaryEntry | null {
  if (!Array.isArray(json) || json.length === 0) {
    return null;
  }

  const first = json[0] as Record<string, unknown> | null;
  if (!first || typeof first !== 'object') {
    return null;
  }

  let phonetic =
    typeof first.phonetic === 'string' && first.phonetic.trim()
      ? first.phonetic.trim()
      : undefined;
  let audioUrl: string | undefined;

  if (Array.isArray(first.phonetics)) {
    for (const item of first.phonetics) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const p = item as Record<string, unknown>;
      if (!phonetic && typeof p.text === 'string' && p.text.trim()) {
        phonetic = p.text.trim();
      }
      if (!audioUrl) {
        audioUrl = normalizeAudioUrl(p.audio);
      }
    }
  }

  const meanings: DictionarySense[] = [];
  if (Array.isArray(first.meanings)) {
    for (const rawMeaning of first.meanings) {
      if (!rawMeaning || typeof rawMeaning !== 'object') {
        continue;
      }
      const meaning = rawMeaning as Record<string, unknown>;
      const pos =
        typeof meaning.partOfSpeech === 'string' && meaning.partOfSpeech.trim()
          ? meaning.partOfSpeech.trim()
          : 'word';
      if (!Array.isArray(meaning.definitions)) {
        continue;
      }
      for (const rawDef of meaning.definitions) {
        if (!rawDef || typeof rawDef !== 'object') {
          continue;
        }
        const defObj = rawDef as Record<string, unknown>;
        const def =
          typeof defObj.definition === 'string' ? defObj.definition.trim() : '';
        if (!def) {
          continue;
        }
        const ex =
          typeof defObj.example === 'string' && defObj.example.trim()
            ? defObj.example.trim()
            : undefined;
        const synonyms = Array.isArray(defObj.synonyms)
          ? defObj.synonyms.filter(
              (s): s is string => typeof s === 'string' && s.trim().length > 0,
            )
          : undefined;

        meanings.push({
          pos,
          def,
          ...(ex ? { ex } : {}),
          ...(synonyms && synonyms.length > 0 ? { synonyms: synonyms.slice(0, 5) } : {}),
        });
      }
    }
  }

  if (meanings.length === 0) {
    return null;
  }

  return {
    word: requestedWord,
    ...(phonetic ? { phonetic } : {}),
    ...(audioUrl ? { audioUrl } : {}),
    meanings,
    source: 'online',
  };
}

async function fetchAndStoreOfflinePack(): Promise<WordNetPack> {
  if (!('DecompressionStream' in globalThis)) {
    throw new Error('Browser does not support DecompressionStream for offline dictionary');
  }

  const url = `${getBaseUrl()}dictionary/wordnet-en.json.gz`;
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to fetch offline dictionary (${response.status})`);
  }

  const decompressedStream = response.body.pipeThrough(
    new DecompressionStream('gzip'),
  );
  const raw = (await new Response(decompressedStream).json()) as RawPackPayload;
  if (!raw || typeof raw !== 'object' || !raw.entries) {
    throw new Error('Invalid offline dictionary payload');
  }

  const pack: WordNetPack = {
    id: 'wordnet-en',
    version: raw.version ?? 1,
    entries: raw.entries,
    exceptions: raw.exceptions ?? {},
    downloadedAt: Date.now(),
  };

  await putDictionaryPack(pack);
  inMemoryPack = pack;
  return pack;
}

async function ensureOfflinePackLoaded(): Promise<WordNetPack | undefined> {
  if (inMemoryPack) {
    return inMemoryPack;
  }
  if (!packLoadPromise) {
    packLoadPromise = (async () => {
      const existing = await getDictionaryPack();
      if (existing) {
        inMemoryPack = existing;
        return existing;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return undefined;
      }
      return fetchAndStoreOfflinePack();
    })().finally(() => {
      packLoadPromise = null;
    });
  }
  return packLoadPromise;
}

async function fetchOnlineWord(word: string): Promise<DictionaryEntry | null> {
  const endpoint = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
  const res = await fetch(endpoint);
  if (!res.ok) {
    return null;
  }
  const json = (await res.json()) as unknown;
  return parseFreeDictionaryResponse(json, word);
}

function lookupInWordNetPack(
  word: string,
  pack: WordNetPack,
): DictionaryEntry | null {
  const candidates = generateLemmaCandidates(word, pack.exceptions ?? {});
  for (const candidate of candidates) {
    if (!Object.hasOwn(pack.entries, candidate)) {
      continue;
    }
    const senses = pack.entries[candidate];
    if (!Array.isArray(senses) || senses.length === 0) {
      continue;
    }
    return {
      word,
      ...(candidate !== word ? { matchedLemma: candidate } : {}),
      meanings: senses.map((s) => ({
        pos: s.pos,
        def: s.def,
        ...(s.ex ? { ex: s.ex } : {}),
      })),
      source: 'offline',
    };
  }
  return null;
}

/**
 * Pure hybrid lookup orchestrator for unit tests and browser execution.
 */
export async function lookupWordWithDeps(
  rawText: string,
  deps: DictionaryServiceDeps,
): Promise<DictionaryLookupResult> {
  const normalized = normalizeLookupWord(rawText);
  if (!normalized) {
    return { status: 'not_found', word: rawText.trim() };
  }

  // 1. Check cached online entries in IndexedDB.
  try {
    const cached = await deps.getCachedEntry(normalized);
    if (cached && cached.meanings.length > 0) {
      return {
        status: 'found',
        entry: { ...cached, source: 'cached' },
      };
    }
  } catch {
    // Continue to offline pack on cache read error.
  }

  // 2. Check offline WordNet pack (including irregular + regular lemmatization).
  try {
    const pack = await deps.getOfflinePack();
    if (pack) {
      const offlineEntry = lookupInWordNetPack(normalized, pack);
      if (offlineEntry) {
        return { status: 'found', entry: offlineEntry };
      }
    }
  } catch {
    // Continue to online fallback if pack load fails while online.
  }

  // 3. Fall back to online API when connected, and cache hits.
  if (!deps.isOnline()) {
    return { status: 'offline_unavailable', word: normalized };
  }

  try {
    const onlineEntry = await deps.fetchOnline(normalized);
    if (onlineEntry) {
      const toCache: DictionaryEntry = {
        ...onlineEntry,
        word: normalized,
        cachedAt: Date.now(),
      };
      await deps.putCachedEntry(toCache).catch(() => {});
      return { status: 'found', entry: toCache };
    }
  } catch {
    // Treat network/API failures as not found when online.
  }

  return { status: 'not_found', word: normalized };
}

export async function lookupWord(
  rawText: string,
): Promise<DictionaryLookupResult> {
  return lookupWordWithDeps(rawText, {
    getCachedEntry: getCachedDictionaryEntry,
    putCachedEntry: putCachedDictionaryEntry,
    getOfflinePack: ensureOfflinePackLoaded,
    fetchOnline: fetchOnlineWord,
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  });
}

export async function downloadOfflineDictionary(): Promise<DictionaryPackStatus> {
  const pack = await fetchAndStoreOfflinePack();
  return {
    downloaded: true,
    wordCount: Object.keys(pack.entries).length,
    downloadedAt: pack.downloadedAt,
  };
}

export async function getOfflineDictionaryStatus(): Promise<DictionaryPackStatus> {
  const pack = inMemoryPack ?? (await getDictionaryPack());
  if (!pack) {
    return {
      downloaded: false,
      wordCount: 0,
      downloadedAt: null,
    };
  }
  inMemoryPack = pack;
  return {
    downloaded: true,
    wordCount: Object.keys(pack.entries).length,
    downloadedAt: pack.downloadedAt,
  };
}

export async function clearOfflineDictionaryData(): Promise<void> {
  inMemoryPack = null;
  packLoadPromise = null;
  await Promise.all([clearDictionaryPack(), clearCachedDictionaryEntries()]);
}

