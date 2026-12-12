export type DictionarySource = 'offline' | 'cached' | 'online';

export interface DictionarySense {
  pos: string;
  def: string;
  ex?: string;
  synonyms?: string[];
}

export interface DictionaryEntry {
  word: string;
  matchedLemma?: string;
  phonetic?: string;
  audioUrl?: string;
  meanings: DictionarySense[];
  source: DictionarySource;
  cachedAt?: number;
}

export interface WordNetCompactSense {
  pos: string;
  def: string;
  ex?: string;
}

export interface WordNetPack {
  id: 'wordnet-en';
  version: number;
  entries: Record<string, WordNetCompactSense[]>;
  exceptions: Record<string, string>;
  downloadedAt: number;
}

export type DictionaryLookupResult =
  | { status: 'found'; entry: DictionaryEntry }
  | { status: 'not_found'; word: string }
  | { status: 'offline_unavailable'; word: string };

export interface DictionaryPackStatus {
  downloaded: boolean;
  wordCount: number;
  downloadedAt: number | null;
}

