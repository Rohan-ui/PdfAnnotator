import fs from 'node:fs';
import path from 'node:path';

const POS_FILES = [
  ['noun', 'data.noun', 'index.noun', 'noun.exc'],
  ['verb', 'data.verb', 'index.verb', 'verb.exc'],
  ['adj', 'data.adj', 'index.adj', 'adj.exc'],
  ['adv', 'data.adv', 'index.adv', 'adv.exc'],
];

const MAX_SENSES_PER_POS = 3;
const MAX_TOTAL_SENSES = 8;

const BUILTIN_IRREGULAR_EXCEPTIONS = {
  // Common irregular nouns
  children: 'child',
  feet: 'foot',
  geese: 'goose',
  men: 'man',
  mice: 'mouse',
  teeth: 'tooth',
  women: 'woman',
  people: 'person',
  oxen: 'ox',
  dice: 'die',
  indices: 'index',
  matrices: 'matrix',
  vertices: 'vertex',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  analyses: 'analysis',
  bases: 'basis',
  crises: 'crisis',
  theses: 'thesis',
  hypotheses: 'hypothesis',
  knives: 'knife',
  leaves: 'leaf',
  lives: 'life',
  wolves: 'wolf',
  // Common irregular verbs & forms
  was: 'be',
  were: 'be',
  been: 'be',
  began: 'begin',
  begun: 'begin',
  broke: 'break',
  broken: 'break',
  brought: 'bring',
  built: 'build',
  bought: 'buy',
  caught: 'catch',
  chose: 'choose',
  chosen: 'choose',
  came: 'come',
  did: 'do',
  done: 'do',
  drew: 'draw',
  drawn: 'draw',
  drank: 'drink',
  drunk: 'drink',
  drove: 'drive',
  driven: 'drive',
  ate: 'eat',
  eaten: 'eat',
  fell: 'fall',
  fallen: 'fall',
  felt: 'feel',
  fought: 'fight',
  found: 'find',
  flew: 'fly',
  flown: 'fly',
  forgot: 'forget',
  forgotten: 'forget',
  forgave: 'forgive',
  forgiven: 'forgive',
  froze: 'freeze',
  frozen: 'freeze',
  gave: 'give',
  given: 'give',
  went: 'go',
  gone: 'go',
  grew: 'grow',
  grown: 'grow',
  had: 'have',
  heard: 'hear',
  held: 'hold',
  kept: 'keep',
  knew: 'know',
  known: 'know',
  led: 'lead',
  left: 'leave',
  lost: 'lose',
  made: 'make',
  meant: 'mean',
  met: 'meet',
  paid: 'pay',
  ran: 'run',
  rang: 'ring',
  rung: 'ring',
  rose: 'rise',
  risen: 'rise',
  said: 'say',
  saw: 'see',
  seen: 'see',
  sold: 'sell',
  sent: 'send',
  shook: 'shake',
  shaken: 'shake',
  shot: 'shoot',
  sang: 'sing',
  sung: 'sing',
  sank: 'sink',
  sunk: 'sink',
  sat: 'sit',
  slept: 'sleep',
  spoke: 'speak',
  spoken: 'speak',
  spent: 'spend',
  stood: 'stand',
  stole: 'steal',
  stolen: 'steal',
  swam: 'swim',
  swum: 'swim',
  took: 'take',
  taken: 'take',
  taught: 'teach',
  tore: 'tear',
  torn: 'tear',
  told: 'tell',
  thought: 'think',
  threw: 'throw',
  thrown: 'throw',
  understood: 'understand',
  woke: 'wake',
  woken: 'wake',
  wore: 'wear',
  worn: 'wear',
  won: 'win',
  wrote: 'write',
  written: 'write',
  // Common irregular adjectives/adverbs
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  farther: 'far',
  farthest: 'far',
  further: 'far',
  furthest: 'far',
};

/**
 * Parse a single WordNet data.{pos} line into headwords, POS, definition, and optional example.
 */
export function parseDataLine(line, pos) {
  if (!line || /^\s/.test(line)) {
    return null;
  }

  const pipeIdx = line.indexOf('|');
  if (pipeIdx === -1) {
    return null;
  }

  const metaParts = line.slice(0, pipeIdx).trim().split(/\s+/);
  if (metaParts.length < 5) {
    return null;
  }

  const wordCount = Number.parseInt(metaParts[3], 16);
  if (!Number.isFinite(wordCount) || wordCount <= 0) {
    return null;
  }

  const words = [];
  for (let i = 0; i < wordCount; i++) {
    const rawWord = metaParts[4 + i * 2];
    if (!rawWord) {
      continue;
    }
    const cleanWord = rawWord
      .replace(/\((?:p|a|ip)\)$/i, '')
      .replace(/_/g, ' ')
      .toLowerCase();
    if (cleanWord) {
      words.push(cleanWord);
    }
  }

  if (words.length === 0) {
    return null;
  }

  const gloss = line.slice(pipeIdx + 1).trim();
  if (!gloss) {
    return null;
  }

  const firstQuoteIdx = gloss.search(/;\s*"/);
  let def = gloss;
  let ex;

  if (firstQuoteIdx !== -1) {
    def = gloss.slice(0, firstQuoteIdx).trim();
    const afterDef = gloss.slice(firstQuoteIdx + 1).trim();
    const match = afterDef.match(/^"([^"]+)"/);
    if (match?.[1]) {
      ex = match[1].trim();
    }
  }

  if (!def) {
    return null;
  }

  return ex ? { words, pos, def, ex } : { words, pos, def };
}

