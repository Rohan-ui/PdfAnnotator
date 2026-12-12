import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lookupWordWithDeps,
  parseFreeDictionaryResponse,
} from '../src/features/dictionary/dictionaryService.ts';
import type {
  DictionaryEntry,
  WordNetPack,
} from '../src/features/dictionary/types.ts';

function makePack(): WordNetPack {
  return {
    id: 'wordnet-en',
    version: 1,
    downloadedAt: 1000,
    exceptions: { mice: 'mouse' },
    entries: {
      study: [
        {
          pos: 'noun',
          def: 'a detailed critical inspection',
          ex: 'a careful study',
        },
      ],
      mouse: [{ pos: 'noun', def: 'any of numerous small rodents' }],
    },
  };
}

test('lookupWordWithDeps returns cached online entry before pack or network', async () => {
  const cached: DictionaryEntry = {
    word: 'serendipity',
    phonetic: '/ˌsɛr.ənˈdɪp.ɪ.ti/',
    meanings: [{ pos: 'noun', def: 'finding good things by chance' }],
    source: 'online',
    cachedAt: 123,
  };
  let packCalled = false;
  let onlineCalled = false;

  const result = await lookupWordWithDeps('Serendipity', {
    getCachedEntry: async () => cached,
    putCachedEntry: async () => {},
    getOfflinePack: async () => {
      packCalled = true;
      return makePack();
    },
    fetchOnline: async () => {
      onlineCalled = true;
      return null;
    },
    isOnline: () => true,
  });

  assert.equal(packCalled, false);
  assert.equal(onlineCalled, false);
  assert.equal(result.status, 'found');
  if (result.status === 'found') {
    assert.equal(result.entry.source, 'cached');
    assert.equal(result.entry.word, 'serendipity');
  }
});

test('lookupWordWithDeps resolves inflected words offline via WordNet pack', async () => {
  let onlineCalled = false;

  const result = await lookupWordWithDeps('studies', {
    getCachedEntry: async () => undefined,
    putCachedEntry: async () => {},
    getOfflinePack: async () => makePack(),
    fetchOnline: async () => {
      onlineCalled = true;
      return null;
    },
    isOnline: () => true,
  });

  assert.equal(onlineCalled, false);
  assert.equal(result.status, 'found');
  if (result.status === 'found') {
    assert.equal(result.entry.source, 'offline');
    assert.equal(result.entry.word, 'studies');
    assert.equal(result.entry.matchedLemma, 'study');
    assert.equal(result.entry.meanings[0].def, 'a detailed critical inspection');
  }
});

test('lookupWordWithDeps falls back to online API and caches hit when word missing offline', async () => {
  const saved: DictionaryEntry[] = [];
  const onlineEntry: DictionaryEntry = {
    word: 'neologism',
    phonetic: '/niˈɒlədʒɪzəm/',
    meanings: [{ pos: 'noun', def: 'a newly coined word' }],
    source: 'online',
  };

  const result = await lookupWordWithDeps('neologism', {
    getCachedEntry: async () => undefined,
    putCachedEntry: async (entry) => {
      saved.push(entry);
    },
    getOfflinePack: async () => makePack(),
    fetchOnline: async () => onlineEntry,
    isOnline: () => true,
  });

  assert.equal(result.status, 'found');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].word, 'neologism');
});

test('lookupWordWithDeps returns offline_unavailable when missing offline and device offline', async () => {
  let savedCount = 0;

  const result = await lookupWordWithDeps('neologism', {
    getCachedEntry: async () => undefined,
    putCachedEntry: async () => {
      savedCount++;
    },
    getOfflinePack: async () => makePack(),
    fetchOnline: async () => null,
    isOnline: () => false,
  });

  assert.deepEqual(result, {
    status: 'offline_unavailable',
    word: 'neologism',
  });
  assert.equal(savedCount, 0);
});

test('lookupWordWithDeps still falls back to online API if offline pack fails to load', async () => {
  const onlineEntry: DictionaryEntry = {
    word: 'quixotic',
    meanings: [{ pos: 'adjective', def: 'exceedingly idealistic' }],
    source: 'online',
  };

  const result = await lookupWordWithDeps('quixotic', {
    getCachedEntry: async () => undefined,
    putCachedEntry: async () => {},
    getOfflinePack: async () => {
      throw new Error('pack fetch failed');
    },
    fetchOnline: async () => onlineEntry,
    isOnline: () => true,
  });

  assert.equal(result.status, 'found');
  if (result.status === 'found') {
    assert.equal(result.entry.word, 'quixotic');
    assert.equal(result.entry.source, 'online');
  }
});

test('parseFreeDictionaryResponse parses valid payload and normalizes audio URL', () => {
  const raw = [
    {
      word: 'hello',
      phonetic: 'həˈləʊ',
      phonetics: [
        { text: 'həˈləʊ', audio: '//ssl.gstatic.com/dictionary/hello.mp3' },
      ],
      meanings: [
        {
          partOfSpeech: 'exclamation',
          definitions: [
            {
              definition: 'used as a greeting',
              example: 'hello there',
              synonyms: ['hi'],
            },
          ],
        },
      ],
    },
  ];

  const parsed = parseFreeDictionaryResponse(raw, 'hello');
  assert.ok(parsed);
  assert.equal(parsed.phonetic, 'həˈləʊ');
  assert.equal(parsed.audioUrl, 'https://ssl.gstatic.com/dictionary/hello.mp3');
  assert.equal(parsed.meanings[0].pos, 'exclamation');
  assert.equal(parsed.meanings[0].def, 'used as a greeting');
  assert.equal(parsed.meanings[0].ex, 'hello there');
  assert.deepEqual(parsed.meanings[0].synonyms, ['hi']);

  assert.equal(parseFreeDictionaryResponse({ title: 'No Definitions Found' }, 'xyz'), null);
  assert.equal(parseFreeDictionaryResponse([], 'xyz'), null);
});