/**
 * Parse WordNet exception file lines (`inflected base`) into a lookup map.
 */
export function parseExceptionLines(text) {
  const map = Object.create(null);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length >= 2) {
      const inflected = parts[0].toLowerCase();
      const base = parts[1].toLowerCase();
      if (inflected && base && !Object.hasOwn(map, inflected)) {
        map[inflected] = base;
      }
    }
  }
  return map;
}

function parseIndexLines(text) {
  const indexMap = Object.create(null);
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine || /^\s/.test(rawLine)) {
      continue;
    }
    const parts = rawLine.trim().split(/\s+/);
    if (parts.length < 6) {
      continue;
    }
    const lemma = parts[0].toLowerCase();
    if (!lemma || lemma.includes('_')) {
      continue;
    }
    const synsetCount = Number.parseInt(parts[2], 10);
    if (!Number.isFinite(synsetCount) || synsetCount <= 0 || parts.length < synsetCount + 2) {
      continue;
    }
    const tagsenseCnt = Number.parseInt(parts[parts.length - synsetCount - 1], 10) || 0;
    const offsets = parts.slice(parts.length - synsetCount);
    indexMap[lemma] = { tagsenseCnt, offsets };
  }
  return indexMap;
}

function appendUniqueSenses(target, incoming, limit) {
  for (const sense of incoming) {
    if (target.length >= limit) {
      break;
    }
    const duplicate = target.some(
      (item) => item.pos === sense.pos && item.def === sense.def,
    );
    if (!duplicate) {
      target.push(sense);
    }
  }
}

/**
 * Compile WordNet data files in `dirPath` into a compact JSON payload for browser offline use.
 */
export function buildWordnetPayload(dirPath) {
  // word -> Array<{ pos, tagsenseCnt, senses }>
  const bucketsByWord = Object.create(null);
  const exceptions = Object.assign(
    Object.create(null),
    BUILTIN_IRREGULAR_EXCEPTIONS,
  );

  for (const [pos, dataFile, indexFile, excFile] of POS_FILES) {
    const dataPath = path.join(dirPath, dataFile);
    const indexPath = path.join(dirPath, indexFile);

    if (fs.existsSync(dataPath)) {
      const hasIndex = fs.existsSync(indexPath);
      const indexMap = hasIndex
        ? parseIndexLines(fs.readFileSync(indexPath, 'utf8'))
        : null;
      const offsetToSense = Object.create(null);
      const fallbackByWord = Object.create(null);

      const content = fs.readFileSync(dataPath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const parsed = parseDataLine(line, pos);
        if (!parsed) {
          continue;
        }
        const sense = parsed.ex
          ? { pos: parsed.pos, def: parsed.def, ex: parsed.ex }
          : { pos: parsed.pos, def: parsed.def };

        if (indexMap) {
          const offset = line.trim().slice(0, 8);
          if (offset) {
            offsetToSense[offset] = sense;
          }
        } else {
          for (const word of parsed.words) {
            if (/\s/.test(word)) {
              continue;
            }
            if (!fallbackByWord[word]) {
              fallbackByWord[word] = [];
            }
            appendUniqueSenses(fallbackByWord[word], [sense], MAX_SENSES_PER_POS);
          }
        }
      }

      if (indexMap) {
        for (const word of Object.keys(indexMap)) {
          const { tagsenseCnt, offsets } = indexMap[word];
          const senses = [];
          for (const offset of offsets) {
            const sense = offsetToSense[offset];
            if (sense) {
              appendUniqueSenses(senses, [sense], MAX_SENSES_PER_POS);
              if (senses.length >= MAX_SENSES_PER_POS) {
                break;
              }
            }
          }
          if (senses.length > 0) {
            if (!bucketsByWord[word]) {
              bucketsByWord[word] = [];
            }
            bucketsByWord[word].push({ pos, tagsenseCnt, senses });
          }
        }
      } else {
        for (const word of Object.keys(fallbackByWord)) {
          if (!bucketsByWord[word]) {
            bucketsByWord[word] = [];
          }
          bucketsByWord[word].push({
            pos,
            tagsenseCnt: 0,
            senses: fallbackByWord[word],
          });
        }
      }
    }

    const excPath = path.join(dirPath, excFile);
    if (fs.existsSync(excPath)) {
      const excText = fs.readFileSync(excPath, 'utf8');
      Object.assign(exceptions, parseExceptionLines(excText));
    }
  }

  const entries = Object.create(null);
  for (const word of Object.keys(bucketsByWord)) {
    const buckets = bucketsByWord[word];
    buckets.sort((a, b) => b.tagsenseCnt - a.tagsenseCnt);
    const merged = [];
    for (const bucket of buckets) {
      appendUniqueSenses(merged, bucket.senses, MAX_TOTAL_SENSES);
      if (merged.length >= MAX_TOTAL_SENSES) {
        break;
      }
    }
    if (merged.length > 0) {
      entries[word] = merged;
    }
  }

  return {
    version: 1,
    entries,
    exceptions,
  };
}
